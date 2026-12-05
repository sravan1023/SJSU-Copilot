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

/** Compact five-up recommendation card. */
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
    <article className="flex h-full min-h-[174px] flex-col rounded-2xl border border-border-color bg-bg-surface p-3.5 shadow-sm transition-[box-shadow,border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <CompanyLogo company={job.company} size={24} />
          <span
            className="truncate text-[11px] font-semibold leading-tight text-text-primary"
            title={job.company}
          >
            {job.company}
          </span>
        </div>
        <span
          className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
            match === null ? 'text-border-color' : ring
          }`}
          aria-label={
            match === null ? 'Add a resume for a match score' : `${match}% resume keyword match`
          }
          title={match === null ? 'Add a resume for a match score' : `${match}% keyword match`}
          style={{
            background: `conic-gradient(currentColor ${score}%, var(--color-bg-hover) ${score}%)`,
          }}
        >
          <span className="absolute inset-[3.5px] flex items-center justify-center rounded-full bg-bg-surface">
            <span
              className={`text-[13px] font-bold leading-none ${
                match === null ? 'text-text-secondary' : 'text-text-primary'
              }`}
            >
              {match === null ? '—' : `${match}%`}
            </span>
          </span>
        </span>
      </div>

      <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[10px] text-text-secondary">
        <span className="truncate" title={job.location || 'Location not listed'}>
          {job.location || 'Location not listed'}
        </span>
        <span aria-hidden="true">·</span>
        <span className="shrink-0">{posted ? postedText(posted) : ''}</span>
        {isNewJob(job) && (
          <span className="shrink-0 rounded-sm bg-gold-soft px-1 py-px text-[8.5px] font-semibold uppercase tracking-[0.08em] text-text-primary">
            New
          </span>
        )}
      </p>

      <button
        type="button"
        onClick={onOpen}
        className="mt-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <h3 className="line-clamp-2 font-display text-[15.5px] font-semibold leading-[1.3] tracking-tight text-text-primary transition-colors hover:text-primary">
          {job.title}
        </h3>
      </button>

      <div className="mt-auto flex items-center justify-between gap-1 border-t border-border-color/80 pt-2.5">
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
        <span className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onPass}
            className="inline-flex h-7 items-center gap-1 rounded-full px-1.5 text-[10px] font-medium text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X size={10} aria-hidden="true" /> Pass
          </button>
          {job.apply_url && (
            <a
              href={job.apply_url}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => event.stopPropagation()}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-brand px-2 text-[10px] font-medium text-on-brand transition-colors hover:bg-brand-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Apply <ArrowUpRight size={10} aria-hidden="true" />
            </a>
          )}
        </span>
      </div>
    </article>
  );
}
