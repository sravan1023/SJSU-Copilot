import type { ReactNode } from 'react';
import { RegistrationApiError } from './lib/api';

// Shared pieces of the Registration page: date helpers that treat
// 'YYYY-MM-DD' as a calendar day (never shifted by the viewer's timezone),
// and the small building blocks the three tabs have in common.

const DAY_MS = 86_400_000;

/** 'YYYY-MM-DD' as a UTC date, or null. */
export function parseDay(iso: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

function fmt(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions): string {
  const d = parseDay(iso);
  return d ? d.toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' }) : '';
}

/** 'Monday, December 7' */
export const fmtLong = (iso: string | null | undefined) => fmt(iso, { weekday: 'long', month: 'long', day: 'numeric' });
/** 'Dec 7' */
export const fmtShort = (iso: string | null | undefined) => fmt(iso, { month: 'short', day: 'numeric' });
/** 'December 2026' */
export const fmtMonth = (iso: string | null | undefined) => fmt(iso, { month: 'long', year: 'numeric' });
export const fmtWeekday = (iso: string | null | undefined) => fmt(iso, { weekday: 'short' });
export const dayOfMonth = (iso: string | null | undefined) => parseDay(iso)?.getUTCDate() ?? null;

/** Whole days from `from` to `to`, both 'YYYY-MM-DD'. */
export function daysBetween(from: string, to: string): number | null {
  const a = parseDay(from);
  const b = parseDay(to);
  return a && b ? Math.round((b.getTime() - a.getTime()) / DAY_MS) : null;
}

/** 'Today', 'Tomorrow', 'In 5 days', 'In 3 weeks'. Empty for the past. */
export function relativeDay(days: number | null): string {
  if (days == null || days < 0) return '';
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 14) return `In ${days} days`;
  if (days < 60) return `In ${Math.round(days / 7)} weeks`;
  return `In ${Math.round(days / 30)} months`;
}

/** Today in Pacific time as 'YYYY-MM-DD' (en-CA formats that way). */
export function pacificToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
}

/** '13:30:00' -> { t: '1:30', ap: 'PM' } */
function clock(t: string): { t: string; ap: string } {
  const [h, m] = t.split(':').map(Number);
  return { t: `${h % 12 || 12}:${String(m).padStart(2, '0')}`, ap: h < 12 ? 'AM' : 'PM' };
}

/** '10:30 – 11:45 AM', or '11:00 AM – 1:45 PM' across noon. */
export function fmtTimeRange(start: string | null, end: string | null): string {
  if (!start) return '';
  const a = clock(start);
  if (!end) return `${a.t} ${a.ap}`;
  const b = clock(end);
  return a.ap === b.ap ? `${a.t} – ${b.t} ${b.ap}` : `${a.t} ${a.ap} – ${b.t} ${b.ap}`;
}

/** A sentence a person can act on, for a failed registration request. */
export function failureText(e: unknown): string {
  if (e instanceof RegistrationApiError) {
    if (e.status === 503) return 'Registration info is temporarily unavailable.';
    if (e.status === 429) return 'Too many requests. Try again in a moment.';
    if (e.status === 422) return 'That search could not be understood. Check the filters and try again.';
    if (e.status === 0) return 'Could not reach the server. Check your connection and try again.';
    if (e.status === 401 || e.status === 403) return 'Your session has expired. Reload the app or sign in again.';
  }
  return 'Something went wrong. Try again.';
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

export const primaryBtn =
  'shrink-0 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-on-brand transition-colors hover:bg-brand-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg-input disabled:opacity-50';

export const textLink =
  'text-primary underline decoration-primary/30 underline-offset-4 transition-colors hover:decoration-sjsu-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm';

export function Notice({
  tone = 'info',
  children,
  action,
}: {
  tone?: 'info' | 'error' | 'warn';
  children: ReactNode;
  action?: ReactNode;
}) {
  const cls = {
    error: 'border-danger bg-danger-soft text-danger',
    warn: 'border-sjsu-gold bg-gold-soft/60 text-text-primary',
    info: 'border-border-color bg-bg-surface text-text-primary',
  }[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-l-2 px-4 py-3 text-sm ${cls}`}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

/** A tear-off calendar leaf: month strip, day number, weekday. */
export function DateTile({ iso, size = 'md' }: { iso: string | null; size?: 'md' | 'lg' }) {
  const d = parseDay(iso);
  if (!d) return null;
  const lg = size === 'lg';
  return (
    <div
      aria-hidden="true"
      className={`${lg ? 'w-24' : 'w-[4.5rem]'} shrink-0 overflow-hidden rounded-md border border-rule bg-bg-surface text-center shadow-[0_1px_0_var(--rule)]`}
    >
      <div className="bg-brand py-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-on-brand">
        {fmt(iso, { month: 'short' })}
      </div>
      <div className={`font-display font-semibold leading-none text-text-primary ${lg ? 'pt-2.5 text-[46px]' : 'pt-2 text-[32px]'}`}>
        {d.getUTCDate()}
      </div>
      <div className="pb-2 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-text-secondary">
        {fmtWeekday(iso)}
      </div>
    </div>
  );
}

/** Small section label with a hairline, used above lists. */
export function SectionLabel({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-1 flex items-end justify-between gap-4 border-b-[1.5px] border-rule pb-2">
      <h3 className="font-display text-xl font-semibold text-text-primary">{children}</h3>
      {aside}
    </div>
  );
}
