"""Account controls through the real HTTP routes, with the Supabase boundary mocked."""
import json
import time
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

import auth
import main
import ratelimit
from routers import jobs
from services import account_export
from .conftest import GUEST_HEADERS, SUPABASE_URL, USER_ID, _user_token

client = TestClient(main.app)
EMAIL = "suite@sjsu.edu"
ADMIN = f"{SUPABASE_URL}/auth/v1/admin/users/{USER_ID}"
USER = f"{SUPABASE_URL}/auth/v1/user"
REST = f"{SUPABASE_URL}/rest/v1"


def headers(method="password", age=0, **claims):
    defaults = {
        "session_id": str(uuid4()),
        "amr": [{"method": method, "timestamp": int(time.time()) - age}],
    }
    return {"Authorization": "Bearer " + _user_token(**(defaults | claims))}


@pytest.fixture
def upstream(monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "service-key-for-tests")
    auth.clear_grant_cache()
    monkeypatch.setattr(auth, "_role_cache", {})
    with respx.mock(assert_all_called=False) as mock:
        yield mock


def live(mock, status=200, body=None):
    return mock.get(USER).respond(status, json=body or {"id": USER_ID, "email": EMAIL})


def grants(mock, records=()):
    return mock.get(REST + "/admin_grants").respond(200, json=list(records))


def delete(auth_headers=None, confirmation=EMAIL):
    return client.request("DELETE", "/api/account", headers=auth_headers, json={"confirm_email": confirmation})


@pytest.mark.parametrize("method,path,body", [
    ("DELETE", "/api/account", {"confirm_email": EMAIL}),
    ("DELETE", "/api/account/chats", {"operation_id": str(uuid4())}),
    ("GET", "/api/account/export", None),
])
def test_requires_signed_in_user(upstream, method, path, body):
    assert client.request(method, path, json=body).status_code == 401
    assert client.request(method, path, json=body, headers=GUEST_HEADERS).status_code == 403
    assert not upstream.calls


@pytest.mark.parametrize("method", ["password", "oauth"])
def test_hard_delete_uses_live_identity_and_service_role(upstream, caplog, method):
    current = live(upstream)
    grants(upstream)
    mutation = upstream.delete(ADMIN).respond(200, json={"id": USER_ID})
    with caplog.at_level("INFO", logger="routers.account"):
        result = delete(headers(method=method), "  SUITE@SJSU.EDU ")
    assert result.status_code == 204 and not result.content
    assert current.calls.last.request.headers["authorization"] != "Bearer service-key-for-tests"
    assert mutation.calls.last.request.headers["authorization"] == "Bearer service-key-for-tests"
    assert json.loads(mutation.calls.last.request.content) == {"should_soft_delete": False}
    assert EMAIL not in caplog.text
    assert any(getattr(entry, "user_id", None) == USER_ID for entry in caplog.records)


@pytest.mark.parametrize("method,age", [
    ("password", 601), ("password", -60), ("token_refresh", 0), ("recovery", 0),
])
def test_refresh_or_invalid_amr_does_not_allow_deletion(upstream, method, age):
    live(upstream)
    response = delete(headers(method=method, age=age))
    assert response.status_code == 401 and response.json()["detail"] == "reauth_required"
    assert len(upstream.calls) == 1


def test_confirmation_checks_token_and_current_email(upstream):
    user = live(upstream, body={"id": USER_ID, "email": "updated@sjsu.edu"})
    assert delete(headers(), "").status_code == 400
    assert not user.called
    assert delete(headers()).status_code == 400
    assert len(upstream.calls) == 1


def test_grant_protection_bypasses_cache(upstream):
    live(upstream)
    auth._grant_cache[USER_ID] = (time.monotonic() + 60, frozenset())
    read = grants(upstream, [{"capability": "run_jobs", "expires_at": None}])
    assert delete(headers()).status_code == 409
    assert read.called and len(upstream.calls) == 2


def test_revoked_session_cannot_delete_existing_account(upstream):
    live(upstream, 403, {"error_code": "session_not_found"})
    upstream.get(ADMIN).respond(200, json={"id": USER_ID})
    assert delete(headers()).status_code == 401
    assert len(upstream.calls) == 2


