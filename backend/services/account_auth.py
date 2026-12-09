"""Live session checks for account operations and shared Supabase requests."""
import os
import time
from uuid import UUID

import httpx
from fastapi import Depends, HTTPException, Security
from fastapi.security import HTTPAuthorizationCredentials

import runtime
from auth import Principal, _bearer, require_user

ACCOUNT_UNAVAILABLE = "account_check_unavailable"
SESSION_ERRORS = {"session_not_found", "session_expired", "user_not_found", "bad_jwt"}


def json_body(response: httpx.Response):
    try:
        return response.json()
    except ValueError:
        return None


def auth_error_code(response: httpx.Response) -> str:
    body = json_body(response)
    if isinstance(body, dict):
        code = body.get("error_code")
        return code if isinstance(code, str) else ""
    return ""


async def supabase_request(method: str, path: str, *, token: str | None = None, **kwargs):
    url = os.getenv("SUPABASE_URL", "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_KEY", "")
    api_key = (os.getenv("SUPABASE_ANON_KEY") or service_key) if token else service_key
    if not url or not api_key:
        raise HTTPException(503, ACCOUNT_UNAVAILABLE)
    headers = {"apikey": api_key, "Authorization": f"Bearer {token or service_key}"}
    client = runtime.get_supabase_client()
    if client is not None:
        return await client.request(method, f"{url}{path}", headers=headers, **kwargs)
    async with httpx.AsyncClient(timeout=3.0, follow_redirects=False) as client:
        return await client.request(method, f"{url}{path}", headers=headers, **kwargs)


def account_id(principal: Principal) -> str:
    try:
        return str(UUID(principal.user_id or ""))
    except ValueError as exc:
        raise HTTPException(401, "session_invalid") from exc


def require_recent_sign_in(principal: Principal) -> None:
    now = time.time()
    entries = principal.claims.get("amr")
    if isinstance(entries, list):
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            timestamp = entry.get("timestamp")
            if (
                entry.get("method") in ("password", "oauth")
                and type(timestamp) is int
                and now - 600 <= timestamp <= now
            ):
                return
    raise HTTPException(401, "reauth_required")


async def live_auth_user(user_id: str, token: str, principal: Principal) -> dict:
    try:
        UUID(principal.claims.get("session_id") or "")
    except (ValueError, AttributeError, TypeError) as exc:
        raise HTTPException(401, "session_invalid") from exc
    try:
        response = await supabase_request("GET", "/auth/v1/user", token=token)
    except httpx.HTTPError as exc:
        raise HTTPException(503, ACCOUNT_UNAVAILABLE) from exc
    if response.status_code in (401, 403, 404) and auth_error_code(response) in SESSION_ERRORS:
        raise HTTPException(401, "session_invalid")
    user = json_body(response)
    if response.status_code != 200 or not isinstance(user, dict) or user.get("id") != user_id:
        raise HTTPException(503, ACCOUNT_UNAVAILABLE)
    return user


async def require_live_user(
    principal: Principal = Depends(require_user),
    credentials: HTTPAuthorizationCredentials = Security(_bearer),
) -> Principal:
    await live_auth_user(account_id(principal), credentials.credentials, principal)
    return principal
