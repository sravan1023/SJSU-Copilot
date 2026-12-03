import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown, RefreshCw, Search, X } from 'lucide-react';
import JobList from './components/JobList';
import JobDetailPanel, { type PrepMode } from './components/JobDetailPanel';
import {
  fetchInternJobs,
  fetchInternJobsStatus,
  fetchJobDetail,
  requestInternJobsRefresh,
} from './lib/api';
import {
  isNewJob,
  jobKey,
  loadTracked,
  plainText,
  saveTracked,
  updatedText,
  type TrackMap,
  type TrackStatus,
} from './lib/jobDisplay';
import type { BoardJob, JobDetail } from './types/jobs';

interface InternJobsAlertsPageProps {
  onBack: () => void;
  onPrepJob?: (prompt: string) => void;
}

const CATEGORY_DEFINITIONS = [
  { label: 'Software Engineering', keywords: ['software', 'engineer', 'developer', 'frontend', 'backend', 'full stack', 'mobile'] },
  { label: 'Data Analysis', keywords: ['data analyst', 'data analysis', 'analytics', 'analyst', 'sql'] },
  { label: 'Machine Learning and AI', keywords: ['machine learning', 'ai', 'artificial intelligence', 'ml', 'data scientist'] },
  { label: 'Product Management', keywords: ['product manager', 'product', 'pm'] },
  { label: 'Accounting and Finance', keywords: ['accounting', 'finance', 'financial', 'audit'] },
  { label: 'Engineering and Development', keywords: ['engineering', 'developer', 'engineer', 'devops'] },
  { label: 'Business Analyst', keywords: ['business analyst', 'business analysis', 'operations', 'strategy'] },
  { label: 'Marketing', keywords: ['marketing', 'growth', 'brand', 'content'] },
  { label: 'Cybersecurity', keywords: ['security', 'cyber', 'infosec', 'security engineer'] },
  { label: 'Consulting', keywords: ['consulting', 'consultant', 'advisory'] },
  { label: 'Creatives and Design', keywords: ['design', 'designer', 'creative', 'ux', 'ui'] },
  { label: 'Management and Executive', keywords: ['management', 'executive', 'leadership', 'director', 'vp'] },
  { label: 'Public Sector and Government', keywords: ['government', 'public sector', 'public policy', 'civil service'] },
  { label: 'Legal and Compliance', keywords: ['legal', 'compliance', 'attorney', 'law', 'regulatory'] },
  { label: 'Human Resources', keywords: ['human resources', 'hr', 'recruiting', 'talent'] },
  { label: 'Arts and Entertainment', keywords: ['arts', 'entertainment', 'creative', 'media', 'content'] },
  { label: 'Sales', keywords: ['sales', 'account executive', 'business development', 'bdr', 'sdr'] },
  { label: 'Customer Service and Support', keywords: ['customer service', 'support', 'success', 'client support', 'help desk'] },
  { label: 'Education and Training', keywords: ['education', 'training', 'instruction', 'learning', 'teacher'] },
  { label: 'Healthcare', keywords: ['healthcare', 'hospital', 'clinical', 'medical', 'patient'] },
  { label: 'Supply Chain', keywords: ['supply chain', 'logistics', 'operations', 'procurement', 'inventory'] },
] as const;

type CategoryLabel = (typeof CATEGORY_DEFINITIONS)[number]['label'];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whole words only, with common endings: "ai" no longer matches "maintenance",
 * "ui" no longer matches "build", while "engineer" still matches "engineering".
 */
const MATCHERS = CATEGORY_DEFINITIONS.map((c) => ({
  label: c.label as CategoryLabel,
  re: new RegExp(`\\b(?:${c.keywords.map(escapeRe).join('|')})(?:s|es|ing|er|ers)?\\b`, 'i'),
}));

const matches = (job: BoardJob, re: RegExp) => re.test(job.title || '') || re.test(job.company || '');

