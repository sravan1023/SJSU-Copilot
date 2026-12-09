"""Evidence-bounded fit analysis for one job on the board.

The board snapshot has no job description, so this prompt uses only the role
metadata the feed actually carries plus the student's saved resume summary. It
is deliberately not a generic career-advice generator: every claim must point
back to a resume fact, and the model is told to name missing evidence rather
than invent it.
"""
from __future__ import annotations

import json
import logging
import re
from typing import Any

from services.llm import complete_json

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are an early-career job-fit analyst for San José State students.
You receive a candidate's resume summary and a job's title, company, location, and feed tags.
Return a compact JSON object with exactly these keys:
{
  "verdict": "one sentence, at most 35 words",
  "strengths": ["2 to 3 evidence-based points, each at most 18 words"],
  "gaps": ["1 to 2 honest, actionable gaps, each at most 18 words"],
  "next_step": "one concrete next action, at most 25 words"
}

Rules:
- Use only facts present in the candidate summary and the role metadata.
- Never invent employers, degrees, skills, projects, metrics, or experience.
- The role snapshot has no full job description. Do not claim to know requirements beyond the title, company, location and feed tags.
- If the evidence is thin, say what is missing instead of guessing.
- Address the candidate as "you"; do not call them "the candidate".
- Name the specific resume evidence behind each strength.
- Gaps must name resume evidence that is missing or thin. Do not mention the employer by name and do not speculate about its stack or internal needs.
- next_step must be an action before applying: revise a resume bullet, add a project detail, verify a requirement, or ask for one missing fact. Never tell the candidate to request an interview.
- Do not mention this schema, being an AI, or auto-applying.
- Return JSON only."""

MAX_BRIEF_CHARS = 5_000
MAX_TAGS = 8


def _text(value: Any, limit: int) -> str:
    if not isinstance(value, str):
        return ""
    return " ".join(value.split())[:limit].strip()


def _list(value: Any, *, limit: int, item_chars: int) -> list[str]:
    if isinstance(value, str):
        value = [value]
    if not isinstance(value, list):
        return []
    out: list[str] = []
    for item in value:
        text = _text(item, item_chars)
        if text and text not in out:
            out.append(text)
        if len(out) == limit:
            break
    return out


def parse_fit(raw: str | None) -> dict[str, Any] | None:
    """Parse and bound the model's JSON; malformed output is a failed feature."""
    if not raw:
        return None
    fenced = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip(), flags=re.IGNORECASE)
    start, end = fenced.find("{"), fenced.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        data = json.loads(fenced[start : end + 1])
    except (ValueError, TypeError):
        return None
    if not isinstance(data, dict):
        return None

    verdict = _text(data.get("verdict"), 240)
    strengths = _list(data.get("strengths"), limit=3, item_chars=160)
    gaps = _list(data.get("gaps"), limit=2, item_chars=160)
    next_step = _text(data.get("next_step"), 200)
    if not verdict or not strengths or not next_step:
        return None
    return {
        "verdict": verdict,
        "strengths": strengths,
        "gaps": gaps,
        "next_step": next_step,
    }


def build_user_prompt(
    *,
    title: str,
    company: str,
    location: str,
    tags: list[str],
    resume_brief: str,
) -> str:
    clean_tags = [tag.strip() for tag in tags[:MAX_TAGS] if tag.strip()]
    return f"""Role
- Title: {title.strip()}
- Company: {company.strip()}
- Location: {location.strip() or "Not listed"}
- Feed tags: {", ".join(clean_tags) or "None"}

Candidate resume summary
{resume_brief.strip()[:MAX_BRIEF_CHARS]}

Write the fit read now. Be specific, concise, and honest about missing evidence."""


async def analyze_fit(
    *,
    title: str,
    company: str,
    location: str,
    tags: list[str],
    resume_brief: str,
) -> dict[str, Any] | None:
    if not title.strip() or not company.strip() or not resume_brief.strip():
        return None
    raw = await complete_json(
        SYSTEM_PROMPT,
        build_user_prompt(
            title=title,
            company=company,
            location=location,
            tags=tags,
            resume_brief=resume_brief,
        ),
        model="fast",
        max_tokens=420,
        temperature=0.2,
    )
    result = parse_fit(raw)
    if result is None:
        logger.info("job fit response was not usable")
    return result
