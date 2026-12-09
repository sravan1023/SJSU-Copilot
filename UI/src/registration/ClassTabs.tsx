import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowUpRight, ChevronDown, Search } from 'lucide-react';
import AsOfBadge from './AsOfBadge';
import { meetingsOf } from './planner/schedule';
import { buildingForRoom } from '../campusMap/buildings';
import { TAGS } from '../config/requirementTags';
import {
  fetchClasses,
  type ClassSection,
  type ClassesPayload,
} from './lib/api';
import {
  Notice,
  failureText,
  fmtTimeRange,
  isAbort,
  primaryBtn,
  textLink,
} from './shared';

const MODES = ['In Person', 'Hybrid', 'Fully Online'] as const;
const EXAMPLES = ['CS 146', 'MATH 30', 'ENGL 1A', 'machine learning'];

function unitsText(c: ClassSection): string {
  if (c.units_min == null) return '';
  const n = (v: number) => String(Number(v));
  return c.units_min === c.units_max ? `${n(c.units_min)} units` : `${n(c.units_min)}–${n(c.units_max ?? c.units_min)} units`;
}

function fmtChecked(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' });
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
}) {
  return (
    <label
      className="relative inline-flex min-h-8 max-w-full items-center rounded-md border border-border-color bg-bg-surface py-1 pl-2.5 pr-7 text-xs focus-within:outline-2 focus-within:outline-primary"
    >
      <span className="mr-1.5 text-text-secondary">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`cursor-pointer appearance-none truncate bg-transparent font-medium text-text-primary focus:outline-none ${value ? 'max-w-[10rem]' : 'w-8'}`}
      >
        {children}
      </select>
      <ChevronDown size={13} aria-hidden="true" className="pointer-events-none absolute right-2.5 text-text-secondary" />
    </label>
  );
}

function Seats({ n }: { n: number | null }) {
  if (n == null) return <span className="text-text-secondary">Seats unknown</span>;
  if (n === 0) return <span className="text-text-secondary">Full</span>;
  return <span className="font-medium text-success">{n} open</span>;
}

type Group = { key: string; title: string | null; sections: ClassSection[]; notes: string | null };

function groupByCourse(classes: ClassSection[]): Group[] {
  const groups: Group[] = [];
  for (const c of classes) {
    const last = groups[groups.length - 1];
    if (last && last.key === c.course_key && last.title === c.title) last.sections.push(c);
    else groups.push({ key: c.course_key, title: c.title, sections: [c], notes: null });
  }
  // A note every section shares is said once, under the course.
  for (const g of groups) {
    const first = g.sections[0].notes;
    if (first && g.sections.every((s) => s.notes === first)) g.notes = first;
  }
  return groups;
}

/** A room, as a link to its building on the campus map when the building is known. */
function Room({ room, onOpenMap }: { room: string; onOpenMap?: (code: string) => void }) {
  const b = onOpenMap ? buildingForRoom(room) : null;
  if (!b || !onOpenMap) return <>{room}</>;
  return (
    <button type="button" onClick={() => onOpenMap(b.code)} title={`${b.name} on the campus map`} className={textLink}>
      {room}
    </button>
  );
}

