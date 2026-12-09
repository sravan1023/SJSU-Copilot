import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre builds its worker's address at runtime, so the bundler never sees
// the file. Ship it as an asset and point MapLibre at it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { ArrowLeft, ArrowUpRight, Building2, Satellite, UtensilsCrossed, X } from 'lucide-react';
import BuildingsPanel from './BuildingsPanel';
import FoodPanel, { FoodCard } from './FoodPanel';
import { BUILDINGS, KIND_LABELS, buildingByCode, directionsUrl, searchBuildings } from './buildings';
import { FoodApiError, NO_FILTERS, cuisineFacets, fetchFood, filterFood, readSaved, writeSaved } from './food';
import {
  AERIAL_LAYER_ID,
  AERIAL_SOURCE_ID,
  BUILDING_LIGHT,
  SKY,
  STYLE_URL,
  aerialLayer,
  aerialSource,
  buildingColor,
  boundsContain,
  boundsOfPoints,
  coverZoom,
  extendBounds,
  extrusionLayer,
  padBounds,
  prefersReducedMotion,
  readMapGround,
  readMapMode,
  toLngLatBounds,
  webglAvailable,
  writeMapGround,
  writeMapMode,
} from './mapView';

maplibregl.setWorkerUrl(workerUrl);

// Campus map: every building is a pin labelled with the code students see in
// room numbers, so "HGH 229" leads straight to the right roof. The Food tab puts
// the places to eat inside the same area on the same map; nothing outside the
// campus view is shown, so both tabs share one frame.

// The widest view: 2nd Street to 12th, Santa Clara Street to William Street.
// Zooming out stops once the screen is filled by it.
const VIEW = { south: 37.3314, west: -121.888, north: 37.3387, east: -121.8734 };
// Dragging stops at the area: the view, stretched to keep every place (North
// Garage sits just above it) a little way in from the edge. The screen always
// stays inside the area, so nothing past it shows (a tilted 3D view can).
const AREA = extendBounds(VIEW, padBounds(boundsOfPoints(BUILDINGS), 0.1));

const MAPLIBRE = '<a href="https://maplibre.org/" target="_blank" rel="noreferrer">MapLibre</a>';
const OPENFREEMAP ='<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a>';
const OPENMAPTILES = '<a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">&copy; OpenMapTiles</a>';
const OSM = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">&copy; OpenStreetMap</a> contributors';

const TILES_DOWN = 'Map tiles are unavailable right now. The list and walking directions still work.';
const NO_WEBGL = "The map can't be drawn on this device. The list and walking directions still work.";

const subscribeQuery = (query) => (notify) => {
  const mq = window.matchMedia(query);
  mq.addEventListener('change', notify);
  return () => mq.removeEventListener('change', notify);
};

/** Whether a media query matches, kept current as the window changes. */
function useMediaQuery(query) {
  return useSyncExternalStore(
    useMemo(() => subscribeQuery(query), [query]),
    () => window.matchMedia(query).matches,
    () => false,
  );
}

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

// MapLibre owns each marker element's transform and opacity, so the look and
// its states live on an inner span (see index.css). The map is a mouse and touch
// view of what the list already offers, so the pins are hidden from assistive
// tech and out of the tab order; the list is the keyboard path.
function pinElement(className, title, text, onClick) {
  const el = document.createElement('div');
  el.className = className;
  el.title = title;
  el.setAttribute('aria-hidden', 'true');
  el.tabIndex = -1;
  const span = document.createElement('span');
  if (text) span.textContent = text;
  el.appendChild(span);
  el.addEventListener('click', onClick);
  return el;
}

function makeMarker(el, lat, lng) {
  return new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([lng, lat]);
}

function flyTo(map, mode, lat, lng) {
  // Not essential: with reduced motion MapLibre jumps instead of flying.
  if (map) map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 17), pitch: mode === '3d' ? 55 : 0 });
}

