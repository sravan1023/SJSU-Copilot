import data from './buildings.json';

// Campus places for the map. Locations come from OpenStreetMap (© OpenStreetMap
// contributors, ODbL); codes are the ones SJSU's Schedule of Classes prints in
// room numbers ("HGH229" is Hugh Gillis Hall, room 229).

export type BuildingKind = 'academic' | 'student' | 'services' | 'housing' | 'parking';

export interface Building {
  code: string;
  name: string;
  aliases: string[];
  kind: BuildingKind;
  lat: number;
  lng: number;
}

export const BUILDINGS = data as Building[];

export const KIND_LABELS: Record<BuildingKind, string> = {
  academic: 'Classrooms',
  student: 'Student life',
  services: 'Offices & venues',
  housing: 'Housing',
  parking: 'Parking',
};

// Room prefixes: each building's code, plus aliases that are themselves codes
// (SPXC and SPXE are both the Spartan Complex; some people write MQH).
const BY_CODE = new Map<string, Building>();
for (const b of BUILDINGS) {
  BY_CODE.set(b.code, b);
  for (const a of b.aliases) if (/^[A-Z]{3,}$/.test(a)) BY_CODE.set(a, b);
}

export const buildingByCode = (code: string | null | undefined): Building | null =>
  (code && BY_CODE.get(code.toUpperCase())) || null;

/** The building a room string like "HGH229" or "SPXC 216" is in, if known. */
export function buildingForRoom(room: string | null | undefined): Building | null {
  const m = /^([A-Za-z]+)/.exec((room || '').trim());
  return m ? buildingByCode(m[1]) : null;
}

/** Best matches first: exact code, code prefix, name or alias start, then contains. */
export function searchBuildings(query: string, pool: Building[] = BUILDINGS): Building[] {
  const q = query.trim().toLowerCase();
  if (!q) return pool;
  const score = (b: Building): number => {
    const code = b.code.toLowerCase();
    const names = [b.name, ...b.aliases].map((s) => s.toLowerCase());
    if (code === q || names.some((n) => n === q)) return 0;
    if (code.startsWith(q)) return 1;
    if (names.some((n) => n.startsWith(q) || n.split(/\s+/).some((w) => w.startsWith(q)))) return 2;
    if (names.some((n) => n.includes(q))) return 3;
    return -1;
  };
  return pool
    .map((b) => [b, score(b)] as const)
    .filter(([, s]) => s >= 0)
    .sort((a, b) => a[1] - b[1] || a[0].name.localeCompare(b[0].name))
    .map(([b]) => b);
}

/** Walking directions in Google Maps; opens the app on phones. */
export const directionsUrl = (b: Building): string =>
  `https://www.google.com/maps/dir/?api=1&destination=${b.lat},${b.lng}&travelmode=walking`;
