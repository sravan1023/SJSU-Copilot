import asyncio
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from audiences import roles_for_feature
from auth import require_capability, require_role
from ratelimit import rate_limited, rate_limited_scope
from services import job_description, job_fit
from services.account_auth import require_live_user
from services.intern_jobs_pipeline import execute_intern_jobs_pipeline
from services.intern_jobs_refresh import refresh as refresh_intern_feed
from services.job_fetcher import run_job_fetch_cycle

router = APIRouter(tags=["jobs"])

# Both endpoints drive write pipelines with the Supabase service role, so they
# are gated on a grant in public.admin_grants rather than on being signed in.
# A guest is refused with 403: they are authenticated but can never hold a
# grant, since grants are seeded by hand against an account. Note that until
# 20260917000200 is pushed to a project, admin_grants does not exist there and
# these fail closed with 503.
RUN_JOBS = Depends(require_capability("run_jobs"))
JOB_DESCRIPTION_LIMIT = Depends(rate_limited_scope("job_description"))
_JOB_ROLES = roles_for_feature("internAlerts")
JOB_BOARD_ROLE = Depends(require_role(*_JOB_ROLES))
LIVE_JOB_BOARD_ROLE = Depends(require_role(*_JOB_ROLES, principal_dependency=require_live_user))


class JobFetchRequest(BaseModel):
    role: str | None = None
    count: int | None = None
    experience_level: str | None = None


class JobFitRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    company: str = Field(min_length=1, max_length=120)
    location: str = Field(default="", max_length=160)
    tags: list[str] = Field(default_factory=list, max_length=8)
    resume_brief: str = Field(min_length=20, max_length=5000)


class JobDescriptionRequest(BaseModel):
    url: str = Field(min_length=8, max_length=2048)


@router.post("/jobs/description", dependencies=[JOB_DESCRIPTION_LIMIT, JOB_BOARD_ROLE])
async def job_description_for_url(req: JobDescriptionRequest):
    """Read one employer posting on demand; the board snapshot has no JDs."""
    url = req.url.strip()
    try:
        parsed = urlsplit(url)
        hostname = parsed.hostname
    except ValueError:
        hostname = None
    if not hostname or parsed.scheme not in ("http", "https") or parsed.netloc.lower() != hostname:
        raise HTTPException(status_code=422, detail="url must be an http(s) URL")
    result = await job_description.get_description(url)
    if result is None:
        raise HTTPException(status_code=404, detail="job description is unavailable")
    return result


@router.post("/jobs/fit", dependencies=[Depends(rate_limited), LIVE_JOB_BOARD_ROLE])
async def fit_job(req: JobFitRequest):
    """Small, on-demand fit read from the saved resume and role metadata."""
    result = await job_fit.analyze_fit(
        title=req.title,
        company=req.company,
        location=req.location,
        tags=req.tags,
        resume_brief=req.resume_brief,
    )
    if result is None:
        raise HTTPException(status_code=503, detail="AI fit analysis is unavailable right now")
    return {"fit": result}


@router.post("/jobs/fetch", dependencies=[RUN_JOBS])
async def fetch_jobs(req: JobFetchRequest = JobFetchRequest()):
    """
    Trigger a job fetch cycle. Fetches from the Cloudflare Worker (if
    JOB_FETCHER_API_URL is set) or directly from Supabase job_sources,
    then dedupes and persists to job_listings.
    """
    query = {}
    if req.role:
        query["role"] = req.role
    if req.count:
        query["count"] = req.count
    if req.experience_level:
        query["experienceLevel"] = req.experience_level

    result = await run_job_fetch_cycle(query or None)
    return result


@router.post("/intern-jobs/run", dependencies=[RUN_JOBS])
async def run_intern_jobs_pipeline():
    """
    Execute the intern jobs pipeline: pull top 100 jobs from Airtable,
    snapshot to jobs_snapshot, advance pipeline_state. Used by the
    Intern Jobs Alerts page "Fetch Now" button.
    """
    try:
        result = await execute_intern_jobs_pipeline()
        return {"ok": True, "result": result}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc) or "Unknown pipeline error")


# ── Live internship feed refresh ─────────────────────────────────────────────
#
# The board reads current rows from job_listings, so a refresh only needs to
# run the public job fetcher. It is deliberately not gated on run_jobs: a
# signed-in student can ask the board to check for new roles. A global cooldown
# and lock keep that from becoming an expensive endpoint: at most one fetch
# cycle runs at a time, and another starts no sooner than ten minutes after the
# last one finished.

_REFRESH_LOCK = asyncio.Lock()
_REFRESH_TASK: asyncio.Task | None = None
_REFRESH_STARTED_AT: str | None = None
_REFRESH_FINISHED_AT: str | None = None
_REFRESH_ERROR: str | None = None
_REFRESH_RESULT: dict | None = None
_REFRESH_COOLDOWN = timedelta(minutes=10)


def _now_iso() -> str:
    return datetime.now(tz=timezone.utc).isoformat()


async def _run_intern_refresh() -> None:
    global _REFRESH_FINISHED_AT, _REFRESH_ERROR, _REFRESH_RESULT

    try:
        _REFRESH_RESULT = await refresh_intern_feed()
        _REFRESH_ERROR = None
    except Exception as exc:  # noqa: BLE001 - surfaced through /status
        _REFRESH_ERROR = str(exc) or "job refresh failed"
    finally:
        _REFRESH_FINISHED_AT = _now_iso()


@router.post("/intern-jobs/refresh", dependencies=[LIVE_JOB_BOARD_ROLE])
async def refresh_intern_jobs():
    """Start a background check of public employer boards.

    Returns immediately; the client polls /intern-jobs/status and reloads the
    feed when the check finishes.
    """
    global _REFRESH_TASK, _REFRESH_STARTED_AT, _REFRESH_FINISHED_AT, _REFRESH_ERROR

    async with _REFRESH_LOCK:
        if _REFRESH_TASK and not _REFRESH_TASK.done():
            return {
                "started": False,
                "running": True,
                "startedAt": _REFRESH_STARTED_AT,
            }

        if _REFRESH_FINISHED_AT:
            try:
                finished = datetime.fromisoformat(_REFRESH_FINISHED_AT)
                next_at = finished + _REFRESH_COOLDOWN
                if datetime.now(tz=timezone.utc) < next_at:
                    return {
                        "started": False,
                        "running": False,
                        "finishedAt": _REFRESH_FINISHED_AT,
                        "nextAt": next_at.isoformat(),
                    }
            except ValueError:
                pass

        _REFRESH_STARTED_AT = _now_iso()
        _REFRESH_FINISHED_AT = None
        _REFRESH_ERROR = None
        _REFRESH_TASK = asyncio.create_task(_run_intern_refresh())
        return {"started": True, "running": True, "startedAt": _REFRESH_STARTED_AT}


@router.get("/intern-jobs/status", dependencies=[JOB_BOARD_ROLE])
async def intern_jobs_status():
    """Progress for the background refresh started by /intern-jobs/refresh."""
    return {
        "running": bool(_REFRESH_TASK and not _REFRESH_TASK.done()),
        "startedAt": _REFRESH_STARTED_AT,
        "finishedAt": _REFRESH_FINISHED_AT,
        "error": _REFRESH_ERROR,
        "result": _REFRESH_RESULT,
    }
