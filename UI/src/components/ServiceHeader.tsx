import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

export interface ServiceTab {
  id: string;
  label: string;
  count?: number;
  dot?: boolean;
  active: boolean;
  onClick: () => void;
  idAttr?: string;
  controls?: string;
}

interface ServiceHeaderProps {
  onBack: () => void;
  kicker: ReactNode;
  title: string;
  titleId?: string;
  description?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  tabs?: ServiceTab[];
  tabLabel?: string;
  keyboardTabs?: boolean;
}

/** One top bar for every service page: back, kicker/title, description, actions, tabs. */
export default function ServiceHeader({
  onBack,
  kicker,
  title,
  titleId,
  description,
  meta,
  actions,
  tabs,
  tabLabel = 'Sections',
  keyboardTabs = false,
}: ServiceHeaderProps) {
  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-sm text-text-secondary transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <ArrowLeft size={15} aria-hidden="true" />
        Back to chat
      </button>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="kicker">{kicker}</p>
          <h1
            id={titleId}
            className="mt-1 font-display text-[34px] font-semibold leading-none tracking-tight text-text-primary"
          >
            {title}
          </h1>
          {description && (
            <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-text-secondary">
              {description}
            </p>
          )}
          {meta && <div className="mt-2 text-[13px] leading-relaxed text-text-secondary">{meta}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 sm:mt-6">{actions}</div>}
      </div>

      {tabs && tabs.length > 0 && (
        <div
          role="tablist"
          aria-label={tabLabel}
          aria-orientation="horizontal"
          className="mt-5 flex gap-6 overflow-x-auto border-b border-border-color"
        >
          {tabs.map((tab, index) => (
            <button
              key={tab.id}
              id={tab.idAttr}
              type="button"
              role="tab"
              aria-selected={tab.active}
              aria-controls={tab.controls}
              tabIndex={keyboardTabs ? (tab.active ? 0 : -1) : undefined}
              onClick={tab.onClick}
              onKeyDown={keyboardTabs ? event => {
                const last = tabs.length - 1;
                const target: Record<string, number> = {
                  ArrowLeft: index === 0 ? last : index - 1,
                  ArrowRight: index === last ? 0 : index + 1,
                  Home: 0,
                  End: last,
                };
                if (!Object.hasOwn(target, event.key)) return;
                event.preventDefault();
                const next = tabs[target[event.key]];
                if (next.idAttr) document.getElementById(next.idAttr)?.focus();
                next.onClick();
              } : undefined}
              className={`-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 pb-3 text-[14px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                tab.active
                  ? 'border-sjsu-gold font-semibold text-text-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              {tab.label}
              {tab.count !== undefined && (
                <span className="text-[11px] font-normal text-text-secondary">{tab.count}</span>
              )}
              {tab.dot && (
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-sjsu-gold" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
