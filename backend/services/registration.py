"""Read side of Registration Info: terms and deadlines from the campus snapshots.

The offline refresh (`backend/campus/`) writes; this module only reads, through
the shared Supabase client with the service key (no table is granted to anon).
Readers resolve through `campus_current`, never by snapshot `status`, which can
lag the pointer after a crash.

**Caches.** A pointer is cached for 5 minutes, so a flip is seen after at most
5 minutes, which is fine for a page that changes a few times a term. A
snapshot's event rows are cached by `snapshot_id` (LRU, `EVENT_CACHE_SIZE`):
the refresh writes a new snapshot instead of editing one, so a snapshot's rows
never change.

**A cached pointer can name a pruned snapshot.** A refresh prunes snapshots
older than 24 h that no pointer names, and two refreshes inside the 5-minute
TTL can leave a cached pointer naming a snapshot that is already gone. That
shows up as 0 event rows. `_pointer_rows` then drops the pointer entry, reads
the pointer once more and retries, so a stale pointer never becomes an "ok"
answer with no deadlines.

**Pacific time.** "Today" is the calendar date in America/Los_Angeles. At 23:30
Pacific the UTC date is already tomorrow, and a deadline that is "today" would
read as passed.
"""
from __future__ import annotations

import logging
import os
import re
import time
from collections import OrderedDict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from datetime import time as dt_time
from zoneinfo import ZoneInfo

import httpx

import observability
import runtime
from campus import terms

logger = logging.getLogger(__name__)

PACIFIC = ZoneInfo("America/Los_Angeles")
POINTER_TTL_S = 300.0
NEGATIVE_TTL_S = 60.0  # a term the refresh has just loaded should appear soon
STALE_AFTER = timedelta(hours=48)
EVENT_CACHE_SIZE = 32  # snapshots; ~30-60 small rows each, so a few hundred KB at most
EVENT_LIMIT = 1000  # a term calendar is ~30 cells; this is a ceiling, not a page size
# Academic-calendar rows are kept if they overlap the term's nominal window
# widened by this much at each end (see term_events).
ACADEMIC_WINDOW_MARGIN_DAYS = 14

# Regular terms in calendar order. Winter is a January extra: it can be named
# explicitly but is never what "this semester" means (campus.terms.current_term
# treats January as spring).
_REGULAR = ("spring", "summer", "fall")
_SEASON_RE = re.compile(r"\b(spring|summer|fall|winter)\b(?:[\s\-]*(20\d{2}|'\d{2}))?", re.I)
_THIS_RE = re.compile(r"\b(this|current|now)\b", re.I)
_NEXT_RE = re.compile(r"\bnext\b", re.I)


class RegistrationUnavailable(RuntimeError):
    """Supabase failed, timed out, or lacks the campus tables."""


def enabled() -> bool:
    return os.getenv("REG_API_ENABLED", "true").strip().lower() not in ("0", "false", "no", "off")


def pacific_today(now: datetime | None = None) -> date:
    now = now or datetime.now(timezone.utc)
    return now.astimezone(PACIFIC).date()


# -- Term resolution ------------------------------------------------------------


@dataclass(frozen=True)
class Resolution:
    term: str | None
    how: str
    # Fixed vocabulary for traces: explicit | this | between | next | unresolved.
    # `how` can contain the user's own words, so it must never be recorded.
    kind: str = "unresolved"


def term_label(term_key: str) -> str:
    season, year = terms.split_term(term_key)
    return f"{season.capitalize()} {year}"


def _fmt(d: date) -> str:
    return f"{d:%b} {d.day}"


def _regular_terms_around(today: date) -> list[str]:
    return [
        f"{s}-{y}" for y in (today.year - 1, today.year, today.year + 1) for s in _REGULAR
    ]


def explicit_term(key: str) -> Resolution:
    """A term the caller chose directly (the page's selector): no question exists."""
    return Resolution(key, f"Showing {term_label(key)}.", "explicit")


