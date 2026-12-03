import { ArrowUpRight } from 'lucide-react';
import type { Snapshot } from './lib/api';

// A bare 'YYYY-MM-DD' (page_last_updated) is a calendar day, not an instant.
// new Date() reads it as UTC midnight, which is the previous evening in San Jose,
// so it is formatted in UTC to keep the day SJSU printed. A full timestamp
// (verified_at) is an instant and is shown in Pacific time like the deadlines.
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function fmtDay(iso: string | null): string {
  if (!iso) return 'unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    timeZone: DATE_ONLY.test(iso) ? 'UTC' : 'America/Los_Angeles',
  });
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'source';
  }
}

/** One line per source: what it is, how fresh it is, and a link to SJSU's page. */
export default function AsOfBadge({ title, snapshot }: { title: string; snapshot: Snapshot | null }) {
  if (!snapshot) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-border-color py-2.5 text-[13px]">
      <span className="font-medium text-text-primary">{title}</span>
      <span className="text-text-secondary">
        {snapshot.page_last_updated ? <>SJSU updated {fmtDay(snapshot.page_last_updated)} · </> : null}
        checked {fmtDay(snapshot.verified_at)}
      </span>
      {snapshot.stale && (
        <span role="status" className="rounded-sm bg-gold-soft px-1.5 text-[12px] font-medium text-text-primary">
          May be out of date
        </span>
      )}
      {snapshot.source_url && (
        <a
          href={snapshot.source_url}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto inline-flex items-center gap-0.5 font-mono text-[12px] text-text-secondary transition-colors hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
        >
          {hostOf(snapshot.source_url)}
          <ArrowUpRight size={12} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}
