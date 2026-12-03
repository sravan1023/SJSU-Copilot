"""Parser for SJSU's final-exam schedule (www.sjsu.edu/classes/final-exam-schedule/<term>.php).

The page is a set of small tables, told apart by their header row and content:

* Group I and Group II: 'Class Start Times | Final Exam Days | Final Exam Times',
  in that order on the page. Which meeting patterns belong to each group is
  prose ("Group I classes are those classes which meet M, W, F, MTW, ...").
* Late afternoon and night: the same header, rows starting with a weekday
  ('Mon 5:30 thru 6:25 PM', 'Mon 6:30 PM or Later'). One weekday per rule.
* Online/Hybrid with no set time: 'Final Exam Days | Final Exam Times', a list of
  periods the instructor chooses from. 'All day' is the make-up day.
* Common finals: 'Courses | Final Exam Day | Final Exam Times' ('MATH 19, and 30').
* Saturday classes: prose only ("on Saturday, December 12, at the regularly
  scheduled class start time, for 2 hours").

Each rule is a dict for `reg_exam_rules`. `raw.kind` says which of the above it
came from, which is what the lookup in `services.registration` keys on. Dates
carry no year on the page; the term's year is used, and a stated weekday that
disagrees with that date rejects the row.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, time

from lxml import html as lxml_html

from campus import dates, terms
from campus.registration import keys
from campus.registration.parse_calendar import parse_last_updated

# Headers are compared after `_header`, which folds 'Final Exam Day' and 'Final
# Exam Days' together: Fall 2026 and Spring 2027 use each in different tables.
GROUP_HEADER = ("Class Start Times", "Final Exam Days", "Final Exam Times")
ONLINE_HEADER = ("Final Exam Days", "Final Exam Times")
COMMON_HEADER = ("Courses", "Final Exam Days", "Final Exam Times")
KNOWN_HEADERS = (GROUP_HEADER, ONLINE_HEADER, COMMON_HEADER)

_DAY_LETTER = {"mon": "M", "tue": "T", "wed": "W", "thu": "R", "fri": "F", "sat": "S", "sun": "U"}
_GROUP_TEXT = re.compile(r"Group (I{1,2}) classes are those classes which meet ([A-Z ,]+?)\.", re.S)
_SATURDAY_TEXT = re.compile(
    r"Saturday classes will administer .*? on\s+(?:[A-Za-z]+,\s+)?([A-Za-z]+)\s+(\d{1,2})", re.S
)
_CLOCK = re.compile(r"(\d{1,2})(?::(\d{2}))?\s*([AP]M)?", re.I)
_EXAM_DATE = re.compile(r"^(?:([A-Za-z]{3})[a-z]*,?\s+)?([A-Za-z]+)\.?\s+(\d{1,2})$")


@dataclass
class ExamParse:
    rows: list[dict] = field(default_factory=list)
    rejected: list[dict] = field(default_factory=list)
    last_updated: date | None = None
    headers: list[tuple[str, ...]] = field(default_factory=list)
    unknown_headers: list[tuple[str, ...]] = field(default_factory=list)
    data_rows: int = 0

    @property
    def event_keys(self) -> set[str]:
        return set()

    @property
    def kinds(self) -> set[str]:
        return {r["raw"]["kind"] for r in self.rows}


def _clean(text: str | None) -> str:
    return " ".join((text or "").split())


def _header(cells: list[str]) -> tuple[str, ...]:
    return tuple(re.sub(r"^Final Exam Day$", "Final Exam Days", c) for c in cells)


def _clock(hh: str, mm: str | None, meridiem: str | None) -> tuple[int, int, str | None]:
    return int(hh), int(mm or 0), meridiem.upper() if meridiem else None


def _to_time(h: int, m: int, meridiem: str) -> time:
    return time(h % 12 + (12 if meridiem == "PM" else 0), m)


def parse_span(text: str) -> tuple[time, time] | None:
    """'8:30-10:30 AM', '11:30 AM thru 12:25 PM', '12:30 thru 1:25 PM' -> (start, end).

    A start without AM/PM takes the end's, unless that would put it after the
    end ('11:30-12:25 PM' is 11:30 AM)."""
    parts = re.split(r"\s*(?:-|thru|through)\s*", _clean(text), maxsplit=1)
    if len(parts) != 2:
        return None
    a, b = _CLOCK.fullmatch(parts[0].strip()), _CLOCK.fullmatch(parts[1].strip())
    if not a or not b or not b.group(3):
        return None
    eh, em, emer = _clock(*b.groups())
    sh, sm, smer = _clock(*a.groups())
    end = _to_time(eh, em, emer)
    start = _to_time(sh, sm, smer or emer)
    if start > end and smer is None:
        start = _to_time(sh, sm, "AM")
    return (start, end) if start <= end else None


def _exam_date(text: str, year: int) -> date:
    m = _EXAM_DATE.match(_clean(text))
    if not m:
        raise ValueError(f"unreadable date {text!r}")
    day = date(year, dates.month_number(m.group(2)), int(m.group(3)))
    if m.group(1) and dates.weekday_number(m.group(1)) != day.weekday():
        raise ValueError(f"weekday disagrees with {day.isoformat()}")
    return day


def _exam_time(text: str) -> tuple[time | None, time | None]:
    if _clean(text).lower() == "all day":
        return None, None
    span = parse_span(text)
    if span is None:
        raise ValueError(f"unreadable exam time {text!r}")
    return span


def _rule(kind: str, cells: list[str], *, exam_date: date | None, exam: tuple, **extra) -> dict:
    return {
        "day_patterns": extra.get("day_patterns", []),
        "start_time_from": extra.get("start_from"),
        "start_time_to": extra.get("start_to"),
        "exam_date": exam_date,
        "exam_start": exam[0],
        "exam_end": exam[1],
        "is_exception": extra.get("is_exception", False),
        "course_keys": extra.get("course_keys", []),
        "note": extra.get("note"),
        "raw": {"kind": kind, "cells": cells},
    }


def _common_courses(text: str) -> list[str]:
    """'MATH 19, 30 and 33LA' -> ['MATH 19', 'MATH 30', 'MATH 33LA']."""
    m = re.match(r"^([A-Z]+)\s+(.*)$", _clean(text))
    if not m:
        return []
    numbers = re.findall(r"\d+[A-Z]*", m.group(2))
    return [keys.course_key(m.group(1), n) for n in numbers]


def parse_exam_rules(html: str, term_key: str) -> ExamParse:
    _, year = terms.split_term(term_key)
    out = ExamParse(last_updated=parse_last_updated(html))
    doc = lxml_html.fromstring(html)
    page_text = _clean(doc.text_content())

    groups = {g: [p.strip() for p in pats.split(",") if p.strip()] for g, pats in _GROUP_TEXT.findall(page_text)}
    group_order = iter(("I", "II"))

    for table in doc.iter("table"):
        rows = [[_clean(td.text_content()) for td in tr.findall("td")] for tr in table.iter("tr")]
        rows = [r for r in rows if any(r)]
        if not rows:
            continue
        header, body = _header(rows[0]), rows[1:]
        out.headers.append(header)
        if header not in KNOWN_HEADERS:
            out.unknown_headers.append(header)
            continue
        kind = None
        if header == GROUP_HEADER:
            evening = body and re.match(r"^(Mon|Tue|Wed|Thu|Fri|Sat)\b", body[0][0])
            if not evening:
                kind = "group_" + next(group_order, "extra")
        for cells in body:
            out.data_rows += 1
            try:
                if header == GROUP_HEADER:
                    out.rows.append(_group_row(cells, kind, groups, year))
                elif header == ONLINE_HEADER:
                    start, end = _exam_time(cells[1])
                    makeup = start is None
                    out.rows.append(_rule(
                        "makeup" if makeup else "online_tba", cells,
                        exam_date=_exam_date(cells[0], year), exam=(start, end), is_exception=True,
                        note="Make-up day" if makeup else "Online/hybrid classes with no set day and time",
                    ))
                else:
                    courses = _common_courses(cells[0])
                    if not courses:
                        raise ValueError("no courses named")
                    out.rows.append(_rule(
                        "common", cells, exam_date=_exam_date(cells[1], year), exam=_exam_time(cells[2]),
                        is_exception=True, course_keys=courses, note="Common final",
                    ))
            except (ValueError, IndexError, dates.DateReject) as exc:
                out.rejected.append({"label_raw": " | ".join(cells)[:80], "date_raw": "", "reason": str(exc)})

    sat = _SATURDAY_TEXT.search(page_text)
    if sat:
        try:
            day = date(year, dates.month_number(sat.group(1)), int(sat.group(2)))
            out.rows.append(_rule(
                "saturday", [sat.group(0)[:200]], exam_date=day, exam=(None, None), day_patterns=["S"],
                is_exception=True, note="At the class's usual start time, for 2 hours",
            ))
        except (ValueError, dates.DateReject) as exc:
            out.rejected.append({"label_raw": "Saturday", "date_raw": "", "reason": str(exc)})
    return out


def _group_row(cells: list[str], kind: str | None, groups: dict, year: int) -> dict:
    when, day_text, exam_text = cells
    exam_date = _exam_date(day_text, year)
    exam = _exam_time(exam_text)
    if kind is not None:  # Group I or II: a start-time range, the group's patterns
        span = parse_span(when)
        if span is None:
            raise ValueError(f"unreadable start times {when!r}")
        patterns = groups.get(kind.split("_", 1)[1], [])
        if not patterns:
            raise ValueError(f"no meeting patterns found for {kind}")
        return _rule(kind, cells, exam_date=exam_date, exam=exam, day_patterns=patterns,
                     start_from=span[0], start_to=span[1])
    # Late afternoon / night: 'Mon 5:30 thru 6:25 PM' or 'Mon 6:30 PM or Later'.
    m = re.match(r"^(Mon|Tue|Wed|Thu|Fri|Sat)\s+(.*)$", when)
    if not m:
        raise ValueError(f"unreadable evening row {when!r}")
    letter, rest = _DAY_LETTER[m.group(1).lower()], m.group(2)
    later = re.match(r"^(.*?)\s+or\s+Later$", rest, re.I)
    if later:
        c = _CLOCK.fullmatch(later.group(1).strip())
        if not c or not c.group(3):
            raise ValueError(f"unreadable start time {rest!r}")
        start_from, start_to, kind = _to_time(*_clock(*c.groups())), time(23, 59), "night"
    else:
        span = parse_span(rest)
        if span is None:
            raise ValueError(f"unreadable start times {rest!r}")
        (start_from, start_to), kind = span, "late_afternoon"
    return _rule(kind, cells, exam_date=exam_date, exam=exam, day_patterns=[letter],
                 start_from=start_from, start_to=start_to)
