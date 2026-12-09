-- Answer style saves (UI/src/services/behaviorService.js) upsert with
-- ON CONFLICT (user_id, project_id, conversation_id). 20260916000600 replaced
-- the matching constraint with a COALESCE expression index, which ON CONFLICT
-- on plain columns cannot use, so every save has failed with 42P10 since.
--
-- A NULLS NOT DISTINCT constraint enforces the same uniqueness (one global row,
-- one row per project, one per conversation) and is a valid conflict arbiter.
-- The expression index already guarantees no duplicates exist, so this cannot
-- fail on existing rows.
alter table public.behavior_settings
  add constraint uq_behavior_settings_scope
  unique nulls not distinct (user_id, project_id, conversation_id);

drop index if exists public.uq_behavior_settings_scope_idx;
