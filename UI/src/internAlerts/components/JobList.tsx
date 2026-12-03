import { ArrowUpRight } from 'lucide-react';
import type { SnapshotJob } from '../types/pipeline';

const DAY_MS = 86_400_000;

function field(job: SnapshotJob, key: string): string {
  const v = job.raw_record?.[key];
  return typeof v === 'string' ? v.trim() : '';
}

/** 'Today', 'Yesterday', '3 days ago', or 'Nov 28' past a week. */
function postedText(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return '';
  const posted = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today - posted) / DAY_MS);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(posted).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** The latest snapshot as a ruled list: rank, role, company, place, when, and a way to apply. */
export default function JobList({ jobs, newCount }: { jobs: SnapshotJob[]; newCount: number }) {
  if (jobs.length === 0) {
    return <p className="py-14 text-center font-display text-lg italic text-text-secondary">No roles in this category right now.</p>;
  }

  return (
    <ol className="border-t-[1.5px] border-rule">
      {jobs.map((job) => {
        const location = field(job, 'location');
        const salary = field(job, 'salary');
        const posted = field(job, 'posted_date');
        const isNew = job.rank_position <= newCount;
        return (
          <li key={job.id} className="border-b border-border-color">
            <a
              href={job.job_url}
              target="_blank"
              rel="noreferrer"
              className="group grid grid-cols-[2.5rem_1fr_auto] items-start gap-x-4 py-4 transition-colors hover:bg-bg-hover/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:grid-cols-[2.5rem_1fr_9rem_auto]"
            >
              <span className="pt-1 font-mono text-[13px] text-text-secondary">{String(job.rank_position).padStart(2, '0')}</span>

              <span className="min-w-0">
                <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span className="text-[13px] font-semibold text-text-primary">{job.company}</span>
                  {isNew && (
                    <span className="rounded-sm bg-gold-soft px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-[0.1em] text-text-primary">
                      New
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block font-display text-[18px] font-semibold leading-snug text-text-primary transition-colors group-hover:text-primary">
                  {job.title}
                </span>
                <span className="mt-1 block text-[13px] text-text-secondary">
                  {[location, salary].filter(Boolean).join(' · ') || 'Location not listed'}
                  {posted && <span className="sm:hidden"> · {postedText(posted)}</span>}
                </span>
              </span>

              <span className="hidden pt-1 text-right text-[13px] text-text-secondary sm:block">{posted ? postedText(posted) : ''}</span>

              <span className="inline-flex items-center gap-1 pt-1 text-[13px] font-medium text-primary">
                Apply
                <ArrowUpRight size={14} aria-hidden="true" className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
