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
