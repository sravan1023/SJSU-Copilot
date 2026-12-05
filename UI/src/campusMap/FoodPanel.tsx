import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Bookmark, ChevronDown, Clock, Globe, Phone, RefreshCw, Search, X } from 'lucide-react';
import {
  CATEGORY_GROUPS,
  FLAGS,
  categoryLabel,
  cuisineLabel,
  hiddenFilterCount,
  nearestBuilding,
  shortStreet,
  walkingUrl,
  type FlagKey,
  type FoodFilters,
  type FoodPlace,
} from './food';

// The Food tab of the campus map: the list and its filters on the left, and the
// card for the selected place over the map. Data and selection live in the page.

const chip = (on: boolean) =>
  `rounded-full border px-3 py-1 text-[12.5px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
    on ? 'border-brand bg-brand text-on-brand' : 'border-border-color text-text-secondary hover:border-text-secondary hover:text-text-primary'
  }`;

// Filters behind the disclosure are quieter than the category chips above them.
const toggle = (on: boolean) =>
  `rounded-full border px-2.5 py-0.5 text-[12px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
    on ? 'border-primary bg-primary-soft font-medium text-primary' : 'border-border-color text-text-secondary hover:text-text-primary'
  }`;

interface Group {
  key: string;
  label: string;
  code: string | null;
  places: FoodPlace[];
}

/** Places grouped by where they are: the building they sit in or beside, or
 *  their street. Groups keep the order of their closest place to campus. */
function groupByWhere(places: FoodPlace[]): Group[] {
  const groups = new Map<string, Group>();
  for (const p of places) {
    const near = nearestBuilding(p);
    const street = near ? null : shortStreet(p.address);
    const key = near ? `b:${near.code}` : street ? `s:${street.toLowerCase()}` : 'other';
    let g = groups.get(key);
    if (!g) {
      g = { key, label: near?.name ?? street ?? 'Around campus', code: near?.code ?? null, places: [] };
      groups.set(key, g);
    }
    g.places.push(p);
  }
  // Unplaced spots go last, whatever their distance.
  return [...groups.values()].sort((a, b) => Number(a.key === 'other') - Number(b.key === 'other'));
}

interface FoodPanelProps {
  places: FoodPlace[];
  total: number;
  loading: boolean;
  error: string;
  refreshing: boolean;
  notice: string;
  filters: FoodFilters;
  onFilters: (next: FoodFilters) => void;
  cuisines: { name: string; count: number }[];
  saved: Set<string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRetry: () => void;
  onRefresh: () => void;
}

