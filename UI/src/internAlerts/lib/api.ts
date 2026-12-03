import { authedJsonHeaders } from '../../services/authToken';
import { internAlertsSupabase } from './supabase';
import type {
  BoardJob,
  JobDetail,
  JobListing,
  JobRefreshStatus,
  JobsFeed,
} from '../types/jobs';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';
const FRESH_DAYS = 14;
const MAX_POSTING_AGE_DAYS = 730;
const FEED_LIMIT = 500;

const FEED_SELECT = [
  'id',
  'title',
  'company',
  'location',
  'salary',
  'remote_status',
  'tags',
  'experience_level',
  'job_type',
  'posted_date',
  'fetched_at',
  'apply_url',
  'source_name',
].join(',');

function isRecentPosting(job: JobListing): boolean {
  if (!job.posted_date) return true;
  const posted = Date.parse(job.posted_date);
  if (Number.isNaN(posted)) return true;
  return Date.now() - posted <= MAX_POSTING_AGE_DAYS * 86_400_000;
}

/**
 * The feed is the current job_listings table, not a frozen snapshot. A row
 * stays in the feed only while the fetcher has seen it recently, so roles that
 * disappear from an employer's board age out instead of lingering forever.
 */
export async function fetchInternJobs(): Promise<JobsFeed> {
  const cutoff = new Date(Date.now() - FRESH_DAYS * 86_400_000).toISOString();
  const { data, error, count } = await internAlertsSupabase
    .from('job_listings')
    .select(FEED_SELECT, { count: 'exact' })
    .in('job_type', ['internship', 'new_grad'])
    .gte('fetched_at', cutoff)
    .order('posted_date', { ascending: false, nullsFirst: false })
    .order('fetched_at', { ascending: false })
    .limit(FEED_LIMIT)
    .returns<JobListing[]>();

  if (error) {
    throw new Error(`Failed to load roles: ${error.message}`);
  }

  const rows = (data ?? []).filter(
    (job) => job.title && job.company && job.apply_url && isRecentPosting(job),
  );
  const jobs: BoardJob[] = rows;
  const lastFetchedAt = rows.reduce<string | null>((latest, job) => {
    if (!job.fetched_at) return latest;
    return !latest || job.fetched_at > latest ? job.fetched_at : latest;
  }, null);

  return {
    jobs,
    lastFetchedAt,
    total: count ?? rows.length,
  };
}

/** Descriptions are fetched one at a time so the feed stays small. */
export async function fetchJobDetail(id: string): Promise<JobDetail | null> {
  if (!id) return null;
  const { data, error } = await internAlertsSupabase
    .from('job_listings')
    .select(`${FEED_SELECT},description`)
    .eq('id', id)
    .maybeSingle<JobDetail>();

  if (error) {
    throw new Error(`Failed to fetch role details: ${error.message}`);
  }
  return data ?? null;
}

export interface RefreshStart {
  started: boolean;
  running: boolean;
  startedAt?: string | null;
  finishedAt?: string | null;
  nextAt?: string | null;
}

export async function requestInternJobsRefresh(): Promise<RefreshStart> {
  const response = await fetch(`${API_BASE}/api/intern-jobs/refresh`, {
    method: 'POST',
    headers: await authedJsonHeaders(),
  });
  if (!response.ok) {
    throw new Error(`Job refresh unavailable (${response.status})`);
  }
  return response.json() as Promise<RefreshStart>;
}

export async function fetchInternJobsStatus(): Promise<JobRefreshStatus> {
  const response = await fetch(`${API_BASE}/api/intern-jobs/status`, {
    headers: await authedJsonHeaders(),
  });
  if (!response.ok) {
    throw new Error(`Job refresh status unavailable (${response.status})`);
  }
  return response.json() as Promise<JobRefreshStatus>;
}
