import { useEffect, useState } from 'react';
import { CalendarDays, Copy, Download, MapPin, Plus, Star, X } from 'lucide-react';
import type { ClassSection } from '../lib/api';
import { buildingForRoom } from '../../campusMap/buildings';
import { calendar, clock, conflicts, DAYS, emptyPlans, schedule, weeklyStats, type PlanId, type Plans, type Slot } from './schedule';
import './planner.css';

export function usePlans(key: string) {
  const read = (): Plans => {
    try {
      const p = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (p && ['A','B'].includes(p.active) && ['A','B'].includes(p.preferred)
        && [p.A,p.B].every(list => Array.isArray(list) && list.every(s => s && typeof s.course_key === 'string' && Number.isInteger(s.class_number)))) return p;
    } catch { /* Unavailable browser storage or an older format. */ }
    return emptyPlans();
  };
  const [plans, set] = useState(read);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const sync = (e: StorageEvent) => { if (!e.key || e.key === key) set(read()); };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]); // Parent remounts this workspace when its storage key changes.
  function change(next: Plans) {
    try { localStorage.setItem(key, JSON.stringify(next)); setFailed(false); }
    catch { setFailed(true); }
    set(next);
  }
  function add(s: ClassSection) {
    const list = plans[plans.active];
    if (!list.some(c => c.class_number === s.class_number)) change({ ...plans, [plans.active]: [...list, s] });
  }
  return { plans, change, add, failed };
}
type Store = ReturnType<typeof usePlans>;

function agenda(slots: Slot[], onMap?: (code: string) => void) {
  return DAYS.map((day, i) => {
    const list = slots.filter(s => s.day === i);
    return list.length > 0 && <div className="sp-agenda-day" key={day}>
      <h4>{day}</h4><div>{list.map(s => {
        const building = s.room && buildingForRoom(s.room);
        return <div className="sp-entry" key={s.section.class_number + '-' + s.index}>
          <b>{s.section.course_key}</b> <span>{clock(s.start)} – {clock(s.end)}</span>
          {s.room && (building && onMap ? <button className="sp-room" onClick={() => onMap(building.code)}><MapPin size={12}/>{s.room}</button> : <small>{s.room}</small>)}
        </div>;
      })}</div>
    </div>;
  });
}

function Week({ slots, onMap }: { slots: Slot[]; onMap?: (code: string) => void }) {
  const days = DAYS.slice(0, Math.max(5, ...slots.map(s => s.day + 1)));
  const courses = [...new Set(slots.map(s => s.section.course_key))].sort();
  const firstHour = Math.floor(Math.min(...slots.map(s => s.start)) / 60);
  const lastHour = Math.ceil(Math.max(...slots.map(s => s.end)) / 60);
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  return <>
    <div className="sp-week" aria-label="Weekly timetable in Pacific time" style={{ gridTemplateColumns: '3rem repeat(' + days.length + ', minmax(0,1fr))' }}>
      <div aria-hidden="true"><h4>&nbsp;</h4>{hours.map(h => <div className="sp-axis" key={h}>{h % 12 || 12}{h < 12 ? 'am' : 'pm'}</div>)}</div>
      {days.map((d, i) => {
        const events = slots.filter(s => s.day === i);
        // Split overlapping blocks into separate lanes, including partial-term sections.
        const laneEnds: number[] = [];
        const lanes = events.map(s => {
          let lane = laneEnds.findIndex(end => end <= s.start);
          if (lane < 0) lane = laneEnds.length;
          laneEnds[lane] = s.end;
          return lane;
        });

        return <div key={d}><h4>{d}</h4><div className="sp-day" style={{ height: hours.length * 4 + 'rem' }}>
          {events.map((s, j) => {
            const overlapping = events.some((event, k) => k !== j && event.start < s.end && s.start < event.end);
            const width = overlapping ? 100 / laneEnds.length : 100;
            const building = s.room && buildingForRoom(s.room);
            const label = s.section.course_key + ' · ' + clock(s.start) + ' – ' + clock(s.end) + ' · ' + (s.room ?? 'Room TBA');
            return <article key={s.section.class_number + '-' + s.index} title={label} aria-label={label} data-tone={courses.indexOf(s.section.course_key) % 3}
              style={{ top: (s.start / 60 - firstHour) * 4 + 'rem', height: (s.end - s.start) / 15 + 'rem', left: (overlapping ? lanes[j] * width : 0) + '%', width: width + '%' }}>
              <b>{s.section.course_key}</b><span>{clock(s.start)} – {clock(s.end)}</span>
              {building && onMap ? <button className="sp-room" onClick={() => onMap(building.code)}>{s.room}</button> : <small>{s.room}</small>}
            </article>;
          })}
        </div></div>;
      })}
    </div>
    <div className="sp-mobile">{agenda(slots, onMap)}</div>
  </>;
}

function Comparison({ plans }: { plans: Plans }) {
  return <div className="sp-compare">{(['A','B'] as const).map(id => {
    const { slots, pending } = schedule(plans[id]);
    const stats = weeklyStats(slots);
    const count = conflicts(slots).length;
    return <section key={id}><h3>Plan {id}{plans.preferred === id && <Star size={15} aria-label="Preferred"/>}</h3>
      <p>{stats.campus} campus days · {stats.gaps} min between classes · {count} {count === 1 ? 'overlap' : 'overlaps'}</p>
      {agenda(slots)}{pending.length > 0 && <p>Time to confirm · {pending.map(s => s.section.course_key).join(', ')}</p>}
      {!plans[id].length && <p>No sections added.</p>}
    </section>;
  })}</div>;
}

