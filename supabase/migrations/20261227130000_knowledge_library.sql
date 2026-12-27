-- Wissen: dauerhafte Vorschaubilder, eine gemeinsame Bibliothek und eine
-- Suche, die Wortteile, Umlaute, Synonyme, Tippfehler und Transkripte kennt.
-- Rein additiv: bestehende Zeilen, Freigaben und Zugriffsregeln bleiben.

create extension if not exists pg_trgm with schema extensions;

alter table public.kv_videos
  add column if not exists preview_path text,
  add column if not exists preview_attempts integer not null default 0,
  add column if not exists preview_next_at timestamptz default now(),
  add column if not exists topics text[] not null default '{}',
  add column if not exists topics_fixed boolean not null default false,
  add column if not exists search_text text;
alter table public.kv_links
  add column if not exists preview_path text,
  add column if not exists preview_attempts integer not null default 0,
  add column if not exists preview_next_at timestamptz default now(),
  add column if not exists topics text[] not null default '{}',
  add column if not exists topics_fixed boolean not null default false,
  add column if not exists search_text text;
alter table public.kv_photos
  add column if not exists topics text[] not null default '{}',
  add column if not exists topics_fixed boolean not null default false,
  add column if not exists search_text text;
alter table public.kv_notes
  add column if not exists topics text[] not null default '{}',
  add column if not exists topics_fixed boolean not null default false,
  add column if not exists search_text text;

