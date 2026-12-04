"""Faculty & Advisory Office Hours directory and booking store.

Reads the public Fall 2026 Faculty & Advisory Office Hours Google Sheet (CSV
export) with an in-memory TTL cache and falls back to the bundled CSV snapshot
when the network is unavailable. Bookings are stored per-principal in a local
JSON file guarded by a process lock and atomic replace.
"""
from __future__ import annotations

import csv
import io
import json
import logging
import os
import re
import threading
import time
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import httpx

import runtime

logger = logging.getLogger(__name__)

DEFAULT_SHEET_CSV_URL = (
    "https://docs.google.com/spreadsheets/d/"
    "1hFJbOwVlOiOHMC_TnoD-TonyuePtvRK00kI1M5rjM70/export?format=csv"
)
DEFAULT_SHEET_VIEW_URL = (
    "https://docs.google.com/spreadsheets/d/"
    "1hFJbOwVlOiOHMC_TnoD-TonyuePtvRK00kI1M5rjM70/htmlview"
)

_CAMPUS_DIR = Path(__file__).resolve().parent.parent / "campus"
SNAPSHOT_PATH = _CAMPUS_DIR / "faculty_office_hours.csv"
DEFAULT_BOOKINGS_PATH = _CAMPUS_DIR / "faculty_bookings.json"

PACIFIC_TZ = ZoneInfo("America/Los_Angeles")
CACHE_TTL_SECONDS = 900.0
FETCH_TIMEOUT_SECONDS = 10.0

WEEKDAY_ORDER = ("Mon", "Tue", "Wed", "Thu", "Fri")
WEEKDAY_TO_INDEX = {day: idx for idx, day in enumerate(WEEKDAY_ORDER)}

_URL_RE = re.compile(r"https?://[^\s,;)>\"']+")
_TIME_RANGE_RE = re.compile(
    r"(?P<sh>\d{1,2})(?:[:.]?(?P<sm>\d{2}))?\s*(?P<sap>a\.?m\.?|p\.?m\.?|am|pm|noon)?\s*"
    r"(?:-|–|~|to)\s*"
    r"(?P<eh>\d{1,2})(?:[:.]?(?P<em>\d{2}))?\s*(?P<eap>a\.?m\.?|p\.?m\.?|am|pm|noon)?",
    re.IGNORECASE,
)

_CACHE_LOCK = threading.Lock()
_CACHED_DATA: dict[str, Any] | None = None
_CACHED_AT: float = 0.0

_BOOKINGS_LOCK = threading.Lock()


class FacultyHoursUnavailable(RuntimeError):
    """Raised when neither the remote sheet nor the local snapshot can be read."""


class BookingConflictError(RuntimeError):
    """Raised when the requested faculty slot is already booked."""


class BookingValidationError(ValueError):
    """Raised on invalid booking parameters."""


def enabled() -> bool:
    return os.getenv("FACULTY_HOURS_ENABLED", "true").strip().lower() not in (
        "0",
        "false",
        "no",
    )


def pacific_today() -> date:
    return datetime.now(tz=PACIFIC_TZ).date()


def _sheet_csv_url() -> str:
    return os.getenv("FACULTY_HOURS_SHEET_URL", DEFAULT_SHEET_CSV_URL).strip() or DEFAULT_SHEET_CSV_URL


def _bookings_path() -> Path:
    raw = os.getenv("FACULTY_BOOKINGS_PATH", "").strip()
    return Path(raw) if raw else DEFAULT_BOOKINGS_PATH


def clear_cache() -> None:
    """Reset the in-memory directory cache (used in tests)."""
    global _CACHED_DATA, _CACHED_AT
    with _CACHE_LOCK:
        _CACHED_DATA = None
        _CACHED_AT = 0.0


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "faculty"


def _clean_text(value: str | None) -> str:
    if not value:
        return ""
    lines = [line.strip() for line in value.replace("\r\n", "\n").split("\n")]
    return "\n".join(line for line in lines if line)


def _clean_optional(value: str | None) -> str | None:
    text = _clean_text(value)
    if not text or text.lower() in ("n/a", "na", "none", "-", "tbd"):
        return None
    return text