export function Planner({ store, term, findClasses, onMap }: { store: Store; term: string; findClasses: () => void; onMap?: (code: string) => void }) {
  const { plans, change } = store;
  const [compare, setCompare] = useState(false);
  const [confirmCopy, setConfirmCopy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const id = plans.active, other = id === 'A' ? 'B' : 'A';
  const list = plans[id], { slots, pending } = schedule(list);
  const overlaps = conflicts(slots);
  const file = exporting ? calendar(plans[plans.preferred], term, plans.preferred) : null;
  function select(next: PlanId) {
    change({ ...plans, active: next }); setConfirmCopy(false); setExporting(false);
  }
  function copy() {
    if (plans[other].length && !confirmCopy) { setConfirmCopy(true); return; }
    change({ ...plans, [other]: [...list], active: other }); setConfirmCopy(false); setExporting(false);
  }
  function download() {
    if (!file?.count) return;
    const url = URL.createObjectURL(new Blob([file.text], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = term + '-plan-' + plans.preferred + '.ics'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); setExporting(false);
  }
  const hasSections = plans.A.length > 0 || plans.B.length > 0;
  return <section className="sp" aria-label="Schedule planner">
    <div className="sp-bar">
      <div className="sp-switch" role="group" aria-label="Active plan">{(['A','B'] as const).map(p =>
        <button key={p} aria-pressed={p === id} onClick={() => select(p)}>Plan {p}{p === plans.preferred && <Star size={13} aria-label="Preferred"/>}</button>)}</div>
      <div className="sp-toolbar-actions">
        {hasSections && <button type="button" className="sp-compare-toggle" aria-pressed={compare} onClick={() => setCompare(!compare)}>{compare ? 'Close comparison' : 'Compare plans'}</button>}
        <button type="button" className="sp-primary" onClick={findClasses}><Plus size={16} aria-hidden="true"/>Find classes</button>
      </div>
    </div>
    {store.failed && <p className="sp-pending" role="status">Browser storage is unavailable. Changes last for this visit.</p>}
    {compare ? <Comparison plans={plans}/> : <>
      {!list.length ? <div className="sp-empty"><CalendarDays size={23} aria-hidden="true"/><div><h2>Plan {id} is empty</h2><p>Add a section from Class Search to see its weekly meetings.</p></div></div> : <>
        <div className="sp-rule"><h2>Weekly schedule</h2><span>{list.length} {list.length === 1 ? 'section' : 'sections'} · Pacific time</span></div>
        {overlaps.length > 0 && <div className="sp-alert" role="status"><strong>Meeting conflicts</strong>{overlaps.map(({ a,b,start,end,uncertain }) =>
          <p key={[a.day,a.section.class_number,a.index,b.section.class_number,b.index].join('-')}>{a.section.course_key} #{a.section.class_number} and {b.section.course_key} #{b.section.class_number} · {DAYS[a.day]} {clock(start)} – {clock(end)}{uncertain && ' (check section dates)'}</p>)}</div>}
        {slots.length > 0 && <Week slots={slots} onMap={onMap}/>}
        {pending.length > 0 && <div className="sp-pending"><strong>Time to confirm</strong>{pending.map(({ section, index }) => <p key={section.class_number + '-' + index}>{section.course_key} · #{section.class_number} · Meeting {index + 1}</p>)}</div>}
        <div className="sp-rule"><h2>Selected sections</h2></div>
        <ul className="sp-sections">{list.map(s => <li key={s.class_number}><div><b>{s.course_key}</b> {s.title}<small>Section {s.section ?? 'TBA'} · #{s.class_number} · {s.start_date ?? '?'} – {s.end_date ?? '?'}</small></div>
          <button aria-label={'Remove ' + s.course_key + ' ' + s.class_number} onClick={() => change({ ...plans, [id]: list.filter(c => c.class_number !== s.class_number) })}><X size={16}/></button></li>)}</ul>
      </>}
    </>}
    {(list.length > 0 || plans[plans.preferred].length > 0) && <div className="sp-actions">{list.length > 0 && <button onClick={copy}><Copy size={14}/>{confirmCopy ? 'Replace Plan ' + other + '?' : 'Copy to Plan ' + other}</button>}
      {confirmCopy && <button onClick={() => setConfirmCopy(false)}>Cancel</button>}
      {list.length > 0 && id !== plans.preferred && <button onClick={() => change({ ...plans, preferred: id })}><Star size={14}/>Make preferred</button>}
      {plans[plans.preferred].length > 0 && <button onClick={() => setExporting(!exporting)}><Download size={14}/>Export Plan {plans.preferred}</button>}
    </div>}
    {file && <section className="sp-export"><h3>Export Plan {plans.preferred}</h3><p>Weekly meetings repeat through each section’s end date, including campus breaks.</p>
      {file.skipped.length > 0 && <p>Missing times or dates · Skipping affected meetings for {file.skipped.map(n => '#' + n).join(', ')}.</p>}
      <button className="sp-primary" disabled={!file.count} onClick={download}>Download calendar (.ics)</button> <button onClick={() => setExporting(false)}>Cancel</button></section>}
  </section>;
}
