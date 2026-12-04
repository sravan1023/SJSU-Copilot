"""Tests for Nearby Dining directory (10-mile radius around SJSU)."""
from __future__ import annotations

import asyncio
from unittest.mock import patch

import httpx
import pytest

import main
from services import nearby_dining

from .conftest import AUTH_HEADERS, GUEST_HEADERS


@pytest.fixture(autouse=True)
def _clean_dining_cache():
    nearby_dining.clear_cache()
    yield
    nearby_dining.clear_cache()


def test_parse_overpass_elements_filters_radius_dedupes_and_detects_dine_in():
    elements = [
        {
            "type": "node",
            "id": 1,
            "lat": 37.3355,
            "lon": -121.8812,
            "tags": {
                "name": "Spartan Taco House",
                "amenity": "restaurant",
                "cuisine": "mexican;tacos",
                "outdoor_seating": "yes",
                "diet:vegetarian": "yes",
            },
        },
        # Duplicate at essentially same coords -> dropped
        {
            "type": "way",
            "id": 2,
            "center": {"lat": 37.33551, "lon": -121.88121},
            "tags": {
                "name": "Spartan Taco House",
                "amenity": "restaurant",
            },
        },
        # Takeaway-only -> dine_in=False
        {
            "type": "node",
            "id": 3,
            "lat": 37.3360,
            "lon": -121.8820,
            "tags": {
                "name": "Window Boba",
                "amenity": "cafe",
                "takeaway": "only",
            },
        },
        # Outside 10-mile radius (San Francisco) -> dropped
        {
            "type": "node",
            "id": 4,
            "lat": 37.7749,
            "lon": -122.4194,
            "tags": {
                "name": "Far Away Bistro",
                "amenity": "restaurant",
            },
        },
    ]

    places = nearby_dining.parse_overpass_elements(elements)
    names = [p["name"] for p in places]
    assert names == ["Spartan Taco House", "Window Boba"]
    assert places[0]["dine_in"] is True
    assert places[0]["outdoor_seating"] is True
    assert places[0]["vegetarian"] is True
    assert places[0]["cuisines"] == ["Mexican", "Tacos"]
    assert places[1]["dine_in"] is False


def test_nearby_dining_requires_auth():
    async def go():
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get("/api/nearby-dining")

    res = asyncio.run(go())
    assert res.status_code == 401


def test_nearby_dining_accessible_to_guest_and_student_with_filters():
    async def go():
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Guest access within 10 miles
            guest_res = await client.get(
                "/api/nearby-dining?radius_miles=10&dine_in_only=true&limit=20",
                headers=GUEST_HEADERS,
            )
            assert guest_res.status_code == 200
            guest_body = guest_res.json()
            assert guest_body["radius_miles"] == 10.0
            assert guest_body["total_within_radius"] > 100
            assert len(guest_body["restaurants"]) == 20
            assert all(r["distance_miles"] <= 10.0 for r in guest_body["restaurants"])
            assert all(r["dine_in"] is True for r in guest_body["restaurants"])

            # Signed-in student access with 1-mile radius + cafe category
            user_res = await client.get(
                "/api/nearby-dining?radius_miles=1&category=cafe&limit=50",
                headers=AUTH_HEADERS,
            )
            assert user_res.status_code == 200
            user_body = user_res.json()
            assert user_body["restaurants"]
            assert all(r["distance_miles"] <= 1.0 for r in user_body["restaurants"])
            assert all(r["category"] == "cafe" for r in user_body["restaurants"])

            # Name sort + search query
            q_res = await client.get(
                "/api/nearby-dining?q=taco&sort=name&limit=25",
                headers=AUTH_HEADERS,
            )
            assert q_res.status_code == 200
            q_rows = q_res.json()["restaurants"]
            assert q_rows
            assert [r["name"].lower() for r in q_rows] == sorted(r["name"].lower() for r in q_rows)

    asyncio.run(go())


def test_nearby_dining_refresh_falls_back_gracefully_on_overpass_error():
    async def boom():
        raise httpx.ConnectError("overpass unavailable")

    async def go():
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get("/api/nearby-dining?refresh=true&limit=10", headers=GUEST_HEADERS)

    with patch.object(nearby_dining, "_fetch_live_overpass", boom):
        res = asyncio.run(go())

    assert res.status_code == 200
    body = res.json()
    assert body["refresh_error"] is True
    assert body["from_live"] is False
    assert len(body["restaurants"]) == 10
