import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowUpRight, Check, CheckCircle2, ChevronDown, ChevronRight, Circle, Copy, Diamond, Search, Trash2, X,
} from 'lucide-react';
import {
  emptyReport,
  isEmptyReport,
  localDay,
  MAX_LOAD,
  MIN_LOAD,
  REPORT_CHAR_BUDGET,
  reportChars,
  rolloverDue,
  sanitizeReport,
  setStatus,
} from './selfReport.ts';
import { fetchProgram, fetchProgramIndex, matchProgram } from './programs.ts';
import { fetchOfferings } from '../registration/lib/api.ts';
import {
  completion,
  evaluate,
  listed,
  nextTerm,
  planNext,
  planText,
  requirementState,
  resolveChoices,
  scheduleUrl,
  searchCourses,
  shortfall,
  summarize,
  titleOf,
  withPlanned,
} from './requirements.ts';
import { createSaveQueue } from './saveQueue.ts';
import { fetchDegreeProgress, saveDegreeProgress } from '../services/profileService';

/**
 * Degree Progress (graduate programs): a service page, like Settings.
 *
 * The student's major and class standing in Settings pick the program. They
 * mark courses Done, Taking or Planned; the page shows how Done and Taking
 * count toward each requirement (requirements.ts evaluate), summarizes it the
 * way MyProgress does, and plans next semester (planNext). Planned courses are
 * next term's intent: they never count, only show in a "with your plan" line.
 *
 * Changes save themselves (saveQueue.ts): debounced, one save at a time,
 * flushed on Back and on leaving the page, with a beforeunload guard while a
 * change is unsaved. The record lives in
 * profile_audience_details.details.degree_progress.
 *
 * It is a planning guide, not an audit: it never says the degree is done, and
 * MyProgress and the student's advisor are authoritative.
 */

const STATUS_META = {
  done: { label: 'Done', hint: 'Finished', active: 'bg-success text-bg-main' },
  // Gold stays light in dark mode, so its text stays ink.
  taking: { label: 'Taking', hint: 'Taking this term', active: 'bg-sjsu-gold text-[#1C1B18]' },
  planned: { label: 'Planned', hint: 'Planned for next term', active: 'bg-primary text-bg-main' },
};
const PLANNED_CHIP = 'border-primary bg-primary-soft text-primary';
const ROW_STATUSES = ['done', 'taking', 'planned'];
const COLLAPSE_AFTER = 8;
const UNDO_MS = 10000;

const linkButton =
  'text-primary underline decoration-primary/30 underline-offset-4 transition-colors hover:decoration-sjsu-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm';
const pillButton =
  'inline-flex min-h-11 sm:min-h-0 items-center gap-1.5 rounded-full border border-border-color px-3 py-1 text-[13px] font-medium text-text-primary transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

const isMarked = (s) => s === 'done' || s === 'taking' || s === 'planned';
const byCode = (a, b) => a.localeCompare(b, undefined, { numeric: true });

/** "Area A (at least 3 units)" -> "Area A". */
function shortLabel(label) {
  return label.replace(/\s*\(.*\)\s*$/, '');
}

function scrollToRequirement(id) {
  const el = document.getElementById(`dp-req-${id}`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.focus({ preventScroll: true });
}

function Notice({ tone = 'info', children, action }) {
  const cls = {
    error: 'border-danger bg-danger-soft text-danger',
    warn: 'border-sjsu-gold bg-gold-soft/60 text-text-primary',
    info: 'border-border-color bg-bg-surface text-text-primary',
  }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex flex-wrap items-center justify-between gap-3 border-l-2 px-4 py-3 text-sm ${cls}`}>
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

function ActionButton({ onClick, children, primary = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-11 sm:min-h-0 shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        primary
          ? 'border-brand bg-brand text-on-brand hover:border-brand-hover hover:bg-brand-hover'
          : 'border-border-color bg-bg-surface text-text-primary hover:border-text-secondary'
      }`}
    >
      {children}
    </button>
  );
}

/** A requirement's block: no box, the heading carries the structure. */
function Block({ children, className = '', id }) {
  return (
    <section id={id} tabIndex={id ? -1 : undefined} className={`scroll-mt-6 focus:outline-none ${className}`}>
      {children}
    </section>
  );
}

/** MyProgress's three states: check, diamond, empty circle. Never icon-only for screen readers. */
function StateIcon({ state, size = 17 }) {
  if (state === 'complete') {
    return (
      <>
        <CheckCircle2 size={size} className="shrink-0 text-success" aria-hidden="true" />
        <span className="sr-only">Complete:</span>
      </>
    );
  }
  if (state === 'in-progress') {
    return (
      <>
        <Diamond size={size} className="shrink-0 fill-sjsu-gold text-sjsu-gold-hover" aria-hidden="true" />
        <span className="sr-only">In progress:</span>
      </>
    );
  }
  return (
    <>
      <Circle size={size} className="shrink-0 text-text-secondary" aria-hidden="true" />
      <span className="sr-only">Not started:</span>
    </>
  );
}

/**
 * Done / Taking / Planned for one course, as a radio group: arrow keys move
 * and select, and choosing the selected option again clears it.
 */