def test_deleted_account_retry_and_proxy_404(upstream):
    live(upstream, 403, {"error_code": "user_not_found"})
    lookup = upstream.get(ADMIN)
    lookup.respond(404, json={"error_code": "user_not_found"})
    assert delete(headers()).status_code == 204
    lookup.respond(404, json={"message": "proxy routing error"})
    assert delete(headers()).status_code == 401


@pytest.mark.parametrize("is_gone", [True, False])
def test_admin_timeout_reconciles_the_exact_user(upstream, is_gone):
    live(upstream)
    grants(upstream)
    upstream.delete(ADMIN).mock(side_effect=httpx.ReadTimeout("private upstream body"))
    upstream.get(ADMIN).respond(
        404 if is_gone else 200, json={"error_code": "user_not_found"} if is_gone else {"id": USER_ID}
    )
    response = delete(headers())
    assert response.status_code == (204 if is_gone else 502)
    assert "private" not in response.text


def test_chat_purge_uses_verified_owner_and_keeps_the_operation_id(upstream):
    live(upstream)
    op = str(uuid4())
    rpc = upstream.post(REST + "/rpc/purge_chat_history").respond(
        200, json={"deleted_chat_count": 2, "completed_at": "2026-12-09T01:00:00Z"}
    )
    for _ in range(2):
        result = client.request("DELETE", "/api/account/chats", headers=headers(), json={"operation_id": op})
        assert result.status_code == 200 and result.json()["deleted_chat_count"] == 2
    assert [json.loads(call.request.content) for call in rpc.calls] == [
        {"p_user_id": USER_ID, "p_operation_id": op},
        {"p_user_id": USER_ID, "p_operation_id": op},
    ]


def test_export_paginates_and_scopes_joins(upstream, monkeypatch):
    live(upstream)
    monkeypatch.setattr(account_export, "PAGE_SIZE", 2)

    def table(request):
        name = request.url.path.rsplit("/", 1)[-1]
        params = request.url.params
        if name == "profiles":
            assert params["id"] == f"eq.{USER_ID}"
            return httpx.Response(200, json=[{"id": USER_ID}])
        if name == "messages":
            assert params["conversations.user_id"] == f"eq.{USER_ID}"
            assert "conversations!inner(user_id)" in params["select"]
            if params.get("id") == "gt.b":
                return httpx.Response(200, json=[{"id": "c", "content": "Café"}])
            if params.get("id") is None:
                return httpx.Response(200, json=[{"id": "a"}, {"id": "b"}])
        else:
            assert f"eq.{USER_ID}" in params.values()
            assert "*" not in params["select"]
        return httpx.Response(200, json=[])

    upstream.route(method="GET", path__regex=r"^/rest/v1/\w+$").mock(side_effect=table)
    result = client.get("/api/account/export", headers=headers())
    assert result.status_code == 200
    assert result.headers["cache-control"] == "private, no-store"
    assert result.content.endswith(b',"complete":true}\n')
    assert result.json()["messages"] == [{"id": "a"}, {"id": "b"}, {"id": "c", "content": "Café"}]
    assert result.json()["notes"] == []


def test_interrupted_export_has_no_completion_marker(upstream):
    live(upstream)
    upstream.get(REST + "/profiles").respond(200, json=[{"id": USER_ID}])
    upstream.get(REST + "/profile_audience_details").respond(500, json={"message": "private upstream body"})
    result = client.get("/api/account/export", headers=headers())
    assert not result.content.endswith(b',"complete":true}\n')
    assert b"private upstream body" not in result.content


def test_delete_cors_and_separate_rate_limit(upstream, monkeypatch):
    origin = main.allowed_origins[0]
    response = client.options("/api/account", headers={
        "Origin": origin, "Access-Control-Request-Method": "DELETE",
        "Access-Control-Request-Headers": "authorization,content-type",
    })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin

    monkeypatch.setenv("RATE_LIMIT_ENABLED", "true")
    ratelimit.clear_rate_limits()
    try:
        for _ in range(3):
            assert delete(headers(), "").status_code == 400
        result = delete(headers(), "")
        assert result.status_code == 429 and int(result.headers["Retry-After"]) > 0
    finally:
        ratelimit.clear_rate_limits()


