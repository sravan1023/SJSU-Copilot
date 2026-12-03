import { internAlertsSupabase } from './supabase';
import type { DashboardPayload, JobDetail, PipelineRun, PipelineState, SnapshotJob } from '../types/pipeline';

const PIPELINE_KEY = 'intern_jobs_alert';

export async function fetchInternJobsDashboard(): Promise<DashboardPayload> {
  const [{ data: latestRun, error: latestRunError }, { data: state, error: stateError }] = await Promise.all([
    internAlertsSupabase
      .from('pipeline_runs')
      .select('*')
      .eq('pipeline_key', PIPELINE_KEY)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle<PipelineRun>(),
    internAlertsSupabase
      .from('pipeline_state')
      .select('*')
      .eq('pipeline_key', PIPELINE_KEY)
      .maybeSingle<PipelineState>(),
  ]);

  if (latestRunError) {
    throw new Error(`Failed to fetch latest run: ${latestRunError.message}`);
  }

  if (stateError) {
    throw new Error(`Failed to fetch pipeline state: ${stateError.message}`);
  }

  if (!latestRun) {
    return {
      latestRun: null,
      jobs: [],
      state: state ?? null,
    };
  }

  const { data: jobs, error: jobsError } = await internAlertsSupabase
    .from('jobs_snapshot')
    .select('*')
    .eq('run_id', latestRun.id)
    .order('rank_position', { ascending: true })
    .limit(100)
    .returns<SnapshotJob[]>();

  if (jobsError) {
    throw new Error(`Failed to fetch snapshot jobs: ${jobsError.message}`);
  }

  return {
    latestRun,
    jobs: jobs ?? [],
    state: state ?? null,
  };
}

/**
 * Snapshot rows keep only what the feed needs. The detail panel asks for the
 * rest of the listing on demand, keyed by the snapshot's source_record_id.
 */
export async function fetchJobDetail(id: string): Promise<JobDetail | null> {
  if (!id) return null;
  const { data, error } = await internAlertsSupabase
    .from('job_listings')
    .select(
      'id,title,company,location,salary,description,remote_status,tags,experience_level,job_type,posted_date,apply_url',
    )
    .eq('id', id)
    .maybeSingle<JobDetail>();

  if (error) {
    throw new Error(`Failed to fetch role details: ${error.message}`);
  }
  return data ?? null;
}
