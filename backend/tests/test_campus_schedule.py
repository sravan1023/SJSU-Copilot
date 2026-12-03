"""Class search and final exams: the schedule and exam-rule parsers, the refresh's
checks for them, the final-exam lookup, and the read routes. Offline; the routes
run against a respx stand-in for PostgREST."""
import asyncio
import os
from datetime import date, time
from pathlib import Path
from unittest.mock import patch

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

import main
import ratelimit
from campus import store
from campus.registration import refresh
from campus.registration.parse_exam_rules import parse_exam_rules, parse_span
from campus.registration.parse_schedule import parse_schedule
from services import registration
from .conftest import GUEST_HEADERS, SUPABASE_URL

FIX = Path(__file__).parent / "fixtures" / "campus"
SCHEDULE_HTML = (FIX / "schedule-fall-2026.trimmed.html").read_text(encoding="utf-8")
EXAMS_HTML = (FIX / "final-exam-schedule-fall-2026.html").read_text(encoding="utf-8")
client = TestClient(main.app)


@pytest.fixture(scope="module")
def sched():
    return parse_schedule(SCHEDULE_HTML, "fall-2026")


@pytest.fixture(scope="module")
def exams():
    return parse_exam_rules(EXAMS_HTML, "fall-2026")


# -- Schedule parser ------------------------------------------------------------------


def test_schedule_reads_every_row_and_drops_the_exact_duplicate(sched):
    assert len(sched.rows) == 299 and sched.duplicates_dropped == 1 and sched.rejected == []
    assert sched.last_updated == date(2026, 9, 17) and sched.unknown_headers == []
    assert len({r["class_number"] for r in sched.rows}) == 299


def test_schedule_row_shape(sched):
    row = next(r for r in sched.rows if r["class_number"] == 47822)
    assert row["course_key"] == "AAS 1" and row["section"] == "01"
    assert row["days"] == "MW" and row["start_time"] == "09:00" and row["end_time"] == "10:15"
    assert row["satisfies_raw"] == "GE: 6" and row["satisfies"] == ["GE:6"]
    assert row["units_min"] == row["units_max"] == 3.0
    assert row["start_date"] == date(2026, 8, 19) and row["end_date"] == date(2026, 12, 7)
    assert row["meeting_count"] == 1 and len(row["meetings"]) == 1


def test_multi_meeting_sections_keep_every_meeting(sched):
    multi = [r for r in sched.rows if r["meeting_count"] > 1]
    assert multi and all(len(r["meetings"]) == r["meeting_count"] for r in multi)
    first = multi[0]
    assert [m["days"] for m in first["meetings"]] == ["T", "T"]
    assert [m["start_time"] for m in first["meetings"]] == ["11:00", "12:00"]


def test_no_mailto_is_stored(sched):
    assert "mailto" not in repr(sched.rows)


def test_digit_subjects_and_short_section_cells_parse():
    row = ('<table><thead><tr>' + "".join(f"<th>{h}</th>" for h in (
        "Section", "Class Number", "Mode of Instruction", "Course Title", "Satisfies", "Units",
        "Type", "Days", "Times", "Instructor", "Location", "Dates", "Open Seats", "Notes")) +
        '</tr></thead><tbody>'
        '<tr><td>EE 196ASec 01</td><td>30640</td><td>In Person</td><td>X</td><td></td><td>3.0</td>'
        '<td>LEC</td><td>MW</td><td>09:00AM-10:15AM</td><td>A</td><td>ENG395</td>'
        '<td>01/27/27-05/17/27</td><td>7</td><td></td></tr>'
        '<tr><td><a href="#">BUS1 21 (Section 04)</a></td><td>42144</td><td>Hybrid</td><td>Y</td>'
        '<td></td><td>3.0</td><td>LEC</td><td>TBA</td><td>TBA</td><td>B</td><td>ONLINE</td>'
        '<td>01/27/27-05/17/27</td><td></td><td></td></tr></tbody></table>')
    p = parse_schedule(row, "spring-2027")
    assert p.rejected == []
    assert [(r["course_key"], r["section"]) for r in p.rows] == [("EE 196A", "01"), ("BUS1 21", "04")]
    assert p.rows[1]["start_time"] is None and p.rows[1]["open_seats"] is None


