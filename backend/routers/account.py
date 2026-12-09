"""Account exports, chat purges, and hard account deletion."""
import logging
from datetime import datetime, timezone
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response, Security
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, ConfigDict

import observability
from auth import Principal, _bearer, get_capabilities, require_user
from ratelimit import rate_limited_scope
from routers.trace import trace_request
from services.account_auth import (
    ACCOUNT_UNAVAILABLE, account_id, auth_error_code, json_body, live_auth_user,
    require_recent_sign_in, supabase_request,
)
from services.account_export import account_exists, export_json

router = APIRouter(prefix="/account", tags=["account"], dependencies=[Depends(trace_request)])
logger = logging.getLogger(__name__)
NO_STORE = {"Cache-Control": "private, no-store"}
_DELETE = rate_limited_scope("account_delete", principal_dependency=require_user)
_CHATS = rate_limited_scope("account_chats", principal_dependency=require_user)
_EXPORT = rate_limited_scope("account_export", principal_dependency=require_user)
_active_exports: set[str] = set()
_DELETION_TIMEOUT = httpx.Timeout(connect=2.0, read=15.0, write=3.0, pool=2.0)


class AccountConfirmation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm_email: str = ""


class ChatPurge(BaseModel):
    model_config = ConfigDict(extra="forbid")
    operation_id: UUID


class _AccountExportResponse(StreamingResponse):
    def __init__(self, user_id: str, content, **kwargs):
        super().__init__(content, **kwargs)
        self.user_id = user_id

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            _active_exports.discard(self.user_id)


def _email_matches(confirmation: str, email: str | None) -> bool:
    return isinstance(email, str) and bool(email.strip()) and confirmation == email.strip().lower()


def _user_absent(response: httpx.Response) -> bool:
    return response.status_code == 404 and auth_error_code(response) == "user_not_found"


async def _already_deleted(path: str) -> bool:
    try:
        return _user_absent(await supabase_request("GET", path))
    except (httpx.HTTPError, HTTPException):
        return False


@router.delete("", status_code=204)
async def delete_account(
    req: AccountConfirmation,
    principal: Principal = Depends(_DELETE),
    credentials: HTTPAuthorizationCredentials = Security(_bearer),
):
    user_id = account_id(principal)
    if len(req.confirm_email) > 320:
        raise HTTPException(400, "email_confirmation_failed", headers=NO_STORE)
    confirmation = req.confirm_email.strip().lower()
    if not confirmation or not _email_matches(confirmation, principal.email):
        raise HTTPException(400, "email_confirmation_failed", headers=NO_STORE)
    path = f"/auth/v1/admin/users/{user_id}"

    try:
        user = await live_auth_user(user_id, credentials.credentials, principal)
    except HTTPException as exc:
        if exc.detail == "session_invalid" and await _already_deleted(path):
            return Response(status_code=204, headers=NO_STORE)
        raise
    if not _email_matches(confirmation, user.get("email")):
        raise HTTPException(400, "email_confirmation_failed", headers=NO_STORE)
    require_recent_sign_in(principal)
    try:
        grants = await get_capabilities(user_id, fresh=True)
    except HTTPException as exc:
        raise HTTPException(503, ACCOUNT_UNAVAILABLE, headers=NO_STORE) from exc
    if grants:
        raise HTTPException(409, "admin_account", headers=NO_STORE)

    try:
        response = await supabase_request(
            "DELETE", path, json={"should_soft_delete": False}, timeout=_DELETION_TIMEOUT
        )
    except httpx.HTTPError as exc:
        if await _already_deleted(path):
            return Response(status_code=204, headers=NO_STORE)
        raise HTTPException(502, "deletion_unconfirmed", headers=NO_STORE) from exc

    if response.status_code in (200, 204):
        logger.info("account deleted", extra={"user_id": user_id, "request_id": observability.current_request_id()})
    elif not _user_absent(response):
        if response.status_code >= 500:
            if await _already_deleted(path):
                return Response(status_code=204, headers=NO_STORE)
            raise HTTPException(502, "deletion_unconfirmed", headers=NO_STORE)
        raise HTTPException(502, "deletion_failed", headers=NO_STORE)
    return Response(status_code=204, headers=NO_STORE)


@router.delete("/chats")
async def delete_chats(
    req: ChatPurge,
    response: Response,
    principal: Principal = Depends(_CHATS),
    credentials: HTTPAuthorizationCredentials = Security(_bearer),
):
    user_id = account_id(principal)
    await live_auth_user(user_id, credentials.credentials, principal)
    require_recent_sign_in(principal)
    try:
        upstream = await supabase_request(
            "POST", "/rest/v1/rpc/purge_chat_history",
            json={"p_user_id": user_id, "p_operation_id": str(req.operation_id)},
            timeout=_DELETION_TIMEOUT,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(502, "chat_deletion_unconfirmed", headers=NO_STORE) from exc
    receipt = json_body(upstream)
    if upstream.status_code == 200 and upstream.content == b"null":
        raise HTTPException(401, "session_invalid", headers=NO_STORE)
    if upstream.status_code != 200 or not isinstance(receipt, dict) or "deleted_chat_count" not in receipt:
        raise HTTPException(502, "chat_deletion_unconfirmed", headers=NO_STORE)
    response.headers.update(NO_STORE)
    return receipt


@router.get("/export")
async def download_account(
    request: Request,
    principal: Principal = Depends(_EXPORT),
    credentials: HTTPAuthorizationCredentials = Security(_bearer),
):
    user_id = account_id(principal)
    user = await live_auth_user(user_id, credentials.credentials, principal)
    require_recent_sign_in(principal)

    if user_id in _active_exports:
        raise HTTPException(429, "export_in_progress", headers={**NO_STORE, "Retry-After": "10"})
    _active_exports.add(user_id)
    try:
        if not await account_exists(user_id):
            raise HTTPException(401, "session_invalid", headers=NO_STORE)
    except BaseException as exc:
        _active_exports.discard(user_id)
        if isinstance(exc, (httpx.HTTPError, ValueError)):
            raise HTTPException(503, ACCOUNT_UNAVAILABLE, headers=NO_STORE) from exc
        raise

    filename = f"sjsu-student-support-data-{datetime.now(timezone.utc).date()}.json"
    return _AccountExportResponse(
        user_id,
        export_json(user_id, user, request, observability.current_request_id()),
        media_type="application/json",
        headers={**NO_STORE, "Content-Disposition": f'attachment; filename="{filename}"'},
    )
