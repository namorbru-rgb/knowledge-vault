-- Wissen: Auswertung gespeicherter Links nach Romans Skill «wissens-link»
-- (Zusammenfassung, Kernaussagen, Anleitung, geprüfte Behauptungen).
-- Rein additiv: Die Einträge selbst werden nur gelesen, nie verändert.
-- Eigene Notizen, Fotos, Dokumente und Gesundheitseinträge gehören nicht dazu.
-- Läuft mit und ohne 20261227130000_knowledge_library.sql.

create table if not exists public.kv_insights (
  item_type text not null check (item_type in ('video','link')),
  item_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  -- empty: zu wenig lesbarer Inhalt, wird nicht ausgewertet
  status text not null default 'running' check (status in ('running','done','empty','failed')),
  -- Faktenprüfung mit Websuche: automatisch bei Neuem, sonst auf Knopfdruck
  check_status text not null default 'none' check (check_status in ('none','open','wanted','running','done','failed')),
  result jsonb not null default '{}',
  transcript text,
  search_text text not null default '',
  had_transcript boolean not null default false,
  attempts integer not null default 0,
  next_at timestamptz not null default now(),
  lease_until timestamptz,
  cost numeric not null default 0,
  model text,
  error_code text,
  created_at timestamptz not null default now(),
  analysed_at timestamptz,
  checked_at timestamptz,
  primary key (item_type, item_id)
);
create index if not exists kv_insights_user on public.kv_insights(user_id);
alter table public.kv_insights enable row level security;
revoke all on public.kv_insights from public, anon, authenticated;
grant select, insert, update, delete on public.kv_insights to service_role;

-- Wird der Eintrag gelöscht, verschwindet auch seine Auswertung.
create or replace function fh_private.kv_insight_forget() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.kv_insights where item_id = old.id and item_type = case tg_table_name when 'kv_videos' then 'video' else 'link' end;
  return old;
end $$;
drop trigger if exists kv_insight_forget on public.kv_videos;
create trigger kv_insight_forget after delete on public.kv_videos for each row execute function fh_private.kv_insight_forget();
drop trigger if exists kv_insight_forget on public.kv_links;
create trigger kv_insight_forget after delete on public.kv_links for each row execute function fh_private.kv_insight_forget();

-- Gleiche Sicht wie fh_knowledge_feed: eigenes und in der Familie geteiltes Wissen.
create or replace function fh_private.kv_insight_owners() returns uuid[]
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