-- Einheitliche Schreibweise: klein, ohne Umlaute und Satzzeichen, Wörter
-- einzeln durch Leerzeichen getrennt (auch am Anfang und Ende).
create or replace function fh_private.kv_fold(p_text text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select ' ' || btrim(regexp_replace(
    replace(replace(replace(replace(
      translate(lower(coalesce(p_text, '')), 'äöüàâáéèêëîïíôóûùúçñ', 'aouaaaeeeeiiioouuucn'),
      'ß', 'ss'), 'ae', 'a'), 'oe', 'o'), 'ue', 'u'),
    '[^[:alnum:]]+', ' ', 'g')) || ' '
$$;

-- «8 Mio. Aufrufe · 60 Reaktionen | Titel | Seite» wird zu «Titel»; eine
-- blosse Adresse ist kein Titel.
create or replace function fh_private.kv_clean_title(p_title text, p_description text, p_url text) returns text
language plpgsql immutable set search_path = '' as $$
declare t text := btrim(coalesce(p_title, '')); d text;
begin
  t := btrim(regexp_replace(t, '^[^|]*(aufrufe|views|reaktionen|reactions)[^|]*\|\s*', '', 'i'));
  if t = '' or t = p_url or t ~* '^https?://' or t ~* '^(facebook( video)?|watch|videos?|instagram|youtube)$'
     or t ~* '^[0-9.,\s]+(k|m|b|mio\.?|tsd\.?)?\s*(views|aufrufe|reactions|reaktionen)' then
    select btrim(x) into d from regexp_split_to_table(coalesce(p_description, ''), '\n') x where btrim(x) <> '' limit 1;
    t := coalesce(d, '');
  end if;
  t := btrim(regexp_replace(t, '(\s*#[^\s#]+)+\s*$', ''));
  t := btrim(split_part(t, E'\n', 1));
  return nullif(left(t, 200), '');
end $$;

-- Gleicher Inhalt, andere Teilen-Parameter: gilt als derselbe Eintrag.
create or replace function fh_private.kv_url_key(p_url text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select rtrim(regexp_replace(
    case when p_url ~* '^https?://([a-z0-9-]+\.)*(facebook\.com/(share|reel)/|instagram\.com/|tiktok\.com/|fb\.watch/)'
      then split_part(p_url, '?', 1)
      else regexp_replace(split_part(coalesce(p_url, ''), '#', 1), '[?&](utm_[a-z]+|fbclid|mibextid)=[^&]*', '', 'gi') end,
    '^https?://(www\.|m\.)?', '', 'i'), '/?&')
$$;

-- Themen aus festen Wortlisten (Deutsch und Englisch). Kein KI-Dienst, keine
-- Weitergabe. topics_fixed schützt eine von Hand gesetzte Auswahl.
create or replace function fh_private.kv_topics(p_title text, p_body text) returns text[]
language sql immutable set search_path = '' as $$
  with input as (select fh_private.kv_fold(p_title) as title, fh_private.kv_fold(p_body) as body),
  rules(topic, pattern) as (values
    ('Rezepte', ' (rezept|zutaten|zubereit|backofen|ofengemus|pfanne|recipe|ingredient|kochen|backen|gebacken|kuchen|salat|suppe|sauce|lecker|cooking|baking|dessert|teig|dinner|snack|muffin|brot|sirup|smoothie|dressing|marinade|portionen|kitchen|meal|creamy)'),
    ('Gesundheit', ' (gesund|vitamin|schmerz|kopfschmerz|entzund|immun|hausmittel|darm|leber|blutdruck|blutzucker|magnesium|heilpflanz|heilkraut|heilmittel|arzt|arzte|zahnarzt|krankheit|symptom|nahrstoff|supplement|entgift|hormon|schilddrus|eisenmangel|zellen|husten|erkaltung|naturheil|health|remedy|salbe|wachstumsschmerz)'),
    ('Basteln', ' (bastel|craft|diy|handmade|drawing|draw |zeichn|malen|gemalt|malerei|painting|paint|watercolor|aquarell|art |artist|artwork|hakel|strick|knit|crochet|nahen|genaht|sewing|pinecone|zapfen|origami|papier|paper|clay|garland|seashell|deko|decor|selbstgemacht)'),
    ('Garten & Natur', ' (garten|gartner|garden|beet |hochbeet|pflanze|steckling|samen |aussaat|saen |ernte|kompost|dunger|tomatenpflanz|balkon|plants?|vogel|biene|natur |wald |wildkraut|krauter)'),
    ('Bewegung', ' (ubung|training|trainier|yoga|dehn|stretch|workout|fitness|muskel|haltung|rucken|nacken|faszien|pilates|exercise|kiefer|beckenboden|gelenk)'),
    ('Haut & Haare', ' (haar|haut |hautpfleg|hair|skin|beauty|kosmetik|gesichts|shampoo|falten|creme |serum|nagel |deo |deodorant)'),
    ('Kinder', ' (kind |kinder|kids|kid |baby|babys|eltern|erziehung|mama|papa |schule|schulkind|kita|toddler|parenting|montessori)'),
    ('Haushalt', ' (haushalt|putzen|reinig|wasche|flecken|cleaning|ordnung|aufraum|lifehack|life hack|kuchentipp|schimmel|entkalk|waschmittel|organiz)'),
    ('Seele & Schlaf', ' (seele|meditation|stress|angst|gefuhl|beziehung|schlaf|einschlaf|achtsam|nervensystem|psyche|trauma|sleep|entspann|gedanken|dankbar)'),
    ('Geld & Recht', ' (finanz|geld |steuer|sparen|versicherung|vertrag|rente|pension|investier|budget|immobil)')
  ), scored as (
    select r.topic, (case when i.title ~ r.pattern then 3 else 0 end)
      + least(regexp_count(i.body, r.pattern), 6) as score
    from rules r cross join input i
  )
  select coalesce(array_agg(topic order by score desc, topic), '{}') from (
    select topic, score from scored
    where score >= 2 or (score = 1 and not exists (select 1 from scored x where x.score > 1))
    order by score desc, topic limit 3
  ) best
$$;

create or replace function fh_private.kv_index_item() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_title text; v_body text;
begin
  if tg_table_name = 'kv_videos' then
    v_title := fh_private.kv_clean_title(new.title, new.description, new.url);
    v_body := concat_ws(' ', new.description, new.notes);
  elsif tg_table_name = 'kv_links' then
    v_title := fh_private.kv_clean_title(new.title, new.description, new.url);
    v_body := concat_ws(' ', new.description, new.summary, new.notes, array_to_string(new.tags, ' '), left(new.main_text, 60000));
  elsif tg_table_name = 'kv_photos' then
    v_title := new.description;
    v_body := concat_ws(' ', new.ocr_text, array_to_string(new.objects_detected, ' '), new.filename);
  else
    v_title := split_part(new.content, E'\n', 1);
    v_body := new.content;
  end if;
  if not new.topics_fixed then new.topics := fh_private.kv_topics(v_title, v_body); end if;
  new.search_text := fh_private.kv_fold(v_title) || '|' || fh_private.kv_fold(v_body);
  return new;
end $$;
revoke all on function fh_private.kv_index_item() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['kv_videos','kv_links','kv_photos','kv_notes'] loop
    execute format('drop trigger if exists kv_index_item on public.%I', t);
    execute format('create trigger kv_index_item before insert or update on public.%I for each row execute function fh_private.kv_index_item()', t);
    execute format('update public.%I set search_text = null where search_text is null', t);
  end loop;
end $$;

-- Lesezugriff wie bisher: eigenes und innerhalb der Familie ausdrücklich
-- geteiltes Wissen, nur mit gültiger persönlicher Sitzung.
create or replace function fh_private.kv_visible_owners() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(owner_id), '{}') from (
    select auth.uid() as owner_id where fh_private.live_session()
    union
    select s.owner_id from public.fh_knowledge_shares s
    join public.fh_members o on o.user_id = s.owner_id
    join public.fh_members r on r.user_id = s.recipient_id and r.family_id = o.family_id
    where s.recipient_id = auth.uid() and fh_private.live_session()
  ) x
$$;
create or replace function fh_private.kv_ai_owners() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(owner_id), '{}') from (
    select auth.uid() as owner_id where fh_private.live_session()
    union
    select s.owner_id from public.kv_mcp_shares s where s.recipient_id = auth.uid() and fh_private.live_session()
  ) x