def _extract_urls(text: str) -> list[str]:
    seen: list[str] = []
    for match in _URL_RE.findall(text):
        cleaned = match.rstrip(".,;:")
        if cleaned not in seen:
            seen.append(cleaned)
    return seen


def _is_booking_url(url: str) -> bool:
    lower = url.lower()
    return (
        "calendar.app.google" in lower
        or "calendly.com" in lower
        or "spartanconnect" in lower
        or "/advising" in lower
    )


def _parse_days(days_raw: str, time_raw: str = "") -> list[str]:
    """Normalize spreadsheet day strings into ordered weekday codes (Mon..Fri)."""
    combined = days_raw.strip()
    if not combined:
        return []
    lower = combined.lower()
    if "monday" in lower and "friday" in lower and ("-" in lower or "to" in lower):
        return list(WEEKDAY_ORDER)

    # Normalize separators so tokens like "M/W", "Tue/Thur", "M & W", "W,T,Th" parse cleanly.
    normalized = re.sub(r"\band\b", ",", lower)
    tokens = [t.strip(" .") for t in re.split(r"[,/&;+\s]+", normalized) if t.strip(" .")]
    found: set[str] = set()
    for tok in tokens:
        if tok in ("m", "mon", "monday", "mondays"):
            found.add("Mon")
        elif tok in ("t", "tu", "tue", "tues", "tuesday", "tuesdays"):
            found.add("Tue")
        elif tok in ("w", "wed", "weds", "wednesday", "wednesdays"):
            found.add("Wed")
        elif tok in ("th", "thu", "thur", "thurs", "thursday", "thursdays", "r", "tr"):
            found.add("Thu")
        elif tok in ("f", "fri", "friday", "fridays"):
            found.add("Fri")

    # Handle "T, TR, F" where time notes mention Tu/Th or M/W as well.
    if not found and time_raw:
        tlow = time_raw.lower()
        for word, code in (
            ("monday", "Mon"),
            ("tuesday", "Tue"),
            ("wednesday", "Wed"),
            ("thursday", "Thu"),
            ("friday", "Fri"),
        ):
            if word in tlow:
                found.add(code)

    return [d for d in WEEKDAY_ORDER if d in found]


def _classify_mode(mode_raw: str, time_raw: str, location_raw: str) -> str:
    combined = f"{mode_raw} {time_raw} {location_raw}".lower()
    if "sabbatical" in combined:
        return "sabbatical"
    has_walk = "walk" in mode_raw.lower() or "drop" in mode_raw.lower()
    has_appt = any(
        kw in mode_raw.lower()
        for kw in ("appt", "apt", "appointment", "book", "group advising", "zoom")
    )
    if has_walk and has_appt:
        return "both"
    if has_walk:
        return "walk_in"
    if has_appt or "appointment" in time_raw.lower():
        return "appointment"
    return "both" if mode_raw.strip() else "appointment"


def _to_minutes(hour: int, minute: int, meridiem: str | None, other_meridiem: str | None = None) -> int | None:
    if minute < 0 or minute > 59:
        return None
    if hour == 12 and meridiem and "noon" in meridiem.lower():
        return 12 * 60
    if hour > 23:
        return None
    if hour >= 13:
        # 24-hour notation like "17:00 - 18:00" or "18:00 pm - 20:00 pm"
        return hour * 60 + minute

    mer = (meridiem or other_meridiem or "").lower().replace(".", "")
    if mer in ("pm", "p"):
        if hour < 12:
            hour += 12
    elif mer in ("am", "a"):
        if hour == 12:
            hour = 0
    else:
        # Office hours without AM/PM: 1-7 are afternoon/evening, 8-12 are morning/noon.
        if 1 <= hour <= 7:
            hour += 12
    return hour * 60 + minute


def _fmt_minutes(total: int) -> str:
    hour24, minute = divmod(total, 60)
    suffix = "AM" if hour24 < 12 else "PM"
    hour12 = hour24 % 12 or 12
    return f"{hour12}:{minute:02d} {suffix}"


