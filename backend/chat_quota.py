"""Durable chat quota: a long window on top of the per-minute limiter.

`ratelimit.py` protects the provider from bursts, but its counters live in
process memory -- a restart, redeploy or second worker starts from zero. This
module is the durable half: every answer reserves a row in `public.chat_usage`
through `consume_chat_quota()`, so 50 answers stay 50 answers across deploys.

Two subjects, deliberately different:

* a signed-in user is `user:<uuid>`, so the cap follows the account;
* a guest is `ip:<HMAC-SHA256(address)>` keyed with the server's service secret.
  A guest id is free to mint, so keying on it would make the guest cap
  decorative. HMAC rather than a bare hash means the stored value cannot be
  reversed by enumerating the roughly four billion IPv4 addresses.

The database is on the chat path. If it cannot be reached, the answer is
allowed rather than failing the turn: availability of the product wins over a
perfect count, and `chat_quota_unavailable` makes the gap visible. The existing
per-minute limits still run before this dependency.

Env is read per call, like `ratelimit.py`, so tests and operators can change it
with `patch.dict(os.environ, ...)` without reloading modules.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import math
import os
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import Depends, Request
from fastapi.responses import JSONResponse

import observability
import runtime
from auth import Principal, require_principal

logger = logging.getLogger(__name__)

DEFAULT_USER_LIMIT = 50
DEFAULT_GUEST_LIMIT = 10
DEFAULT_WINDOW_HOURS = 5.0


class QuotaUnavailable(RuntimeError):
    """The quota function could not be read or returned an unusable shape."""


@dataclass(frozen=True)
class QuotaResult:
    allowed: bool
    used: int = 0
    reset_at: str | datetime | None = None
    unavailable: bool = False


@dataclass(frozen=True)
class QuotaReservation:
    """What this turn spent, and whether refunding it is possible."""

    subject: str | None = None
    counted: bool = False
    limit: int = 0
    used: int = 0
    reset_at: str | datetime | None = None


# The dependency stores the reservation on request.state so an exception that
# happens after dependencies but before the handler runs -- a 422 from body
# validation, for example -- can give the answer back.
_RESERVATION_STATE = "chat_quota_reservation"


class QuotaExceeded(Exception):
    """The caller is at the cap. The app turns this into the top-level 429 body."""

    def __init__(
        self,
        limit: int,
        reset_at: str | datetime | None,
        used: int = 0,
        window_hours: float = DEFAULT_WINDOW_HOURS,
    ):
        super().__init__("chat quota exhausted")
        self.limit = limit
        self.reset_at = reset_at
        self.used = used
        self.window_hours = window_hours

    def reset_value(self) -> str:
        reset = self.reset_at
        if isinstance(reset, datetime):
            return _as_utc(reset).isoformat()
        if isinstance(reset, str) and reset.strip():
            return reset
        # A missing reset_at should not produce a body the UI cannot parse. Use
        # the end of the current window as a conservative fallback.
        return (datetime.now(timezone.utc) + timedelta(hours=self.window_hours)).isoformat()

    def body(self) -> dict:
        return {"code": "quota", "limit": self.limit, "reset_at": self.reset_value()}

    def retry_after(self) -> str:
        reset = _as_datetime(self.reset_at)
        if reset is None:
            seconds = self.window_hours * 3600.0
        else:
            seconds = (reset - datetime.now(timezone.utc)).total_seconds()
        return str(max(1, math.ceil(seconds)))


def enabled() -> bool:
    return os.getenv("CHAT_QUOTA_ENABLED", "true").strip().lower() not in (
        "0",
        "false",
        "no",
        "off",
    )


def _int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError:
        logger.warning("%s is not a whole number; using %s", name, default)
        return default
    return value if value >= 0 else default


def limit_for(kind: str) -> int:
    if kind == "user":
        return _int("CHAT_QUOTA_USER", DEFAULT_USER_LIMIT)
    return _int("CHAT_QUOTA_GUEST", DEFAULT_GUEST_LIMIT)


def window_hours() -> float:
    raw = os.getenv("CHAT_QUOTA_WINDOW_HOURS", "").strip()
    if not raw:
        return DEFAULT_WINDOW_HOURS
    try:
        value = float(raw)
    except ValueError:
        logger.warning("CHAT_QUOTA_WINDOW_HOURS is not a number; using %s", DEFAULT_WINDOW_HOURS)
        return DEFAULT_WINDOW_HOURS
    if not math.isfinite(value) or value <= 0:
        return DEFAULT_WINDOW_HOURS
    return value


def subject_for(principal: Principal, request: Request) -> str:
    """The durable key for this caller. Raw addresses never reach the database."""
    if principal.kind == "user" and principal.user_id:
        return f"user:{principal.user_id}"

    # Imported here rather than at module load so ratelimit can re-export this
    # module without an import cycle.
    from ratelimit import client_ip

    address = client_ip(request)
    secret = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    if secret:
        # HMAC, not a bare hash: an unsalted SHA-256 over an IPv4 address is
        # reversible by enumerating the address space. The service key is
        # already required by this process and is stable across restarts.
        digest = hmac.new(
            secret.encode("utf-8"), address.encode("utf-8"), hashlib.sha256
        ).hexdigest()
    else:
        # No service key also means the quota RPC is unavailable, so this value
        # is not stored. Keep it deterministic for direct callers and tests.
        digest = hashlib.sha256(address.encode("utf-8")).hexdigest()
    return f"ip:{digest}"


def _headers() -> dict[str, str]:
    key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    return {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }


async def _call_rpc(name: str, payload: dict):
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    if not url or not key:
        raise QuotaUnavailable("Supabase is not configured")

    endpoint = f"{url}/rest/v1/rpc/{name}"
    try:
        shared = runtime.get_supabase_client()
        if shared is not None:
            response = await shared.post(
                endpoint, json=payload, headers=_headers(), timeout=3.0
            )
        else:
            # No lifespan (scripts, ASGI test transports). Same fallback shape
            # as auth.py's grants lookup.
            async with httpx.AsyncClient(timeout=3.0, follow_redirects=False) as client:
                response = await client.post(
                    endpoint, json=payload, headers=_headers(), timeout=3.0
                )
    except httpx.HTTPError as exc:
        raise QuotaUnavailable(f"database unreachable ({type(exc).__name__})") from exc

    if response.status_code >= 400:
        raise QuotaUnavailable(f"database error {response.status_code}")

    try:
        return response.json()
    except ValueError as exc:
        raise QuotaUnavailable("database returned invalid JSON") from exc


def _result_row(data) -> dict:
    if isinstance(data, dict):
        return data
    if isinstance(data, list) and data and isinstance(data[0], dict):
        return data[0]
    raise QuotaUnavailable("database returned an unexpected shape")


async def consume_chat_quota(
    subject: str,
    limit: int,
    hours: float = DEFAULT_WINDOW_HOURS,
) -> QuotaResult:
    """Reserve one answer, or report the cap. Failures come back as allowed.

    The caller is expected to check `unavailable` and count it; returning a
    result rather than raising keeps the route's failure path simple.
    """
    payload = {
        "p_subject": subject,
        "p_limit": limit,
        "p_window": f"{hours} hours",
    }
    try:
        row = _result_row(await _call_rpc("consume_chat_quota", payload))
        return QuotaResult(
            allowed=bool(row.get("allowed")),
            used=int(row.get("used") or 0),
            reset_at=row.get("reset_at"),
        )
    except Exception as exc:
        # Never block an answer on the quota store. CancelledError is a
        # BaseException, so a client cancel still unwinds normally.
        logger.warning(
            "chat quota unavailable; allowing answer",
            extra={"error": type(exc).__name__},
        )
        return QuotaResult(allowed=True, unavailable=True)


async def refund_chat_quota(subject: str | None) -> bool:
    """Delete a subject's newest reservation. Best-effort, never raises."""
    if not subject:
        return False
    try:
        await _call_rpc("refund_chat_quota", {"p_subject": subject})
        return True
    except Exception as exc:
        logger.warning(
            "chat quota refund failed",
            extra={"error": type(exc).__name__},
        )
        return False


