import { ArrowUpRight, Bookmark, BookmarkCheck, Sparkles } from 'lucide-react';
import type { BoardJob } from '../types/jobs';
import CompanyLogo from './CompanyLogo';
import {
  isNewJob,
  jobKey,
  jobTypeLabel,
  postedText,
  remoteLabel,
  statusLabel,
  type TrackMap,
} from '../lib/jobDisplay';
import { explainJobMatch, type ResumeProfile } from '../lib/resumeMatch';

interface JobListProps {
  jobs: BoardJob[];
  tracked: TrackMap;
  resumeProfile: ResumeProfile | null;
  onOpen: (job: BoardJob) => void;
  onOpenAi: (job: BoardJob) => void;
  onToggleSaved: (job: BoardJob) => void;
}

function StatusBadge({ status }: { status: 'applied' | 'interviewing' | 'offer' }) {
  const tone =
    status === 'applied'
      ? 'bg-primary-soft text-primary'
      : status === 'offer'
        ? 'bg-success-soft text-success'
        : 'bg-gold-soft text-text-primary';
  return (
    <span className={`rounded-full px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.08em] ${tone}`}>
      {statusLabel(status)}
    </span>
  );
}

/** Compact role rows for the live feed, modeled on modern job-search lists. */
export default function JobList({
  jobs,
  tracked,
  resumeProfile,
  onOpen,
  onOpenAi,
  onToggleSaved,
}: JobListProps) {
  if (jobs.length === 0) {
    return (
      <p className="py-14 text-center font-display text-lg italic text-text-secondary">
        No roles in this view right now.
      </p>
    );
  }

  return (
    <ol className="overflow-hidden rounded-2xl border border-border-color bg-bg-surface">
      {jobs.map((job) => {
        const posted = job.posted_date || job.fetched_at;
        const record = tracked[jobKey(job)];
        const status = record?.status;
        const isNew = isNewJob(job);
        const saved = Boolean(record);
        const workplace = remoteLabel(job.remote_status);
        const showWorkplace =
          workplace && !(job.location || '').toLowerCase().includes(workplace.toLowerCase());
        const details = explainJobMatch(job, resumeProfile);
        const match = details?.score ?? null;
        const matchText =
          match === null
            ? 'text-text-secondary'
            : match >= 85
              ? 'text-success'
              : match >= 70
                ? 'text-primary'
                : 'text-sjsu-gold';

        return (
          <li key={job.id} className="border-b border-border-color last:border-0">
            <div className="group flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5 transition-colors hover:bg-bg-main/60">
              <button
                type="button"
                onClick={() => onOpen(job)}
                aria-label={`View details for ${job.title} at ${job.company}`}
                className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <CompanyLogo company={job.company} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[11.5px] font-semibold text-text-secondary">
                      {job.company}
                    </span>
                    {isNew && (
                      <span className="rounded-full bg-gold-soft px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.08em] text-text-primary">
                        New
                      </span>
                    )}
                    {status === 'applied' && <StatusBadge status="applied" />}
                    {status === 'interviewing' && <StatusBadge status="interviewing" />}
                    {status === 'offer' && <StatusBadge status="offer" />}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block font-display text-[16.5px] font-semibold leading-snug tracking-tight text-text-primary transition-colors group-hover:text-primary">
                    {job.title}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-text-secondary">
                    <span className="truncate">{job.location || 'Location not listed'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{jobTypeLabel(job.job_type)}</span>
                    {showWorkplace && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{workplace}</span>
                      </>
                    )}
                    {match !== null && (
                      <span
                        className={`rounded-full bg-bg-hover px-1.5 py-px text-[9.5px] font-semibold sm:hidden ${matchText}`}
                        title={
                          details?.matched.length
                            ? `Matched: ${details.matched.join(', ')}`
                            : 'Weighted resume keyword match'
                        }
                      >
                        {match}% match
                      </span>
                    )}
                  </span>
                </span>
              </button>

              <span className="hidden w-14 shrink-0 text-right sm:block">
                <span className={`block text-[13px] font-semibold leading-none ${matchText}`}>
                  {match === null ? '—' : `${match}%`}
                </span>
                <span className="mt-1 block text-[8px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
                  match
                </span>
              </span>

              <span className="hidden w-16 shrink-0 text-right text-[11px] text-text-secondary md:block">
                {posted ? postedText(posted) : ''}
              </span>

              <span className="ml-auto flex shrink-0 items-center gap-0.5 sm:ml-0 sm:gap-1">
                <button
                  type="button"
                  onClick={() => onOpenAi(job)}
                  aria-label={`AI fit read for ${job.title}`}
                  title="Open AI fit read"
                  className="inline-flex h-8 items-center justify-center gap-1 rounded-full px-2 text-primary transition-colors hover:bg-primary-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <Sparkles size={13} aria-hidden="true" />
                  <span className="text-[9px] font-semibold">AI</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleSaved(job)}
                  aria-pressed={saved}
                  aria-label={saved ? `Stop tracking ${job.title}` : `Save ${job.title}`}
                  title={saved ? 'Stop tracking this role' : 'Save this role'}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    saved
                      ? 'text-primary hover:bg-primary-soft'
                      : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                  }`}
                >
                  {saved ? (
                    <BookmarkCheck size={15} aria-hidden="true" />
                  ) : (
                    <Bookmark size={15} aria-hidden="true" />
                  )}
                </button>

                {job.apply_url && (
                  <a
                    href={job.apply_url}
                    target="_blank"
                    rel="noreferrer"
                    className="hidden h-8 items-center gap-1 rounded-full border border-border-color px-2.5 text-[10.5px] font-medium text-text-primary transition-colors hover:border-text-secondary hover:bg-bg-hover sm:inline-flex"
                  >
                    Apply <ArrowUpRight size={12} aria-hidden="true" />
                  </a>
                )}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
