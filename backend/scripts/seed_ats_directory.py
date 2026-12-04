#!/usr/bin/env python3
"""Seed public ATS boards from the open storesignalhq/ats-job-boards directory.

The fetcher already discovers boards from company names it sees, but that grows
slowly. This one-time seed imports the largest verified Greenhouse/Lever/Ashby
boards so the feed has broad coverage from the first refresh.

Source: https://github.com/storesignalhq/ats-job-boards (boards.csv, verified
2026-11-16). No credentials or private data are involved; every row is a public
job-board API endpoint.

Usage:
    python scripts/seed_ats_directory.py --limit 2000
    python scripts/seed_ats_directory.py --limit 2000 --dry-run
"""

from __future__ import annotations

import argparse
import csv
import io
import os
from datetime import datetime, timezone

import httpx
from dotenv import load_dotenv

load_dotenv()

CSV_URL = "https://raw.githubusercontent.com/storesignalhq/ats-job-boards/main/boards.csv"
SUPPORTED_ATS = {"greenhouse", "lever", "ashby"}
BATCH_SIZE = 250


def load_rows(
    csv_url: str,
    limit: int,
    ats_filter: str | None = None,
    min_jobs: int = 0,
    max_jobs: int | None = None,
) -> list[dict]:
    response = httpx.get(csv_url, follow_redirects=True, timeout=60.0)
    response.raise_for_status()
    reader = csv.DictReader(io.StringIO(response.text))

    def open_jobs(row: dict) -> int:
        try:
            return int(float(row.get("open_jobs") or 0))
        except ValueError:
            return 0

    rows = []
    for row in reader:
        ats = (row.get("ats") or "").lower()
        if ats not in SUPPORTED_ATS:
            continue
        if ats_filter and ats != ats_filter:
            continue
        count = open_jobs(row)
        if count < min_jobs or (max_jobs is not None and count > max_jobs):
            continue
        rows.append(row)

    rows.sort(key=open_jobs, reverse=True)

    seen: set[tuple[str, str]] = set()
    selected: list[dict] = []
    for row in rows:
        ats = (row.get("ats") or "").lower()
        slug = (row.get("slug") or "").strip()
        if not slug or (ats, slug) in seen:
            continue
        seen.add((ats, slug))
        selected.append(row)
        if len(selected) >= limit:
            break
    return selected


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=2000, help="boards to seed")
    parser.add_argument("--ats", choices=sorted(SUPPORTED_ATS), help="only this ATS")
    parser.add_argument("--min-jobs", type=int, default=0)
    parser.add_argument("--max-jobs", type=int)
    parser.add_argument("--csv-url", default=CSV_URL)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_KEY", "")
    if not args.dry_run and (not supabase_url or not service_key):
        raise SystemExit("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set.")

    rows = load_rows(
        args.csv_url,
        args.limit,
        ats_filter=args.ats,
        min_jobs=args.min_jobs,
        max_jobs=args.max_jobs,
    )
    print(f"selected {len(rows)} boards across {', '.join(sorted(SUPPORTED_ATS))}")
    for row in rows[:5]:
        print(f"  {row['ats']:10} {row['slug']:25} {row.get('company_name') or ''}")

    payload = [
        {
            "slug": (row.get("slug") or "").strip(),
            "ats": (row.get("ats") or "").lower(),
            "display_name": (row.get("company_name") or row.get("slug") or "").strip(),
            "found": True,
            "enabled": True,
            "last_probed_at": datetime.now(tz=timezone.utc).isoformat(),
        }
        for row in rows
    ]

    if args.dry_run:
        print("dry run: no rows written")
        return

    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    written = 0
    with httpx.Client(timeout=30.0) as client:
        for start in range(0, len(payload), BATCH_SIZE):
            batch = payload[start : start + BATCH_SIZE]
            response = client.post(
                f"{supabase_url}/rest/v1/ats_registry",
                params={"on_conflict": "slug,ats"},
                json=batch,
                headers=headers,
            )
            response.raise_for_status()
            written += len(batch)
            print(f"upserted {written}/{len(payload)}")

    print(f"done: {written} boards written")


if __name__ == "__main__":
    main()
