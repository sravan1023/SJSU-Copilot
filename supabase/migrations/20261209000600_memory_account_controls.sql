create or replace function public.purge_chat_history(p_user_id uuid, p_operation_id uuid)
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

    update public.memory_settings set version = version + 1
      where user_id = p_user_id;
    update public.memory_summaries set summary = '', dirty = true, changed_count = greatest(changed_count, 3),
      updated_at = clock_timestamp() where user_id = p_user_id;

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
