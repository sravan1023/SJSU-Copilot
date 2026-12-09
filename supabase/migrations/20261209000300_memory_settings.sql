alter type public.memory_category add value if not exists 'goal';

alter table public.memories
  add column source text not null default 'learned' check (source in ('explicit', 'learned', 'imported')),
  add column last_used_at timestamptz,
  add column use_count integer not null default 0,
  add column fts tsvector generated always as (to_tsvector('english'::regconfig, content)) stored;
create index memories_fts on public.memories using gin (fts);
create index memories_owner_scope on public.memories(user_id, project_id, status, importance desc);
create index memories_source_message on public.memories(source_message_id);
alter table public.conversations add column memory_enabled boolean not null default true,
  add column memory_pass_message_count integer not null default 0;
alter table public.projects add column use_account_memory boolean not null default true;

create table public.memory_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  saved_memories boolean not null default true,
  learn_from_chats boolean not null default false,
  reference_chat_history boolean not null default true,
  offer_dismissed_at timestamptz,
  learning_since timestamptz,
  version bigint not null default 0,
  updated_at timestamptz not null default now()
);
create table public.memory_summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  summary text not null default '' check (length(summary) <= 1200),
  user_edited_text text not null default '' check (length(user_edited_text) <= 1200),
  memory_count integer not null default 0,
  contains_saved boolean not null default false,
  contains_learned boolean not null default false,
  dirty boolean not null default true,
  changed_count integer not null default 0,
  generated_at timestamptz,
  updated_at timestamptz not null default now(),
  unique nulls not distinct (user_id, project_id),
  foreign key (project_id, user_id) references public.projects(id, user_id) on delete cascade
);
create table public.memory_turns (
  message_id uuid primary key references public.messages(id) on delete cascade,
  assistant_message_id uuid unique references public.messages(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  content_digest text not null,
  receipt_id uuid not null unique,
  recall_allowed boolean not null default true,
  processed boolean not null default false,
  registered_at timestamptz not null default now(),
  foreign key (conversation_id, user_id) references public.conversations(id, user_id) on delete cascade
);
create index memory_turns_queue on public.memory_turns(user_id, conversation_id, processed, registered_at);
create table public.memory_jobs (
  conversation_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  ready_at timestamptz not null default now(),
  lease_until timestamptz,
  job_token uuid,
  attempts integer not null default 0,
  foreign key (conversation_id, user_id) references public.conversations(id, user_id) on delete cascade
);
create table public.memory_daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  passes integer not null default 0,
  primary key (user_id, day)
);
create table public.memory_actions (
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  memory_id uuid references public.memories(id) on delete cascade,
  action text not null check (action in ('saved', 'forgotten', 'undone')),
  version timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, operation_id)
);

alter table public.memory_settings enable row level security;
alter table public.memory_summaries enable row level security;
alter table public.memory_turns enable row level security;
alter table public.memory_jobs enable row level security;
alter table public.memory_daily_usage enable row level security;
alter table public.memory_actions enable row level security;
create policy memory_settings_owner on public.memory_settings for select to authenticated using (user_id = auth.uid());
create policy memory_summaries_owner on public.memory_summaries for select to authenticated using (user_id = auth.uid());
revoke all on public.memory_settings, public.memory_summaries, public.memory_turns,
  public.memory_jobs, public.memory_daily_usage, public.memory_actions from public, anon, authenticated;
grant select on public.memory_settings, public.memory_summaries to authenticated;
grant all on public.memory_settings, public.memory_summaries, public.memory_turns,
  public.memory_jobs, public.memory_daily_usage, public.memory_actions to service_role;
