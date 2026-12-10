-- Long-window chat quota: 50 answers per signed-in user, 10 per address for
-- guests, over any five hours.
--
-- The per-minute limits in backend/ratelimit.py live in process memory, so a
-- restart or a second worker resets them. This table is the durable half: the
-- backend reserves one row per answer, and the row outlives the process.
--
-- `subject` is `user:<uuid>` or `ip:<HMAC-SHA256 of the address>`. The address
-- digest is keyed with the server's service secret; a bare hash of an IPv4
-- address can be reversed by enumerating the address space. Raw addresses are
-- never stored. Guests are keyed by address rather than by their short-lived
-- guest id, because minting a new guest id is free and would otherwise reset
-- the cap.
--
-- Rows older than 24 hours are deleted by consume_chat_quota(), so the table
-- stays bounded without a pg_cron dependency. The sweep keeps at least the
-- caller's window, so a configured window longer than 24 hours still counts
-- every row it is meant to.

create table if not exists public.chat_usage (
  id bigserial primary key,
  subject text not null,
  created_at timestamptz not null default now()
);

create index if not exists chat_usage_subject_created_at
  on public.chat_usage (subject, created_at);

-- consume_chat_quota() sweeps old rows across every subject, so the cleanup
-- predicate needs its own index too.
create index if not exists chat_usage_created_at
  on public.chat_usage (created_at);

alter table public.chat_usage enable row level security;

-- No policies: only the service role may touch the table, and only through the
-- two functions below. This also removes the default grants new public tables
-- receive in this project.
revoke all on table public.chat_usage from public, anon, authenticated;

create or replace function public.consume_chat_quota(
  p_subject text,
  p_limit int,
  p_window interval
)
returns table (allowed boolean, used int, reset_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used int;
  v_allowed boolean := false;
  v_reset timestamptz;
begin
  if p_subject is null or btrim(p_subject) = '' then
    raise exception 'p_subject must not be empty' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 0 then
    raise exception 'p_limit must be zero or greater' using errcode = '22023';
  end if;
  if p_window is null or p_window <= interval '0' then
    raise exception 'p_window must be positive' using errcode = '22023';
  end if;

  -- One transaction per request. The lock makes the count-then-insert atomic
  -- for a subject, so two simultaneous answers cannot both take the last slot.
  perform pg_advisory_xact_lock(hashtext(p_subject));

  -- Keep the table bounded. A global sweep is cheap on this small table and
  -- also removes rows for subjects nobody asks about again. Never delete rows
  -- the caller's own window still needs: a 48-hour window must not be pruned
  -- at 24 hours.
  delete from public.chat_usage
   where created_at < now() - greatest(interval '24 hours', p_window);

  select count(*), min(created_at) + p_window
    into v_used, v_reset
    from public.chat_usage
   where subject = p_subject
     and created_at > now() - p_window;

  if v_used < p_limit then
    insert into public.chat_usage (subject) values (p_subject);
    v_allowed := true;
    v_used := v_used + 1;

    -- The new row can be the oldest one, so recompute after the insert.
    select min(created_at) + p_window
      into v_reset
      from public.chat_usage
     where subject = p_subject
       and created_at > now() - p_window;
  end if;

  return query select v_allowed, v_used, v_reset;
end $$;

create or replace function public.refund_chat_quota(p_subject text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_subject is null or btrim(p_subject) = '' then
    return;
  end if;

  -- Same lock as consume, so a refund cannot race a reservation and remove
  -- the row it just inserted.
  perform pg_advisory_xact_lock(hashtext(p_subject));

  delete from public.chat_usage
   where id = (
     select id
       from public.chat_usage
      where subject = p_subject
      order by created_at desc, id desc
      limit 1
   );
end $$;

-- Functions are created with EXECUTE granted to PUBLIC by default. Remove
-- that from every non-service role, then grant the one role the backend uses.
revoke all on function public.consume_chat_quota(text, int, interval)
  from public, anon, authenticated;
revoke all on function public.refund_chat_quota(text)
  from public, anon, authenticated;
grant execute on function public.consume_chat_quota(text, int, interval) to service_role;
grant execute on function public.refund_chat_quota(text) to service_role;
