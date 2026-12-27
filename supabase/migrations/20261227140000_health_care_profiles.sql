-- Family Hub: profiles without an account that are cared for jointly
-- (kv_persons.fh_kind = 'care'), short state notes (kind = 'note') and
-- complaints without a mandatory intensity.
--
-- Reading: for 'care' profiles only, everyone listed in fh_profile_care may
-- read and edit all entries. 'self' and 'child' profiles keep their rule:
-- delegation allows recording, never reading older private entries.
-- Additive and safe to run twice; no existing row is changed.

alter table public.kv_persons drop constraint if exists kv_persons_fh_kind_check;
alter table public.kv_persons add constraint kv_persons_fh_kind_check
  check (fh_kind in ('legacy','self','child','care'));

-- Extends the current list instead of replacing it, so kinds added by other
-- migrations survive.
do $$
declare v_kinds text[];
begin
  select array_agg(distinct m[1]) into v_kinds
  from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
  where c.conrelid = 'public.fh_resources'::regclass and c.conname = 'fh_resources_kind_check';
  if v_kinds is null then raise exception 'fh_resources_kind_check fehlt'; end if;
  if not 'note' = any(v_kinds) then
    alter table public.fh_resources drop constraint fh_resources_kind_check;
    execute 'alter table public.fh_resources add constraint fh_resources_kind_check check (kind in ('
      || (select string_agg(quote_literal(k), ',') from unnest(v_kinds || array['note']) k) || '))';
  end if;
end $$;

