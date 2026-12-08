import { useCallback, useEffect, useMemo, useState } from 'react';
import ServiceHeader from '../components/ServiceHeader';
import {
  ArrowUpRight,
  Clock,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Video,
} from 'lucide-react';
import { buildingByCode, buildingForRoom } from '../campusMap/buildings';
import {
  FacultyHoursApiError,
  fetchFacultyHours,
  type FacultyDirectoryPayload,
  type FacultyMember,
} from './lib/api';

type CategoryFilter = 'all' | 'faculty' | 'advisor';
type ModeFilter = 'all' | 'walk_in' | 'appointment' | 'zoom';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

const FILTER_SELECT_CLASS = 'mt-1 h-9 w-full rounded-md border border-border-color bg-bg-input px-2 text-sm text-text-primary focus-visible:outline-2 focus-visible:outline-primary';

const MODE_LABELS: Record<FacultyMember['mode'], string> = {
  walk_in: 'Walk-in',
  appointment: 'By appointment',
  both: 'Walk-in or appt',
  sabbatical: 'On sabbatical',
};

function resolveMapBuildingCode(room: string): string | null {
  const direct = buildingForRoom(room);
  if (direct) return direct.code;
  const trimmed = room.trim().toUpperCase();
  if (/^(E|ENGR)\s*-?\s*\d+/.test(trimmed)) {
    return buildingByCode('ENG')?.code ?? null;
  }
  return null;
}

