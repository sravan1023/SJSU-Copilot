import { ClassSearchTab } from '../ClassTabs';
import type { fetchClasses } from '../lib/api';
import { Planner, usePlans } from './Planner';

export function PlanWorkspace({ term, owner, tab, onTab, onFindExam, onOpenMap, searchClasses, examples }: {
  term?: string; owner: string; tab: string; onTab: (tab: 'planner' | 'classes') => void;
  onFindExam?: (n: number) => void; onOpenMap?: (code: string) => void;
  searchClasses?: typeof fetchClasses; examples?: string[];
}) {
  const store = usePlans('sjsu-planner-v1:' + owner + ':' + term);
  const id = store.plans.active;
  return <>
    <div id="reg-panel-classes" role="tabpanel" aria-labelledby="reg-tab-classes" hidden={tab !== 'classes'}>
      {term && <div className="mb-4 flex items-center justify-between gap-2 border-b border-border-color pb-3 text-sm">
        <span>Adding sections to <strong>Plan {id}</strong></span>
        <button className="font-semibold text-primary" onClick={() => onTab('planner')}>View plan ({store.plans[id].length}) →</button>
      </div>}
      <ClassSearchTab term={term} searchClasses={searchClasses} examples={examples} onFindExam={onFindExam} onOpenMap={onOpenMap}
        planner={term ? { planName: id, selected: store.plans[id].map(s => s.class_number), add: store.add } : undefined}/>
    </div>
    <div id="reg-panel-planner" role="tabpanel" aria-labelledby="reg-tab-planner" hidden={tab !== 'planner'}>
      {term ? <Planner store={store} term={term} findClasses={() => onTab('classes')} onMap={onOpenMap}/> :
        <p>Term data is unavailable. <a href="/planner-demo" className="text-primary underline">Open the sample planner</a></p>}
    </div>
  </>;
}
