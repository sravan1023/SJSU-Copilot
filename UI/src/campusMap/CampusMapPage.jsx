import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowLeft, ArrowUpRight, Search, X } from 'lucide-react';
import { BUILDINGS, KIND_LABELS, buildingByCode, directionsUrl, searchBuildings } from './buildings';

// Campus map: every building is a pin labelled with the code students see in
// room numbers, so "HGH 229" leads straight to the right roof.

// The widest view: 2nd Street to 12th, Santa Clara Street to William Street.
// Zooming out stops once the screen is filled by it.
const VIEW = L.latLngBounds([37.3314, -121.8880], [37.3387, -121.8734]);
// Dragging stops at the area: the view, stretched to keep every place (North
// Garage sits just above it) a little way in from the edge. The screen always
// stays inside the area, so nothing past it shows.
const AREA = L.latLngBounds(VIEW.getSouthWest(), VIEW.getNorthEast())
  .extend(L.latLngBounds(BUILDINGS.map((b) => [b.lat, b.lng])).pad(0.1));
const KINDS = ['academic', 'student', 'services', 'housing', 'parking'];

function pinIcon(b) {
  return L.divIcon({
    className: `campus-pin kind-${b.kind}`,
    html: `<span>${b.code}</span>`,
    iconSize: null,
  });
}

export default function CampusMapPage({ onBack, focusCode = null }) {
  const [selected, setSelected] = useState(() => buildingByCode(focusCode)?.code ?? null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState(null);

  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef(new Map());

  const shown = useMemo(
    () => searchBuildings(query, kind ? BUILDINGS.filter((b) => b.kind === kind) : BUILDINGS),
    [query, kind],
  );
  const current = buildingByCode(selected);

  // The map is made once; pins call back into React to select.
  useEffect(() => {
    // Fractional zoom, so the area can fill the view exactly.
    const map = L.map(mapEl.current, { zoomControl: false, zoomSnap: 0.25, maxBoundsViscosity: 1 });
    L.control.zoom({ position: 'topright' }).addTo(map);

    // Close in, and drag to explore. Recomputed when the space changes.
    map.setMaxBounds(AREA);
    let fitted = false;
    const fit = () => {
      map.invalidateSize();
      map.setMinZoom(0); // getBoundsZoom never returns below the current minimum
      const z = map.getBoundsZoom(VIEW, true);
      map.setMinZoom(z);
      if (!fitted) map.setView(VIEW.getCenter(), z);
      else if (map.getZoom() < z) map.setZoom(z);
      fitted = true;
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(mapEl.current);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      bounds: AREA, // no tiles are fetched outside the area
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    const markers = markersRef.current;
    for (const b of BUILDINGS) {
      const m = L.marker([b.lat, b.lng], { icon: pinIcon(b), title: b.name, alt: b.name, riseOnHover: true })
        .on('click', () => setSelected(b.code))
        .addTo(map);
      markers.set(b.code, m);
    }
    mapRef.current = map;
    return () => {
      resize.disconnect();
      map.remove();
      markers.clear();
      mapRef.current = null;
    };
  }, []);

  // Selection and filters show on the pins; the map flies to a new selection.
  const shownCodes = useMemo(() => new Set(shown.map((b) => b.code)), [shown]);
  useEffect(() => {
    for (const [code, m] of markersRef.current) {
      const el = m.getElement();
      if (!el) continue;
      el.classList.toggle('is-selected', code === selected);
      el.classList.toggle('is-dim', !shownCodes.has(code) && code !== selected);
      m.setZIndexOffset(code === selected ? 1000 : 0);
    }
  }, [selected, shownCodes]);

  useEffect(() => {
    const b = buildingByCode(selected);
    if (b && mapRef.current) mapRef.current.setView([b.lat, b.lng], Math.max(mapRef.current.getZoom(), 18), { animate: true });
  }, [selected]);

  const chip = (on) =>
    `rounded-full border px-3 py-1 text-[12.5px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
      on ? 'border-brand bg-brand text-on-brand' : 'border-border-color text-text-secondary hover:border-text-secondary hover:text-text-primary'
    }`;

  return (
    <section aria-labelledby="map-heading" className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-bg-main text-text-primary">
      <header className="border-b border-border-color px-5 pt-5 pb-4 md:px-8">
        <button
          type="button"
          onClick={onBack}
          className="mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm text-text-secondary transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          Back to chat
        </button>
        <p className="kicker">San José State · Services</p>
        <h2 id="map-heading" className="mt-1 font-display text-[34px] font-semibold leading-none tracking-tight">Campus Map</h2>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Places */}
        <aside aria-label="Places" className="order-2 flex min-h-0 flex-1 flex-col border-border-color md:order-1 md:w-80 md:flex-none md:border-r">
          <div className="space-y-3 border-b border-border-color p-4">
            <label className="relative block">
              <span className="sr-only">Find a building</span>
              <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) setSelected(shown[0].code); }}
                placeholder="Find a building"
                className="w-full rounded-md border border-border-color bg-bg-input py-2 pl-9 pr-3 text-[14px] text-text-primary placeholder:text-text-secondary/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </label>
            <div role="group" aria-label="Kind of place" className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={!kind} onClick={() => setKind(null)} className={chip(!kind)}>All</button>
              {KINDS.map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)} className={chip(kind === k)}>
                  {KIND_LABELS[k]}
                </button>
              ))}
            </div>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {shown.map((b) => {
              const on = b.code === selected;
              return (
                <li key={b.code}>
                  <button
                    type="button"
                    onClick={() => setSelected(b.code)}
                    aria-current={on ? 'true' : undefined}
                    className={`relative flex w-full items-center gap-3 border-b border-border-color px-4 py-2.5 text-left transition-colors focus:outline-none focus-visible:bg-bg-hover ${
                      on ? 'bg-primary-soft' : 'hover:bg-bg-hover/60'
                    }`}
                  >
                    {on && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-sjsu-gold" />}
                    <span className={`w-12 shrink-0 font-mono text-[12px] font-semibold ${on ? 'text-primary' : 'text-text-secondary'}`}>{b.code}</span>
                    <span className="min-w-0 flex-1 truncate text-[14px]">{b.name}</span>
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-4 py-8 text-center text-sm italic text-text-secondary">No place by that name.</li>}
          </ul>
        </aside>

        {/* Map */}
        <div className="relative order-1 h-[52vh] shrink-0 md:order-2 md:h-auto md:flex-1">
          <div ref={mapEl} className="absolute inset-0" aria-label="Map of the SJSU campus" role="region" />
          {current && (
            <div className="absolute bottom-4 left-4 right-4 z-[500] max-w-sm rounded-lg border border-border-color bg-bg-surface p-4 shadow-[0_10px_30px_-12px_rgba(14,27,44,0.45)] sm:right-auto">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="kicker">{KIND_LABELS[current.kind]}</p>
                  <p className="mt-0.5 font-display text-[19px] font-semibold leading-snug">{current.name}</p>
                  <p className="mt-0.5 font-mono text-[12px] text-text-secondary">{current.code}</p>
                </div>
                <button type="button" onClick={() => setSelected(null)} aria-label="Close" className="rounded p-1 text-text-secondary hover:bg-bg-hover hover:text-text-primary">
                  <X size={16} />
                </button>
              </div>
              <a
                href={directionsUrl(current)}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-brand px-3.5 py-1.5 text-[13px] font-semibold text-on-brand transition-colors hover:bg-brand-hover"
              >
                Walking directions
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
