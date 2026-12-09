"""Authenticated resume export.

The browser sends structured resume fields, never LaTeX. The server builds
Jake's Resume from escaped values, then either returns the .tex source or
compiles it with tectonic. Guest sessions cannot call this endpoint.
"""

from __future__ import annotations

import asyncio
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from audiences import roles_for_feature
from auth import require_role
from services.account_auth import require_live_user
from services.resume_latex import (
    LatexCompileError,
    LatexUnavailable,
    build_jake_tex,
    compile_pdf,
)

router = APIRouter(tags=["resume"])
RESUME_ROLE = Depends(require_role(*roles_for_feature("resume"), principal_dependency=require_live_user))

# Tectonic runs a TeX engine and may need to fetch packages on its first run.
# One compile at a time keeps that from becoming a CPU/memory pile-up.
_compile_lock = asyncio.Semaphore(1)


class EducationEntry(BaseModel):
    institution: str = ""
    location: str = ""
    degree: str = ""
    dates: str = ""
    details: list[str] = Field(default_factory=list)


class ExperienceEntry(BaseModel):
    company: str = ""
    role: str = ""
    location: str = ""
    dates: str = ""
    bullets: list[str] = Field(default_factory=list)


class ProjectLink(BaseModel):
    label: str = ""
    url: str = ""


class ProjectEntry(BaseModel):
    name: str = ""
    context: str = ""
    dates: str = ""
    links: list[ProjectLink] = Field(default_factory=list)
    bullets: list[str] = Field(default_factory=list)


class PublicationEntry(BaseModel):
    text: str = ""
    links: list[ProjectLink] = Field(default_factory=list)


class AwardEntry(BaseModel):
    title: str = ""
    org: str = ""
    year: str = ""


class SkillEntry(BaseModel):
    category: str = ""
    items: str = ""


class ExtraSection(BaseModel):
    heading: str = ""
    items: list[str] = Field(default_factory=list)


class ResumeExportRequest(BaseModel):
    format: Literal["pdf", "tex"] = "pdf"
    name: str = ""
    location: str = ""
    availability: str = ""
    phone: str = ""
    email: str = ""
    linkedin: str = ""
    github: str = ""
    portfolio: str = ""
    portfolio_label: str = ""
    summary: str = ""
    education: list[EducationEntry] = Field(default_factory=list)
    experience: list[ExperienceEntry] = Field(default_factory=list)
    projects: list[ProjectEntry] = Field(default_factory=list)
    publications: list[PublicationEntry] = Field(default_factory=list)
    leadership: list[ExperienceEntry] = Field(default_factory=list)
    volunteer: list[ExperienceEntry] = Field(default_factory=list)
    awards: list[AwardEntry] = Field(default_factory=list)
    interests: str = ""
    skills: list[SkillEntry] = Field(default_factory=list)
    extra_sections: list[ExtraSection] = Field(default_factory=list)


@router.post("/resume/export", dependencies=[RESUME_ROLE])
async def export_resume(payload: ResumeExportRequest):
    data = payload.model_dump(exclude={"format"})
    tex = build_jake_tex(data)
    if len(tex) > 250_000:
        raise HTTPException(status_code=413, detail="resume export is too large")

    if payload.format == "tex":
        return Response(
            content=tex,
            media_type="application/x-tex; charset=utf-8",
            headers={
                "Content-Disposition": 'attachment; filename="jakes-resume.tex"',
            },
        )

    async with _compile_lock:
        try:
            pdf = await asyncio.to_thread(compile_pdf, tex)
        except LatexUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except LatexCompileError as exc:
            raise HTTPException(
                status_code=503,
                detail=f"LaTeX compile failed: {str(exc)[:600]}",
            ) from exc

    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="jakes-resume.pdf"'},
    )
