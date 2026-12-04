export interface JobListing {
  id: string;
  title: string;
  company: string;
  location: string | null;
  salary: string | null;
  remote_status: string | null;
  tags: string[] | null;
  experience_level: string | null;
  job_type: string | null;
  posted_date: string | null;
  fetched_at: string;
  apply_url: string;
  source_name: string | null;
}

/** A listing plus the small amount of feed state the UI adds. */
export type BoardJob = JobListing;

export interface JobDetail extends JobListing {
  description: string | null;
}

export interface JobsFeed {
  jobs: BoardJob[];
  lastFetchedAt: string | null;
  total: number;
}

export interface JobRefreshStatus {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  result?: {
    fetched?: number;
    inserted?: number;
    ranAt?: string;
  } | null;
}