function StatusControl({ code, status, onChange }) {
  const refs = useRef([]);
  const current = ROW_STATUSES.indexOf(status);
  const focusIndex = current >= 0 ? current : 0;
  const onKeyDown = (e, i) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + ROW_STATUSES.length) % ROW_STATUSES.length;
    refs.current[next]?.focus();
    onChange(ROW_STATUSES[next]);
  };
  return (
    <div role="radiogroup" aria-label={`${code} status`} className="inline-flex shrink-0 rounded-full border border-border-color bg-bg-surface p-0.5">
      {ROW_STATUSES.map((s, i) => {
        const on = status === s;
        return (
          <button
            key={s}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={i === focusIndex ? 0 : -1}
            onKeyDown={(e) => onKeyDown(e, i)}
            onClick={() => onChange(on ? null : s)}
            title={on ? 'Select again to clear' : STATUS_META[s].hint}
            className={`min-h-11 sm:min-h-0 rounded-full px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              on ? STATUS_META[s].active : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {STATUS_META[s].label}
          </button>
        );
      })}
    </div>
  );
}

function CourseRow({ code, title, status, onChange, note, tags, onRemove }) {
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="min-w-0 text-sm">
        <span className="font-mono text-[13px] font-semibold text-text-primary">{code}</span>
        {title && <span className="ml-2 text-text-primary">{title}</span>}
        {(tags?.length > 0 || note) && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-text-secondary">
            {tags?.map((t) => (
              <span key={t} className="rounded-sm bg-bg-hover px-1.5 py-px text-[11px]">{t}</span>
            ))}
            {note && <span className="italic">{note}</span>}
          </div>
        )}
      </div>
      <div className="flex items-center gap-1">
        <StatusControl code={code} status={status} onChange={onChange} />
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${code}`}
            className="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 rounded-full p-1.5 text-text-secondary hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X size={14} className="mx-auto" />
          </button>
        )}
      </div>
    </li>
  );
}

function UnitsBar({ done, taking, planned = 0, total, thin = false }) {
  if (!total) return null;
  const pct = (n) => `${Math.max(0, Math.min(100, (n / total) * 100))}%`;
  return (
    <div className={`${thin ? 'h-1' : 'h-2.5'} w-full overflow-hidden rounded-full bg-bg-hover`} aria-hidden="true">
      <div className="flex h-full">
        <div className="bg-success" style={{ width: pct(done) }} />
        <div className="bg-sjsu-gold" style={{ width: pct(taking) }} />
        <div className="bg-primary/50" style={{ width: pct(planned) }} />
      </div>
    </div>
  );
}

function LegendItem({ dot, label, value }) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dot}`} />
      {label} <span className="font-mono text-text-primary">{value}</span>
    </li>
  );
}

/** A requirement's heading row: state, name, units and what is still missing. */
function RequirementHeading({ state, label, counted, units, missing, description }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h4 className="flex items-center gap-2.5 font-display text-[20px] font-semibold leading-snug text-text-primary">
          <StateIcon state={state} />
          {label}
        </h4>
        {description && <p className="mt-1 pl-[27px] text-[13px] text-text-secondary">{description}</p>}
      </div>
      <div className="shrink-0 pt-1 text-right">
        <div className="font-mono text-[13px] text-text-primary">
          {Math.min(counted, units)}<span className="text-text-secondary">/{units} units</span>
        </div>
        {missing && <div className="mt-0.5 text-xs text-text-secondary">{missing}</div>}
      </div>
    </div>
  );
}

/** Is a course marked anywhere, and where did it count? */
function rowNote(program, code, status, assignedTo, reqId) {
  if (status === 'planned') return 'Planned for next term (not counted yet)';
  if (status !== 'done' && status !== 'taking') return null;
  const owner = assignedTo.get(code)?.req;
  if (!owner) return 'Not counted: this requirement or its limit is already full';
  if (owner !== reqId) return `Counted in ${program.requirements.find((r) => r.id === owner)?.label ?? 'another requirement'}`;
  return null;
}

/** One requirement: its state, what it still needs, and its courses. */
function RequirementCard({ program, rp, marks, assignedTo, onMark, choiceLabel }) {
  const [expanded, setExpanded] = useState(false);
  const req = rp.requirement;
  const counted = rp.doneUnits + rp.takingUnits;
  const missing = shortfall(rp);

  return (
    <Block id={`dp-req-${req.id}`}>
      <RequirementHeading
        state={requirementState(rp)}
        label={req.label}
        counted={counted}
        units={req.units}
        missing={missing && rp.body ? missing : null}
        description={req.description}
      />
      <div className="mt-2.5">
        <UnitsBar done={rp.doneUnits} taking={rp.takingUnits} total={req.units} thin />
      </div>

      {!rp.body ? (
        <p className="mt-4 font-display text-[15px] italic text-text-secondary">
          Choose your {choiceLabel?.toLowerCase() || 'option'} above to see these courses.
        </p>
      ) : (
        rp.pools.map((pool) => {
          // Courses a rule accepts but doesn't list (MS SE electives) show once marked.
          const extra = pool.match
            ? Object.keys(marks).filter((c) => !pool.codes.includes(c) && assignedTo.get(c)?.req === req.id)
            : [];
          const codes = [...pool.codes, ...extra];
          const marked = codes.filter((c) => isMarked(marks[c]));
          const visible = expanded || codes.length <= COLLAPSE_AFTER
            ? codes
            : [...new Set([...codes.slice(0, COLLAPSE_AFTER - 2), ...marked])];
          return (
            <div key={pool.id} className="mt-4">
              {pool.label && <div className="kicker mb-1">{pool.label}</div>}
              <ul className="divide-y divide-border-color border-y border-border-color">
                {visible.map((code) => (
                  <CourseRow
                    key={code}
                    code={code}
                    title={titleOf(program, code)}
                    status={isMarked(marks[code]) ? marks[code] : null}
                    note={rowNote(program, code, marks[code], assignedTo, req.id)}
                    onChange={(s) => onMark(code, s)}
                  />
                ))}
              </ul>
              {codes.length > visible.length && (
                <button
                  type="button"
                  aria-expanded={false}
                  onClick={() => setExpanded(true)}
                  className={`mt-2 text-[13px] ${linkButton}`}
                >
                  Show all {codes.length} courses
                </button>
              )}
            </div>
          );
        })
      )}
    </Block>
  );
}

/**
 * Requirements whose course lists overlap, shown as one section: the
 * specialization and the electives. Each keeps its own heading, units and
 * shortfall; below them is one shared list, each course tagged with the
 * specializations and elective areas that list it.
 */
function MergedGroupCard({ program, title, items, marks, assignedTo, onMark, choices }) {
  const [expanded, setExpanded] = useState(false);
  const units = items.reduce((n, rp) => n + rp.requirement.units, 0);
  const counted = items.reduce((n, rp) => n + Math.min(rp.doneUnits + rp.takingUnits, rp.requirement.units), 0);
  const doneCounted = items.reduce((n, rp) => n + Math.min(rp.doneUnits, rp.requirement.units), 0);
  const states = items.map(requirementState);
  const groupState = states.every((s) => s === 'complete') ? 'complete' : states.some((s) => s !== 'open') ? 'in-progress' : 'open';

  const inferred = program.choices.find((c) => c.infer && items.some((rp) => rp.requirement.choice === c.id));
  const trackReq = inferred ? items.find((rp) => rp.requirement.choice === inferred.id)?.requirement : null;
  const trackId = inferred ? choices[inferred.id] : null;
  const trackLabel = trackId ? inferred.options.find((o) => o.id === trackId)?.label : null;

  const tags = new Map();
  const tag = (code, t) => tags.set(code, [...new Set([...(tags.get(code) ?? []), t])]);
  const codes = new Set();
  if (trackReq) {
    for (const [opt, body] of Object.entries(trackReq.by_option ?? {})) {
      const label = inferred.options.find((o) => o.id === opt)?.label ?? opt;
      for (const c of listed(body)) {
        codes.add(c);
        tag(c, label);
      }
    }
  }
  for (const rp of items) {
    for (const p of rp.pools) {
      for (const c of p.codes) {
        codes.add(c);
        if (!rp.requirement.choice && p.label) tag(c, shortLabel(p.label));
      }
    }
  }
  for (const [code, a] of assignedTo) if (items.some((rp) => rp.requirement.id === a.req)) codes.add(code);
  for (const [code, s] of Object.entries(marks)) if (s === 'planned' && program.courses[code] && tags.has(code)) codes.add(code);

  const all = [...codes].sort(byCode);
  const visible = expanded || all.length <= 12 ? all : all.filter((c, i) => i < 10 || isMarked(marks[c]));
  const labelOf = (id) => program.requirements.find((r) => r.id === id)?.label ?? 'another requirement';

  const where = (code) => {
    const status = marks[code];
    if (status === 'planned') return 'Planned for next term';
    if (status !== 'done' && status !== 'taking') return null;
    const a = assignedTo.get(code);
    if (!a) return 'Not counted: a limit is reached';
    const pool = items.find((rp) => rp.requirement.id === a.req)?.pools.find((p) => p.id === a.pool);
    return `Counts toward ${labelOf(a.req)}${pool && pool.id !== 'main' && pool.label ? ` · ${shortLabel(pool.label)}` : ''}`;
  };

  return (
    <Block>
      <RequirementHeading state={groupState} label={shortLabel(title)} counted={counted} units={units} />
      <div className="mt-2.5">
        <UnitsBar done={doneCounted} taking={counted - doneCounted} total={units} thin />
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {items.map((rp) => {
          const req = rp.requirement;
          const isTrack = inferred && req.choice === inferred.id;
          const missing = shortfall(rp);
          return (
            <div key={req.id} id={`dp-req-${req.id}`} tabIndex={-1} className="scroll-mt-6 rounded-md border border-border-color bg-bg-surface p-3.5 focus:outline-none">
              <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                <StateIcon state={requirementState(rp)} size={14} />
                {req.label}
                <span className="ml-auto font-mono text-xs font-normal text-text-secondary">
                  {Math.min(rp.doneUnits + rp.takingUnits, req.units)}/{req.units}
                </span>
              </div>
              {isTrack && (
                <p className="mt-1.5 text-xs text-text-secondary">
                  {trackLabel ? (
                    <><span className="font-semibold text-text-primary">{trackLabel}</span>, set by your courses</>
                  ) : (
                    <>Not set yet: {req.units} units from the same {inferred.label.toLowerCase()} set it.</>
                  )}
                </p>
              )}
              {!req.choice && rp.pools.some((p) => p.min_units || p.max_units) && (
                <p className="mt-1.5 text-xs text-text-secondary">
                  {rp.pools
                    .filter((p) => p.min_units || p.max_units)
                    .map((p) => {
                      const got = rp.assigned.filter((a) => a.pool === p.id).reduce((n, a) => n + a.units, 0);
                      return `${shortLabel(p.label)}: ${got}${p.min_units ? ` (at least ${p.min_units})` : ''}${p.max_units ? ` (up to ${p.max_units})` : ''}`;
                    })
                    .join(' · ')}
                </p>
              )}
              {missing && rp.body && <p className="mt-1.5 text-xs font-medium text-text-primary">Needs {missing}.</p>}
            </div>
          );
        })}
      </div>

      <ul className="mt-4 divide-y divide-border-color border-y border-border-color">
        {visible.map((code) => (
          <CourseRow
            key={code}
            code={code}
            title={titleOf(program, code)}
            status={isMarked(marks[code]) ? marks[code] : null}
            tags={tags.get(code)}
            note={where(code)}
            onChange={(s) => onMark(code, s)}
          />
        ))}
      </ul>
      {all.length > visible.length && (
        <button
          type="button"
          aria-expanded={false}
          onClick={() => setExpanded(true)}
          className={`mt-2 text-[13px] ${linkButton}`}
        >
          Show all {all.length} courses
        </button>
      )}
    </Block>
  );
}

/** Search the program's courses by code or title; Enter marks the course Done. */
function CourseSearch({ program, marks, onPick }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const hits = useMemo(() => searchCourses(program, query), [program, query]);
  const showList = open && hits.length > 0;
  const activeIndex = Math.min(active, Math.max(hits.length - 1, 0));

  const pick = (hit) => {
    onPick(hit);
    setQuery('');
    setOpen(false);
    setActive(0);
  };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, hits.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      if (showList && hits[activeIndex]) {
        e.preventDefault();
        pick(hits[activeIndex]);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <label htmlFor="dp-search" className="sr-only">Add a finished course</label>
      <div className="flex items-center gap-3 rounded-xl border border-border-color bg-bg-input pl-4 pr-3 shadow-[0_1px_2px_rgba(28,27,24,0.05)] transition-colors focus-within:border-text-secondary">
        <Search size={17} className="shrink-0 text-text-secondary" aria-hidden="true" />
        <input
          id="dp-search"
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls="dp-search-list"
          aria-autocomplete="list"
          aria-activedescendant={showList ? `dp-search-opt-${activeIndex}` : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          maxLength={40}
          autoComplete="off"
          placeholder="Add a finished course by code or title"
          className="min-w-0 flex-1 bg-transparent py-3 text-[15px] text-text-primary placeholder:text-text-secondary/80 focus:outline-none"
        />
        <kbd className="hidden shrink-0 rounded border border-border-color px-1.5 py-0.5 font-mono text-[11px] text-text-secondary sm:inline">
          Enter
        </kbd>
      </div>
      {showList && (
        <ul
          id="dp-search-list"
          role="listbox"
          className="absolute z-20 mt-1.5 max-h-80 w-full overflow-y-auto rounded-lg border border-border-color bg-bg-surface py-1 shadow-[0_16px_40px_-16px_rgba(28,27,24,0.4)]"
        >
          {hits.map((h, i) => (
            <li
              key={h.code}
              id={`dp-search-opt-${i}`}
              role="option"
              aria-selected={i === activeIndex}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(h);
              }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-4 py-2.5 text-sm ${i === activeIndex ? 'bg-bg-hover' : ''}`}
            >
              <span className="font-mono text-[13px] font-semibold text-text-primary">{h.code}</span>
              {h.title && <span className="ml-2 text-text-primary">{h.title}</span>}
              <div className="mt-0.5 text-xs text-text-secondary">
                {h.other
                  ? 'Not listed for your program: counts only where a rule accepts any such course'
                  : h.requirements.join(', ')}
                {isMarked(marks[h.code]) && ` · already ${STATUS_META[marks[h.code]].label}`}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Whether a course is on the term's Schedule of Classes. Nothing while it's unknown. */
