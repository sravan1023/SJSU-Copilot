import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import AsOfBadge from './AsOfBadge';
import { TAGS } from '../config/requirementTags';
import {
  fetchClasses,
  fetchFinalExam,
  fetchTerms,
  RegistrationApiError,
  type ClassSection,
  type ClassesPayload,
  type ExamSlot,
  type FinalExamPayload,
} from './lib/api';

const MODES = ['In Person', 'Hybrid', 'Fully Online'] as const;
const inputCls =
  'rounded-md border border-border-color bg-bg-surface px-3 py-1.5 text-sm text-text-primary focus:outline-none focus:ring-1 focus:ring-sjsu-gold';
const buttonCls =
  'rounded-md border border-border-color bg-bg-surface px-3 py-1.5 text-sm text-text-primary hover:bg-bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-sjsu-gold disabled:opacity-50';
const labelCls = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-text-secondary';

function Box({ tone = 'info', children }: { tone?: 'info' | 'error'; children: ReactNode }) {
  const cls =
    tone === 'error'
      ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300'
      : 'border-border-color bg-bg-surface text-text-primary';
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-md border p-4 text-sm ${cls}`}>
      {children}
    </div>
  );
}

function failureText(e: unknown): string {
  if (e instanceof RegistrationApiError) {
    if (e.status === 503) return 'Registration info is temporarily unavailable.';
    if (e.status === 429) return 'Too many requests, try again in a moment.';
    if (e.status === 422) return 'That search could not be understood. Check the filters and try again.';
    if (e.status === 0) return 'Could not reach the server. Check your connection and try again.';
    if (e.status === 401 || e.status === 403) return 'Your session has expired. Reload the app or sign in again.';
  }
  return 'Something went wrong. Try again.';
}

/** '13:30:00' -> '1:30 PM' */
function fmtTime(t: string | null): string {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function fmtDay(iso: string | null): string {
  if (!iso) return '';
  const [y, mo, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d)).toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
}

function fmtSlot(s: ExamSlot): string {
  const time = s.start ? `${fmtTime(s.start)} – ${fmtTime(s.end)}` : 'all day';
  return `${fmtDay(s.date)}, ${time}`;
}

function meetingText(c: ClassSection): string {
  const list = c.meetings.length ? c.meetings : [{ days: c.days ?? 'TBA', start_time: c.start_time, end_time: c.end_time, location: c.location }];
  return list
    .map((m) => (m.start_time ? `${m.days} ${fmtTime(m.start_time)}–${fmtTime(m.end_time)}` : m.days || 'TBA'))
    .join('; ');
}

/** This semester and next, from the term list; the server picks this semester when none is chosen. */
function useTermChoices() {
  const [choices, setChoices] = useState<{ term: string; label: string }[]>([]);
  useEffect(() => {
    const ac = new AbortController();
    fetchTerms(ac.signal)
      .then((t) => {
        const out = [t.this, t.next]
          .filter((c) => c.term && c.label)
          .map((c, i) => ({ term: c.term as string, label: `${c.label}${i === 0 ? ' (this semester)' : ' (next)'}` }));
        setChoices(out);
      })
      .catch(() => {});
    return () => ac.abort();
  }, []);
  return choices;
}

function TermSelect({ value, onChange, id }: { value: string; onChange: (v: string) => void; id: string }) {
  const choices = useTermChoices();
  if (!choices.length) return null;
  return (
    <div>
      <label htmlFor={id} className={labelCls}>Term</label>
      <select id={id} value={value || choices[0].term} onChange={(e) => onChange(e.target.value)} className={inputCls}>
        {choices.map((c) => (
          <option key={c.term} value={c.term}>{c.label}</option>
        ))}
      </select>
    </div>
  );
}

function ClassCard({ c }: { c: ClassSection }) {
  const units = c.units_min == null ? '' : c.units_min === c.units_max ? `${c.units_min} units` : `${c.units_min}–${c.units_max} units`;
  return (
    <li className="rounded-md border border-border-color bg-bg-surface p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-medium">
          {c.course_key} <span className="text-text-secondary">§{c.section}</span> — {c.title}
        </div>
        <div className={c.open_seats ? 'text-green-700 dark:text-green-400' : 'text-text-secondary'}>
          {c.open_seats == null ? 'Seats: —' : `${c.open_seats} open`}
        </div>
      </div>
      <div className="mt-1 text-text-primary">{meetingText(c)}</div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-text-secondary">
        <span>Class #{c.class_number}</span>
        {c.mode && <span>{c.mode}</span>}
        {c.type && <span>{c.type}</span>}
        {units && <span>{units}</span>}
        {c.location && <span>{c.location}</span>}
        {c.instructor && <span>{c.instructor}</span>}
        {c.satisfies_raw && <span>{c.satisfies_raw}</span>}
      </div>
      {c.notes && <div className="mt-1 break-words text-xs text-text-secondary">{c.notes}</div>}
    </li>
  );
}

export function ClassSearchTab() {
  const [term, setTerm] = useState('');
  const [q, setQ] = useState('');
  const [ge, setGe] = useState('');
  const [mode, setMode] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [data, setData] = useState<ClassesPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function run(offset = 0) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchClasses({ term: term || undefined, q: q.trim() || undefined, ge: ge || undefined, mode: mode || undefined, openOnly, offset });
      setData(offset && data ? { ...res, classes: [...data.classes, ...res.classes] } : res);
    } catch (e) {
      setError(failureText(e));
    } finally {
      setLoading(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!q.trim() && !ge) {
      setError('Type a course (e.g. CS 146), a subject (e.g. CMPE) or a title word, or pick a GE area.');
      return;
    }
    void run(0);
  }

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <TermSelect id="cls-term" value={term} onChange={setTerm} />
        <div className="min-w-[12rem] flex-1">
          <label htmlFor="cls-q" className={labelCls}>Course, subject or title</label>
          <input id="cls-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="CS 146, CMPE, machine learning" maxLength={60} className={`${inputCls} w-full`} />
        </div>
        <div>
          <label htmlFor="cls-ge" className={labelCls}>Satisfies</label>
          <select id="cls-ge" value={ge} onChange={(e) => setGe(e.target.value)} className={`${inputCls} max-w-[14rem]`}>
            <option value="">Any</option>
            {TAGS.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="cls-mode" className={labelCls}>Mode</label>
          <select id="cls-mode" value={mode} onChange={(e) => setMode(e.target.value)} className={inputCls}>
            <option value="">Any</option>
            {MODES.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-1.5 pb-1.5 text-sm">
          <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> Open seats only
        </label>
        <button type="submit" disabled={loading} className={buttonCls}>{loading ? 'Searching…' : 'Search'}</button>
      </form>

      {error && <Box tone="error">{error}</Box>}

      {data?.status === 'not_loaded' && <Box>The class schedule for {data.label} hasn&apos;t been loaded yet.</Box>}

      {data?.status === 'ok' && (
        <>
          <AsOfBadge title={`Schedule of Classes, ${data.label}`} snapshot={data.snapshot} />
          <p className="text-xs text-text-secondary">
            Open seats are as of the date above. Enroll and check live seats in{' '}
            <a href={data.mysjsu_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">
              MySJSU <ExternalLink size={12} aria-hidden="true" />
            </a>
            .
          </p>
          {data.classes.length === 0 ? (
            <Box>No sections match.</Box>
          ) : (
            <ul className="space-y-2">
              {data.classes.map((c) => (
                <ClassCard key={c.class_number} c={c} />
              ))}
            </ul>
          )}
          {data.has_more && (
            <button type="button" disabled={loading} onClick={() => void run(data.classes.length)} className={buttonCls}>
              {loading ? 'Loading…' : 'Show more'}
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function FinalExamTab() {
  const [term, setTerm] = useState('');
  const [num, setNum] = useState('');
  const [data, setData] = useState<FinalExamPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(num.trim());
    if (!Number.isInteger(n) || n < 1000 || n > 999999) {
      setError('Enter the 5-digit class number from MySJSU or the Class search tab.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setData(await fetchFinalExam(n, term || undefined));
    } catch (err) {
      setError(failureText(err));
    } finally {
      setLoading(false);
    }
  }

  const exam = data?.exam;
  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <TermSelect id="exam-term" value={term} onChange={setTerm} />
        <div>
          <label htmlFor="exam-num" className={labelCls}>Class number</label>
          <input id="exam-num" inputMode="numeric" value={num} onChange={(e) => setNum(e.target.value)} placeholder="47822" maxLength={6} className={inputCls} />
        </div>
        <button type="submit" disabled={loading} className={buttonCls}>{loading ? 'Looking up…' : 'Find final exam'}</button>
      </form>

      {error && <Box tone="error">{error}</Box>}
      {data?.status === 'not_loaded' && <Box>The schedule or final-exam table for {data.label} hasn&apos;t been loaded yet.</Box>}
      {data?.status === 'not_found' && <Box>No class #{data.class_number} in the {data.label} schedule.</Box>}

      {data?.status === 'ok' && data.section && exam && (
        <div className="space-y-3">
          <div className="rounded-md border border-border-color bg-bg-surface p-4 text-sm">
            <div className="font-medium">
              {data.section.course_key} §{data.section.section} — {data.section.title}
            </div>
            <div className="text-text-secondary">{meetingText(data.section)}</div>
            <div className="mt-3 text-base font-semibold">
              {exam.status === 'ok' && exam.slot && fmtSlot(exam.slot)}
              {exam.status === 'no_set_time' && 'No set exam time'}
              {exam.status === 'cant_compute' && 'Can’t work this one out'}
            </div>
            <p className="mt-1 text-text-secondary">{exam.why}</p>
            {exam.status === 'no_set_time' && exam.periods && exam.periods.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-text-primary">
                {exam.periods.map((p, i) => <li key={i}>{fmtSlot(p)}</li>)}
              </ul>
            )}
            {exam.makeup && exam.status !== 'ok' && (
              <p className="mt-2 text-text-secondary">Make-up day: {fmtSlot(exam.makeup)}.</p>
            )}
          </div>
          <p className="text-xs text-text-secondary">From SJSU&apos;s final-exam schedule. Always confirm in your syllabus.</p>
          <div className="grid gap-3 md:grid-cols-2">
            <AsOfBadge title="Schedule of Classes" snapshot={data.snapshot} />
            <AsOfBadge title="Final-exam schedule" snapshot={data.exam_snapshot} />
          </div>
        </div>
      )}
    </div>
  );
}
