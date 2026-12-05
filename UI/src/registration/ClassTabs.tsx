import { Fragment, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowUpRight, ChevronDown, Search } from 'lucide-react';
import AsOfBadge from './AsOfBadge';
import { meetingsOf } from './planner/schedule';
import { buildingForRoom } from '../campusMap/buildings';
import { TAGS } from '../config/requirementTags';
import {
  fetchClasses,
  fetchFinalExam,
  type ClassSection,
  type ClassesPayload,
  type ExamSlot,
  type FinalExamPayload,
} from './lib/api';
import {
  DateTile,
  Notice,
  failureText,
  fmtLong,
  fmtTimeRange,
  isAbort,
  primaryBtn,
  textLink,
} from './shared';

const MODES = ['In Person', 'Hybrid', 'Fully Online'] as const;
const EXAMPLES = ['CS 146', 'MATH 30', 'ENGL 1A', 'machine learning'];

function meetingText(c: ClassSection): string {
  return meetingsOf(c)
    .map((m) => (m.start_time ? `${m.days} ${fmtTimeRange(m.start_time, m.end_time)}` : m.days || 'TBA'))
    .join('; ');
}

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

/** A native select dressed as a pill: "Satisfies  Any ▾". */
function PillSelect({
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
      className={`relative inline-flex items-center rounded-full border py-1 pl-3 pr-7 text-[13px] transition-colors focus-within:ring-2 focus-within:ring-primary/30 ${
        value ? 'border-text-primary bg-bg-surface' : 'border-border-color hover:border-text-secondary'
      }`}
    >
      <span className="mr-1.5 text-text-secondary">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-[11rem] cursor-pointer appearance-none truncate bg-transparent font-medium text-text-primary focus:outline-none"
      >
        {children}
      </select>
      <ChevronDown size={13} aria-hidden="true" className="pointer-events-none absolute right-2.5 text-text-secondary" />
    </label>
  );
}

