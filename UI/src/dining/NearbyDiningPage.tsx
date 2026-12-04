import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  Clock,
  Globe,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  Search,
  UtensilsCrossed,
} from 'lucide-react';
import {
  fetchNearbyDining,
  NearbyDiningApiError,
  type CuisineFacet,
  type Restaurant,
} from './lib/api';

const SJSU_CENTER: [number, number] = [37.3352, -121.8811];
const SAVED_KEY = 'sjsu-copilot-saved-restaurants';

const RADIUS_PRESETS = [
  { value: 0.5, label: '0.5 mi' },
  { value: 1, label: '1 mi' },
  { value: 2, label: '2 mi' },
  { value: 5, label: '5 mi' },
  { value: 10, label: '10 mi' },
] as const;

const CATEGORY_OPTIONS = [
  { id: '', label: 'All places' },
  { id: 'restaurant', label: 'Restaurants' },
  { id: 'cafe', label: 'Cafes & Coffee' },
  { id: 'fast_food,food_court', label: 'Fast Casual' },
  { id: 'bakery,ice_cream', label: 'Bakeries & Desserts' },
] as const;

const CATEGORY_LABEL: Record<string, string> = {
  restaurant: 'Restaurant',
  cafe: 'Cafe',
  fast_food: 'Fast Casual',
  food_court: 'Food Court',
  bakery: 'Bakery',
  ice_cream: 'Dessert',
};

function readSavedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function writeSavedIds(ids: Set<string>) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify([...ids]));
  } catch {
    // ignore storage errors
  }
}

function directionsUrl(r: Restaurant): string {
  const mode = r.distance_miles <= 1.0 ? 'walking' : 'driving';
  return `https://www.google.com/maps/dir/?api=1&origin=${SJSU_CENTER[0]},${SJSU_CENTER[1]}&destination=${r.lat},${r.lon}&travelmode=${mode}`;
}

function formatCategory(cat: string): string {
  return CATEGORY_LABEL[cat] || cat.replace(/_/g, ' ');
}

function sjsuIcon() {
  return L.divIcon({
    className: '',
    html: '<div style="background:#0055A2;color:#fff;border:2px solid #E5A823;border-radius:9999px;padding:3px 8px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.3)">SJSU</div>',
    iconSize: [48, 24],
    iconAnchor: [24, 12],
  });
}

function spotIcon(selected: boolean) {
  const bg = selected ? '#E5A823' : '#0055A2';
  const size = selected ? 14 : 10;
  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.35)"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

interface NearbyDiningPageProps {
  onBack: () => void;
}

