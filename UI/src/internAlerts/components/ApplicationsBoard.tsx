import { ArrowRight, Briefcase } from 'lucide-react';
import type { BoardJob } from '../types/jobs';
import {
  initials,
  statusLabel,
  tintFor,
  updatedText,
  type TrackRecord,
  type TrackStatus,
} from '../lib/jobDisplay';

interface ApplicationsBoardProps {
  entries: Array<{ job: BoardJob; record: TrackRecord }>;
  onOpen: (job: BoardJob) => void;
  onSetStatus: (job: BoardJob, status: TrackStatus | null) => void;
  onBrowse: () => void;
}

const COLUMNS: Array<{ id: TrackStatus; hint: string; dot: string }> = [
  { id: 'saved', hint: 'Worth a closer look', dot: 'bg-text-secondary' },
  { id: 'applied', hint: 'Waiting to hear back', dot: 'bg-primary' },
  { id: 'interviewing', hint: 'In conversation', dot: 'bg-sjsu-gold' },
  { id: 'offer', hint: 'Decision time', dot: 'bg-success' },
];

export default function ApplicationsBoard({
  entries,
  onOpen,
  onSetStatus,
  onBrowse,
}: ApplicationsBoardProps) {
  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border-color bg-bg-surface px-6 py-14 text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-bg-hover text-text-secondary">
          <Briefcase size={19} aria-hidden="true" />
        </span>
        <p className="mt-4 font-display text-xl font-semibold text-text-primary">
          Your pipeline is empty.
        </p>
        <p className="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-text-secondary">
          Save a role to keep it here, then move it from Saved to Applied, Interviewing or
          Offer as things progress.
        </p>
        <button
          type="button"
          onClick={onBrowse}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          Browse roles
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {COLUMNS.map((column) => {
        const items = entries.filter((entry) => entry.record.status === column.id);

        return (
          <section
            key={column.id}
            className="rounded-2xl border border-border-color bg-bg-surface p-4"
            aria-labelledby={`pipeline-${column.id}`}
          >
            <div className="flex items-center gap-2">
              <span className={`h-1.5 w-1.5 rounded-full ${column.dot}`} aria-hidden="true" />
              <h3
                id={`pipeline-${column.id}`}
                className="text-[13px] font-semibold text-text-primary"
              >
                {statusLabel(column.id)}
              </h3>
              <span className="ml-auto rounded-full bg-bg-hover px-1.5 py-px text-[10px] font-semibold text-text-secondary">
                {items.length}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-text-secondary">{column.hint}</p>

            <div className="mt-3 space-y-2">
              {items.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border-color px-3 py-5 text-center text-[11px] leading-relaxed text-text-secondary">
                  Nothing here yet.
                </p>
              ) : (
                items.map(({ job, record }) => (
                  <article
                    key={job.id}
                    className="rounded-xl border border-border-color bg-bg-main p-3"
                  >
                    <button
                      type="button"
                      onClick={() => onOpen(job)}
                      className="w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <div className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[9px] font-semibold text-text-primary ${tintFor(job.company)}`}
                        >
                          {initials(job.company)}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[10.5px] font-semibold uppercase tracking-[0.08em] text-text-secondary">
                            {job.company}
                          </span>
                          <span className="mt-0.5 block text-[13px] font-semibold leading-snug text-text-primary">
                            {job.title}
                          </span>
                        </span>
                      </div>
                      <p className="mt-2 truncate text-[11px] text-text-secondary">
                        {job.location || 'Location not listed'}
                      </p>
                    </button>

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-color pt-2">
                      <span
                        className="truncate text-[9.5px] text-text-secondary"
                        title={record.updatedAt ? `Moved ${updatedText(record.updatedAt)}` : ''}
                      >
                        {record.updatedAt ? updatedText(record.updatedAt) : ''}
                      </span>
                      <select
                        value={record.status}
                        onChange={(event) =>
                          onSetStatus(job, (event.target.value || null) as TrackStatus | null)
                        }
                        aria-label={`Move ${job.title}`}
                        className="rounded-md border border-border-color bg-bg-surface px-1.5 py-1 text-[10px] text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <option value="saved">Saved</option>
                        <option value="applied">Applied</option>
                        <option value="interviewing">Interviewing</option>
                        <option value="offer">Offer</option>
                        <option value="">Remove</option>
                      </select>
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
