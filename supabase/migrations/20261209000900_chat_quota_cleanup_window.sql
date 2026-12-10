-- Follow-up for projects where 20261209000800 was applied before the cleanup
-- window fix. Replacing the function is idempotent on a fresh database too.
--
-- The quota window can be configured longer than 24 hours. The cleanup must
-- never prune rows that window still counts, so it uses the larger of the
-- 24-hour retention floor and p_window.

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

  perform pg_advisory_xact_lock(hashtext(p_subject));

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

    select min(created_at) + p_window
      into v_reset
      from public.chat_usage
     where subject = p_subject
       and created_at > now() - p_window;
  end if;

  return query select v_allowed, v_used, v_reset;
end $$;

revoke all on function public.consume_chat_quota(text, int, interval)
  from public, anon, authenticated;
grant execute on function public.consume_chat_quota(text, int, interval) to service_role;
