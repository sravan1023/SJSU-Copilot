import { ArrowUpRight, Bookmark, BookmarkCheck } from 'lucide-react';
import type { BoardJob } from '../types/jobs';
import {
  initials,
  isNewJob,
  remoteLabel,
  statusLabel,
  tintFor,
  type TrackRecord,
} from '../lib/jobDisplay';

interface JobMatchCardProps {
  job: BoardJob;
  tracked: TrackRecord | null;
  why: string;
  onOpen: () => void;
  onToggleSaved: () => void;
}

/** A dashboard card for a role worth opening, with a plain-language reason. */
export default function JobMatchCard({
  job,
  tracked,
  why,
  onOpen,
  onToggleSaved,
}: JobMatchCardProps) {
  const workplace = remoteLabel(job.remote_status);
  const meta = [job.location, workplace, job.salary].filter(Boolean).join(' · ');
  const fresh = isNewJob(job);

  return (
    <article className="flex h-full flex-col rounded-2xl border border-border-color bg-bg-surface p-5 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[12px] font-semibold text-text-primary ${tintFor(job.company)}`}
          >
            {initials(job.company)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[12px] font-semibold text-text-primary">{job.company}</p>
            <p className="mt-0.5 truncate text-[11px] text-text-secondary">
              {meta || 'Location not listed'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleSaved}
          aria-pressed={Boolean(tracked)}
          aria-label={tracked ? `Stop tracking ${job.title}` : `Save ${job.title}`}
          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            tracked
              ? 'text-primary hover:bg-primary-soft'
              : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
          }`}
        >
          {tracked ? (
            <BookmarkCheck size={16} aria-hidden="true" />
          ) : (
            <Bookmark size={16} aria-hidden="true" />
          )}
        </button>
      </div>

      <button
        type="button"
        onClick={onOpen}
        className="mt-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <h3 className="font-display text-[20px] font-semibold leading-snug tracking-tight text-text-primary transition-colors hover:text-primary">
          {job.title}
        </h3>
      </button>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {fresh && (
          <span className="rounded-sm bg-gold-soft px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.1em] text-text-primary">
            New this week
          </span>
        )}
        {tracked && (
          <span className="rounded-sm bg-primary-soft px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.1em] text-primary">
            {statusLabel(tracked.status)}
          </span>
        )}
      </div>

      <p className="mt-3 text-[12.5px] leading-relaxed text-text-secondary">{why}</p>

      <div className="mt-auto flex items-center justify-between gap-3 pt-5">
        <button
          type="button"
          onClick={onOpen}
          className="text-[13px] font-medium text-primary hover:underline"
        >
          View role
        </button>
        {job.apply_url && (
          <a
            href={job.apply_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-text-secondary transition-colors hover:text-text-primary"
          >
            Apply
            <ArrowUpRight size={13} aria-hidden="true" />
          </a>
        )}
      </div>
    </article>
  );
}