revoke insert, update, delete on public.memories from public, anon, authenticated;
revoke execute on function public.get_memory_context(uuid, uuid, uuid, integer, integer, integer) from public, anon, authenticated;
revoke execute on function public.promote_memory_to_project(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.write_chat_project_summary(uuid, uuid, text) from public, anon, authenticated;

update public.memories set scope = 'global', source_conversation_id = coalesce(source_conversation_id, conversation_id),
  conversation_id = null, project_id = null where scope = 'conversation';
alter table public.memories add constraint memory_supported_scope check (scope in ('global','project'));
insert into public.memory_summaries(user_id, project_id, summary)
  select p.user_id, p.id, left(s.summary, 1200) from public.project_summaries s join public.projects p on p.id = s.project_id
  on conflict do nothing;

alter table public.messages add column fts tsvector
  generated always as (to_tsvector('english'::regconfig, content)) stored;
create index messages_recall_fts on public.messages using gin(fts);
drop trigger trg_memories_updated_at on public.memories;
create trigger trg_memories_updated_at
  before update of content, category, status, superseded_by on public.memories
  for each row execute function public.set_updated_at();

create function public.invalidate_memory_summary() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (old.content, old.status, old.category) is not distinct from (new.content, new.status, new.category) then
    return new;
  end if;
  if tg_op = 'DELETE' then
    update public.memory_summaries set dirty = true, changed_count = changed_count + 1, updated_at = clock_timestamp()
      where user_id = old.user_id and project_id is not distinct from old.project_id;
    return old;
  end if;
  insert into public.memory_summaries(user_id, project_id, changed_count) values (new.user_id, new.project_id, 1)
    on conflict (user_id, project_id) do update set dirty = true,
      changed_count = public.memory_summaries.changed_count + 1, updated_at = clock_timestamp();
  return new;
end;
$$;
revoke execute on function public.invalidate_memory_summary() from public, anon, authenticated;
grant execute on function public.invalidate_memory_summary() to service_role;
create trigger invalidate_memory_summary after insert or update or delete on public.memories
  for each row execute function public.invalidate_memory_summary();

create function public.memory_context(p_user uuid, p_thread uuid, p_project uuid, p_query text, p_recall boolean,
  p_learn boolean, p_summaries boolean) returns jsonb
language plpgsql stable set search_path = '' set statement_timeout = '750ms' as $$
declare
  cfg public.memory_settings%rowtype;
  thread public.conversations%rowtype;
  project public.projects%rowtype;
  include_account boolean := true;
  query tsquery := websearch_to_tsquery('english'::regconfig, left(p_query, 500));
  items jsonb;
  summaries jsonb;
  recalled jsonb;
begin
  select * into thread from public.conversations where id = p_thread and user_id = p_user;
  if not found or not thread.memory_enabled or (p_project is not null and thread.project_id is distinct from p_project) then
    return null;
  end if;
  if thread.project_id is not null then
    select * into project from public.projects where id = thread.project_id and user_id = p_user;
    if not found then return null; end if;
    include_account := project.use_account_memory;
  end if;
  select * into cfg from public.memory_settings where user_id = p_user;
  select coalesce(jsonb_agg(to_jsonb(m)), '[]') into items from (
    select id, content, category, source from public.memories
    where user_id = p_user and status = 'active'
      and ((include_account and project_id is null) or project_id = thread.project_id)
      and case when source = 'learned' then p_learn and coalesce(cfg.learn_from_chats, false)
               else coalesce(cfg.saved_memories, true) end
    order by importance + 4 * ts_rank(fts, query)
      + case when updated_at > now() - interval '30 days' then 1 else 0 end
      + case when last_used_at > now() - interval '14 days' then 0.5 else 0 end
      desc, id limit 12
  ) m;
  if p_summaries then
    select jsonb_agg(jsonb_build_object('project_id', s.project_id, 'summary',
      case when not s.dirty and (not s.contains_saved or coalesce(cfg.saved_memories,true))
             and (not s.contains_learned or (p_learn and coalesce(cfg.learn_from_chats,false)))
           then s.summary else '' end, 'user_edited_text',
      case when coalesce(cfg.saved_memories,true) then s.user_edited_text else '' end))
      into summaries from public.memory_summaries s
      where s.user_id = p_user and ((include_account and s.project_id is null) or s.project_id = thread.project_id);
  end if;
  if p_recall and coalesce(cfg.reference_chat_history,true) and numnode(query) > 0 then
    select jsonb_agg(to_jsonb(h)) into recalled from (
      select m.created_at::date as date, left(m.content, 300) as content
      from public.messages m join public.memory_turns t
        on (t.message_id = m.id or t.assistant_message_id = m.id) and t.user_id = p_user and t.recall_allowed
      join public.conversations c on c.id = t.conversation_id and c.user_id = p_user
      where c.id <> p_thread and c.memory_enabled and m.fts @@ query
        and ((include_account and c.project_id is null) or c.project_id = thread.project_id)
      order by ts_rank(m.fts, query) desc, m.created_at desc, m.id limit 3
    ) h;
  end if;
  return jsonb_build_object('items',items,'summaries',coalesce(summaries,'[]'),'recall',coalesce(recalled,'[]'),
    'project_id',thread.project_id,'saved',coalesce(cfg.saved_memories,true),'version',coalesce(cfg.version,0));
end;
$$;
revoke execute on function public.memory_context(uuid, uuid, uuid, text, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.memory_context(uuid, uuid, uuid, text, boolean, boolean, boolean) to service_role;
