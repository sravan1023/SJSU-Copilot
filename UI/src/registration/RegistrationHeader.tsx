import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

const TABS = [
  { id: 'deadlines', label: 'Deadlines' },
  { id: 'watchlist', label: 'Watchlist' },
  { id: 'classes', label: 'Class search' },
  { id: 'planner', label: 'Schedule Planner' },
] as const;

export type RegistrationTab = (typeof TABS)[number]['id'];
export const registrationWidth = 'mx-auto w-full max-w-5xl px-4 sm:px-8';

export function RegistrationHeader({ tab, onTab, onBack, term }: {
  tab: RegistrationTab;
  onTab: (tab: RegistrationTab) => void;
  onBack?: () => void;
  term?: ReactNode;
}) {
  return (
    <header className="shrink-0 border-b border-border-color bg-bg-surface">
      <div className={`${registrationWidth} pt-4 sm:pt-5`}>
        {onBack && (
          <button type="button" onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-sm text-sm text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary">
            <ArrowLeft size={15} aria-hidden="true" /> Back to chat
          </button>
        )}
        <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 ${onBack ? 'mt-3' : ''}`}>
          <h1 id="reg-heading" className="font-display text-3xl font-semibold leading-tight tracking-tight sm:text-[34px]">Registration</h1>
          {term}
        </div>
        <div role="tablist" aria-label="Registration sections"
          className="mt-3 grid grid-cols-2 gap-x-4 min-[380px]:flex min-[380px]:gap-x-2.5 sm:gap-x-6">
          {TABS.map(({ id, label }) => (
            <button key={id} id={`reg-tab-${id}`} type="button" role="tab" aria-selected={tab === id}
              aria-controls={`reg-panel-${id}`} onClick={() => onTab(id)}
              className={`-mb-px min-h-10 whitespace-nowrap border-b-2 py-2.5 text-left text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:text-sm ${
                tab === id ? 'border-primary font-semibold text-text-primary' : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}>
              {label}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}
