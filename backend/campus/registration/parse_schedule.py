"""Parser for SJSU's Schedule of Classes (www.sjsu.edu/classes/schedules/<term>.php).

A pure function over an HTML string, like `parse_calendar`. lxml directly, and
cells are read by walking their children rather than deep-copying them: the
Fall page has ~7,000 rows x 14 cells.

One row per section. A section that meets more than once keeps every meeting in
one row, `<br>`-separated in the Days, Times, Instructor and Location cells:

    Days   'T <br> R'
    Times  'T <br> 06:20PM-07:10PM <br> <br> R <br> 11:00AM-01:00PM'

The Days cell gives the meeting count. The Times cell repeats each meeting's
days, then its time, with an empty part between meetings, so a meeting's time is
the last part of its segment. When that structure doesn't line up with the Days
cell, the meetings keep their days and get no times: never a guessed pairing.

`rejected` holds rows that can't be stored (a bad class number, an unreadable
section cell, a non-identical duplicate class number). Exact duplicates are
dropped quietly; the page has one (PHYS 50 section 25, 43104).
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, time

from lxml import html as lxml_html

from campus.registration import keys
from campus.registration.parse_calendar import parse_last_updated

SCHEDULE_HEADER = (
    "Section", "Class Number", "Mode of Instruction", "Course Title", "Satisfies", "Units",
    "Type", "Days", "Times", "Instructor", "Location", "Dates", "Open Seats", "Notes",
)
# 'AAS 1 (Section 01)', and a few unlinked cells printed as 'EE 196ASec 01'.
_SECTION = re.compile(r"^(?P<course>.+?)\s*(?:\(Section\s+(?P<section>[^)]+)\)|Sec\s+(?P<sec>\S+))$")
# Subjects can carry a digit (BUS1, BUS2, ...).
_COURSE = re.compile(r"^(?P<subject>[A-Z][A-Z0-9 ]*?)\s+(?P<number>\d+[A-Z]*)$")
_TIME_RANGE = re.compile(r"^(\d{1,2}):(\d{2})\s*([AP]M)\s*-\s*(\d{1,2}):(\d{2})\s*([AP]M)$")
_DATES = re.compile(r"^(\d{2})/(\d{2})/(\d{2})\s*-\s*(\d{2})/(\d{2})/(\d{2})$")
_UNITS = re.compile(r"^(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?$")


@dataclass
class ScheduleParse:
    rows: list[dict] = field(default_factory=list)
    rejected: list[dict] = field(default_factory=list)
    last_updated: date | None = None
    headers: list[tuple[str, ...]] = field(default_factory=list)
    unknown_headers: list[tuple[str, ...]] = field(default_factory=list)
    data_rows: int = 0
    duplicates_dropped: int = 0

    @property
    def event_keys(self) -> set[str]:  # the shared drift checks ask every parse for this
        return set()


def _clean(text: str | None) -> str:
    return " ".join((text or "").split())


def _parts(td) -> list[str]:
    """A cell's text split at every <br>, each part whitespace-collapsed."""
    parts: list[list[str]] = [[td.text or ""]]
    for child in td:
        if isinstance(child.tag, str) and child.tag.lower() == "br":
            parts.append([])
        else:
            parts[-1].append(child.text_content() if isinstance(child.tag, str) else "")
        parts[-1].append(child.tail or "")
    return [_clean("".join(p)) for p in parts]


def _cell(td) -> str:
    return _clean(" ".join(_parts(td)))


def parse_time(hh: str, mm: str, meridiem: str) -> time:
    h = int(hh) % 12 + (12 if meridiem.upper() == "PM" else 0)
    return time(h, int(mm))


def _time_range(text: str) -> tuple[time, time] | None:
    m = _TIME_RANGE.match(text.replace(" ", ""))
    if not m:
        return None
    try:
        return parse_time(*m.group(1, 2, 3)), parse_time(*m.group(4, 5, 6))
    except ValueError:
        return None