def _extract_time_slots(time_raw: str, slot_minutes: int = 20) -> list[str]:
    """Split explicit office-hour windows into selectable 20-minute slots."""
    if not time_raw or "sabbatical" in time_raw.lower():
        return []

    # Compact military-like times such as "845-945" or "845pm-915pm"
    normalized = re.sub(
        r"\b(\d{1,2})(\d{2})\b(?=\s*(?:am|pm|-|–|~|to|$))",
        r"\1:\2",
        time_raw,
        flags=re.IGNORECASE,
    )
    slots: list[str] = []
    seen: set[str] = set()
    for m in _TIME_RANGE_RE.finditer(normalized):
        sh = int(m.group("sh"))
        sm = int(m.group("sm") or 0)
        eh = int(m.group("eh"))
        em = int(m.group("em") or 0)
        sap = m.group("sap")
        eap = m.group("eap")

        start_min = _to_minutes(sh, sm, sap, eap)
        end_min = _to_minutes(eh, em, eap, sap)
        if start_min is None or end_min is None:
            continue
        # Fix common spreadsheet typo like "11:30 am to 12:30 am" or "10-12AM" -> 12:xx PM.
        if end_min <= start_min and eh == 12 and (eap or "").lower().startswith("a"):
            end_min = 12 * 60 + em
        if end_min <= start_min:
            continue
        if end_min - start_min > 8 * 60:
            continue

        range_slots: list[str] = []
        cur = start_min
        while cur + slot_minutes <= end_min:
            range_slots.append(f"{_fmt_minutes(cur)} - {_fmt_minutes(cur + slot_minutes)}")
            cur += slot_minutes
        if not range_slots:
            range_slots.append(f"{_fmt_minutes(start_min)} - {_fmt_minutes(end_min)}")
        for label in range_slots:
            if label not in seen:
                seen.add(label)
                slots.append(label)
    return slots


def _extract_rooms(location_raw: str, urls: list[str]) -> list[str]:
    text = location_raw
    for url in urls:
        text = text.replace(url, " ")
    matches = re.findall(
        r"\b(?:ENG[R]?|E|CL|ISB|MH|DMH|BBC|SH|MQH|WSQ|DH)\s*-?\s*\d+(?:\s*-\s*[A-Za-z]|[A-Za-z])?\b",
        text,
        re.IGNORECASE,
    )
    rooms: list[str] = []
    for m in matches:
        cleaned = re.sub(r"\s+", " ", m).strip()
        if cleaned and cleaned not in rooms:
            rooms.append(cleaned)
    return rooms