def _this_term(today: date) -> tuple[str, str, str]:
    """The regular term containing `today`, else the next to start, with the reason."""
    # The explanation names the term and never prints term_window's dates: those
    # are nominal sizing values (Fall: Aug 20 - Dec 15), not SJSU's calendar
    # (Fall 2026: Aug 19 - Dec 7), and this text is shown beside SJSU's real
    # dates. The real first and last days are events on the same page.
    when = f"today ({_fmt(today)}, {today.year}, Pacific)"
    candidates = _regular_terms_around(today)
    for key in candidates:
        start, end = terms.term_window(key)
        if start <= today <= end:
            return key, f"{when} falls in the {term_label(key)} term", "this"
    for key in candidates:
        start, _ = terms.term_window(key)
        if start > today:
            return key, (
                f"{when} falls between terms, so this is the next term to start: "
                f"{term_label(key)}"
            ), "between"
    raise ValueError("no term found")  # unreachable: three years of candidates


def _semester_after(term_key: str) -> str:
    """Fall -> Spring (decision); Spring and Summer -> Fall.

    Summer is not skipped by accident: students asking about "next semester" in
    spring mean fall. A summer question names summer.
    """
    season, year = terms.split_term(term_key)
    return f"spring-{year + 1}" if season == "fall" else f"fall-{year}"


def _explicit(phrase: str, today: date) -> Resolution | None:
    m = _SEASON_RE.search(phrase)
    if not m:
        return None
    season = m.group(1).lower()
    if m.group(2):
        yr = int(m.group(2).lstrip("'"))
        yr += 2000 if yr < 100 else 0
        key = f"{season}-{yr}"
        if not terms.is_term_key(key):
            return None
        return Resolution(key, f"{term_label(key)} was named in the question", "explicit")
    # A season without a year: the first one not yet over.
    for y in (today.year - 1, today.year, today.year + 1, today.year + 2):
        key = f"{season}-{y}"
        if terms.term_window(key)[1] >= today:
            return Resolution(
                key,
                f"{season.capitalize()} was named without a year, so the next one: {term_label(key)}",
                "explicit",
            )
    return None


def resolve_term(phrase: str | None, today: date) -> Resolution:
    """Which term a phrase means, and why. `term` is None if it cannot be told.

    Order: an explicit term wins; "this semester" is the term whose window holds
    `today`; between terms it is the next term to start; "next semester" is the
    term after that one.
    """
    text = (phrase or "").strip()
    if terms.is_term_key(text.lower()):
        key = text.lower()
        return Resolution(key, f"{term_label(key)} was named in the question", "explicit")
    explicit = _explicit(text, today) if text else None
    if explicit:
        return explicit
    this, why, this_kind = _this_term(today)
    if _NEXT_RE.search(text):
        nxt = _semester_after(this)
        return Resolution(nxt, f"'next semester' follows {term_label(this)}: {why}", "next")
    if not text or _THIS_RE.search(text) or re.search(r"semester|term|quarter", text, re.I):
        return Resolution(this, why, this_kind)
    # `how` is shown to the caller only; it is never recorded (see Resolution.kind).
    return Resolution(None, f"could not tell which term {text[:40]!r} means", "unresolved")


# -- Supabase reads -------------------------------------------------------------


def _headers() -> dict[str, str]:
    key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    return {"apikey": key, "Authorization": f"Bearer {key}", "Accept": "application/json"}


async def get_rows(path: str, params: dict) -> list[dict]:
    """GET a PostgREST table. Any failure is `RegistrationUnavailable`."""
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    if not url or not os.getenv("SUPABASE_SERVICE_KEY", "").strip():
        raise RegistrationUnavailable("Supabase is not configured")
    endpoint = f"{url}/rest/v1/{path}"
    try:
        shared = runtime.get_supabase_client()
        if shared is not None:
            res = await shared.get(endpoint, params=params, headers=_headers())
        else:
            async with httpx.AsyncClient(timeout=3.0, follow_redirects=False) as client:
                res = await client.get(endpoint, params=params, headers=_headers())
    except httpx.HTTPError as exc:
        raise RegistrationUnavailable(f"database unreachable ({type(exc).__name__})") from exc
    if res.status_code >= 400:
        # A missing table arrives as 404 (PGRST205); the status is enough to tell
        # an operator where to look, and the body can name internals.
        raise RegistrationUnavailable(f"database error {res.status_code}")
    try:
        rows = res.json()
    except ValueError as exc:
        raise RegistrationUnavailable("database returned invalid JSON") from exc
    if not isinstance(rows, list):
        raise RegistrationUnavailable("database returned an unexpected shape")
    return rows