def _meetings(day_parts: list[str], times_parts: list[str], loc_parts: list[str]) -> tuple[list[dict], str]:
    days = [d for d in day_parts if d] or ["TBA"]
    n = len(days)
    if n == 1:
        segments = [[p for p in times_parts if p]]
    else:
        segments, cur = [], []
        for p in times_parts:
            if p:
                cur.append(p)
            elif cur:
                segments.append(cur)
                cur = []
        if cur:
            segments.append(cur)
    aligned = len(segments) == n
    locs = [p for p in loc_parts if p]
    out = []
    for i, d in enumerate(days):
        rng = _time_range(segments[i][-1]) if aligned and segments[i] else None
        out.append({
            "days": d,
            "start_time": rng[0].isoformat(timespec="minutes") if rng else None,
            "end_time": rng[1].isoformat(timespec="minutes") if rng else None,
            "location": locs[i] if len(locs) == n else (locs[0] if len(locs) == 1 else None),
        })
    return out, " | ".join(p for p in times_parts if p)


def _units(text: str) -> tuple[float | None, float | None]:
    m = _UNITS.match(text)
    if not m:
        return None, None
    lo = float(m.group(1))
    return lo, float(m.group(2)) if m.group(2) else lo


def _dates(text: str) -> tuple[date | None, date | None]:
    m = _DATES.match(text)
    if not m:
        return None, None
    try:
        mo1, d1, y1, mo2, d2, y2 = (int(g) for g in m.groups())
        return date(2000 + y1, mo1, d1), date(2000 + y2, mo2, d2)
    except ValueError:
        return None, None


def _row(tds) -> dict:
    """One section, or raises ValueError with the reason."""
    section_cell = _cell(tds[0])
    m = _SECTION.match(section_cell)
    if not m:
        raise ValueError("unreadable section cell")
    cm = _COURSE.match(m.group("course").upper())
    if not cm:
        raise ValueError("unreadable course")
    number_text = _cell(tds[1])
    if not re.fullmatch(r"\d{4,6}", number_text):
        raise ValueError("bad class number")
    satisfies_raw = _cell(tds[4])
    units_min, units_max = _units(_cell(tds[5]))
    meetings, times_raw = _meetings(_parts(tds[7]), _parts(tds[8]), _parts(tds[10]))
    first = meetings[0]
    start, end = _dates(_cell(tds[11]))
    seats = _cell(tds[12])
    notes = _cell(tds[13])
    return {
        "class_number": int(number_text),
        "course_key": keys.course_key(cm.group("subject"), cm.group("number")),
        "section": (m.group("section") or m.group("sec")).strip(),
        "mode": _cell(tds[2]) or None,
        "title": _cell(tds[3]) or None,
        "satisfies_raw": satisfies_raw or None,
        "satisfies": keys.tags_for_cell(satisfies_raw).tags if satisfies_raw else [],
        "units_min": units_min,
        "units_max": units_max,
        "type": _cell(tds[6]) or None,
        "days": first["days"],
        "start_time": first["start_time"],
        "end_time": first["end_time"],
        "times_raw": times_raw or None,
        "meetings": meetings,
        "meeting_count": len(meetings),
        # Names as printed, never the mailto hrefs.
        "instructor": _cell(tds[9]) or None,
        "location": " | ".join(p for p in _parts(tds[10]) if p) or None,
        "start_date": start,
        "end_date": end,
        "open_seats": int(seats) if seats.isdigit() else None,
        "notes": notes or None,
    }


def parse_schedule(html: str, term_key: str) -> ScheduleParse:
    out = ScheduleParse(last_updated=parse_last_updated(html))
    doc = lxml_html.fromstring(html)
    by_number: dict[int, dict] = {}
    for table in doc.iter("table"):
        header = tuple(_clean(th.text_content()) for th in table.xpath(".//thead//th"))
        if not header:
            continue
        out.headers.append(header)
        if header != SCHEDULE_HEADER:
            out.unknown_headers.append(header)
            continue
        for tr in table.xpath("./tbody/tr"):
            tds = tr.findall("td")
            if not tds:
                continue
            out.data_rows += 1
            if len(tds) != len(SCHEDULE_HEADER):
                out.rejected.append({"label_raw": "", "date_raw": "", "reason": "unexpected column count"})
                continue
            try:
                row = _row(tds)
            except ValueError as exc:
                out.rejected.append({"label_raw": _cell(tds[0])[:80], "date_raw": _cell(tds[1]), "reason": str(exc)})
                continue
            seen = by_number.get(row["class_number"])
            if seen is not None:
                if seen == row:
                    out.duplicates_dropped += 1
                else:
                    out.rejected.append({"label_raw": row["course_key"], "date_raw": str(row["class_number"]),
                                         "reason": "duplicate class number with different cells"})
                continue
            by_number[row["class_number"]] = row
            out.rows.append(row)
    return out
