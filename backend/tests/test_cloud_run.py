from unittest.mock import AsyncMock, patch

import pytest
from starlette.requests import Request

from ratelimit import client_ip
from services import intern_jobs_refresh


@pytest.mark.parametrize(("enabled", "headers", "expected"), [
    ("false", ["198.51.100.2"], "127.0.0.1"),
    ("true", [], "127.0.0.1"),
    ("true", ["192.0.2.1, 198.51.100.2"], "198.51.100.2"),
    ("true", ["192.0.2.1", "2001:0db8::3"], "2001:db8::3"),
    ("true", ["198.51.100.2, invalid"], "127.0.0.1"),
    ("true", ["fe80::1%eth0"], "127.0.0.1"),
])
def test_client_ip(monkeypatch, enabled, headers, expected):
    monkeypatch.setenv("CLOUD_RUN_CLIENT_IP", enabled)
    request = Request({"type": "http", "client": ("127.0.0.1", 1111),
                       "headers": [(b"x-forwarded-for", item.encode()) for item in headers]})
    assert client_ip(request) == expected


def test_intern_refresh_cli(capsys):
    with patch("services.job_fetcher.run_job_fetch_cycle", new_callable=AsyncMock) as cycle:
        cycle.return_value = {"fetched": 2, "inserted": 0}
        intern_jobs_refresh.main()
        cycle.assert_awaited_once_with(
            {"role": "intern", "experienceLevel": "intern", "count": 100}, persist=True
        )
        assert '"fetched": 2' in capsys.readouterr().out
        cycle.return_value = {"fetched": 0, "inserted": 0}
        with pytest.raises(SystemExit, match="zero listings"):
            intern_jobs_refresh.main()
        cycle.side_effect = RuntimeError("refresh failed")
        with pytest.raises(RuntimeError, match="refresh failed"):
            intern_jobs_refresh.main()
