import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronDown } from 'lucide-react';
import AsOfBadge from './AsOfBadge';
import { ClassSearchTab, FinalExamTab } from './ClassTabs';
import {
  fetchDeadlines,
  fetchTerms,
  RegistrationApiError,
  type DeadlineEvent,
  type DeadlinesPayload,
  type TermsPayload,
} from './lib/api';
import {
  DateTile,
  Notice,
  SectionLabel,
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

// Add future tabs (payments) here.
const TABS = [
  { id: 'deadlines', label: 'Deadlines' },
  { id: 'classes', label: 'Class search' },
  { id: 'exams', label: 'Final exams' },
] as const;
type TabId = (typeof TABS)[number]['id'];

type CategoryFilter = 'all' | 'registrar' | 'academic';
const FILTERS: { id: CategoryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'registrar', label: 'Registration' },
  { id: 'academic', label: 'Academic calendar' },
];
const SOURCE_NAME: Record<DeadlineEvent['category'], string> = {
  registrar: 'Registrar',
  academic: 'Academic calendar',
};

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

function TimelineRow({ row, today, isNext }: { row: Row; today: string; isNext: boolean }) {
  const inProgress = !row.passed && !!row.start && !!row.end && row.start < today && today <= row.end;
  const until = row.start ? daysBetween(today, row.start) : null;
  let when = '';
  if (inProgress) when = `Now · ends ${fmtShort(row.end)}`;
  else if (!row.passed && until != null && until <= 45) when = relativeDay(until);

  return (
    <li
      className={`relative grid grid-cols-[5.5rem_1fr] gap-x-4 border-b border-border-color py-3 sm:grid-cols-[6.5rem_1fr_auto] ${
        row.passed ? 'text-text-secondary' : ''
      }`}
    >
      {isNext && <span aria-hidden="true" className="absolute -left-4 top-[1.15rem] h-2 w-2 rounded-full bg-sjsu-gold" />}
      <span
        className={`pt-px font-mono text-[13px] tabular-nums ${row.passed ? '' : 'text-text-primary'}`}
        title={`SJSU prints: ${row.dateRaw}`}
      >
        {row.start ? dayColumn(row) : row.dateRaw}
      </span>
      <div className="min-w-0">
        <p className={`break-words text-[15px] leading-snug ${row.passed ? '' : 'text-text-primary'} ${isNext ? 'font-semibold' : ''}`}>
          {row.label}
        </p>
        <p className="mt-0.5 text-xs text-text-secondary">
          {row.sources.map((s) => SOURCE_NAME[s]).join(' · ')}
          {when && <span className="sm:hidden"> · {when}</span>}
        </p>
      </div>
      <span
        className={`hidden whitespace-nowrap pt-px text-right text-[13px] sm:block ${
          inProgress ? 'font-medium text-text-primary' : until != null && until <= 7 ? 'font-medium text-primary' : 'text-text-secondary'
        }`}
      >
        {when}
      </span>
    </li>
  );
}

function NextUp({ row, today }: { row: Row; today: string }) {
  const until = row.start ? daysBetween(today, row.start) : null;
  const ranged = row.end && row.end !== row.start;
  return (
    <section aria-label="Next date" className="mb-12 flex items-center gap-6 rounded-lg border border-border-color bg-bg-surface p-5 sm:p-6">
      <DateTile iso={row.start} size="lg" />
      <div className="min-w-0">
        <p className="kicker">
          Next up{until != null && <> · <span className="text-primary">{relativeDay(until)}</span></>}
        </p>
        <p className="mt-1.5 break-words font-display text-[26px] font-semibold leading-tight text-text-primary sm:text-[30px]">
          {row.label}
        </p>
        <p className="mt-1.5 text-sm text-text-secondary">
          {fmtLong(row.start)}
          {ranged && <> – {fmtLong(row.end)}</>}
        </p>
      </div>
    </section>
  );
}

