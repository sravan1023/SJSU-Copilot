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
const FEED_LIMIT = 2000;
const PAGE_SIZE = 1000;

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
  const buildQuery = () =>
    internAlertsSupabase
      .from('job_listings')
      .select(FEED_SELECT, { count: 'exact' })
      .in('job_type', ['internship', 'new_grad'])
      .gte('fetched_at', cutoff)
      .order('posted_date', { ascending: false, nullsFirst: false })
      .order('fetched_at', { ascending: false })
      .order('id', { ascending: true });

  // PostgREST caps a response at the project's max-rows setting, so page
  // explicitly. The dashboard can hold 2k rows without descriptions.
  const rows: JobListing[] = [];
  let total = 0;
  for (let offset = 0; offset < FEED_LIMIT; offset += PAGE_SIZE) {
    const end = Math.min(offset + PAGE_SIZE - 1, FEED_LIMIT - 1);
    const { data, error, count } = await buildQuery()
      .range(offset, end)
      .returns<JobListing[]>();
    if (error) {
      throw new Error(`Failed to load roles: ${error.message}`);
    }
    if (offset === 0) total = count ?? 0;
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }

  const visible = rows.filter(
    (job) => job.title && job.company && job.apply_url && isRecentPosting(job),
  );
  const jobs: BoardJob[] = visible;
  const lastFetchedAt = visible.reduce<string | null>((latest, job) => {
    if (!job.fetched_at) return latest;
    return !latest || job.fetched_at > latest ? job.fetched_at : latest;
  }, null);

  return {
    jobs,
    lastFetchedAt,
    total: total || visible.length,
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
