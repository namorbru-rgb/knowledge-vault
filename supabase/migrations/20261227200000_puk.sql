-- Family Hub: conversation with Puk, the personal assistant of one account.
-- Only the function family-puk (service role) reads or writes here. Nobody else in the
-- family can see that these tables hold anything. Additive and safe to run twice.

-- One row per account that may talk to Puk. Delete the row to disconnect at once.
-- bridge_hash is the SHA-256 of the key that only the bridge on the server knows.
create table if not exists public.fh_puk_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  bridge_hash text unique check (bridge_hash ~ '^[0-9a-f]{64}$'),
  seen_at timestamptz
);
create table if not exists public.fh_puk_messages (
  id uuid primary key,
  user_id uuid not null references public.fh_puk_access(user_id) on delete cascade,
  question text not null check (length(question) between 1 and 4000),
  answer text check (length(answer) <= 20000),
  status text not null default 'waiting' check (status in ('waiting','working','done','failed')),
  created_at timestamptz not null default clock_timestamp(),
  claimed_at timestamptz
);
create index if not exists fh_puk_messages_user on public.fh_puk_messages(user_id, created_at);
alter table public.fh_puk_access enable row level security;
alter table public.fh_puk_messages enable row level security;
revoke all on public.fh_puk_access, public.fh_puk_messages from public, anon, authenticated;
grant select, insert, update, delete on public.fh_puk_access, public.fh_puk_messages to service_role;

-- Hands the oldest question to the bridge, one at a time and never twice: Puk can act, so an
-- unclear outcome is reported and not repeated. Old questions expire instead of running late.
create or replace function public.fh_puk_claim(p_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_row public.fh_puk_messages; begin
  -- The row lock keeps two requests from claiming at the same time.
  select user_id into v_user from public.fh_puk_access where bridge_hash = p_hash for update;
  if v_user is null then return null; end if;
  update public.fh_puk_access set seen_at = clock_timestamp() where user_id = v_user;
  update public.fh_puk_messages set status = 'failed' where user_id = v_user
    and ((status = 'waiting' and created_at < clock_timestamp() - interval '5 minutes')
      or (status = 'working' and claimed_at < clock_timestamp() - interval '12 minutes'));
  if not exists (select 1 from public.fh_puk_messages where user_id = v_user and status = 'working') then
    select * into v_row from public.fh_puk_messages where user_id = v_user and status = 'waiting' order by created_at limit 1;
  end if;
  if v_row.id is null then return '{}'::jsonb; end if;
  update public.fh_puk_messages set status = 'working', claimed_at = clock_timestamp() where id = v_row.id;
  return jsonb_build_object('id', v_row.id, 'question', v_row.question);
end $$;

create or replace function public.fh_puk_answer(p_hash text, p_id uuid, p_answer text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.fh_puk_messages m set status = case when nullif(btrim(p_answer), '') is null then 'failed' else 'done' end,
    answer = nullif(left(btrim(p_answer), 20000), '')
  from public.fh_puk_access a
  where a.bridge_hash = p_hash and m.user_id = a.user_id and m.id = p_id and m.claimed_at is not null and m.status in ('working','failed');
  return found;
end $$;
revoke all on function public.fh_puk_claim(text), public.fh_puk_answer(text, uuid, text) from public, anon, authenticated;
grant execute on function public.fh_puk_claim(text), public.fh_puk_answer(text, uuid, text) to service_role;