_cache: dict[tuple[str, str], tuple[float, object]] = {}


# snapshot_id -> that snapshot's event rows, least recently used first.
_rows_cache: OrderedDict[str, list[dict]] = OrderedDict()


def clear_cache() -> None:
    _cache.clear()
    _rows_cache.clear()


async def _snapshot_rows(snapshot_id: str) -> list[dict]:
    """Event rows of one snapshot. Cached only when non-empty, so a pruned or
    half-written snapshot is asked about again rather than remembered as empty."""
    hit = _rows_cache.get(snapshot_id)
    if hit is not None:
        _rows_cache.move_to_end(snapshot_id)
        observability.incr("reg_rows_cache_hit")
        return hit
    rows = await get_rows(
        "reg_term_events",
        {
            "select": "category,label_raw,date_raw,start_date,end_date,event_key",
            "snapshot_id": f"eq.{snapshot_id}",
            "order": "start_date.asc.nullslast",
            "limit": str(EVENT_LIMIT),
        },
    )
    if rows:
        _rows_cache[snapshot_id] = rows
        while len(_rows_cache) > EVENT_CACHE_SIZE:
            _rows_cache.popitem(last=False)
    return rows


async def _pointer_rows(source: str, scope: str) -> tuple[dict, dict, list[dict]] | None:
    """(pointer, snapshot row, event rows), retrying once past a stale pointer.

    Zero rows from a pointer that came out of the cache means its snapshot may
    have been pruned since. Drop the entry (and the term list, which was built
    from the same pointers), re-read, and try again. Zero rows from a pointer
    read just now are returned as they are.
    """
    for attempt in (0, 1):
        cached = (hit := _cache.get((source, scope))) is not None and hit[0] > time.monotonic()
        found = await _pointer(source, scope)
        if found is None:
            return None
        rows = await _snapshot_rows(found[0]["snapshot_id"])
        if rows or attempt == 1 or not cached:
            return found[0], found[1], rows
        observability.incr("reg_stale_pointer_retry")
        _cache.pop((source, scope), None)
        _cache.pop(("registrar", "*"), None)
    return None  # unreachable


def _cache_get(key: tuple[str, str]):
    hit = _cache.get(key)
    if hit and hit[0] > time.monotonic():
        observability.incr("reg_pointer_cache_hit")
        return True, hit[1]
    return False, None


def _cache_put(key: tuple[str, str], value, ttl: float) -> None:
    if len(_cache) > 64:  # keys are bounded by terms and years; this is a backstop
        _cache.clear()
    _cache[key] = (time.monotonic() + ttl, value)


def _snapshot_block(term: str, pointer: dict, snap: dict, now: datetime) -> dict:
    verified = _ts(pointer.get("verified_at"))
    return {
        "term": term,
        "source_url": snap.get("source_url"),
        "page_last_updated": snap.get("page_last_updated"),
        "fetched_at": snap.get("fetched_at"),
        "verified_at": pointer.get("verified_at"),
        "stale": verified is None or now - verified > STALE_AFTER,
    }


def _ts(value) -> datetime | None:
    if not value:
        return None
    dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def _pointer(source: str, scope: str) -> tuple[dict, dict] | None:
    """(pointer, snapshot row) for one (source, scope), or None. Cached."""
    key = (source, scope)
    hit, value = _cache_get(key)
    if hit:
        return value  # type: ignore[return-value]
    rows = await get_rows(
        "campus_current",
        {
            "select": "snapshot_id,verified_at",
            "source_key": f"eq.{source}",
            "scope_key": f"eq.{scope}",
            "limit": "1",
        },
    )
    if not rows:
        _cache_put(key, None, NEGATIVE_TTL_S)
        return None
    pointer = rows[0]
    snaps = await get_rows(
        "campus_snapshots",
        {
            "select": "id,source_url,page_last_updated,fetched_at",
            "id": f"eq.{pointer['snapshot_id']}",
            "limit": "1",
        },
    )
    if not snaps:
        # Pointer without a snapshot cannot happen under the FK; treat it as not loaded.
        _cache_put(key, None, NEGATIVE_TTL_S)
        return None
    value = (pointer, snaps[0])
    _cache_put(key, value, POINTER_TTL_S)
    return value