function OfferedTag({ info, termLabel }) {
  if (!info) return null;
  return info.sections > 0 ? (
    <span className="inline-flex items-center gap-1 text-[12px] text-success">
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
      Offered · {info.sections} {info.sections === 1 ? 'section' : 'sections'}
    </span>
  ) : (
    <span className="text-[12px] text-text-secondary">Not on the {termLabel} schedule</span>
  );
}

/** Section counts for the plan's courses in `termKey`, from the loaded schedule; null if not loaded. */
function useOfferings(plan, termKey) {
  // The answer is kept with the query it answers, so a changed plan shows nothing
  // until its own answer arrives (no setState needed to clear it).
  const [answer, setAnswer] = useState({ query: '', courses: null });
  const codesKey = [...new Set((plan?.slots ?? []).flatMap((s) => s.options))].sort().join(',');
  const query = codesKey ? `${termKey}|${codesKey}` : '';
  useEffect(() => {
    if (!query) return undefined;
    const ac = new AbortController();
    fetchOfferings(codesKey.split(',').slice(0, 60), termKey, ac.signal)
      .then((r) => {
        if (!ac.signal.aborted && r.status === 'ok') setAnswer({ query, courses: r.courses });
      })
      .catch(() => {}); // offerings are a hint; the plan works without them
    return () => ac.abort();
  }, [query, codesKey, termKey]);
  return query && answer.query === query ? answer.courses : null;
}

