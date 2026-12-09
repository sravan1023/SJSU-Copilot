import asyncio

import httpx
import pytest

from services import job_description
from services import job_description_sources as jd


@pytest.mark.parametrize(("posting", "expected"), [
    (
        "https://amazon.jobs/en/jobs/10610676/software-development-engineer?ref=board",
        jd.Posting("amazon", "https://www.amazon.jobs/en/jobs/10610676/software-development-engineer"),
    ),
    (
        "https://job-boards.greenhouse.io/demo/jobs/303",
        jd.Posting("greenhouse", "https://boards-api.greenhouse.io/v1/boards/demo/jobs/303"),
    ),
    (
        "https://jobs.eu.lever.co/demo/5b62c4fe-ca55-4200-ac63-56701b73c3cf/apply",
        jd.Posting("lever", "https://api.eu.lever.co/v0/postings/demo/5b62c4fe-ca55-4200-ac63-56701b73c3cf?mode=json"),
    ),
    ("https://www.amazon.jobs/en/internal", None),
    ("https://careers.example.test/postings/25", None),
    ("http://job-boards.greenhouse.io/demo/jobs/303", None),
])
def test_posting_lookup_targets(posting, expected):
    assert jd.posting_for(posting) == expected


def test_amazon_drawer_reads_responsibilities_and_qualifications(monkeypatch):
    monkeypatch.setattr(jd, "_cache", jd.OrderedDict())
    html = """
        <div class="section"><h2>Description</h2>
        <p>Company introduction.<br>Key job responsibilities<br>
        - Build test tools for production lines.<br>About the team<br>Company background.</p></div>
        <div class="section"><h2>Basic Qualifications</h2><p>Experience with Python.</p></div>
    """
    hits = []
    def transport(request):
        hits.append(str(request.url))
        return httpx.Response(200, text=html)

    url = "https://www.amazon.jobs/en/jobs/137/software-intern"
    async def lookup():
        async with httpx.AsyncClient(transport=httpx.MockTransport(transport)) as client:
            description = await jd.fetch_description(client, url)
            assert await jd.fetch_description(client, url + "?utm_source=feed") == description
            return description

    assert asyncio.run(lookup()) == "- Build test tools for production lines.\n\nBasic qualifications\nExperience with Python."
    assert hits == [url]


def test_greenhouse_returns_text_instead_of_html(monkeypatch):
    monkeypatch.setattr(jd, "_cache", jd.OrderedDict())
    def transport(_request):
        return httpx.Response(200, json={"content": "&lt;p&gt;Build reporting tools.&lt;/p&gt;&lt;p&gt;Write SQL queries.&lt;/p&gt;"})

    async def lookup():
        async with httpx.AsyncClient(transport=httpx.MockTransport(transport)) as client:
            return await jd.fetch_description(client, "https://boards.greenhouse.io/demo/jobs/443")

    assert asyncio.run(lookup()) == "Build reporting tools.\nWrite SQL queries."


def test_lever_uses_the_plain_description_body(monkeypatch):
    monkeypatch.setattr(jd, "_cache", jd.OrderedDict())

    def transport(_request):
        return httpx.Response(200, json={
            "descriptionPlain": "About the company.\nBuild test tooling for the device team.",
            "descriptionBodyPlain": "Build test tooling for the device team.",
        })

    async def lookup():
        async with httpx.AsyncClient(transport=httpx.MockTransport(transport)) as client:
            return await jd.fetch_description(client, "https://jobs.lever.co/demo/5b62c4fe-ca55-4200-ac63-56701b73c3cf")

    assert asyncio.run(lookup()) == "Build test tooling for the device team."


def test_missing_posting_keeps_the_drawer_fallback(monkeypatch):
    monkeypatch.setattr(jd, "_cache", jd.OrderedDict())
    def transport(_request):
        return httpx.Response(404)

    async def lookup():
        async with httpx.AsyncClient(transport=httpx.MockTransport(transport)) as client:
            return await jd.fetch_description(client, "https://boards.greenhouse.io/demo/jobs/404")

    assert asyncio.run(lookup()) is None


def test_job_description_uses_the_existing_crawler_for_other_employers(monkeypatch):
    monkeypatch.setattr(job_description, "_cache", {})
    description = (
        "Build reporting tools for the operations team, maintain weekly dashboards, "
        "and partner with analysts to investigate data quality issues in our warehouse."
    )

    async def fetch(url):
        html = '<script type="application/ld+json">' + (
            '{"@type":"JobPosting","description":"' + description + '"}'
        ) + '</script>'
        return url, html

    monkeypatch.setattr(job_description, "fetch_public_html", fetch)
    url = "https://careers.example.test/postings/25"
    result = asyncio.run(job_description.get_description(url))
    assert result["description"] == description
    assert result["source_url"] == url
