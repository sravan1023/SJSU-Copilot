import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowLeft, ArrowUpRight, Building2, UtensilsCrossed, X } from 'lucide-react';
import BuildingsPanel from './BuildingsPanel';
import FoodPanel, { FoodCard } from './FoodPanel';
import { BUILDINGS, KIND_LABELS, buildingByCode, directionsUrl, searchBuildings } from './buildings';
import { FoodApiError, NO_FILTERS, cuisineFacets, fetchFood, filterFood, readSaved, writeSaved } from './food';

// Campus map: every building is a pin labelled with the code students see in
// room numbers, so "HGH 229" leads straight to the right roof. The Food tab puts
// the places to eat inside the same area on the same map; nothing outside the
// campus view is shown, so both tabs share one frame.

// The widest view: 2nd Street to 12th, Santa Clara Street to William Street.
// Zooming out stops once the screen is filled by it.
const VIEW = L.latLngBounds([37.3314, -121.8880], [37.3387, -121.8734]);
// Dragging stops at the area: the view, stretched to keep every place (North
// Garage sits just above it) a little way in from the edge. The screen always
// stays inside the area, so nothing past it shows.
const AREA = L.latLngBounds(VIEW.getSouthWest(), VIEW.getNorthEast())
  .extend(L.latLngBounds(BUILDINGS.map((b) => [b.lat, b.lng])).pad(0.1));

