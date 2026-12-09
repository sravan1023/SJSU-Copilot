"""Refresh the Supabase fallback for the Job Board. Run as python -m services.intern_jobs_refresh."""
import asyncio
import json


async def refresh() -> dict:
    from services.job_fetcher import run_job_fetch_cycle

    return await run_job_fetch_cycle(
        {"role": "intern", "experienceLevel": "intern", "count": 100}, persist=True
    )


def main() -> None:
    from dotenv import load_dotenv

    load_dotenv()
    result = asyncio.run(refresh())
    print(json.dumps(result))
    if result["fetched"] == 0:
        raise SystemExit("Intern-jobs refresh fetched zero listings.")


if __name__ == "__main__":
    main()