export default function FoodPanel({
  places,
  total,
  loading,
  error,
  refreshing,
  notice,
  filters,
  onFilters,
  cuisines,
  saved,
  selectedId,
  onSelect,
  onRetry,
  onRefresh,
}: FoodPanelProps) {
  const hidden = hiddenFilterCount(filters);
  const [open, setOpen] = useState(hidden > 0);
  const moreId = useId();
  const set = (patch: Partial<FoodFilters>) => onFilters({ ...filters, ...patch });
  const flip = (k: FlagKey) =>
    set({ flags: filters.flags.includes(k) ? filters.flags.filter((x) => x !== k) : [...filters.flags, k] });
  const filtered = places.length !== total || filters.query.trim() !== '';
  const groups = useMemo(() => groupByWhere(places), [places]);

  // A place picked on the map scrolls into view in the list (wide screens,
  // where the list scrolls on its own; on phones the page would jump).
  const listRef = useRef<HTMLUListElement | null>(null);
  useEffect(() => {
    if (!selectedId || !window.matchMedia('(min-width: 768px)').matches) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-place="${CSS.escape(selectedId)}"]`);
    row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedId]);

  return (
    <>
      <div className="space-y-3 border-b border-border-color p-4">
        <label className="relative block">
          <span className="sr-only">Find a place to eat</span>
          <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
          <input
            type="search"
            value={filters.query}
            onChange={(e) => set({ query: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter' && places[0]) onSelect(places[0].id); }}
            placeholder="Find food: tacos, boba, a name"
            className="w-full rounded-md border border-border-color bg-bg-input py-2 pl-9 pr-3 text-[14px] text-text-primary placeholder:text-text-secondary/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
          />
        </label>

        <div role="group" aria-label="Kind of place" className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={!filters.group} onClick={() => set({ group: null })} className={chip(!filters.group)}>All</button>
          {CATEGORY_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={filters.group === g.id}
              onClick={() => set({ group: filters.group === g.id ? null : g.id })}
              className={chip(filters.group === g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={moreId}
            onClick={() => setOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-sm text-[12.5px] font-medium text-text-secondary transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            More filters
            {hidden > 0 && <span className="rounded-full bg-primary px-1.5 text-[10.5px] font-semibold leading-[16px] text-on-brand">{hidden}</span>}
            <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
          {(hidden > 0 || filters.group || filters.query) && (
            <button
              type="button"
              onClick={() => onFilters({ query: '', group: null, flags: [], cuisine: '', savedOnly: false })}
              className="rounded-sm text-[12.5px] text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Clear all
            </button>
          )}
        </div>

        {open && (
          <div id={moreId} className="space-y-3 border-t border-border-color pt-3">
            <div role="group" aria-label="Service and diet" className="flex flex-wrap gap-1.5">
              {FLAGS.map((f) => (
                <button key={f.key} type="button" aria-pressed={filters.flags.includes(f.key)} onClick={() => flip(f.key)} className={toggle(filters.flags.includes(f.key))}>
                  {f.label}
                </button>
              ))}
              <button type="button" aria-pressed={filters.savedOnly} onClick={() => set({ savedOnly: !filters.savedOnly })} className={toggle(filters.savedOnly)}>
                Saved{saved.size > 0 ? ` · ${saved.size}` : ''}
              </button>
            </div>
            <label className="flex items-center gap-2 text-[12.5px] text-text-secondary">
              Cuisine
              <select
                value={filters.cuisine}
                onChange={(e) => set({ cuisine: e.target.value })}
                className="min-w-0 flex-1 rounded-md border border-border-color bg-bg-input px-2 py-1.5 text-[13px] text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              >
                <option value="">Any</option>
                {cuisines.map((c) => (
                  <option key={c.name} value={c.name}>{cuisineLabel(c.name)} ({c.count})</option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>

      {error ? (
        <div role="alert" className="px-4 py-8 text-center text-sm text-text-secondary">
          <p>{error}</p>
          <button type="button" onClick={onRetry} className="mt-2 font-medium text-primary hover:underline">Try again</button>
        </div>
      ) : loading ? (
        <ul aria-busy="true" aria-label="Loading places" className="md:min-h-0 md:flex-1 md:overflow-hidden">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="border-b border-border-color px-4 py-3">
              <div className="h-3.5 w-2/3 animate-pulse rounded bg-bg-hover" />
              <div className="mt-2 h-3 w-1/3 animate-pulse rounded bg-bg-hover" />
            </li>
          ))}
        </ul>
      ) : (
        <>
          {filtered && (
            <p aria-live="polite" className="border-b border-border-color px-4 py-2 text-[12px] text-text-secondary">
              {places.length} of {total} places
            </p>
          )}
          <ul ref={listRef} className="md:min-h-0 md:flex-1 md:overflow-y-auto">
            {groups.map((g) => (
              <li key={g.key}>
                <h3 className="sticky top-0 z-[1] flex items-baseline justify-between gap-2 border-b border-border-color bg-bg-main px-4 pb-1.5 pt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary">
                  <span className="truncate">
                    {g.label}
                    {g.code && <span className="ml-1.5 font-mono normal-case tracking-normal text-primary">{g.code}</span>}
                  </span>
                  <span className="shrink-0 font-normal tracking-normal">{g.places.length}</span>
                </h3>
                <ul>
                  {g.places.map((p) => {
                    const on = p.id === selectedId;
                    const detail = [categoryLabel(p.category), ...p.cuisines.slice(0, 2).map(cuisineLabel)].join(' · ');
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => onSelect(p.id)}
                          data-place={p.id}
                          aria-current={on ? 'true' : undefined}
                          className={`relative block w-full border-b border-border-color px-4 py-2.5 text-left transition-colors focus:outline-none focus-visible:bg-bg-hover ${
                            on ? 'bg-primary-soft' : 'hover:bg-bg-hover/60'
                          }`}
                        >
                          {on && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-sjsu-gold" />}
                          <span className="flex items-center gap-2">
                            <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${on ? 'bg-sjsu-gold' : 'bg-text-primary/70'}`} />
                            <span className="truncate text-[14px]">{p.name}</span>
                            {saved.has(p.id) && <Bookmark size={12} aria-label="Saved" className="shrink-0 fill-sjsu-gold text-sjsu-gold" />}
                          </span>
                          <span className="mt-0.5 block truncate pl-4 text-[12px] text-text-secondary">{detail}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
            {places.length === 0 && (
              <li className="px-4 py-8 text-center text-sm text-text-secondary">
                <p className="italic">Nothing on campus matches.</p>
                <button
                  type="button"
                  onClick={() => onFilters({ query: '', group: null, flags: [], cuisine: '', savedOnly: false })}
                  className="mt-2 font-medium not-italic text-primary hover:underline"
                >
                  Clear filters
                </button>
              </li>
            )}
          </ul>
        </>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-border-color px-4 py-2 text-[11.5px] text-text-secondary">
        <span className="truncate">{notice || 'Places from OpenStreetMap'}</span>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing || loading}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm font-medium transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
        >
          <RefreshCw size={11} aria-hidden="true" className={refreshing ? 'animate-spin' : ''} />
          {refreshing ? 'Updating' : 'Update'}
        </button>
      </div>
    </>
  );
}