# -- Exam-rule parser -------------------------------------------------------------------


def test_exam_rules_cover_every_kind(exams):
    assert len(exams.rows) == 40 and exams.rejected == [] and exams.unknown_headers == []
    assert exams.kinds == {"group_I", "group_II", "late_afternoon", "night", "online_tba",
                           "makeup", "common", "saturday"}
    common = [r for r in exams.rows if r["raw"]["kind"] == "common"]
    assert common[0]["course_keys"] == ["MATH 19", "MATH 30"]


@pytest.mark.parametrize("text,expected", [
    ("8:30-10:30 AM", (time(8, 30), time(10, 30))),
    ("11:30 AM thru 12:25 PM", (time(11, 30), time(12, 25))),
    ("12:30 thru 1:25 PM", (time(12, 30), time(13, 25))),
    ("1:00-3:00 PM", (time(13, 0), time(15, 0))),
    ("7:00 through 8:25 AM", (time(7, 0), time(8, 25))),
    ("11:00 AM-1:00 PM", (time(11, 0), time(13, 0))),
])
def test_parse_span(text, expected):
    assert parse_span(text) == expected


def test_a_weekday_that_disagrees_with_the_date_rejects_the_row():
    bad = EXAMS_HTML.replace("Fri, December 11", "Sat, December 11", 1)
    p = parse_exam_rules(bad, "fall-2026")
    assert len(p.rejected) == 1 and "weekday" in p.rejected[0]["reason"]


# -- Final-exam lookup --------------------------------------------------------------------


def _rules(exams):
    """The parsed rules as PostgREST would return them (ISO strings)."""
    return [{k: (v.isoformat() if hasattr(v, "isoformat") else v) for k, v in r.items()} for r in exams.rows]


def _section(**kw):
    return {"course_key": "CS 146", "days": "MW", "start_time": "09:00:00", "meeting_count": 1, **kw}


def test_group_one_slot(exams):
    out = registration.compute_exam(_section(), _rules(exams))
    assert out["status"] == "ok" and out["rule"] == "group_I"
    assert out["slot"] == {"date": "2026-12-14", "start": "08:30:00", "end": "10:30:00"}  # 8:30-9:25 row


def test_group_two_slot(exams):
    out = registration.compute_exam(_section(days="TR", start_time="10:30:00"), _rules(exams))
    assert out["rule"] == "group_II" and out["slot"]["date"] == "2026-12-10"


def test_common_math_final_wins(exams):
    out = registration.compute_exam(_section(course_key="MATH 30"), _rules(exams))
    assert out["rule"] == "common" and out["slot"]["date"] == "2026-12-12"


def test_online_tba_has_no_set_time(exams):
    out = registration.compute_exam(_section(days="TBA", start_time=None), _rules(exams))
    assert out["status"] == "no_set_time" and len(out["periods"]) == 4


def test_two_meeting_patterns_never_guess(exams):
    out = registration.compute_exam(_section(meeting_count=2), _rules(exams))
    assert out["status"] == "cant_compute" and out["slot"] is None


def test_evening_class_takes_the_earliest_matching_slot(exams):
    out = registration.compute_exam(_section(days="MW", start_time="18:00:00"), _rules(exams))
    assert out["rule"] == "late_afternoon" and out["slot"]["date"] == "2026-12-09"  # W before M


def test_saturday_class_keeps_its_start_time(exams):
    out = registration.compute_exam(_section(days="S", start_time="09:00:00"), _rules(exams))
    assert out["rule"] == "saturday" and out["slot"] == {"date": "2026-12-12", "start": "09:00:00", "end": "11:00:00"}


def test_an_unlisted_pattern_is_cant_compute(exams):
    out = registration.compute_exam(_section(days="MTWRFS", start_time="09:00:00"), _rules(exams))
    assert out["status"] == "cant_compute" and out["makeup"]["date"] == "2026-12-16"


# -- Refresh checks and store rows ------------------------------------------------------------


