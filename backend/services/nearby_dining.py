"""Nearby dining directory within a 10-mile radius of San José State University.

Loads the bundled OpenStreetMap snapshot (backend/campus/nearby_restaurants.json)
for instant responses and supports live refresh from the Overpass API with
fallback to the snapshot when Overpass is unreachable or busy.
"""
from __future__ import annotations

import json
import logging
import math
import os
import threading
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

import runtime

logger = logging.getLogger(__name__)

SJSU_NAME = "San José State University"
SJSU_LAT = 37.3352
SJSU_LON = -121.8811
MAX_RADIUS_MILES = 10.0

SNAPSHOT_PATH = Path(__file__).resolve().parent.parent / "campus" / "nearby_restaurants.json"
OVERPASS_URL = "https://overpass-api.de/api/interpreter"
FETCH_TIMEOUT_SECONDS = 30.0

# Tight bounding box covering a ~10-mile radius around SJSU (much faster on Overpass than `around`).
_BBOX = "37.190,-122.065,37.480,-121.698"
_OVERPASS_QUERY = (
    "[out:json][timeout:25];"
    f'(node["amenity"~"^(restaurant|cafe|fast_food|bakery|ice_cream|food_court)$"]["name"]({_BBOX});'
    f'way["amenity"~"^(restaurant|cafe|fast_food|bakery|ice_cream|food_court)$"]["name"]({_BBOX}););'
    "out center;"
)

_LOCK = threading.Lock()
_CACHE: dict[str, Any] | None = None


class DiningUnavailable(RuntimeError):
    """Raised when neither the live source nor the snapshot can be loaded."""


def enabled() -> bool:
    return os.getenv("NEARBY_DINING_ENABLED", "true").strip().lower() not in (
        "0",
        "false",
        "no",
    )


def clear_cache() -> None:
    """Reset the in-memory restaurant cache (used in tests)."""
    global _CACHE
    with _LOCK:
        _CACHE = None


def haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_radius_miles = 3958.7613
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * earth_radius_miles * math.asin(math.sqrt(a))


def parse_overpass_elements(
    elements: list[dict[str, Any]],
    *,
    max_radius_miles: float = MAX_RADIUS_MILES,
) -> list[dict[str, Any]]:
    """Normalize raw Overpass JSON elements into deduplicated, distance-sorted places."""
    places: list[dict[str, Any]] = []
    seen: set[tuple[str, float, float]] = set()

    for el in elements:
        tags = el.get("tags") or {}
        name = (tags.get("name") or "").strip()
        center = el.get("center") or {}
        lat = el.get("lat") if el.get("lat") is not None else center.get("lat")
        lon = el.get("lon") if el.get("lon") is not None else center.get("lon")
        if not name or lat is None or lon is None:
            continue

        dist = round(haversine_miles(SJSU_LAT, SJSU_LON, float(lat), float(lon)), 2)
        if dist > max_radius_miles:
            continue

        dedupe_key = (name.lower(), round(float(lat), 4), round(float(lon), 4))
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)

        amenity = (tags.get("amenity") or "restaurant").strip().lower()
        cuisines = [
            c.strip().replace("_", " ").title()
            for c in (tags.get("cuisine") or "").split(";")
            if c.strip()
        ]

        addr_parts: list[str] = []
        street = " ".join(
            p for p in (tags.get("addr:housenumber"), tags.get("addr:street")) if p
        )
        if street:
            addr_parts.append(street)
        if tags.get("addr:city"):
            addr_parts.append(str(tags["addr:city"]).strip())
        if tags.get("addr:postcode"):
            addr_parts.append(str(tags["addr:postcode"]).strip())

        takeaway = str(tags.get("takeaway", "")).strip().lower()
        indoor_seating = str(tags.get("indoor_seating", "")).strip().lower()
        outdoor_seating = str(tags.get("outdoor_seating", "")).strip().lower()
        dine_in = takeaway != "only" and indoor_seating != "no"

        places.append(
            {
                "id": f"{el.get('type', 'node')}-{el.get('id')}",
                "name": name,
                "category": amenity,
                "cuisines": cuisines,
                "distance_miles": dist,
                "lat": round(float(lat), 6),
                "lon": round(float(lon), 6),
                "address": ", ".join(addr_parts) or None,
                "city": (tags.get("addr:city") or "").strip() or None,
                "opening_hours": (tags.get("opening_hours") or "").strip() or None,
                "phone": (tags.get("phone") or tags.get("contact:phone") or "").strip() or None,
                "website": (tags.get("website") or tags.get("contact:website") or "").strip() or None,
                "dine_in": dine_in,
                "takeaway": takeaway in ("yes", "only"),
                "delivery": str(tags.get("delivery", "")).strip().lower() == "yes",
                "outdoor_seating": outdoor_seating == "yes",
                "vegetarian": str(tags.get("diet:vegetarian", "")).strip().lower() in ("yes", "only"),
                "vegan": str(tags.get("diet:vegan", "")).strip().lower() in ("yes", "only"),
                "wheelchair": str(tags.get("wheelchair", "")).strip().lower() in ("yes", "limited"),
            }
        )

    places.sort(key=lambda p: (p["distance_miles"], p["name"].lower()))
    return places


