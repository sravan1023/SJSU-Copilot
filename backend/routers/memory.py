"""Authenticated memory settings and mutations."""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from auth import Principal, require_user
from ratelimit import rate_limited_scope
from services import memory as service
from services.account_auth import account_id

router = APIRouter(prefix="/memory", tags=["memory"])
_access = rate_limited_scope("memory", principal_dependency=require_user)


class MemoryItem(BaseModel):
    text: str = Field(min_length=1, max_length=300)
    category: str = Field(max_length=20)


class MemoryOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["settings", "save_message", "edit", "delete", "clear", "summary",
                    "undo", "chat_mode", "project_mode", "delete_chat", "register", "flush",
                    "import_draft", "import"]
    id: UUID | None = None
    operation_id: UUID | None = None
    conversation_id: UUID | None = None
    project_id: UUID | None = None
    message_id: UUID | None = None
    assistant_message_id: UUID | None = None
    text: str | None = Field(default=None, max_length=12000)
    receipt: str | None = Field(default=None, max_length=256)
    enabled: bool | None = None
    forget: bool = False
    saved_memories: bool | None = None
    learn_from_chats: bool | None = None
    reference_chat_history: bool | None = None
    dismiss_offer: bool | None = None
    items: list[MemoryItem] | None = Field(default=None, max_length=20)


def require_feature(flag="MEMORY_ENABLED"):
    if not service.enabled(flag):
        raise HTTPException(404, "memory_unavailable")


@router.get("/features")
async def features(response: Response, _principal: Principal = Depends(_access)):
    response.headers["Cache-Control"] = "private, no-store"
    return service.features()


@router.get("")
async def list_memory(response: Response, after: UUID | None = None, principal: Principal = Depends(_access)):
    require_feature()
    response.headers["Cache-Control"] = "private, no-store"
    owner = f"eq.{account_id(principal)}"
    params = {
        "select": "id,scope,project_id,content,category,source,status,source_conversation_id,created_at",
        "user_id": owner, "order": "id", "limit": 100, "status": "eq.active",
    }
    if after:
        params["id"] = f"gt.{after}"
    rows = await service.rest("GET", "memories", params=params)
    settings = await service.rest("GET", "memory_settings", params={
        "select": "saved_memories,learn_from_chats,reference_chat_history,offer_dismissed_at",
        "user_id": owner,
    })
    summaries = await service.rest("GET", "memory_summaries", params={
        "select": "project_id,summary,user_edited_text,dirty", "user_id": owner,
    }) if service.enabled("MEMORY_SUMMARIES_ENABLED") else []
    return {"items": rows, "next": rows[-1]["id"] if len(rows) == 100 else None, "settings": settings[0] if settings else {
        "saved_memories": True, "learn_from_chats": False, "reference_chat_history": True,
    }, "summaries": summaries}


@router.get("/chat/{conversation_id}")
async def conversation_preferences(conversation_id: UUID, response: Response, principal: Principal = Depends(_access)):
    require_feature()
    response.headers["Cache-Control"] = "private, no-store"
    owner = f"eq.{account_id(principal)}"
    rows = await service.rest("GET", "conversations", params={
        "id": f"eq.{conversation_id}", "user_id": owner, "select": "memory_enabled,project_id",
    })
    if not rows:
        raise HTTPException(404, "memory_not_found")
    memories = await service.rest("GET", "memories", params={
        "user_id": owner, "source_conversation_id": f"eq.{conversation_id}",
        "source": "eq.learned", "select": "id", "limit": 250,
    }) if service.enabled("MEMORY_RECALL_ENABLED") else []
    return {**rows[0], "learned_count": len(memories)}


