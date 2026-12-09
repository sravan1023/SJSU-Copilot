import { authedJsonHeaders } from '../../services/authToken';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

export interface FacultySchedule {
  days_raw: string;
  days: string[];
  time_raw: string;
  mode_raw: string;
  location_raw: string;
}

export interface FacultyMember {
  id: string;
  name: string;
  role_note: string | null;
  category: 'faculty' | 'advisor';
  days: string[];
  days_display: string[];
  schedules: FacultySchedule[];
  mode: 'walk_in' | 'appointment' | 'both' | 'sabbatical';
  mode_notes: string[];
  rooms: string[];
  zoom_links: string[];
  booking_links: string[];
  other_links: string[];
  location_notes: string[];
  phone: string | null;
  email: string | null;
  sabbatical_note: string | null;
}

export interface FacultyDirectoryPayload {
  term: string;
  sheet_url: string;
  fetched_at: string;
  from_cache: boolean;
  from_fallback: boolean;
  faculty: FacultyMember[];
}

export class FacultyHoursApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'FacultyHoursApiError';
    this.status = status;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const authHeaders = await authedJsonHeaders();
  const headers = { ...authHeaders, ...(init?.headers as Record<string, string> | undefined) };
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new FacultyHoursApiError(0, 'Could not reach the server');
  }
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const detail = typeof body?.detail === 'string' ? body.detail : `Request failed (${res.status})`;
    throw new FacultyHoursApiError(res.status, detail);
  }
  return body as T;
}

export function fetchFacultyHours(
  refresh = false,
  signal?: AbortSignal,
): Promise<FacultyDirectoryPayload> {
  const q = refresh ? '?refresh=true' : '';
  return requestJson<FacultyDirectoryPayload>(`/api/faculty-hours${q}`, { signal });
}