export default function NearbyDiningPage({ onBack }: NearbyDiningPageProps) {
  const [radiusMiles, setRadiusMiles] = useState<number>(10);
  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [category, setCategory] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [dineInOnly, setDineInOnly] = useState(true);
  const [outdoorOnly, setOutdoorOnly] = useState(false);
  const [takeawayOnly, setTakeawayOnly] = useState(false);
  const [deliveryOnly, setDeliveryOnly] = useState(false);
  const [vegetarianOnly, setVegetarianOnly] = useState(false);
  const [veganOnly, setVeganOnly] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [sort, setSort] = useState<'distance' | 'name'>('distance');
  const [showMap, setShowMap] = useState(true);

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [cuisines, setCuisines] = useState<CuisineFacet[]>([]);
  const [totalMatching, setTotalMatching] = useState(0);
  const [totalWithinRadius, setTotalWithinRadius] = useState(0);
  const [fromLive, setFromLive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(() => readSavedIds());

  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const circleRef = useRef<any>(null);
  const markersLayerRef = useRef<any>(null);
  const markerMapRef = useRef<Map<string, any>>(new Map());

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(queryInput.trim()), 200);
    return () => clearTimeout(t);
  }, [queryInput]);

  const loadRestaurants = useCallback(
    async ({ offset = 0, append = false, refresh = false } = {}) => {
      const ctrl = new AbortController();
      if (refresh) setRefreshing(true);
      else if (append) setLoadingMore(true);
      else setLoading(true);
      setError('');

      try {
        const res = await fetchNearbyDining(
          {
            radius_miles: radiusMiles,
            q: debouncedQuery || undefined,
            category: category || undefined,
            cuisine: cuisine || undefined,
            dine_in_only: dineInOnly,
            outdoor_seating: outdoorOnly,
            takeaway: takeawayOnly,
            delivery: deliveryOnly,
            vegetarian: vegetarianOnly,
            vegan: veganOnly,
            sort,
            limit: 120,
            offset,
            refresh,
          },
          ctrl.signal,
        );
        setRestaurants((prev) => (append ? [...prev, ...res.restaurants] : res.restaurants));
        setCuisines(res.cuisines);
        setTotalMatching(res.total_matching);
        setTotalWithinRadius(res.total_within_radius);
        setFromLive(res.from_live);
        if (res.refresh_error) {
          setError('Live Overpass sync was busy; showing cached SJSU restaurant data.');
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setError(
          err instanceof NearbyDiningApiError
            ? err.message
            : 'Could not load nearby restaurants.',
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
      return () => ctrl.abort();
    },
    [
      radiusMiles,
      debouncedQuery,
      category,
      cuisine,
      dineInOnly,
      outdoorOnly,
      takeawayOnly,
      deliveryOnly,
      vegetarianOnly,
      veganOnly,
      sort,
    ],
  );

  useEffect(() => {
    loadRestaurants({ offset: 0, append: false, refresh: false });
  }, [loadRestaurants]);

  const displayed = useMemo(() => {
    if (!savedOnly) return restaurants;
    return restaurants.filter((r) => savedIds.has(r.id));
  }, [restaurants, savedOnly, savedIds]);

  const selectedRestaurant = useMemo(
    () => displayed.find((r) => r.id === selectedId) || null,
    [displayed, selectedId],
  );

  const toggleSaved = (id: string) => {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeSavedIds(next);
      return next;
    });
  };

  // Initialize Leaflet map when visible.
  useEffect(() => {
    if (!showMap || !mapEl.current) return;
    const map = L.map(mapEl.current, { zoomControl: true }).setView(SJSU_CENTER, 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    L.marker(SJSU_CENTER, { icon: sjsuIcon(), zIndexOffset: 900 })
      .bindPopup('<strong>San José State University</strong><br/>1 Washington Sq, San Jose, CA')
      .addTo(map);

    const circle = L.circle(SJSU_CENTER, {
      radius: radiusMiles * 1609.34,
      color: '#0055A2',
      weight: 1.5,
      fillColor: '#0055A2',
      fillOpacity: 0.05,
    }).addTo(map);

    const markersLayer = L.layerGroup().addTo(map);

    mapRef.current = map;
    circleRef.current = circle;
    markersLayerRef.current = markersLayer;

    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(mapEl.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      circleRef.current = null;
      markersLayerRef.current = null;
      markerMapRef.current.clear();
    };
  }, [showMap]);

  // Update radius circle and fit map bounds when radius changes.
  useEffect(() => {
    const map = mapRef.current;
    const circle = circleRef.current;
    if (!map || !circle) return;
    circle.setRadius(radiusMiles * 1609.34);
    map.fitBounds(circle.getBounds(), { padding: [18, 18], maxZoom: 15 });
  }, [radiusMiles, showMap]);

  // Sync restaurant pins on map.
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    markerMapRef.current.clear();

    for (const r of displayed) {
      const m = L.marker([r.lat, r.lon], {
        icon: spotIcon(r.id === selectedId),
        title: r.name,
        zIndexOffset: r.id === selectedId ? 800 : 0,
      });
      const cuisineStr = r.cuisines.length ? ` · ${r.cuisines.join(', ')}` : '';
      m.bindPopup(
        `<div style="font-size:12px;line-height:1.4"><strong>${r.name}</strong><br/>${formatCategory(r.category)}${cuisineStr}<br/>${r.distance_miles.toFixed(2)} mi from SJSU</div>`,
      );
      m.on('click', () => setSelectedId(r.id));
      m.addTo(layer);
      markerMapRef.current.set(r.id, m);
    }
  }, [displayed, selectedId, showMap]);

  const focusOnMap = (r: Restaurant) => {
    setSelectedId(r.id);
    if (!showMap) setShowMap(true);
    setTimeout(() => {
      const map = mapRef.current;
      const marker = markerMapRef.current.get(r.id);
      if (map) {
        map.flyTo([r.lat, r.lon], Math.max(map.getZoom(), 15), { duration: 0.45 });
      }
      marker?.openPopup();
    }, 50);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-bg-main text-text-primary">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-9">
        {/* Header */}
        <div className="mb-6">
          <button
            type="button"
            onClick={onBack}
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
          >
            <ArrowLeft size={14} />
            Back to chat
          </button>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="kicker">Within 10 miles of San José State</p>
              <h1 className="font-display text-3xl font-bold tracking-tight text-text-primary mt-1">
                Nearby Dining &amp; Restaurants
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm text-text-secondary">
                Explore dine-in restaurants, cafes, bakeries, and food spots around SJSU up to a 10-mile radius — open to students and guests.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowMap((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-bg-hover"
              >
                <MapPin size={13} />
                {showMap ? 'Hide map' : 'Show map'}
              </button>
              <button
                type="button"
                onClick={() => loadRestaurants({ offset: 0, append: false, refresh: true })}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-bg-hover disabled:opacity-60"
              >
                <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
                {refreshing ? 'Syncing...' : 'Sync live'}
              </button>
            </div>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="mb-6 space-y-3.5 rounded-lg border border-border-color bg-bg-surface p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <label className="relative flex-1">
              <span className="sr-only">Search restaurants</span>
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
              />
              <input
                type="search"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Search by name, cuisine (tacos, ramen, boba), street, or city..."
                className="h-9 w-full rounded-md border border-border-color bg-bg-input pl-9 pr-3 text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by cuisine"
                value={cuisine}
                onChange={(e) => setCuisine(e.target.value)}
                className="h-9 rounded-md border border-border-color bg-bg-input px-3 text-xs font-medium text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="">All cuisines</option>
                {cuisines.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.count})
                  </option>
                ))}
              </select>

              <select
                aria-label="Sort restaurants"
                value={sort}
                onChange={(e) => setSort(e.target.value as 'distance' | 'name')}
                className="h-9 rounded-md border border-border-color bg-bg-input px-3 text-xs font-medium text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="distance">Closest to SJSU</option>
                <option value="name">Name (A–Z)</option>
              </select>
            </div>
          </div>

          {/* Radius & Category */}
          <div className="flex flex-col gap-3 border-t border-border-color pt-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                Radius:
              </span>
              {RADIUS_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setRadiusMiles(preset.value)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    radiusMiles === preset.value
                      ? 'border-primary bg-brand text-on-brand'
                      : 'border-border-color bg-bg-main text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <input
                type="range"
                min={0.5}
                max={10}
                step={0.5}
                value={radiusMiles}
                onChange={(e) => setRadiusMiles(Number(e.target.value))}
                aria-label="Distance radius in miles"
                className="ml-2 w-24 accent-primary"
              />
              <span className="font-mono text-xs text-text-secondary">{radiusMiles} mi</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORY_OPTIONS.map((opt) => (
                <button
                  key={opt.id || 'all'}
                  type="button"
                  onClick={() => setCategory(opt.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    category === opt.id
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border-color bg-bg-main text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Service & Diet toggles */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {(
              [
                ['Dine-in', dineInOnly, setDineInOnly],
                ['Outdoor seating', outdoorOnly, setOutdoorOnly],
                ['Takeout', takeawayOnly, setTakeawayOnly],
                ['Delivery', deliveryOnly, setDeliveryOnly],
                ['Vegetarian', vegetarianOnly, setVegetarianOnly],
                ['Vegan', veganOnly, setVeganOnly],
                [`Saved (${savedIds.size})`, savedOnly, setSavedOnly],
              ] as const
            ).map(([label, active, setter]) => (
              <button
                key={label}
                type="button"
                onClick={() => setter((v) => !v)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border-color bg-bg-main text-text-secondary hover:text-text-primary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-2.5 text-xs text-danger">
            {error}
          </div>
        )}

        {/* Map */}
        {showMap && (
          <div className="mb-6 overflow-hidden rounded-xl border border-border-color bg-bg-surface">
            <div ref={mapEl} className="h-[300px] w-full sm:h-[340px]" />
            {selectedRestaurant && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-color px-4 py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-text-primary">{selectedRestaurant.name}</span>
                  <span className="mx-1.5 text-text-secondary">·</span>
                  <span className="text-text-secondary">
                    {selectedRestaurant.address || `${selectedRestaurant.distance_miles.toFixed(2)} mi from SJSU`}
                  </span>
                </div>
                <a
                  href={directionsUrl(selectedRestaurant)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  <Navigation size={12} />
                  Directions
                </a>
              </div>
            )}
          </div>
        )}

        {/* Count */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
          <p>
            Showing <span className="font-semibold text-text-primary">{displayed.length}</span> of{' '}
            <span className="font-semibold text-text-primary">{savedOnly ? displayed.length : totalMatching}</span> matching spots
            ({totalWithinRadius.toLocaleString()} total within {radiusMiles} mi of SJSU)
            {fromLive ? ' · Live OSM sync' : ''}
          </p>
        </div>

        {/* Results */}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-40 animate-pulse rounded-lg border border-border-color bg-bg-surface p-5"
              />
            ))}
          </div>
        ) : displayed.length === 0 ? (
          <div className="rounded-lg border border-border-color bg-bg-surface p-10 text-center">
            <UtensilsCrossed size={28} className="mx-auto text-text-secondary/60" />
            <p className="mt-3 text-sm font-medium text-text-primary">No matching restaurants found</p>
            <p className="mt-1 text-xs text-text-secondary">
              Try widening your search radius up to 10 miles or clearing filters.
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {displayed.map((r) => {
                const isSelected = r.id === selectedId;
                const isSaved = savedIds.has(r.id);
                return (
                  <article
                    key={r.id}
                    className={`flex flex-col justify-between rounded-lg border bg-bg-surface p-5 transition-colors ${
                      isSelected
                        ? 'border-primary ring-1 ring-primary/30'
                        : 'border-border-color hover:border-primary/40'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-display text-base font-bold text-text-primary">
                              {r.name}
                            </h2>
                            <span className="rounded bg-primary-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
                              {formatCategory(r.category)}
                            </span>
                          </div>
                          {r.cuisines.length > 0 && (
                            <p className="mt-1 text-xs text-text-secondary">
                              {r.cuisines.join(' · ')}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="rounded-full border border-border-color bg-bg-main px-2.5 py-0.5 font-mono text-[11px] font-medium text-text-primary">
                            {r.distance_miles.toFixed(2)} mi
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleSaved(r.id)}
                            aria-label={isSaved ? 'Remove bookmark' : 'Save restaurant'}
                            className={`rounded-md p-1.5 transition-colors ${
                              isSaved
                                ? 'text-sjsu-gold'
                                : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                            }`}
                          >
                            <Bookmark size={15} fill={isSaved ? 'currentColor' : 'none'} />
                          </button>
                        </div>
                      </div>

                      {/* Badges */}
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {r.dine_in && (
                          <span className="rounded-full border border-success/25 bg-success-soft px-2 py-0.5 text-[11px] font-medium text-success">
                            Dine-in
                          </span>
                        )}
                        {r.outdoor_seating && (
                          <span className="rounded-full border border-border-color bg-bg-main px-2 py-0.5 text-[11px] text-text-secondary">
                            Outdoor seating
                          </span>
                        )}
                        {r.takeaway && (
                          <span className="rounded-full border border-border-color bg-bg-main px-2 py-0.5 text-[11px] text-text-secondary">
                            Takeout
                          </span>
                        )}
                        {r.delivery && (
                          <span className="rounded-full border border-border-color bg-bg-main px-2 py-0.5 text-[11px] text-text-secondary">
                            Delivery
                          </span>
                        )}
                        {r.vegetarian && (
                          <span className="rounded-full border border-border-color bg-bg-main px-2 py-0.5 text-[11px] text-text-secondary">
                            Vegetarian options
                          </span>
                        )}
                        {r.vegan && (
                          <span className="rounded-full border border-border-color bg-bg-main px-2 py-0.5 text-[11px] text-text-secondary">
                            Vegan options
                          </span>
                        )}
                      </div>

                      {/* Details */}
                      <div className="mt-3 space-y-1.5 text-xs text-text-secondary">
                        {r.address && (
                          <p className="flex items-start gap-1.5">
                            <MapPin size={13} className="mt-0.5 shrink-0 text-primary" />
                            <span>{r.address}</span>
                          </p>
                        )}
                        {r.opening_hours && (
                          <p className="flex items-start gap-1.5">
                            <Clock size={13} className="mt-0.5 shrink-0 text-primary" />
                            <span className="break-words">{r.opening_hours}</span>
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                          {r.phone && (
                            <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 hover:text-text-primary">
                              <Phone size={12} />
                              {r.phone}
                            </a>
                          )}
                          {r.website && (
                            <a
                              href={r.website}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                              <Globe size={12} />
                              Website
                              <ArrowUpRight size={11} />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-border-color pt-3">
                      <button
                        type="button"
                        onClick={() => focusOnMap(r)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border-color bg-bg-main px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-bg-hover"
                      >
                        <MapPin size={12} />
                        Show on map
                      </button>
                      <a
                        href={directionsUrl(r)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-on-brand hover:bg-brand-hover"
                      >
                        <Navigation size={12} />
                        Directions
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>

            {!savedOnly && restaurants.length < totalMatching && (
              <div className="mt-6 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() =>
                    loadRestaurants({ offset: restaurants.length, append: true, refresh: false })
                  }
                  className="rounded-md border border-border-color bg-bg-surface px-5 py-2 text-xs font-medium text-text-primary hover:bg-bg-hover disabled:opacity-60"
                >
                  {loadingMore
                    ? 'Loading more...'
                    : `Load more (${totalMatching - restaurants.length} remaining)`}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