function DeadlinesTab({ term, today }: { term?: string; today: string }) {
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
    fetchDeadlines(term, ac.signal)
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
  }, [term, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const rows = useMemo(
    () => buildRows((data?.events ?? []).filter((e) => filter === 'all' || e.category === filter)),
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

  if (loading && !data) {
    return (
      <div role="status" aria-label="Loading deadlines" className="animate-pulse space-y-4">
        <div className="h-36 rounded-lg bg-bg-hover/60" />
        {[1, 2, 3, 4].map((i) => <div key={i} className="h-10 rounded bg-bg-hover/40" />)}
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
      {stale && (
        <div className="mb-6">
          <Notice tone="warn">SJSU may have changed these dates since we last checked. The source pages are linked below.</Notice>
        </div>
      )}

      {next && <NextUp row={next} today={today} />}

      <SectionLabel
        aside={
          <div role="group" aria-label="Show" className="flex gap-4">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`text-[13px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm ${
                  filter === f.id
                    ? 'font-semibold text-text-primary underline decoration-sjsu-gold decoration-2 underline-offset-[6px]'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        }
      >
        {data.label} calendar
      </SectionLabel>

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

      {rows.length === 0 && (
        <p className="py-10 text-center font-display text-lg italic text-text-secondary">No dates for this term and filter.</p>
      )}

      <div className="pl-4">
        {months.map((m) => (
          <section key={m.key} className="mt-8" aria-labelledby={`month-${m.key}`}>
            <h4 id={`month-${m.key}`} className="kicker -ml-4 mb-1">{m.title}</h4>
            <ul>
              {m.rows.map((r) => {
                const firstUpcoming = showPassed && passedCount > 0 && r === upcoming[0];
                return (
                  <TodayAware key={r.id} show={firstUpcoming} today={today}>
                    <TimelineRow row={r} today={today} isNext={r === next} />
                  </TodayAware>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <div className="mt-14">
        <p className="kicker mb-1">Sources</p>
        <AsOfBadge title="Registrar calendar" snapshot={data.snapshot} />
        <AsOfBadge title="Academic calendar" snapshot={data.academic_snapshot} />
      </div>
    </div>
  );
}

/** With earlier dates shown, a gold "Today" rule marks where the past ends. */
function TodayAware({ show, today, children }: { show: boolean; today: string; children: ReactNode }) {
  if (!show) return <>{children}</>;
  return (
    <>
      <li aria-label={`Today, ${fmtLong(today)}`} className="-ml-4 flex items-center gap-3 py-2">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-text-primary">Today · {fmtShort(today)}</span>
        <span aria-hidden="true" className="h-[2px] flex-1 bg-sjsu-gold" />
      </li>
      {children}
    </>
  );
}

// -- Page --------------------------------------------------------------------

interface TermOption {
  term: string;
  label: string;
  tag: string;
  loaded: boolean;
}

function TermPicker({ options, value, onChange }: { options: TermOption[]; value?: string; onChange: (t: string) => void }) {
  if (options.length === 0) return null;
  if (options.length > 3) {
    return (
      <select
        aria-label="Term"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-full border border-border-color bg-bg-input px-3.5 py-1.5 text-sm text-text-primary focus:outline-none focus:border-primary"
      >
        {options.map((o) => (
          <option key={o.term} value={o.term}>
            {o.label}{o.tag ? ` (${o.tag.toLowerCase()})` : ''}{o.loaded ? '' : ' — not loaded'}
          </option>
        ))}
      </select>
    );
  }
  return (
    <div role="radiogroup" aria-label="Term" className="flex rounded-full border border-border-color bg-bg-surface p-0.5">
      {options.map((o) => {
        const on = o.term === value;
        return (
          <button
            key={o.term}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.term)}
            className={`rounded-full px-3.5 py-1.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              on ? 'bg-brand font-medium text-on-brand' : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {o.label}
            {o.tag && <span className={`ml-1.5 text-[11px] ${on ? 'opacity-70' : 'opacity-80'}`}>{o.tag}</span>}
          </button>
        );
      })}
    </div>
  );
}