# -- Public API -----------------------------------------------------------------


def _ay_for_term(term_key: str) -> str:
    season, year = terms.split_term(term_key)
    return terms.ay_key(year if season == "fall" else year - 1)


async def _loaded_terms() -> list[tuple[str, dict, dict]]:
    key = ("registrar", "*")
    hit, value = _cache_get(key)
    if hit:
        return value  # type: ignore[return-value]
    pointers = await get_rows(
        "campus_current",
        {"select": "scope_key,snapshot_id,verified_at", "source_key": "eq.registrar"},
    )
    out: list[tuple[str, dict, dict]] = []
    if pointers:
        ids = ",".join(p["snapshot_id"] for p in pointers)
        snaps = {
            s["id"]: s
            for s in await get_rows(
                "campus_snapshots",
                {"select": "id,source_url,page_last_updated,fetched_at", "id": f"in.({ids})"},
            )
        }
        for p in pointers:
            if p["snapshot_id"] in snaps and terms.is_term_key(p["scope_key"]):
                out.append((p["scope_key"], p, snaps[p["snapshot_id"]]))
    _cache_put(key, out, POINTER_TTL_S)
    return out


def _resolved_block(term: str, how: str, loaded: set[str]) -> dict:
    return {"term": term, "label": term_label(term), "how": how, "loaded": term in loaded}