$$;

create or replace function fh_private.kv_items(p_owners uuid[])
returns table (type text, id uuid, owner_id uuid, title text, body text, url text, preview_path text,
  topics text[], created_at timestamptz, search_text text, transcript_status text)
language sql stable security definer set search_path = '' as $$
  select distinct on (i.owner_id, i.dedupe) i.type, i.id, i.owner_id, i.title, i.body, i.url, i.preview_path,
    i.topics, i.created_at, i.search_text, i.transcript_status
  from (
    select 'video'::text as type, v.id, v.user_id as owner_id, fh_private.kv_clean_title(v.title, v.description, v.url) as title,
      v.description as body, v.url, v.preview_path, v.topics, v.created_at, v.search_text, v.transcript_status,
      fh_private.kv_url_key(v.url) as dedupe
    from public.kv_videos v where v.user_id = any(p_owners)
    union all
    select 'link', l.id, l.user_id, fh_private.kv_clean_title(l.title, l.description, l.url),
      coalesce(nullif(l.summary, ''), l.description), l.url, l.preview_path, l.topics, l.created_at, l.search_text, null,
      fh_private.kv_url_key(l.url)
    from public.kv_links l where l.user_id = any(p_owners)
    union all
    select 'photo', p.id, p.user_id, nullif(btrim(p.description), ''), p.ocr_text, null, null, p.topics, p.created_at, p.search_text, null, p.id::text
    from public.kv_photos p where p.user_id = any(p_owners)
    union all
    select 'note', n.id, n.user_id, left(split_part(n.content, E'\n', 1), 200), n.content, null, null, n.topics, n.created_at, n.search_text, null, n.id::text
    from public.kv_notes n where n.user_id = any(p_owners)
  ) i
  order by i.owner_id, i.dedupe, (i.type = 'video') desc, (i.transcript_status = 'done') desc nulls last, (i.preview_path is not null) desc, i.created_at desc
$$;

-- Zerlegt die Eingabe in Suchwörter. «Haare» findet auch «Haarwuchs»,
-- «basteln» auch englische Titel mit «craft».
create or replace function fh_private.kv_terms(p_query text)
returns table (ord bigint, term text, stem text, related text[])
language sql immutable set search_path = '' as $$
  with words as (
    select w, min(n) as n from regexp_split_to_table(btrim(fh_private.kv_fold(left(p_query, 200))), ' ') with ordinality as x(w, n)
    where length(w) >= 2 group by w
  ), useful as (
    select w, n, w = any('{und,oder,der,die,das,den,dem,ein,eine,einen,fur,mit,von,vom,zum,zur,im,in,am,an,auf,aus,bei,wie,was,man,ist,the,and,for,with,to,of}') as stop from words
  ), kept as (
    select w, row_number() over (order by n) as ord from useful
    where not stop or not exists (select 1 from useful u where not u.stop)
  ), families(members) as (values
    ('{bastel,craft,diy,handmade}'::text[]), ('{rezept,recipe}'), ('{haar,hair}'), ('{haut,skin}'), ('{garten,garden}'),
    ('{zeichn,drawing}'), ('{malen,painting,watercolor,aquarell}'), ('{kuchen,cake}'), ('{huhn,hahnchen,poulet,chicken}'),
    ('{weihnacht,christmas,xmas}'), ('{ostern,easter}'), ('{kurbis,pumpkin}'), ('{zapfen,tannenzapfen,pinecone}'),
    ('{blume,blute,flower,floral}'), ('{strick,knit}'), ('{hakel,crochet}'), ('{nahen,sewing}'), ('{ubung,exercise,workout}'),
    ('{kind,kids}'), ('{brot,bread}'), ('{zwiebel,onion}'), ('{knoblauch,garlic}'), ('{schlaf,sleep}'),
    ('{muschel,seashell}'), ('{papier,paper}'), ('{herbst,autumn}'), ('{winter}'), ('{vogel,bird}'), ('{holz,wood}'),
    ('{seife,soap}'), ('{kerze,candle}'), ('{schmuck,jewelry}'), ('{suppe,soup}'), ('{kartoffel,potato}'),
    ('{gemuse,vegetable,veggie}'), ('{karotte,ruebli,rubli,mohre,carrot}'), ('{gesund,health}'), ('{schmerz,pain}'),
    ('{abnehmen,gewicht,weight}'), ('{putzen,reinig,cleaning}'), ('{fruhstuck,breakfast}'), ('{kranz,wreath}'), ('{geschenk,gift}')
  )
  select k.ord, k.w,
    case when length(regexp_replace(k.w, '(ern|en|er|es|e|n|s)$', '')) >= 4 then regexp_replace(k.w, '(ern|en|er|es|e|n|s)$', '') else k.w end,
    coalesce((select array_agg(distinct m.member) from families f cross join lateral unnest(f.members) as m(member)
      where exists (select 1 from unnest(f.members) x where starts_with(k.w, x) and length(k.w) <= length(x) + 3)
        and not starts_with(k.w, m.member)), '{}')
  from kept k where k.ord <= 6
