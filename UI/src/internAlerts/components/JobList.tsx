import { ArrowUpRight, Bookmark, BookmarkCheck } from 'lucide-react';
import type { BoardJob } from '../types/jobs';
import {
  initials,
  isNewJob,
  jobKey,
  postedText,
  remoteLabel,
  statusLabel,
  tintFor,
  type TrackMap,
} from '../lib/jobDisplay';

interface JobListProps {
  jobs: BoardJob[];
  tracked: TrackMap;
  onOpen: (job: BoardJob) => void;
  onToggleSaved: (job: BoardJob) => void;
}

const NEW_BADGE =
  'rounded-sm bg-gold-soft px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.1em] text-text-primary';

function StatusBadge({ status }: { status: 'applied' | 'interviewing' | 'offer' }) {
  const tone =
    status === 'applied'
      ? 'bg-primary-soft text-primary'
      : status === 'offer'
        ? 'bg-success-soft text-success'
        : 'bg-gold-soft text-text-primary';
  return (
    <span className={`rounded-sm px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.1em] ${tone}`}>
      {statusLabel(status)}
    </span>
  );
}

/** The live feed as a shortlist: company tile, role, place, age, save, apply. */
export default function JobList({ jobs, tracked, onOpen, onToggleSaved }: JobListProps) {
  if (jobs.length === 0) {
    return (
      <p className="py-14 text-center font-display text-lg italic text-text-secondary">
        No roles in this view right now.
      </p>
    );
  }

  return (
    <ol className="border-t-[1.5px] border-rule">
      {jobs.map((job) => {
        const posted = job.posted_date || job.fetched_at;
        const record = tracked[jobKey(job)];
        const status = record?.status;
        const isNew = isNewJob(job);
        const saved = Boolean(record);
        const workplace = remoteLabel(job.remote_status);
        const showWorkplace =
          workplace && !(job.location || '').toLowerCase().includes(workplace.toLowerCase());

        return (
          <li key={job.id} className="border-b border-border-color">
            <div className="flex items-start gap-3 py-4 transition-colors hover:bg-bg-hover/40 sm:gap-4">
              <button
                type="button"
                onClick={() => onOpen(job)}
                aria-label={`View details for ${job.title} at ${job.company}`}
                className="group flex min-w-0 flex-1 items-start gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-4"
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[12px] font-semibold text-text-primary ${tintFor(job.company)}`}
                >
                  {initials(job.company)}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[13px] font-semibold text-text-primary">{job.company}</span>
                    {status === 'applied' && <StatusBadge status="applied" />}
                    {status === 'interviewing' && <StatusBadge status="interviewing" />}
                    {status === 'offer' && <StatusBadge status="offer" />}
                    {isNew && <span className={NEW_BADGE}>New</span>}
                  </span>
                  <span className="mt-0.5 block font-display text-[18px] font-semibold leading-snug text-text-primary transition-colors group-hover:text-primary">
                    {job.title}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-text-secondary">
                    <span>{job.location || 'Location not listed'}</span>
                    {job.salary && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{job.salary}</span>
                      </>
                    )}
                    {showWorkplace && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="rounded-sm bg-bg-hover px-1.5 py-px text-[10.5px] font-medium text-text-secondary">
                          {workplace}
                        </span>
                      </>
                    )}
                  </span>
                  {posted && (
                    <span className="mt-0.5 block text-[11px] text-text-secondary sm:hidden">
                      Posted {postedText(posted)}
                    </span>
                  )}
                </span>
              </button>

              <span className="hidden w-24 shrink-0 pt-2 text-right text-[13px] text-text-secondary sm:block">
                {posted ? postedText(posted) : ''}
              </span>

              <button
                type="button"
                onClick={() => onToggleSaved(job)}
                aria-pressed={saved}
                aria-label={saved ? `Stop tracking ${job.title}` : `Save ${job.title}`}
                title={saved ? 'Stop tracking this role' : 'Save this role'}
                className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  saved
                    ? 'text-primary hover:bg-primary-soft'
                    : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                }`}
              >
                {saved ? (
                  <BookmarkCheck size={16} aria-hidden="true" />
                ) : (
                  <Bookmark size={16} aria-hidden="true" />
                )}
              </button>

              {job.apply_url && (
                <a
                  href={job.apply_url}
                  target="_blank"
                  rel="noreferrer"
                  className="hidden shrink-0 items-center gap-1 pt-2 text-[13px] font-medium text-primary hover:underline sm:inline-flex"
                >
                  Apply
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
