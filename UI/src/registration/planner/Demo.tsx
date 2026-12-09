import { useState } from 'react';
import { buildingByCode, directionsUrl } from '../../campusMap/buildings';
import type { ClassQuery, ClassesPayload } from '../lib/api';
import { PlanWorkspace } from './PlanWorkspace';
import sample from './sample.json';
import deadlineSample from './sample-deadlines.json';
import { DeadlinesTab } from '../RegistrationInfoPage';
import { DeadlineWatchlist, useWatchlist } from '../DeadlineWatchlist';
import type { DeadlineEvent, DeadlinesPayload } from '../lib/api';
import { RegistrationHeader, registrationWidth, type RegistrationTab } from '../RegistrationHeader';

const TERM = 'fall-2026';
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
  const [tab, setTab] = useState<RegistrationTab>('planner');
  const store = useWatchlist('demo');
  return <main aria-labelledby="reg-heading" className="flex h-dvh flex-col bg-bg-main text-text-primary">
    <RegistrationHeader tab={tab} onTab={setTab} term={<p className="text-sm text-text-secondary">Fall 2026 sample</p>} />
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className={`${registrationWidth} pb-8 pt-5 sm:pt-7`}>
        <div role="tabpanel" id="reg-panel-deadlines" aria-labelledby="reg-tab-deadlines" hidden={tab !== 'deadlines'}>
          <DeadlinesTab term={TERM} today="2026-10-01" store={store} load={loadSampleDeadlines} />
        </div>
        <div role="tabpanel" id="reg-panel-watchlist" aria-labelledby="reg-tab-watchlist" hidden={tab !== 'watchlist'}>
          {tab === 'watchlist' && <DeadlineWatchlist store={store} onBrowse={() => setTab('deadlines')} />}
        </div>
        <PlanWorkspace owner="demo" term={TERM} tab={tab} onTab={setTab} onOpenMap={showBuilding} searchClasses={searchSample} examples={['AE 112', 'AAS 1', 'ENGL 1A', 'MATH']} />
      </div>
    </div>
  </main>;
}