def parse_faculty_csv(csv_text: str) -> dict[str, Any]:
    """Parse the SJSU Faculty & Advisory Office Hours CSV into structured entries."""
    rows = list(csv.reader(io.StringIO(csv_text)))
    if not rows:
        return {"term": "Fall 2026", "faculty": []}

    term = "Fall 2026"
    header_idx = -1
    for idx, row in enumerate(rows[:5]):
        non_empty = [c.strip() for c in row if c.strip()]
        if not non_empty:
            continue
        if any(c.lower() == "name" for c in non_empty):
            header_idx = idx
            break
        if idx == 0 and len(non_empty) == 1:
            term = non_empty[0]

    data_rows = rows[header_idx + 1 :] if header_idx >= 0 else rows

    entries: list[dict[str, Any]] = []
    by_id: dict[str, dict[str, Any]] = {}
    last_entry: dict[str, Any] | None = None

    for raw_row in data_rows:
        padded = list(raw_row) + [""] * max(0, 7 - len(raw_row))
        name_cell, days_cell, time_cell, mode_cell, loc_cell, phone_cell, email_cell = padded[:7]

        if not any(c.strip() for c in padded[:7]):
            continue

        clean_name_cell = _clean_text(name_cell)
        if clean_name_cell:
            lines = clean_name_cell.split("\n")
            name = lines[0].strip()
            role_note = " ".join(lines[1:]).strip() or None
            entry_id = _slugify(name)
            entry = by_id.get(entry_id)
            if entry is None:
                is_advisor = bool(
                    role_note
                    and any(
                        kw in role_note.lower()
                        for kw in ("advisor", "advising", "essc", "sass", "specialist")
                    )
                )
                entry = {
                    "id": entry_id,
                    "name": name,
                    "role_note": role_note,
                    "category": "advisor" if is_advisor else "faculty",
                    "days": [],
                    "days_display": [],
                    "schedules": [],
                    "time_slots": [],
                    "mode": "appointment",
                    "mode_notes": [],
                    "rooms": [],
                    "zoom_links": [],
                    "booking_links": [],
                    "other_links": [],
                    "location_notes": [],
                    "phone": None,
                    "email": None,
                    "bookable": True,
                    "sabbatical_note": None,
                }
                by_id[entry_id] = entry
                entries.append(entry)
            elif role_note and not entry["role_note"]:
                entry["role_note"] = role_note
            last_entry = entry
        else:
            if last_entry is None:
                continue
            entry = last_entry

        days_clean = _clean_text(days_cell).replace("\n", " ")
        time_clean = _clean_text(time_cell)
        mode_clean = _clean_text(mode_cell).replace("\n", " ")
        loc_clean = _clean_text(loc_cell)
        phone_clean = _clean_optional(phone_cell)
        email_clean = _clean_optional(email_cell)

        if phone_clean and not entry["phone"]:
            entry["phone"] = phone_clean.replace("\n", " ")
        if email_clean and not entry["email"]:
            entry["email"] = email_clean.strip()

        parsed_days = _parse_days(days_clean, time_clean)
        for d in parsed_days:
            if d not in entry["days"]:
                entry["days"].append(d)
        entry["days"] = [d for d in WEEKDAY_ORDER if d in entry["days"]]
        if days_clean and days_clean not in entry["days_display"]:
            entry["days_display"].append(days_clean)

        urls = _extract_urls(f"{loc_clean} {time_clean} {mode_clean}")
        for url in urls:
            if "zoom.us" in url.lower():
                if url not in entry["zoom_links"]:
                    entry["zoom_links"].append(url)
            elif _is_booking_url(url):
                if url not in entry["booking_links"]:
                    entry["booking_links"].append(url)
            elif url not in entry["other_links"]:
                entry["other_links"].append(url)

        for room in _extract_rooms(loc_clean, urls):
            if room not in entry["rooms"]:
                entry["rooms"].append(room)
        if loc_clean and loc_clean not in entry["location_notes"]:
            entry["location_notes"].append(loc_clean)
        if mode_clean and mode_clean not in entry["mode_notes"]:
            entry["mode_notes"].append(mode_clean)

        row_mode = _classify_mode(mode_clean, time_clean, loc_clean)
        if row_mode == "sabbatical":
            entry["mode"] = "sabbatical"
            entry["bookable"] = False
            entry["sabbatical_note"] = time_clean or "On sabbatical"
        elif entry["mode"] != "sabbatical":
            if len(entry["schedules"]) == 0:
                entry["mode"] = row_mode
            elif entry["mode"] != row_mode:
                entry["mode"] = "both"

        row_slots = _extract_time_slots(time_clean)
        for slot in row_slots:
            if slot not in entry["time_slots"]:
                entry["time_slots"].append(slot)

        entry["schedules"].append(
            {
                "days_raw": days_clean,
                "days": parsed_days,
                "time_raw": time_clean,
                "mode_raw": mode_clean,
                "location_raw": loc_clean,
                "slots": row_slots,
            }
        )

    return {"term": term, "faculty": entries}


async def _fetch_remote_csv() -> str:
    url = _sheet_csv_url()
    client = runtime.get_crawl_client()
    if client is not None:
        resp = await client.get(url, follow_redirects=True, timeout=FETCH_TIMEOUT_SECONDS)
    else:
        async with httpx.AsyncClient(follow_redirects=True, timeout=FETCH_TIMEOUT_SECONDS) as local:
            resp = await local.get(url)
    resp.raise_for_status()
    return resp.text


def _load_snapshot_csv() -> str:
    if not SNAPSHOT_PATH.is_file():
        raise FacultyHoursUnavailable("No faculty office hours snapshot is available.")
    return SNAPSHOT_PATH.read_text(encoding="utf-8")


