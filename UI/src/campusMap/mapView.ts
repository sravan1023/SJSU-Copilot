// Pure helpers for the campus map: bounds maths, the zoom that fills the screen,
// the saved 2D/3D choice and the 3D building layer. Nothing here imports
// maplibre-gl (so the map library stays out of the main bundle) or touches the
// map; it is written so `node --test` can run it.

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Grow each side by `ratio` times the span of that axis. */
export function padBounds(b: Bounds, ratio: number): Bounds {
  const dLat = (b.north - b.south) * ratio;
  const dLng = (b.east - b.west) * ratio;
  return { west: b.west - dLng, south: b.south - dLat, east: b.east + dLng, north: b.north + dLat };
}

export function extendBounds(a: Bounds, b: Bounds): Bounds {
  return {
    west: Math.min(a.west, b.west),
    south: Math.min(a.south, b.south),
    east: Math.max(a.east, b.east),
    north: Math.max(a.north, b.north),
  };
}

export function boundsOfPoints(pts: { lat: number; lng: number }[]): Bounds {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const p of pts) {
    if (p.lng < west) west = p.lng;
    if (p.lng > east) east = p.lng;
    if (p.lat < south) south = p.lat;
    if (p.lat > north) north = p.lat;
  }
  return { west, south, east, north };
}

export function boundsContain(b: Bounds, lat: number, lng: number): boolean {
  return lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east;
}

/** MapLibre's [[west, south], [east, north]]. */
export function toLngLatBounds(b: Bounds): [[number, number], [number, number]] {
  return [[b.west, b.south], [b.east, b.north]];
}

const TILE = 512; // MapLibre's vector tiles are 512px, so zoom 0 is 512px wide

const mercX = (lng: number): number => (lng + 180) / 360;
const mercY = (lat: number): number => {
  const s = Math.sin((lat * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};

/**
 * The zoom at which `b` just covers a box of this size: the larger of the two
 * per-axis zooms, so the box is filled and the bounds overflow on one axis.
 * Zooming out below it would show ground outside `b`.
 */
export function coverZoom(b: Bounds, widthPx: number, heightPx: number): number {
  const dx = mercX(b.east) - mercX(b.west);
  const dy = mercY(b.south) - mercY(b.north);
  const zx = Math.log2(widthPx / (TILE * dx));
  const zy = Math.log2(heightPx / (TILE * dy));
  return Math.max(zx, zy);
}

/** Whether a WebGL context can be made here. Browser only; false elsewhere. */
export function webglAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | WebGL2RenderingContext | null;
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export type MapMode = '2d' | '3d';
export const MAP_MODE_KEY = 'sjsu-copilot-map-mode';

export function readMapMode(): MapMode | null {
  try {
    const v = localStorage.getItem(MAP_MODE_KEY);
    return v === '2d' || v === '3d' ? v : null;
  } catch {
    return null;
  }
}

export function writeMapMode(mode: MapMode): void {
  try {
    localStorage.setItem(MAP_MODE_KEY, mode);
  } catch {
    // Storage blocked: the choice lasts for this visit only.
  }
}

export const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';


/** Sun from the south-west, low enough that walls facing away are visibly darker. */
export const BUILDING_LIGHT = {
  anchor: 'map' as const,
  position: [1.5, 225, 40] as [number, number, number],
  color: '#fff6e8',
  intensity: 0.65,
};

/** A light blue sky with a soft hazy horizon, seen only when the map is tilted. */
export const SKY = {
  'sky-color': '#8fbbe6',
  'horizon-color': '#e8eef4',
  'fog-color': '#e8eef4',
  'sky-horizon-blend': 0.6,
  'horizon-fog-blend': 0.7,
  'fog-ground-blend': 0.3,
  'atmosphere-blend': 0.5,
};

export const STONE = '#e8e1d6';
/** Dark mode inverts the map's canvas, which turns warm stone brown, so dark
 * mode starts from the cool grey that inverts to a pale roof. */
export const STONE_FOR_INVERTED_MAP = '#d3dae3';

export function buildingColor(dark: boolean): string {
  return dark ? STONE_FOR_INVERTED_MAP : STONE;
}

/** Building footprints from the basemap's own tiles, raised to their mapped height. */
export function extrusionLayer(color: string = STONE) {
  return {
    id: 'campus-3d-buildings',
    type: 'fill-extrusion' as const,
    source: 'openmaptiles',
    'source-layer': 'building',
    minzoom: 14,
    filter: ['!', ['has', 'hide_3d']] as unknown[],
    paint: {
      'fill-extrusion-color': color,
      'fill-extrusion-height': ['get', 'render_height'] as unknown[],
      'fill-extrusion-base': ['get', 'render_min_height'] as unknown[],
      'fill-extrusion-opacity': 0.92,
      'fill-extrusion-vertical-gradient': true,
    },
  };
}
