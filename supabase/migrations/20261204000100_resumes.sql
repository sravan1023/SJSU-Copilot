-- One master resume per signed-in student.
--
-- The PDF is never uploaded or stored: the browser extracts its text locally,
-- the student reviews the parsed sections, and only the structured JSON is
-- written here. Copilot reads the resume only when the student asks it to.

create table if not exists public.resumes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null default 'My resume' check (char_length(name) between 1 and 120),
  content jsonb not null default '{}'::jsonb,
  is_master boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A student has one master resume. The partial index lets future tailored
-- versions exist alongside it without fighting this constraint.
create unique index if not exists resumes_one_master_per_user
  on public.resumes (user_id)
  where is_master;

alter table public.resumes enable row level security;

drop policy if exists "resumes_select_own" on public.resumes;
drop policy if exists "resumes_insert_own" on public.resumes;
drop policy if exists "resumes_update_own" on public.resumes;
drop policy if exists "resumes_delete_own" on public.resumes;

create policy "resumes_select_own"
  on public.resumes for select
  to authenticated
  using (auth.uid() = user_id);

create policy "resumes_insert_own"
  on public.resumes for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "resumes_update_own"
  on public.resumes for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "resumes_delete_own"
  on public.resumes for delete
  to authenticated
  using (auth.uid() = user_id);

drop trigger if exists resumes_set_updated_at on public.resumes;
create trigger resumes_set_updated_at
  before update on public.resumes
  for each row execute function public.handle_updated_at();

-- Both roles: without `authenticated`, signed-in users keep Supabase's default
-- table privileges, including TRUNCATE, which RLS does not filter.
revoke all on public.resumes from anon, authenticated;
grant select, insert, update, delete on public.resumes to authenticated;
