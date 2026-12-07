"""Fetch and extract a public job description from its employer posting.

The board JSON intentionally stays small and has no descriptions. When a
student opens a role, this module fetches that one employer page, prefers the
schema.org JobPosting payload, falls back to common ATS containers, and caches
the plain text for a few hours.

Security: fetching goes through `services.web_search.fetch_public_html`, which
reuses the crawler's DNS/private-IP checks and manually re-validates every
redirect hop. The endpoint never accepts a file path or a non-HTTP scheme.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlsplit, urlunsplit

from bs4 import BeautifulSoup

from runtime import get_crawl_client, run_blocking
from services import job_description_sources
from services.web_search import fetch_public_html

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 6 * 60 * 60
CACHE_MAX_ENTRIES = 64
MAX_DESCRIPTION_CHARS = 9_000
MIN_DESCRIPTION_CHARS = 120

# Ordered from the most specific ATS/job container to broad page fallbacks.
SELECTORS = (
    '[data-automation-id="jobPostingDescription"]',
    '[data-automation-id="jobDescription"]',
    '[data-testid="job-description"]',
    '[data-testid="jobDescription"]',
    '#job-detail-body',
    '.job-detail-body',
    '#job-details',
    '.job-details',
    '#job-description-container',
    '[class*="job-detail"]',
    '#job-description',
    '#jobDescription',
    '.job-description',
    '.jobDescription',
    '[class*="job-description"]',
    '[class*="jobDescription"]',
    '[class*="job_description"]',
    '.posting-page',
    '.job-post',
    '.posting',
    '[role="main"]',
    'main',
    'article',
)

_cache: dict[str, tuple[float, dict[str, Any] | None]] = {}
_lock = asyncio.Lock()


def _clean_text(raw: str) -> str:
    text = raw.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t\f\v]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _node_text(node: BeautifulSoup) -> str:
    for tag in node(["script", "style", "noscript", "svg", "form", "nav", "footer", "header"]):
        tag.decompose()
    return _clean_text(node.get_text(separator="\n", strip=True))


def _hydration_description(html: str) -> str | None:
    """Read job descriptions embedded in framework hydration payloads.

    Apple's jobs site puts the role inside `__staticRouterHydrationData`;
    Next.js sites use `__NEXT_DATA__`. Both render client-side, so the visible
    HTML can be an empty shell even when the posting is present.
    """
    payloads: list[Any] = []
    next_match = re.search(
        r'<script[^>]+id="__NEXT_DATA__"[^>]*>(.*?)</script>',
        html,
        re.DOTALL | re.IGNORECASE,
    )
    if next_match:
        try:
            payloads.append(json.loads(next_match.group(1)))
        except (ValueError, TypeError):
            pass
    apple_match = re.search(
        r'window\.__staticRouterHydrationData\s*=\s*JSON\.parse\("(.*?)"\)\s*;',
        html,
        re.DOTALL,
    )
    if apple_match:
        raw = apple_match.group(1)
        try:
            payloads.append(json.loads(json.loads(f'"{raw}"')))
        except (ValueError, TypeError):
            pass

    candidates: list[str] = []

    def compose_job(value: dict[str, Any]) -> str:
        parts: list[str] = []
        for key in (
            'jobSummary',
            'description',
            'responsibilities',
            'minimumQualifications',
            'preferredQualifications',
            'qualifications',
            'requirements',
        ):
            field = value.get(key)
            if isinstance(field, str) and field.strip():
                parts.append(_node_text(BeautifulSoup(field, 'html.parser')))
        return _clean_text('\n\n'.join(parts))

    def walk(value: Any) -> None:
        if isinstance(value, dict):
            if 'postingTitle' in value or 'jobNumber' in value:
                composed = compose_job(value)
                if len(composed) >= MIN_DESCRIPTION_CHARS:
                    candidates.append(composed)
            for key, child in value.items():
                lowered = str(key).lower()
                if (
                    isinstance(child, str)
                    and lowered
                    in {
                        'description',
                        'jobdescription',
                        'job_description',
                        'postingdescription',
                        'posting_description',
                    }
                    and len(child) >= MIN_DESCRIPTION_CHARS
                ):
                    candidates.append(_node_text(BeautifulSoup(child, 'html.parser')))
                walk(child)
        elif isinstance(value, list):
            for child in value:
                walk(child)

    for payload in payloads:
        walk(payload)
    if not candidates:
        return None
    return max(candidates, key=len)


def _json_ld_description(html: str) -> str | None:
    soup = BeautifulSoup(html, "html.parser")
    for script in soup.find_all("script", attrs={"type": "application/ld+json"}):
        raw = script.string or script.get_text() or ""
        if not raw.strip():
            continue
        try:
            payload = json.loads(raw)
        except (ValueError, TypeError):
            continue
        items: list[Any] = []
        if isinstance(payload, list):
            items.extend(payload)
        elif isinstance(payload, dict):
            graph = payload.get("@graph")
            if isinstance(graph, list):
                items.extend(graph)
            items.append(payload)
        for item in items:
            if not isinstance(item, dict):
                continue
            kind = item.get("@type")
            kinds = kind if isinstance(kind, list) else [kind]
            if not any(str(value).lower() == "jobposting" for value in kinds):
                continue
            parts = [
                item.get("description"),
                item.get("responsibilities"),
                item.get("qualifications"),
                item.get("skills"),
                item.get("jobBenefits"),
            ]
            blocks: list[str] = []
            for part in parts:
                if isinstance(part, str) and part.strip():
                    blocks.append(_node_text(BeautifulSoup(part, "html.parser")))
                elif isinstance(part, list):
                    blocks.extend(str(value) for value in part if isinstance(value, str))
            text = _clean_text("\n\n".join(blocks))
            if len(text) >= MIN_DESCRIPTION_CHARS:
                return text
    return None


def _selector_description(html: str) -> str | None:
    soup = BeautifulSoup(html, "html.parser")
    best = ""
    for selector in SELECTORS:
        for node in soup.select(selector):
            text = _node_text(node)
            if len(text) > len(best):
                best = text
    return best if len(best) >= MIN_DESCRIPTION_CHARS else None


def _body_fallback(html: str) -> str | None:
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "noscript", "svg", "nav", "footer", "header", "form", "aside"]):
        tag.decompose()
    text = _clean_text(soup.get_text(separator="\n", strip=True))
    # Drop obvious chrome so a failed selector does not return the whole site.
    lines = [
        line
        for line in text.splitlines()
        if line.strip()
        and not re.fullmatch(
            r"(apply now|apply|share|back to jobs|home|careers|search jobs|cookie settings|privacy policy|terms)",
            line.strip(),
            re.IGNORECASE,
        )
    ]
    text = _clean_text("\n".join(lines))
    return text if len(text) >= MIN_DESCRIPTION_CHARS else None


def extract_description(html: str) -> str | None:
    """Best-effort plain-text description from one employer job page."""
    if not html:
        return None
    text = (
        _json_ld_description(html)
        or _hydration_description(html)
        or _selector_description(html)
        or _body_fallback(html)
    )
    if not text:
        return None
    if len(text) > MAX_DESCRIPTION_CHARS:
        text = text[:MAX_DESCRIPTION_CHARS].rsplit(" ", 1)[0] + "…"
    return text


def _cache_key(url: str) -> str:
    parts = urlsplit(url.strip())
    # Fragments never select a different posting; queries sometimes do (gh_jid).
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), parts.path, parts.query, ""))


async def get_description(url: str) -> dict[str, Any] | None:
    """Fetch one description, with a small in-process TTL cache."""
    if job_description_sources.posting_for(url):
        client = get_crawl_client()
        if client is None:
            return None
        text = await job_description_sources.fetch_description(client, url)
        if not text:
            return None
        return {
            "description": text,
            "source_url": url,
            "fetched_at": datetime.now(tz=timezone.utc).isoformat(),
        }

    key = _cache_key(url)
    now = time.monotonic()
    async with _lock:
        hit = _cache.get(key)
        if hit and hit[0] > now:
            return hit[1]

    payload = None
    try:
        async with asyncio.timeout(job_description_sources.FETCH_TIMEOUT):
            fetched = await fetch_public_html(key)
            if fetched:
                final_url, html = fetched
                text = await run_blocking(extract_description, html)
                if text:
                    payload = {
                        "description": text,
                        "source_url": final_url,
                        "fetched_at": datetime.now(tz=timezone.utc).isoformat(),
                    }
                else:
                    logger.info("job description could not be extracted", extra={"host": urlsplit(final_url).netloc})
    except TimeoutError:
        pass

    async with _lock:
        _cache[key] = (now + (CACHE_TTL_SECONDS if payload else 5 * 60), payload)
        if len(_cache) > CACHE_MAX_ENTRIES:
            oldest = min(_cache, key=lambda entry: _cache[entry][0])
            _cache.pop(oldest, None)
    return payload


def clear_cache() -> None:
    _cache.clear()