async def list_terms(today: date | None = None, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    today = today or pacific_today(now)
    with observability.stage("reg.query"):
        loaded = await _loaded_terms()
    names = {t for t, _, _ in loaded}
    this = resolve_term("this semester", today)
    nxt = resolve_term("next semester", today)
    observability.record("reg_term_resolution", this.kind)
    return {
        "today": today.isoformat(),
        "terms": sorted(
            (
                {"term": t, "label": term_label(t), "snapshot": _snapshot_block(t, p, s, now)}
                for t, p, s in loaded
            ),
            key=lambda x: terms.term_window(x["term"])[0],
        ),
        "this": _resolved_block(this.term, this.how, names),  # type: ignore[arg-type]
        "next": _resolved_block(nxt.term, nxt.how, names),  # type: ignore[arg-type]
    }


def group_events(rows: list[dict], today: date) -> list[dict]:
    """One event per printed cell.

    The refresh stores one row per matched `event_key`, so a cell holding five
    deadlines is five identical rows apart from the key. Rows that agree on
    (category, label_raw, date_raw, start_date, end_date) are one event with
    their keys collected, in first-seen order.
    """
    grouped: dict[tuple, dict] = {}
    for r in rows:
        k = (r.get("category"), r.get("label_raw"), r.get("date_raw"), r.get("start_date"), r.get("end_date"))
        ev = grouped.get(k)
        if ev is None:
            start = _date(r.get("start_date"))
            last = _date(r.get("end_date")) or start
            ev = grouped[k] = {
                "category": r.get("category"),
                "label_raw": r.get("label_raw"),
                "date_raw": r.get("date_raw"),
                "start_date": r.get("start_date"),
                "end_date": r.get("end_date"),
                "event_keys": [],
                # An undated event cannot be called passed.
                "passed": last is not None and last < today,
            }
        key = r.get("event_key")
        if key and key not in ev["event_keys"]:
            ev["event_keys"].append(key)
    return sorted(
        grouped.values(), key=lambda e: (e["start_date"] is None, e["start_date"] or "")
    )


def _date(value) -> date | None:
    return date.fromisoformat(value) if value else None


def _in_window(row: dict, window: tuple[date, date]) -> bool:
    start = _date(row.get("start_date"))
    if start is None:
        return False
    end = _date(row.get("end_date")) or start
    return start <= window[1] and end >= window[0]


async def term_events(
    term: str, today: date | None = None, now: datetime | None = None
) -> dict:
    """Deadlines for one term: registrar rows, plus academic-calendar rows in its window."""
    if not terms.TERM_KEY_RE.match(term or ""):
        raise ValueError(f"not a term key: {term!r}")
    now = now or datetime.now(timezone.utc)
    today = today or pacific_today(now)
    out: dict = {"term": term, "label": term_label(term), "status": "not_loaded",
                 "snapshot": None, "academic_snapshot": None, "events": []}
    with observability.stage("reg.query"):
        reg = await _pointer_rows("registrar", term)
        # No registrar events is "not loaded", never an empty "ok": a snapshot
        # with nothing in it has nothing to show, and the page says so.
        if reg is None or not reg[2]:
            return out
        pointer, snap, rows = reg
        academic = await _pointer_rows("academic", _ay_for_term(term))
        academic_rows: list[dict] = []
        if academic is not None:
            # The nominal window is an approximation and SJSU's real term runs
            # past it at both ends: Fall 2026 starts Aug 19 (nominal Aug 20) and
            # Spring 2027's make-up day and commencement are May 26-28 (nominal
            # end May 25). Unwidened, those academic rows were silently dropped.
            start, end = terms.term_window(term)
            margin = timedelta(days=ACADEMIC_WINDOW_MARGIN_DAYS)
            window = (start - margin, end + margin)
            academic_rows = [r for r in academic[2] if _in_window(r, window)]
    out["status"] = "ok"
    out["snapshot"] = _snapshot_block(term, pointer, snap, now)
    if academic is not None:
        out["academic_snapshot"] = _snapshot_block(_ay_for_term(term), academic[0], academic[1], now)
    out["events"] = group_events(rows + academic_rows, today)
    verified = _ts(pointer.get("verified_at"))
    if verified:
        observability.record("reg_snapshot_age_h", int((now - verified).total_seconds() // 3600))
    return out


# -- Class search, final exams, offerings (B3, B4, Degree Progress) -----------------
#
# Same shape as the deadlines: resolve the term's pointer for a source, read that
# snapshot's rows. Sections are queried, not cached (filters vary); a snapshot's
# exam rules are a few dozen rows and are cached like event rows.

CLASS_LIMIT_MAX = 100
OFFERINGS_MAX_COURSES = 60
MODES = ("In Person", "Fully Online", "Hybrid")
_SECTION_FIELDS = (
    "class_number,course_key,section,mode,title,satisfies_raw,satisfies,units_min,units_max,"
    "type,days,start_time,end_time,times_raw,meetings,meeting_count,instructor,location,"
    "start_date,end_date,open_seats,notes"
)
_COURSE_KEY_RE = re.compile(r"^[A-Z][A-Z0-9]{0,7}(?: [A-Z][A-Z0-9]{0,7})? \d{1,3}[A-Z]{0,3}$")
_QUERY_COURSE = re.compile(r"^([A-Z][A-Z0-9]*?)\s*(\d{1,3}[A-Z]{0,3})$")
_SAFE_QUERY = re.compile(r"[^A-Za-z0-9 &'\-]")
MYSJSU_URL = "https://cmsweb.cms.sjsu.edu/"
_rules_cache: OrderedDict[str, list[dict]] = OrderedDict()


def normalise_course(text: str) -> str | None:
    """'cs146', 'CS 146', ' cmpe  255 ' -> 'CS 146' / 'CMPE 255'; None if not a course."""
    t = " ".join(_SAFE_QUERY.sub(" ", text or "").upper().split())
    if " " in t:
        subject, _, number = t.rpartition(" ")
        key = f"{subject} {number}"
    else:
        m = _QUERY_COURSE.match(t)
        if not m:
            return None
        key = f"{m.group(1)} {m.group(2)}"
    return key if _COURSE_KEY_RE.match(key) else None


def class_query_params(
    snapshot_id: str, *, q: str | None, ge: str | None, mode: str | None, open_only: bool,
    limit: int, offset: int,
) -> dict:
    """PostgREST params for a class search. Raises ValueError on a bad filter."""
    params: dict = {
        "select": _SECTION_FIELDS,
        "snapshot_id": f"eq.{snapshot_id}",
        "order": "course_key.asc,section.asc",
        "limit": str(limit + 1),  # one extra says whether there is a next page
        "offset": str(offset),
    }
    text = " ".join(_SAFE_QUERY.sub(" ", q or "").split())
    if text:
        course = normalise_course(text)
        if course:
            params["course_key"] = f"eq.{course}"
        elif re.fullmatch(r"[A-Za-z][A-Za-z0-9]{0,6}", text):
            # A bare word: a subject code ('CS', 'BUS1') or a title word ('art').
            params["or"] = f"(course_key.like.{text.upper()} *,title.ilike.*{text}*)"
        else:
            params["title"] = f"ilike.*{text}*"
    if ge:
        if ge not in _tag_ids():
            raise ValueError("unknown requirement tag")
        params["satisfies"] = f'cs.{{"{ge}"}}'
    if mode:
        if mode not in MODES:
            raise ValueError("unknown mode")
        params["mode"] = f"eq.{mode}"
    if open_only:
        params["open_seats"] = "gt.0"
    return params


def _tag_ids() -> set[str]:
    from campus.registration import keys  # the vocabulary file is read once, lazily

    return set(keys.tag_ids())


async def search_classes(
    term: str, *, q: str | None = None, ge: str | None = None, mode: str | None = None,
    open_only: bool = False, limit: int = 50, offset: int = 0, now: datetime | None = None,
) -> dict:
    now = now or datetime.now(timezone.utc)
    limit = max(1, min(limit, CLASS_LIMIT_MAX))
    out: dict = {"term": term, "label": term_label(term), "status": "not_loaded", "snapshot": None,
                 "classes": [], "has_more": False, "offset": offset, "mysjsu_url": MYSJSU_URL}
    with observability.stage("reg.query"):
        found = await _pointer("schedule", term)
        if found is None:
            return out
        pointer, snap = found
        params = class_query_params(pointer["snapshot_id"], q=q, ge=ge, mode=mode, open_only=open_only,
                                    limit=limit, offset=offset)
        rows = await get_rows("reg_class_sections", params)
    out["status"] = "ok"
    out["snapshot"] = _snapshot_block(term, pointer, snap, now)
    out["has_more"] = len(rows) > limit
    out["classes"] = rows[:limit]
    return out


async def _exam_rules(snapshot_id: str) -> list[dict]:
    hit = _rules_cache.get(snapshot_id)
    if hit is not None:
        _rules_cache.move_to_end(snapshot_id)
        return hit
    rows = await get_rows("reg_exam_rules", {
        "select": "day_patterns,start_time_from,start_time_to,exam_date,exam_start,exam_end,"
                  "is_exception,course_keys,note,raw",
        "snapshot_id": f"eq.{snapshot_id}",
        "limit": "500",
    })
    if rows:
        _rules_cache[snapshot_id] = rows
        while len(_rules_cache) > EVENT_CACHE_SIZE:
            _rules_cache.popitem(last=False)
    return rows


def _t(value) -> dt_time | None:
    return dt_time.fromisoformat(value) if value else None


def _kind(rule: dict) -> str:
    return ((rule.get("raw") or {}).get("kind")) or ""


def _slot(rule: dict) -> dict:
    return {"date": rule.get("exam_date"), "start": rule.get("exam_start"), "end": rule.get("exam_end")}


def compute_exam(section: dict, rules: list[dict]) -> dict:
    """The final exam for one section, from the term's rules. Never a guess:
    anything the rules don't settle comes back as `cant_compute` with the reason."""
    makeup = next((r for r in rules if _kind(r) == "makeup"), None)
    base = {"makeup": _slot(makeup) if makeup else None}
    for r in rules:
        if _kind(r) == "common" and section.get("course_key") in (r.get("course_keys") or []):
            return {**base, "status": "ok", "rule": "common", "slot": _slot(r),
                    "why": f"{section['course_key']} has a common final."}
    if (section.get("meeting_count") or 1) > 1:
        return {**base, "status": "cant_compute", "rule": None, "slot": None,
                "why": "This section has more than one meeting pattern. SJSU schedules it by the first "
                       "pattern listed in MySJSU, which this page can't confirm."}
    days, start = (section.get("days") or "").replace(" ", ""), _t(section.get("start_time"))
    if not start or not days or "TBA" in days:
        periods = [_slot(r) for r in rules if _kind(r) == "online_tba"]
        return {**base, "status": "no_set_time", "rule": "online_tba", "slot": None, "periods": periods,
                "why": "No set meeting time: the instructor picks one of the online/hybrid exam periods."}
    if days == "S":
        sat = next((r for r in rules if _kind(r) == "saturday"), None)
        if sat:
            end = (datetime.combine(date.min, start) + timedelta(hours=2)).time()
            return {**base, "status": "ok", "rule": "saturday",
                    "slot": {"date": sat.get("exam_date"), "start": start.isoformat(), "end": end.isoformat()},
                    "why": "Saturday classes hold the final at their usual start time, for 2 hours."}
    evening = [
        r for r in rules if _kind(r) in ("late_afternoon", "night")
        and any(d in days for d in r.get("day_patterns") or [])
        and _t(r.get("start_time_from")) <= start <= _t(r.get("start_time_to"))
    ]
    if evening:
        first = min(evening, key=lambda r: r.get("exam_date") or "")
        return {**base, "status": "ok", "rule": _kind(first), "slot": _slot(first),
                "why": "Late-afternoon and night classes use the earliest matching evening slot."}
    for r in rules:
        if _kind(r).startswith("group_") and days in (r.get("day_patterns") or []) \
                and _t(r.get("start_time_from")) <= start <= _t(r.get("start_time_to")):
            group = _kind(r).split("_", 1)[1]
            return {**base, "status": "ok", "rule": _kind(r), "slot": _slot(r),
                    "why": f"{days} classes are Group {group}; this one starts at {start:%H:%M}."}
    return {**base, "status": "cant_compute", "rule": None, "slot": None,
            "why": "This meeting pattern and start time aren't on SJSU's exam table. Check the syllabus; "
                   "the make-up day is the usual fallback."}


async def final_exam(term: str, class_number: int, *, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    out: dict = {"term": term, "label": term_label(term), "status": "not_loaded", "class_number": class_number,
                 "section": None, "exam": None, "snapshot": None, "exam_snapshot": None}
    with observability.stage("reg.query"):
        sched, exams = await _pointer("schedule", term), await _pointer("exams", term)
        if sched is None or exams is None:
            return out
        rows = await get_rows("reg_class_sections", {
            "select": _SECTION_FIELDS, "snapshot_id": f"eq.{sched[0]['snapshot_id']}",
            "class_number": f"eq.{class_number}", "limit": "1",
        })
        rules = await _exam_rules(exams[0]["snapshot_id"])
    out["snapshot"] = _snapshot_block(term, sched[0], sched[1], now)
    out["exam_snapshot"] = _snapshot_block(term, exams[0], exams[1], now)
    if not rows:
        out["status"] = "not_found"
        return out
    out["status"] = "ok"
    out["section"] = rows[0]
    out["exam"] = compute_exam(rows[0], rules)
    return out


async def offerings(term: str, courses: list[str], *, now: datetime | None = None) -> dict:
    """Section and open-seat counts for each course in `term` (Degree Progress)."""
    now = now or datetime.now(timezone.utc)
    keys_ = list(dict.fromkeys(c for c in (normalise_course(x) for x in courses) if c))[:OFFERINGS_MAX_COURSES]
    out: dict = {"term": term, "label": term_label(term), "status": "not_loaded", "snapshot": None,
                 "courses": {}}
    with observability.stage("reg.query"):
        found = await _pointer("schedule", term)
        if found is None:
            return out
        pointer, snap = found
        rows = []
        if keys_:
            quoted = ",".join(f'"{k}"' for k in keys_)
            rows = await get_rows("reg_class_sections", {
                "select": "course_key,open_seats", "snapshot_id": f"eq.{pointer['snapshot_id']}",
                "course_key": f"in.({quoted})", "limit": "5000",
            })
    counts = {k: {"sections": 0, "open_seats": 0} for k in keys_}
    for r in rows:
        c = counts.get(r.get("course_key"))
        if c is not None:
            c["sections"] += 1
            c["open_seats"] += max(0, r.get("open_seats") or 0)
    out["status"] = "ok"
    out["snapshot"] = _snapshot_block(term, pointer, snap, now)
    out["courses"] = counts
    return out
