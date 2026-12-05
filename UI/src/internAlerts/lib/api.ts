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
 * Rishith's live jobs board, published as static JSON from GitHub Pages. This
 * is the primary feed; the Supabase table below remains a fallback if the
 * board is unreachable.
 */
const BOARD_JOBS_URL = 'https://rishith-s.github.io/jobs-board/jobs.json';
const BOARD_META_URL = 'https://rishith-s.github.io/jobs-board/meta.json';

interface BoardJobJson {
  company?: string;
  title?: string;
  location?: string | null;
  url?: string;
  entry_evidence?: string | null;
  profile_fit?: string | null;
  desc_label?: string | null;
  desc_conf?: number | null;
  first_seen?: string | null;
}

interface BoardMetaJson {
  generated_at?: string;
  listed?: number;
  companies?: number;
}

const remoteJobs = new Map<string, BoardJob>();

function boardJobType(title: string): string {
  return /intern|co-op|coop/i.test(title) ? 'internship' : 'new_grad';
}

function boardRemote(location: string): string | null {
  if (/remote/i.test(location)) return 'remote';
  if (/hybrid/i.test(location)) return 'hybrid';
  return null;
}

function toBoardJob(job: BoardJobJson, generatedAt: string): BoardJob | null {
  const title = String(job.title || '').trim();
  const company = String(job.company || '').trim();
  const url = String(job.url || '').trim();
  if (!title || !company || !url) return null;
  const location = String(job.location || '').trim();
  const tags = [job.profile_fit, job.entry_evidence, job.desc_label === 'ENTRY' ? 'Entry-level' : '']
    .filter((value): value is string => Boolean(value))
    .filter((value, index, all) => all.indexOf(value) === index);
  return {
    id: url,
    title,
    company,
    location: location || null,
    salary: null,
    remote_status: boardRemote(location),
    tags,
    experience_level: job.desc_label === 'ENTRY' ? 'Entry' : null,
    job_type: boardJobType(title),
    posted_date: job.first_seen || null,
    fetched_at: generatedAt,
    apply_url: url,
    source_name: "Rishith's Job Board",
  };
}

async function fetchBoardFeed(): Promise<JobsFeed> {
  const bust = `?v=${Date.now()}`;
  const [jobsResponse, metaResponse] = await Promise.all([
    fetch(`${BOARD_JOBS_URL}${bust}`, { cache: 'no-store' }),
    fetch(`${BOARD_META_URL}${bust}`, { cache: 'no-store' }),
  ]);
  if (!jobsResponse.ok) throw new Error(`Board feed unavailable (${jobsResponse.status})`);
  const rawJobs = (await jobsResponse.json()) as BoardJobJson[];
  const meta = metaResponse.ok ? ((await metaResponse.json()) as BoardMetaJson) : {};
  const generatedAt = meta.generated_at || new Date().toISOString();
  const jobs = rawJobs
    .map((job) => toBoardJob(job, generatedAt))
    .filter((job): job is BoardJob => Boolean(job));
  remoteJobs.clear();
  for (const job of jobs) remoteJobs.set(job.id, job);
  return {
    jobs,
    lastFetchedAt: generatedAt,
    total: meta.listed || jobs.length,
  };
}

/**
 * The feed is the current job_listings table, not a frozen snapshot. A row
 * stays in the feed only while the fetcher has seen it recently, so roles that
 * disappear from an employer's board age out instead of lingering forever.
 */
export async function fetchInternJobs(): Promise<JobsFeed> {
  try {
    return await fetchBoardFeed();
  } catch (boardError) {
    console.warn('Falling back to the database feed:', boardError);
  }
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
interface JobDescriptionResponse {
  description?: string;
}

/** On-demand backend fetch of the employer's page for a board role. */
async function fetchRemoteDescription(job: BoardJob): Promise<string | null> {
  try {
    const response = await fetch(`${API_BASE}/api/jobs/description`, {
      method: 'POST',
      headers: await authedJsonHeaders(),
      body: JSON.stringify({ url: job.apply_url }),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as JobDescriptionResponse;
    return typeof body.description === 'string' ? body.description : null;
  } catch {
    return null;
  }
}

async function remoteJobDetail(job: BoardJob): Promise<JobDetail> {
  return { ...job, description: await fetchRemoteDescription(job) };
}

export async function fetchJobDetail(id: string): Promise<JobDetail | null> {
  if (!id) return null;
  if (remoteJobs.has(id)) {
    return remoteJobDetail(remoteJobs.get(id)!);
  }
  if (remoteJobs.size === 0) {
    try {
      await fetchBoardFeed();
      if (remoteJobs.has(id)) return remoteJobDetail(remoteJobs.get(id)!);
    } catch {
      // Fall through to the database feed.
    }
  }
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
  const feed = await fetchBoardFeed();
  return {
    started: false,
    running: false,
    finishedAt: feed.lastFetchedAt,
  };
}

export async function fetchInternJobsStatus(): Promise<JobRefreshStatus> {
  const response = await fetch(`${BOARD_META_URL}?v=${Date.now()}`, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Board status unavailable (${response.status})`);
  }
  const meta = (await response.json()) as BoardMetaJson;
  return {
    running: false,
    startedAt: meta.generated_at || null,
    finishedAt: meta.generated_at || null,
    error: null,
    result: { fetched: meta.listed || 0, ranAt: meta.generated_at },
  };
}

export interface JobFitResult {
  verdict: string;
  strengths: string[];
  gaps: string[];
  next_step: string;
}

export interface JobFitInput {
  title: string;
  company: string;
  location: string;
  tags: string[];
  resume_brief: string;
}

/** On-demand AI fit read; the endpoint is account-only and rate-limited. */
export async function fetchJobFit(input: JobFitInput): Promise<JobFitResult> {
  const response = await fetch(`${API_BASE}/api/jobs/fit`, {
    method: 'POST',
    headers: await authedJsonHeaders(),
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    let detail = `AI fit request failed (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === 'string') detail = body.detail;
    } catch {
      // Keep the status-based message.
    }
    throw new Error(detail);
  }
  const body = (await response.json()) as { fit?: JobFitResult };
  if (
    !body.fit ||
    typeof body.fit.verdict !== 'string' ||
    !Array.isArray(body.fit.strengths) ||
    !Array.isArray(body.fit.gaps) ||
    typeof body.fit.next_step !== 'string'
  ) {
    throw new Error('AI fit returned an unexpected response');
  }
  return body.fit;
}