create or replace function fh_private.can_record_for(p_person uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select fh_private.live_session() and exists (
    select 1 from public.kv_persons p
    where p.id = p_person and p.fh_kind in ('self','child','care') and (
      p.user_id = auth.uid()
      or exists (
        select 1 from public.fh_profile_care c
        join public.fh_members mine on mine.user_id = auth.uid()
        join public.fh_members owner_member on owner_member.user_id = p.user_id
          and owner_member.family_id = mine.family_id
        where c.person_id = p.id and c.caregiver_id = auth.uid()
      )
    )
  );
$$;
revoke all on function fh_private.can_record_for(uuid) from public,anon,authenticated;

create or replace function fh_private.cares_for(p_person uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select fh_private.can_record_for(p_person)
    and exists (select 1 from public.kv_persons p where p.id = p_person and p.fh_kind = 'care');
$$;
revoke all on function fh_private.cares_for(uuid) from public,anon;
grant execute on function fh_private.cares_for(uuid) to authenticated;

create or replace function fh_private.access(p_id uuid, p_write boolean default false)
returns boolean language sql stable security definer set search_path = ''
as $$
  select fh_private.live_session() and exists (
    select 1 from public.fh_resources r where r.id = p_id and (
      r.owner_id = auth.uid()
      or exists (
        select 1 from public.fh_grants g
        where g.resource_id = r.id and g.recipient_id = auth.uid()
          and (not p_write or g.permission = 'edit')
      )
      or fh_private.cares_for(r.person_id)
    )
  );
$$;

drop policy if exists fh_resource_create on public.fh_resources;
create policy fh_resource_create on public.fh_resources for insert to authenticated with check (
  owner_id = auth.uid() and exists (
    select 1 from public.kv_persons p
    where p.id = person_id and p.user_id = auth.uid() and p.fh_kind in ('self','child','care')
  )
);
-- Caregivers may take back entries of a 'care' profile that they recorded.
-- Files stay with the owner, because only the owner can delete from Storage.
drop policy if exists fh_resource_delete on public.fh_resources;
create policy fh_resource_delete on public.fh_resources for delete to authenticated using (
  owner_id = auth.uid()
  or (kind <> 'document' and details->>'entered_by' = auth.uid()::text and fh_private.cares_for(person_id))
);

drop policy if exists fh_care_insert on public.fh_profile_care;
create policy fh_care_insert on public.fh_profile_care for insert to authenticated with check (
  fh_private.live_session()
  and exists (
    select 1 from public.kv_persons p
    join public.fh_members owner_m on owner_m.user_id = p.user_id
    join public.fh_members guest_m on guest_m.family_id = owner_m.family_id and guest_m.user_id = caregiver_id
    where p.id = person_id and p.user_id = auth.uid()
      and p.fh_kind in ('self','child','care') and caregiver_id <> auth.uid()
  )
);

create or replace function public.fh_selectable_profiles()
returns table (id uuid, name text, fh_kind text, profile_owner_id uuid)
language sql stable security definer set search_path = ''
as $$
  select p.id,p.name,p.fh_kind,p.user_id
  from public.kv_persons p
  where p.fh_kind in ('self','child','care')
    and fh_private.can_record_for(p.id)
  order by case when p.user_id = auth.uid() and p.fh_kind = 'self' then 0
                when p.fh_kind = 'care' then 1
                when p.fh_kind = 'self' then 2 else 3 end,p.name;
$$;

create or replace function public.fh_create_for_person(
  p_person uuid, p_kind text, p_title text,
  p_at timestamptz, p_intensity integer, p_details jsonb
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
  v_fh_kind text;
  v_record uuid;
begin
  if not fh_private.can_record_for(p_person) then
    raise exception 'Für dieses Profil ist keine Freigabe vorhanden.' using errcode='42501';
  end if;
  select user_id,fh_kind into v_owner,v_fh_kind from public.kv_persons where id = p_person;
  if v_owner is null then raise exception 'Profil nicht vorhanden.'; end if;
  if p_kind not in ('symptom','case','visit','hospital','examination','prescription','medication','nutrition','reminder','note')
    or length(btrim(coalesce(p_title,''))) not between 1 and 200
    or p_at is null
    or p_at > now() + interval '5 years'
    or p_at < now() - interval '100 years'
    or jsonb_typeof(p_details) is distinct from 'object'
    or length(p_details::text) > 20000
    or p_intensity not between 0 and 10
  then raise exception 'Ungültiger Gesundheitseintrag.'; end if;

  insert into public.fh_resources (
    owner_id,person_id,kind,title,occurred_at,intensity,details
  ) values (
    v_owner,p_person,p_kind,btrim(p_title),p_at,p_intensity,
    p_details || jsonb_build_object('entered_by',auth.uid())
  ) returning id into v_record;

  -- 'care' profiles are already readable through the care relation, and
  -- ending that relation must end access to every entry.
  if v_owner <> auth.uid() and v_fh_kind <> 'care' then
    insert into public.fh_grants(resource_id,recipient_id,permission)
    values(v_record,auth.uid(),'edit')
    on conflict(resource_id,recipient_id) do nothing;
  end if;
  return v_record;
end;
$$;

comment on table public.fh_profile_care is
  'Delegated care. self/child: may record, does not expose existing records. care: may read and edit all records of the profile.';

-- Live connection to records kept elsewhere in this database (med_*,
-- luzia_*, clone_wiki_pages, Storage). The app never gets rights on those
-- tables: fh_care_records checks the care relation and returns only rows of
-- the linked patient. Links are set by the operator, not by the app.
create table if not exists public.fh_care_sources (
  person_id uuid primary key references public.kv_persons(id) on delete cascade,
  patient_id uuid not null,
  patient_name text, -- as written in luzia_imaging, which has no patient id
  storage_prefix text check (storage_prefix ~ '^private/[a-z0-9-]+/$'),
  wiki_slug text,
  -- Older rows were reviewed and taken over by hand; newer ones appear by themselves.
  reviewed_at timestamptz not null default now()
);
alter table public.fh_care_sources enable row level security;
revoke all on public.fh_care_sources from public,anon,authenticated;

create or replace function fh_private.care_file(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.fh_care_sources s
    where starts_with(p_name, s.storage_prefix) and fh_private.cares_for(s.person_id)
  );
$$;
revoke all on function fh_private.care_file(text) from public,anon;
grant execute on function fh_private.care_file(text) to authenticated;

drop policy if exists fh_care_files_read on storage.objects;
create policy fh_care_files_read on storage.objects for select to authenticated
  using (bucket_id = 'kama-wissen' and fh_private.care_file(name));

create or replace function public.fh_care_records(p_person uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.fh_care_sources;
  v_entries jsonb; v_labs jsonb; v_medications jsonb; v_files jsonb; v_summary jsonb;
begin
  if not fh_private.cares_for(p_person) then
    raise exception 'Für dieses Profil ist keine Freigabe vorhanden.' using errcode='42501';
  end if;
  select * into s from public.fh_care_sources where person_id = p_person;
  if not found then return null; end if;

  select jsonb_agg(to_jsonb(e) order by e.occurred_at desc) into v_entries from (
    select 'med_events:' || m.id as id,
      case m.event_type when 'symptom' then 'symptom' when 'medication' then 'prescription'
        when 'image' then 'examination' when 'lab' then 'examination' when 'procedure' then 'examination' else 'note' end as kind,
      m.title, m.description as notes, null::text as body_region, m.event_time as occurred_at,
      coalesce(m.is_uncertain, false) as uncertain, m.created_at
    from public.med_events m where m.patient_id = s.patient_id and m.created_at > s.reviewed_at
    union all
    select 'luzia_imaging:' || i.id, 'examination',
      coalesce(nullif(i.study_description, ''), i.modality), concat_ws(E'\n\n', nullif(i.impression, ''), nullif(i.findings, '')),
      i.body_region, i.study_date::timestamp at time zone 'Europe/Zurich', false, i.created_at
    from public.luzia_imaging i
    where i.created_at > s.reviewed_at
      and i.patient_name = s.patient_name
    union all
    select 'med_symptoms:' || y.id, 'symptom', y.symptom_name, concat_ws(E'\n', nullif(y.duration_text, ''), nullif(y.notes, '')),
      y.localisation, coalesce(y.onset_at, y.created_at), false, y.created_at
    from public.med_symptoms y where y.patient_id = s.patient_id and y.created_at > s.reviewed_at
    union all
    select 'med_state_snapshots:' || z.id, 'note', 'Zustand', coalesce(nullif(z.summary_text, ''), z.general_condition),
      null, z.snapshot_date::timestamp at time zone 'Europe/Zurich', false, z.created_at
    from public.med_state_snapshots z where z.patient_id = s.patient_id and z.created_at > s.reviewed_at
  ) e
  where not exists (
    select 1 from public.fh_resources r where r.person_id = p_person and r.details->>'source' = e.id
  );

  select jsonb_agg(to_jsonb(l) order by l.at desc, l.name) into v_labs from (
    select v.parameter_name as name, coalesce(v.value_num::text, v.value_text) as value, v.unit, v.status,
      coalesce(v.ref_text, case when v.ref_low is not null and v.ref_high is not null then v.ref_low || '–' || v.ref_high end) as reference,
      v.sample_time as at, true as checked
    from public.med_lab_values v where v.patient_id = s.patient_id
    union all
    select x.data->>'parameter', x.data->>'value_text', x.data->>'unit', null, x.data->>'reference',
      x.event_date::timestamp at time zone 'Europe/Zurich', false
    from public.luzia_archive_extractions x
    join public.luzia_project_archives a on a.id = x.archive_id and a.patient_id = s.patient_id
    where x.category = 'photo_lab_value' and x.event_date ~ '^\d{4}-\d{2}-\d{2}$'
      and coalesce(x.data->>'parameter', '') <> '' and coalesce(x.data->>'value_text', '') <> ''
  ) l;

  select jsonb_agg(to_jsonb(d) order by d.active desc, d.name) into v_medications from (
    select c.drug_name as name, concat_ws(' ', c.dosage, c.unit) as dosage, c.frequency, c.indication,
      coalesce(c.is_active, false) and c.ended_at is null as active, c.started_at, c.ended_at, c.created_at as recorded_at
    from public.med_medication_courses c where c.patient_id = s.patient_id
  ) d;

  select jsonb_agg(to_jsonb(f) order by f.added_at desc, f.name) into v_files from (
    select o.name as path, regexp_replace(o.name, '^.*/', '') as name, o.created_at as added_at
    from storage.objects o
    where o.bucket_id = 'kama-wissen' and starts_with(o.name, s.storage_prefix)
      and lower(o.name) ~ '\.(jpe?g|png|webp|pdf|md|txt|csv)$'
  ) f;

  -- Only the leading section; the rest holds working notes.
  select jsonb_build_object('text', btrim(regexp_replace(split_part(E'\n' || w.content_md, E'\n## ', 2), '^[^\n]*\n', ''), E' \r\n'), 'updated_at', w.updated_at)
  into v_summary from public.clone_wiki_pages w where w.slug = s.wiki_slug limit 1;

  return jsonb_build_object('entries', coalesce(v_entries, '[]'), 'labs', coalesce(v_labs, '[]'),
    'medications', coalesce(v_medications, '[]'), 'files', coalesce(v_files, '[]'), 'summary', v_summary);
end;
$$;
revoke all on function public.fh_care_records(uuid) from public,anon;
grant execute on function public.fh_care_records(uuid) to authenticated;
