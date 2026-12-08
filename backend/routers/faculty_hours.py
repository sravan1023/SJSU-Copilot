"""Faculty office hours directory and access to legacy reservations."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from auth import Principal
from ratelimit import rate_limited_scope
from routers.trace import trace_request
from services import faculty_hours

router = APIRouter(tags=["faculty-hours"], dependencies=[Depends(trace_request)])

_faculty_limited = Depends(rate_limited_scope("faculty"))


def _guard() -> None:
    if not faculty_hours.enabled():
        raise HTTPException(status_code=503, detail="Faculty office hours is turned off")


@router.get("/faculty-hours")
async def get_faculty_hours(
    refresh: bool = Query(default=False),
    _principal: Principal = _faculty_limited,
):
    _guard()
    try:
        return await faculty_hours.get_directory(force_refresh=refresh)
    except faculty_hours.FacultyHoursUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@router.get("/faculty-hours/bookings")
async def get_my_bookings(principal: Principal = _faculty_limited):
    _guard()
    return {"bookings": faculty_hours.list_principal_bookings(principal.rate_key)}


@router.post("/faculty-hours/bookings")
async def book_faculty_hour(_principal: Principal = _faculty_limited):
    _guard()
    raise HTTPException(
        status_code=410,
        detail="In-app reservations have been retired. Follow the faculty member’s published appointment instructions.",
    )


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
