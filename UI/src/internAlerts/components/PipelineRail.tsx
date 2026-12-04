import { ArrowRight } from 'lucide-react';
import type { BoardJob } from '../types/jobs';
import {
  initials,
  statusLabel,
  tintFor,
  type TrackRecord,
  type TrackStatus,
} from '../lib/jobDisplay';

export interface PipelineCounts {
  saved: number;
  applied: number;
  interviewing: number;
  offer: number;
}

export interface NextAction {
  job: BoardJob;
  record: TrackRecord;
  text: string;
}

interface PipelineRailProps {
  counts: PipelineCounts;
  recent: Array<{ job: BoardJob; record: TrackRecord }>;
  nextAction: NextAction | null;
  onOpen: (job: BoardJob) => void;
  onViewAll: () => void;
  onBrowse: () => void;
}

const ROWS: Array<{ id: TrackStatus; dot: string }> = [
  { id: 'saved', dot: 'bg-text-secondary' },
  { id: 'applied', dot: 'bg-primary' },
  { id: 'interviewing', dot: 'bg-sjsu-gold' },
  { id: 'offer', dot: 'bg-success' },
];

export default function PipelineRail({
  counts,
  recent,
  nextAction,
  onOpen,
  onViewAll,
  onBrowse,
}: PipelineRailProps) {
  return (
    <aside className="space-y-4">
      <section className="rounded-2xl border border-border-color bg-bg-surface p-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display text-[19px] font-semibold tracking-tight text-text-primary">
            Your pipeline
          </h3>
          <button
            type="button"
            onClick={onViewAll}
            className="text-[12px] font-medium text-primary hover:underline"
          >
            View all
          </button>
        </div>

        <div className="mt-4 space-y-1">
          {ROWS.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={onViewAll}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${row.dot}`} aria-hidden="true" />
              <span className="text-[13px] text-text-primary">{statusLabel(row.id)}</span>
              <span className="ml-auto text-[13px] font-semibold text-text-primary">
                {counts[row.id]}
              </span>
            </button>
          ))}
        </div>

        {recent.length > 0 ? (
          <div className="mt-4 border-t border-border-color pt-3">
            <p className="kicker">Recently moved</p>
            <ul className="mt-2 space-y-1">
              {recent.slice(0, 3).map(({ job, record }) => (
                <li key={job.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(job)}
                    className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[9px] font-semibold text-text-primary ${tintFor(job.company)}`}
                    >
                      {initials(job.company)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] font-semibold text-text-primary">
                        {job.company}
                      </span>
                      <span className="block truncate text-[11px] text-text-secondary">
                        {job.title}
                      </span>
                    </span>
                    <span className="shrink-0 text-[9px] font-semibold uppercase tracking-[0.08em] text-text-secondary">
                      {statusLabel(record.status)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="mt-4 border-t border-border-color pt-3">
            <p className="text-[12px] leading-relaxed text-text-secondary">
              Nothing tracked yet. Save a role to start your pipeline.
            </p>
            <button
              type="button"
              onClick={onBrowse}
              className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
            >
              Browse roles
              <ArrowRight size={12} aria-hidden="true" />
            </button>
          </div>
        )}
      </section>

      {nextAction && (
        <section className="rounded-2xl border border-sjsu-gold/50 bg-gold-soft/40 p-5">
          <p className="kicker">Next step</p>
          <p className="mt-2 font-display text-[17px] font-semibold leading-snug text-text-primary">
            {nextAction.text}
          </p>
          <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
            {nextAction.job.company} · {nextAction.job.title}
          </p>
          <button
            type="button"
            onClick={() => onOpen(nextAction.job)}
            className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline"
          >
            Open role
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        </section>
      )}
    </aside>
  );
}
