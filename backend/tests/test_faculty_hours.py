"""Tests for Faculty & Advisory Office Hours directory and booking API."""
from __future__ import annotations

import asyncio
import json
import os
from unittest.mock import patch

import httpx
import pytest

import main
from services import faculty_hours

from .conftest import AUTH_HEADERS, GUEST_HEADERS, USER_ID


@pytest.fixture(autouse=True)
def _isolated_faculty_store(tmp_path):
    bookings_file = tmp_path / "faculty_bookings.json"
    faculty_hours.clear_cache()
    with patch.dict(os.environ, {"FACULTY_BOOKINGS_PATH": str(bookings_file)}):
        yield
    faculty_hours.clear_cache()


def test_parse_snapshot_handles_continuations_merges_and_sabbaticals():
    parsed = faculty_hours.parse_faculty_csv(faculty_hours.SNAPSHOT_PATH.read_text(encoding="utf-8"))
    assert parsed["term"] == "Fall 2026"
    by_id = {f["id"]: f for f in parsed["faculty"]}
    assert len(by_id) == 60

    # Blank-name continuation rows (Zara Hajihashemi) merge into one entry.
    zara = by_id["zara-hajihashemi"]
    assert zara["days"] == ["Wed", "Thu", "Fri"]
    assert len(zara["schedules"]) == 3
    assert len(zara["zoom_links"]) == 2

    # Repeated name rows (Vidhyacharan Bhaskar) merge cleanly without bogus rooms.
    bhaskar = by_id["vidhyacharan-bhaskar"]
    assert len(bhaskar["schedules"]) == 2
    assert bhaskar["rooms"] == []

    # Advisor classification & sabbatical flags.
    assert by_id["arooj-altaf"]["category"] == "advisor"
    assert by_id["dan-harkey"]["category"] == "advisor"
    assert by_id["magdalini-eirinaki"]["mode"] == "sabbatical"
    assert by_id["magdalini-eirinaki"]["bookable"] is False
    assert by_id["younghee-park"]["bookable"] is False

    # Common AM/PM typos in the spreadsheet still expand into valid slots.
    assert "11:30 AM - 11:50 AM" in by_id["bhargavi-trivedi"]["time_slots"]
    assert "10:00 AM - 10:20 AM" in by_id["ben-reed"]["time_slots"]


def test_directory_falls_back_to_snapshot_when_remote_fetch_fails():
    async def boom():
        raise httpx.ConnectError("network disabled")

    with patch.object(faculty_hours, "_fetch_remote_csv", boom):
        directory = asyncio.run(faculty_hours.get_directory(force_refresh=True))

    assert directory["from_fallback"] is True
    assert directory["term"] == "Fall 2026"
    assert len(directory["faculty"]) == 60


def test_faculty_hours_requires_auth():
    async def go():
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get("/api/faculty-hours")

    res = asyncio.run(go())
    assert res.status_code == 401


def test_directory_and_retired_reservations_for_users_and_guests():
    async def fake_fetch():
        return faculty_hours.SNAPSHOT_PATH.read_text(encoding="utf-8")

    async def go():
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            for headers in (AUTH_HEADERS, GUEST_HEADERS):
                directory = await client.get("/api/faculty-hours", headers=headers)
                assert directory.status_code == 200
                assert len(directory.json()["faculty"]) == 60
                assert "booked_slots" not in directory.json()
                assert "my_bookings" not in directory.json()

                create = await client.post(
                    "/api/faculty-hours/bookings",
                    headers=headers,
                    json={"faculty_id": "ahmet-bindal", "date": "2026-12-08", "time_slot": "10:00 AM - 10:20 AM"},
                )
                assert create.status_code == 410
                assert "published appointment instructions" in create.json()["detail"]

    with patch.object(faculty_hours, "_fetch_remote_csv", fake_fetch):
        asyncio.run(go())
    assert not faculty_hours._bookings_path().exists()


def test_legacy_reservation_can_still_be_read_exported_and_cancelled():
    existing = {
        "id": "legacy",
        "principal_key": f"user:{USER_ID}",
        "faculty_id": "ahmet-bindal",
        "faculty_name": "Ahmet Bindal",
        "date": "2026-12-08",
        "time_slot": "10:00 AM - 10:20 AM",
        "meeting_format": "in_person",
        "location": "E277",
        "status": "confirmed",
        "created_at": "2026-12-01T00:00:00+00:00",
    }
    faculty_hours._bookings_path().write_text(json.dumps([existing]), encoding="utf-8")

    async def go():
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            history = await client.get("/api/faculty-hours/bookings", headers=AUTH_HEADERS)
            assert history.status_code == 200
            assert history.json()["bookings"][0]["id"] == "legacy"

            route = "/api/faculty-hours/bookings/legacy"
            other_caller = await client.post(f"{route}/cancel", headers=GUEST_HEADERS)
            assert other_caller.status_code == 404

            calendar = await client.get(f"{route}/ics", headers=AUTH_HEADERS)
            assert calendar.status_code == 200
            assert "text/calendar" in calendar.headers["content-type"]
            assert "BEGIN:VEVENT" in calendar.text
            assert existing["faculty_name"] in calendar.text

            cancel = await client.post(f"{route}/cancel", headers=AUTH_HEADERS)
            assert cancel.status_code == 200
            assert cancel.json()["booking"]["status"] == "cancelled"

    asyncio.run(go())