async def refund(reservation: QuotaReservation) -> bool:
    if not reservation.counted:
        return False
    return await refund_chat_quota(reservation.subject)


async def refund_reserved(request: Request) -> bool:
    """Refund the reservation stored by this request, once.

    Used by failure paths that run outside the stream generator: concurrency
    rejection and request-validation 422s. Returns True when a reservation was
    found and a refund was attempted, even if the RPC itself failed. Clearing
    the state makes a second handler or exception safe.
    """
    reservation = getattr(request.state, _RESERVATION_STATE, None)
    if not isinstance(reservation, QuotaReservation) or not reservation.counted:
        return False
    setattr(request.state, _RESERVATION_STATE, None)
    await refund(reservation)
    return True


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _as_datetime(value: str | datetime | None) -> datetime | None:
    if isinstance(value, datetime):
        return _as_utc(value)
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return _as_utc(parsed)


async def chat_quota(
    request: Request,
    principal: Principal = Depends(require_principal),
) -> QuotaReservation:
    """Reserve one answer for this caller, or raise QuotaExceeded.

    A FastAPI dependency rather than middleware, for the same reason as
    `rate_limited`: /api/chat streams, and middleware would finish before the
    stream it is meant to bound. It runs before the response object is built,
    so a 429 reaches the client without opening a provider stream.
    """
    if not enabled():
        reservation = QuotaReservation()
        setattr(request.state, _RESERVATION_STATE, reservation)
        return reservation

    limit = limit_for(principal.kind)
    hours = window_hours()
    subject = subject_for(principal, request)

    try:
        result = await consume_chat_quota(subject, limit, hours)
    except Exception as exc:
        # consume_chat_quota normally absorbs this; the guard keeps a patched or
        # future implementation from turning a quota outage into a chat outage.
        logger.warning(
            "chat quota unavailable; allowing answer",
            extra={"error": type(exc).__name__},
        )
        result = QuotaResult(allowed=True, unavailable=True)

    if result.unavailable:
        # The trace is started inside the stream, after dependencies; record the
        # flag here so routers/chat.py can emit the counter once it is active.
        request.state.chat_quota_unavailable = True
        observability.incr("chat_quota_unavailable")
        reservation = QuotaReservation(subject=subject, limit=limit, counted=False)
        setattr(request.state, _RESERVATION_STATE, reservation)
        return reservation

    if not result.allowed:
        logger.info(
            "chat quota reached",
            extra={"kind": principal.kind, "limit": limit, "used": result.used},
        )
        raise QuotaExceeded(
            limit=limit,
            reset_at=result.reset_at,
            used=result.used,
            window_hours=hours,
        )

    reservation = QuotaReservation(
        subject=subject,
        counted=True,
        limit=limit,
        used=result.used,
        reset_at=result.reset_at,
    )
    setattr(request.state, _RESERVATION_STATE, reservation)
    return reservation


async def quota_exceeded_handler(request: Request, exc: QuotaExceeded) -> JSONResponse:
    """Return the quota body at the top level, not wrapped in FastAPI's detail.

    The UI reads `reset_at` from this body because the current CORS policy does
    not expose Retry-After to the browser. Retry-After is still sent for
    non-browser clients.
    """
    return JSONResponse(
        status_code=429,
        content=exc.body(),
        headers={"Retry-After": exc.retry_after()},
    )
