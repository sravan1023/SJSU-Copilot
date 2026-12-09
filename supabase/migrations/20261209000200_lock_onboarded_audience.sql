-- A user can choose their app audience once, during onboarding. Reuse the
-- existing profile trigger and its trusted server/migration authority.
create or replace function public.freeze_profile_privilege_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(auth.role(), current_user) not in
       ('service_role', 'supabase_admin', 'postgres') then
    new.role := old.role;
    new.email := old.email;

    if old.onboarded_at is not null and
       (new.active_audience is distinct from old.active_audience
        or new.onboarded_at is distinct from old.onboarded_at) then
      raise exception using
        errcode = '42501',
        message = 'Your app role is fixed after onboarding.';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.freeze_profile_privilege_columns() from public, anon, authenticated;