type PlanActions = { planName: string; selected: number[]; add: (section: ClassSection) => void };
function CourseGroup({ g, onOpenMap, planner }: { g: Group; onOpenMap?: (code: string) => void; planner?: PlanActions }) {
  const head = g.sections[0];
  const meta = [unitsText(head), head.satisfies_raw].filter(Boolean).join(' · ');
  return (
    <section className="mb-6" aria-label={`${g.key} ${g.title ?? ''}`}>
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 border-b border-border-color pb-2">
        <h3 className="text-base font-semibold text-text-primary">
          <span className="mr-2 text-primary">{g.key}</span>{g.title}
        </h3>
        {meta && <span className="text-xs text-text-secondary">{meta}</span>}
      </div>
      {g.notes && <p className="mt-2 text-sm text-text-secondary">{g.notes}</p>}
      <ul className="divide-y divide-border-color border-b border-border-color">
        {g.sections.map((c) => {
          const meetings = meetingsOf(c);
          const added = planner?.selected.includes(c.class_number);
          const details = [c.instructor || 'Staff', c.mode, c.type].filter(Boolean).join(' · ');
          return (
            <li key={c.class_number} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 py-3 sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:gap-x-5">
              <div className="col-start-1 row-start-1 min-w-0">
                <p className="text-sm font-medium">Section {c.section ?? 'TBA'}</p>
                <p className="mt-0.5 font-mono text-xs text-text-secondary">#{c.class_number}</p>
              </div>
              <div className="col-start-1 row-start-2 min-w-0 sm:col-start-2 sm:row-start-1">
                {meetings.map((m, i) => {
                  const room = m.location ?? (meetings.length === 1 ? c.location : null);
                  return (
                    <div key={i} className="flex flex-wrap items-baseline gap-x-3 text-sm">
                      <span>{m.start_time ? `${m.days ?? ''} ${fmtTimeRange(m.start_time, m.end_time)}`.trim() : `${m.days && m.days !== 'TBA' ? `${m.days} · ` : ''}Time TBA`}</span>
                      {room && <span className="text-xs text-text-secondary"><Room room={room} onOpenMap={onOpenMap} /></span>}
                    </div>
                  );
                })}
                <p className="mt-1 text-xs text-text-secondary">{details}</p>
                {!g.notes && c.notes && <p className="mt-1 text-xs text-text-secondary">{c.notes}</p>}
              </div>
              <div className="col-start-2 row-span-2 row-start-1 flex flex-col items-end justify-center gap-1.5 text-xs sm:col-start-3 sm:row-span-1">
                <Seats n={c.open_seats} />
                {planner && (
                  <button type="button"
                    aria-label={`${added ? 'Added' : 'Add'} ${c.course_key} #${c.class_number} to Plan ${planner.planName}`}
                    disabled={added} onClick={() => planner.add(c)}
                    className="min-h-8 min-w-16 rounded-md border border-border-color bg-bg-surface px-2.5 text-sm font-medium text-primary hover:border-primary focus-visible:outline-2 focus-visible:outline-primary disabled:border-transparent disabled:bg-bg-hover disabled:text-text-secondary">
                    {added ? 'Added' : 'Add'}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}


type ClassForm = { q: string; ge: string; mode: string; openOnly: boolean };

export function ClassSearchTab({ term, onOpenMap, planner, searchClasses = fetchClasses, examples = EXAMPLES }: {
  term?: string; onOpenMap?: (code: string) => void;
  planner?: PlanActions; searchClasses?: typeof fetchClasses; examples?: string[];
}) {
  const [form, setForm] = useState<ClassForm>({ q: '', ge: '', mode: '', openOnly: false });
  // The search that produced the results. A new object each time, so
  // searching the same words again still re-runs.
  const [submitted, setSubmitted] = useState<ClassForm | null>(null);
  const [data, setData] = useState<ClassesPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Runs on every search, filter change after a search, and term change.
  useEffect(() => {
    if (!submitted) return;
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    searchClasses(
      { term, q: submitted.q.trim() || undefined, ge: submitted.ge || undefined, mode: submitted.mode || undefined, openOnly: submitted.openOnly },
      ac.signal,
    )
      .then((res) => {
        if (ac.signal.aborted) return;
        setData(res);
        setLoading(false);
      })
      .catch((e) => {
        if (ac.signal.aborted || isAbort(e)) return;
        setError(failureText(e));
        setLoading(false);
      });
    return () => ac.abort();
  }, [submitted, term, searchClasses]);

  async function loadMore() {
    if (!submitted || !data) return;
    setLoadingMore(true);
    try {
      const res = await searchClasses({
        term, q: submitted.q.trim() || undefined, ge: submitted.ge || undefined, mode: submitted.mode || undefined,
        openOnly: submitted.openOnly, offset: data.classes.length,
      });
      setData({ ...res, classes: [...data.classes, ...res.classes] });
    } catch (e) {
      setError(failureText(e));
    } finally {
      setLoadingMore(false);
    }
  }

  /** Filters re-run a search already on screen; typing waits for Enter. */
  function setFilter(patch: Partial<ClassForm>) {
    const next = { ...form, ...patch };
    setForm(next);
    if (submitted && (next.q.trim() || next.ge)) setSubmitted({ ...next });
  }

  function search(next: ClassForm) {
    if (!next.q.trim() && !next.ge) {
      setError('Type a course, a subject or a title word, or pick a requirement.');
      return;
    }
    setSubmitted({ ...next });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    search(form);
  }

  const groups = useMemo(() => (data?.status === 'ok' ? groupByCourse(data.classes) : []), [data]);

  return (
    <div>
      <form onSubmit={submit} role="search">
        <div className="flex items-center gap-2.5 rounded-lg border border-border-color bg-bg-input py-1 pl-3 pr-1 transition-colors focus-within:border-primary sm:max-w-xl">
          <Search size={18} aria-hidden="true" className="shrink-0 text-text-secondary" />
          <input
            value={form.q}
            onChange={(e) => setForm({ ...form, q: e.target.value })}
            aria-label="Course, subject or title"
            placeholder="Course, subject or title"
            maxLength={60}
            className="min-w-0 flex-1 bg-transparent py-2 text-base text-text-primary placeholder:text-text-secondary focus:outline-none"
          />
          <button type="submit" disabled={loading} className={primaryBtn}>
            {loading ? 'Searching…' : 'Search'}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <FilterSelect label="Satisfies" value={form.ge} onChange={(ge) => setFilter({ ge })}>
            <option value="">Any</option>
            {TAGS.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </FilterSelect>
          <FilterSelect label="Mode" value={form.mode} onChange={(mode) => setFilter({ mode })}>
            <option value="">Any</option>
            {MODES.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </FilterSelect>
          <button
            type="button"
            aria-pressed={form.openOnly}
            onClick={() => setFilter({ openOnly: !form.openOnly })}
            className={`min-h-8 rounded-md border px-2.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-primary ${
              form.openOnly
                ? 'border-primary bg-primary-soft text-primary'
                : 'border-border-color bg-bg-surface text-text-primary hover:border-text-secondary'
            }`}
          >
            Open seats only
          </button>
        </div>
      </form>

      <div className="mt-5 space-y-4">
        {error && <Notice tone="error">{error}</Notice>}

        {!submitted && !error && (
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <span className="text-text-secondary">Try</span>
            {examples.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => { const next = { ...form, q }; setForm(next); search(next); }}
                className={`${textLink} px-0.5 py-1`}
              >
                {q}
              </button>
            ))}
          </div>
        )}

        {data?.status === 'not_loaded' && <Notice>The class schedule for {data.label} hasn&apos;t been loaded yet.</Notice>}
      </div>

      {data?.status === 'ok' && (
        <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`} aria-busy={loading}>
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm text-text-secondary" aria-live="polite">
              <span className="font-semibold text-text-primary">
                {data.classes.length}{data.has_more ? '+' : ''} {data.classes.length === 1 ? 'section' : 'sections'}
              </span>{' '}
              in {data.label}
              {data.snapshot?.verified_at && <> · seats as of {fmtChecked(data.snapshot.verified_at)}</>}
            </p>
            <a href={data.mysjsu_url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 text-sm ${textLink}`}>
              Enroll in MySJSU <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          </div>

          {data.classes.length === 0 ? (
            <p className="py-3 text-sm text-text-secondary">No sections match. Try fewer filters.</p>
          ) : (
            groups.map((g) => <CourseGroup key={`${g.key}-${g.title}`} g={g} planner={!loading && data.term === term ? planner : undefined} onOpenMap={onOpenMap} />)
          )}

          {data.has_more && (
            <div className="text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMore()}
                className="rounded-full border border-border-color px-5 py-2 text-sm font-medium text-text-primary transition-colors hover:border-text-primary disabled:opacity-50"
              >
                {loadingMore ? 'Loading…' : 'Show more sections'}
              </button>
            </div>
          )}

          {data.snapshot && <details className="mt-6 text-sm">
            <summary className="w-fit cursor-pointer rounded-sm font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary">Schedule source</summary>
            <AsOfBadge title={`Schedule of Classes, ${data.label}`} snapshot={data.snapshot} />
          </details>}
        </div>
      )}
    </div>
  );
}
