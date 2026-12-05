import { useEffect, useRef } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ExternalLink,
  FileText,
  ListChecks,
  MessagesSquare,
  Sparkles,
  X,
} from 'lucide-react';
import type { BoardJob, JobDetail } from '../types/jobs';
import JobFitRead from './JobFitRead';
import type { JobMatchDetails } from '../lib/resumeMatch';
import CompanyLogo from './CompanyLogo';
import {
  isNewJob,
  jobTypeLabel,
  plainText,
  postedText,
  remoteLabel,
  sourceLabel,
  statusLabel,
  type TrackRecord,
  type TrackStatus,
} from '../lib/jobDisplay';

export type PrepMode = 'cover' | 'resume' | 'interview';

interface JobDetailPanelProps {
  job: BoardJob;
  detail: JobDetail | null;
  loading: boolean;
  error: string;
  tracked: TrackRecord | null;
  matchedCategories: string[];
  totalJobs: number;
  matchDetails: JobMatchDetails | null;
  resumeReady: boolean;
  resumeBrief: string;
  autoAnalyze: boolean;
  onClose: () => void;
  onSetStatus: (status: TrackStatus | null) => void;
  onPrep: (mode: PrepMode) => void;
}

const META_LABEL = 'text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary';
const PREP_BUTTON =
  'inline-flex flex-col items-start gap-1 rounded-lg border border-border-color bg-bg-surface px-2.5 py-2 text-left text-[11px] font-medium text-text-primary transition-colors hover:border-text-secondary hover:bg-bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className={META_LABEL}>{label}</dt>
      <dd className="mt-1 break-words text-[13px] text-text-primary">{value}</dd>
    </div>
  );
}

