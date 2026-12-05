import { ArrowRight, Bookmark, BookmarkCheck, X } from 'lucide-react';
import type { BoardJob } from '../types/jobs';
import CompanyLogo from './CompanyLogo';
import {
  isNewJob,
  jobTypeLabel,
  postedText,
  remoteLabel,
  statusLabel,
  type TrackRecord,
} from '../lib/jobDisplay';

interface JobMatchCardProps {
  job: BoardJob;
  tracked: TrackRecord | null;
  match: number | null;
  onOpen: () => void;
  onPass: () => void;
  onToggleSaved: () => void;
}

const MATCH_TONE =
  'bg-success-soft text-success border-success/20';
const MATCH_MID = 'bg-primary-soft text-primary border-primary/20';
const MATCH_LOW = 'bg-gold-soft text-text-primary border-sjsu-gold/30';

/** A wider, calmer recommendation card inspired by modern job dashboards. */
export default function JobMatchCard({
  job,
  tracked,
  match,
  onOpen,
  onPass,
  onToggleSaved,
}: JobMatchCardProps) {
  const posted = job.posted_date || job.fetched_at;
  const workplace = remoteLabel(job.remote_status);
  const saved = Boolean(tracked);
  const tone =
    match === null ? MATCH_MID : match >= 85 ? MATCH_TONE : match >= 70 ? MATCH_MID : MATCH_LOW;

  return (
    <article className="flex h-full min-h-[196px] flex-col rounded-2xl border border-border-color bg-bg-surface p-4 shadow-sm transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <CompanyLogo company={job.company} size={34} />
          <div className="min-w-0">
            <p className="truncate text-[12.5px] font-semibold text-text-primary" title={job.company}>
              {job.company}
            </p>
            <p
              className="mt-0.5 truncate text-[10.5px] text-text-secondary"
              title={job.location || 'Location not listed'}
            >
              {job.location || 'Location not listed'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${tone}`}
            title={match === null ? 'Add a resume for a match score' : 'Weighted resume keyword match'}
          >
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
            {match === null ? 'No resume' : `${match}% match`}
          </span>
          <button
            type="button"
            onClick={onToggleSaved}
            aria-pressed={saved}
            aria-label={saved ? `Stop tracking ${job.title}` : `Save ${job.title}`}
            title={saved ? 'Remove from pipeline' : 'Save to pipeline'}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              saved
                ? 'bg-primary-soft text-primary'
                : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
            }`}
          >
            {saved ? (
              <BookmarkCheck size={14} aria-hidden="true" />
            ) : (
              <Bookmark size={14} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={onOpen}
        className="mt-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <h3 className="line-clamp-2 font-display text-[17px] font-semibold leading-[1.3] tracking-tight text-text-primary transition-colors hover:text-primary">
          {job.title}
        </h3>
      </button>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-bg-hover px-2 py-0.5 text-[9.5px] font-medium text-text-secondary">
          {jobTypeLabel(job.job_type)}
        </span>
        {workplace && (
          <span className="rounded-full bg-bg-hover px-2 py-0.5 text-[9.5px] font-medium text-text-secondary">
            {workplace}
          </span>
        )}
        {isNewJob(job) && (
          <span className="rounded-full bg-gold-soft px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-text-primary">
            New
          </span>
        )}
        {tracked && (
          <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-primary">
            {statusLabel(tracked.status)}
          </span>
        )}
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border-color/80 pt-3">
        <span className="truncate text-[10.5px] text-text-secondary">
          {posted ? postedText(posted) : ''}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onPass}
            className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[10.5px] font-medium text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X size={11} aria-hidden="true" /> Pass
          </button>
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-brand px-2.5 text-[10.5px] font-medium text-on-brand transition-colors hover:bg-brand-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            View role <ArrowRight size={11} aria-hidden="true" />
          </button>
        </span>
      </div>
    </article>
  );
}