// Buildings | Food. One control, shown above the map on phones and at the top
// of the panel on wider screens; only one of the two copies is ever displayed.
function LayerSwitch({ tabs, className = '' }) {
  return (
    <div role="tablist" aria-label="Map layers" className={`grid grid-cols-2 gap-1 rounded-lg bg-bg-hover/70 p-1 ${className}`}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={t.idAttr}
          aria-selected={t.active}
          aria-controls="map-panel"
          onClick={t.onClick}
          className={`inline-flex items-center justify-center gap-2 rounded-md px-3 py-1.5 text-[13.5px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            t.active ? 'bg-bg-surface font-semibold text-text-primary shadow-[0_1px_2px_rgba(14,27,44,0.12)]' : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <t.icon size={15} aria-hidden="true" className={t.active ? 'text-primary' : ''} />
          {t.label}
          {t.count !== undefined && <span className="font-mono text-[11px] font-normal text-text-secondary">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

function pinIcon(b) {
  return L.divIcon({ className: `campus-pin kind-${b.kind}`, html: `<span>${b.code}</span>`, iconSize: null });
}

function flyTo(map, lat, lng) {
  if (map) map.setView([lat, lng], Math.max(map.getZoom(), 18), { animate: true });
}

const foodIcon = () => L.divIcon({ className: 'food-pin', html: '<span></span>', iconSize: null });

export default function CampusMapPage({ onBack, focusCode = null, showFood = true }) {
  const [tab, setTab] = useState('buildings');

  // Buildings
  const [selected, setSelected] = useState(() => buildingByCode(focusCode)?.code ?? null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState(null);

  // Food
  const [places, setPlaces] = useState(null); // null until the first load
  const [foodStatus, setFoodStatus] = useState({ loading: false, refreshing: false, error: '', notice: '' });
  const [filters, setFilters] = useState(NO_FILTERS);
  const [saved, setSaved] = useState(readSaved);
  const [foodId, setFoodId] = useState(null);

  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef(new Map());
  const foodLayerRef = useRef(null);
  const foodMarkersRef = useRef(new Map());
  const loadRef = useRef(null);

  const shown = useMemo(() => {
    const pool = kind ? BUILDINGS.filter((b) => b.kind === kind) : BUILDINGS;
    // A to Z until the student searches; then best match first.
    return query.trim() ? searchBuildings(query, pool) : [...pool].sort((a, b) => a.name.localeCompare(b.name));
  }, [query, kind]);
  const current = buildingByCode(selected);

  const shownFood = useMemo(() => filterFood(places ?? [], filters, saved), [places, filters, saved]);
  const cuisines = useMemo(() => cuisineFacets(places ?? []), [places]);
  const place = useMemo(() => (places ?? []).find((p) => p.id === foodId) ?? null, [places, foodId]);

  // ── Food data ────────────────────────────────────────────────────────────
  const loadFood = useCallback(async (refresh = false) => {
    loadRef.current?.abort();
    const ctrl = new AbortController();
    loadRef.current = ctrl;
    setFoodStatus((s) => ({ ...s, loading: !refresh, refreshing: refresh, error: '' }));
    try {
      const res = await fetchFood({ refresh }, ctrl.signal);
      // Only what the map can show: the area, not the radius the server was asked for.
      setPlaces(res.places.filter((p) => AREA.contains([p.lat, p.lon])));
      setFoodStatus({
        loading: false,
        refreshing: false,
        error: '',
        notice: refresh ? (res.refreshFailed ? 'OpenStreetMap was busy; showing the saved list' : 'Updated from OpenStreetMap just now') : '',
      });
    } catch (err) {
      if (err?.name === 'AbortError') return;
      const message = err instanceof FoodApiError ? err.message : 'Could not load places to eat.';
      // A failed update keeps the list that was already there.
      setFoodStatus((s) => (refresh ? { ...s, refreshing: false, notice: message } : { loading: false, refreshing: false, error: message, notice: '' }));
    }
  }, []);

  useEffect(() => () => loadRef.current?.abort(), []);

  // Food loads the first time its tab opens, not before.
  const openTab = (id) => {
    setTab(id);
    if (id === 'food' && places === null && !foodStatus.loading) loadFood();
    // Each tab keeps its own selection; coming back to one returns the map to it.
    const back = id === 'food' ? place && { lat: place.lat, lng: place.lon } : current;
    if (back) flyTo(mapRef.current, back.lat, back.lng);
  };

  // From a food card to the building it sits in. The map moves even when that
  // building was already the selection, which would not re-run the effect.
  const showBuilding = (code) => {
    const b = buildingByCode(code);
    setTab('buildings');
    setSelected(code);
    if (b) flyTo(mapRef.current, b.lat, b.lng);
  };

  // On phones the list sits below the map, so a pick there scrolls back up to
  // the map and the card under it. Wider screens show both side by side.
  const mapBoxRef = useRef(null);
  const revealMap = () => {
    if (window.matchMedia('(max-width: 767px)').matches) mapBoxRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const pickBuilding = (code) => { setSelected(code); revealMap(); };
  const pickPlace = (id) => { setFoodId(id); revealMap(); };

  const toggleSaved = (id) => {
    setSaved((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeSaved(next);
      return next;
    });
  };

  // ── Map ──────────────────────────────────────────────────────────────────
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
        // A building tapped while looking at food switches back to buildings.
        .on('click', () => { setTab('buildings'); setSelected(b.code); })
        .addTo(map);
      markers.set(b.code, m);
    }
    foodLayerRef.current = L.layerGroup();
    mapRef.current = map;
    const foodMarkers = foodMarkersRef.current;
    return () => {
      resize.disconnect();
      map.remove();
      markers.clear();
      foodMarkers.clear();
      foodLayerRef.current = null;
      mapRef.current = null;
    };
  }, []);

  // Food pins are made once per load and shown only on the Food tab.
  useEffect(() => {
    const layer = foodLayerRef.current;
    if (!layer || !places) return;
    layer.clearLayers();
    foodMarkersRef.current.clear();
    for (const p of places) {
      const m = L.marker([p.lat, p.lon], { icon: foodIcon(), title: p.name, alt: p.name, riseOnHover: true })
        .on('click', () => setFoodId(p.id))
        .addTo(layer);
      foodMarkersRef.current.set(p.id, m);
    }
  }, [places]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = foodLayerRef.current;
    if (!map || !layer) return;
    if (tab === 'food') layer.addTo(map);
    else map.removeLayer(layer);
  }, [tab]);

  // Selection and filters show on the pins. On the Food tab every building
  // label fades back so the food stands out, but stays for orientation.
  const shownCodes = useMemo(() => new Set(shown.map((b) => b.code)), [shown]);
  useEffect(() => {
    const food = tab === 'food';
    for (const [code, m] of markersRef.current) {
      const el = m.getElement();
      if (!el) continue;
      const on = !food && code === selected;
      el.classList.toggle('is-selected', on);
      el.classList.toggle('is-dim', food || (!shownCodes.has(code) && !on));
      m.setZIndexOffset(on ? 1000 : 0);
    }
  }, [selected, shownCodes, tab]);

  const shownFoodIds = useMemo(() => new Set(shownFood.map((p) => p.id)), [shownFood]);
  useEffect(() => {
    if (tab !== 'food') return;
    for (const [id, m] of foodMarkersRef.current) {
      const el = m.getElement();
      if (!el) continue;
      el.classList.toggle('is-selected', id === foodId);
      el.classList.toggle('is-hidden', !shownFoodIds.has(id) && id !== foodId);
      m.setZIndexOffset(id === foodId ? 1000 : 500);
    }
  }, [shownFoodIds, foodId, tab, places]);

  // The map moves to a new selection.
  useEffect(() => {
    const b = buildingByCode(selected);
    if (b) flyTo(mapRef.current, b.lat, b.lng);
  }, [selected]);
  useEffect(() => {
    if (place) flyTo(mapRef.current, place.lat, place.lon);
  }, [place]);

  const tabs = showFood
    ? [
        { id: 'buildings', label: 'Buildings', icon: Building2, count: BUILDINGS.length },
        { id: 'food', label: 'Food', icon: UtensilsCrossed, count: places?.length },
      ].map((t) => ({
        ...t,
        active: tab === t.id,
        onClick: () => openTab(t.id),
        idAttr: `map-tab-${t.id}`,
      }))
    : undefined;

  return (
    <section aria-labelledby="map-heading" className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-bg-main text-text-primary md:overflow-hidden">
      {/* A map page leads with the map: one compact row, not a page header. */}
      <header className="flex items-center gap-3 border-b border-border-color px-4 py-3 md:px-5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to chat"
          title="Back to chat"
          className="rounded-md p-1.5 text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <div className="min-w-0">
          <p className="kicker leading-none">San José State · Services</p>
          <h1 id="map-heading" className="mt-1 font-display text-[22px] font-semibold leading-none tracking-tight">Campus Map</h1>
        </div>
      </header>

      {tabs && <LayerSwitch tabs={tabs} className="mx-4 my-3 md:hidden" />}

      {/* Phones scroll the page: map on top, list below. Wider screens pin both. */}
      <div className="flex flex-col md:min-h-0 md:flex-1 md:flex-row">
        <aside
          aria-label="Places"
          className="order-2 flex flex-col border-border-color md:order-1 md:min-h-0 md:w-[22rem] md:flex-none md:border-r"
        >
          {tabs && <LayerSwitch tabs={tabs} className="mx-4 mt-4 hidden md:grid" />}
          <div
            id="map-panel"
            role={tabs ? 'tabpanel' : undefined}
            aria-labelledby={tabs ? `map-tab-${tab}` : undefined}
            className="flex flex-col md:min-h-0 md:flex-1"
          >
            {tab === 'food' ? (
              <FoodPanel
                places={shownFood}
                total={places?.length ?? 0}
                loading={foodStatus.loading}
                error={foodStatus.error}
                refreshing={foodStatus.refreshing}
                notice={foodStatus.notice}
                filters={filters}
                onFilters={setFilters}
                cuisines={cuisines}
                saved={saved}
                selectedId={foodId}
                onSelect={pickPlace}
                onRetry={() => loadFood()}
                onRefresh={() => loadFood(true)}
              />
            ) : (
              <BuildingsPanel
                shown={shown}
                query={query}
                onQuery={setQuery}
                kind={kind}
                onKind={setKind}
                selected={selected}
                onSelect={pickBuilding}
              />
            )}
          </div>
        </aside>

        <div ref={mapBoxRef} className="relative order-1 shrink-0 scroll-mt-2 md:order-2 md:min-h-0 md:flex-1">
          <div className="relative h-[44vh] md:absolute md:inset-0 md:h-auto">
            <div ref={mapEl} className="absolute inset-0" aria-label="Map of the SJSU campus" role="region" />
            {tab === 'food' && (
              <div aria-hidden="true" className="pointer-events-none absolute left-3 top-3 z-[400] flex items-center gap-3 rounded-md border border-border-color bg-bg-surface/95 px-2.5 py-1.5 text-[11.5px] text-text-secondary shadow-sm">
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-2 border-white bg-[#0B1F3A] shadow" />Place to eat</span>
                <span className="inline-flex items-center gap-1.5"><span className="rounded-[4px] bg-brand/35 px-1 font-mono text-[9.5px] font-semibold text-white">SU</span>Building</span>
              </div>
            )}
          </div>
          {tab === 'buildings' && current && (
            <div className="relative z-[500] mx-4 mt-3 rounded-lg border border-border-color bg-bg-surface p-4 md:absolute md:bottom-4 md:left-4 md:m-0 md:max-w-sm md:shadow-[0_10px_30px_-12px_rgba(14,27,44,0.45)]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="kicker">{KIND_LABELS[current.kind]}</p>
                  <p className="mt-0.5 font-display text-[19px] font-semibold leading-snug">{current.name}</p>
                  <p className="mt-1.5"><span className={`code-badge kind-${current.kind}`}>{current.code}</span></p>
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
          {tab === 'food' && place && (
            <FoodCard
              place={place}
              saved={saved.has(place.id)}
              onToggleSaved={() => toggleSaved(place.id)}
              onClose={() => setFoodId(null)}
              onShowBuilding={showBuilding}
            />
          )}
        </div>
      </div>
    </section>
  );
}