function ModeBadge({ mode }: { mode: FacultyMember['mode'] }) {
  const style =
    mode === 'sabbatical'
      ? 'bg-danger-soft text-danger border-danger/20'
      : mode === 'walk_in'
        ? 'bg-success-soft text-success border-success/20'
        : mode === 'both'
          ? 'bg-primary-soft text-primary border-primary/20'
          : 'bg-gold-soft/70 text-text-primary border-sjsu-gold/30';
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${style}`}>
      {MODE_LABELS[mode]}
    </span>
  );
}

function appointmentEmail(faculty: FacultyMember): string {
  const subject = 'Office hours appointment request';
  const body = [
    `Hello ${faculty.name},`,
    '',
    'Could I make an office hours appointment? Please let me know what times work for you.',
    '',
    'Thank you!',
  ].join('\r\n');
  return `mailto:${encodeURIComponent(faculty.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function showsZoomLinks(faculty: FacultyMember, canRequestAppointment: boolean): boolean {
  return faculty.mode !== 'sabbatical' && (faculty.mode !== 'appointment' || canRequestAppointment);
}

function AppointmentActions({ faculty }: { faculty: FacultyMember }) {
  const actionClass = 'inline-flex items-center gap-1.5 rounded-md border border-border-color px-3 py-1.5 text-xs font-medium text-primary hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-primary';
  if (faculty.booking_links.length) {
    return faculty.booking_links.map((url, index) => {
      const isCalendar = /^https?:\/\/(?:calendar\.app\.google|calendar\.google\.com|(?:www\.)?calendly\.com)(?:[/:]|$)/i.test(url);
      const label = isCalendar ? 'Open booking calendar' : 'Open appointment page';
      return (
        <a key={url} href={url} target="_blank" rel="noopener noreferrer" className={actionClass}>
          {label}{faculty.booking_links.length > 1 ? ` ${index + 1}` : ''}
          <ArrowUpRight size={13} aria-hidden="true" />
        </a>
      );
    });
  }
  if (faculty.email) {
    return (
      <a href={appointmentEmail(faculty)} className={actionClass}>
        <Mail size={13} aria-hidden="true" /> Request by email
      </a>
    );
  }
  return <span className="text-xs text-text-secondary">See the source sheet for appointment instructions.</span>;
}

interface FacultyHoursPageProps {
  onBack: () => void;
  onOpenMap?: (buildingCode: string) => void;
  canRequestAppointment?: boolean;
}

export default function FacultyHoursPage({
  onBack,
  onOpenMap,
  canRequestAppointment = false,
}: FacultyHoursPageProps) {
  const [data, setData] = useState<FacultyDirectoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [query, setQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [dayFilter, setDayFilter] = useState<string>('all');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');
  const activeFilters = [categoryFilter, dayFilter, modeFilter].filter((filter) => filter !== 'all').length;

  const clearFilters = () => {
    setCategoryFilter('all');
    setDayFilter('all');
    setModeFilter('all');
  };

  const loadDirectory = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const payload = await fetchFacultyHours(refresh);
      setData(payload);
    } catch (err: any) {
      setError(
        err instanceof FacultyHoursApiError
          ? err.message
          : 'Could not load faculty office hours.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDirectory(false);
  }, [loadDirectory]);

  const facultyList = data?.faculty || [];
  const filteredFaculty = useMemo(() => {
    const q = query.trim().toLowerCase();
    return facultyList.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (dayFilter !== 'all' && !f.days.includes(dayFilter)) return false;
      if (modeFilter === 'walk_in' && f.mode !== 'walk_in' && f.mode !== 'both') return false;
      if (modeFilter === 'appointment' && f.mode !== 'appointment' && f.mode !== 'both') return false;
      if (modeFilter === 'zoom' && (!f.zoom_links.length || !showsZoomLinks(f, canRequestAppointment))) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        f.name,
        f.role_note || '',
        f.email || '',
        ...f.rooms,
        ...f.days_display,
        ...f.schedules.map((s) => `${s.time_raw} ${s.location_raw}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [facultyList, query, categoryFilter, dayFilter, modeFilter, canRequestAppointment]);

  return (
    <div className="flex-1 overflow-y-auto bg-bg-main text-text-primary">
      <div className="mx-auto max-w-5xl px-5 py-8 md:px-10">
        <div className="mb-5">
          <ServiceHeader
            onBack={onBack}
            kicker={data?.term ?? ''}
            title="Faculty Office Hours"
          />
        </div>

        {error && (
          <div role="alert" className="mb-5 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
            {error}
            {!data && (
              <button type="button" className="ml-3 font-medium underline" onClick={() => loadDirectory()}>
                Try again
              </button>
            )}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-44 animate-pulse rounded-lg border border-border-color bg-bg-surface p-5"
              />
            ))}
          </div>
        ) : data && (
          <>
            <div className="flex max-w-xl items-center gap-2">
              <label className="relative min-w-0 flex-1">
                <span className="sr-only">Search faculty or advisors</span>
                <Search
                  size={16}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search name or room"
                  className="h-10 w-full rounded-lg border border-border-color bg-bg-surface pl-9 pr-3 text-sm text-text-primary placeholder:text-text-secondary focus-visible:outline-2 focus-visible:outline-primary"
                />
              </label>
              <button
                type="button"
                aria-expanded={filtersOpen}
                aria-controls="faculty-directory-filters"
                onClick={() => setFiltersOpen((open) => !open)}
                className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary ${
                  filtersOpen || activeFilters
                    ? 'border-primary/30 bg-primary-soft text-primary'
                    : 'border-border-color bg-bg-surface text-text-primary hover:bg-bg-hover'
                }`}
              >
                <SlidersHorizontal size={15} aria-hidden="true" />
                Filters{activeFilters > 0 ? ` (${activeFilters})` : ''}
              </button>
            </div>

            <div id="faculty-directory-filters" hidden={!filtersOpen} className="mt-2 max-w-xl rounded-lg border border-border-color bg-bg-surface px-3 py-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-xs font-medium text-text-secondary">
                  People
                  <select className={FILTER_SELECT_CLASS} value={categoryFilter}
                    onChange={(event) => setCategoryFilter(event.target.value as CategoryFilter)}>
                    <option value="all">Everyone</option>
                    <option value="faculty">Faculty</option>
                    <option value="advisor">Advisors</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-text-secondary">
                  Day
                  <select className={FILTER_SELECT_CLASS} value={dayFilter} onChange={(event) => setDayFilter(event.target.value)}>
                    <option value="all">Any day</option>
                    {DAYS.map((day) => <option key={day}>{day}</option>)}
                  </select>
                </label>
                <label className="text-xs font-medium text-text-secondary">
                  Format
                  <select className={FILTER_SELECT_CLASS} value={modeFilter}
                    onChange={(event) => setModeFilter(event.target.value as ModeFilter)}>
                    <option value="all">Any format</option>
                    <option value="walk_in">Walk-in</option>
                    <option value="appointment">Appointment</option>
                    <option value="zoom">Has Zoom link</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="mb-3 mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-text-secondary">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p role="status">
                  {filteredFaculty.length} {filteredFaculty.length === 1 ? 'result' : 'results'}
                  {data.from_fallback ? ' · Saved snapshot' : ''}
                </p>
                {activeFilters > 0 && (
                  <button type="button" onClick={clearFilters} className="rounded text-primary hover:underline">
                    Clear filters
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3">
                {data.sheet_url && (
                  <a href={data.sheet_url} target="_blank" rel="noopener noreferrer"
                    className="inline-flex min-h-8 items-center gap-1 rounded hover:text-text-primary hover:underline">
                    Source sheet <ArrowUpRight size={12} aria-hidden="true" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => loadDirectory(true)}
                  disabled={refreshing}
                  className="inline-flex min-h-8 items-center gap-1 rounded hover:text-text-primary hover:underline disabled:opacity-60"
                >
                  <RefreshCw size={12} aria-hidden="true" className={refreshing ? 'animate-spin' : ''} />
                  {refreshing ? 'Refreshing…' : 'Refresh'}
                </button>
              </div>
            </div>

            {filteredFaculty.length === 0 ? (
              <div className="rounded-lg border border-border-color bg-bg-surface p-8 text-center">
                <p className="text-sm font-medium text-text-primary">No matching faculty or advisors found.</p>
                <p className="mt-1 text-xs text-text-secondary">Try another search or clear your filters.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {filteredFaculty.map((f) => {
                  const showAppointment = canRequestAppointment && (f.mode === 'appointment' || f.mode === 'both');
                  return (
                    <article
                      key={f.id}
                      className="flex flex-col justify-between rounded-lg border border-border-color bg-bg-surface p-5 transition-colors hover:border-primary/40"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="font-display text-base font-bold text-text-primary">
                                {f.name}
                              </h2>
                              {f.category === 'advisor' && (
                                <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
                                  Advisor
                                </span>
                              )}
                            </div>
                            {f.role_note && (
                              <p className="mt-1 text-xs leading-snug text-text-secondary">
                                {f.role_note}
                              </p>
                            )}
                          </div>
                          <div className="shrink-0">
                            <ModeBadge mode={f.mode} />
                          </div>
                        </div>

                        {/* Schedules */}
                        <div className="mt-3.5 space-y-1.5 border-t border-border-color pt-3 text-xs">
                          {f.schedules.map((s, idx) => (
                            <div key={idx} className="flex items-start gap-2 text-text-secondary">
                              <Clock size={13} className="mt-0.5 shrink-0 text-primary" />
                              <div className="min-w-0">
                                {s.days_raw && (
                                  <span className="font-semibold text-text-primary">{s.days_raw}: </span>
                                )}
                                <span className="whitespace-pre-line break-words">
                                  {s.time_raw.replace(/https?:\/\/\S+/g, '').trim() || (
                                    f.mode === 'sabbatical' ? f.sabbatical_note : 'See the source sheet for hours'
                                  )}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Location / Contact */}
                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-text-secondary">
                          {f.rooms.map((room) => {
                            const mapCode = resolveMapBuildingCode(room);
                            return (
                              <span key={room} className="inline-flex items-center gap-1">
                                <MapPin size={13} className="text-primary" aria-hidden="true" />
                                {onOpenMap && mapCode ? (
                                  <button type="button" onClick={() => onOpenMap(mapCode)}
                                    className="font-medium text-primary hover:underline" aria-label={`View ${room} on the map`}>
                                    {room}
                                  </button>
                                ) : <span className="font-medium text-text-primary">{room}</span>}
                              </span>
                            );
                          })}

                          {showsZoomLinks(f, canRequestAppointment) && f.zoom_links.map((link, index) => (
                            <a
                              key={link}
                              href={link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                              <Video size={13} aria-hidden="true" />
                              Zoom link{f.zoom_links.length > 1 ? ` ${index + 1}` : ''}
                            </a>
                          ))}

                          {canRequestAppointment && f.mode === 'walk_in' && f.email && (
                            <a
                              href={`mailto:${f.email}`}
                              className="inline-flex items-center gap-1 hover:text-text-primary"
                            >
                              <Mail size={13} />
                              <span className="truncate max-w-[200px]">{f.email}</span>
                            </a>
                          )}

                          {canRequestAppointment && f.mode !== 'sabbatical' && f.phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone size={12} />
                              {f.phone}
                            </span>
                          )}
                        </div>
                      </div>
                      {showAppointment && (
                        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border-color pt-3">
                          <AppointmentActions faculty={f} />
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
