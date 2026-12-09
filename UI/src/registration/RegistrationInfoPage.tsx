import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { DeadlineWatchlist, WatchButton, useWatchlist, type Watchlist } from './DeadlineWatchlist';
import { SOURCE_NAME, watchable } from './lib/watchlist';
import AsOfBadge from './AsOfBadge';
import { RegistrationHeader, registrationWidth, type RegistrationTab } from './RegistrationHeader';
import { PlanWorkspace } from './planner/PlanWorkspace';
import {
  fetchDeadlines,
  fetchTerms,
  RegistrationApiError,
  type DeadlineEvent,
  type DeadlinesPayload,
  type TermsPayload,
} from './lib/api';
import {
  Notice,
  daysBetween,
  dayOfMonth,
  fmtLong,
  fmtMonth,
  fmtShort,
  fmtWeekday,
  pacificToday,
  relativeDay,
  textLink,
} from './shared';

const REGISTRAR_URL = 'https://www.sjsu.edu/registrar/';

type CategoryFilter = 'all' | 'registrar' | 'academic';
const FILTERS: { id: CategoryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'registrar', label: 'Registration' },
  { id: 'academic', label: 'Academic calendar' },
];
// -- Deadlines ---------------------------------------------------------------

/** One line of the timeline: an event, or the same event from both calendars. */
interface Row {
  id: string;
  /** SJSU's own wording, never rewritten. */
  label: string;
  dateRaw: string;
  start: string | null;
  end: string | null;
  passed: boolean;
  sources: DeadlineEvent['category'][];
  norm: string;
}

