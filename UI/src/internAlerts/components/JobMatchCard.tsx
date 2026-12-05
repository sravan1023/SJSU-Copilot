import { ArrowUpRight, Bookmark, BookmarkCheck, X } from 'lucide-react';
import type { BoardJob } from '../types/jobs';
import CompanyLogo from './CompanyLogo';
import { isNewJob, postedText, type TrackRecord } from '../lib/jobDisplay';

interface JobMatchCardProps {
  job: BoardJob;
  tracked: TrackRecord | null;
  match: number | null;
  onOpen: () => void;
  onPass: () => void;
  onToggleSaved: () => void;
}

/** Compact recommendation card: place, match ring, title, then Pass/Apply. */
export default function JobMatchCard({
  job,
  tracked,
  match,
  onOpen,
  onPass,
  onToggleSaved,
}: JobMatchCardProps) {
  const posted = job.posted_date || job.fetched_at;
  const score = match ?? 0;
  const saved = Boolean(tracked);
  const ring =
    score >= 85
      ? 'text-success'
      : score >= 70
        ? 'text-primary'
        : 'text-sjsu-gold';

  return (
    <article className="flex h-full min-h-[188px] flex-col rounded-2xl border border-border-color bg-bg-surface p-4 shadow-sm transition-[box-shadow,border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p
            className="truncate text-[11px] font-medium text-text-secondary"
            title={job.location || 'Location not listed'}
          >
            {job.location || 'Location not listed'}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[10px] text-text-secondary">
            {posted ? postedText(posted) : ''}
            {isNewJob(job) && (
              <span className="rounded-sm bg-gold-soft px-1 py-px text-[8.5px] font-semibold uppercase tracking-[0.08em] text-text-primary">
                New
              </span>
            )}
          </p>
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
        className="mt-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <h3 className="line-clamp-2 font-display text-[16px] font-semibold leading-[1.3] tracking-tight text-text-primary transition-colors hover:text-primary">
          {job.title}
        </h3>
      </button>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border-color/80 pt-3">
        <span className="flex min-w-0 items-center gap-1.5">
          <CompanyLogo company={job.company} size={26} />
          <span className="truncate text-[10.5px] font-medium text-text-secondary" title={job.company}>
            {job.company}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleSaved}
            aria-pressed={saved}
            aria-label={saved ? `Stop tracking ${job.title}` : `Save ${job.title}`}
            title={saved ? 'Stop tracking this role' : 'Save this role'}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              saved
                ? 'text-primary hover:bg-primary-soft'
                : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
            }`}
          >
            {saved ? (
              <BookmarkCheck size={13} aria-hidden="true" />
            ) : (
              <Bookmark size={13} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onPass}
            className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[10.5px] font-medium text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X size={10} aria-hidden="true" /> Pass
          </button>
          {job.apply_url && (
            <a
              href={job.apply_url}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => event.stopPropagation()}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-brand px-2.5 text-[10.5px] font-medium text-on-brand transition-colors hover:bg-brand-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Apply <ArrowUpRight size={10} aria-hidden="true" />
            </a>
          )}
        </span>
      </div>
    </article>
  );
}
