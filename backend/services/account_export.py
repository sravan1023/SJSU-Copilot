"""Export only explicit fields, paging each dataset by its unique owner-local key."""
import json
import logging
from collections.abc import AsyncIterator
from datetime import datetime, timezone

import httpx
from fastapi import HTTPException, Request

from services.account_auth import json_body, supabase_request

logger = logging.getLogger(__name__)
PAGE_SIZE = 100

# Table order is the document order. For indirect owners, PostgREST performs an
# inner join before applying the row limit. The relationship is removed below.
_DATASETS = {
    "profiles": "id,email,full_name,university_id,major,minor,department,graduation_year,phone,gpa,class_standing,active_audience,onboarded_at,created_at,updated_at",
    "profile_audience_details": "audience,details,updated_at",
    "user_affiliations": "id,affiliation,status,source,verified_at,expires_at,created_at",
    "projects": "id,name,description,created_at,updated_at,use_account_memory",
    "conversations": "id,title,project_id,audience,created_at,updated_at,memory_enabled",
    "messages": "id,conversation_id,role,content,citations,created_at",
    "memories": "id,scope,project_id,conversation_id,content,category,confidence,importance,status,superseded_by,source_conversation_id,source_message_id,source,last_used_at,use_count,created_at,updated_at",
    "memory_settings": "user_id,saved_memories,learn_from_chats,reference_chat_history,offer_dismissed_at,updated_at",
    "memory_summaries": "id,project_id,summary,user_edited_text,memory_count,dirty,updated_at",
    "conversation_summaries": "id,conversation_id,summary,message_count,last_summarized_at,created_at,updated_at",
    "project_summaries": "id,project_id,summary,memory_count,last_summarized_at,created_at,updated_at",
    "behavior_settings": "id,project_id,conversation_id,response_tone,response_length,response_format,emoji_usage,priority_stack,created_at,updated_at",
    "behavior_feedback_log": "id,response_id,conversation_id,behavior_snapshot,validators_run,validators_passed,repairs_applied,user_feedback,model_used,created_at",
    "notes": "id,folder_id,title,body,is_general,created_at,updated_at",
    "note_folders": "id,name,created_at,updated_at",
    "resumes": "id,name,content,is_master,created_at,updated_at",
    "student_academic_records": "id,major,minor,completed_credits,gpa,class_standing,catalog_year,created_at,updated_at",
    "saved_conversations": "id,title,created_at,updated_at",
    "uploaded_documents": "id,file_name,mime_type,size_bytes,created_at",
    "user_saved_jobs": "id,job_id,notes,created_at,job_listings(title,company,apply_url)",
    "user_job_applications": "id,job_id,status,applied_at,notes,created_at,updated_at,job_listings(title,company,apply_url)",
}
_PARENTS = {
    "messages": "conversations",
    "conversation_summaries": "conversations",
    "project_summaries": "projects",
}


def _json(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


async def _fetch_rows(table: str, params: dict) -> list[dict]:
    response = await supabase_request("GET", f"/rest/v1/{table}", params=params)
    rows = json_body(response)
    if response.status_code not in (200, 206) or not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise ValueError("unexpected export response")
    return rows


async def account_exists(user_id: str) -> bool:
    return bool(await _fetch_rows("profiles", {"select": "id", "id": f"eq.{user_id}", "limit": 1}))


async def _pages(table: str, columns: str, user_id: str) -> AsyncIterator[list[dict]]:
    parent = _PARENTS.get(table)
    owner_key = {"profiles": "id", "uploaded_documents": "owner_id"}.get(table, "user_id")
    cursor_key = {"profile_audience_details": "audience", "memory_settings": "user_id"}.get(table, "id")
    if parent:
        columns += f",{parent}!inner(user_id)"
        owner_key = f"{parent}.user_id"
    params = {"select": columns, owner_key: f"eq.{user_id}", "order": f"{cursor_key}.asc", "limit": PAGE_SIZE}
    while True:
        if not await account_exists(user_id):
            raise ValueError("export owner disappeared")
        rows = await _fetch_rows(table, params)
        if not rows:
            return
        if parent:
            for row in rows:
                row.pop(parent, None)
        yield rows
        if table == "profiles":
            return
        params[cursor_key] = f"gt.{rows[-1][cursor_key]}"


async def export_json(
    user_id: str,
    user: dict,
    request: Request,
    request_id: str | None,
) -> AsyncIterator[str]:
    started = datetime.now(timezone.utc).isoformat()
    category = "account"
    try:
        account = {"id": user_id, "email": user.get("email"), "created_at": user.get("created_at")}
        yield '{"schema_version":1,"started_at":' + _json(started) + ',"account":' + _json(account)
        for category, columns in _DATASETS.items():
            yield "," + _json(category) + ":["
            first = True
            async for rows in _pages(category, columns, user_id):
                if await request.is_disconnected():
                    return
                yield ("" if first else ",") + ",".join(_json(row) for row in rows)
                first = False
            yield "]"
        if await account_exists(user_id):
            completed = _json(datetime.now(timezone.utc).isoformat())
            yield ',"completed_at":' + completed + ',"complete":true}\n'
    except (httpx.HTTPError, HTTPException, KeyError, ValueError):
        logger.warning("account export interrupted", extra={"category": category, "request_id": request_id})
