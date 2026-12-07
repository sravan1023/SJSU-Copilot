import { useState } from 'react';
import { buildingByCode, directionsUrl } from '../../campusMap/buildings';
import type { ClassQuery, ClassesPayload } from '../lib/api';
import { PlanWorkspace } from './PlanWorkspace';
import sample from './sample.json';
import deadlineSample from './sample-deadlines.json';
import { DeadlinesTab } from '../RegistrationInfoPage';
import { DeadlineWatchlist, useWatchlist } from '../DeadlineWatchlist';
import type { DeadlineEvent, DeadlinesPayload } from '../lib/api';

const TERM = 'fall-2026';
const labels = { deadlines: 'Deadlines', watchlist: 'Watchlist', classes: 'Class Search', planner: 'Schedule Planner' };
async function loadSampleDeadlines(): Promise<DeadlinesPayload> {
  const snapshot = { term: TERM, fetched_at: '2026-10-01T12:00:00Z', verified_at: '2026-10-01T12:00:00Z', page_last_updated: null, stale: false };
  return { term: TERM, label: 'Fall 2026', status: 'ok', how: 'sample',
    snapshot: { ...snapshot, source_url: 'https://www.sjsu.edu/registrar/calendar/fall-2026.php' },
    academic_snapshot: { ...snapshot, source_url: 'https://www.sjsu.edu/classes/calendar/2026-2027.php' },
    events: deadlineSample as DeadlineEvent[],
  };
}
async function searchSample(query: ClassQuery): Promise<ClassesPayload> {
  const q = (query.q ?? '').trim().toLowerCase();
  const classes = sample.filter(s => (s.course_key + ' ' + s.title + ' ' + s.class_number).toLowerCase().includes(q)
    && (!query.mode || s.mode === query.mode) && (!query.ge || (s.satisfies as string[]).includes(query.ge))
    && (!query.openOnly || (s.open_seats ?? 0) > 0));
  return { classes, term: TERM, label: 'Fall 2026 sample', status: 'ok', has_more: false, offset: 0, snapshot: null, mysjsu_url: 'https://my.sjsu.edu/' };
}
function showBuilding(code: string) {
  const b = buildingByCode(code);
  if (b) window.open(directionsUrl(b), '_blank', 'noopener,noreferrer');
}
export default function Demo() {
  const [tab, setTab] = useState<keyof typeof labels>('planner');
  const store = useWatchlist('demo');
  return <main className="h-dvh overflow-auto bg-bg-main text-text-primary"><div className="mx-auto max-w-5xl px-5 pb-16 pt-10 md:px-10">
    <header><p className="kicker">San José State · Services</p>
      <h1 className="mt-1 text-[34px] font-semibold tracking-tight">Registration</h1>
      <p className="mt-2 text-sm text-text-secondary">Fall 2026 sample data · Captured October 1, 2026</p>
      <div role="tablist" aria-label="Registration sections" className="mb-8 mt-6 flex gap-4 overflow-x-auto sm:gap-6 border-b border-border-color">
        {(Object.keys(labels) as (keyof typeof labels)[]).map(id => <button key={id} role="tab" id={'reg-tab-' + id} aria-controls={'reg-panel-' + id} aria-selected={tab === id} onClick={() => setTab(id)}
          className={'shrink-0 border-b-2 pb-3 text-sm ' + (tab === id ? 'border-sjsu-gold font-semibold' : 'border-transparent text-text-secondary')}>{labels[id]}</button>)}
      </div>
    </header>
    {tab === 'deadlines' && <div role="tabpanel" id="reg-panel-deadlines" aria-labelledby="reg-tab-deadlines"><DeadlinesTab term={TERM} today="2026-10-01" store={store} load={loadSampleDeadlines}/></div>}
    {tab === 'watchlist' && <div role="tabpanel" id="reg-panel-watchlist" aria-labelledby="reg-tab-watchlist"><DeadlineWatchlist store={store} onBrowse={() => setTab('deadlines')}/></div>}
    <PlanWorkspace owner="demo" term={TERM} tab={tab} onTab={setTab} onOpenMap={showBuilding} searchClasses={searchSample} examples={['AE 112','AAS 1','ENGL 1A','MATH']}/>
  </div></main>;
}