function Seats({ n }: { n: number | null }) {
  if (n == null) return <span className="text-text-secondary">—</span>;
  if (n === 0) return <span className="text-text-secondary">Full</span>;
  return <span className="font-semibold text-success">{n}</span>;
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
function CourseGroup({ g, onFindExam, onOpenMap, planner }: { g: Group; onFindExam?: (n: number) => void; onOpenMap?: (code: string) => void; planner?: PlanActions }) {
  const head = g.sections[0];
  const meta = [unitsText(head), head.satisfies_raw].filter(Boolean).join(' · ');
  const th = 'pb-1.5 pt-3 pr-4 text-left text-[10.5px] font-semibold uppercase tracking-[0.12em] text-text-secondary';
  return (
    <section className="mb-10" aria-label={`${g.key} ${g.title ?? ''}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b-[1.5px] border-rule pb-2">
        <span className="font-mono text-[13px] font-semibold text-text-primary">{g.key}</span>
        <h3 className="font-display text-[22px] font-semibold leading-tight text-text-primary">{g.title}</h3>
        {meta && <span className="ml-auto text-xs text-text-secondary">{meta}</span>}
      </div>
      {g.notes && <p className="mt-2 text-xs italic text-text-secondary">{g.notes}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] border-collapse text-sm">
          <thead>
            <tr>
              {planner && <th className={th}>Plan {planner.planName}</th>}
              <th className={th}>Sec</th>
              <th className={th}>Class #</th>
              <th className={th}>Days &amp; time</th>
              <th className={th}>Room</th>
              <th className={th}>Instructor</th>
              <th className={th}>Mode</th>
              <th className={`${th} text-right`}>Seats</th>
              <th className={th}><span className="sr-only">Final exam</span></th>
            </tr>
          </thead>
          <tbody>
            {g.sections.map((c) => {
              const meetings = meetingsOf(c);
              const roomList = [...new Set(meetings.map((m) => m.location).filter((x): x is string => !!x))];
              if (roomList.length === 0 && c.location) roomList.push(c.location);
              return (
                <Fragment key={c.class_number}>
                  <tr className="border-t border-border-color align-top transition-colors hover:bg-bg-hover/50">
                    {planner && <td className="py-2 pr-3"><button type="button"
                      aria-label={(planner.selected.includes(c.class_number) ? 'Added ' : 'Add ') + c.course_key + ' #' + c.class_number + ' to Plan ' + planner.planName}
                      disabled={planner.selected.includes(c.class_number)} onClick={() => planner.add(c)}
                      className="rounded border border-border-color bg-bg-surface px-2 py-1 text-sm font-semibold text-primary hover:border-primary disabled:border-transparent disabled:bg-primary-soft">
                      {planner.selected.includes(c.class_number) ? 'Added' : '+ Add'}
                    </button></td>}
                    <td className="py-2.5 pr-4 font-mono text-[13px]">
                      {c.section ?? '—'}
                      {c.type && <span className="ml-1.5 text-[11px] text-text-secondary">{c.type}</span>}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[13px]">{c.class_number}</td>
                    <td className="py-2.5 pr-4 font-mono text-[13px] whitespace-nowrap">
                      {meetings.map((m, i) => (
                        <div key={i}>
                          <span className="inline-block w-12">{m.days || 'TBA'}</span>
                          {m.start_time ? fmtTimeRange(m.start_time, m.end_time) : ''}
                        </div>
                      ))}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[13px]">
                      {roomList.length === 0
                        ? '—'
                        : roomList.map((r, i) => (
                            <Fragment key={r}>
                              {i > 0 && ', '}
                              <Room room={r} onOpenMap={onOpenMap} />
                            </Fragment>
                          ))}
                    </td>
                    <td className="py-2.5 pr-4">{c.instructor || <span className="text-text-secondary">Staff</span>}</td>
                    <td className="py-2.5 pr-4 text-[13px] text-text-secondary whitespace-nowrap">{c.mode ?? ''}</td>
                    <td className="py-2.5 pr-4 text-right font-mono text-[13px]"><Seats n={c.open_seats} /></td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      {onFindExam && <button type="button" onClick={() => onFindExam(c.class_number)} className={`text-[13px] ${textLink}`}>
                        Final exam
                      </button>}
                    </td>
                  </tr>
                  {!g.notes && c.notes && (
                    <tr>
                      <td />
                      <td colSpan={planner ? 8 : 7} className="pb-2.5 pr-4 text-xs italic text-text-secondary">{c.notes}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type ClassForm = { q: string; ge: string; mode: string; openOnly: boolean };

export function ClassSearchTab({ term, onFindExam, onOpenMap, planner, searchClasses = fetchClasses, examples = EXAMPLES }: {
  term?: string; onFindExam?: (n: number) => void; onOpenMap?: (code: string) => void;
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
        <div className="flex items-center gap-3 rounded-xl border border-border-color bg-bg-input py-1.5 pl-4 pr-1.5 shadow-[0_1px_2px_rgba(28,27,24,0.05)] transition-colors focus-within:border-text-secondary">
          <Search size={18} aria-hidden="true" className="shrink-0 text-text-secondary" />
          <input
            value={form.q}
            onChange={(e) => setForm({ ...form, q: e.target.value })}
            aria-label="Course, subject or title"
            placeholder="Course, subject or title"
            maxLength={60}
            className="min-w-0 flex-1 bg-transparent py-2 text-[17px] text-text-primary placeholder:text-text-secondary/80 focus:outline-none"
          />
          <button type="submit" disabled={loading} className={primaryBtn}>
            {loading ? 'Searching…' : 'Search'}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <PillSelect label="Satisfies" value={form.ge} onChange={(ge) => setFilter({ ge })}>
            <option value="">Any</option>
            {TAGS.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </PillSelect>
          <PillSelect label="Mode" value={form.mode} onChange={(mode) => setFilter({ mode })}>
            <option value="">Any</option>
            {MODES.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </PillSelect>
          <button
            type="button"
            aria-pressed={form.openOnly}
            onClick={() => setFilter({ openOnly: !form.openOnly })}
            className={`rounded-full border px-3 py-1 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
              form.openOnly
                ? 'border-brand bg-brand text-on-brand'
                : 'border-border-color text-text-primary hover:border-text-secondary'
            }`}
          >
            Open seats only
          </button>
        </div>
      </form>

      <div className="mt-8 space-y-4">
        {error && <Notice tone="error">{error}</Notice>}

        {!submitted && !error && (
          <div>
            <p className="kicker mb-3">Try</p>
            <div className="flex flex-wrap gap-2">
              {examples.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => { const next = { ...form, q }; setForm(next); search(next); }}
                  className="rounded-full border border-border-color bg-bg-surface px-3.5 py-1.5 font-mono text-[13px] text-text-primary transition-colors hover:border-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {data?.status === 'not_loaded' && <Notice>The class schedule for {data.label} hasn&apos;t been loaded yet.</Notice>}
      </div>

      {data?.status === 'ok' && (
        <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`} aria-busy={loading}>
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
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
            <p className="py-10 text-center font-display text-lg italic text-text-secondary">No sections match. Try fewer filters.</p>
          ) : (
            groups.map((g) => <CourseGroup key={`${g.key}-${g.title}`} g={g} planner={!loading && data.term === term ? planner : undefined} onFindExam={onFindExam} onOpenMap={onOpenMap} />)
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

          <div className="mt-12">
            <p className="kicker mb-1">Source</p>
            <AsOfBadge title={`Schedule of Classes, ${data.label}`} snapshot={data.snapshot} />
          </div>
        </div>
      )}
    </div>
  );
}

function SlotLine({ s }: { s: ExamSlot }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-4 border-b border-border-color py-2">
      <span className="font-display text-lg font-semibold">{fmtLong(s.date)}</span>
      <span className="font-mono text-[13px] text-text-secondary">{s.start ? fmtTimeRange(s.start, s.end) : 'All day'}</span>
    </li>
  );
}