/** A big section heading: kicker, title, strong rule; controls on the right. */
function SectionHead({ kicker, title, id, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-b-[1.5px] border-rule pb-3">
      <div>
        <p className="kicker">{kicker}</p>
        <h3 id={id} className="mt-0.5 font-display text-[28px] font-semibold leading-tight text-text-primary">{title}</h3>
      </div>
      {children}
    </div>
  );
}

const COURSE_CODE = /\b[A-Z]{2,5} \d{1,3}[A-Z]{0,2}\b/g;

/** A dated provenance note in a condition, "(shown ... 2026-10-02)", is for maintainers, not students. */
const cleanCondition = (c) => c.replace(/\s*\([^()]*\d{4}-\d{2}-\d{2}[^()]*\)/, '');

/**
 * The program's non-course graduation conditions. One that names a course
 * ("CMPE 294 satisfies it") follows that course's mark; the rest (GPA, an
 * oral exam) can't be known from courses, so they are bullets, not boxes.
 */
function GraduationConditions({ conditions, marks }) {
  if (!conditions?.length) return null;
  return (
    <div className="mt-5 border-t border-border-color pt-4">
      <p className="kicker mb-3">Also needed to graduate</p>
      <ul className="space-y-3 text-[13px] leading-snug text-text-primary">
        {conditions.map((raw) => {
          const codes = [...new Set(raw.match(COURSE_CODE) ?? [])];
          const done = codes.filter((c) => marks[c] === 'done');
          const taking = codes.filter((c) => marks[c] === 'taking');
          const state = done.length ? 'complete' : taking.length ? 'in-progress' : 'open';
          return (
            <li key={raw} className="flex gap-2.5">
              {codes.length ? (
                <span className="mt-px"><StateIcon state={state} size={15} /></span>
              ) : (
                <span aria-hidden="true" className="mx-[5px] mt-[7px] h-1 w-1 shrink-0 rounded-full bg-text-secondary" />
              )}
              <span className={state === 'complete' ? 'text-text-secondary' : ''}>
                {cleanCondition(raw)}
                {done.length > 0 && <span className="mt-0.5 block text-xs font-medium text-success">Met by {done.join(', ')}</span>}
                {!done.length && taking.length > 0 && <span className="mt-0.5 block text-xs text-text-secondary">{taking.join(', ')} this term</span>}
                {!codes.length && <span className="mt-0.5 block text-xs text-text-secondary">Check in MyProgress</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const railCard = 'rounded-lg border border-border-color bg-bg-surface p-5';

function PlanCard({ program, plan, ev, term, load, onLoad, marks, onMark }) {
  const [copied, setCopied] = useState('');
  const state = completion(ev);
  const offered = useOfferings(state === 'open' ? plan : null, term.key);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(planText(program, plan, term, ev));
      setCopied('Copied');
    } catch {
      setCopied("Couldn't copy");
    }
    setTimeout(() => setCopied(''), 2500);
  };
  const togglePlanned = (code) => onMark(code, marks[code] === 'planned' ? null : 'planned');

  // Nothing left to plan: no load picker or copy, just the status and what
  // graduating still takes that courses don't show.
  if (state !== 'open') {
    return (
      <section aria-labelledby="dp-plan-title" className={railCard}>
        <p className="kicker">{term.label}</p>
        <h3 id="dp-plan-title" className="mt-1.5 flex items-start gap-2.5 font-display text-[22px] font-semibold leading-tight text-text-primary">
          <CheckCircle2 size={20} className="mt-1 shrink-0 text-success" aria-hidden="true" />
          Every requirement here is covered
        </h3>
        <p className="mt-1 pl-[30px] text-sm text-text-secondary">
          {state === 'covered-if-passed' ? 'Once this term’s courses pass.' : 'By the courses you’ve marked Done.'}
        </p>
        <GraduationConditions conditions={program.conditions} marks={marks} />
      </section>
    );
  }

  return (
    <section aria-labelledby="dp-plan-title" className={railCard}>
      <p className="kicker">Next semester</p>
      <h3 id="dp-plan-title" className="mt-1 font-display text-[22px] font-semibold leading-tight text-text-primary">
        Plan for {term.label}
      </h3>
      <div className="mt-3 border-b border-border-color pb-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-[13px] text-text-secondary">
            <span id="dp-load-label">Courses</span>
            <div role="radiogroup" aria-labelledby="dp-load-label" className="flex rounded-full border border-border-color bg-bg-surface p-0.5">
              {Array.from({ length: MAX_LOAD - MIN_LOAD + 1 }, (_, i) => MIN_LOAD + i).map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={load === n}
                  onClick={() => onLoad(n)}
                  className={`h-11 w-11 sm:h-7 sm:w-7 rounded-full font-mono text-[13px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    load === n ? 'bg-brand text-on-brand' : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <button type="button" onClick={copy} className={pillButton}>
            {copied === 'Copied' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            {copied || 'Copy plan'}
          </button>
          <span className="sr-only" aria-live="polite">{copied}</span>
        </div>
      </div>

      {plan.slots.length === 0 ? (
        <p className="mt-5 font-display text-lg italic text-text-secondary">
          Nothing to plan right now{plan.notes.length ? ': see the notes below' : ''}.
        </p>
      ) : (
        <ol>
          {plan.slots.map((slot, i) => (
            <li key={`${slot.requirement.id}-${i}`} className="grid grid-cols-[2.25rem_1fr] gap-x-3 border-b border-border-color py-4">
              <span className="pt-0.5 font-mono text-[13px] text-text-secondary">{String(i + 1).padStart(2, '0')}</span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[13px] font-semibold text-text-primary">
                    {slot.requirement.label}
                    {slot.pool && <span className="font-normal text-text-secondary"> · {slot.pool}</span>}
                  </span>
                  {slot.kind === 'choose' && (
                    <span className="text-xs text-text-secondary">
                      Pick {slot.count} of {slot.options.length}
                      {slot.planned?.length ? ` · ${slot.planned.length} planned` : ''}
                    </span>
                  )}
                </div>
                {slot.kind === 'take' ? (
                  <ul className="mt-1.5 space-y-1.5">
                    {slot.options.map((code) => {
                      const planned = marks[code] === 'planned';
                      return (
                        <li key={code} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-sm">
                          <span className="min-w-0">
                            <span className="font-mono text-[13px] font-semibold text-text-primary">{code}</span>
                            {titleOf(program, code) && <span className="ml-2 text-text-primary">{titleOf(program, code)}</span>}
                            <span className="ml-3"><OfferedTag info={offered?.[code]} termLabel={term.label} /></span>
                          </span>
                          <button
                            type="button"
                            aria-pressed={planned}
                            onClick={() => togglePlanned(code)}
                            className={`inline-flex min-h-11 sm:min-h-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                              planned ? PLANNED_CHIP : 'border-border-color text-text-primary hover:border-text-secondary'
                            }`}
                          >
                            {planned ? <><Check size={12} aria-hidden="true" /> Planned</> : `Add to ${term.label}`}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {slot.options.map((code) => {
                      const planned = marks[code] === 'planned';
                      const info = offered?.[code];
                      return (
                        <button
                          key={code}
                          type="button"
                          aria-pressed={planned}
                          onClick={() => togglePlanned(code)}
                          title={planned ? `Planned for ${term.label}: select to remove` : `Add to ${term.label}`}
                          className={`inline-flex min-h-11 sm:min-h-0 items-center gap-1.5 rounded-full border px-3 py-1 text-left text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                            planned ? PLANNED_CHIP : 'border-border-color text-text-primary hover:border-text-secondary'
                          }`}
                        >
                          {planned && <Check size={12} aria-hidden="true" />}
                          <span className="font-mono font-semibold">{code}</span>
                          {titleOf(program, code) && <span className={planned ? '' : 'text-text-secondary'}>{titleOf(program, code)}</span>}
                          {info && (
                            <span
                              aria-label={info.sections > 0 ? `offered, ${info.sections} sections` : 'not offered'}
                              className={`h-1.5 w-1.5 rounded-full ${info.sections > 0 ? 'bg-success' : 'bg-border-color'}`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {state === 'open' && plan.notes.length > 0 && (
        <ul className="mt-4 space-y-1 text-xs text-text-secondary">
          {plan.notes.map((n, i) => (
            <li key={i}>
              {n.course ? <span className="font-mono font-semibold text-text-primary">{n.course} </span> : null}
              {n.text}
            </li>
          ))}
        </ul>
      )}

      {state === 'open' && (
        <p className="mt-4 flex flex-wrap items-center gap-x-1 text-xs text-text-secondary">
          Assumes this term&apos;s Taking courses pass.
          {offered
            ? <> <span aria-hidden="true" className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-success" /> means it&apos;s on the {term.label} schedule.</>
            : <> The {term.label} schedule isn&apos;t loaded yet.</>}
          <a href={scheduleUrl(term.key)} target="_blank" rel="noopener noreferrer" className={`ml-1 inline-flex items-center gap-0.5 ${linkButton}`}>
            Class schedule <ArrowUpRight size={11} aria-hidden="true" />
          </a>
        </p>
      )}

      <GraduationConditions conditions={program.conditions} marks={marks} />
    </section>
  );
}

function SaveStatus({ state, onRetry }) {
  return (
    <div className="flex h-7 items-center gap-2 text-[13px] text-text-secondary" aria-live="polite">
      {state === 'error' ? (
        <>
          <span className="text-danger">Couldn&apos;t save</span>
          <button type="button" onClick={onRetry} className={linkButton}>Retry</button>
        </>
      ) : state === 'pending' || state === 'saving' ? (
        <>
          <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-sjsu-gold" />
          Saving…
        </>
      ) : state === 'saved' ? (
        <>
          <Check size={14} className="text-success" aria-hidden="true" />
          Saved
        </>
      ) : null}
    </div>
  );
}

export default function DegreeProgressPage({ onBack, user, profile, onOpenSettings }) {
  const [report, setReport] = useState(emptyReport);
  const reportRef = useRef(report);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [programs, setPrograms] = useState(null);
  const [programsError, setProgramsError] = useState('');
  const [program, setProgram] = useState(null);
  const [programError, setProgramError] = useState('');

  const queueRef = useRef(null);
  const [saveState, setSaveState] = useState('idle');
  const [leaveBlocked, setLeaveBlocked] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [undoReport, setUndoReport] = useState(null);
  const undoTimer = useRef(null);
  const [rolloverDismissed, setRolloverDismissed] = useState(false);
  const [announce, setAnnounce] = useState('');

  // The student's saved record.
  useEffect(() => {
    let alive = true;
    async function load() {
      setLoadError('');
      if (!user?.id) {
        setLoading(false);
        return;
      }
      try {
        const loaded = sanitizeReport(await fetchDegreeProgress(user.id));
        if (alive) {
          reportRef.current = loaded;
          setReport(loaded);
        }
      } catch (err) {
        if (alive) setLoadError(err?.message || 'Could not load your saved progress.');
      } finally {
        if (alive) setLoading(false);
      }
    }
    load();
    return () => { alive = false; };
  }, [user?.id, reloadKey]);

  // Autosave: one queue per signed-in student, flushed when the page goes away.
  useEffect(() => {
    if (!user?.id) return undefined;
    const userId = user.id;
    const queue = createSaveQueue(async (next) => {
      const clean = sanitizeReport(next);
      if (reportChars(clean) > REPORT_CHAR_BUDGET) throw new Error('Too many courses to save.');
      await saveDegreeProgress(userId, isEmptyReport(clean) ? null : clean);
    });
    queueRef.current = queue;
    const off = queue.onState(setSaveState);
    return () => {
      off();
      queueRef.current = null;
      queue.flush().finally(() => queue.dispose());
    };
  }, [user?.id]);

  // Closing the tab with an unsaved change asks first.
  useEffect(() => {
    if (saveState !== 'pending' && saveState !== 'saving' && saveState !== 'error') return undefined;
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [saveState]);

  useEffect(() => () => clearTimeout(undoTimer.current), []);

  // The programs on offer; graduate programs only for now.
  useEffect(() => {
    let alive = true;
    async function load() {
      setProgramsError('');
      try {
        const list = await fetchProgramIndex();
        if (alive) setPrograms(list.filter((p) => p.level === 'graduate'));
      } catch (err) {
        if (alive) setProgramsError(err?.message || 'Could not load the program list.');
      }
    }
    load();
    return () => { alive = false; };
  }, [reloadKey]);

  const isGraduate = profile?.class_standing === 'Graduate';
  const major = (profile?.major || '').trim();
  const matched = useMemo(
    () => (programs && isGraduate ? matchProgram(major, programs, 'graduate') : null),
    [programs, isGraduate, major]
  );
  const programId = matched?.id ?? null;

  // That program's rules. A stale response is dropped.
  useEffect(() => {
    let alive = true;
    async function load() {
      setProgramError('');
      if (!programId) {
        setProgram(null);
        return;
      }
      try {
        const data = await fetchProgram(programId);
        if (alive) setProgram(data);
      } catch (err) {
        if (alive) {
          setProgram(null);
          setProgramError(err?.message || 'Could not load this program’s requirements.');
        }
      }
    }
    load();
    return () => { alive = false; };
  }, [programId, reloadKey]);

  // The specialization comes from the courses; project or thesis is asked.
  const choices = useMemo(
    () => (program ? resolveChoices(program, report.courses, report.choices) : {}),
    [program, report.courses, report.choices]
  );
  const ev = useMemo(() => (program ? evaluate(program, report.courses, choices) : null), [program, report.courses, choices]);
  const plan = useMemo(
    () => (program ? planNext(program, report.courses, choices, report.load) : null),
    [program, report.courses, choices, report.load]
  );
  const anyPlanned = Object.values(report.courses).includes('planned');
  const projected = useMemo(() => {
    if (!program || !anyPlanned) return null;
    const marks = withPlanned(report.courses);
    return evaluate(program, marks, resolveChoices(program, marks, report.choices));
  }, [program, anyPlanned, report.courses, report.choices]);
  const summary = useMemo(() => (ev ? summarize(ev) : null), [ev]);
  const term = useMemo(() => nextTerm(), []);
  const assignedTo = useMemo(() => {
    const m = new Map();
    for (const rp of ev?.requirements ?? []) for (const a of rp.assigned) m.set(a.code, { req: rp.requirement.id, pool: a.pool });
    return m;
  }, [ev]);

  /** Every change goes through here: state, then a scheduled save. */
  const apply = useCallback((fn) => {
    const next = { ...fn(reportRef.current), updated_at: localDay() };
    reportRef.current = next;
    setReport(next);
    setLeaveBlocked(false);
    queueRef.current?.schedule(next);
  }, []);
  const mark = useCallback(
    (code, status) => apply((prev) => ({ ...prev, courses: setStatus(prev.courses, code, status) })),
    [apply]
  );
  const choose = (id, value) =>
    apply((prev) => {
      const next = { ...prev.choices };
      if (value) next[id] = value;
      else delete next[id];
      return { ...prev, choices: next };
    });

  const handleBack = async () => {
    const queue = queueRef.current;
    if (queue && queue.unsaved()) {
      const ok = await queue.flush();
      if (!ok) {
        setLeaveBlocked(true);
        return;
      }
    }
    onBack();
  };

  const doClear = () => {
    const previous = reportRef.current;
    apply(() => ({ ...emptyReport(), load: previous.load }));
    setConfirmClear(false);
    setUndoReport(previous);
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndoReport(null), UNDO_MS);
  };
  const doUndo = () => {
    const previous = undoReport;
    setUndoReport(null);
    clearTimeout(undoTimer.current);
    if (previous) apply(() => previous);
  };

  const onPick = (hit) => {
    if (report.courses[hit.code] === 'done') {
      setAnnounce(`${hit.code} is already Done`);
      return;
    }
    mark(hit.code, 'done');
    setAnnounce(`Marked ${hit.code} Done`);
  };

  const takingCodes = Object.keys(report.courses).filter((c) => report.courses[c] === 'taking').sort(byCode);
  const plannedCodes = Object.keys(report.courses).filter((c) => report.courses[c] === 'planned').sort(byCode);
  const showRollover = !rolloverDismissed && rolloverDue(report);

  const covered = programs ? programs.map((p) => p.name).join(', ') : '';
  const groups = useMemo(() => {
    const out = [];
    for (const rp of ev?.requirements ?? []) {
      const title = rp.requirement.group ?? null;
      const last = out[out.length - 1];
      if (last && last.title === title) last.items.push(rp);
      else out.push({ title, items: [rp] });
    }
    return out;
  }, [ev]);
  const uncountedListed = (ev?.uncounted ?? []).filter((u) => program?.courses[u.code]);
  const others = program
    ? Object.keys(report.courses).filter((c) => isMarked(report.courses[c]) && !program.courses[c]).sort(byCode)
    : [];
  const retry = () => setReloadKey((k) => k + 1);
  const settingsAction = (label) => (onOpenSettings ? <ActionButton onClick={onOpenSettings}>{label}</ActionButton> : null);

  const ready = program && ev && plan && summary && !loading;
  const countedUnits = ev ? ev.doneUnits + ev.takingUnits : 0;
  const plannedUnits = ev && projected ? Math.max(0, projected.doneUnits + projected.takingUnits - countedUnits) : 0;
  const sourcePage = program?.sources.find((s) => s.kind === 'page');
  const wrap = 'mx-auto w-full max-w-6xl px-5 md:px-10';

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-bg-main text-text-primary transition-colors duration-300">
      {/* Header */}
      <header className="border-b border-border-color">
        <div className={`${wrap} pt-5 pb-6`}>
          <button
            type="button"
            onClick={handleBack}
            className="mb-4 inline-flex items-center gap-1.5 text-sm text-text-secondary transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            Back to chat
          </button>
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <p className="kicker">San José State · Services</p>
              <h1 className="mt-1 font-display text-[40px] font-semibold leading-none tracking-tight">Degree Progress</h1>
              {program && (
                <p className="mt-3 text-[15px] text-text-secondary">
                  <span className="font-medium text-text-primary">{program.name}</span>
                  <span aria-hidden="true"> · </span>
                  {program.total_units} units
                  {onOpenSettings && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <button type="button" onClick={onOpenSettings} className={`text-[13px] ${linkButton}`}>
                        Change in Settings
                      </button>
                    </>
                  )}
                </p>
              )}
            </div>
            <SaveStatus state={saveState} onRetry={() => queueRef.current?.retry()} />
          </div>
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className={`${wrap} py-10`}>
          <p className="sr-only" aria-live="polite">{announce}</p>

          <div className="mb-8 space-y-3 empty:hidden">
            {leaveBlocked && (
              <Notice
                tone="error"
                action={
                  <div className="flex gap-2">
                    <ActionButton onClick={() => queueRef.current?.retry()}>Try again</ActionButton>
                    <ActionButton onClick={onBack}>Leave anyway</ActionButton>
                  </div>
                }
              >
                Your latest changes didn&apos;t save.
              </Notice>
            )}
            {(loadError || programsError || programError) && (
              <Notice tone="error" action={<ActionButton onClick={retry}>Retry</ActionButton>}>
                {loadError || programsError || programError}
              </Notice>
            )}

            {/* Which program, from Settings: one clear card per missing piece */}
            {programs && !isGraduate && (
              <Notice action={settingsAction('Update class standing')}>
                Degree Progress covers graduate programs for now: {covered}. If you&apos;re a graduate student, set your
                class standing to Graduate in Settings.
              </Notice>
            )}
            {programs && isGraduate && !major && (
              <Notice action={settingsAction('Add your major')}>
                Add your major in Settings and your program&apos;s requirements will show up here.
              </Notice>
            )}
            {programs && isGraduate && major && !matched && (
              <Notice action={settingsAction('Check your major')}>
                There&apos;s no plan for &ldquo;{major}&rdquo; yet. Covered programs: {covered}. If yours is one of them,
                check how your major is spelled in Settings.
              </Notice>
            )}
            {ready && showRollover && (
              <Notice
                tone="warn"
                action={
                  <div className="flex flex-wrap gap-2">
                    {takingCodes.length > 0 && (
                      <ActionButton
                        primary
                        onClick={() => apply((prev) => {
                          let courses = prev.courses;
                          for (const c of takingCodes) courses = setStatus(courses, c, 'done');
                          return { ...prev, courses };
                        })}
                      >
                        Mark all Done
                      </ActionButton>
                    )}
                    {plannedCodes.length > 0 && (
                      <ActionButton
                        onClick={() => apply((prev) => {
                          let courses = prev.courses;
                          for (const c of plannedCodes) courses = setStatus(courses, c, 'taking');
                          return { ...prev, courses };
                        })}
                      >
                        Move Planned to Taking
                      </ActionButton>
                    )}
                    <ActionButton onClick={() => setRolloverDismissed(true)}>Not yet</ActionButton>
                  </div>
                }
              >
                <span className="font-semibold">It&apos;s a new term.</span>
                {takingCodes.length > 0 && <> Did you finish {takingCodes.join(', ')}?</>}
                {plannedCodes.length > 0 && <> Are you now taking {plannedCodes.join(', ')}?</>}
              </Notice>
            )}
          </div>

          {(loading || (matched && !program && !programError)) && (
            <div className="grid animate-pulse gap-10 md:grid-cols-2" aria-busy="true">
              <div className="space-y-4">
                <div className="h-3 w-24 rounded bg-bg-hover" />
                <div className="h-16 w-40 rounded bg-bg-hover" />
                <div className="h-2.5 rounded-full bg-bg-hover" />
              </div>
              <div className="space-y-3">
                {[1, 2, 3, 4].map((i) => <div key={i} className="h-8 rounded bg-bg-hover/70" />)}
              </div>
              <span className="sr-only">Loading…</span>
            </div>
          )}

          {ready && (
            <div className="space-y-16">
              {/* Main column on the left; the plan rides along on the right. On
                  narrow screens it stacks: progress, plan, requirements. */}
              <div className="grid gap-x-12 gap-y-14 lg:grid-cols-[minmax(0,1fr)_22rem]">
              <div className="space-y-8 lg:col-start-1 lg:row-start-1">
              {/* Am I on track? */}
              <section aria-label="Progress" className="grid gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                <div>
                  <p className="kicker">Units counted</p>
                  <p className="mt-2 font-display text-[68px] font-semibold leading-none tracking-tight text-text-primary">
                    {countedUnits}
                    <span className="ml-2 font-sans text-lg font-medium tracking-normal text-text-secondary">of {program.total_units}</span>
                  </p>
                  <div className="mt-5">
                    <UnitsBar done={ev.doneUnits} taking={ev.takingUnits} planned={plannedUnits} total={program.total_units} />
                  </div>
                  <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-text-secondary" aria-live="polite">
                    <LegendItem dot="bg-success" label="Done" value={ev.doneUnits} />
                    <LegendItem dot="bg-sjsu-gold" label="Taking" value={ev.takingUnits} />
                    {plannedUnits > 0 && <LegendItem dot="bg-primary/50" label="Planned" value={plannedUnits} />}
                    <LegendItem dot="bg-bg-hover ring-1 ring-border-color" label="To go" value={Math.max(0, program.total_units - countedUnits)} />
                  </ul>
                  {projected && (
                    <p className="mt-4 text-sm text-text-secondary">
                      With your plan:{' '}
                      <span className="font-semibold text-text-primary">
                        {projected.doneUnits + projected.takingUnits} of {program.total_units} units
                      </span>
                    </p>
                  )}
                </div>

                <div>
                  <p className="kicker">
                    Requirements · {summary.complete} of {summary.items.length} complete
                  </p>
                  <ul className="mt-2 border-t border-border-color" aria-label="Requirements">
                    {summary.items.map((item) => {
                      const rp = ev.requirements.find((r) => r.requirement.id === item.id);
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => scrollToRequirement(item.id)}
                            className="group flex min-h-11 sm:min-h-0 w-full items-center gap-2.5 border-b border-border-color py-2.5 pr-1 text-left text-sm transition-colors hover:bg-bg-hover/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <StateIcon state={item.state} size={15} />
                            <span className="min-w-0 flex-1 truncate text-text-primary">{item.label}</span>
                            {rp && (
                              <span className="font-mono text-xs text-text-secondary">
                                {Math.min(rp.doneUnits + rp.takingUnits, rp.requirement.units)}/{rp.requirement.units}
                              </span>
                            )}
                            <ChevronRight size={14} aria-hidden="true" className="text-text-secondary opacity-0 transition-opacity group-hover:opacity-100" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </section>

              {/* Asked choices; the specialization is read from the courses */}
              {program.choices.some((c) => !c.infer) && (
                <div className="flex flex-wrap gap-3">
                  {program.choices.filter((c) => !c.infer).map((c) => (
                    <label
                      key={c.id}
                      htmlFor={`dp-choice-${c.id}`}
                      className={`relative inline-flex items-center rounded-full border py-1.5 pl-4 pr-8 text-sm transition-colors focus-within:ring-2 focus-within:ring-primary/30 ${
                        choices[c.id] ? 'border-text-primary bg-bg-surface' : 'border-sjsu-gold bg-gold-soft/50'
                      }`}
                    >
                      <span className="mr-2 text-text-secondary">{c.label}</span>
                      <select
                        id={`dp-choice-${c.id}`}
                        value={choices[c.id] ?? ''}
                        onChange={(e) => choose(c.id, e.target.value)}
                        className="cursor-pointer appearance-none bg-transparent font-medium text-text-primary focus:outline-none"
                      >
                        <option value="">Not decided yet</option>
                        {c.options.map((o) => (
                          <option key={o.id} value={o.id}>{o.label}</option>
                        ))}
                      </select>
                      <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-3 text-text-secondary" />
                    </label>
                  ))}
                </div>
              )}

              </div>

              <aside aria-label="Next semester" className="lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-h-[calc(100dvh-14rem)] lg:self-start lg:overflow-y-auto">
              <PlanCard
                program={program}
                plan={plan}
                ev={ev}
                term={term}
                load={report.load}
                onLoad={(n) => apply((prev) => ({ ...prev, load: n }))}
                marks={report.courses}
                onMark={mark}
              />
              </aside>

              {/* Requirements */}
              <section aria-labelledby="dp-req-title" className="lg:col-start-1 lg:row-start-2">
                <SectionHead kicker="Your courses" title="Requirements" id="dp-req-title" />

                <div className="mt-5">
                  <CourseSearch program={program} marks={report.courses} onPick={onPick} />
                </div>

                <div className="mt-12 space-y-14">
                  {groups.map((g, i) => program.merge_groups?.includes(g.title) ? (
                    <MergedGroupCard
                      key={g.title}
                      program={program}
                      title={g.title}
                      items={g.items}
                      marks={report.courses}
                      assignedTo={assignedTo}
                      onMark={mark}
                      choices={choices}
                    />
                  ) : (
                    <div key={g.title ?? `g${i}`} className="space-y-12">
                      {g.title && <p className="kicker -mb-8">{g.title}</p>}
                      {g.items.map((rp) => (
                        <RequirementCard
                          key={rp.requirement.id}
                          program={program}
                          rp={rp}
                          marks={report.courses}
                          assignedTo={assignedTo}
                          onMark={mark}
                          choiceLabel={program.choices.find((c) => c.id === rp.requirement.choice)?.label}
                        />
                      ))}
                    </div>
                  ))}
                </div>

                {uncountedListed.length > 0 && (
                  <div className="mt-10">
                    <Notice tone="warn">
                      Marked but not counted (a limit is reached or the requirement is full):{' '}
                      <span className="font-mono">{uncountedListed.map((u) => u.code).join(', ')}</span>.
                    </Notice>
                  </div>
                )}

                {/* Courses the rules don't list */}
                {others.length > 0 && (
                  <Block className="mt-14">
                    <h4 className="font-display text-[20px] font-semibold text-text-primary">Other courses</h4>
                    <p className="mt-1 text-[13px] text-text-secondary">
                      These count only where a rule accepts any course of that kind.
                    </p>
                    <ul className="mt-3 divide-y divide-border-color border-y border-border-color">
                      {others.map((code) => {
                        const owner = assignedTo.get(code)?.req;
                        const ownerLabel = owner && program.requirements.find((r) => r.id === owner)?.label;
                        const status = report.courses[code];
                        return (
                          <CourseRow
                            key={code}
                            code={code}
                            title={null}
                            status={status}
                            note={
                              status === 'planned'
                                ? 'Planned for next term'
                                : ownerLabel ? `Counts toward ${ownerLabel}` : "Doesn't count automatically; ask your advisor"
                            }
                            onChange={(s) => mark(code, s)}
                            onRemove={() => mark(code, null)}
                          />
                        );
                      })}
                    </ul>
                  </Block>
                )}

                {program.notes?.length > 0 && (
                  <div className="mt-12">
                    <p className="kicker mb-2">Program notes</p>
                    <ul className="list-disc space-y-1 pl-5 text-[13px] text-text-secondary">
                      {program.notes.map((n) => <li key={n}>{n}</li>)}
                    </ul>
                  </div>
                )}
              </section>
              </div>

              {/* Source, authority, and clear (with a confirm and an undo) */}
              <footer className="flex flex-wrap items-start justify-between gap-4 border-t border-border-color pt-4 pb-4 text-xs text-text-secondary">
                <p className="max-w-xl">
                  A planning guide from{' '}
                  {sourcePage ? (
                    <a href={sourcePage.url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-0.5 ${linkButton}`}>
                      the {program.department} department&apos;s requirements <ArrowUpRight size={11} aria-hidden="true" />
                    </a>
                  ) : (
                    <>the SJSU catalog, copied {program.sources[0]?.copied}</>
                  )}
                  . MyProgress in MySJSU and your advisor have the final say.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {undoReport ? (
                    <span role="status" className="flex items-center gap-2">
                      Cleared.
                      <button type="button" onClick={doUndo} className={`font-medium ${linkButton}`}>Undo</button>
                    </span>
                  ) : confirmClear ? (
                    <span className="flex flex-wrap items-center gap-2">
                      Clear every mark and choice?
                      <button
                        type="button"
                        onClick={doClear}
                        className="min-h-11 sm:min-h-0 rounded-full border border-danger/40 px-3 py-1 font-medium text-danger hover:bg-danger-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        Clear
                      </button>
                      <ActionButton onClick={() => setConfirmClear(false)}>Cancel</ActionButton>
                    </span>
                  ) : (
                    !isEmptyReport(report) && (
                      <button
                        type="button"
                        onClick={() => setConfirmClear(true)}
                        className="inline-flex min-h-11 sm:min-h-0 items-center gap-1.5 rounded-full px-2 py-1 transition-colors hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Clear all
                      </button>
                    )
                  )}
                </div>
              </footer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
