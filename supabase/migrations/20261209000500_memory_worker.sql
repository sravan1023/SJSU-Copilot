create function public.memory_claim() returns jsonb
language plpgsql set search_path = '' set statement_timeout = '5s' as $$
declare
  job public.memory_jobs%rowtype;
  thread public.conversations%rowtype;
  cfg public.memory_settings%rowtype;
  inputs jsonb;
  memories jsonb;
begin
  select j.* into job from public.memory_jobs j
    join public.memory_settings s on s.user_id = j.user_id and s.learn_from_chats
    left join public.memory_daily_usage u on u.user_id = j.user_id and u.day = (now() at time zone 'UTC')::date
    where j.ready_at <= now() and (j.lease_until is null or j.lease_until < now())
      and coalesce(u.passes,0) < 10
    order by j.ready_at for update of j skip locked limit 1;
  if not found then return null; end if;
  select * into thread from public.conversations where id = job.conversation_id and user_id = job.user_id and memory_enabled;
  select * into cfg from public.memory_settings where user_id = job.user_id;
  select jsonb_agg(to_jsonb(m)) into inputs from (
    select m.id,m.content from public.messages m join public.memory_turns t on t.message_id = m.id
      where t.user_id = job.user_id and t.conversation_id = job.conversation_id
        and not t.processed and t.registered_at >= cfg.learning_since
      order by m.created_at,m.id limit 12
  ) m;
  if thread.id is null or inputs is null then
    delete from public.memory_jobs where conversation_id = job.conversation_id and user_id = job.user_id;
    return null;
  end if;
  insert into public.memory_daily_usage(user_id,day,passes) values (job.user_id,(now() at time zone 'UTC')::date,1)
    on conflict (user_id,day) do update set passes = public.memory_daily_usage.passes + 1
    where public.memory_daily_usage.passes < 10;
  if not found then return null; end if;
  update public.memory_jobs set lease_until = now() + interval '90 seconds', job_token = gen_random_uuid()
    where conversation_id = job.conversation_id and user_id = job.user_id returning * into job;
  select jsonb_agg(to_jsonb(m)) into memories from (
    select id,content,category from public.memories where user_id = job.user_id and status = 'active' and source = 'learned'
      and project_id is not distinct from thread.project_id order by importance desc,id limit 24
  ) m;
  return jsonb_build_object('user',job.user_id,'conversation',job.conversation_id,'token',job.job_token,
    'project',thread.project_id,'version',cfg.version,'messages',inputs,'memories',coalesce(memories,'[]'));
end;
$$;

create function public.memory_finish(p_user uuid,p_thread uuid,p_token uuid,p_version bigint,p_project uuid,
  p_messages uuid[],p_changes jsonb) returns boolean
language plpgsql set search_path = '' set statement_timeout = '5s' as $$
declare
  job public.memory_jobs%rowtype;
  entry jsonb;
  source_id uuid;
  old_id uuid;
  new_id uuid;
  remaining integer;
