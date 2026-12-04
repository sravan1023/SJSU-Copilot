import { Check, X } from 'lucide-react';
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
  onApply: () => void;
}

/** A Tsenta-style top-match card: company, match ring, title, then Pass/Apply. */
export default function JobMatchCard({
  job,
  tracked,
  match,
  onOpen,
  onPass,
  onApply,
}: JobMatchCardProps) {
  const posted = job.posted_date || job.fetched_at;
  const score = match ?? 0;
  const ring =
    score >= 85
      ? 'text-success'
      : score >= 72
        ? 'text-primary'
        : 'text-sjsu-gold';
  const workplace = remoteLabel(job.remote_status);

  return (
    <article className="flex h-full min-h-[208px] flex-col rounded-2xl border border-border-color bg-bg-surface p-4 shadow-sm transition-[box-shadow,border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <CompanyLogo company={job.company} size={32} />
          <div className="min-w-0">
            <p className="truncate text-[12px] font-semibold text-text-primary" title={job.company}>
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
        <span
          className={`relative flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full ${
            match === null ? 'text-border-color' : ring
          }`}
          aria-label={match === null ? 'Add a resume for a match score' : `${match}% resume keyword match`}
          style={{
            background: `conic-gradient(currentColor ${score}%, var(--color-bg-hover) ${score}%)`,
          }}
        >
          <span className="absolute inset-[3.5px] flex flex-col items-center justify-center rounded-full bg-bg-surface">
            <span
              className={`text-[12.5px] font-bold leading-none ${
                match === null ? 'text-text-secondary' : 'text-text-primary'
              }`}
            >
              {match === null ? '—' : `${match}%`}
            </span>
            <span className="mt-[2px] text-[6px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
              Match
            </span>
          </span>
        </span>
      </div>

      <button
        type="button"
        onClick={onOpen}
        className="mt-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <h3 className="line-clamp-4 font-display text-[16px] font-semibold leading-[1.3] tracking-tight text-text-primary transition-colors hover:text-primary">
          {job.title}
        </h3>
      </button>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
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
            className="inline-flex h-7 items-center gap-1 rounded-full border border-border-color px-2.5 text-[10.5px] font-medium text-text-secondary transition-colors hover:border-text-secondary hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X size={10} aria-hidden="true" /> Pass
          </button>
          {job.apply_url && (
            <button
              type="button"
              onClick={onApply}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-brand px-2.5 text-[10.5px] font-medium text-on-brand transition-colors hover:bg-brand-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Check size={10} aria-hidden="true" /> Apply
            </button>
          )}
        </span>
      </div>
    </article>
  );
}