def _load_snapshot() -> dict[str, Any]:
    if not SNAPSHOT_PATH.is_file():
        raise DiningUnavailable("Nearby dining snapshot is not available.")
    data = json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8"))
    restaurants = data.get("restaurants") or []
    return {
        "center": data.get("center") or {"name": SJSU_NAME, "lat": SJSU_LAT, "lon": SJSU_LON},
        "radius_miles": MAX_RADIUS_MILES,
        "fetched_at": datetime.now(tz=timezone.utc).isoformat(),
        "from_live": False,
        "restaurants": restaurants,
    }


async def _fetch_live_overpass() -> dict[str, Any]:
    headers = {"User-Agent": "SJSU-Student-Support/1.0", "Accept": "application/json"}
    client = runtime.get_crawl_client()
    if client is not None:
        resp = await client.post(
            OVERPASS_URL,
            data={"data": _OVERPASS_QUERY},
            headers=headers,
            timeout=FETCH_TIMEOUT_SECONDS,
        )
    else:
        async with httpx.AsyncClient(timeout=FETCH_TIMEOUT_SECONDS) as local:
            resp = await local.post(
                OVERPASS_URL,
                data={"data": _OVERPASS_QUERY},
                headers=headers,
            )
    resp.raise_for_status()
    payload = resp.json()
    restaurants = parse_overpass_elements(payload.get("elements") or [])
    if not restaurants:
        raise DiningUnavailable("Live Overpass response returned no restaurants.")
    return {
        "center": {"name": SJSU_NAME, "lat": SJSU_LAT, "lon": SJSU_LON},
        "radius_miles": MAX_RADIUS_MILES,
        "fetched_at": datetime.now(tz=timezone.utc).isoformat(),
        "from_live": True,
        "restaurants": restaurants,
    }


async def get_dataset(*, force_refresh: bool = False) -> dict[str, Any]:
    """Return the cached restaurant dataset, optionally syncing live from Overpass."""
    global _CACHE
    if not force_refresh:
        with _LOCK:
            if _CACHE is not None:
                return _CACHE
        data = _load_snapshot()
        with _LOCK:
            _CACHE = data
        return data

    try:
        data = await _fetch_live_overpass()
    except Exception as exc:
        logger.warning("overpass live refresh failed, keeping/loading snapshot: %s", exc)
        with _LOCK:
            if _CACHE is not None:
                return {**_CACHE, "from_live": False, "refresh_error": True}
        data = _load_snapshot()
        data["refresh_error"] = True

    with _LOCK:
        _CACHE = data
    return data


async def search_restaurants(
    *,
    radius_miles: float = MAX_RADIUS_MILES,
    q: str | None = None,
    category: str | None = None,
    cuisine: str | None = None,
    dine_in_only: bool = False,
    outdoor_seating: bool = False,
    takeaway: bool = False,
    delivery: bool = False,
    vegetarian: bool = False,
    vegan: bool = False,
    sort: str = "distance",
    limit: int = 120,
    offset: int = 0,
    refresh: bool = False,
) -> dict[str, Any]:
    """Filter, facet, and paginate restaurants within `radius_miles` of SJSU."""
    data = await get_dataset(force_refresh=refresh)
    radius = max(0.2, min(float(radius_miles), MAX_RADIUS_MILES))
    within_radius = [r for r in data["restaurants"] if r["distance_miles"] <= radius]

    cuisine_counts: Counter[str] = Counter()
    category_counts: Counter[str] = Counter()
    for r in within_radius:
        category_counts[r["category"]] += 1
        for c in r.get("cuisines") or []:
            cuisine_counts[c] += 1

    allowed_cats = (
        {c.strip().lower() for c in category.split(",") if c.strip()}
        if category
        else None
    )
    cuisine_needle = cuisine.strip().lower() if cuisine and cuisine.strip() else None
    needle = q.strip().lower() if q and q.strip() else None

    filtered: list[dict[str, Any]] = []
    for r in within_radius:
        if allowed_cats and r["category"] not in allowed_cats:
            continue
        if cuisine_needle and not any(c.lower() == cuisine_needle for c in r.get("cuisines") or []):
            continue
        if dine_in_only and not r.get("dine_in", True):
            continue
        if outdoor_seating and not r.get("outdoor_seating"):
            continue
        if takeaway and not r.get("takeaway"):
            continue
        if delivery and not r.get("delivery"):
            continue
        if vegetarian and not (r.get("vegetarian") or r.get("vegan")):
            continue
        if vegan and not r.get("vegan"):
            continue
        if needle:
            haystack = " ".join(
                [
                    r["name"],
                    r["category"].replace("_", " "),
                    " ".join(r.get("cuisines") or []),
                    r.get("address") or "",
                    r.get("city") or "",
                ]
            ).lower()
            if needle not in haystack:
                continue
        filtered.append(r)

    if sort == "name":
        filtered.sort(key=lambda r: (r["name"].lower(), r["distance_miles"]))
    else:
        filtered.sort(key=lambda r: (r["distance_miles"], r["name"].lower()))

    total_matching = len(filtered)
    page = filtered[offset : offset + limit]

    top_cuisines = [
        {"name": name, "count": count}
        for name, count in cuisine_counts.most_common(24)
    ]

    return {
        "center": data["center"],
        "radius_miles": radius,
        "max_radius_miles": MAX_RADIUS_MILES,
        "fetched_at": data["fetched_at"],
        "from_live": data.get("from_live", False),
        "refresh_error": bool(data.get("refresh_error", False)),
        "total_within_radius": len(within_radius),
        "total_matching": total_matching,
        "limit": limit,
        "offset": offset,
        "categories": dict(category_counts),
        "cuisines": top_cuisines,
        "restaurants": page,
    }
