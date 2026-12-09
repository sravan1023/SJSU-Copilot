-- Notes and note folders, private to each signed-in account.
--
-- Until now both lived in the browser's localStorage under fixed names, so
-- everyone using that browser shared them. The browser reads and writes these
-- tables with its own key, so RLS is the whole boundary. Guests have no rows
-- here: their notes stay in memory.
--
-- The live project had a `public.notes` table made by hand on 2026-10-06, in no
-- migration and used by no code, holding one row. It is dropped, as decided,
-- so this table is created as defined here. No CASCADE: if anything depends on
-- it, this fails instead of removing that too.
drop table if exists public.notes;

create table if not exists public.note_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Target of the composite key on notes.
  unique (id, user_id)
);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  folder_id uuid,
  title text not null default 'Untitled' check (char_length(title) between 1 and 200),
  body text not null default '' check (char_length(body) <= 200000),
  is_general boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Including user_id means a note can only be filed in its owner's folder;
  -- a plain key on folder_id would accept anyone's, because foreign key checks
  -- ignore RLS. Deleting a folder unfiles its notes and keeps them.
  constraint notes_folder_owner_fkey foreign key (folder_id, user_id)
    references public.note_folders (id, user_id) on delete set null (folder_id),
  constraint notes_general_is_unfiled check (not is_general or folder_id is null)
);

create index if not exists note_folders_user on public.note_folders (user_id);
create index if not exists notes_user_updated on public.notes (user_id, updated_at desc);
create index if not exists notes_folder on public.notes (folder_id, user_id);
create unique index if not exists notes_one_general_per_user
  on public.notes (user_id)
  where is_general;

alter table public.note_folders enable row level security;
alter table public.notes enable row level security;

drop policy if exists "note_folders_own" on public.note_folders;
create policy "note_folders_own"
  on public.note_folders for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "notes_own" on public.notes;
create policy "notes_own"
  on public.notes for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists note_folders_set_updated_at on public.note_folders;
create trigger note_folders_set_updated_at
  before update on public.note_folders
  for each row execute function public.handle_updated_at();

-- Only writing counts as an edit. Notes are listed newest first, so moving one
-- (or deleting its folder) must not reorder them.
drop trigger if exists notes_set_updated_at on public.notes;
create trigger notes_set_updated_at
  before update of title, body on public.notes
  for each row execute function public.handle_updated_at();

revoke all on public.note_folders, public.notes from anon, authenticated;
grant select, insert, update, delete on public.note_folders, public.notes to authenticated;