def test_fixture_dry_run_passes_for_schedule_and_exams():
    async def go():
        units = [refresh.Unit("schedule", "fall-2026"), refresh.Unit("exams", "fall-2026")]
        async with httpx.AsyncClient() as c:
            return await refresh.run_refresh(c, units, dry_run=True, fixture_dir=FIX)
    report = asyncio.run(go())
    assert [r.status for r in report.results] == ["dry_run", "dry_run"], [r.failed_checks for r in report.results]
    assert [r.rows for r in report.results] == [299, 40]


def test_schedule_with_many_conflicting_duplicates_fails_drift(sched):
    sched2 = parse_schedule(SCHEDULE_HTML, "fall-2026")
    sched2.rejected = [{"label_raw": "X", "date_raw": str(i), "reason": "duplicate class number with different cells"}
                       for i in range(refresh.MAX_DUPLICATE_CLASHES + 1)]
    checks = refresh.run_checks(refresh.Unit("schedule", "fall-2026"), sched2, truncated=False, previous_rows=None)
    assert checks["duplicates"]["ok"] is False


def test_exam_page_without_groups_fails_drift(exams):
    stripped = parse_exam_rules(EXAMS_HTML, "fall-2026")
    stripped.rows = [r for r in stripped.rows if not r["raw"]["kind"].startswith("group_")]
    checks = refresh.run_checks(refresh.Unit("exams", "fall-2026"), stripped, truncated=False, previous_rows=None)
    assert checks["exam_groups"]["ok"] is False


def test_store_rows_are_plain_json_and_check_meetings(sched, exams):
    row = store._table_row("s1", sched.rows[0], store.ROW_TABLES["schedule"][1])
    assert row["snapshot_id"] == "s1" and row["start_date"] == "2026-08-19"
    rule = store._table_row("s1", exams.rows[0], store.ROW_TABLES["exams"][1])
    assert rule["exam_date"] == "2026-12-11" and rule["start_time_from"] == "07:00:00"
    with pytest.raises(store.StoreError):
        store._table_row("s1", {**sched.rows[0], "meeting_count": 2}, store.ROW_TABLES["schedule"][1])


# -- Query building ---------------------------------------------------------------------------


@pytest.mark.parametrize("text,key", [
    ("cs146", "CS 146"), ("CS 146", "CS 146"), (" cmpe  255 ", "CMPE 255"), ("BUS1 21", "BUS1 21"),
    ("math 18a", "MATH 18A"), ("art", None), ("x", None), ("cs 146; drop", None),
])
def test_normalise_course(text, key):
    assert registration.normalise_course(text) == key


def test_class_query_params():
    p = registration.class_query_params("s1", q="cs 146", ge=None, mode="Hybrid", open_only=True, limit=20, offset=0)
    assert p["course_key"] == "eq.CS 146" and p["mode"] == "eq.Hybrid" and p["open_seats"] == "gt.0"
    assert p["limit"] == "21"
    p = registration.class_query_params("s1", q="cs", ge=None, mode=None, open_only=False, limit=20, offset=0)
    assert p["or"] == "(course_key.like.CS *,title.ilike.*cs*)"
    p = registration.class_query_params("s1", q="machine learning!*", ge=None, mode=None, open_only=False,
                                        limit=20, offset=0)
    assert p["title"] == "ilike.*machine learning*"
    with pytest.raises(ValueError):
        registration.class_query_params("s1", q=None, ge="NOT A TAG", mode=None, open_only=False, limit=5, offset=0)
    with pytest.raises(ValueError):
        registration.class_query_params("s1", q=None, ge=None, mode="Teleport", open_only=False, limit=5, offset=0)


# -- Routes -----------------------------------------------------------------------------------------

REST = f"{SUPABASE_URL}/rest/v1"
SNAP_S, SNAP_E = "33333333-3333-4333-8333-333333333333", "44444444-4444-4444-8444-444444444444"


@pytest.fixture(autouse=True)
def _env():
    registration.clear_cache()
    registration._rules_cache.clear()
    ratelimit.clear_rate_limits()
    with patch.dict(os.environ, {"SUPABASE_SERVICE_KEY": "service-key-for-tests"}):
        os.environ.pop("REG_API_ENABLED", None)
        yield
    registration.clear_cache()
    ratelimit.clear_rate_limits()


