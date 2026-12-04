"""Faculty & Advisory Office Hours directory and booking API."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field

from auth import Principal
from ratelimit import rate_limited_scope
from routers.trace import trace_request
from services import faculty_hours

logger = logging.getLogger(__name__)

router = APIRouter(tags=["faculty-hours"], dependencies=[Depends(trace_request)])

_faculty_limited = Depends(rate_limited_scope("faculty"))


def _guard() -> None:
    if not faculty_hours.enabled():
        raise HTTPException(status_code=503, detail="Faculty office hours is turned off")


class CreateBookingRequest(BaseModel):
    faculty_id: str = Field(min_length=1, max_length=120)
    date: str = Field(min_length=10, max_length=10, pattern=r"^\d{4}-\d{2}-\d{2}$")
    time_slot: str = Field(min_length=1, max_length=80)
    meeting_format: str = Field(default="in_person", max_length=24)
    student_name: str = Field(min_length=1, max_length=120)
    student_email: str = Field(min_length=3, max_length=160)
    course: str | None = Field(default=None, max_length=60)
    topic: str | None = Field(default=None, max_length=400)


@router.get("/faculty-hours")
async def get_faculty_hours(
    refresh: bool = Query(default=False),
    principal: Principal = _faculty_limited,
):
    _guard()
    try:
        directory = await faculty_hours.get_directory(force_refresh=refresh)
    except faculty_hours.FacultyHoursUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    return {
        **directory,
        "booked_slots": faculty_hours.list_public_booked_slots(),
        "my_bookings": faculty_hours.list_principal_bookings(principal.rate_key),
    }


@router.get("/faculty-hours/bookings")
async def get_my_bookings(principal: Principal = _faculty_limited):
    _guard()
    return {"bookings": faculty_hours.list_principal_bookings(principal.rate_key)}


@router.post("/faculty-hours/bookings", status_code=201)
async def book_faculty_hour(
    req: CreateBookingRequest,
    principal: Principal = _faculty_limited,
):
    _guard()
    try:
        booking = await faculty_hours.create_booking(
            principal_key=principal.rate_key,
            faculty_id=req.faculty_id,
            booking_date=req.date,
            time_slot=req.time_slot,
            meeting_format=req.meeting_format,
            student_name=req.student_name,
            student_email=req.student_email,
            course=req.course,
            topic=req.topic,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except faculty_hours.BookingValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except faculty_hours.BookingConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    return {"booking": booking}


@router.post("/faculty-hours/bookings/{booking_id}/cancel")
async def cancel_faculty_booking(
    booking_id: str,
    principal: Principal = _faculty_limited,
):
    _guard()
    try:
        booking = faculty_hours.cancel_booking(principal.rate_key, booking_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return {"booking": booking}


@router.get("/faculty-hours/bookings/{booking_id}/ics")
async def download_booking_ics(
    booking_id: str,
    principal: Principal = _faculty_limited,
):
    _guard()
    try:
        filename, content = faculty_hours.build_ics(principal.rate_key, booking_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return Response(
        content=content,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