async def get_directory(*, force_refresh: bool = False) -> dict[str, Any]:
    """Return the parsed faculty directory, caching remote fetches with local fallback."""
    global _CACHED_DATA, _CACHED_AT
    now = time.monotonic()

    if not force_refresh:
        with _CACHE_LOCK:
            if _CACHED_DATA is not None and (now - _CACHED_AT) < CACHE_TTL_SECONDS:
                return {**_CACHED_DATA, "from_cache": True}

    from_fallback = False
    try:
        csv_text = await _fetch_remote_csv()
    except Exception as exc:
        logger.warning("faculty hours remote fetch failed, using snapshot: %s", exc)
        csv_text = _load_snapshot_csv()
        from_fallback = True

    parsed = parse_faculty_csv(csv_text)
    payload = {
        "term": parsed["term"],
        "sheet_url": DEFAULT_SHEET_VIEW_URL,
        "fetched_at": datetime.now(tz=timezone.utc).isoformat(),
        "from_cache": False,
        "from_fallback": from_fallback,
        "faculty": parsed["faculty"],
    }
    with _CACHE_LOCK:
        _CACHED_DATA = payload
        _CACHED_AT = time.monotonic()
    return payload


def _read_bookings_unlocked() -> list[dict[str, Any]]:
    path = _bookings_path()
    if not path.is_file():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        logger.warning("corrupt faculty bookings file at %s; starting empty", path)
        return []


