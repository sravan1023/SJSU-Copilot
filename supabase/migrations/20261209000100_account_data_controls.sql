-- Validate existing ownership before enabling either deletion endpoint.
alter table public.projects add constraint projects_id_user_key unique (id, user_id);
alter table public.conversations add constraint conversations_id_user_key unique (id, user_id);
alter table public.conversations
  drop constraint conversations_project_id_fkey,
  add constraint conversations_project_owner_fkey foreign key (project_id, user_id)
    references public.projects (id, user_id) on delete set null (project_id);
alter table public.memories
  drop constraint memories_project_id_fkey,
  drop constraint memories_conversation_id_fkey,
  add constraint memories_project_owner_fkey foreign key (project_id, user_id)
    references public.projects (id, user_id) on delete cascade,
  add constraint memories_conversation_owner_fkey foreign key (conversation_id, user_id)
    references public.conversations (id, user_id) on delete cascade;
alter table public.behavior_settings
  drop constraint behavior_settings_project_id_fkey,
  drop constraint behavior_settings_conversation_id_fkey,
  add constraint behavior_settings_project_owner_fkey foreign key (project_id, user_id)
    references public.projects (id, user_id) on delete cascade,
  add constraint behavior_settings_conversation_owner_fkey foreign key (conversation_id, user_id)
    references public.conversations (id, user_id) on delete cascade;

create table public.chat_history_purge_receipts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  operation_id uuid not null,
  deleted_chat_count bigint not null check (deleted_chat_count >= 0),
  completed_at timestamptz not null,
  primary key (user_id, operation_id)
);
alter table public.chat_history_purge_receipts enable row level security;
revoke all on public.chat_history_purge_receipts from public, anon, authenticated;
grant select, insert on public.chat_history_purge_receipts to service_role;

create function public.purge_chat_history(p_user_id uuid, p_operation_id uuid)
returns jsonb
language plpgsql
set search_path = ''
set statement_timeout = '10s'
as $$
declare
  receipt public.chat_history_purge_receipts%rowtype;
  current_count bigint;
  legacy_count bigint;
begin
  perform 1 from public.profiles where id = p_user_id for no key update;
  if not found then
    return null;
  end if;

  select * into receipt from public.chat_history_purge_receipts
    where user_id = p_user_id and operation_id = p_operation_id;
  if not found then
    delete from public.conversations where user_id = p_user_id;
    get diagnostics current_count = row_count;
    delete from public.saved_conversations where user_id = p_user_id;
    get diagnostics legacy_count = row_count;
    -- Deleted chats lose their references via SET NULL. Leave feedback for
    -- chats that started during the purge and survived its DELETE statement.
    delete from public.behavior_feedback_log
      where user_id = p_user_id and conversation_id is null;
    delete from public.project_summaries s
      using public.projects p
      where s.project_id = p.id and p.user_id = p_user_id;

    insert into public.chat_history_purge_receipts
      (user_id, operation_id, deleted_chat_count, completed_at)
      values (p_user_id, p_operation_id, current_count + legacy_count, clock_timestamp())
      returning * into receipt;
  end if;

  return jsonb_build_object(
    'deleted_chat_count', receipt.deleted_chat_count,
    'completed_at', receipt.completed_at
  );
end;
$$;
revoke execute on function public.purge_chat_history(uuid, uuid) from public, anon, authenticated;
grant execute on function public.purge_chat_history(uuid, uuid) to service_role;

-- A project summary has no conversation FK. Lock its source until the write
-- completes so a concurrent purge either removes it or prevents the write.
create function public.write_chat_project_summary(p_conversation_id uuid, p_project_id uuid, p_summary text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.conversations c
    where c.id = p_conversation_id and c.project_id = p_project_id
      and c.user_id = auth.uid()
    for share;
  if not found then
    return;
  end if;

  insert into public.project_summaries(project_id, summary, memory_count, last_summarized_at)
    values (
      p_project_id, p_summary,
      (select count(*) from public.memories where project_id = p_project_id and status = 'active'),
      now()
    )
    on conflict (project_id) do update
      set summary = excluded.summary, memory_count = excluded.memory_count,
          last_summarized_at = excluded.last_summarized_at;
end;
$$;
revoke execute on function public.write_chat_project_summary(uuid, uuid, text) from public, anon;
grant execute on function public.write_chat_project_summary(uuid, uuid, text) to authenticated;

alter policy "Signed-in users also read authenticated documents" on public.documents
  using (visibility = 'authenticated'
    and exists (select 1 from public.profiles where id = auth.uid()));
alter policy "Signed-in users also read authenticated document chunks" on public.document_chunks
  using (exists (
    select 1 from public.documents d
    where d.id = document_chunks.document_id and d.visibility = 'authenticated'
  ));

-- Keep the original RPC available during the coordinated rollout.
create function public.match_kb_hybrid_for_account(
  query_text text, query_embedding public.vector, p_audience text,
  p_user_id uuid, match_count integer
)
returns table (
  document_id uuid, chunk_index integer, heading text, content text,
  title text, url text, source text, collection text, audience_tags text[],
  rank real, fetched_at timestamptz, last_verified_at timestamptz, valid_until date
)
language sql stable
set search_path = pg_catalog, public, extensions
as $$
  select * from public.match_kb_hybrid(
    query_text, query_embedding, p_audience,
    exists (select 1 from public.profiles where id = p_user_id), match_count
  );
$$;
revoke execute on function public.match_kb_hybrid_for_account(text, public.vector, text, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.match_kb_hybrid_for_account(text, public.vector, text, uuid, integer)
  to service_role;
