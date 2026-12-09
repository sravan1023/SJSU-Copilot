import { authedJsonHeaders } from '../services/authToken';
import { BUILDINGS, type Building } from './buildings';

// Places to eat for the campus map's Food tab. The server serves an
// OpenStreetMap snapshot of food places around SJSU; the map asks for a radius
// that covers its whole area and keeps only what falls inside it, so the Food
// tab never shows a place the map cannot.

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

// The map's area runs about half a mile from the centre of campus at its
// corners; 0.75 mi covers it with room to spare.
const FETCH_RADIUS_MILES = 0.75;
const SAVED_KEY = 'sjsu-copilot-saved-restaurants'; // shared with the old dining page, so saves carry over

export interface FoodPlace {
  id: string;
  name: string;
  category: string;
  cuisines: string[];
  distance_miles: number;
  lat: number;
  lon: number;
  address: string | null;
  opening_hours: string | null;
  phone: string | null;
  website: string | null;
  dine_in: boolean;
  takeaway: boolean;
  delivery: boolean;
  outdoor_seating: boolean;
  vegetarian: boolean;
  vegan: boolean;
}

export interface FoodLoad {
  places: FoodPlace[];
  refreshFailed: boolean;
}

export class FoodApiError extends Error {}

export async function fetchFood({ refresh = false } = {}, signal?: AbortSignal): Promise<FoodLoad> {
  const qs = new URLSearchParams({
    radius_miles: String(FETCH_RADIUS_MILES),
    sort: 'distance',
    limit: '500',
  });
  if (refresh) qs.set('refresh', 'true');

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/nearby-dining?${qs}`, { headers: await authedJsonHeaders(), signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new FoodApiError('Could not reach the server.');
  }
  const body = await res.json().catch((e: unknown) => {
    // Aborted while the body was streaming in: not a bad response.
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    return null;
  });
  if (!res.ok) {
    throw new FoodApiError(typeof body?.detail === 'string' ? body.detail : 'Could not load places to eat.');
  }
  return { places: (body?.restaurants ?? []) as FoodPlace[], refreshFailed: Boolean(body?.refresh_error) };
}

/** A link that is safe to open: OSM's website tag is free text ("a;b", no scheme, "javascript:"). */
export function safeWebsite(raw: string | null): string | null {
  const first = raw?.split(';')[0]?.trim();
  if (!first) return null;
  const withScheme = first.startsWith('//') ? `https:${first}` : /^[a-z][a-z0-9+.-]*:/i.test(first) && !/^[^/?#]*:\d+(\/|$)/.test(first) ? first : `https://${first}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

// ── Labels ─────────────────────────────────────────────────────────────────

export const CATEGORY_LABEL: Record<string, string> = {
  restaurant: 'Restaurant',
  cafe: 'Café',
  fast_food: 'Fast casual',
  food_court: 'Food court',
  bakery: 'Bakery',
  ice_cream: 'Dessert',
};

export const categoryLabel = (c: string): string => CATEGORY_LABEL[c] || c.replace(/_/g, ' ');

/** Chips under the search box; each covers one or more OpenStreetMap categories. */
export const CATEGORY_GROUPS = [
  { id: 'restaurant', label: 'Restaurants', cats: ['restaurant'] },
  { id: 'cafe', label: 'Cafés', cats: ['cafe'] },
  { id: 'quick', label: 'Fast casual', cats: ['fast_food', 'food_court'] },
  { id: 'sweet', label: 'Desserts', cats: ['bakery', 'ice_cream'] },
] as const;

export type GroupId = (typeof CATEGORY_GROUPS)[number]['id'];

/** OpenStreetMap writes cuisines in lower snake case ("bubble_tea"). */
export const cuisineLabel = (c: string): string => {
  const s = c.replace(/_/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// ── Where a place is ───────────────────────────────────────────────────────
// Distance from the middle of campus says little when everything is within
// half a mile. What helps is the building a place sits in or beside, named by
// the same code students already use, or else the street it is on.

const NEAR_METERS = 75; // about half a building's width from its centre pin

function meters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const k = Math.PI / 180;
  const x = (bLng - aLng) * k * Math.cos(((aLat + bLat) / 2) * k);
  const y = (bLat - aLat) * k;
  return Math.hypot(x, y) * 6_371_000;
}

/** The building a place is in or beside, if one is close enough to name. */
export function nearestBuilding(p: FoodPlace): Building | null {
  let best: Building | null = null;
  let bestD = NEAR_METERS;
  for (const b of BUILDINGS) {
    const d = meters(p.lat, p.lon, b.lat, b.lng);
    if (d < bestD) { best = b; bestD = d; }
  }
  return best;
}

const STREET_WORDS: Record<string, string> = {
  north: 'N', south: 'S', east: 'E', west: 'W',
  street: 'St', avenue: 'Ave', boulevard: 'Blvd', road: 'Rd', drive: 'Dr', place: 'Pl',
};

/** "211 South 9th Street, San Jose, 95112" → "S 9th St". */
export function shortStreet(address: string | null): string | null {
  const first = address?.split(',')[0]?.trim();
  if (!first) return null;
  const street = first.replace(/^\d+[A-Za-z-]*\s+/, '');
  return street.split(/\s+/).map((w) => STREET_WORDS[w.toLowerCase()] ?? w).join(' ') || null;
}

/** Walking directions in Google Maps from wherever the student is. */
export const walkingUrl = (p: FoodPlace): string =>
  `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=walking`;

// ── Filtering ──────────────────────────────────────────────────────────────

export type FlagKey = 'dine_in' | 'outdoor_seating' | 'takeaway' | 'delivery' | 'vegetarian' | 'vegan';

export const FLAGS: { key: FlagKey; label: string }[] = [
  { key: 'dine_in', label: 'Dine-in' },
  { key: 'outdoor_seating', label: 'Outdoor seating' },
  { key: 'takeaway', label: 'Takeout' },
  { key: 'delivery', label: 'Delivery' },
  { key: 'vegetarian', label: 'Vegetarian' },
  { key: 'vegan', label: 'Vegan' },
];

export interface FoodFilters {
  query: string;
  group: GroupId | null;
  flags: FlagKey[];
  cuisine: string;
  savedOnly: boolean;
}

export const NO_FILTERS: FoodFilters = { query: '', group: null, flags: [], cuisine: '', savedOnly: false };

/** Filters that live behind "Filters"; search and the category chips stay in view. */
export const hiddenFilterCount = (f: FoodFilters): number =>
  f.flags.length + (f.cuisine ? 1 : 0) + (f.savedOnly ? 1 : 0);

export function filterFood(places: FoodPlace[], f: FoodFilters, saved: Set<string>): FoodPlace[] {
  const q = f.query.trim().toLowerCase();
  const cats = f.group ? (CATEGORY_GROUPS.find((g) => g.id === f.group)?.cats as readonly string[]) : null;
  return places.filter((p) => {
    if (cats && !cats.includes(p.category)) return false;
    if (f.cuisine && !p.cuisines.includes(f.cuisine)) return false;
    if (f.savedOnly && !saved.has(p.id)) return false;
    for (const k of f.flags) if (!p[k]) return false;
    if (q) {
      const hay = [p.name, p.address ?? '', ...p.cuisines.map(cuisineLabel)].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** Cuisines present in the area, most common first. */
export function cuisineFacets(places: FoodPlace[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const p of places) for (const c of p.cuisines) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// ── Saved places (this browser only) ───────────────────────────────────────

export function readSaved(): Set<string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

export function writeSaved(ids: Set<string>): void {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify([...ids]));
  } catch {
    // Storage full or blocked: the save lasts for this visit only.
  }
}