def _write_bookings_unlocked(bookings: list[dict[str, Any]]) -> None:
    path = _bookings_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{uuid.uuid4().hex}.tmp")
    tmp.write_text(json.dumps(bookings, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def list_public_booked_slots() -> list[dict[str, str]]:
    """Return active (faculty_id, date, time_slot) triples without personal details."""
    today_iso = pacific_today().isoformat()
    with _BOOKINGS_LOCK:
        rows = _read_bookings_unlocked()
    return [
        {
            "faculty_id": b["faculty_id"],
            "date": b["date"],
            "time_slot": b["time_slot"],
        }
        for b in rows
        if b.get("status") == "confirmed" and b.get("date", "") >= today_iso
    ]


def list_principal_bookings(principal_key: str) -> list[dict[str, Any]]:
    """Return bookings owned by the caller, newest upcoming first."""
    with _BOOKINGS_LOCK:
        rows = _read_bookings_unlocked()
    mine = [b for b in rows if b.get("principal_key") == principal_key]
    mine.sort(key=lambda b: (b.get("date", ""), b.get("time_slot", ""), b.get("created_at", "")))
    return [{k: v for k, v in b.items() if k != "principal_key"} for b in mine]


async def create_booking(
    *,
    principal_key: str,
    faculty_id: str,
    booking_date: str,
    time_slot: str,
    meeting_format: str,
    student_name: str,
    student_email: str,
    course: str | None = None,
    topic: str | None = None,
) -> dict[str, Any]:
    """Create and persist an office-hours booking if the slot is free."""
    directory = await get_directory()
    faculty = next((f for f in directory["faculty"] if f["id"] == faculty_id), None)
    if faculty is None:
        raise KeyError(f"Unknown faculty member: {faculty_id}")
    if not faculty.get("bookable", True):
        raise BookingValidationError(
            f"{faculty['name']} is currently not holding regular office hours ({faculty.get('sabbatical_note') or 'unavailable'})."
        )

    try:
        parsed_date = date.fromisoformat(booking_date)
    except ValueError as exc:
        raise BookingValidationError("date must be in YYYY-MM-DD format") from exc

    if parsed_date < pacific_today():
        raise BookingValidationError("Cannot book an office hour slot in the past.")

    slot_clean = time_slot.strip()
    if not slot_clean:
        raise BookingValidationError("time_slot is required.")

    fmt = meeting_format.strip().lower()
    if fmt not in ("in_person", "zoom", "phone", "external"):
        raise BookingValidationError("meeting_format must be in_person, zoom, phone, or external.")

    if fmt == "zoom" and faculty.get("zoom_links"):
        location = faculty["zoom_links"][0]
    elif fmt == "external" and faculty.get("booking_links"):
        location = faculty["booking_links"][0]
    elif faculty.get("rooms"):
        location = faculty["rooms"][0]
    elif faculty.get("location_notes"):
        location = faculty["location_notes"][0]
    else:
        location = "See faculty email / syllabus"

    booking = {
        "id": uuid.uuid4().hex[:12],
        "principal_key": principal_key,
        "faculty_id": faculty["id"],
        "faculty_name": faculty["name"],
        "faculty_email": faculty.get("email"),
        "date": parsed_date.isoformat(),
        "time_slot": slot_clean,
        "meeting_format": fmt,
        "location": location,
        "student_name": student_name.strip(),
        "student_email": student_email.strip(),
        "course": (course or "").strip() or None,
        "topic": (topic or "").strip() or None,
        "status": "confirmed",
        "created_at": datetime.now(tz=timezone.utc).isoformat(),
    }

    with _BOOKINGS_LOCK:
        rows = _read_bookings_unlocked()
        conflict = any(
            r.get("status") == "confirmed"
            and r.get("faculty_id") == faculty["id"]
            and r.get("date") == booking["date"]
            and r.get("time_slot") == booking["time_slot"]
            for r in rows
        )
        if conflict:
            raise BookingConflictError("This office-hour slot is already booked.")
        rows.append(booking)
        _write_bookings_unlocked(rows)

    return {k: v for k, v in booking.items() if k != "principal_key"}


def cancel_booking(principal_key: str, booking_id: str) -> dict[str, Any]:
    """Cancel an owned booking, freeing its slot immediately."""
    with _BOOKINGS_LOCK:
        rows = _read_bookings_unlocked()
        target = next(
            (r for r in rows if r.get("id") == booking_id and r.get("principal_key") == principal_key),
            None,
        )
        if target is None:
            raise KeyError(f"Booking not found: {booking_id}")
        target["status"] = "cancelled"
        target["cancelled_at"] = datetime.now(tz=timezone.utc).isoformat()
        _write_bookings_unlocked(rows)
        return {k: v for k, v in target.items() if k != "principal_key"}


def build_ics(principal_key: str, booking_id: str) -> tuple[str, str]:
    """Generate an RFC 5545 .ics calendar invite for an owned booking."""
    with _BOOKINGS_LOCK:
        rows = _read_bookings_unlocked()
    booking = next(
        (r for r in rows if r.get("id") == booking_id and r.get("principal_key") == principal_key),
        None,
    )
    if booking is None:
        raise KeyError(f"Booking not found: {booking_id}")

    day = date.fromisoformat(booking["date"])
    # Parse start/end times directly from the booking's slot string if present.
    m = _TIME_RANGE_RE.search(booking["time_slot"])
    if m:
        sh, sm = int(m.group("sh")), int(m.group("sm") or 0)
        eh, em = int(m.group("eh")), int(m.group("em") or 0)
        start_m = _to_minutes(sh, sm, m.group("sap"), m.group("eap")) or (9 * 60)
        end_m = _to_minutes(eh, em, m.group("eap"), m.group("sap")) or (start_m + 20)
        if end_m <= start_m:
            end_m = start_m + 20
    else:
        start_m = 9 * 60
        end_m = start_m + 20

    start_dt = datetime(day.year, day.month, day.day, start_m // 60, start_m % 60, tzinfo=PACIFIC_TZ)
    end_dt = datetime(day.year, day.month, day.day, end_m // 60, end_m % 60, tzinfo=PACIFIC_TZ)
    if end_dt <= start_dt:
        end_dt = start_dt + timedelta(minutes=20)

    def _ics_utc(dt: datetime) -> str:
        return dt.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    def _esc(val: str) -> str:
        return val.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")

    summary = f"Office Hours: {booking['faculty_name']}"
    if booking.get("course"):
        summary += f" ({booking['course']})"
    desc_parts = [f"Format: {booking['meeting_format']}"]
    if booking.get("topic"):
        desc_parts.append(f"Topic: {booking['topic']}")
    if booking.get("faculty_email"):
        desc_parts.append(f"Faculty Email: {booking['faculty_email']}")

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//SJSU Copilot//Faculty Office Hours//EN",
        "BEGIN:VEVENT",
        f"UID:sjsu-copilot-{booking['id']}@sjsu.edu",
        f"DTSTAMP:{_ics_utc(datetime.now(tz=timezone.utc))}",
        f"DTSTART:{_ics_utc(start_dt)}",
        f"DTEND:{_ics_utc(end_dt)}",
        f"SUMMARY:{_esc(summary)}",
        f"LOCATION:{_esc(booking.get('location') or 'SJSU')}",
        f"DESCRIPTION:{_esc(' | '.join(desc_parts))}",
        "END:VEVENT",
        "END:VCALENDAR",
        "",
    ]
    filename = f"office-hours-{booking['faculty_id']}-{booking['date']}.ics"
    return filename, "\r\n".join(lines)