function categoriesFor(job: BoardJob): string[] {
  return MATCHERS.filter((matcher) => matches(job, matcher.re)).map((matcher) => matcher.label);
}

function buildPrepPrompt(job: BoardJob, detail: JobDetail | null, mode: PrepMode): string {
  const location = job.location || detail?.location || 'Not listed';
  const description = detail?.description ? plainText(detail.description) : '';
  const areas = categoriesFor(job);
  const brief = [
    `Role: ${job.title}`,
    `Company: ${job.company}`,
    `Location: ${location}`,
    areas.length > 0 ? `Role area: ${areas.slice(0, 2).join(', ')}` : '',
    job.apply_url ? `Posting: ${job.apply_url}` : '',
    description ? `\nJob description:\n${description.slice(0, 3500)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const ask =
    mode === 'cover'
      ? 'Draft a cover letter for this role. Keep it under 250 words, specific to the company and role, and in my voice. Use my notes only if they are relevant. Do not invent experience or skills.'
      : mode === 'resume'
        ? 'Rewrite three resume bullets to match this role. Use only experience I have listed or that appears in my notes; if you need details, ask me first. Keep each bullet under 30 words and lead with impact.'
        : 'Help me prepare for an interview for this role. Give me six likely questions with a short outline for each answer, plus three questions to ask the interviewer.';

  return `${ask}\n\n${brief}`;
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        active
          ? 'border-primary bg-primary-soft text-primary'
          : 'border-border-color bg-bg-main text-text-secondary hover:border-text-secondary hover:text-text-primary'
      }`}
    >
      {children}
    </button>
  );
}

function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="py-16 text-center">
      <p className="font-display text-xl italic text-text-secondary">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-text-secondary">{body}</p>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="mt-4 text-sm font-medium text-primary hover:underline"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

