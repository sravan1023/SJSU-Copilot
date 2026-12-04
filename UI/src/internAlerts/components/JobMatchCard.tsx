import { Check, X } from 'lucide-react';
import type { BoardJob } from '../types/jobs';
import { initials, isNewJob, postedText, statusLabel, tintFor, type TrackRecord } from '../lib/jobDisplay';

interface JobMatchCardProps {
  job: BoardJob;
  tracked: TrackRecord | null;
  match: number | null;
  onOpen: () => void;
  onPass: () => void;
  onApply: () => void;
}

/** A Tsenta-style top-match card: place, age, match ring, title, then Pass/Apply. */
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

  return (
    <article className="flex h-full min-h-[185px] flex-col rounded-2xl border border-border-color bg-bg-surface p-4 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium text-text-secondary">
            {job.location || 'Location not listed'}
          </p>
          <p className="mt-0.5 text-[10px] text-text-secondary">
            {posted ? postedText(posted) : ''}
          </p>
        </div>
        <span
          className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
          aria-label={match === null ? 'Add a resume for a match score' : `${match}% match`}
          style={{
            background: `conic-gradient(currentColor ${score}%, var(--color-bg-hover) ${score}%)`,
            color: 'var(--color-primary)',
          }}
        >
          <span className="absolute inset-[4px] flex flex-col items-center justify-center rounded-full bg-bg-surface">
            <span className={`text-[12px] font-bold leading-none ${match === null ? 'text-text-secondary' : ring}`}>
              {match === null ? '—' : `${match}%`}
            </span>
            <span className="mt-0.5 text-[6.5px] font-semibold uppercase tracking-[0.08em] text-text-secondary">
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
        <h3 className="font-display text-[17px] font-semibold leading-snug tracking-tight text-text-primary transition-colors hover:text-primary">
          {job.title}
        </h3>
      </button>

      <div className="mt-2 flex flex-wrap items-center gap-1">
        {isNewJob(job) && (
          <span className="rounded-sm bg-gold-soft px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.08em] text-text-primary">
            New
          </span>
        )}
        {tracked && (
          <span className="rounded-sm bg-primary-soft px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.08em] text-primary">
            {statusLabel(tracked.status)}
          </span>
        )}
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 pt-4">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[9px] font-semibold text-text-primary ${tintFor(job.company)}`}
          >
            {initials(job.company)}
          </span>
          <span className="truncate text-[11px] font-medium text-text-secondary">{job.company}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onPass}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-border-color px-2.5 text-[10.5px] font-medium text-text-secondary transition-colors hover:border-text-secondary hover:text-text-primary"
          >
            <X size={10} aria-hidden="true" /> Pass
          </button>
          {job.apply_url && (
            <button
              type="button"
              onClick={onApply}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-brand px-2.5 text-[10.5px] font-medium text-on-brand transition-colors hover:bg-brand-hover"
            >
              <Check size={10} aria-hidden="true" /> Apply
            </button>
          )}
        </span>
      </div>
    </article>
  );
}