interface FoodCardProps {
  place: FoodPlace;
  saved: boolean;
  onToggleSaved: () => void;
  onClose: () => void;
  onShowBuilding: (code: string) => void;
}

/** The selected place: over the map on wide screens, under it on phones; the same frame as the building card. */
export function FoodCard({ place, saved, onToggleSaved, onClose, onShowBuilding }: FoodCardProps) {
  const cuisines = place.cuisines.map(cuisineLabel).join(', ');
  const near = nearestBuilding(place);
  return (
    <div className="relative z-[500] mx-4 mt-3 rounded-lg border border-border-color bg-bg-surface p-4 md:absolute md:bottom-4 md:left-4 md:m-0 md:max-w-sm md:shadow-[0_10px_30px_-12px_rgba(14,27,44,0.45)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="kicker">{categoryLabel(place.category)}</p>
          <p className="mt-0.5 font-display text-[19px] font-semibold leading-snug">{place.name}</p>
          {cuisines && <p className="mt-0.5 text-[12.5px] text-text-secondary">{cuisines}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-text-secondary hover:bg-bg-hover hover:text-text-primary">
          <X size={16} />
        </button>
      </div>

      {(near || place.address || place.opening_hours || place.phone || place.website) && (
        <div className="mt-3 space-y-1.5 text-[12.5px] text-text-secondary">
          {near && (
            <p>
              Near{' '}
              <button
                type="button"
                onClick={() => onShowBuilding(near.code)}
                className="rounded-sm font-medium text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {near.name} <span className="font-mono text-[11.5px]">{near.code}</span>
              </button>
            </p>
          )}
          {place.address && <p>{place.address}</p>}
          {place.opening_hours && (
            <p className="flex items-start gap-1.5">
              <Clock size={13} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span className="break-words">{place.opening_hours.replace(/;\s*/g, '; ')}</span>
            </p>
          )}
          {(place.phone || place.website) && (
            <p className="flex flex-wrap gap-x-4 gap-y-1">
              {place.phone && (
                <a href={`tel:${place.phone}`} className="inline-flex items-center gap-1 hover:text-text-primary">
                  <Phone size={12} aria-hidden="true" />
                  {place.phone}
                </a>
              )}
              {place.website && (
                <a href={place.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                  <Globe size={12} aria-hidden="true" />
                  Website
                </a>
              )}
            </p>
          )}
        </div>
      )}

      <div className="mt-3 flex items-center gap-2">
        <a
          href={walkingUrl(place)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3.5 py-1.5 text-[13px] font-semibold text-on-brand transition-colors hover:bg-brand-hover"
        >
          Walking directions
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
        <button
          type="button"
          onClick={onToggleSaved}
          aria-pressed={saved}
          className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            saved ? 'border-sjsu-gold text-text-primary' : 'border-border-color text-text-secondary hover:text-text-primary'
          }`}
        >
          <Bookmark size={14} aria-hidden="true" className={saved ? 'fill-sjsu-gold text-sjsu-gold' : ''} />
          {saved ? 'Saved' : 'Save'}
        </button>
      </div>
    </div>
  );
}
