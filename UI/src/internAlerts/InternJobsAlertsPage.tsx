import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Bookmark,
  CalendarCheck,
  ChevronDown,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import ApplicationsBoard from './components/ApplicationsBoard';
import ApplicationsTable from './components/ApplicationsTable';
import JobDetailPanel, { type PrepMode } from './components/JobDetailPanel';
import JobList from './components/JobList';
import JobMatchCard from './components/JobMatchCard';
import PipelineRail, { type NextAction, type PipelineCounts } from './components/PipelineRail';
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
  type TrackRecord,
  type TrackStatus,
} from './lib/jobDisplay';
import type { BoardJob, JobDetail } from './types/jobs';
import { internAlertsSupabase } from './lib/supabase';
import { buildResumeProfile, scoreJob, type ResumeProfile } from './lib/resumeMatch';

interface InternJobsAlertsPageProps {
  onBack: () => void;
  onPrepJob?: (prompt: string) => void;
  userName?: string;
  major?: string;
}

type DashboardTab = 'for-you' | 'all' | 'applications';

const CATEGORY_DEFINITIONS = [
  { label: 'Software Engineering', keywords: ['software', 'developer', 'frontend', 'backend', 'full stack', 'full-stack', 'mobile', 'swe', 'site reliability'] },
  { label: 'Data Analysis', keywords: ['data analyst', 'data analysis', 'analytics', 'business intelligence', 'sql', 'data science'] },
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

const INTEREST_GROUPS = [
  {
    id: 'software',
    label: 'Software & data',
    categories: ['Software Engineering', 'Data Analysis', 'Machine Learning and AI', 'Cybersecurity'],
  },
  {
    id: 'product',
    label: 'Product & design',
    categories: ['Product Management', 'Creatives and Design'],
  },
  {
    id: 'business',
    label: 'Business',
    categories: ['Accounting and Finance', 'Business Analyst', 'Consulting', 'Management and Executive', 'Sales', 'Marketing', 'Supply Chain'],
  },
  {
    id: 'legal',
    label: 'Legal & public',
    categories: ['Legal and Compliance', 'Public Sector and Government'],
  },
  {
    id: 'other',
    label: 'Other fields',
    categories: ['Healthcare', 'Education and Training', 'Customer Service and Support', 'Human Resources', 'Arts and Entertainment'],
  },
] as const;

const INTERESTS_KEY = 'copilot-intern-interests-v1';
const INTEREST_CHIP =
  'inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

function loadInterests(): string[] | null {
  try {
    const raw = localStorage.getItem(INTERESTS_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (id): id is string =>
        typeof id === 'string' && INTEREST_GROUPS.some((group) => group.id === id),
    );
  } catch {
    return null;
  }
}

function interestsForMajor(major: string): string[] {
  const value = (major || '').toLowerCase();
  if (!value) return [];
  if (/(computer|software|data|artificial|machine|electrical|engineering|information)/.test(value)) {
    return ['software'];
  }
  if (/(business|finance|account|marketing|management|econom|administration)/.test(value)) {
    return ['business'];
  }
  if (/(design|art|product|ux|ui|creative)/.test(value)) {
    return ['product'];
  }
  if (/(law|legal|political|public|government|policy)/.test(value)) {
    return ['legal'];
  }
  if (/(nurs|health|bio|chem|phys|science|education)/.test(value)) {
    return ['other'];
  }
  return [];
}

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

function StatTile({
  label,
  value,
  hint,
  icon,
  tone,
  onClick,
}: {
  label: string;
  value: number;
  hint: string;
  icon: ReactNode;
  tone: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-start gap-3 rounded-2xl border border-border-color bg-bg-surface p-4 text-left transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone}`}>
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
          {label}
        </span>
        <span className="mt-0.5 block font-display text-[24px] font-semibold leading-none text-text-primary">
          {value}
        </span>
        <span className="mt-1 block text-[10.5px] leading-snug text-text-secondary">{hint}</span>
      </span>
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

export default function InternJobsAlertsPage({
  onBack,
  onPrepJob,
  userName = '',
  major = '',
}: InternJobsAlertsPageProps) {
  const [jobs, setJobs] = useState<BoardJob[]>([]);
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null);
  const [totalRoles, setTotalRoles] = useState(0);
  const [visibleCount, setVisibleCount] = useState(200);
  const [tab, setTab] = useState<DashboardTab>('for-you');
  const [resumeProfile, setResumeProfile] = useState<ResumeProfile | null>(null);
  const [resumeReady, setResumeReady] = useState(false);
  const [passed, setPassed] = useState<Set<string>>(() => new Set());
  const [interests, setInterests] = useState<string[]>(() => {
    const stored = loadInterests();
    return stored ?? interestsForMajor(major);
  });
  const [selectedCategory, setSelectedCategory] = useState<CategoryLabel | null>(null);
  const [query, setQuery] = useState('');
  const [newOnly, setNewOnly] = useState(false);
  const [remoteOnly, setRemoteOnly] = useState(false);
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
  const interestsDirty = useRef(false);

  useEffect(() => {
    saveTracked(tracked);
  }, [tracked]);

  useEffect(() => {
    if (!interestsDirty.current) return;
    try {
      localStorage.setItem(INTERESTS_KEY, JSON.stringify(interests));
    } catch {
      // Private mode: the feed still works with the defaults.
    }
  }, [interests]);

  useEffect(() => {
    if (!major) return;
    if (loadInterests() !== null) return;
    const inferred = interestsForMajor(major);
    if (inferred.length > 0) setInterests(inferred);
  }, [major]);

  const interestCategories = useMemo<Set<string>>(
    () =>
      new Set(
        INTEREST_GROUPS.filter((group) => interests.includes(group.id)).flatMap(
          (group) => group.categories,
        ),
      ),
    [interests],
  );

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

  const filteredJobs = useMemo(() => {
    let list = jobs;
    if (selectedCategory) {
      const matcher = MATCHERS.find((entry) => entry.label === selectedCategory);
      if (matcher) list = list.filter((job) => matches(job, matcher.re));
    }
    if (newOnly) list = list.filter(isNewJob);
    if (remoteOnly) list = list.filter((job) => job.remote_status === 'remote');
    const needle = query.trim().toLowerCase();
    if (needle) {
      list = list.filter((job) =>
        [job.title, job.company, job.location || '', job.salary || '', ...(job.tags || [])].some(
          (value) => value.toLowerCase().includes(needle),
        ),
      );
    }
    return list;
  }, [jobs, selectedCategory, newOnly, remoteOnly, query]);

  const hasFilters = Boolean(query.trim() || selectedCategory || newOnly || remoteOnly);
  const roleCountLabel =
    totalRoles > jobs.length + 50
      ? `${jobs.length.toLocaleString()}+`
      : (totalRoles || jobs.length).toLocaleString();
  const visibleJobs = filteredJobs.slice(0, visibleCount);

  useEffect(() => {
    setVisibleCount(200);
  }, [query, selectedCategory, newOnly, remoteOnly, tab]);

  const clearFilters = () => {
    setQuery('');
    setSelectedCategory(null);
    setNewOnly(false);
    setRemoteOnly(false);
  };
  const openAllRoles = () => {
    clearFilters();
    setTab('all');
  };
  const toggleInterest = (id: string) => {
    interestsDirty.current = true;
    setInterests((current) =>
      current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
    );
  };
  const clearInterests = () => {
    interestsDirty.current = true;
    setInterests([]);
  };

  const feedByKey = useMemo(
    () => new Map(jobs.map((job) => [jobKey(job), job])),
    [jobs],
  );

  // Resolve tracked records against the current feed first, then fall back to
  // the listing snapshot stored when the student moved the role. Without the
  // fallback, an applied role disappears when its posting ages out.
  const trackedEntries = useMemo(
    () =>
      Object.entries(tracked)
        .map(([key, record]) => {
          const job = feedByKey.get(key) || record.job;
          return job ? { job, record } : null;
        })
        .filter(
          (entry): entry is { job: BoardJob; record: TrackRecord } => Boolean(entry),
        )
        .sort((a, b) => {
          const aTime = Date.parse(a.record.updatedAt);
          const bTime = Date.parse(b.record.updatedAt);
          return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
        }),
    [tracked, feedByKey],
  );

  const trackedJobs = useMemo(
    () => trackedEntries.map((entry) => entry.job),
    [trackedEntries],
  );

  const pipelineCounts: PipelineCounts = useMemo(() => {
    const count = (status: TrackStatus) =>
      trackedEntries.filter((entry) => entry.record.status === status).length;
    return {
      saved: count('saved'),
      applied: count('applied'),
      interviewing: count('interviewing'),
      offer: count('offer'),
    };
  }, [trackedEntries]);

  const preferredCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const job of trackedJobs) {
      for (const category of categoriesFor(job)) {
        counts.set(category, (counts.get(category) || 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([category]) => category);
  }, [trackedJobs]);

  const topMatches = useMemo(() => {
    const preferred = new Set(preferredCategories.slice(0, 3));
    const pool = jobs.filter((job) => {
      const status = tracked[jobKey(job)]?.status;
      return (
        !passed.has(job.id) &&
        status !== 'applied' &&
        status !== 'interviewing' &&
        status !== 'offer'
      );
    });
    const score = (job: BoardJob) => {
      const areas = categoriesFor(job);
      return (
        (scoreJob(job, resumeProfile) ?? 0) +
        (areas.some((area) => interestCategories.has(area)) ? 4 : 0) +
        (areas.some((area) => preferred.has(area)) ? 2 : 0) +
        (isNewJob(job) ? 1 : 0)
      );
    };
    const sorted = [...pool].sort(
      (a, b) =>
        score(b) - score(a) ||
        (Date.parse(b.posted_date || b.fetched_at) || 0) -
          (Date.parse(a.posted_date || a.fetched_at) || 0),
    );

    // Pick one role per category and company first so "For you" is not three
    // versions of the same job family or three roles from one employer.
    const picked: BoardJob[] = [];
    const seenCategories = new Set<string>();
    const seenCompanies = new Set<string>();
    for (const job of sorted) {
      const primary = categoriesFor(job)[0] || 'Other';
      if (seenCategories.has(primary) || seenCompanies.has(job.company)) continue;
      picked.push(job);
      seenCategories.add(primary);
      seenCompanies.add(job.company);
      if (picked.length === 5) break;
    }
    if (picked.length < 5) {
      const usedCategories = new Set(
        picked.map((job) => categoriesFor(job)[0] || 'Other'),
      );
      for (const job of sorted) {
        if (picked.some((entry) => entry.id === job.id)) continue;
        const primary = categoriesFor(job)[0] || 'Other';
        if (usedCategories.has(primary)) continue;
        picked.push(job);
        usedCategories.add(primary);
        if (picked.length === 5) break;
      }
    }
    if (picked.length < 5) {
      for (const job of sorted) {
        if (picked.some((entry) => entry.id === job.id)) continue;
        picked.push(job);
        if (picked.length === 5) break;
      }
    }
    return picked;
  }, [jobs, tracked, preferredCategories, interestCategories, passed, resumeProfile]);

  const topMatchIds = useMemo(() => new Set(topMatches.map((job) => job.id)), [topMatches]);

  const newJobs = useMemo(() => {
    const pool = jobs.filter((job) => isNewJob(job) && !topMatchIds.has(job.id));
    const relevant =
      interestCategories.size > 0
        ? pool.filter((job) =>
            categoriesFor(job).some((area) => interestCategories.has(area)),
          )
        : pool;
    return relevant.slice(0, 4);
  }, [jobs, topMatchIds, interestCategories]);

  const nextAction: NextAction | null = useMemo(() => {
    if (trackedEntries.length === 0) return null;
    const { job, record } = trackedEntries[0];
    const text =
      record.status === 'offer'
        ? 'Review your offer.'
        : record.status === 'interviewing'
          ? 'Prep for your interview.'
          : record.status === 'applied'
            ? 'Follow up on your application.'
            : 'Finish your application.';
    return { job, record, text };
  }, [trackedEntries]);

  const whyThisRole = (job: BoardJob) => {
    const areas = categoriesFor(job);
    const matchedArea = areas.find((area) => interestCategories.has(area));
    const preferred = preferredCategories.find((category) => areas.includes(category));
    const bits: string[] = [];
    if (matchedArea) {
      bits.push(`In your fields: ${matchedArea}.`);
    } else if (preferred) {
      bits.push(`Because you've been looking at ${preferred.toLowerCase()} roles.`);
    } else if (areas.length > 0) {
      bits.push(`${areas.slice(0, 2).join(' · ')}.`);
    }
    if (isNewJob(job)) bits.push('New this week.');
    if (bits.length === 0) bits.push('Fresh from the employer board.');
    return bits.join(' ');
  };

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const activeRecord = activeJob ? tracked[jobKey(activeJob)] ?? null : null;
  const activeCategories = activeJob ? categoriesFor(activeJob) : [];

  const loadFeed = async (isMounted?: () => boolean) => {
    setLoading(true);
    setError('');
    try {
      const feed = await fetchInternJobs();
      if (isMounted && !isMounted()) return;
      setJobs(feed.jobs);
      setTotalRoles(feed.total);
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

  // The match percentages come from the saved master resume. RLS returns only
  // this user's row; no resume text leaves the browser for scoring.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data: auth } = await internAlertsSupabase.auth.getUser();
        if (!auth?.user) return;
        const { data } = await internAlertsSupabase
          .from('resumes')
          .select('content')
          .eq('user_id', auth.user.id)
          .eq('is_master', true)
          .maybeSingle();
        if (!alive || !data?.content) return;
        setResumeProfile(buildResumeProfile(data.content));
        setResumeReady(true);
      } catch {
        // A missing resume just leaves the match rings empty.
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Older saves only kept a status. Once the feed supplies the listing, store
  // it with the record so the application survives the posting aging out.
  useEffect(() => {
    if (jobs.length === 0) return;
    setTracked((current) => {
      let changed = false;
      const next = { ...current };
      for (const job of jobs) {
        const key = jobKey(job);
        const record = next[key];
        if (record && !record.job) {
          next[key] = { ...record, job };
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [jobs]);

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
        next[key] = { status, updatedAt: new Date().toISOString(), job };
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
        next[key] = { status: 'saved', updatedAt: new Date().toISOString(), job };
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
        const deadline = Date.now() + 10 * 60 * 1000;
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

  const tabs: Array<{ id: DashboardTab; label: string; count?: number }> = [
    { id: 'for-you', label: 'For you' },
    { id: 'all', label: 'All roles', count: totalRoles || jobs.length },
    { id: 'applications', label: 'My applications', count: trackedJobs.length },
  ];

  const wrap = 'mx-auto w-full max-w-5xl px-5 md:px-10';

  return (
    <section
      aria-labelledby="ia-heading"
      className="flex h-full min-h-0 min-w-0 w-full flex-col bg-bg-main text-text-primary transition-colors duration-300"
    >
      <header className="border-b border-border-color">
        <div className={`${wrap} pt-5 pb-0`}>
          <button
            type="button"
            onClick={onBack}
            className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-sm text-text-secondary transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            Back to chat
          </button>

          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <p className="kicker">San José State · Services</p>
              <h2
                id="ia-heading"
                className="mt-1 font-display text-[34px] font-semibold leading-none tracking-tight"
              >
                Job Board
              </h2>
              <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-text-secondary">
                <span className="sm:hidden">Early-career roles from employer job boards.</span>
                <span className="hidden sm:inline">
                  Internships, co-ops and new-grad roles from employer job boards. Find the ones
                  worth your time, then save or track them here.
                </span>
              </p>
              <p className="mt-3 text-[14px] text-text-secondary">
                <span className="font-medium text-text-primary">{roleCountLabel} roles</span>
                {newCount > 0 && (
                  <>
                    {' · '}
                    <span className="font-medium text-text-primary">{newCount} new</span>
                  </>
                )}
                {updated && <> · checked {updated}</>}
                {' · '}
                <span>Rishith&apos;s Job Board</span>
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
              className="inline-flex items-center gap-1.5 rounded-full border border-border-color bg-bg-surface px-3.5 py-1.5 text-[13px] font-medium text-text-primary transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            >
              <RefreshCw size={13} aria-hidden="true" className={checking ? 'animate-spin' : ''} />
              {checking ? 'Checking…' : 'Check for new roles'}
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Job Board views"
            className="mt-5 flex gap-6 overflow-x-auto"
          >
            {tabs.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.id)}
                  className={`-mb-px shrink-0 border-b-2 pb-3 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    active
                      ? 'border-primary text-text-primary'
                      : 'border-transparent text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {item.label}
                  {item.count !== undefined && (
                    <span className="ml-1.5 text-[11px] font-normal text-text-secondary">
                      {item.count}
                    </span>
                  )}
                  {item.id === 'for-you' && newCount > 0 && (
                    <span
                      className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-sjsu-gold align-middle"
                      aria-label={`${newCount} new roles`}
                    />
                  )}
                </button>
              );
            })}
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
          ) : jobs.length === 0 && tab !== 'applications' ? (
            <EmptyState
              title="No live roles in the feed yet."
              body="The board reads current internship postings from employer job boards. Run a check to look for roles."
              action={{ label: 'Check for new roles', onClick: checkForNewRoles }}
            />
          ) : tab === 'for-you' ? (
            <div className="space-y-8">
              <div>
                <p className="kicker">For you</p>
                <h3 className="mt-1 font-display text-[28px] font-semibold leading-tight tracking-tight text-text-primary">
                  {userName ? `${greeting}, ${userName}.` : `${greeting}.`}
                </h3>
                <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-text-secondary">
                  {newCount > 0
                    ? `${newCount} new roles since the last check.`
                    : 'Fresh roles from employer job boards.'}{' '}
                  {interests.length > 0
                    ? 'Showing roles in your fields.'
                    : 'A mix of the newest roles across fields.'}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="kicker">Show me</span>
                  <button
                    type="button"
                    onClick={clearInterests}
                    aria-pressed={interests.length === 0}
                    className={`${INTEREST_CHIP} ${
                      interests.length === 0
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border-color bg-bg-surface text-text-secondary hover:border-text-secondary hover:text-text-primary'
                    }`}
                  >
                    All fields
                  </button>
                  {INTEREST_GROUPS.map((group) => {
                    const active = interests.includes(group.id);
                    return (
                      <button
                        key={group.id}
                        type="button"
                        onClick={() => toggleInterest(group.id)}
                        aria-pressed={active}
                        className={`${INTEREST_CHIP} ${
                          active
                            ? 'border-primary bg-primary-soft text-primary'
                            : 'border-border-color bg-bg-surface text-text-secondary hover:border-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {group.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatTile
                  label="New this week"
                  value={newCount}
                  hint="Fresh postings"
                  icon={<Sparkles size={16} aria-hidden="true" />}
                  tone="bg-gold-soft text-text-primary"
                  onClick={() => {
                    clearFilters();
                    setTab('all');
                    setNewOnly(true);
                  }}
                />
                <StatTile
                  label="Saved"
                  value={pipelineCounts.saved}
                  hint="Roles to revisit"
                  icon={<Bookmark size={16} aria-hidden="true" />}
                  tone="bg-primary-soft text-primary"
                  onClick={() => setTab('applications')}
                />
                <StatTile
                  label="Applied"
                  value={pipelineCounts.applied}
                  hint="Waiting to hear"
                  icon={<Send size={16} aria-hidden="true" />}
                  tone="bg-bg-hover text-text-secondary"
                  onClick={() => setTab('applications')}
                />
                <StatTile
                  label="Interviewing"
                  value={pipelineCounts.interviewing}
                  hint="In conversation"
                  icon={<CalendarCheck size={16} aria-hidden="true" />}
                  tone="bg-success-soft text-success"
                  onClick={() => setTab('applications')}
                />
              </div>

              <section aria-labelledby="top-matches">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="kicker">Top matches</p>
                    <h3
                      id="top-matches"
                      className="mt-1 font-display text-[24px] font-semibold leading-tight tracking-tight text-text-primary"
                    >
                      Top job matches
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={openAllRoles}
                    className="text-[13px] font-medium text-primary hover:underline"
                  >
                    All roles →
                  </button>
                </div>

                {topMatches.length > 0 ? (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                    {topMatches.map((job) => (
                      <JobMatchCard
                        key={job.id}
                        job={job}
                        tracked={tracked[jobKey(job)] ?? null}
                        match={scoreJob(job, resumeProfile)}
                        onOpen={() => openJob(job)}
                        onPass={() =>
                          setPassed((current) => {
                            const next = new Set(current);
                            next.add(job.id);
                            return next;
                          })
                        }
                        onApply={() => window.open(job.apply_url, '_blank', 'noopener,noreferrer')}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="mt-4 rounded-2xl border border-dashed border-border-color bg-bg-surface px-6 py-10 text-center">
                    <p className="font-display text-lg font-semibold text-text-primary">
                      You&apos;ve seen the top picks.
                    </p>
                    <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-text-secondary">
                      Saved and applied roles are waiting in My applications.
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab('applications')}
                      className="mt-3 text-sm font-medium text-primary hover:underline"
                    >
                      Open My applications
                    </button>
                  </div>
                )}
              </section>

              <ApplicationsTable
                entries={trackedEntries}
                resumeReady={resumeReady}
                onOpen={openJob}
                onOpenTracker={() => setTab('applications')}
              />

              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
                <div className="space-y-8">
                  <section aria-labelledby="new-this-week">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <p className="kicker">New this week</p>
                        <h3
                          id="new-this-week"
                          className="mt-1 font-display text-[22px] font-semibold leading-tight tracking-tight text-text-primary"
                        >
                          {interestCategories.size > 0
                            ? 'New in your fields'
                            : 'Fresh from employer boards'}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={openAllRoles}
                        className="text-[13px] font-medium text-primary hover:underline"
                      >
                        Browse all {jobs.length}
                      </button>
                    </div>

                    {newJobs.length > 0 ? (
                      <div className="mt-3">
                        <JobList
                          jobs={newJobs}
                          tracked={tracked}
                          onOpen={openJob}
                          onToggleSaved={toggleSaved}
                        />
                      </div>
                    ) : (
                      <p className="mt-3 rounded-xl border border-dashed border-border-color px-4 py-6 text-center text-[13px] text-text-secondary">
                        {interestCategories.size > 0
                          ? 'No new roles in these fields this week. Try another field or browse all roles.'
                          : 'No new roles this week. Check again later or browse all roles.'}
                      </p>
                    )}
                  </section>

                  <section className="rounded-2xl border border-border-color bg-bg-surface p-5">
                    <p className="kicker">Search all roles</p>
                    <p className="mt-2 text-[14px] leading-relaxed text-text-secondary">
                      Looking for a specific company, location or role family? The full feed has
                      search, category and remote filters.
                    </p>
                    <button
                      type="button"
                      onClick={openAllRoles}
                      className="mt-3 text-sm font-medium text-primary hover:underline"
                    >
                      Open All roles →
                    </button>
                  </section>
                </div>

                <PipelineRail
                  counts={pipelineCounts}
                  recent={trackedEntries}
                  nextAction={nextAction}
                  onOpen={openJob}
                  onViewAll={() => setTab('applications')}
                  onBrowse={openAllRoles}
                />
              </div>
            </div>
          ) : tab === 'all' ? (
            <div>
              <div className="rounded-2xl border border-border-color bg-bg-surface p-4">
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
                    ? `${roleCountLabel} roles`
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

              <div className="mt-6">
                {filteredJobs.length === 0 ? (
                  <EmptyState
                    title={
                      selectedCategory
                        ? `No roles in ${selectedCategory}.`
                        : 'No roles match these filters.'
                    }
                    body="Try a different search, category or filter. The feed updates when you check for new roles."
                    action={{ label: 'Clear filters', onClick: clearFilters }}
                  />
                ) : (
                  <>
                    <JobList
                      jobs={visibleJobs}
                      tracked={tracked}
                      onOpen={openJob}
                      onToggleSaved={toggleSaved}
                    />
                    {filteredJobs.length > visibleCount && (
                      <div className="mt-6 text-center">
                        <button
                          type="button"
                          onClick={() => setVisibleCount((count) => count + 200)}
                          className="inline-flex h-9 items-center rounded-full border border-border-color bg-bg-surface px-4 text-[12px] font-medium text-text-primary transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          Show 200 more roles
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            <div>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="kicker">Your search</p>
                  <h3 className="mt-1 font-display text-[26px] font-semibold leading-tight tracking-tight text-text-primary">
                    My applications
                  </h3>
                  <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-text-secondary">
                    Move roles from saved to applied, interviewing or offer as things progress.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAllRoles}
                  className="text-[13px] font-medium text-primary hover:underline"
                >
                  Browse roles →
                </button>
              </div>
              <div className="mt-6">
                <ApplicationsBoard
                  entries={trackedEntries}
                  onOpen={openJob}
                  onSetStatus={setStatus}
                  onBrowse={openAllRoles}
                />
              </div>
            </div>
          )}

          <p className="mt-10 border-t border-border-color pt-4 text-[12px] leading-relaxed text-text-secondary">
            Copilot links to each employer&apos;s application and never submits one for you.
            Saved roles and your pipeline stay in this browser.
          </p>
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
