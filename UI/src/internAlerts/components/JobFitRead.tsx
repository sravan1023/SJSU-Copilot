import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { BoardJob } from '../types/jobs';
import { fetchJobFit, type JobFitResult } from '../lib/api';

const CACHE_KEY = 'copilot-job-fit-v2';
const CACHE_MAX_AGE = 30 * 86_400_000;
const CACHE_MAX_ENTRIES = 80;

interface JobFitReadProps {
  job: BoardJob;
  resumeReady: boolean;
  resumeBrief: string;
  autoAnalyze?: boolean;
}

function briefHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${value.length}-${(hash >>> 0).toString(36)}`;
}

function jobCacheKey(job: BoardJob): string {
  return `${job.id}:${job.title}`;
}

function readCache(job: BoardJob, resumeKey: string): JobFitResult | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const store = JSON.parse(raw) as Record<
      string,
      { at?: number; resumeKey?: string; fit?: JobFitResult }
    >;
    const entry = store[jobCacheKey(job)];
    if (
      !entry?.fit ||
      entry.resumeKey !== resumeKey ||
      typeof entry.at !== 'number' ||
      Date.now() - entry.at > CACHE_MAX_AGE
    ) {
      return null;
    }
    return entry.fit;
  } catch {
    return null;
  }
}

function writeCache(job: BoardJob, resumeKey: string, fit: JobFitResult): void {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const store = raw
      ? (JSON.parse(raw) as Record<
          string,
          { at?: number; resumeKey?: string; fit?: JobFitResult }
        >)
      : {};
    store[jobCacheKey(job)] = { at: Date.now(), resumeKey, fit };
    const kept = Object.entries(store)
      .filter(([, entry]) => typeof entry.at === 'number' && Date.now() - entry.at <= CACHE_MAX_AGE)
      .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
      .slice(0, CACHE_MAX_ENTRIES);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Private mode: the fit still renders for this session.
  }
}

function FitList({
  items,
  tone,
}: {
  items: string[];
  tone: 'success' | 'gap';
}) {
  const Icon = tone === 'success' ? CheckCircle2 : AlertCircle;
  return (
    <ul className="mt-1.5 space-y-1.5">
      {items.map((item) => (
        <li key={item} className="flex gap-1.5 text-[12px] leading-snug text-text-secondary">
          <Icon
            size={13}
            aria-hidden="true"
            className={`mt-[1px] shrink-0 ${
              tone === 'success' ? 'text-success' : 'text-sjsu-gold'
            }`}
          />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** On-demand AI fit read for one role, cached per resume version. */
export default function JobFitRead({
  job,
  resumeReady,
  resumeBrief,
  autoAnalyze = false,
}: JobFitReadProps) {
  const resumeKey = briefHash(resumeBrief);
  const hasResume = resumeReady && resumeBrief.trim().length >= 20;
  const [fit, setFit] = useState<JobFitResult | null>(() =>
    hasResume ? readCache(job, resumeKey) : null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const autoRan = useRef(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  const run = useCallback(async () => {
    if (!hasResume || loading || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    try {
      const result = await fetchJobFit({
        title: job.title,
        company: job.company,
        location: job.location || '',
        tags: job.tags || [],
        resume_brief: resumeBrief,
      }, controller.signal);
      if (controller.signal.aborted) return;
      setFit(result);
      writeCache(job, resumeKey, result);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'AI fit analysis failed');
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [hasResume, job, loading, resumeBrief, resumeKey]);

  useEffect(() => {
    if (!autoAnalyze || autoRan.current || !hasResume || fit) return;
    autoRan.current = true;
    void run();
  }, [autoAnalyze, fit, hasResume, run]);

  if (!hasResume) {
    return (
      <section className="mt-5 rounded-2xl border border-dashed border-border-color bg-bg-main p-4">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
          <Sparkles size={12} aria-hidden="true" className="text-primary" />
          AI fit read
        </p>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-text-secondary">
          Add a master resume to get a role-specific read of your strongest evidence and the gaps
          to address. Your resume stays in your account.
        </p>
      </section>
    );
  }

  if (!fit && loading) {
    return (
      <section className="mt-5 rounded-2xl border border-primary/15 bg-primary-soft/30 p-4" aria-busy="true">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
          <Sparkles size={12} aria-hidden="true" className="animate-pulse text-primary" />
          Reading your fit
        </p>
        <div className="mt-3 space-y-2">
          <div className="h-3 w-full animate-pulse rounded bg-bg-hover" />
          <div className="h-3 w-11/12 animate-pulse rounded bg-bg-hover" />
          <div className="h-3 w-4/5 animate-pulse rounded bg-bg-hover" />
        </div>
      </section>
    );
  }

  if (!fit) {
    return (
      <section className="mt-5 rounded-2xl border border-primary/15 bg-primary-soft/30 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
              <Sparkles size={12} aria-hidden="true" className="text-primary" />
              AI fit read
            </p>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-text-secondary">
              See how your resume lines up with this role, what to emphasize, and what to address.
              Analyzing sends your resume summary to Student Support; nothing is sent to the employer.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-bg-surface px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-text-secondary">
            On demand
          </span>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-[11.5px] leading-relaxed text-danger">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={run}
          disabled={loading}
          className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full bg-brand px-3.5 text-[11.5px] font-medium text-on-brand transition-colors hover:bg-brand-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
        >
          <Sparkles size={12} aria-hidden="true" />
          Analyze my fit
        </button>
        <p className="mt-2 text-[10px] leading-relaxed text-text-secondary">
          Sends a summary of your master resume to Student Support. Nothing is sent to the employer.
        </p>
      </section>
    );
  }

  return (
    <section className="mt-5 rounded-2xl border border-primary/15 bg-primary-soft/30 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
            <Sparkles size={12} aria-hidden="true" className="text-primary" />
            AI fit read
          </p>
          <p className="mt-1 text-[10px] leading-relaxed text-text-secondary">
            From your master resume and this role&apos;s feed data.
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={loading}
          aria-label="Refresh AI fit read"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
        >
          <RefreshCw size={13} aria-hidden="true" className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <p className="mt-3 text-[13.5px] font-medium leading-relaxed text-text-primary">
        {fit.verdict}
      </p>

      <div className="mt-3 rounded-xl border border-border-color bg-bg-surface p-3">
        <p className="flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
          <ArrowRight size={11} aria-hidden="true" className="text-primary" />
          Next move
        </p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-text-primary">{fit.next_step}</p>
      </div>

      <div className="mt-3 space-y-3">
        <div>
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-success">
            Strong signals
          </p>
          <FitList items={fit.strengths} tone="success" />
        </div>
        <div>
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-sjsu-gold">
            Gaps to address
          </p>
          {fit.gaps.length > 0 ? (
            <FitList items={fit.gaps} tone="gap" />
          ) : (
            <p className="mt-1.5 text-[12px] leading-snug text-text-secondary">
              No clear gaps from the available data.
            </p>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-[11.5px] leading-relaxed text-danger">
          {error}
        </p>
      )}
      <p className="mt-2.5 text-[10px] leading-relaxed text-text-secondary">
        AI-generated from the role snapshot and your resume. Check it before you use it.
      </p>
    </section>
  );
}