begin
  perform 1 from public.profiles where id = p_user for no key update;
  if not found then return false; end if;
  select * into job from public.memory_jobs where user_id = p_user and conversation_id = p_thread
    and job_token = p_token and lease_until > now() for update;
  if not found then return false; end if;
  if not exists (select 1 from public.memory_settings where user_id = p_user and learn_from_chats and version = p_version)
    or not exists (select 1 from public.conversations where id = p_thread and user_id = p_user
      and project_id is not distinct from p_project and memory_enabled)
    or (select count(*) from public.memory_turns where user_id = p_user and conversation_id = p_thread
        and not processed and message_id = any(p_messages)) <> cardinality(p_messages) then
    update public.memory_jobs set lease_until = null, job_token = null, ready_at = now() + interval '15 seconds'
      where user_id = p_user and conversation_id = p_thread;
    return false;
  end if;
  if p_changes is null then
    if job.attempts >= 2 then
      update public.memory_turns set processed = true where user_id = p_user and conversation_id = p_thread
        and message_id = any(p_messages);
      delete from public.memory_jobs where user_id = p_user and conversation_id = p_thread;
    else
      update public.memory_jobs set lease_until = null, job_token = null, attempts = attempts + 1,
        ready_at = now() + make_interval(secs => 60 * (attempts + 1))
        where user_id = p_user and conversation_id = p_thread;
    end if;
    return false;
  end if;
  for entry in select value from jsonb_array_elements(p_changes) loop
    source_id := (entry->>'message_id')::uuid;
    old_id := (entry->>'id')::uuid;
    if not (source_id = any(p_messages)) then continue; end if;
    if old_id is not null and not exists (select 1 from public.memories
      where id = old_id and user_id = p_user and source = 'learned' and status = 'active'
        and project_id is not distinct from p_project) then continue; end if;
    if entry->>'action' = 'update' then
      update public.memories set content = entry->>'text', category = (entry->>'category')::public.memory_category,
        source_message_id = source_id, source_conversation_id = p_thread
        where id = old_id and user_id = p_user;
    else
      if exists (select 1 from public.memories where user_id = p_user and status = 'active'
        and project_id is not distinct from p_project and lower(content) = lower(entry->>'text')) then continue; end if;
      insert into public.memories(user_id,scope,project_id,content,category,source,source_message_id,source_conversation_id)
        values (p_user,case when p_project is null then 'global'::public.memory_scope else 'project'::public.memory_scope end,
          p_project,entry->>'text',(entry->>'category')::public.memory_category,'learned',source_id,p_thread)
        returning id into new_id;
      if entry->>'action' = 'supersede' then
        update public.memories set status = 'superseded', superseded_by = new_id where id = old_id and user_id = p_user;
      end if;
    end if;
  end loop;
  if p_project is not null then
    update public.memories set status = 'archived'
      where user_id = p_user and id in (select id from public.memories where user_id = p_user
        and project_id = p_project and source = 'learned' and status = 'active'
        order by importance desc, updated_at desc,id offset 50);
  end if;
  update public.memories set status = 'archived'
    where user_id = p_user and id in (select id from public.memories where user_id = p_user
      and source = 'learned' and status = 'active' order by importance desc, updated_at desc,id offset 150);
  update public.memory_turns set processed = true where user_id = p_user and conversation_id = p_thread and message_id = any(p_messages);
  update public.conversations set memory_pass_message_count = memory_pass_message_count + cardinality(p_messages)
    where user_id = p_user and id = p_thread;
  select count(*) into remaining from public.memory_turns where user_id = p_user and conversation_id = p_thread and not processed;
  if remaining = 0 then
    delete from public.memory_jobs where user_id = p_user and conversation_id = p_thread;
  else
    update public.memory_jobs set attempts = 0, lease_until = null, job_token = null, ready_at = now()
      where user_id = p_user and conversation_id = p_thread;
  end if;
  return true;
end;
$$;

create function public.memory_note_usage(p_user uuid,p_ids uuid[]) returns void
language sql set search_path = '' as $$
  update public.memories set last_used_at = now(), use_count = use_count + 1
    where user_id = p_user and id = any(p_ids) and status = 'active';
$$;
revoke execute on function public.memory_note_usage(uuid,uuid[]) from public, anon, authenticated;
grant execute on function public.memory_note_usage(uuid,uuid[]) to service_role;

create function public.memory_maintenance() returns void
language plpgsql set search_path = '' set statement_timeout = '30s' as $$
begin
  delete from public.memories m using public.memory_actions a
    where a.user_id = m.user_id and a.memory_id = m.id and a.action = 'forgotten'
      and a.version = m.updated_at and a.created_at < now() - interval '10 minutes';
  delete from public.memory_actions where created_at < now() - interval '1 day';
  delete from public.memory_daily_usage where day < current_date - 2;
  update public.memories set status = 'archived' where source = 'learned' and status = 'active'
    and importance <= 5 and coalesce(last_used_at,created_at) < now() - interval '120 days';
  delete from public.memories m using (
    select id,row_number() over (
      partition by user_id,project_id,lower(trim(content)),source_conversation_id,source_message_id order by importance desc,id
    ) as duplicate from public.memories where source = 'learned' and status = 'active'
  ) ranked where m.id = ranked.id and ranked.duplicate > 1;
end;
$$;
revoke execute on function public.memory_claim(), public.memory_finish(uuid,uuid,uuid,bigint,uuid,uuid[],jsonb),
  public.memory_maintenance() from public, anon, authenticated;
grant execute on function public.memory_claim(), public.memory_finish(uuid,uuid,uuid,bigint,uuid,uuid[],jsonb),
  public.memory_maintenance() to service_role;
