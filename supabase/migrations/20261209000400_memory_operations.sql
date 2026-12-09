create function public.memory_write(p_user uuid, p_action text, p_data jsonb) returns jsonb
language plpgsql set search_path = '' set statement_timeout = '5s' as $$
declare
  cfg public.memory_settings%rowtype;
  thread public.conversations%rowtype;
  item public.memories%rowtype;
  receipt public.memory_actions%rowtype;
  thread_id uuid := (p_data->>'conversation_id')::uuid;
  project uuid := (p_data->>'project_id')::uuid;
  message uuid := (p_data->>'message_id')::uuid;
  assistant_message uuid := (p_data->>'assistant_message_id')::uuid;
  item_id uuid := (p_data->>'id')::uuid;
  operation uuid := (p_data->>'operation_id')::uuid;
  inserted_rows bigint;
  entry jsonb;
  learn boolean;
  can_recall boolean;
begin
  perform 1 from public.profiles where id = p_user for no key update;
  if not found then return null; end if;
  insert into public.memory_settings(user_id) values (p_user) on conflict do nothing;
  select * into cfg from public.memory_settings where user_id = p_user;

  if p_action = 'settings' then
    learn := coalesce((p_data->>'learn_from_chats')::boolean, cfg.learn_from_chats);
    update public.memory_settings set
      saved_memories = coalesce((p_data->>'saved_memories')::boolean, cfg.saved_memories),
      learn_from_chats = learn,
      reference_chat_history = coalesce((p_data->>'reference_chat_history')::boolean, cfg.reference_chat_history),
      offer_dismissed_at = case when (p_data->>'dismiss_offer')::boolean then now() else cfg.offer_dismissed_at end,
      learning_since = case when learn and not cfg.learn_from_chats then now() else cfg.learning_since end,
      version = version + 1, updated_at = now()
      where user_id = p_user returning * into cfg;
    if not cfg.learn_from_chats then
      delete from public.memory_jobs where user_id = p_user;
      update public.memory_turns set processed = true where user_id = p_user and not processed;
    end if;
    if p_data ? 'saved_memories' or p_data ? 'learn_from_chats' then
      update public.memory_summaries set dirty = true, changed_count = greatest(changed_count, 3),
        updated_at = clock_timestamp() where user_id = p_user;
    end if;
    return to_jsonb(cfg);
  end if;

  if p_action = 'project_mode' then
    update public.projects set use_account_memory = (p_data->>'enabled')::boolean where id = project and user_id = p_user;
    return case when found then '{}'::jsonb else null end;
  end if;

  if thread_id is not null then
    select * into thread from public.conversations where id = thread_id and user_id = p_user for update;
    if not found then
      return case when p_action = 'delete_chat' then '{}'::jsonb else null end;
    end if;
    project := thread.project_id;
  end if;
  if project is not null and not exists (select 1 from public.projects where id = project and user_id = p_user) then return null; end if;

  if p_action = 'chat_mode' then
    update public.conversations set memory_enabled = (p_data->>'enabled')::boolean where id = thread_id and user_id = p_user;
    if not (p_data->>'enabled')::boolean then
      delete from public.memory_jobs where conversation_id = thread_id and user_id = p_user;
      update public.memory_turns set processed = true where conversation_id = thread_id and user_id = p_user;
    end if;
    return '{}'::jsonb;
  elsif p_action = 'delete_chat' then
    if (p_data->>'forget')::boolean then
      delete from public.memories where user_id = p_user and source = 'learned' and source_conversation_id = thread_id;
    end if;
    delete from public.conversations where id = thread_id and user_id = p_user;
    return '{}'::jsonb;
  elsif p_action = 'summary' then
    insert into public.memory_summaries(user_id, project_id, user_edited_text)
      values (p_user, project, p_data->>'text')
      on conflict (user_id, project_id) do update set user_edited_text = excluded.user_edited_text,
        dirty = true, updated_at = clock_timestamp();
    return '{}'::jsonb;
  elsif p_action = 'clear' then
    delete from public.memories where user_id = p_user;
    delete from public.memory_summaries where user_id = p_user;
    delete from public.memory_actions where user_id = p_user;
    delete from public.memory_jobs where user_id = p_user;
    update public.memory_turns set processed = true where user_id = p_user and not processed;
    update public.memory_settings set version = version + 1, learning_since = now() where user_id = p_user;
    return '{}'::jsonb;
  elsif p_action in ('edit','delete') then
    delete from public.memory_actions where user_id = p_user and memory_id = item_id;
    if p_action = 'edit' then
      update public.memories set content = p_data->>'text' where id = item_id and user_id = p_user;
    else
      delete from public.memories where id = item_id and user_id = p_user;
    end if;
    if not found then return null; end if;
    update public.memory_settings set version = version + 1 where user_id = p_user;
    return '{}'::jsonb;
  elsif p_action = 'register' then
    if not thread.memory_enabled then return null; end if;
    can_recall := not exists (select 1 from public.memory_actions where user_id = p_user and operation_id = operation);
    insert into public.memory_turns(message_id,user_id,conversation_id,content_digest,receipt_id,processed,recall_allowed,assistant_message_id)
      select m.id,p_user,thread_id,p_data->>'digest',operation,not cfg.learn_from_chats or not can_recall,can_recall,
        (select a.id from public.messages a where a.id = assistant_message and a.conversation_id = thread_id and a.role = 'assistant'
          and a.created_at >= m.created_at and encode(sha256(convert_to(a.content,'UTF8')),'hex') = p_data->>'answer_digest')
      from public.messages m where m.id = message and m.conversation_id = thread_id and m.role = 'user'
        and encode(sha256(convert_to(m.content,'UTF8')),'hex') = p_data->>'digest'
      on conflict do nothing;
    get diagnostics inserted_rows = row_count;
    if inserted_rows = 1 then
      update public.memories m set source_message_id = message
        from public.memory_actions a where a.user_id = p_user and a.operation_id = operation and a.action = 'saved'
          and m.id = a.memory_id and m.user_id = p_user and m.source_conversation_id = thread_id;
    end if;
    if inserted_rows = 1 and can_recall and cfg.learn_from_chats and (
      select count(*) >= 6 from public.memory_turns where user_id = p_user and conversation_id = thread_id and not processed
    ) then
      insert into public.memory_jobs(conversation_id, user_id) values (thread_id, p_user) on conflict do nothing;
    end if;
    return '{}'::jsonb;
  elsif p_action = 'flush' then
    if cfg.learn_from_chats and thread.memory_enabled and exists (
      select 1 from public.memory_turns where user_id = p_user and conversation_id = thread_id and not processed
    ) then
      insert into public.memory_jobs(conversation_id,user_id) values (thread_id,p_user) on conflict do nothing;
    end if;
    return '{}'::jsonb;
  elsif p_action = 'undo' then
    select * into receipt from public.memory_actions where user_id = p_user and operation_id = operation
      and created_at > now() - interval '10 minutes';
    if not found then return null; end if;
    if receipt.action = 'undone' then return '{}'::jsonb; end if;
    if receipt.action = 'saved' then
      update public.memory_actions set memory_id = null, action = 'undone'
        where user_id = p_user and operation_id = operation and exists (
          select 1 from public.memories where id = receipt.memory_id and user_id = p_user and updated_at = receipt.version
        );
      if not found then return null; end if;
      delete from public.memories where id = receipt.memory_id and user_id = p_user and updated_at = receipt.version;
      if not found then return null; end if;
    else
      update public.memories set status = 'active' where id = receipt.memory_id and user_id = p_user and updated_at = receipt.version;
      if not found then return null; end if;
      update public.memory_actions set memory_id = null, action = 'undone' where user_id = p_user and operation_id = operation;
    end if;
    update public.memory_settings set version = version + 1 where user_id = p_user;
    return '{}'::jsonb;
  end if;

  if not cfg.saved_memories or (thread_id is not null and not thread.memory_enabled)
    or (p_data ? 'version' and (p_data->>'version')::bigint <> cfg.version) then return null; end if;
  if operation is not null then
    select * into receipt from public.memory_actions where user_id = p_user and operation_id = operation;
    if found then
      select * into item from public.memories where id = receipt.memory_id and user_id = p_user;
      return jsonb_build_object('action',receipt.action,'id',receipt.memory_id,'operation_id',operation,'text',item.content);
    end if;
  end if;
  if p_action = 'forget' then
    update public.memories set status = 'archived'
      where id = item_id and user_id = p_user and status = 'active'
        and (project_id is not distinct from project or (project_id is null and coalesce(
          (select use_account_memory from public.projects where id = project and user_id = p_user), true)))
      returning * into item;
  elsif p_action = 'save' then
    if message is not null and not exists (
      select 1 from public.messages where id = message and conversation_id = thread_id
        and strpos(content, p_data->>'text') > 0
    ) then return null; end if;
    insert into public.memories(user_id,scope,project_id,content,category,source,source_conversation_id,source_message_id)
      values (p_user,case when project is null then 'global'::public.memory_scope else 'project'::public.memory_scope end,
      project,p_data->>'text',(p_data->>'category')::public.memory_category,'explicit',thread_id,message)
      returning * into item;
  elsif p_action = 'import' then
    for entry in select value from jsonb_array_elements(p_data->'items') loop
      insert into public.memories(user_id,scope,content,category,source)
        select p_user,'global',entry->>'text',(entry->>'category')::public.memory_category,'imported'
        where not exists (select 1 from public.memories where user_id = p_user and project_id is null
          and status = 'active' and lower(content) = lower(entry->>'text'));
    end loop;
    return '{}'::jsonb;
  end if;
  if item.id is null then return null; end if;
  insert into public.memory_actions(user_id,operation_id,memory_id,action,version)
    values (p_user,operation,item.id,case when p_action = 'forget' then 'forgotten' else 'saved' end,item.updated_at)
    returning * into receipt;
  return jsonb_build_object('action',receipt.action,'id',item.id,'operation_id',operation,'text',item.content);
end;
$$;
revoke execute on function public.memory_write(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.memory_write(uuid,text,jsonb) to service_role;