async def save_message(owner: str, req: MemoryOperation):
    if not req.message_id or not req.conversation_id or not req.operation_id:
        raise HTTPException(422, "memory_bad_input")
    rows = await service.rest("GET", "messages", params={
        "select": "content,role,created_at,conversations!inner(user_id)",
        "id": f"eq.{req.message_id}", "conversation_id": f"eq.{req.conversation_id}",
        "conversations.user_id": f"eq.{owner}",
    })
    if not rows:
        raise HTTPException(404, "memory_not_found")
    row = rows[0]
    source = row["content"]
    if row["role"] == "assistant":
        preceding = await service.rest("GET", "messages", params={
            "select": "content,conversations!inner(user_id)", "conversations.user_id": f"eq.{owner}",
            "conversation_id": f"eq.{req.conversation_id}", "role": "eq.user",
            "created_at": f'lte.{row["created_at"]}', "order": "created_at.desc,id", "limit": 1,
        })
        if not preceding or not service.usable(preceding[0]["content"], explicit=True, limit=8000):
            raise HTTPException(422, "memory_content_ineligible")
    excerpt = (req.text if req.text else source).strip()
    if row["role"] not in ("assistant", "user") or excerpt not in source or not service.usable(excerpt, explicit=True):
        raise HTTPException(422, "memory_content_ineligible")
    if not service.usable(source, explicit=True, limit=8000):
        raise HTTPException(422, "memory_content_ineligible")
    return await service.write(owner, "save", conversation_id=str(req.conversation_id), message_id=str(req.message_id),
                               operation_id=str(req.operation_id), text=excerpt, category="fact")


@router.post("")
async def change_memory(req: MemoryOperation, response: Response, principal: Principal = Depends(_access)):
    require_feature()
    response.headers["Cache-Control"] = "private, no-store"
    owner = account_id(principal)
    action = req.action
    args = req.model_dump(mode="json", exclude_none=True, exclude={"action", "receipt"})
    if action == "save_message":
        result = await save_message(owner, req)
    elif action == "register":
        if not req.conversation_id or not req.message_id or not req.receipt:
            raise HTTPException(422, "memory_bad_input")
        verified = service.receipt_digest(owner, str(req.conversation_id), req.receipt)
        if verified is None:
            raise HTTPException(422, "memory_bad_input")
        operation, digest, answer_digest = verified
        result = await service.write(owner, "register", **{**args, "operation_id": operation},
                                     digest=digest, answer_digest=answer_digest)
    elif action == "import_draft":
        require_feature("MEMORY_IMPORT_ENABLED")
        if not req.text or len(req.text) > 6000:
            raise HTTPException(422, "memory_bad_input")
        if not service.usable(req.text, limit=6000):
            raise HTTPException(422, "memory_content_ineligible")
        draft = await service.structured(
            service.RULES + 'Exclude health. Reply {"items":[{"text":"...","category":"..."}]}.',
            {"paste": req.text, "categories": sorted(service.CATEGORIES)},
        )
        if draft is None:
            raise HTTPException(503, "memory_unavailable")
        items = draft.get("items")
        return {"items": [item for item in items[:20] if service.valid_item(item)] if isinstance(items, list) else []}
    else:
        if action == "settings":
            if req.learn_from_chats:
                require_feature("MEMORY_LEARNING_ENABLED")
            if req.reference_chat_history:
                require_feature("MEMORY_RECALL_ENABLED")
        if action in ("summary", "project_mode"):
            require_feature("MEMORY_SUMMARIES_ENABLED")
        if action in ("edit", "summary"):
            if (action == "edit" or req.text) and not service.usable(req.text, explicit=True, limit=1200 if action == "summary" else 300):
                raise HTTPException(422, "memory_content_ineligible")
            args["text"] = (req.text or "").strip()
        if action == "import":
            require_feature("MEMORY_IMPORT_ENABLED")
            if not req.items or not all(service.valid_item(item.model_dump()) for item in req.items):
                raise HTTPException(422, "memory_content_ineligible")
        if action == "delete_chat" and req.forget:
            require_feature("MEMORY_RECALL_ENABLED")
        required = {"chat_mode": ("conversation_id", "enabled"), "project_mode": ("project_id", "enabled"),
                    "flush": ("conversation_id",), "delete_chat": ("conversation_id",),
                    "edit": ("id",), "delete": ("id",), "undo": ("operation_id",)}
        if any(key not in args for key in required.get(action, ())):
            raise HTTPException(422, "memory_bad_input")
        result = await service.write(owner, action, **args)
    if result is None:
        raise HTTPException(404, "memory_not_found")
    return result
