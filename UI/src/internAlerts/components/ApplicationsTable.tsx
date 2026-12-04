import { useMemo, useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import type { BoardJob } from '../types/jobs';
import {
  initials,
  statusLabel,
  tintFor,
  updatedText,
  type TrackRecord,
  type TrackStatus,
} from '../lib/jobDisplay';

interface ApplicationsTableProps {
  entries: Array<{ job: BoardJob; record: TrackRecord }>;
  resumeReady: boolean;
  onOpen: (job: BoardJob) => void;
  onOpenTracker: () => void;
}

type Filter = 'all' | TrackStatus;

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'saved', label: 'Saved' },
  { id: 'applied', label: 'Submitted' },
  { id: 'interviewing', label: 'In flight' },
  { id: 'offer', label: 'Offer' },
];

const STATUS_TONE: Record<TrackStatus, string> = {
  saved: 'bg-bg-hover text-text-secondary',
  applied: 'bg-primary-soft text-primary',
  interviewing: 'bg-gold-soft text-text-primary',
  offer: 'bg-success-soft text-success',
};

/** Tsenta-style applications table under the top matches. */
export default function ApplicationsTable({
  entries,
  resumeReady,
  onOpen,
  onOpenTracker,
}: ApplicationsTableProps) {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');

  const counts = useMemo(() => {
    const out: Record<Filter, number> = {
      all: entries.length,
      saved: 0,
      applied: 0,
      interviewing: 0,
      offer: 0,
    };
    for (const entry of entries) out[entry.record.status] += 1;
    return out;
  }, [entries]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filter !== 'all' && entry.record.status !== filter) return false;
      if (!needle) return true;
      return `${entry.job.company} ${entry.job.title}`.toLowerCase().includes(needle);
    });
  }, [entries, filter, query]);

  return (
    <section aria-labelledby="all-applications" className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3
          id="all-applications"
          className="font-display text-[24px] font-semibold leading-tight tracking-tight text-text-primary"
        >
          All applications
        </h3>
        <button
          type="button"
          onClick={onOpenTracker}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border-color bg-bg-surface px-3 text-[11px] font-medium text-text-primary transition-colors hover:border-text-secondary"
        >
          Open tracker <ArrowUpRight size={12} aria-hidden="true" />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                aria-pressed={active}
                className={`inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border-color bg-bg-surface text-text-secondary hover:text-text-primary'
                }`}
              >
                {item.label} {counts[item.id]}
              </button>
            );
          })}
        </div>
        <label className="relative ml-auto block min-w-[12rem]">
          <Search
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search company…"
            className="h-8 w-full rounded-full border border-border-color bg-bg-surface pl-7 pr-3 text-[11px] text-text-primary placeholder:text-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>
      </div>

      <div className="mt-3 overflow-x-auto rounded-2xl border border-border-color bg-bg-surface">
        <table className="w-full min-w-[42rem] border-collapse text-left">
          <thead>
            <tr className="border-b border-border-color text-[10px] uppercase tracking-[0.12em] text-text-secondary">
              <th className="px-4 py-2.5 font-semibold">Company</th>
              <th className="px-4 py-2.5 font-semibold">Resume</th>
              <th className="px-4 py-2.5 font-semibold">Status</th>
              <th className="px-4 py-2.5 font-semibold">Updated</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-[12px] text-text-secondary">
                  {entries.length === 0
                    ? 'No applications yet. Save a role from the top matches or All roles.'
                    : 'No applications match this filter.'}
                </td>
              </tr>
            ) : (
              rows.map(({ job, record }) => (
                <tr key={job.id} className="border-b border-border-color last:border-0">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => onOpen(job)}
                      className="flex min-w-0 items-center gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold text-text-primary ${tintFor(job.company)}`}
                      >
                        {initials(job.company)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[12px] font-semibold text-text-primary">
                          {job.company}
                        </span>
                        <span className="block truncate text-[11px] text-text-secondary">
                          {job.title}
                        </span>
                      </span>
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        resumeReady
                          ? 'bg-success-soft text-success'
                          : 'bg-danger-soft text-danger'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${resumeReady ? 'bg-success' : 'bg-danger'}`}
                      />
                      {resumeReady ? 'Ready' : 'Missing'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_TONE[record.status]}`}
                    >
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                      {statusLabel(record.status)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[11px] text-text-secondary">
                    {record.updatedAt ? updatedText(record.updatedAt) : ''}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