def test_revoked_session_cannot_refresh_intern_jobs(upstream):
    live(upstream, 403, {"error_code": "session_not_found"})
    response = client.post("/api/intern-jobs/refresh", headers=headers())
    assert response.status_code == 401


def test_intern_jobs_status_uses_user_token_without_live_request(upstream):
    profile = role_profile(upstream)
    assert client.get("/api/intern-jobs/status", headers=headers()).status_code == 200
    assert client.get("/api/intern-jobs/status", headers=GUEST_HEADERS).status_code == 403
    assert len(upstream.calls) == profile.call_count == 1


def role_profile(mock, role="student", *, onboarded=True):
    rows = [] if role is None else [
        {"active_audience": role, "onboarded_at": "2026-01-01T00:00:00Z" if onboarded else None},
    ]
    return mock.get(REST + "/profiles").respond(200, json=rows)


@pytest.mark.parametrize("method,path,body,needs_live", [
    ("POST", "/api/resume/export", {"format": "tex", "name": "Test"}, True),
    ("POST", "/api/jobs/fit", {"title": "Test", "company": "Example", "resume_brief": "A sufficiently detailed resume."}, True),
    ("POST", "/api/jobs/description", {"url": "https://example.test/job"}, False),
    ("POST", "/api/intern-jobs/refresh", None, True),
    ("GET", "/api/intern-jobs/status", None, False),
])
@pytest.mark.parametrize("role,expected", [("student", 200), ("alumni", 200), ("faculty", 403), ("guest", 403)])
def test_feature_routes_by_role(upstream, monkeypatch, method, path, body, needs_live, role, expected):
    profile = role_profile(upstream, role)
    session = live(upstream)
    fit = AsyncMock(return_value={"summary": "Fixture"})
    description = AsyncMock(return_value={"description": "Fixture"})
    refresh = AsyncMock(return_value={})
    monkeypatch.setattr(jobs.job_fit, "analyze_fit", fit)
    monkeypatch.setattr(jobs.job_description, "get_description", description)
    monkeypatch.setattr(jobs, "refresh_intern_feed", refresh)
    for name in ("TASK", "STARTED_AT", "FINISHED_AT", "ERROR", "RESULT"):
        monkeypatch.setattr(jobs, f"_REFRESH_{name}", None)

    assert client.request(method, path, json=body).status_code == 401
    # The app role must come from the locked profile rather than claims.
    auth_headers = GUEST_HEADERS if role == "guest" else headers(active_audience="student")
    response = client.request(method, path, json=body, headers=auth_headers)
    assert response.status_code == expected
    assert session.call_count == int(needs_live and role != "guest")
    if role == "guest":
        assert not profile.called
    else:
        request = profile.calls.last.request
        assert request.headers["authorization"] == "Bearer service-key-for-tests"
        assert request.url.params["id"] == f"eq.{USER_ID}"
    if expected == 403:
        fit.assert_not_called()
        description.assert_not_called()
        refresh.assert_not_called()


@pytest.mark.parametrize("role,onboarded", [(None, False), ("unknown", True), ("student", False)])
def test_feature_access_requires_a_completed_known_profile(upstream, role, onboarded):
    role_profile(upstream, role, onboarded=onboarded)
    assert client.get("/api/intern-jobs/status", headers=headers()).status_code == 403


def test_feature_role_cache_refreshes_after_expiry(upstream):
    profile = role_profile(upstream)
    path = "/api/intern-jobs/status"
    assert client.get(path, headers=headers()).status_code == 200
    role_profile(upstream, "faculty")
    assert client.get(path, headers=headers()).status_code == 200
    assert profile.call_count == 1
    auth._role_cache[USER_ID] = (time.monotonic() - 1, "student")
    assert client.get(path, headers=headers()).status_code == 403


def test_feature_role_lookup_failure_is_unavailable_and_retried(upstream):
    profile = upstream.get(REST + "/profiles").mock(side_effect=[
        httpx.Response(503),
        httpx.Response(200, json=[{"active_audience": "student", "onboarded_at": "2026-01-01"}]),
    ])
    path = "/api/intern-jobs/status"
    assert client.get(path, headers=headers()).status_code == 503
    assert client.get(path, headers=headers()).status_code == 200
    assert profile.call_count == 2
