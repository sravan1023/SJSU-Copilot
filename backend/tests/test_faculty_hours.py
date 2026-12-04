"""Tests for Faculty & Advisory Office Hours directory and booking API."""
from __future__ import annotations

import asyncio
import os
from datetime import timedelta
from unittest.mock import patch

import httpx
import pytest

import main
from services import faculty_hours

from .conftest import AUTH_HEADERS, GUEST_HEADERS


@pytest.fixture(autouse=True)
def _isolated_faculty_store(tmp_path):
    bookings_file = tmp_path / "faculty_bookings.json"
    faculty_hours.clear_cache()
    with patch.dict(os.environ, {"FACULTY_BOOKINGS_PATH": str(bookings_file)}):
        yield
    faculty_hours.clear_cache()


def _future_weekday_iso() -> str:
    return (faculty_hours.pacific_today() + timedelta(days=3)).isoformat()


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


def test_booking_lifecycle_conflict_ics_and_cancel():
    target_date = _future_weekday_iso()
    slot = "10:00 AM - 10:20 AM"

    async def fake_fetch():
        return faculty_hours.SNAPSHOT_PATH.read_text(encoding="utf-8")

    async def go():
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Directory works for signed-in users and guests.
            dir_res = await client.get("/api/faculty-hours", headers=GUEST_HEADERS)
            assert dir_res.status_code == 200
            assert len(dir_res.json()["faculty"]) == 60

            # Book a slot as signed-in user.
            create_res = await client.post(
                "/api/faculty-hours/bookings",
                headers=AUTH_HEADERS,
                json={
                    "faculty_id": "ahmet-bindal",
                    "date": target_date,
                    "time_slot": slot,
                    "meeting_format": "zoom",
                    "student_name": "Lavanya Bandla",
                    "student_email": "lavanya@sjsu.edu",
                    "course": "CMPE 273",
                    "topic": "Project check-in",
                },
            )
            assert create_res.status_code == 201
            booking = create_res.json()["booking"]
            assert booking["status"] == "confirmed"
            booking_id = booking["id"]

            # Another caller cannot double-book the exact same slot.
            dup_res = await client.post(
                "/api/faculty-hours/bookings",
                headers=GUEST_HEADERS,
                json={
                    "faculty_id": "ahmet-bindal",
                    "date": target_date,
                    "time_slot": slot,
                    "meeting_format": "zoom",
                    "student_name": "Guest Student",
                    "student_email": "guest@sjsu.edu",
                },
            )
            assert dup_res.status_code == 409

            # Another caller cannot cancel someone else's booking.
            steal_res = await client.post(
                f"/api/faculty-hours/bookings/{booking_id}/cancel",
                headers=GUEST_HEADERS,
            )
            assert steal_res.status_code == 404

            # Calendar .ics download works for owner.
            ics_res = await client.get(
                f"/api/faculty-hours/bookings/{booking_id}/ics",
                headers=AUTH_HEADERS,
            )
            assert ics_res.status_code == 200
            assert "text/calendar" in ics_res.headers["content-type"]
            assert "BEGIN:VEVENT" in ics_res.text
            assert "Ahmet Bindal" in ics_res.text

            # Owner cancels booking, freeing the slot.
            cancel_res = await client.post(
                f"/api/faculty-hours/bookings/{booking_id}/cancel",
                headers=AUTH_HEADERS,
            )
            assert cancel_res.status_code == 200
            assert cancel_res.json()["booking"]["status"] == "cancelled"

            # Now the slot can be booked again.
            rebook_res = await client.post(
                "/api/faculty-hours/bookings",
                headers=GUEST_HEADERS,
                json={
                    "faculty_id": "ahmet-bindal",
                    "date": target_date,
                    "time_slot": slot,
                    "meeting_format": "zoom",
                    "student_name": "Guest Student",
                    "student_email": "guest@sjsu.edu",
                },
            )
            assert rebook_res.status_code == 201

    with patch.object(faculty_hours, "_fetch_remote_csv", fake_fetch):
        asyncio.run(go())


def test_cannot_book_sabbatical_or_past_date():
    past_date = (faculty_hours.pacific_today() - timedelta(days=1)).isoformat()
    future_date = _future_weekday_iso()

    async def fake_fetch():
        return faculty_hours.SNAPSHOT_PATH.read_text(encoding="utf-8")

    async def go():
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            sab = await client.post(
                "/api/faculty-hours/bookings",
                headers=AUTH_HEADERS,
                json={
                    "faculty_id": "magdalini-eirinaki",
                    "date": future_date,
                    "time_slot": "10:00 AM - 10:20 AM",
                    "meeting_format": "in_person",
                    "student_name": "Sammy",
                    "student_email": "sammy@sjsu.edu",
                },
            )
            assert sab.status_code == 422

            past = await client.post(
                "/api/faculty-hours/bookings",
                headers=AUTH_HEADERS,
                json={
                    "faculty_id": "ahmet-bindal",
                    "date": past_date,
                    "time_slot": "10:00 AM - 10:20 AM",
                    "meeting_format": "zoom",
                    "student_name": "Sammy",
                    "student_email": "sammy@sjsu.edu",
                },
            )
            assert past.status_code == 422

    with patch.object(faculty_hours, "_fetch_remote_csv", fake_fetch):
        asyncio.run(go())