export function FinalExamTab({ term, request }: { term?: string; request: { num: number; nonce: number } | null }) {
  const [num, setNum] = useState('');
  const [submitted, setSubmitted] = useState<{ num: number; nonce: number } | null>(null);
  const [data, setData] = useState<FinalExamPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // "Final exam" next to a section in Class search lands here.
  useEffect(() => {
    if (!request) return;
    setNum(String(request.num));
    setSubmitted(request);
  }, [request]);

  useEffect(() => {
    if (!submitted) return;
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    fetchFinalExam(submitted.num, term, ac.signal)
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
  }, [submitted, term]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(num.trim());
    if (!Number.isInteger(n) || n < 1000 || n > 999999) {
      setError('Enter the 5-digit class number from MySJSU or Class search.');
      return;
    }
    setSubmitted({ num: n, nonce: Date.now() });
  }

  const exam = data?.exam;
  const section = data?.section;

  return (
    <div>
      <form onSubmit={submit} className="max-w-lg">
        <div className="flex items-center gap-3 rounded-xl border border-border-color bg-bg-input py-1.5 pl-4 pr-1.5 shadow-[0_1px_2px_rgba(28,27,24,0.05)] transition-colors focus-within:border-text-secondary">
          <span aria-hidden="true" className="font-mono text-lg text-text-secondary">#</span>
          <input
            inputMode="numeric"
            value={num}
            onChange={(e) => setNum(e.target.value.replace(/[^\d]/g, ''))}
            aria-label="Class number"
            placeholder="Class number"
            maxLength={6}
            className="min-w-0 flex-1 bg-transparent py-2 font-mono text-[17px] tracking-wide text-text-primary placeholder:font-sans placeholder:tracking-normal placeholder:text-text-secondary/80 focus:outline-none"
          />
          <button type="submit" disabled={loading} className={primaryBtn}>
            {loading ? 'Looking up…' : 'Find exam'}
          </button>
        </div>
        <p className="mt-2 pl-1 text-xs text-text-secondary">The 5-digit number from MySJSU or Class search.</p>
      </form>

      <div className="mt-8 space-y-4">
        {error && <Notice tone="error">{error}</Notice>}
        {data?.status === 'not_loaded' && <Notice>The schedule or final-exam table for {data.label} hasn&apos;t been loaded yet.</Notice>}
        {data?.status === 'not_found' && <Notice>No class #{data.class_number} in the {data.label} schedule.</Notice>}
      </div>

      {data?.status === 'ok' && section && exam && (
        <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`} aria-live="polite">
          <article className="flex flex-col gap-6 border-y-[1.5px] border-rule py-7 sm:flex-row sm:items-start">
            {exam.status === 'ok' && exam.slot && <DateTile iso={exam.slot.date} size="lg" />}
            <div className="min-w-0 flex-1">
              <p className="kicker">Final exam · {data.label}</p>
              {exam.status === 'ok' && exam.slot ? (
                <>
                  <p className="mt-1 font-display text-[34px] font-semibold leading-tight">{fmtLong(exam.slot.date)}</p>
                  <p className="mt-1 font-mono text-lg text-text-primary">
                    {exam.slot.start ? fmtTimeRange(exam.slot.start, exam.slot.end) : 'All day'}
                  </p>
                </>
              ) : (
                <p className="mt-1 font-display text-[30px] font-semibold leading-tight">
                  {exam.status === 'no_set_time' ? 'No set exam time' : 'Couldn’t work this one out'}
                </p>
              )}

              {exam.status === 'no_set_time' && exam.periods && exam.periods.length > 0 && (
                <div className="mt-4">
                  <p className="kicker mb-1">Exam periods</p>
                  <ul className="border-t border-border-color">
                    {exam.periods.map((p, i) => <SlotLine key={i} s={p} />)}
                  </ul>
                </div>
              )}

              <div className="mt-6 border-t border-border-color pt-4 text-sm">
                <p>
                  <span className="font-mono text-[13px] font-semibold">{section.course_key}</span>
                  <span className="ml-2 font-mono text-[13px] text-text-secondary">Sec {section.section}</span>
                  <span className="ml-3 font-display text-[17px] font-semibold">{section.title}</span>
                </p>
                <p className="mt-1 text-text-secondary">Class meets {meetingText(section)}</p>
                <p className="mt-3 text-text-secondary">{exam.why}</p>
                {exam.makeup && exam.status !== 'ok' && (
                  <p className="mt-2 text-text-secondary">
                    Make-up day: {fmtLong(exam.makeup.date)}{exam.makeup.start ? `, ${fmtTimeRange(exam.makeup.start, exam.makeup.end)}` : ''}.
                  </p>
                )}
              </div>
            </div>
          </article>
          <p className="mt-3 text-xs text-text-secondary">Confirm the time with your instructor.</p>

          <div className="mt-12">
            <p className="kicker mb-1">Sources</p>
            <AsOfBadge title="Schedule of Classes" snapshot={data.snapshot} />
            <AsOfBadge title="Final-exam schedule" snapshot={data.exam_snapshot} />
          </div>
        </div>
      )}
    </div>
  );
}

