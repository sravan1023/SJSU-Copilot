import { Search } from 'lucide-react';
import { KIND_LABELS } from './buildings';

// The Buildings tab of the campus map: search, kind chips and the list.

const KINDS = ['academic', 'student', 'services', 'housing', 'parking'];

const chip = (on) =>
  `rounded-full border px-3 py-1 text-[12.5px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
    on ? 'border-brand bg-brand text-on-brand' : 'border-border-color text-text-secondary hover:border-text-secondary hover:text-text-primary'
  }`;

export default function BuildingsPanel({ shown, query, onQuery, kind, onKind, selected, onSelect }) {
  return (
    <>
      <div className="space-y-3 border-b border-border-color p-4">
        <label className="relative block">
          <span className="sr-only">Find a building</span>
          <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
          <input
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) onSelect(shown[0].code); }}
            placeholder="Find a building"
            className="w-full rounded-md border border-border-color bg-bg-input py-2 pl-9 pr-3 text-[14px] text-text-primary placeholder:text-text-secondary/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
          />
        </label>
        <div role="group" aria-label="Kind of place" className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={!kind} onClick={() => onKind(null)} className={chip(!kind)}>All</button>
          {KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => onKind(kind === k ? null : k)} className={chip(kind === k)}>
              {KIND_LABELS[k]}
            </button>
          ))}
        </div>
      </div>
      <ul className="md:min-h-0 md:flex-1 md:overflow-y-auto">
        {shown.map((b) => {
          const on = b.code === selected;
          return (
            <li key={b.code}>
              <button
                type="button"
                onClick={() => onSelect(b.code)}
                aria-current={on ? 'true' : undefined}
                className={`relative flex w-full items-center gap-3 border-b border-border-color px-4 py-2.5 text-left transition-colors focus:outline-none focus-visible:bg-bg-hover ${
                  on ? 'bg-primary-soft' : 'hover:bg-bg-hover/60'
                }`}
              >
                {on && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-sjsu-gold" />}
                <span className="w-14 shrink-0">
                  <span className={`code-badge kind-${b.kind} ${on ? 'is-selected' : ''}`}>{b.code}</span>
                </span>
                <span className="min-w-0 flex-1 truncate text-[14px]">{b.name}</span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-4 py-8 text-center text-sm italic text-text-secondary">No place by that name.</li>}
      </ul>
    </>
  );
}