def _fake(sched, exams, calls):
    sections = [store._table_row(SNAP_S, r, store.ROW_TABLES["schedule"][1]) for r in sched.rows]
    rules = [store._table_row(SNAP_E, r, store.ROW_TABLES["exams"][1]) for r in exams.rows]

    def handler(request: httpx.Request):
        table = request.url.path.rsplit("/", 1)[-1]
        q = dict(request.url.params)
        calls.append((table, q))
        if table == "campus_current":
            src = q["source_key"].split(".", 1)[1]
            sid = {"schedule": SNAP_S, "exams": SNAP_E}.get(src)
            out = [{"snapshot_id": sid, "verified_at": "2026-10-01T10:00:00+00:00"}] if sid else []
        elif table == "campus_snapshots":
            out = [{"id": q["id"].split(".", 1)[1], "source_url": "https://www.sjsu.edu/x.php",
                    "page_last_updated": "2026-09-17", "fetched_at": "2026-10-01T09:00:00+00:00"}]
        elif table == "reg_class_sections":
            rows = sections
            if "class_number" in q:
                rows = [r for r in rows if str(r["class_number"]) == q["class_number"].split(".", 1)[1]]
            if "course_key" in q and q["course_key"].startswith("eq."):
                rows = [r for r in rows if r["course_key"] == q["course_key"][3:]]
            if "course_key" in q and q["course_key"].startswith("in."):
                wanted = {k.strip('"') for k in q["course_key"][4:-1].split(",")}
                rows = [r for r in rows if r["course_key"] in wanted]
            out = rows[: int(q.get("limit", "1000"))]
        elif table == "reg_exam_rules":
            out = rules
        else:
            return httpx.Response(404, json={"code": "PGRST205"})
        return httpx.Response(200, json=out)
    return handler


def _mock(handler):
    mock = respx.mock(assert_all_called=False)
    mock.route(url__startswith=REST).mock(side_effect=handler)
    return mock


def test_classes_route(sched, exams):
    calls = []
    with _mock(_fake(sched, exams, calls)):
        res = client.get("/api/registration/classes?term=fall-2026&q=aas%201&limit=5", headers=GUEST_HEADERS)
    body = res.json()
    assert res.status_code == 200 and body["status"] == "ok"
    assert len(body["classes"]) == 5 and body["has_more"] is True
    assert all(c["course_key"] == "AAS 1" for c in body["classes"])
    assert "mailto" not in res.text


def test_classes_route_rejects_a_bad_term_and_bad_tag(sched, exams):
    with _mock(_fake(sched, exams, [])):
        assert client.get("/api/registration/classes?term=autumn", headers=GUEST_HEADERS).status_code == 422
        assert client.get("/api/registration/classes?term=fall-2026&ge=nope",
                          headers=GUEST_HEADERS).status_code == 422


def test_classes_route_needs_a_principal():
    assert client.get("/api/registration/classes?term=fall-2026").status_code in (401, 403)


def test_final_exam_route(sched, exams):
    with _mock(_fake(sched, exams, [])):
        res = client.get("/api/registration/final-exam?term=fall-2026&class_number=47822", headers=GUEST_HEADERS)
        missing = client.get("/api/registration/final-exam?term=fall-2026&class_number=99999", headers=GUEST_HEADERS)
    body = res.json()
    assert body["status"] == "ok" and body["exam"]["rule"] == "group_I"
    assert missing.json()["status"] == "not_found"


def test_offerings_route_counts_sections(sched, exams):
    with _mock(_fake(sched, exams, [])):
        res = client.get("/api/registration/offerings?term=fall-2026&courses=AAS%201,cs999,not%20a%20course",
                         headers=GUEST_HEADERS)
    body = res.json()
    assert body["status"] == "ok"
    assert body["courses"]["AAS 1"]["sections"] > 0
    assert body["courses"]["CS 999"] == {"sections": 0, "open_seats": 0}
    assert len(body["courses"]) == 2


def test_not_loaded_term_is_not_an_error(monkeypatch):
    async def no_pointer(*a, **k):
        return None

    monkeypatch.setattr(registration, "_pointer", no_pointer)
    body = client.get("/api/registration/classes?term=summer-2027", headers=GUEST_HEADERS).json()
    assert body["status"] == "not_loaded" and body["classes"] == []
