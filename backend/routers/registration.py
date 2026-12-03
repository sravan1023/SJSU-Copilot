"""Registration Info read API: terms and deadlines.

Open to guests (`require_principal` inside `rate_limited_scope`): it is all
public campus data. The scope is "reg", the key `ratelimit._SCOPE_DEFAULTS`
uses, so browsing deadlines can't spend the chat budget.
"""
import logging

from fastapi import APIRouter, Depends, HTTPException, Query

import observability
from campus import terms
from ratelimit import rate_limited_scope
from routers.trace import trace_request
from services import registration

logger = logging.getLogger(__name__)
# The trace dependency is listed first so it runs before auth and the rate
# limiter: their warnings then carry the request id.
router = APIRouter(tags=["registration"], dependencies=[Depends(trace_request)])

_reg_limited = Depends(rate_limited_scope("reg"))


def _guard() -> None:
    # Read per call so the rollback is one env change and a restart. Checked
    # after auth and rate limiting: a 503 is for callers who could have been served.
    if not registration.enabled():
        raise HTTPException(status_code=503, detail="Registration info is turned off")


def _unavailable(exc: registration.RegistrationUnavailable) -> HTTPException:
    logger.warning(
        "registration unavailable",
        extra={"request_id": observability.current_request_id(), "reason": str(exc)},
    )
    return HTTPException(status_code=503, detail="Registration info is temporarily unavailable")


@router.get("/registration/terms", dependencies=[_reg_limited])
async def get_terms():
    _guard()
    try:
        return await registration.list_terms()
    except registration.RegistrationUnavailable as exc:
        raise _unavailable(exc)


@router.get("/registration/deadlines", dependencies=[_reg_limited])
async def get_deadlines(term: str | None = Query(default=None, max_length=32)):
    _guard()
    today = registration.pacific_today()
    if term is None:
        resolved = registration.resolve_term("this semester", today)
    else:
        if not terms.TERM_KEY_RE.match(term):
            raise HTTPException(status_code=422, detail="term must look like fall-2026")
        # The page's selector chose this term; no question exists to have "named" it.
        resolved = registration.explicit_term(term)
    observability.record("reg_term_resolution", resolved.kind)
    try:
        body = await registration.term_events(resolved.term, today=today)
    except registration.RegistrationUnavailable as exc:
        raise _unavailable(exc)
    body["how"] = resolved.how
    return body


def _term_or(default_phrase: str, term: str | None) -> str:
    if term is None:
        return registration.resolve_term(default_phrase, registration.pacific_today()).term
    if not terms.TERM_KEY_RE.match(term):
        raise HTTPException(status_code=422, detail="term must look like fall-2026")
    return term


@router.get("/registration/classes", dependencies=[_reg_limited])
async def get_classes(
    term: str | None = Query(default=None, max_length=32),
    q: str | None = Query(default=None, max_length=60),
    ge: str | None = Query(default=None, max_length=32),
    mode: str | None = Query(default=None, max_length=20),
    open_only: bool = False,
    limit: int = Query(default=50, ge=1, le=registration.CLASS_LIMIT_MAX),
    offset: int = Query(default=0, ge=0, le=10_000),
):
    _guard()
    resolved = _term_or("this semester", term)
    try:
        return await registration.search_classes(
            resolved, q=q, ge=ge, mode=mode, open_only=open_only, limit=limit, offset=offset
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except registration.RegistrationUnavailable as exc:
        raise _unavailable(exc)


@router.get("/registration/final-exam", dependencies=[_reg_limited])
async def get_final_exam(
    class_number: int = Query(ge=1000, le=999_999),
    term: str | None = Query(default=None, max_length=32),
):
    _guard()
    try:
        return await registration.final_exam(_term_or("this semester", term), class_number)
    except registration.RegistrationUnavailable as exc:
        raise _unavailable(exc)


@router.get("/registration/offerings", dependencies=[_reg_limited])
async def get_offerings(
    courses: str = Query(max_length=1500, description="Comma-separated course keys, e.g. CS 146,CMPE 255"),
    term: str | None = Query(default=None, max_length=32),
):
    _guard()
    items = [c for c in courses.split(",") if c.strip()]
    if len(items) > registration.OFFERINGS_MAX_COURSES:
        raise HTTPException(status_code=422, detail="too many courses")
    try:
        return await registration.offerings(_term_or("next semester", term), items)
    except registration.RegistrationUnavailable as exc:
        raise _unavailable(exc)