const normalize = (s: string) => s.toLowerCase().replace(/['’*]/g, '').replace(/[^a-z0-9]+/g, '');

/**
 * The registrar's and the academic calendar repeat many events ("Last Day of
 * Instruction", "Labor Day" / "Labor Day - Campus Closed"). Same start day and
 * one label a prefix of the other is one event: it is listed once, under the
 * fuller of the two labels, with both sources named.
 */
function buildRows(events: DeadlineEvent[]): Row[] {
  const sorted = [...events].sort((a, b) => (a.start_date ?? '9999').localeCompare(b.start_date ?? '9999'));
  const rows: Row[] = [];
  sorted.forEach((ev, i) => {
    const norm = normalize(ev.label_raw);
    const twin = rows.find(
      (r) =>
        r.start != null &&
        r.start === ev.start_date &&
        !r.sources.includes(ev.category) &&
        Math.min(norm.length, r.norm.length) >= 6 &&
        (r.norm.startsWith(norm) || norm.startsWith(r.norm)),
    );
    if (twin) {
      twin.sources.push(ev.category);
      if (norm.length > twin.norm.length) {
        Object.assign(twin, { label: ev.label_raw, dateRaw: ev.date_raw, end: ev.end_date, norm });
      }
      return;
    }
    rows.push({
      id: `${ev.category}-${i}`,
      label: ev.label_raw,
      dateRaw: ev.date_raw,
      start: ev.start_date,
      end: ev.end_date,
      passed: ev.passed,
      sources: [ev.category],
      norm,
    });
  });
  return rows;
}

/** 'Mon 7', '9 – 16', '25 – Jan 22'. */
function dayColumn(row: Row): string {
  if (!row.start) return '—';
  const d1 = dayOfMonth(row.start);
  if (!row.end || row.end === row.start) return `${fmtWeekday(row.start)} ${d1}`;
  if (row.end.slice(0, 7) === row.start.slice(0, 7)) return `${d1} – ${dayOfMonth(row.end)}`;
  return `${d1} – ${fmtShort(row.end)}`;
}

function TimelineRow({ row, today, isNext, action }: { row: Row; today: string; isNext: boolean; action: ReactNode }) {
  const inProgress = !row.passed && !!row.start && !!row.end && row.start < today && today <= row.end;
  const until = row.start ? daysBetween(today, row.start) : null;
  let when = '';
  if (inProgress) when = `Ends ${fmtShort(row.end)}`;
  else if (!row.passed && until != null && until <= 45) when = relativeDay(until);

  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-border-color py-3 sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:gap-x-5">
      <div className={`col-start-1 row-start-1 self-start text-sm tabular-nums ${isNext ? 'font-semibold text-primary' : 'text-text-secondary'}`}>
        {row.start ? <time dateTime={row.start} title={row.dateRaw}>{dayColumn(row)}</time> : row.dateRaw}
      </div>
      <div className="min-w-0">
        <p className={`wrap-break-word text-[15px] font-medium ${row.passed ? 'text-text-secondary' : 'text-text-primary'}`}>
          {row.label}
        </p>
        <p className="mt-0.5 text-xs text-text-secondary">
          {row.sources.map((s) => SOURCE_NAME[s]).join(' · ')}
          {(when || isNext) && <span className={isNext ? 'font-medium text-primary' : undefined}> · {when || 'Next'}</span>}
        </p>
      </div>
      <div className="col-start-2 row-span-2 row-start-1 justify-self-end sm:col-start-3 sm:row-span-1">{action}</div>
    </li>
  );
}

export function DeadlinesTab({ term, today, store, load = fetchDeadlines }: {
  term?: string; today: string; store: Watchlist; load?: typeof fetchDeadlines;
}) {
  const [data, setData] = useState<DeadlinesPayload | null>(null);
  const [error, setError] = useState<RegistrationApiError | Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [showPassed, setShowPassed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    setShowPassed(false);
    load(term, ac.signal)
      .then((d) => {
        if (ac.signal.aborted) return;
        setData(d);
        setLoading(false);
      })
      .catch((e) => {
        if (ac.signal.aborted) return;
        setError(e);
        setLoading(false);
      });
    return () => ac.abort();
  }, [term, attempt, load]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const rows = useMemo(
    () => buildRows(data?.events ?? []).filter(r => filter === 'all' || r.sources.includes(filter)),
    [data, filter],
  );
  const passedCount = rows.filter((r) => r.passed).length;
  const upcoming = rows.filter((r) => !r.passed);
  const next = upcoming.find((r) => r.start && r.start >= today) ?? null;
  const shown = showPassed ? rows : upcoming;

  // Month sections, in date order; undated events last.
  const months = useMemo(() => {
    const out: { key: string; title: string; rows: Row[] }[] = [];
    for (const r of shown) {
      const key = r.start ? r.start.slice(0, 7) : 'undated';
      let m = out.find((x) => x.key === key);
      if (!m) {
        m = { key, title: r.start ? fmtMonth(r.start) : 'Other dates', rows: [] };
        out.push(m);
      }
      m.rows.push(r);
    }
    return out;
  }, [shown]);

  const status = error instanceof RegistrationApiError ? error.status : null;

  if ((term && data?.term !== term && !error) || (loading && !data)) {
    return (
      <div role="status" aria-label="Loading deadlines" className="animate-pulse space-y-4">
        <div className="h-7 w-40 rounded bg-bg-hover/60" />
        {[1, 2, 3, 4].map((i) => <div key={i} className="h-12 rounded bg-bg-hover/40" />)}
      </div>
    );
  }

  if (error) {
    return (
      <Notice
        tone="error"
        action={
          <button type="button" onClick={retry} className="rounded-md border border-danger/40 px-3 py-1 text-sm font-medium hover:bg-bg-surface">
            Try again
          </button>
        }
      >
        {status === 503 ? (
          <>Registration info is temporarily unavailable. See <a href={REGISTRAR_URL} target="_blank" rel="noopener noreferrer" className="underline">SJSU&apos;s registrar page</a>.</>
        ) : status === 429 ? 'Too many requests. Try again in a moment.'
          : status === 0 ? 'Could not reach the server. Check your connection.'
          : status === 401 || status === 403 ? 'Your session has expired. Reload the app or sign in again.'
          : 'Something went wrong loading deadlines.'}
      </Notice>
    );
  }

  if (!data) return null;

  if (data.status === 'not_loaded') {
    return (
      <Notice>
        SJSU&apos;s calendar for {data.label} hasn&apos;t been loaded yet. See{' '}
        <a href={REGISTRAR_URL} target="_blank" rel="noopener noreferrer" className={textLink}>the registrar&apos;s page</a>.
      </Notice>
    );
  }

  const stale = data.snapshot?.stale || data.academic_snapshot?.stale;

  return (
    <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`} aria-busy={loading}>
      {store.error && <Notice tone="error">{store.error}</Notice>}
      {stale && (
        <div className="mb-6">
          <Notice tone="warn">SJSU may have changed these dates since we last checked. The source pages are linked below.</Notice>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b border-border-color pb-3">
        <h2 className="font-display text-xl font-semibold tracking-tight">{showPassed ? 'All dates' : 'Upcoming dates'}</h2>
        <div role="group" aria-label="Filter by calendar" className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
              className={`rounded-md px-2.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-primary ${filter === f.id
                ? 'bg-bg-hover font-semibold text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {!data.academic_snapshot && filter !== 'registrar' && (
        <p className="mt-3 text-xs text-text-secondary">The academic calendar isn&apos;t loaded for this term, so only registrar dates are shown.</p>
      )}

      {passedCount > 0 && (
        <button
          type="button"
          aria-expanded={showPassed}
          onClick={() => setShowPassed((v) => !v)}
          className="mt-3 inline-flex items-center gap-1 text-[13px] text-text-secondary transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
        >
          <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${showPassed ? 'rotate-180' : ''}`} />
          {showPassed ? 'Hide' : 'Show'} {passedCount} earlier {passedCount === 1 ? 'date' : 'dates'}
        </button>
      )}

      {shown.length === 0 && (
        <p className="py-5 text-sm text-text-secondary">{rows.length ? 'No upcoming dates.' : 'No dates for this term and filter.'}</p>
      )}

      <div>
        {months.map((m) => (
          <section key={m.key} className="mt-5 sm:mt-6" aria-labelledby={`month-${m.key}`}>
            <h3 id={`month-${m.key}`} className="border-b border-border-color pb-2 text-sm font-semibold">{m.title}</h3>
            <ul>
              {m.rows.map((r) => {
                const firstUpcoming = showPassed && passedCount > 0 && r === upcoming[0];
                return (
                  <TodayAware key={r.id} show={firstUpcoming} today={today}>
                    <TimelineRow row={r} today={today} isNext={r === next} action={<WatchButton item={watchable(r,data)} store={store}/>} />
                  </TodayAware>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {(data.snapshot || data.academic_snapshot) && <details className="mt-6 text-sm">
        <summary className="w-fit cursor-pointer rounded-sm font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary">Calendar sources</summary>
        <AsOfBadge title="Registrar calendar" snapshot={data.snapshot} />
        <AsOfBadge title="Academic calendar" snapshot={data.academic_snapshot} />
      </details>}
    </div>
  );
}

/** With earlier dates shown, a gold "Today" rule marks where the past ends. */
function TodayAware({ show, today, children }: { show: boolean; today: string; children: ReactNode }) {
  if (!show) return <>{children}</>;
  return (
    <>
      <li aria-label={`Today, ${fmtLong(today)}`} className="flex items-center gap-3 py-2">
        <span className="text-xs font-semibold text-primary">Today · {fmtShort(today)}</span>
        <span aria-hidden="true" className="h-px flex-1 bg-border-color" />
      </li>
      {children}
    </>
  );
}

// -- Page --------------------------------------------------------------------

interface TermOption {
  term: string;
  label: string;
  loaded: boolean;
}

function TermPicker({ options, value, onChange }: { options: TermOption[]; value?: string; onChange: (t: string) => void }) {
  if (options.length === 0) return null;
  return (
    <div className="relative max-w-full">
      <select
        aria-label="Term"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 max-w-full cursor-pointer appearance-none rounded-md border border-border-color bg-bg-surface pl-3 pr-8 text-sm font-medium text-text-primary focus-visible:outline-2 focus-visible:outline-primary"
      >
        {options.map((o) => (
          <option key={o.term} value={o.term}>
            {o.label}{o.loaded ? '' : ' (not loaded)'}
          </option>
        ))}
      </select>
      <ChevronDown size={15} aria-hidden="true" className="pointer-events-none absolute right-2.5 top-2.5 text-text-secondary" />
    </div>
  );
}

export default function RegistrationInfoPage({ onBack, onOpenMap, storageOwner = 'guest' }: { storageOwner?: string; onBack: () => void; onOpenMap?: (code: string) => void }) {
  const store = useWatchlist(storageOwner);
  const [tab, setTab] = useState<RegistrationTab>('deadlines');
  const [terms, setTerms] = useState<TermsPayload | null>(null);
  // Undefined until the person picks one: the server answers for this semester.
  const [term, setTerm] = useState<string | undefined>(undefined);

  // The term list only feeds the picker; every tab still works without it.
  useEffect(() => {
    const ac = new AbortController();
    fetchTerms(ac.signal)
      .then((t) => { if (!ac.signal.aborted) setTerms(t); })
      .catch(() => {});
    return () => ac.abort();
  }, []);

  const options = useMemo<TermOption[]>(() => {
    if (!terms) return [];
    const out = new Map<string, TermOption>();
    if (terms.this.term && terms.this.label) out.set(terms.this.term, { term: terms.this.term, label: terms.this.label, loaded: terms.this.loaded });
    if (terms.next.term && terms.next.label) out.set(terms.next.term, { term: terms.next.term, label: terms.next.label, loaded: terms.next.loaded });
    for (const t of terms.terms) if (!out.has(t.term)) out.set(t.term, { term: t.term, label: t.label, loaded: true });
    return [...out.values()];
  }, [terms]);

  const shownTerm = term ?? terms?.this.term ?? undefined;
  const today = terms?.today ?? pacificToday();

  return (
    <section aria-labelledby="reg-heading" className="flex h-full min-h-0 min-w-0 w-full flex-col bg-bg-main text-text-primary transition-colors duration-300">
      <RegistrationHeader tab={tab} onTab={setTab} onBack={onBack}
        term={tab !== 'watchlist' && <TermPicker options={options} value={shownTerm} onChange={setTerm} />} />

      <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className={`${registrationWidth} pb-8 pt-5 sm:pt-7`}>
          <div id="reg-panel-deadlines" role="tabpanel" aria-labelledby="reg-tab-deadlines" hidden={tab !== 'deadlines'}>
            <DeadlinesTab term={term} today={today} store={store} />
          </div>
          <div id="reg-panel-watchlist" role="tabpanel" aria-labelledby="reg-tab-watchlist" hidden={tab !== 'watchlist'}>
            {tab === 'watchlist' && <DeadlineWatchlist store={store} onBrowse={() => setTab('deadlines')} />}
          </div>
          <PlanWorkspace key={storageOwner + ':' + shownTerm} term={shownTerm} owner={storageOwner} tab={tab}
            onTab={setTab} onOpenMap={onOpenMap} />

          <p className="mt-8 border-t border-border-color pt-3 text-xs text-text-secondary">
            <a href={REGISTRAR_URL} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-0.5 ${textLink}`}>
              Registrar <ArrowUpRight size={11} aria-hidden="true" />
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}