export default function InternJobsAlertsPage({ onBack, onPrepJob }: InternJobsAlertsPageProps) {
  const [jobs, setJobs] = useState<BoardJob[]>([]);
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<CategoryLabel | null>(null);
  const [query, setQuery] = useState('');
  const [newOnly, setNewOnly] = useState(false);
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [trackedOnly, setTrackedOnly] = useState(false);
  const [tracked, setTracked] = useState<TrackMap>(() => loadTracked());
  const [activeJob, setActiveJob] = useState<BoardJob | null>(null);
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkNote, setCheckNote] = useState('');
  const detailCache = useRef<Map<string, JobDetail | null>>(new Map());

  useEffect(() => {
    saveTracked(tracked);
  }, [tracked]);

  const categories = useMemo(
    () => MATCHERS.map((matcher) => ({
      label: matcher.label,
      count: jobs.filter((job) => matches(job, matcher.re)).length,
    })),
    [jobs],
  );

  const newCount = useMemo(() => jobs.filter(isNewJob).length, [jobs]);
  const remoteCount = useMemo(
    () => jobs.filter((job) => job.remote_status === 'remote').length,
    [jobs],
  );

  const updated = updatedText(lastFetchedAt);
  const lastFetchedMs = lastFetchedAt ? Date.parse(lastFetchedAt) : NaN;
  const staleDays = Number.isNaN(lastFetchedMs)
    ? null
    : Math.floor((Date.now() - lastFetchedMs) / 86_400_000);
  const isStale = staleDays !== null && staleDays > 3;

  const trackedVisible = useMemo(
    () => jobs.filter((job) => Boolean(tracked[jobKey(job)])).length,
    [jobs, tracked],
  );

  const filteredJobs = useMemo(() => {
    let list = jobs;
    if (selectedCategory) {
      const matcher = MATCHERS.find((entry) => entry.label === selectedCategory);
      if (matcher) list = list.filter((job) => matches(job, matcher.re));
    }
    if (newOnly) list = list.filter(isNewJob);
    if (remoteOnly) list = list.filter((job) => job.remote_status === 'remote');
    if (trackedOnly) list = list.filter((job) => Boolean(tracked[jobKey(job)]));
    const needle = query.trim().toLowerCase();
    if (needle) {
      list = list.filter((job) =>
        [job.title, job.company, job.location || '', job.salary || '', ...(job.tags || [])].some(
          (value) => value.toLowerCase().includes(needle),
        ),
      );
    }
    return list;
  }, [jobs, selectedCategory, newOnly, remoteOnly, trackedOnly, tracked, query]);

  const hasFilters = Boolean(
    query.trim() || selectedCategory || newOnly || remoteOnly || trackedOnly,
  );
  const clearFilters = () => {
    setQuery('');
    setSelectedCategory(null);
    setNewOnly(false);
    setRemoteOnly(false);
    setTrackedOnly(false);
  };

  const activeRecord = activeJob ? tracked[jobKey(activeJob)] ?? null : null;
  const activeCategories = activeJob ? categoriesFor(activeJob) : [];

  const loadFeed = async (isMounted?: () => boolean) => {
    setLoading(true);
    setError('');
    try {
      const feed = await fetchInternJobs();
      if (isMounted && !isMounted()) return;
      setJobs(feed.jobs);
      setLastFetchedAt(feed.lastFetchedAt);
    } catch (loadError) {
      if (isMounted && !isMounted()) return;
      setError(loadError instanceof Error ? loadError.message : 'Failed to load roles.');
    } finally {
      if (!isMounted || isMounted()) setLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    loadFeed(() => mounted);
    return () => {
      mounted = false;
    };
  }, []);

  // A board that has not been checked in six hours is stale enough to check
  // once on open. The backend's cooldown keeps this from becoming a stampede.
  const autoChecked = useRef(false);
  useEffect(() => {
    if (loading || autoChecked.current) return;
    if (!lastFetchedAt) {
      autoChecked.current = true;
      checkForNewRoles();
      return;
    }
    const age = Date.now() - Date.parse(lastFetchedAt);
    if (Number.isNaN(age) || age < 6 * 60 * 60 * 1000) return;
    autoChecked.current = true;
    checkForNewRoles();
  }, [loading, lastFetchedAt]);

  useEffect(() => {
    if (!activeJob) return;
    const jobId = activeJob.id;
    if (!jobId) {
      setDetail(null);
      setDetailError('');
      setDetailLoading(false);
      return;
    }
    if (detailCache.current.has(jobId)) {
      setDetail(detailCache.current.get(jobId) ?? null);
      setDetailError('');
      setDetailLoading(false);
      return;
    }

    let cancelled = false;
    setDetail(null);
    setDetailError('');
    setDetailLoading(true);
    fetchJobDetail(jobId)
      .then((next) => {
        if (cancelled) return;
        detailCache.current.set(jobId, next);
        setDetail(next);
      })
      .catch(() => {
        if (!cancelled) setDetailError('detail-unavailable');
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeJob]);

  const setStatus = (job: BoardJob, status: TrackStatus | null) => {
    setTracked((current) => {
      const key = jobKey(job);
      const next = { ...current };
      if (status) {
        next[key] = { status, updatedAt: new Date().toISOString() };
      } else {
        delete next[key];
      }
      return next;
    });
  };

  const toggleSaved = (job: BoardJob) => {
    setTracked((current) => {
      const key = jobKey(job);
      const next = { ...current };
      if (next[key]) {
        delete next[key];
      } else {
        next[key] = { status: 'saved', updatedAt: new Date().toISOString() };
      }
      return next;
    });
  };

  const openJob = (job: BoardJob) => {
    setActiveJob(job);
    setDetail(null);
    setDetailError('');
  };

  const checkForNewRoles = async () => {
    if (checking) return;
    setChecking(true);
    setCheckNote('Checking employer boards…');
    try {
      const start = await requestInternJobsRefresh();
      let note = 'Feed updated just now.';
      if (start.started || start.running) {
        setCheckNote('Checking employer boards… this can take a minute.');
        const deadline = Date.now() + 4 * 60 * 1000;
        let finished = false;
        while (Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 4000));
          const status = await fetchInternJobsStatus();
          if (status.error) throw new Error(status.error);
          if (!status.running) {
            finished = true;
            break;
          }
        }
        if (!finished) throw new Error('The check is taking longer than expected.');
      } else {
        note = 'Checked recently. Showing the latest feed.';
      }
      await loadFeed();
      setCheckNote(note);
    } catch {
      setCheckNote('Live checks are unavailable right now. Showing the last feed.');
    } finally {
      setChecking(false);
    }
  };

  const wrap = 'mx-auto w-full max-w-5xl px-5 md:px-10';

  return (
    <section
      aria-labelledby="ia-heading"
      className="flex h-full min-h-0 min-w-0 w-full flex-col bg-bg-main text-text-primary transition-colors duration-300"
    >
      <header className="border-b border-border-color">
        <div className={`${wrap} pt-5 pb-5`}>
          <button
            type="button"
            onClick={onBack}
            className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-sm text-text-secondary transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            Back to chat
          </button>

          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <p className="kicker">San José State · Services</p>
              <h2
                id="ia-heading"
                className="mt-1 font-display text-[40px] font-semibold leading-none tracking-tight"
              >
                Intern Alerts
              </h2>
              <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-text-secondary">
                A live shortlist of internships and new-grad roles from employer job boards.
                Search, save, and prep for the ones worth your time.
              </p>
              <p className="mt-3 text-[15px] text-text-secondary">
                <span className="font-medium text-text-primary">{jobs.length} roles</span>
                {newCount > 0 && (
                  <>
                    {' · '}
                    <span className="font-medium text-text-primary">{newCount} new</span>
                  </>
                )}
                {updated && <> · checked {updated}</>}
              </p>
              {isStale && (
                <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-text-secondary">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-sjsu-gold" aria-hidden="true" />
                  This feed hasn&apos;t been checked in a few days. Run a check to refresh it.
                </p>
              )}
              {checkNote && (
                <p className="mt-1.5 text-[12px] text-text-secondary" aria-live="polite">
                  {checkNote}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={checkForNewRoles}
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-color px-3.5 py-1.5 text-[13px] font-medium text-text-primary transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            >
              <RefreshCw size={13} aria-hidden="true" className={checking ? 'animate-spin' : ''} />
              {checking ? 'Checking…' : 'Check for new roles'}
            </button>
          </div>

          <div className="mt-5 border-t border-border-color pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full min-w-0 sm:w-auto sm:max-w-xs sm:flex-1">
                <Search
                  size={15}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
                />
                <label htmlFor="role-search" className="sr-only">
                  Search roles
                </label>
                <input
                  id="role-search"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search role, company or place"
                  className="h-9 w-full rounded-full border border-border-color bg-bg-main pl-9 pr-8 text-[13px] text-text-primary placeholder:text-text-secondary transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-search-cancel-button]:appearance-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="relative w-full sm:w-auto">
                <label htmlFor="category-select" className="sr-only">
                  Filter by category
                </label>
                <select
                  id="category-select"
                  value={selectedCategory ?? ''}
                  onChange={(event) =>
                    setSelectedCategory(
                      categories.find((entry) => entry.label === event.target.value)?.label ?? null,
                    )
                  }
                  className="h-9 w-full appearance-none rounded-full border border-border-color bg-bg-main py-1.5 pl-3.5 pr-9 text-[12px] text-text-primary transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:w-auto"
                >
                  <option value="">All categories ({jobs.length})</option>
                  {categories
                    .filter((entry) => entry.count > 0 || entry.label === selectedCategory)
                    .map((entry) => (
                      <option key={entry.label} value={entry.label}>
                        {entry.label} ({entry.count})
                      </option>
                    ))}
                </select>
                <ChevronDown
                  size={13}
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary"
                />
              </div>

              {newCount > 0 && (
                <FilterChip active={newOnly} onClick={() => setNewOnly((value) => !value)}>
                  New ({newCount})
                </FilterChip>
              )}
              {remoteCount > 0 && (
                <FilterChip active={remoteOnly} onClick={() => setRemoteOnly((value) => !value)}>
                  Remote ({remoteCount})
                </FilterChip>
              )}
              <FilterChip active={trackedOnly} onClick={() => setTrackedOnly((value) => !value)}>
                My roles ({trackedVisible})
              </FilterChip>
              {hasFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-[12px] font-medium text-text-secondary underline decoration-border-color underline-offset-4 transition-colors hover:text-text-primary"
                >
                  Clear
                </button>
              )}
            </div>

            <p className="mt-3 text-[12px] text-text-secondary" aria-live="polite">
              {filteredJobs.length === jobs.length
                ? `${jobs.length} roles`
                : `${filteredJobs.length} of ${jobs.length} roles`}
              {selectedCategory && (
                <>
                  {' '}in <span className="font-medium text-text-primary">{selectedCategory}</span>
                </>
              )}
              {query.trim() && (
                <>
                  {' '}matching <span className="font-medium text-text-primary">“{query.trim()}”</span>
                </>
              )}
            </p>
          </div>
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className={`${wrap} py-8`}>
          {error && (
            <div role="alert" className="mb-6 border-l-2 border-danger bg-danger-soft px-4 py-3 text-sm text-danger">
              {error}
            </div>
          )}

          {loading && jobs.length === 0 ? (
            <div role="status" aria-label="Loading roles" className="animate-pulse border-t-[1.5px] border-rule">
              {[1, 2, 3, 4, 5].map((index) => (
                <div key={index} className="flex items-start gap-4 border-b border-border-color py-4">
                  <div className="mt-0.5 h-10 w-10 shrink-0 rounded-lg bg-bg-hover" />
                  <div className="space-y-2">
                    <div className="h-3 w-24 rounded bg-bg-hover" />
                    <div className="h-4 w-2/3 rounded bg-bg-hover" />
                    <div className="h-3 w-40 rounded bg-bg-hover/70" />
                  </div>
                </div>
              ))}
            </div>
          ) : jobs.length === 0 ? (
            <EmptyState
              title="No live roles in the feed yet."
              body="The board reads current internship postings from employer job boards. Run a check to look for roles."
              action={{ label: 'Check for new roles', onClick: checkForNewRoles }}
            />
          ) : (
            <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`} aria-busy={loading}>
              {filteredJobs.length === 0 ? (
                <EmptyState
                  title={
                    trackedOnly
                      ? 'No tracked roles in this feed.'
                      : selectedCategory
                        ? `No roles in ${selectedCategory}.`
                        : 'No roles match these filters.'
                  }
                  body={
                    trackedOnly
                      ? 'Bookmark a role, or mark one as applied, to keep it in My roles.'
                      : 'Try a different search, category or filter. The feed updates when you check for new roles.'
                  }
                  action={{ label: 'Clear filters', onClick: clearFilters }}
                />
              ) : (
                <JobList
                  jobs={filteredJobs}
                  tracked={tracked}
                  onOpen={openJob}
                  onToggleSaved={toggleSaved}
                />
              )}

              <p className="mt-8 border-t border-border-color pt-4 text-[12px] leading-relaxed text-text-secondary">
                Copilot links to each employer&apos;s application. It never submits one for you,
                and your saved roles stay in this browser.
              </p>
            </div>
          )}
        </div>
      </div>

      {activeJob && (
        <JobDetailPanel
          job={activeJob}
          detail={detail}
          loading={detailLoading}
          error={detailError}
          tracked={activeRecord}
          matchedCategories={activeCategories}
          totalJobs={jobs.length}
          onClose={() => setActiveJob(null)}
          onSetStatus={(status) => setStatus(activeJob, status)}
          onPrep={(mode) => {
            if (onPrepJob) onPrepJob(buildPrepPrompt(activeJob, detail, mode));
          }}
        />
      )}
    </section>
  );
}
