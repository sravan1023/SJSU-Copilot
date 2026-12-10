"""Durable chat quota tests. Offline: the quota RPC is always mocked.

Run from backend/ with:
    python -m pytest tests/test_chat_quota.py

These are plain asserts rather than the older _check() style. The provider and
retrieval are stubbed for the same reason: the question here is whether a turn
reserves, refuses, or refunds a row -- not whether Groq is reachable.
"""
import asyncio
import hashlib
import hmac
import os
from unittest.mock import patch

import httpx
import pytest

import chat_quota
import main
import ratelimit

from .conftest import AUTH_HEADERS, USER_ID, _guest_token

ON = {
    "CHAT_QUOTA_ENABLED": "true",
    "CHAT_QUOTA_USER": "50",
    "CHAT_QUOTA_GUEST": "10",
    "CHAT_QUOTA_WINDOW_HOURS": "5",
}

RESET = "2030-01-01T00:00:00+00:00"


def _request(path, *, headers=None, env=None, client=("127.0.0.1", 1234), json_body=None):
    async def go():
        transport = httpx.ASGITransport(app=main.app, client=client)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
            return await http.post(path, headers=headers or {}, json=json_body)

    with patch.dict(os.environ, {**ON, **(env or {})}):
        return asyncio.run(go())


async def _empty_rag(*_args, **_kwargs):
    return None, []


async def _one_answer(**_kwargs):
    yield 'data: {"token": "Hello"}\n\n'
    yield 'data: {"done": true, "full_response": "Hello"}\n\n'


def _consume(*, allowed=True, used=1, reset_at=RESET, unavailable=False):
    async def fake(subject, limit, hours):
        fake.calls.append((subject, limit, hours))
        return chat_quota.QuotaResult(
            allowed=allowed,
            used=used,
            reset_at=reset_at,
            unavailable=unavailable,
        )

    fake.calls = []
    return fake


def _refund():
    async def fake(subject):
        fake.calls.append(subject)
        return True

    fake.calls = []
    return fake


@pytest.fixture(autouse=True)
def _clean_limits():
    ratelimit.clear_rate_limits()
    yield
    ratelimit.clear_rate_limits()


def test_under_the_cap_reserves_one_user_answer():
    consume = _consume(allowed=True, used=4)
    body = {"messages": [{"role": "user", "content": "hi"}]}

    with patch("chat_quota.consume_chat_quota", consume), \
         patch("routers.chat.build_rag_prompt", _empty_rag), \
         patch("routers.chat.stream_chat", _one_answer):
        res = _request("/api/chat", headers=AUTH_HEADERS, json_body=body)

    assert res.status_code == 200, res.text
    assert consume.calls == [(f"user:{USER_ID}", 50, 5.0)]


def test_at_the_cap_returns_the_quota_body_and_retry_after():
    consume = _consume(allowed=False, used=50)
    body = {"messages": [{"role": "user", "content": "hi"}]}
    stream_called = False

    async def stream(**_kwargs):
        nonlocal stream_called
        stream_called = True
        yield 'data: {"token": "should not run"}\n\n'

    with patch("chat_quota.consume_chat_quota", consume), \
         patch("routers.chat.build_rag_prompt", _empty_rag), \
         patch("routers.chat.stream_chat", stream):
        res = _request("/api/chat", headers=AUTH_HEADERS, json_body=body)

    assert res.status_code == 429, res.text
    assert res.json() == {"code": "quota", "limit": 50, "reset_at": RESET}
    assert int(res.headers["retry-after"]) >= 1
    assert stream_called is False, "a capped turn must not open a provider stream"


def test_an_error_before_text_refunds_the_answer():
    consume = _consume()
    refund = _refund()
    body = {"messages": [{"role": "user", "content": "hi"}]}

    async def provider_error(**_kwargs):
        yield 'data: {"error": "provider timeout"}\n\n'

    with patch("chat_quota.consume_chat_quota", consume), \
         patch("chat_quota.refund_chat_quota", refund), \
         patch("routers.chat.build_rag_prompt", _empty_rag), \
         patch("routers.chat.stream_chat", provider_error):
        res = _request("/api/chat", headers=AUTH_HEADERS, json_body=body)

    assert res.status_code == 200, res.text
    assert refund.calls == [f"user:{USER_ID}"], "the failed turn must give its row back"


def test_an_exception_before_text_also_refunds():
    consume = _consume()
    refund = _refund()
    body = {"messages": [{"role": "user", "content": "hi"}]}

    async def explode(**_kwargs):
        raise RuntimeError("provider timeout")
        yield  # pragma: no cover - keeps this an async generator

    with patch("chat_quota.consume_chat_quota", consume), \
         patch("chat_quota.refund_chat_quota", refund), \
         patch("routers.chat.build_rag_prompt", _empty_rag), \
         patch("routers.chat.stream_chat", explode):
        res = _request("/api/chat", headers=AUTH_HEADERS, json_body=body)

    assert res.status_code == 200, res.text
    assert 'data: {"error"' in res.text
    assert refund.calls == [f"user:{USER_ID}"]


def test_a_partial_answer_is_not_refunded():
    """Text reached the client, so the answer was delivered even though it failed."""
    consume = _consume()
    refund = _refund()
    body = {"messages": [{"role": "user", "content": "hi"}]}

    async def partial(**_kwargs):
        yield 'data: {"token": "Half an answer"}\n\n'
        yield 'data: {"error": "provider timeout"}\n\n'

    with patch("chat_quota.consume_chat_quota", consume), \
         patch("chat_quota.refund_chat_quota", refund), \
         patch("routers.chat.build_rag_prompt", _empty_rag), \
         patch("routers.chat.stream_chat", partial):
        res = _request("/api/chat", headers=AUTH_HEADERS, json_body=body)

    assert res.status_code == 200, res.text
    assert refund.calls == [], "a partial answer still cost a provider call"