$$;

create or replace function fh_private.kv_word_hit(p_text text, p_term text, p_stem text, p_related text[]) returns numeric
language sql immutable parallel safe set search_path = '' as $$
  select case
    when strpos(p_text, ' ' || p_term) > 0 then 1.0
    when strpos(p_text, ' ' || p_stem) > 0 then 0.8
    when length(p_term) >= 4 and strpos(p_text, p_term) > 0 then 0.7
    when exists (select 1 from unnest(p_related) r where strpos(p_text, ' ' || r) > 0) then 0.5
    else 0 end
$$;

-- Jedes Suchwort muss irgendwo im Eintrag vorkommen: Titel, Thema, Text,
-- Notiz oder gesprochenes Transkript. Der Titel zählt am meisten.
create or replace function fh_private.kv_match(p_owners uuid[], p_query text)
returns table (type text, id uuid, score numeric, fuzzy boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from fh_private.kv_terms(p_query)) then return; end if;
  return query
  with terms as materialized (select * from fh_private.kv_terms(p_query)),
  spoken as materialized (
    select s.video_id, fh_private.kv_fold(string_agg(s.text, ' ' order by s.start_time)) as text
    from public.kv_video_segments s where s.user_id = any(p_owners) group by s.video_id
  ), items as materialized (
    select i.type, i.id, split_part(i.search_text, '|', 1) as title, split_part(i.search_text, '|', 2) as body,
      fh_private.kv_fold(array_to_string(i.topics, ' ')) as topics, coalesce(sp.text, '') as spoken
    from fh_private.kv_items(p_owners) i left join spoken sp on i.type = 'video' and sp.video_id = i.id
  ), points as (
    select i.type, i.id, greatest(
      8 * fh_private.kv_word_hit(i.title, t.term, t.stem, t.related),
      5 * fh_private.kv_word_hit(i.topics, t.term, t.stem, '{}'),
      4 * fh_private.kv_word_hit(i.body, t.term, t.stem, t.related),
      2 * fh_private.kv_word_hit(i.spoken, t.term, t.stem, '{}')) as p
    from items i cross join terms t
  )
  select p.type, p.id, sum(p.p), false from points p group by p.type, p.id having min(p.p) > 0;
  if found then return; end if;
  -- Nichts gefunden: ähnliche Schreibweisen zulassen.
  return query
  select i.type, i.id, avg(extensions.word_similarity(t.term, i.search_text))::numeric, true
  from fh_private.kv_items(p_owners) i cross join (select * from fh_private.kv_terms(p_query) where length(kv_terms.term) >= 4) t
  group by i.type, i.id having min(extensions.word_similarity(t.term, i.search_text)) >= 0.5;
end $$;

-- Fundstelle im gesprochenen Text, nur wenn Titel und Text sie nicht zeigen.
create or replace function fh_private.kv_spoken_hit(p_video uuid, p_query text)
returns table (start_time double precision, text text)
language sql stable security definer set search_path = '' as $$
  select s.start_time, s.text from public.kv_video_segments s
  cross join lateral (select max(fh_private.kv_word_hit(fh_private.kv_fold(s.text), t.term, t.stem, '{}')) as hit
    from fh_private.kv_terms(p_query) t) h
  where s.video_id = p_video and h.hit > 0 order by h.hit desc, s.start_time limit 1
