"""Nearby Dining read API (10-mile radius around SJSU).

Open to all authenticated callers — signed-in users and guests alike — via
`rate_limited_scope("dining")`.
"""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Query

from ratelimit import rate_limited_scope
from routers.trace import trace_request
from services import nearby_dining

logger = logging.getLogger(__name__)

router = APIRouter(tags=["nearby-dining"], dependencies=[Depends(trace_request)])

_dining_limited = Depends(rate_limited_scope("dining"))


def _guard() -> None:
    if not nearby_dining.enabled():
        raise HTTPException(status_code=503, detail="Nearby dining is turned off")


@router.get("/nearby-dining", dependencies=[_dining_limited])
async def get_nearby_dining(
    radius_miles: float = Query(default=10.0, ge=0.2, le=10.0),
    q: str | None = Query(default=None, max_length=80),
    category: str | None = Query(default=None, max_length=80),
    cuisine: str | None = Query(default=None, max_length=60),
    dine_in_only: bool = False,
    outdoor_seating: bool = False,
    takeaway: bool = False,
    delivery: bool = False,
    vegetarian: bool = False,
    vegan: bool = False,
    sort: str = Query(default="distance", pattern="^(distance|name)$"),
    limit: int = Query(default=120, ge=1, le=500),
    offset: int = Query(default=0, ge=0, le=5000),
    refresh: bool = False,
):
    _guard()
    try:
        return await nearby_dining.search_restaurants(
            radius_miles=radius_miles,
            q=q,
            category=category,
            cuisine=cuisine,
            dine_in_only=dine_in_only,
            outdoor_seating=outdoor_seating,
            takeaway=takeaway,
            delivery=delivery,
            vegetarian=vegetarian,
            vegan=vegan,
            sort=sort,
            limit=limit,
            offset=offset,
            refresh=refresh,
        )
    except nearby_dining.DiningUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc))