def test_a_concurrency_429_refunds_the_answer():
    """A double-click must not spend an answer on 'too many concurrent requests'."""
    consume = _consume()
    refund = _refund()
    body = {"messages": [{"role": "user", "content": "hi"}]}

    with patch("chat_quota.consume_chat_quota", consume), \
         patch("chat_quota.refund_chat_quota", refund), \
         patch("routers.chat.ratelimit.acquire_slot", return_value=False):
        res = _request("/api/chat", headers=AUTH_HEADERS, json_body=body)

    assert res.status_code == 429, res.text
    assert res.json().get("detail") == "too many concurrent requests"
    assert refund.calls == [f"user:{USER_ID}"]


def test_a_malformed_body_refunds_the_answer():
    """FastAPI validates after dependencies, so a 422 must release the row."""
    consume = _consume()
    refund = _refund()

    with patch("chat_quota.consume_chat_quota", consume), \
         patch("chat_quota.refund_chat_quota", refund):
        res = _request(
            "/api/chat",
            headers=AUTH_HEADERS,
            json_body={"messages": "not-a-list"},
        )

    assert res.status_code == 422, res.text
    assert refund.calls == [f"user:{USER_ID}"]


def test_supabase_down_allows_the_answer_and_counts_it():
    body = {"messages": [{"role": "user", "content": "hi"}]}

    async def down(*_args, **_kwargs):
        raise httpx.ConnectError("database down")

    with patch("chat_quota._call_rpc", down), \
         patch("chat_quota.observability.incr") as incr, \
         patch("routers.chat.build_rag_prompt", _empty_rag), \
         patch("routers.chat.stream_chat", _one_answer):
        res = _request("/api/chat", headers=AUTH_HEADERS, json_body=body)

    assert res.status_code == 200, res.text
    assert 'data: {"done": true' in res.text
    incr.assert_any_call("chat_quota_unavailable")


def test_the_per_minute_limit_still_applies_when_quota_is_down():
    body = {"messages": [{"role": "user", "content": "hi"}]}
    env = {"RATE_LIMIT_ENABLED": "true", "USER_RATE_PER_MIN": "0", "USER_RATE_BURST": "1"}

    async def down(*_args, **_kwargs):
        raise httpx.ConnectError("database down")

    with patch("chat_quota._call_rpc", down), \
         patch("routers.chat.build_rag_prompt", _empty_rag), \
         patch("routers.chat.stream_chat", _one_answer):
        first = _request("/api/chat", headers=AUTH_HEADERS, env=env, json_body=body)
        second = _request("/api/chat", headers=AUTH_HEADERS, env=env, json_body=body)

    assert first.status_code == 200, first.text
    assert second.status_code == 429, second.text
    assert second.json().get("detail") == "too many requests"


def test_guests_are_keyed_by_the_hashed_address_not_the_guest_id():
    consume = _consume()
    body = {"messages": [{"role": "user", "content": "hi"}]}
    address = "203.0.113.9"
    secret = "quota-test-service-secret"
    expected = (
        "ip:"
        + hmac.new(secret.encode(), address.encode(), hashlib.sha256).hexdigest()
    )

    # Two different guest ids from the same address must share one subject.
    token_a = _guest_token(sub="guest:" + "a" * 32)
    token_b = _guest_token(sub="guest:" + "b" * 32)
    env = {"SUPABASE_SERVICE_KEY": secret}

    with patch("chat_quota.consume_chat_quota", consume), \
         patch("routers.chat.build_rag_prompt", _empty_rag), \
         patch("routers.chat.stream_chat", _one_answer):
        first = _request(
            "/api/chat",
            headers={"Authorization": f"Bearer {token_a}"},
            env=env,
            client=(address, 1000),
            json_body=body,
        )
        second = _request(
            "/api/chat",
            headers={"Authorization": f"Bearer {token_b}"},
            env=env,
            client=(address, 1001),
            json_body=body,
        )

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert [call[0] for call in consume.calls] == [expected, expected]
    assert [call[1] for call in consume.calls] == [10, 10]
    assert address not in consume.calls[0][0], "raw IP must never be the subject"


def test_quota_off_never_calls_the_database():
    consume = _consume()
    body = {"messages": [{"role": "user", "content": "hi"}]}

    with patch("chat_quota.consume_chat_quota", consume), \
         patch("routers.chat.build_rag_prompt", _empty_rag), \
         patch("routers.chat.stream_chat", _one_answer):
        res = _request(
            "/api/chat",
            headers=AUTH_HEADERS,
            env={"CHAT_QUOTA_ENABLED": "false"},
            json_body=body,
        )

    assert res.status_code == 200, res.text
    assert consume.calls == []


def test_env_is_read_per_call():
    with patch.dict(os.environ, {**ON, "CHAT_QUOTA_USER": "7", "CHAT_QUOTA_WINDOW_HOURS": "2.5"}):
        assert chat_quota.limit_for("user") == 7
        assert chat_quota.window_hours() == 2.5
    with patch.dict(os.environ, {**ON, "CHAT_QUOTA_USER": "50", "CHAT_QUOTA_WINDOW_HOURS": "5"}):
        assert chat_quota.limit_for("user") == 50
        assert chat_quota.window_hours() == 5.0
