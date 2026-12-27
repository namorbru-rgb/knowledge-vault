-- Family Hub: contracts, insurance, running costs and tax deadlines as one
-- area (fh_resources.kind = 'contract'). expires_on holds the next deadline.
-- Access, sharing and audit stay as they are for every other entry.
-- Additive and safe to run twice; no existing row is changed.

-- Extends the current list, so kinds added by other migrations survive.
do $$
declare v_kinds text[];
begin
  select array_agg(distinct m[1]) into v_kinds
  from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
  where c.conrelid = 'public.fh_resources'::regclass and c.conname = 'fh_resources_kind_check';
  if v_kinds is null then raise exception 'fh_resources_kind_check fehlt'; end if;
  if not 'contract' = any(v_kinds) then
    alter table public.fh_resources drop constraint fh_resources_kind_check;
    execute 'alter table public.fh_resources add constraint fh_resources_kind_check check (kind in ('
      || (select string_agg(quote_literal(k), ',') from unnest(v_kinds || array['contract']) k) || '))';
  end if;
end $$;

alter table public.fh_resources drop constraint if exists fh_contract_details;
alter table public.fh_resources add constraint fh_contract_details check (
  kind <> 'contract' or (
    coalesce(details->>'category','') in ('insurance','contract','finance','tax','accounting')
    and coalesce(details->>'interval','') in ('monthly','quarterly','half_yearly','yearly','once')
    and (coalesce(jsonb_typeof(details->'amount'),'null') = 'null'
      or (jsonb_typeof(details->'amount') = 'number' and (details->>'amount')::numeric between 0 and 100000000))
    and length(details::text) <= 20000
  )
);

-- Same reminders as before, plus contract deadlines: 30, 7 and 1 day ahead at
-- 09:00 device time, for the owner and everyone the entry is shared with.
create or replace function public.fh_queue_reminders(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer; begin
 with candidates as (
  select r.id resource_id,s.id subscription_id,r.occurred_at scheduled_at
  from public.fh_resources r join public.fh_push_subscriptions s on s.user_id=r.owner_id
  where r.kind in ('reminder','visit','examination') and (r.details->'notify') is distinct from 'false'::jsonb
   and r.occurred_at between p_now-interval '5 minutes' and p_now
  union all
  select r.id,s.id,(((p_now at time zone s.timezone)::date)::text || ' ' || slot.value)::timestamp at time zone s.timezone
  from public.fh_resources r join public.fh_push_subscriptions s on s.user_id=r.owner_id
  cross join lateral jsonb_array_elements_text(case when r.kind='medication' then r.details->'slots' else '[]'::jsonb end) slot(value)
  where r.kind='medication' and (r.details->'notify') is distinct from 'false'::jsonb
   and (r.occurred_at at time zone s.timezone)::date<=(p_now at time zone s.timezone)::date
   and not exists(select 1 from public.fh_doses d where d.resource_id=r.id and d.day=(p_now at time zone s.timezone)::date and d.slot=slot.value)
  union all
  select r.id,s.id,(r.expires_on-ahead.days+time '09:00') at time zone s.timezone
  from public.fh_resources r
  join public.fh_push_subscriptions s on s.user_id=r.owner_id
   or exists(select 1 from public.fh_grants g where g.resource_id=r.id and g.recipient_id=s.user_id)
  cross join (values(30),(7),(1)) ahead(days)
  where r.kind='contract' and r.expires_on is not null and (r.details->'notify') is distinct from 'false'::jsonb
 ), due as (select * from candidates where scheduled_at between p_now-interval '5 minutes' and p_now)
 insert into fh_private.push_outbox(subscription_id,resource_id,scheduled_at)
 select subscription_id,resource_id,scheduled_at from due on conflict do nothing;
 get diagnostics n=row_count; return n;
end $$;