create or replace function fh_private.kv_insight_fold(p_text text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select replace(translate(lower(coalesce(p_text, '')), 'äöüàâáéèêëîïíôóûùúçñ', 'aouaaaeeeeiiioouuucn'), 'ß', 'ss')
$$;

create or replace function public.kv_insight(p_type text, p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', i.status, 'check_status', i.check_status, 'result', i.result,
    'transcript', i.transcript, 'analysed_at', i.analysed_at, 'checked_at', i.checked_at)
  from public.kv_insights i
  where i.item_type = p_type and i.item_id = p_id and i.user_id = any(fh_private.kv_insight_owners())
$$;

-- «Behauptungen prüfen»: merkt den Wunsch vor, der nächste Lauf erledigt ihn.
create or replace function public.kv_insight_request_check(p_type text, p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  update public.kv_insights i set check_status = 'wanted', attempts = 0, next_at = now()
  where i.item_type = p_type and i.item_id = p_id and i.user_id = any(fh_private.kv_insight_owners())
    and i.status = 'done' and i.check_status in ('open','failed');
  select i.check_status into v from public.kv_insights i
  where i.item_type = p_type and i.item_id = p_id and i.user_id = any(fh_private.kv_insight_owners());
  return v;
end $$;

-- Einträge, in deren Titel, Text, Auswertung oder Transkript alle Wörter vorkommen.
create or replace function public.kv_insight_search(p_query text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with words as (
    select distinct w from regexp_split_to_table(fh_private.kv_insight_fold(left(p_query, 200)), '[^[:alnum:]]+') w where length(w) > 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('type', i.item_type, 'id', i.item_id)), '[]')
  from public.kv_insights i
  where i.user_id = any(fh_private.kv_insight_owners()) and i.status = 'done'
    and exists (select 1 from words) and not exists (select 1 from words where strpos(i.search_text, w) = 0)
$$;

-- Nächste Arbeit für die Function knowledge-insight. Frische Einträge zuerst,
-- dann der Bestand. Tagesgrenzen halten die Kosten klein.
create or replace function public.kv_insight_claim(p_limit integer default 3) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare jobs jsonb := '[]'; r record; lim integer := least(greatest(coalesce(p_limit, 3), 1), 5); used integer;
begin
  if not pg_try_advisory_xact_lock(hashtext('kv_insight_claim')) then return jobs; end if;
  -- Guthaben oder Limit eben erst aufgebraucht: eine Stunde lang gar nichts anfragen.
  if exists (select 1 from public.kv_insights where next_at > now() + interval '5 hours') then return jobs; end if;
  update public.kv_insights set
    check_status = case when check_status = 'running' then case when attempts >= 3 then 'failed' else 'wanted' end else check_status end,
    status = case when status = 'running' and attempts >= 3 then 'failed' else status end,
    error_code = 'LEASE_EXPIRED', lease_until = null, next_at = now() + interval '10 minutes'
  where lease_until < now();

  select count(*) into used from public.kv_insights where checked_at > now() - interval '1 day';
  for r in
    select i.item_type, i.item_id, i.result from public.kv_insights i
    where i.check_status = 'wanted' and i.status = 'done' and i.next_at <= now() and i.lease_until is null
    order by i.next_at limit least(lim, greatest(60 - used, 0)) for update skip locked
  loop
    update public.kv_insights set check_status = 'running', attempts = attempts + 1, lease_until = now() + interval '6 minutes'
      where item_type = r.item_type and item_id = r.item_id;
    jobs := jobs || jsonb_build_object('mode', 'check', 'type', r.item_type, 'id', r.item_id, 'claims', r.result->'behauptungen');
  end loop;

  select count(*) into used from public.kv_insights where analysed_at > now() - interval '1 day';
  for r in
    with items as (
      select 'video'::text as type, v.id, v.user_id, v.url, v.title, v.description, null::text as main_text, v.created_at,
        v.transcript_status = 'done' as spoken,
        -- YouTube wertet das Modell direkt aus; sonst auf das Transkript warten, höchstens einen Tag.
        v.transcript_status in ('done','error') or v.url ~* '^https?://([a-z]+\.)?(youtube\.com|youtu\.be)/' or v.created_at < now() - interval '1 day' as ready
      from public.kv_videos v
      union all
      select 'link', l.id, l.user_id, l.url, l.title, l.description, l.main_text, l.created_at, false,
        l.status in ('done','error') or l.created_at < now() - interval '1 hour'
      from public.kv_links l
      -- Aus dem Linkarchiv übernommene Einträge hat der Skill schon ausgewertet.
      where coalesce(l.summary, '') !~ ' · Linkarchiv · K-'
    )
    select t.*, i.item_id is not null as known from items t
    left join public.kv_insights i on i.item_type = t.type and i.item_id = t.id
    where t.ready and t.url is not null and coalesce(t.created_at, '-infinity') < now() - interval '1 minute' and (
      i.item_id is null
      or (i.status = 'running' and i.lease_until is null and i.next_at <= now() and i.attempts < 3)
      or (i.status in ('done','empty') and t.spoken and not i.had_transcript and i.check_status <> 'running' and i.next_at <= now()))
    order by t.created_at desc nulls last limit least(lim - jsonb_array_length(jobs), greatest(600 - used, 0))
  loop
    insert into public.kv_insights as i (item_type, item_id, user_id, attempts, lease_until, had_transcript)
      values (r.type, r.id, r.user_id, 1, now() + interval '6 minutes', r.spoken)
      on conflict (item_type, item_id) do update set status = 'running', attempts = case when i.status = 'running' then i.attempts + 1 else 1 end,
        lease_until = excluded.lease_until, had_transcript = excluded.had_transcript;
    jobs := jobs || jsonb_build_object('mode', 'analyse', 'type', r.type, 'id', r.id, 'url', r.url,
      'title', left(r.title, 500), 'description', left(r.description, 8000), 'main_text', left(r.main_text, 30000),
      'spoken', (select left(string_agg(s.text, ' ' order by s.start_time), 40000) from public.kv_video_segments s where r.type = 'video' and s.video_id = r.id));
  end loop;
  return jobs;
end $$;

create or replace function public.kv_insight_save(p_type text, p_id uuid, p_result jsonb, p_transcript text, p_model text, p_cost numeric)
returns boolean language plpgsql security definer set search_path = '' as $$
declare head text; fresh boolean; claims boolean := jsonb_array_length(coalesce(p_result->'behauptungen', '[]')) > 0;
begin
  if p_type = 'video' then
    select concat_ws(' ', v.title, v.description, (select string_agg(s.text, ' ' order by s.start_time) from public.kv_video_segments s where s.video_id = v.id)),
      v.created_at > now() - interval '2 days' into head, fresh from public.kv_videos v where v.id = p_id;
  else
    select concat_ws(' ', l.title, l.description, l.main_text), l.created_at > now() - interval '2 days' into head, fresh from public.kv_links l where l.id = p_id;
  end if;
  if not found then return false; end if;
  update public.kv_insights set status = case when p_result is null then 'empty' else 'done' end,
    result = coalesce(p_result, '{}'), transcript = nullif(left(p_transcript, 150000), ''),
    search_text = left(fh_private.kv_insight_fold(concat_ws(' ', head, p_result->>'titel', p_result->>'zusammenfassung',
      (select string_agg(x, ' ') from jsonb_array_elements_text(coalesce(p_result->'kernaussagen', '[]')) x),
      (select string_agg(x, ' ') from jsonb_array_elements_text(coalesce(p_result->'schlagworte', '[]')) x),
      (select string_agg(x, ' ') from jsonb_array_elements_text(coalesce(p_result->'zutaten', '[]')) x), p_transcript)), 200000),
    check_status = case when not claims then 'none' when fresh then 'wanted' else 'open' end,
    attempts = 0, next_at = now(), lease_until = null, analysed_at = now(), model = p_model, cost = cost + coalesce(p_cost, 0), error_code = null
  where item_type = p_type and item_id = p_id and status = 'running';
  return found;
end $$;

create or replace function public.kv_insight_save_check(p_type text, p_id uuid, p_claims jsonb, p_cost numeric)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.kv_insights set result = jsonb_set(result, '{behauptungen}', p_claims), check_status = 'done', checked_at = now(),
    attempts = 0, lease_until = null, cost = cost + coalesce(p_cost, 0), error_code = null
  where item_type = p_type and item_id = p_id and check_status = 'running';
  return found;
end $$;

-- p_pause: Guthaben oder Limit des Anbieters aufgebraucht; zählt nicht als Versuch.
create or replace function public.kv_insight_fail(p_type text, p_id uuid, p_mode text, p_code text, p_pause boolean, p_cost numeric default 0)
returns void language sql security definer set search_path = '' as $$
  update public.kv_insights set error_code = left(p_code, 80), lease_until = null, cost = cost + coalesce(p_cost, 0),
    attempts = attempts - case when p_pause then 1 else 0 end,
    next_at = now() + case when p_pause then interval '6 hours' else interval '20 minutes' end,
    status = case when p_mode = 'analyse' and not p_pause and attempts >= 3 then 'failed' else status end,
    check_status = case when p_mode <> 'check' then check_status when not p_pause and attempts >= 3 then 'failed' else 'wanted' end
  where item_type = p_type and item_id = p_id
$$;

do $$ declare f text; begin
  foreach f in array array['fh_private.kv_insight_forget()','fh_private.kv_insight_owners()','fh_private.kv_insight_fold(text)',
    'public.kv_insight(text,uuid)','public.kv_insight_request_check(text,uuid)','public.kv_insight_search(text)','public.kv_insight_claim(integer)',
    'public.kv_insight_save(text,uuid,jsonb,text,text,numeric)','public.kv_insight_save_check(text,uuid,jsonb,numeric)',
    'public.kv_insight_fail(text,uuid,text,text,boolean,numeric)'] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated';
  end loop;
end $$;
grant execute on function public.kv_insight(text,uuid), public.kv_insight_request_check(text,uuid), public.kv_insight_search(text) to authenticated;
grant execute on function public.kv_insight_claim(integer), public.kv_insight_save(text,uuid,jsonb,text,text,numeric),
  public.kv_insight_save_check(text,uuid,jsonb,numeric), public.kv_insight_fail(text,uuid,text,text,boolean,numeric) to service_role;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('family-hub-insights', '* * * * *', $job$
      select net.http_post(
        url := 'https://nixakeaiibzhesdwtelw.supabase.co/functions/v1/knowledge-insight',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'x-cron-token', (select decrypted_secret from vault.decrypted_secrets where name = 'family_hub_cron')),
        body := '{}'::jsonb, timeout_milliseconds := 10000);
    $job$);
  end if;
end $$;
