
const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

export interface Snapshot {
  term: string;
  source_url: string | null;
  page_last_updated: string | null;
  fetched_at: string | null;
  verified_at: string | null;
  stale: boolean;
}

export interface TermChoice {
  term: string | null;
  label: string | null;
  how: string;
  loaded: boolean;
}

export interface TermsPayload {
  today: string;
  terms: { term: string; label: string; snapshot: Snapshot | null }[];
  this: TermChoice;
  next: TermChoice;
}

export interface DeadlineEvent {
  category: 'registrar' | 'academic';
  label_raw: string;
  date_raw: string;
  start_date: string | null;
  end_date: string | null;
  event_keys: string[];
  passed: boolean;
}

export interface DeadlinesPayload {
  term: string;
  label: string;
  status: 'ok' | 'not_loaded';
  how: string;
  snapshot: Snapshot | null;
  academic_snapshot: Snapshot | null;
  events: DeadlineEvent[];
}

/** status 0 means the request never got an answer (network error). */
export class RegistrationApiError extends Error {
  status: number;
  retryAfter: number;
  constructor(status: number, message: string, retryAfter = 0) {
    super(message);
    this.name = 'RegistrationApiError';
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const { authedJsonHeaders } = await import('../../services/authToken');
  const headers = await authedJsonHeaders();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { headers, signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new RegistrationApiError(0, 'Could not reach the server');
  }
  if (!res.ok) {
    throw new RegistrationApiError(
      res.status,
      `Request failed (${res.status})`,
      Number(res.headers.get('Retry-After') || 0),
    );
  }
  try {
    return (await res.json()) as T;
  } catch {
    throw new RegistrationApiError(0, 'Unreadable response from the server');
  }
}

export function fetchTerms(signal?: AbortSignal): Promise<TermsPayload> {
  return getJson<TermsPayload>('/api/registration/terms', signal);
}

export function fetchDeadlines(term?: string, signal?: AbortSignal): Promise<DeadlinesPayload> {
  const q = term ? `?term=${encodeURIComponent(term)}` : '';
  return getJson<DeadlinesPayload>(`/api/registration/deadlines${q}`, signal);
}

// -- Class search, final exams, offerings ------------------------------------------

export interface Meeting {
  days: string;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
}

export interface ClassSection {
  class_number: number;
  course_key: string;
  section: string | null;
  mode: string | null;
  title: string | null;
  satisfies_raw: string | null;
  units_min: number | null;
  units_max: number | null;
  type: string | null;
  days: string | null;
  start_time: string | null;
  end_time: string | null;
  meetings: Meeting[];
  meeting_count: number;
  instructor: string | null;
  location: string | null;
  start_date: string | null;
  end_date: string | null;
  open_seats: number | null;
  notes: string | null;
}

export interface ClassesPayload {
  term: string;
  label: string;
  status: 'ok' | 'not_loaded';
  snapshot: Snapshot | null;
  classes: ClassSection[];
  has_more: boolean;
  offset: number;
  mysjsu_url: string;
}

export interface ClassQuery {
  term?: string;
  q?: string;
  ge?: string;
  mode?: string;
  openOnly?: boolean;
  offset?: number;
}

export function fetchClasses(query: ClassQuery, signal?: AbortSignal): Promise<ClassesPayload> {
  const p = new URLSearchParams();
  if (query.term) p.set('term', query.term);
  if (query.q) p.set('q', query.q);
  if (query.ge) p.set('ge', query.ge);
  if (query.mode) p.set('mode', query.mode);
  if (query.openOnly) p.set('open_only', 'true');
  if (query.offset) p.set('offset', String(query.offset));
  return getJson<ClassesPayload>(`/api/registration/classes?${p}`, signal);
}

export interface ExamSlot {
  date: string | null;
  start: string | null;
  end: string | null;
}

export interface ExamAnswer {
  status: 'ok' | 'no_set_time' | 'cant_compute';
  rule: string | null;
  slot: ExamSlot | null;
  periods?: ExamSlot[];
  makeup: ExamSlot | null;
  why: string;
}

export interface FinalExamPayload {
  term: string;
  label: string;
  status: 'ok' | 'not_loaded' | 'not_found';
  class_number: number;
  section: ClassSection | null;
  exam: ExamAnswer | null;
  snapshot: Snapshot | null;
  exam_snapshot: Snapshot | null;
}

export function fetchFinalExam(classNumber: number, term?: string, signal?: AbortSignal): Promise<FinalExamPayload> {
  const p = new URLSearchParams({ class_number: String(classNumber) });
  if (term) p.set('term', term);
  return getJson<FinalExamPayload>(`/api/registration/final-exam?${p}`, signal);
}

export interface OfferingsPayload {
  term: string;
  label: string;
  status: 'ok' | 'not_loaded';
  snapshot: Snapshot | null;
  courses: Record<string, { sections: number; open_seats: number }>;
}

/** Without a term the server answers for next semester. */
export function fetchOfferings(courses: string[], term?: string, signal?: AbortSignal): Promise<OfferingsPayload> {
  const p = new URLSearchParams({ courses: courses.join(',') });
  if (term) p.set('term', term);
  return getJson<OfferingsPayload>(`/api/registration/offerings?${p}`, signal);
}
