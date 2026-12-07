import { ClassSearchTab } from '../ClassTabs';
import type { fetchClasses } from '../lib/api';
import { Planner, usePlans } from './Planner';

export function PlanWorkspace({ term, owner, tab, onTab, onOpenMap, searchClasses, examples }: {
  term?: string; owner: string; tab: string; onTab: (tab: 'planner' | 'classes') => void;
  onOpenMap?: (code: string) => void;
  searchClasses?: typeof fetchClasses; examples?: string[];
}) {
  const store = usePlans('sjsu-planner-v1:' + owner + ':' + term);
  const id = store.plans.active;
  return <>
    <div id="reg-panel-classes" role="tabpanel" aria-labelledby="reg-tab-classes" hidden={tab !== 'classes'}>
      {term && <div className="mb-3 flex items-center justify-between gap-2 text-sm text-text-secondary">
        <span>Adding to <strong className="font-medium text-text-primary">Plan {id}</strong></span>
        <button type="button" className="rounded-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary" onClick={() => onTab('planner')}>View plan ({store.plans[id].length}) →</button>
      </div>}
      <ClassSearchTab term={term} searchClasses={searchClasses} examples={examples} onOpenMap={onOpenMap}
        planner={term ? { planName: id, selected: store.plans[id].map(s => s.class_number), add: store.add } : undefined}/>
    </div>
    <div id="reg-panel-planner" role="tabpanel" aria-labelledby="reg-tab-planner" hidden={tab !== 'planner'}>
      {term ? <Planner store={store} term={term} findClasses={() => onTab('classes')} onMap={onOpenMap}/> :
        <p>Term data is unavailable. <a href="/planner-demo" className="text-primary underline">Open the sample planner</a></p>}
    </div>
  </>;
}
