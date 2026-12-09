"""Read job descriptions from public, supported posting sources on demand."""

import asyncio
from collections import OrderedDict
from dataclasses import dataclass
from html import unescape
import json
import re
from time import monotonic
from urllib.parse import urlsplit

from bs4 import BeautifulSoup
import httpx

from runtime import run_blocking

MAX_BYTES = 512 * 1024
MAX_DESCRIPTION = 4600
FETCH_TIMEOUT = 4.0
CACHE_SIZE = 256

_AMAZON = re.compile(r"/(?:en/)?jobs/(\d{1,12})/([a-zA-Z0-9-]{1,240})/?")
_GREENHOUSE = re.compile(r"/([a-zA-Z0-9_-]{1,80})/jobs/(\d{1,16})/?")
_LEVER = re.compile(r"/([a-zA-Z0-9_-]{1,80})/([a-fA-F0-9-]{36})(?:/apply)?/?")
_SECTION_BREAK = re.compile(r"^(?:a day in the life|about the team|basic qualifications|preferred qualifications)\b", re.I)

_cache: OrderedDict[str, tuple[float, str | None]] = OrderedDict()
_slots = asyncio.Semaphore(4)


@dataclass(frozen=True)
class Posting:
    provider: str
    url: str


def posting_for(raw_url: str) -> Posting | None:
    """Build every requested URL from an exact host and known posting identifiers."""
    try:
        parsed = urlsplit(raw_url)
        host = parsed.hostname
    except ValueError:
        return None
    if parsed.scheme != "https" or not host or parsed.netloc.lower() != host:
        return None
    if host in {"amazon.jobs", "www.amazon.jobs"} and (match := _AMAZON.fullmatch(parsed.path)):
        number, slug = match.groups()
        return Posting("amazon", f"https://www.amazon.jobs/en/jobs/{number}/{slug}")
    if host in {"boards.greenhouse.io", "job-boards.greenhouse.io"} and (match := _GREENHOUSE.fullmatch(parsed.path)):
        board, number = match.groups()
        return Posting("greenhouse", f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs/{number}")
    if host in {"jobs.lever.co", "jobs.eu.lever.co"} and (match := _LEVER.fullmatch(parsed.path)):
        board, number = match.groups()
        api = "api.eu.lever.co" if host == "jobs.eu.lever.co" else "api.lever.co"
        return Posting("lever", f"https://{api}/v0/postings/{board}/{number}?mode=json")
    return None


def _text(node) -> str:
    for part in node.find_all(["script", "style", "noscript"]):
        part.decompose()
    for part in node.find_all("br"):
        part.replace_with("\n")
    for part in node.find_all(["p", "li", "div", "h2", "h3", "h4"]):
        part.append("\n")
    lines = node.get_text().splitlines()
    return "\n".join(line for raw in lines if (line := " ".join(raw.split())))


def _amazon_description(raw: str) -> str:
    soup = BeautifulSoup(raw, "html.parser")
    sections = {}
    for heading in soup.select(".section > h2"):
        name = heading.get_text(" ", strip=True).casefold()
        if name in {"description", "basic qualifications"}:
            sections[name] = "\n".join(_text(node) for node in heading.find_next_siblings())
    description = sections.get("description", "")
    # Put the work itself above the company introduction if Amazon lists it separately.
    responsibilities = re.search(r"key job responsibilities\s*:?\s*", description, re.I)
    if responsibilities:
        lines = []
        for line in description[responsibilities.end():].splitlines():
            if _SECTION_BREAK.match(line):
                break
            lines.append(line)
        if lines:
            description = "\n".join(lines)
    qualifications = sections.get("basic qualifications")
    return "\n\n".join(part for part in (description, "Basic qualifications\n" + qualifications if qualifications else "") if part)


def _description(posting: Posting, raw: str) -> str | None:
    if posting.provider == "amazon":
        result = _amazon_description(raw)
    else:
        try:
            payload = json.loads(raw)
        except ValueError:
            return None
        if not isinstance(payload, dict):
            return None
        if posting.provider == "greenhouse":
            html = payload.get("content")
            result = _text(BeautifulSoup(unescape(html), "html.parser")) if isinstance(html, str) else ""
        else:
            plain = payload.get("descriptionBodyPlain") or payload.get("descriptionPlain")
            result = plain.strip() if isinstance(plain, str) else ""
    return result[:MAX_DESCRIPTION].strip() or None


async def fetch_description(client: httpx.AsyncClient, raw_url: str) -> str | None:
    posting = posting_for(raw_url)
    if not posting:
        return None
    cached = _cache.get(posting.url)
    if cached and cached[0] > monotonic():
        _cache.move_to_end(posting.url)
        return cached[1]

    result = None
    try:
        async with asyncio.timeout(FETCH_TIMEOUT), _slots:
            async with client.stream("GET", posting.url, follow_redirects=False, timeout=FETCH_TIMEOUT) as response:
                if response.status_code == 200:
                    data = bytearray()
                    async for chunk in response.aiter_bytes(chunk_size=16384):
                        data.extend(chunk)
                        if len(data) > MAX_BYTES:
                            break
                    if len(data) <= MAX_BYTES:
                        result = await run_blocking(_description, posting, data.decode(response.encoding or "utf-8", errors="replace"))
    except (httpx.HTTPError, TimeoutError, LookupError):
        pass
    _cache[posting.url] = (monotonic() + (1800 if result else 120), result)
    _cache.move_to_end(posting.url)
    while len(_cache) > CACHE_SIZE:
        _cache.popitem(last=False)
    return result