export default function RegistrationInfoPage({ onBack, onOpenMap }: { onBack: () => void; onOpenMap?: (code: string) => void }) {
  const [tab, setTab] = useState<TabId>('deadlines');
  const [terms, setTerms] = useState<TermsPayload | null>(null);
  // Undefined until the person picks one: the server answers for this semester.
  const [term, setTerm] = useState<string | undefined>(undefined);
  const [examRequest, setExamRequest] = useState<{ num: number; nonce: number } | null>(null);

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
    if (terms.this.term && terms.this.label) out.set(terms.this.term, { term: terms.this.term, label: terms.this.label, tag: 'Now', loaded: terms.this.loaded });
    if (terms.next.term && terms.next.label) out.set(terms.next.term, { term: terms.next.term, label: terms.next.label, tag: 'Next', loaded: terms.next.loaded });
    for (const t of terms.terms) if (!out.has(t.term)) out.set(t.term, { term: t.term, label: t.label, tag: '', loaded: true });
    return [...out.values()];
  }, [terms]);

  const shownTerm = term ?? terms?.this.term ?? undefined;
  const today = terms?.today ?? pacificToday();

  const findExam = useCallback((num: number) => {
    setExamRequest({ num, nonce: Date.now() });
    setTab('exams');
  }, []);

  const wrap = 'mx-auto w-full max-w-4xl px-5 md:px-10';

  return (
    <section aria-labelledby="reg-heading" className="flex h-full min-h-0 min-w-0 w-full flex-col bg-bg-main text-text-primary transition-colors duration-300">
      <header className="border-b border-border-color">
        <div className={`${wrap} pt-5`}>
          <button
            type="button"
            onClick={onBack}
            className="mb-4 inline-flex items-center gap-1.5 text-sm text-text-secondary transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            Back to chat
          </button>
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div>
              <p className="kicker">San José State · Services</p>
              <h2 id="reg-heading" className="mt-1 font-display text-[40px] font-semibold leading-none tracking-tight">
                Registration
              </h2>
            </div>
            <TermPicker options={options} value={shownTerm} onChange={setTerm} />
          </div>
          <div role="tablist" aria-label="Registration sections" className="mt-6 flex gap-7">
            {TABS.map((t) => (
              <button
                key={t.id}
                id={`reg-tab-${t.id}`}
                role="tab"
                type="button"
                aria-selected={tab === t.id}
                aria-controls={`reg-panel-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`-mb-px border-b-2 pb-3 text-[15px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-t-sm ${
                  tab === t.id
                    ? 'border-sjsu-gold font-semibold text-text-primary'
                    : 'border-transparent text-text-secondary hover:text-text-primary'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className={`${wrap} py-10`}>
          {/* All three stay mounted, so a search survives a trip to another tab. */}
          <div id="reg-panel-deadlines" role="tabpanel" aria-labelledby="reg-tab-deadlines" hidden={tab !== 'deadlines'}>
            <DeadlinesTab term={term} today={today} />
          </div>
          <div id="reg-panel-classes" role="tabpanel" aria-labelledby="reg-tab-classes" hidden={tab !== 'classes'}>
            <ClassSearchTab term={term} onFindExam={findExam} onOpenMap={onOpenMap} />
          </div>
          <div id="reg-panel-exams" role="tabpanel" aria-labelledby="reg-tab-exams" hidden={tab !== 'exams'}>
            <FinalExamTab term={term} request={examRequest} />
          </div>

          <p className="mt-16 border-t border-border-color pt-4 text-xs text-text-secondary">
            Copied from SJSU&apos;s published pages. MySJSU is the official record of your enrollment.{' '}
            <a href={REGISTRAR_URL} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-0.5 ${textLink}`}>
              Registrar <ArrowUpRight size={11} aria-hidden="true" />
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}
