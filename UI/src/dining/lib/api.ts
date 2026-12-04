import { authedJsonHeaders } from '../../services/authToken';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

export interface Restaurant {
  id: string;
  name: string;
  category: 'restaurant' | 'cafe' | 'fast_food' | 'bakery' | 'ice_cream' | 'food_court' | string;
  cuisines: string[];
  distance_miles: number;
  lat: number;
  lon: number;
  address: string | null;
  city: string | null;
  opening_hours: string | null;
  phone: string | null;
  website: string | null;
  dine_in: boolean;
  takeaway: boolean;
  delivery: boolean;
  outdoor_seating: boolean;
  vegetarian: boolean;
  vegan: boolean;
  wheelchair: boolean;
}

export interface CuisineFacet {
  name: string;
  count: number;
}

export interface NearbyDiningPayload {
  center: { name: string; lat: number; lon: number };
  radius_miles: number;
  max_radius_miles: number;
  fetched_at: string;
  from_live: boolean;
  refresh_error: boolean;
  total_within_radius: number;
  total_matching: number;
  limit: number;
  offset: number;
  categories: Record<string, number>;
  cuisines: CuisineFacet[];
  restaurants: Restaurant[];
}

export interface NearbyDiningParams {
  radius_miles?: number;
  q?: string;
  category?: string;
  cuisine?: string;
  dine_in_only?: boolean;
  outdoor_seating?: boolean;
  takeaway?: boolean;
  delivery?: boolean;
  vegetarian?: boolean;
  vegan?: boolean;
  sort?: 'distance' | 'name';
  limit?: number;
  offset?: number;
  refresh?: boolean;
}

export class NearbyDiningApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'NearbyDiningApiError';
    this.status = status;
  }
}

export async function fetchNearbyDining(
  params: NearbyDiningParams = {},
  signal?: AbortSignal,
): Promise<NearbyDiningPayload> {
  const qs = new URLSearchParams();
  if (params.radius_miles != null) qs.set('radius_miles', String(params.radius_miles));
  if (params.q) qs.set('q', params.q);
  if (params.category) qs.set('category', params.category);
  if (params.cuisine) qs.set('cuisine', params.cuisine);
  if (params.dine_in_only) qs.set('dine_in_only', 'true');
  if (params.outdoor_seating) qs.set('outdoor_seating', 'true');
  if (params.takeaway) qs.set('takeaway', 'true');
  if (params.delivery) qs.set('delivery', 'true');
  if (params.vegetarian) qs.set('vegetarian', 'true');
  if (params.vegan) qs.set('vegan', 'true');
  if (params.sort) qs.set('sort', params.sort);
  if (params.limit != null) qs.set('limit', String(params.limit));
  if (params.offset != null) qs.set('offset', String(params.offset));
  if (params.refresh) qs.set('refresh', 'true');

  const headers = await authedJsonHeaders();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/nearby-dining?${qs.toString()}`, { headers, signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new NearbyDiningApiError(0, 'Could not reach the server');
  }
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    throw new NearbyDiningApiError(
      res.status,
      typeof body?.detail === 'string' ? body.detail : `Request failed (${res.status})`,
    );
  }
  return body as NearbyDiningPayload;
}