$$;

create or replace function public.kv_library(
  p_query text default '', p_topic text default null, p_owner uuid default null,
  p_type text default null, p_limit integer default 30, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare owners uuid[] := fh_private.kv_visible_owners(); q text := btrim(coalesce(p_query, ''));
  lim integer := least(greatest(coalesce(p_limit, 30), 1), 60); off integer := greatest(coalesce(p_offset, 0), 0);
  searching boolean; result jsonb;
begin
  if cardinality(owners) = 0 then raise exception 'Unauthenticated' using errcode = '42501'; end if;
  if p_owner is not null then
    if not p_owner = any(owners) then raise exception 'Not shared' using errcode = '42501'; end if;
    owners := array[p_owner];
  end if;
  searching := exists (select 1 from fh_private.kv_terms(q));
  with hits as materialized (select * from fh_private.kv_match(owners, q) where searching),
  base as materialized (
    select i.*, h.score, h.fuzzy from fh_private.kv_items(owners) i
    left join hits h on h.type = i.type and h.id = i.id
    where (not searching or h.id is not null) and (p_type is null or i.type = p_type)
  ), chosen as (
    select * from base b where p_topic is null or p_topic = any(b.topics)
  ), page as (
    select c.*, row_number() over (order by c.score desc nulls last, c.created_at desc nulls last, c.id) as n from chosen c
    order by c.score desc nulls last, c.created_at desc nulls last, c.id limit lim offset off
  )
  select jsonb_build_object(
    'total', (select count(*) from chosen),
    'has_more', (select count(*) from chosen) > off + lim,
    'fuzzy', coalesce((select bool_or(fuzzy) from hits), false),
    'topics', coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'count', t.n) order by t.n desc, t.name)
      from (select x as name, count(*) as n from base b cross join lateral unnest(b.topics) x group by x) t), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'type', p.type, 'id', p.id, 'title', p.title, 'excerpt', left(p.body, 240), 'url', p.url,
        'preview_path', p.preview_path, 'topics', p.topics, 'created_at', p.created_at,
        'transcribed', p.transcript_status = 'done', 'mine', p.owner_id = auth.uid(),
        'owner_name', (select m.display_name from public.fh_members m where m.user_id = p.owner_id limit 1),
        'spoken', case when searching and p.type = 'video' and not exists (
            select 1 from fh_private.kv_terms(q) t where fh_private.kv_word_hit(p.search_text, t.term, t.stem, t.related) > 0)
          then (select jsonb_build_object('start', s.start_time, 'text', left(s.text, 240)) from fh_private.kv_spoken_hit(p.id, q) s) end
      ) order by p.n) from page p), '[]'::jsonb)
  ) into result;
  return result;
end $$;