/** The role record: what it is, where it is, whether you saved it, and how to prep. */
export default function JobDetailPanel({
  job,
  detail,
  loading,
  error,
  tracked,
  matchedCategories,
  totalJobs,
  matchDetails,
  resumeReady,
  resumeBrief,
  autoAnalyze,
  onClose,
  onSetStatus,
  onPrep,
}: JobDetailPanelProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const location = job.location || detail?.location || '';
  const salary = job.salary || detail?.salary || '';
  const posted = job.posted_date || detail?.posted_date || '';
  const description = detail?.description ? plainText(detail.description) : '';
  const tags = (detail?.tags?.length ? detail.tags : job.tags || []).filter(Boolean).slice(0, 8);
  const workplace = remoteLabel(job.remote_status || detail?.remote_status || null);
  const showWorkplace =
    workplace && !(location || '').toLowerCase().includes(workplace.toLowerCase());
  const source = sourceLabel(job.source_name || detail?.source_name || null);
  const truncated = description.length > 2800;

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-[#1C1B18]/35"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="job-detail-title"
        className="fixed right-0 top-0 bottom-0 z-50 flex w-full max-w-2xl flex-col border-l border-border-color bg-bg-main shadow-[-12px_0_40px_-16px_rgba(28,27,24,0.35)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border-color px-6 py-5">
          <div className="min-w-0">
            <p className="kicker">
              {jobTypeLabel(job.job_type || detail?.job_type)} · {job.company}
            </p>
            <p className="mt-1 text-[12px] text-text-secondary">
              Live from the employer&apos;s board
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close role details"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
          <div className="flex items-start gap-3">
            <CompanyLogo company={job.company} size={48} />
            <div className="min-w-0 pt-0.5">
              <p className="text-[14px] font-semibold text-text-primary">{job.company}</p>
              <p className="mt-0.5 text-[12px] text-text-secondary">
                {location || 'Location not listed'}
                {showWorkplace && <span className="ml-1.5 text-text-secondary">· {workplace}</span>}
              </p>
            </div>
            {tracked && (
              <span
                className={`ml-auto shrink-0 rounded-sm px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] ${
                  tracked.status === 'offer'
                    ? 'bg-success-soft text-success'
                    : tracked.status === 'interviewing'
                      ? 'bg-gold-soft text-text-primary'
                      : 'bg-primary-soft text-primary'
                }`}
              >
                {statusLabel(tracked.status)}
              </span>
            )}
          </div>

          <h2
            id="job-detail-title"
            className="mt-5 font-display text-[30px] font-semibold leading-tight tracking-tight text-text-primary"
          >
            {job.title}
          </h2>

          <dl className="mt-5 grid grid-cols-2 gap-x-5 gap-y-4 border-y border-border-color py-4">
            <Meta label="Location" value={location || 'Not listed'} />
            <Meta label="Salary" value={salary || 'Not listed'} />
            <Meta label="Posted" value={posted ? postedText(posted) : 'Not listed'} />
            <Meta label="Source" value={source} />
          </dl>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <label htmlFor="job-status" className="kicker">
              Your status
            </label>
            <div className="relative">
              <select
                id="job-status"
                value={tracked?.status || ''}
                onChange={(event) =>
                  onSetStatus((event.target.value || null) as TrackStatus | null)
                }
                className="appearance-none rounded-full border border-border-color bg-bg-main py-1.5 pl-3.5 pr-9 text-[12px] text-text-primary transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="">Not tracking</option>
                <option value="saved">Saved</option>
                <option value="applied">Applied</option>
                <option value="interviewing">Interviewing</option>
                <option value="offer">Offer</option>
              </select>
              <ChevronDown
                size={13}
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary"
              />
            </div>
          </div>

          <section className="mt-7" aria-labelledby="job-why">
            <h3 id="job-why" className="kicker border-b border-border-color pb-2">
              Why this role
            </h3>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {matchedCategories.slice(0, 2).map((category) => (
                <span
                  key={category}
                  className="rounded-full bg-primary-soft px-2 py-0.5 text-[10.5px] font-medium text-primary"
                >
                  {category}
                </span>
              ))}
              {showWorkplace && (
                <span className="rounded-full bg-bg-hover px-2 py-0.5 text-[10.5px] text-text-secondary">
                  {workplace}
                </span>
              )}
              {isNewJob(job) && (
                <span className="rounded-full bg-gold-soft px-2 py-0.5 text-[10.5px] font-medium text-text-primary">
                  New this week
                </span>
              )}
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-text-secondary">
              One of {totalJobs} roles in the live feed. This list is built from the
              employer&apos;s own posting, not a paid placement.
            </p>
            {matchDetails && (
              <div className="mt-3 rounded-xl border border-border-color bg-bg-main p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="kicker">Keyword match</p>
                  <span className="text-[11px] font-semibold text-text-primary">
                    {matchDetails.score}%
                  </span>
                </div>
                {matchDetails.matched.length > 0 ? (
                  <>
                    <p className="mt-1 text-[11px] text-text-secondary">
                      {matchDetails.matchedCount} role terms found in your resume:
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {matchDetails.matched.map((term) => (
                        <span
                          key={term}
                          className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-medium text-success"
                        >
                          {term}
                        </span>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="mt-1 text-[11px] text-text-secondary">
                    No role keywords were found in your resume.
                  </p>
                )}
                {matchDetails.missing.length > 0 && (
                  <p className="mt-2 text-[10.5px] leading-relaxed text-text-secondary">
                    Not in your resume: {matchDetails.missing.join(', ')}
                  </p>
                )}
              </div>
            )}
          </section>

          <JobFitRead
            key={job.id}
            job={job}
            resumeReady={resumeReady}
            resumeBrief={resumeBrief}
            autoAnalyze={autoAnalyze}
          />

          <section
            className="mt-5 rounded-2xl border border-primary/20 bg-primary-soft/40 p-4"
            aria-labelledby="job-prep"
          >
            <p
              id="job-prep"
              className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary"
            >
              <Sparkles size={12} aria-hidden="true" />
              Prep with Copilot
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
              Tailor your application to this posting. Copilot uses the role description and
              your notes; nothing is sent automatically.
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <button type="button" onClick={() => onPrep('cover')} className={PREP_BUTTON}>
                <FileText size={14} aria-hidden="true" className="text-primary" />
                Cover letter
              </button>
              <button type="button" onClick={() => onPrep('resume')} className={PREP_BUTTON}>
                <ListChecks size={14} aria-hidden="true" className="text-primary" />
                Resume bullets
              </button>
              <button type="button" onClick={() => onPrep('interview')} className={PREP_BUTTON}>
                <MessagesSquare size={14} aria-hidden="true" className="text-primary" />
                Interview prep
              </button>
            </div>
          </section>

          <section className="mt-7" aria-labelledby="job-about">
            <h3 id="job-about" className="kicker border-b border-border-color pb-2">
              About this role
            </h3>
            {loading ? (
              <div role="status" aria-label="Loading role description" className="mt-4 animate-pulse space-y-2">
                <div className="h-3 w-full rounded bg-bg-hover" />
                <div className="h-3 w-11/12 rounded bg-bg-hover" />
                <div className="h-3 w-4/5 rounded bg-bg-hover" />
                <div className="h-3 w-2/3 rounded bg-bg-hover" />
              </div>
            ) : description ? (
              <p className="mt-3 whitespace-pre-line text-[14px] leading-relaxed text-text-secondary">
                {truncated ? `${description.slice(0, 2800).trimEnd()}…` : description}
              </p>
            ) : detail ? (
              <p className="mt-3 text-[14px] leading-relaxed text-text-secondary">
                This listing doesn&apos;t include a full description.
                {matchedCategories.length > 0 && ` It's filed under ${matchedCategories[0]}.`}{' '}
                Open the application for the employer&apos;s version.
              </p>
            ) : (
              <p className="mt-3 text-[14px] leading-relaxed text-text-secondary">
                The full description isn&apos;t in this snapshot. Open the application to read
                it on the employer&apos;s site.
              </p>
            )}
            {error && !loading && (
              <p className="mt-3 text-[12px] text-text-secondary">
                The description could not be loaded. The application link still works.
              </p>
            )}
          </section>

          {tags.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-1.5" aria-label="Role tags">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-bg-hover px-2 py-0.5 text-[10.5px] text-text-secondary"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-border-color bg-bg-main p-4">
          <div className="flex gap-2">
            {job.apply_url ? (
              <a
                href={job.apply_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-brand px-3 py-2 text-sm font-medium text-on-brand transition-colors hover:bg-brand-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Open application
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            ) : (
              <span className="inline-flex flex-1 items-center justify-center rounded-md bg-bg-hover px-3 py-2 text-sm text-text-secondary">
                No application link
              </span>
            )}
            <button
              type="button"
              onClick={() => onSetStatus(tracked ? null : 'saved')}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-border-color px-3 py-2 text-sm font-medium text-text-primary transition-colors hover:border-text-secondary hover:bg-bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {tracked ? (
                <BookmarkCheck size={15} aria-hidden="true" />
              ) : (
                <Bookmark size={15} aria-hidden="true" />
              )}
              {tracked ? 'Tracked' : 'Save'}
            </button>
          </div>

          <p className="mt-4 text-[10px] leading-relaxed text-text-secondary">
            Copilot links to the employer&apos;s application and never submits one for you. Your
            status stays in this browser.
          </p>
        </div>
      </aside>
    </>
  );
}
