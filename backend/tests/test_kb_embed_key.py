"""Which environment variable the embedding key comes from."""

import pytest

from kb import embed


@pytest.fixture(autouse=True)
def _clear_keys(monkeypatch):
    monkeypatch.delenv("GOOGLE_EMBEDDING_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)


def test_embedding_key_is_preferred(monkeypatch):
    monkeypatch.setenv("GOOGLE_EMBEDDING_KEY", "embed-key")
    monkeypatch.setenv("GOOGLE_API_KEY", "cloud-key")
    assert embed.api_key() == "embed-key"


def test_old_name_is_the_fallback(monkeypatch):
    monkeypatch.setenv("GOOGLE_API_KEY", "cloud-key")
    assert embed.api_key() == "cloud-key"


def test_blank_embedding_key_falls_through(monkeypatch):
    monkeypatch.setenv("GOOGLE_EMBEDDING_KEY", "   ")
    monkeypatch.setenv("GOOGLE_API_KEY", "cloud-key")
    assert embed.api_key() == "cloud-key"


def test_no_key_means_unavailable():
    assert embed.api_key() == ""
    assert embed.available() is False
