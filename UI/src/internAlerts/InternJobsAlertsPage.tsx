import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, RotateCw } from 'lucide-react';
import JobList from './components/JobList';
import { fetchInternJobsDashboard } from './lib/api';
import type { DashboardPayload, SnapshotJob } from './types/pipeline';

interface InternJobsAlertsPageProps {
  onBack: () => void;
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

const matches = (job: SnapshotJob, re: RegExp) => re.test(job.title || '') || re.test(job.company || '');

function updatedText(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const mins = Math.round((Date.now() - t) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export default function InternJobsAlertsPage({ onBack }: InternJobsAlertsPageProps) {
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<CategoryLabel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const jobs = useMemo(() => dashboard?.jobs ?? [], [dashboard?.jobs]);

  const categories = useMemo(
    () => MATCHERS.map((m) => ({ label: m.label, count: jobs.filter((j) => matches(j, m.re)).length })),
    [jobs],
  );

  const filteredJobs = useMemo(() => {
    if (!selectedCategory) return jobs;
    const re = MATCHERS.find((m) => m.label === selectedCategory)?.re;
    return re ? jobs.filter((j) => matches(j, re)) : jobs;
  }, [jobs, selectedCategory]);

  const loadData = async (isMounted?: () => boolean) => {
    setLoading(true);
    setError('');
    try {
      const dashboardPayload = await fetchInternJobsDashboard();
      if (isMounted && !isMounted()) return;
      setDashboard(dashboardPayload);
    } catch (loadError) {
      if (isMounted && !isMounted()) return;
      setError(loadError instanceof Error ? loadError.message : 'Failed to load top jobs.');
    } finally {
      if (!isMounted || isMounted()) setLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    loadData(() => mounted);

    const interval = setInterval(() => {
      if (mounted) loadData(() => mounted);
    }, 10 * 60 * 1000);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  const run = dashboard?.latestRun ?? null;
  const newCount = run?.new_jobs_count ?? 0;
  const updated = updatedText(run?.finished_at ?? run?.started_at);
  const wrap = 'mx-auto w-full max-w-5xl px-5 md:px-10';

  return (
    <section aria-labelledby="ia-heading" className="flex h-full min-h-0 min-w-0 w-full flex-col bg-bg-main text-text-primary transition-colors duration-300">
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
            <div>
              <p className="kicker">San José State · Services</p>
              <h2 id="ia-heading" className="mt-1 font-display text-[40px] font-semibold leading-none tracking-tight">
                Intern Alerts
              </h2>
              {run && (
                <p className="mt-3 text-[15px] text-text-secondary">
                  <span className="font-medium text-text-primary">{jobs.length} roles</span>
                  {newCount > 0 && <> · <span className="font-medium text-text-primary">{newCount} new</span></>}
                  {updated && <> · updated {updated}</>}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => loadData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-color px-3.5 py-1.5 text-[13px] font-medium text-text-primary transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            >
              <RotateCw size={13} aria-hidden="true" className={loading ? 'animate-spin' : ''} />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>

          {run && (
            <div className="mt-6 flex items-center gap-3">
              <label htmlFor="category-select" className="kicker">Category</label>
              <div className="relative">
                <select
                  id="category-select"
                  value={selectedCategory ?? ''}
                  onChange={(e) => setSelectedCategory(categories.find((c) => c.label === e.target.value)?.label ?? null)}
                  className="appearance-none rounded-full border border-border-color bg-bg-main py-1.5 pl-3.5 pr-9 text-[13px] text-text-primary transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <option value="">All categories ({jobs.length})</option>
                  {categories.map((c) => (
                    <option key={c.label} value={c.label}>
                      {c.label} ({c.count})
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary" />
              </div>
            </div>
          )}
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className={`${wrap} py-8`}>
          {error && (
            <div role="alert" className="mb-6 border-l-2 border-danger bg-danger-soft px-4 py-3 text-sm text-danger">
              {error}
            </div>
          )}
          {run?.status === 'failed' && (
            <div role="status" className="mb-6 border-l-2 border-sjsu-gold bg-gold-soft/60 px-4 py-3 text-sm text-text-primary">
              The last update didn&apos;t finish, so this list may be out of date.
            </div>
          )}

          {loading && !dashboard ? (
            <div role="status" aria-label="Loading roles" className="animate-pulse border-t-[1.5px] border-rule">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="grid grid-cols-[2.5rem_1fr] gap-4 border-b border-border-color py-4">
                  <div className="h-3 w-5 rounded bg-bg-hover" />
                  <div className="space-y-2">
                    <div className="h-3 w-24 rounded bg-bg-hover" />
                    <div className="h-4 w-2/3 rounded bg-bg-hover" />
                    <div className="h-3 w-40 rounded bg-bg-hover/70" />
                  </div>
                </div>
              ))}
            </div>
          ) : dashboard && !run ? (
            <p className="py-14 text-center font-display text-lg italic text-text-secondary">No roles have been collected yet.</p>
          ) : dashboard ? (
            <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`} aria-busy={loading}>
              {selectedCategory && (
                <p className="mb-3 text-sm text-text-secondary">
                  {filteredJobs.length} of {jobs.length} roles in <span className="font-medium text-text-primary">{selectedCategory}</span>
                </p>
              )}
              <JobList jobs={filteredJobs} newCount={newCount} />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