export default function CampusMapPage({ onBack, focusCode = null, showFood = true }) {
  const [tab, setTab] = useState('buildings');
  // Tailwind's md breakpoint is 48rem; matching it in rem keeps this in step
  // with the CSS layout when the browser's default font size is not 16px.
  const narrow = useMediaQuery('(width < 48rem)');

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
  const foodMarkersRef = useRef(new Map());
  const loadRef = useRef(null);

  // Map state. 3D is the default; a saved choice wins; reduced motion with no
  // saved choice starts flat. has3d is null until the basemap has loaded.
  const [canDraw] = useState(() => webglAvailable());
  const [initFailed, setInitFailed] = useState(false);
  const [tilesDown, setTilesDown] = useState(false);
  const [mode, setMode] = useState(() => readMapMode() ?? (prefersReducedMotion() ? '2d' : '3d'));
  const [has3d, setHas3d] = useState(null);
  // The ground under the buildings: the aerial photo, or the plain vector map.
  const [ground, setGround] = useState(readMapGround);
  const groundRef = useRef(ground);
  useEffect(() => { groundRef.current = ground; }, [ground]);
  const view = mode === '3d' && has3d !== false ? '3d' : '2d';
  const viewRef = useRef(view);
  const navRef = useRef(null);
  useEffect(() => { viewRef.current = view; }, [view]);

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
      if (ctrl.signal.aborted) return;
      // Only what the map can show: the area, not the radius the server was asked for.
      setPlaces(res.places.filter((p) => boundsContain(AREA, p.lat, p.lon)));
      setFoodStatus({
        loading: false,
        refreshing: false,
        error: '',
        notice: refresh ? (res.refreshFailed ? 'OpenStreetMap was busy; showing the saved list' : 'Updated from OpenStreetMap just now') : '',
      });
    } catch (err) {
      if (ctrl.signal.aborted || err?.name === 'AbortError') return;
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
    if (back) flyTo(mapRef.current, viewRef.current, back.lat, back.lng);
  };

  // From a food card to the building it sits in. The map moves even when that
  // building was already the selection, which would not re-run the effect.
  const showBuilding = (code) => {
    const b = buildingByCode(code);
    setTab('buildings');
    setSelected(code);
    if (b) flyTo(mapRef.current, viewRef.current, b.lat, b.lng);
  };

  // On phones the list sits below the map, so a pick there scrolls back up to
  // the map and the card under it. Wider screens show both side by side.
  const mapBoxRef = useRef(null);
  const revealMap = () => {
    if (narrow) mapBoxRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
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
  // The map is made once; pins call back into React to select. This effect must
  // stay above the selection effects below: it fits the view synchronously, so
  // a fly-to for an entry-point selection is never cancelled by a later fit.
  useEffect(() => {
    if (!canDraw || !mapEl.current) return undefined;
    const box = mapEl.current;
    let map;
    try {
      map = new maplibregl.Map({
        container: box,
        style: STYLE_URL,
        maxBounds: toLngLatBounds(AREA),
        renderWorldCopies: false,
        maxZoom: 19,
        attributionControl: false,
      });
    } catch (err) {
      console.warn('Campus map could not start', err);
      queueMicrotask(() => setInitFailed(true));
      return undefined;
    }
    // Credit is always shown in full, also at phone width.
    let attribution = new maplibregl.AttributionControl({ compact: false, customAttribution: MAPLIBRE });
    map.addControl(attribution, 'bottom-right');

    // Close in, and drag to explore. Recomputed when the space changes.
    let fitted = false;
    const fit = () => {
      map.resize();
      if (!box.clientWidth || !box.clientHeight) return;
      const z = Math.min(coverZoom(VIEW, box.clientWidth, box.clientHeight), 19);
      map.setMinZoom(z);
      if (!fitted) {
        map.jumpTo({ center: [(VIEW.west + VIEW.east) / 2, (VIEW.south + VIEW.north) / 2], zoom: z });
        fitted = true;
      } else if (map.getZoom() < z) {
        map.setZoom(z);
      }
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(box);

    let loaded = false;
    map.on('error', (e) => {
      if (loaded) {
        console.warn('Campus map', e?.error ?? e);
        return;
      }
      setTilesDown(true);
    });
    map.on('load', () => {
      loaded = true;
      setTilesDown(false);
      const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
      // The photo goes in first so it sits below the buildings, and above the
      // basemap's flat fills and roads; place and street labels stay on top. A
      // failed tile only logs (see the error handler) and the basemap shows.
      try {
        map.addSource(AERIAL_SOURCE_ID, aerialSource(padBounds(AREA, 1.5)));
        map.addLayer(aerialLayer(groundRef.current === 'aerial'), firstSymbol);
      } catch (err) {
        console.warn('Campus map: aerial photo is off', err);
      }
      try {
        map.setLight(BUILDING_LIGHT);
        map.setSky(SKY);
      } catch (err) {
        console.warn('Campus map: light and sky are off', err);
      }
      if (map.getSource('openmaptiles')) {
        // Added in the current mode: the mode effect does not re-run for a
        // flat map, so a 2D map must not start with the buildings showing.
        const layer = extrusionLayer(buildingColor(groundRef.current, document.documentElement.classList.contains('dark')));
        map.addLayer({ ...layer, layout: { visibility: viewRef.current === '3d' ? 'visible' : 'none' } }, firstSymbol);
        setHas3d(true);
      } else {
        console.warn('Campus map: no building source, 3D is off');
        setHas3d(false);
      }
      // Once the tiles' own credit has arrived, make sure all three are named.
      map.once('idle', () => {
        const text = box.querySelector('.maplibregl-ctrl-attrib-inner')?.textContent ?? '';
        const missing = [];
        if (!/OpenFreeMap/i.test(text)) missing.push(OPENFREEMAP);
        if (!/OpenMapTiles/i.test(text)) missing.push(OPENMAPTILES);
        if (!/OpenStreetMap/i.test(text)) missing.push(OSM);
        if (!missing.length) return;
        map.removeControl(attribution);
        attribution = new maplibregl.AttributionControl({ compact: false, customAttribution: [MAPLIBRE, ...missing] });
        map.addControl(attribution, 'bottom-right');
      });
    });

    const markers = markersRef.current;
    for (const b of BUILDINGS) {
      // A building tapped while looking at food switches back to buildings.
      const el = pinElement(`campus-pin kind-${b.kind}`, b.name, b.code, () => { setTab('buildings'); setSelected(b.code); });
      const m = makeMarker(el, b.lat, b.lng).addTo(map);
      markers.set(b.code, m);
    }
    mapRef.current = map;
    const foodMarkers = foodMarkersRef.current;
    return () => {
      resize.disconnect();
      for (const m of markers.values()) m.remove();
      markers.clear();
      foodMarkers.clear();
      map.remove();
      navRef.current = null;
      mapRef.current = null;
    };
  }, [canDraw]);

  // 2D or 3D: the building layer, how the map may be turned, and the controls.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const is3d = view === '3d';
    if (map.getLayer('campus-3d-buildings')) {
      map.setLayoutProperty('campus-3d-buildings', 'visibility', is3d ? 'visible' : 'none');
    }
    if (is3d) {
      map.setMaxPitch(60);
      map.dragRotate.enable();
      map.touchPitch.enable();
      map.touchZoomRotate.enableRotation();
      map.keyboard.enableRotation();
      map.easeTo({ pitch: 55 });
    } else {
      map.dragRotate.disable();
      map.touchPitch.disable();
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      if (map.getPitch() === 0 && map.getBearing() === 0) {
        map.setMaxPitch(0);
      } else {
        // easeTo first: it interrupts any running flight, and that fires a
        // moveend which must not be mistaken for the end of this ease.
        map.easeTo({ pitch: 0, bearing: 0 });
        map.once('moveend', () => { if (viewRef.current === '2d') map.setMaxPitch(0); });
      }
    }
    // The compass only makes sense once the map can be turned.
    if (navRef.current) map.removeControl(navRef.current);
    navRef.current = new maplibregl.NavigationControl({ showCompass: is3d, visualizePitch: is3d });
    map.addControl(navRef.current, 'top-right');
  }, [view, canDraw]);

  useEffect(() => {
    const map = mapRef.current;
    if (map?.getLayer(AERIAL_LAYER_ID)) {
      map.setLayoutProperty(AERIAL_LAYER_ID, 'visibility', ground === 'aerial' ? 'visible' : 'none');
    }
  }, [ground, canDraw]);

  // Roofs follow the theme too: see buildingColor.
  useEffect(() => {
    const map = mapRef.current;
    const root = document.documentElement;
    const apply = () => {
      if (map?.getLayer('campus-3d-buildings')) {
        map.setPaintProperty('campus-3d-buildings', 'fill-extrusion-color', buildingColor(ground, root.classList.contains('dark')));
      }
    };
    apply();
    const mo = new MutationObserver(apply);
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, [ground, has3d, canDraw]);

  const chooseGround = (next) => {
    setGround(next);
    writeMapGround(next);
  };

  const chooseMode = (next) => {
    setMode(next);
    writeMapMode(next); // an explicit choice; the default is never saved
  };

  // Food pins are made once per load, and sit on the map only on the Food tab.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !places) return undefined;
    const made = foodMarkersRef.current;
    for (const p of places) {
      const el = pinElement('food-pin', p.name, '', () => setFoodId(p.id));
      made.set(p.id, makeMarker(el, p.lat, p.lon));
    }
    return () => {
      for (const m of made.values()) m.remove();
      made.clear();
    };
  }, [places, canDraw]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    for (const m of foodMarkersRef.current.values()) {
      if (tab === 'food') m.addTo(map);
      else m.remove();
    }
  }, [tab, places, canDraw]);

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
      // Small values: the map is its own stacking context, and MapLibre's
      // controls (z-index 2, later in the DOM) must stay above every pin.
      el.style.zIndex = on ? '2' : '';
    }
  }, [selected, shownCodes, tab, canDraw]);

  const shownFoodIds = useMemo(() => new Set(shownFood.map((p) => p.id)), [shownFood]);
  useEffect(() => {
    if (tab !== 'food') return;
    for (const [id, m] of foodMarkersRef.current) {
      const el = m.getElement();
      if (!el) continue;
      el.classList.toggle('is-selected', id === foodId);
      el.classList.toggle('is-hidden', !shownFoodIds.has(id) && id !== foodId);
      el.style.zIndex = id === foodId ? '2' : '1';
    }
  }, [shownFoodIds, foodId, tab, places, canDraw]);

  // The map moves to a new selection.
  useEffect(() => {
    const b = buildingByCode(selected);
    if (b) flyTo(mapRef.current, viewRef.current, b.lat, b.lng);
  }, [selected]);
  useEffect(() => {
    if (place) flyTo(mapRef.current, viewRef.current, place.lat, place.lon);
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

      {tabs && narrow && <LayerSwitch tabs={tabs} className="mx-4 my-3" />}

      {/* Phones scroll the page: map on top, list below. Wider screens pin both. */}
      <div className="flex flex-col md:min-h-0 md:flex-1 md:flex-row">
        <aside
          aria-label="Places"
          className="order-2 flex flex-col border-border-color md:order-1 md:min-h-0 md:w-[22rem] md:flex-none md:border-r"
        >
          {tabs && !narrow && <LayerSwitch tabs={tabs} className="mx-4 mt-4" />}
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
            {/* MapLibre's CSS makes its container position: relative, outside any
                cascade layer, so it beats Tailwind's .absolute. The wrapper does
                the positioning, and `isolate` keeps pins under the overlays. */}
            <div className={`campus-map absolute inset-0 isolate${ground === 'aerial' ? ' is-aerial' : ''}`}>
              <div ref={mapEl} className="h-full w-full" aria-label="Map of the SJSU campus" role="region" />
            </div>
            {(!canDraw || initFailed || tilesDown) && (
              <p role="status" className="absolute left-1/2 top-1/2 z-[400] w-fit max-w-[85%] -translate-x-1/2 -translate-y-1/2 rounded-md border border-border-color bg-bg-surface/95 px-3 py-2 text-center text-[13px] text-text-secondary shadow-sm">
                {!canDraw || initFailed ? NO_WEBGL : TILES_DOWN}
              </p>
            )}
            {has3d !== null && (
              <div className={`absolute right-[10px] z-[400] flex flex-col gap-[5px] ${view === '3d' ? 'top-[108px]' : 'top-[78px]'}`}>
                {has3d === true && (
                  <button
                    type="button"
                    aria-pressed={mode === '3d'}
                    aria-label="3D buildings"
                    title={mode === '3d' ? 'Switch to a flat map' : 'Show buildings in 3D'}
                    onClick={() => chooseMode(mode === '3d' ? '2d' : '3d')}
                    className={`h-[29px] w-[29px] rounded border text-[11px] font-bold shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      mode === '3d' ? 'border-primary bg-primary text-on-brand' : 'border-border-color bg-bg-surface text-text-primary hover:bg-bg-hover'
                    }`}
                  >
                    3D
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={ground === 'aerial'}
                  aria-label="Aerial photo"
                  title={ground === 'aerial' ? 'Switch to the plain map' : 'Show the aerial photo'}
                  onClick={() => chooseGround(ground === 'aerial' ? 'map' : 'aerial')}
                  className={`flex h-[29px] w-[29px] items-center justify-center rounded border shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    ground === 'aerial' ? 'border-primary bg-primary text-on-brand' : 'border-border-color bg-bg-surface text-text-primary hover:bg-bg-hover'
                  }`}
                >
                  <Satellite size={15} aria-hidden="true" />
                </button>
              </div>
            )}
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