create or replace function public.kv_library_item(p_type text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare owners uuid[] := fh_private.kv_visible_owners(); result jsonb;
begin
  if cardinality(owners) = 0 then raise exception 'Unauthenticated' using errcode = '42501'; end if;
  if p_type = 'video' then
    select jsonb_build_object('title', fh_private.kv_clean_title(v.title, v.description, v.url), 'description', v.description, 'notes', v.notes,
      'url', v.url, 'preview_path', v.preview_path, 'topics', v.topics, 'created_at', v.created_at, 'owner_id', v.user_id,
      'transcript_status', v.transcript_status, 'transcript_error', v.transcript_error, 'duration_seconds', v.duration_seconds,
      'segments', coalesce((select jsonb_agg(jsonb_build_object('start', s.start_time, 'text', s.text) order by s.start_time, s.id)
        from public.kv_video_segments s where s.video_id = v.id), '[]'::jsonb))
    into result from public.kv_videos v where v.id = p_id and v.user_id = any(owners);
  elsif p_type = 'link' then
    select jsonb_build_object('title', fh_private.kv_clean_title(l.title, l.description, l.url), 'description', coalesce(nullif(l.summary, ''), l.description),
      'notes', l.notes, 'url', l.url, 'preview_path', l.preview_path, 'topics', l.topics, 'created_at', l.created_at, 'owner_id', l.user_id,
      'main_text', left(l.main_text, 60000))
    into result from public.kv_links l where l.id = p_id and l.user_id = any(owners);
  elsif p_type = 'photo' then
    select jsonb_build_object('title', nullif(btrim(p.description), ''), 'description', p.ocr_text, 'topics', p.topics, 'created_at', p.created_at,
      'owner_id', p.user_id, 'storage_path', case when p.user_id = auth.uid() then p.storage_path end)
    into result from public.kv_photos p where p.id = p_id and p.user_id = any(owners);
  elsif p_type = 'note' then
    select jsonb_build_object('title', left(split_part(n.content, E'\n', 1), 200), 'content', n.content, 'topics', n.topics,
      'created_at', n.created_at, 'owner_id', n.user_id)
    into result from public.kv_notes n where n.id = p_id and n.user_id = any(owners);
  end if;
  if result is null then return null; end if;
  return (result - 'owner_id') || jsonb_build_object('type', p_type, 'id', p_id, 'mine', (result->>'owner_id')::uuid = auth.uid(),
    'owner_name', (select m.display_name from public.fh_members m where m.user_id = (result->>'owner_id')::uuid limit 1));
end $$;

-- Bereits vorhandenen Eintrag zum selben Link finden (beim Merken).
create or replace function public.kv_find_url(p_url text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('type', i.type, 'id', i.id) from fh_private.kv_items(array[auth.uid()]) i
  where fh_private.live_session() and i.url is not null and fh_private.kv_url_key(i.url) = fh_private.kv_url_key(p_url) limit 1
$$;

-- Vorschaubilder: privater Bucket, Pfad <Besitzer>/<Typ>/<Eintrag>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('kv-previews', 'kv-previews', false, 5242880, '{image/jpeg,image/png,image/webp}') on conflict (id) do nothing;
create or replace function fh_private.kv_preview_visible(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(p_name, '/', 1) = any(select unnest(fh_private.kv_visible_owners())::text)
$$;
drop policy if exists kv_previews_read on storage.objects;
create policy kv_previews_read on storage.objects for select to authenticated
  using (bucket_id = 'kv-previews' and fh_private.kv_preview_visible(name));
drop policy if exists kv_previews_delete on storage.objects;
create policy kv_previews_delete on storage.objects for delete to authenticated
  using (bucket_id = 'kv-previews' and fh_private.live_session() and split_part(name, '/', 1) = auth.uid()::text);

create or replace function public.kv_preview_claim(p_limit integer default 8, p_user uuid default null, p_ids uuid[] default null)
returns table (type text, id uuid, user_id uuid, url text)
language plpgsql security definer set search_path = '' as $$
declare lim integer := least(greatest(coalesce(p_limit, 8), 1), 20); r integer;
begin
  return query with c as (
    select v.id from public.kv_videos v where v.preview_path is null and v.preview_attempts < 5
      and ((p_ids is not null and v.id = any(p_ids)) or (p_ids is null and v.preview_next_at <= now()))
      and (p_user is null or v.user_id = p_user)
    order by v.created_at desc nulls last limit lim for update skip locked
  ) update public.kv_videos v set preview_attempts = v.preview_attempts + 1,
      preview_next_at = now() + (array['1 hour','1 day','7 days','30 days','30 days'])[v.preview_attempts + 1]::interval
    from c where v.id = c.id returning 'video'::text, v.id, v.user_id, v.url;
  get diagnostics r = row_count;
  if r >= lim then return; end if;
  return query with c as (
    select l.id from public.kv_links l where l.preview_path is null and l.preview_attempts < 5
      and ((p_ids is not null and l.id = any(p_ids)) or (p_ids is null and l.preview_next_at <= now()))
      and (p_user is null or l.user_id = p_user)
    order by l.created_at desc nulls last limit lim - r for update skip locked
  ) update public.kv_links l set preview_attempts = l.preview_attempts + 1,
      preview_next_at = now() + (array['1 hour','1 day','7 days','30 days','30 days'])[l.preview_attempts + 1]::interval
    from c where l.id = c.id returning 'link'::text, l.id, l.user_id, l.url;
end $$;

-- Ergänzt nur, was fehlt: ein eigener Titel wird nie überschrieben.
create or replace function public.kv_preview_save(p_type text, p_id uuid, p_path text, p_title text, p_description text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_type = 'video' then
    update public.kv_videos v set preview_path = coalesce(p_path, v.preview_path),
      title = case when fh_private.kv_clean_title(v.title, null, v.url) is null then coalesce(nullif(left(p_title, 300), ''), v.title) else v.title end,
      description = coalesce(nullif(v.description, ''), nullif(left(p_description, 4000), ''))
    where v.id = p_id;
  elsif p_type = 'link' then
    update public.kv_links l set preview_path = coalesce(p_path, l.preview_path),
      title = case when fh_private.kv_clean_title(l.title, null, l.url) is null then coalesce(nullif(left(p_title, 300), ''), l.title) else l.title end,
      description = coalesce(nullif(l.description, ''), nullif(left(p_description, 4000), ''))
    where l.id = p_id;
  end if;
  return found;
end $$;

-- Schlüssel für «Teilen» auf dem iPhone. Er kann nur neue Einträge in die
-- eigene Sammlung legen und nichts lesen; gespeichert ist nur sein Hash.
create table if not exists public.kv_capture_keys (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.kv_capture_keys enable row level security;
revoke all on public.kv_capture_keys from anon, authenticated;
grant select, insert, delete on public.kv_capture_keys to authenticated;
grant all on public.kv_capture_keys to service_role;
drop policy if exists kv_capture_keys_own on public.kv_capture_keys;
create policy kv_capture_keys_own on public.kv_capture_keys for all to authenticated
  using (fh_private.live_session() and user_id = auth.uid()) with check (fh_private.live_session() and user_id = auth.uid());

create or replace function public.kv_capture(p_key_hash text, p_kind text, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner uuid; existing jsonb; new_id uuid;
begin
  update public.kv_capture_keys set last_used_at = now() where key_hash = p_key_hash returning user_id into owner;
  if owner is null then return null; end if;
  if p_kind in ('video', 'link') then
    select jsonb_build_object('type', i.type, 'id', i.id, 'existing', true) into existing from fh_private.kv_items(array[owner]) i
      where i.url is not null and fh_private.kv_url_key(i.url) = fh_private.kv_url_key(p_text) limit 1;
    if existing is not null then return existing; end if;
  end if;
  if p_kind = 'video' then insert into public.kv_videos(user_id, url, title, transcript_status, created_at) values (owner, p_text, p_text, 'pending', now()) returning id into new_id;
  elsif p_kind = 'link' then insert into public.kv_links(user_id, url, title, created_at) values (owner, p_text, p_text, now()) returning id into new_id;
  elsif p_kind = 'note' then insert into public.kv_notes(user_id, content, created_at) values (owner, p_text, now()) returning id into new_id;
  else raise exception 'Invalid kind' using errcode = '22023'; end if;
  return jsonb_build_object('type', p_kind, 'id', new_id, 'existing', false);
end $$;

-- KI-Assistenten (knowledge-mcp): gleiche Suche, weiterhin nur eigenes und
-- ausdrücklich für KI freigegebenes Wissen.
create or replace function public.kv_mcp_find(p_query text, p_types text[] default null, p_limit integer default 30, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare owners uuid[] := fh_private.kv_ai_owners(); result jsonb;
  lim integer := least(greatest(coalesce(p_limit, 30), 1), 50); off integer := greatest(coalesce(p_offset, 0), 0);
begin
  if cardinality(owners) = 0 then raise exception 'Unauthenticated' using errcode = '42501'; end if;
  with found as (
    select i.*, h.score, h.fuzzy from fh_private.kv_match(owners, p_query) h
    join fh_private.kv_items(owners) i on i.type = h.type and i.id = h.id
    where p_types is null or i.type = any(p_types) or (i.type = 'video' and 'video_segment' = any(p_types))
  ), page as (select * from found order by score desc, created_at desc nulls last, id limit lim offset off)
  select jsonb_build_object('total', (select count(*) from found), 'has_more', (select count(*) from found) > off + lim,
    'offset', off, 'limit', lim, 'similar_spelling_only', coalesce((select bool_or(fuzzy) from found), false),
    'results', coalesce((select jsonb_agg(jsonb_build_object('type', p.type, 'id', p.id, 'title', p.title, 'url', p.url,
      'topics', p.topics, 'created_at', p.created_at, 'snippet', left(p.body, 400),
      'saved_by', (select m.display_name from public.fh_members m where m.user_id = p.owner_id limit 1),
      'spoken', case when p.type = 'video' then (select jsonb_build_object('start_time', s.start_time, 'text', s.text) from fh_private.kv_spoken_hit(p.id, p_query) s) end
    ) order by p.score desc, p.created_at desc nulls last, p.id) from page p), '[]'::jsonb)) into result;
  return result;
end $$;

create or replace function public.kv_mcp_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare owners uuid[] := fh_private.kv_ai_owners(); result jsonb;
begin
  if cardinality(owners) = 0 then raise exception 'Unauthenticated' using errcode = '42501'; end if;
  with i as materialized (select x.*, (select m.display_name from public.fh_members m where m.user_id = x.owner_id limit 1) as person
    from fh_private.kv_items(owners) x),
  t as (select i.person, topic, count(*) as total, count(*) filter (where i.created_at > now() - interval '90 days') as recent,
      max(i.created_at)::date as latest,
      (array_agg(i.title order by i.created_at desc nulls last) filter (where i.title is not null))[1:5] as examples
    from i cross join lateral unnest(i.topics) topic group by i.person, topic)
  select jsonb_build_object(
    'people', coalesce((select jsonb_agg(jsonb_build_object('name', p.person, 'entries', p.n, 'last_saved', p.latest,
      'interests', (select jsonb_agg(jsonb_build_object('topic', t.topic, 'entries', t.total, 'last_90_days', t.recent, 'latest', t.latest, 'examples', t.examples) order by t.total desc)
        from t where t.person is not distinct from p.person),
      'recent', (select jsonb_agg(jsonb_build_object('type', r.type, 'id', r.id, 'title', r.title, 'saved', r.created_at::date) order by r.created_at desc nulls last)
        from (select * from i where i.person is not distinct from p.person order by i.created_at desc nulls last limit 15) r)))
      from (select person, count(*) as n, max(created_at)::date as latest from i group by person) p), '[]'::jsonb)) into result;
  return result;
end $$;

do $$ declare f text; begin
  foreach f in array array[
    'fh_private.kv_fold(text)','fh_private.kv_clean_title(text,text,text)','fh_private.kv_url_key(text)','fh_private.kv_topics(text,text)',
    'fh_private.kv_visible_owners()','fh_private.kv_ai_owners()','fh_private.kv_items(uuid[])','fh_private.kv_terms(text)',
    'fh_private.kv_word_hit(text,text,text,text[])','fh_private.kv_match(uuid[],text)','fh_private.kv_spoken_hit(uuid,text)','fh_private.kv_preview_visible(text)',
    'public.kv_library(text,text,uuid,text,integer,integer)','public.kv_library_item(text,uuid)','public.kv_find_url(text)',
    'public.kv_preview_claim(integer,uuid,uuid[])','public.kv_preview_save(text,uuid,text,text,text)','public.kv_capture(text,text,text)',
    'public.kv_mcp_find(text,text[],integer,integer)','public.kv_mcp_overview()'] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated';
  end loop;
end $$;
grant execute on function fh_private.kv_preview_visible(text) to authenticated;
grant execute on function public.kv_library(text,text,uuid,text,integer,integer), public.kv_library_item(text,uuid),
  public.kv_find_url(text), public.kv_mcp_find(text,text[],integer,integer), public.kv_mcp_overview() to authenticated;
grant execute on function public.kv_preview_claim(integer,uuid,uuid[]), public.kv_preview_save(text,uuid,text,text,text),
  public.kv_capture(text,text,text) to service_role;

-- Videos, die früher unter «Links» gelandet sind, werden sonst nie
-- transkribiert. Kopie, nichts wird gelöscht; die Bibliothek zeigt sie einmal.
insert into public.kv_videos (user_id, url, title, description, notes, person_id, category_id, transcript_status, created_at)
  select distinct on (l.user_id, fh_private.kv_url_key(l.url)) l.user_id, l.url, coalesce(l.title, l.url), l.description, l.notes, l.person_id, l.category_id, 'pending', l.created_at
  from public.kv_links l
  where l.url ~* '^https://(www\.|m\.)?(facebook\.com/(share/[rv]|reel)/|fb\.watch/|youtu\.be/|youtube\.com/(watch|shorts))'
    and not exists (select 1 from public.kv_videos v where v.user_id = l.user_id and fh_private.kv_url_key(v.url) = fh_private.kv_url_key(l.url))
  order by l.user_id, fh_private.kv_url_key(l.url), l.created_at;

-- Holt fehlende Vorschaubilder im Hintergrund: je Lauf höchstens acht Einträge,
-- je Eintrag höchstens fünf Versuche. Ohne offene Einträge entfällt der Aufruf.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('family-hub-previews', '* * * * *', $job$
      select net.http_post(
        url := 'https://nixakeaiibzhesdwtelw.supabase.co/functions/v1/knowledge-inbox',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'x-cron-token', (select decrypted_secret from vault.decrypted_secrets where name = 'family_hub_cron')),
        body := '{"action":"sweep"}'::jsonb, timeout_milliseconds := 50000)
      where exists (select 1 from public.kv_videos where preview_path is null and preview_attempts < 5 and preview_next_at <= now())
         or exists (select 1 from public.kv_links where preview_path is null and preview_attempts < 5 and preview_next_at <= now());
    $job$);
  end if;
end $$;
