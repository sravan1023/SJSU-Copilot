import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Clock,
  ExternalLink,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  Video,
  X,
} from 'lucide-react';
import { buildingByCode, buildingForRoom } from '../campusMap/buildings';
import {
  cancelFacultyBooking,
  createFacultyBooking,
  downloadBookingIcs,
  FacultyHoursApiError,
  fetchFacultyHours,
  type BookedSlot,
  type FacultyBooking,
  type FacultyDirectoryPayload,
  type FacultyMember,
} from './lib/api';

type TabId = 'directory' | 'bookings';
type CategoryFilter = 'all' | 'faculty' | 'advisor';
type ModeFilter = 'all' | 'walk_in' | 'appointment' | 'zoom';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
const JS_DAY_TO_CODE = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const MODE_LABELS: Record<FacultyMember['mode'], string> = {
  walk_in: 'Walk-in',
  appointment: 'By appointment',
  both: 'Walk-in or appt',
  sabbatical: 'On sabbatical',
};

const FORMAT_LABELS: Record<FacultyBooking['meeting_format'], string> = {
  in_person: 'In-person',
  zoom: 'Zoom',
  phone: 'Phone',
  external: 'External calendar',
};

function pacificTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function weekdayCodeForIso(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return JS_DAY_TO_CODE[dt.getUTCDay()] || '';
}

function fmtDateLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function resolveMapBuildingCode(room: string): string | null {
  const direct = buildingForRoom(room);
  if (direct) return direct.code;
  const trimmed = room.trim().toUpperCase();
  if (/^(E|ENGR)\s*-?\s*\d+/.test(trimmed)) {
    return buildingByCode('ENG')?.code ?? null;
  }
  return null;
}

function upcomingDatesForFaculty(days: string[], todayIso: string, count = 5): string[] {
  const allowed = new Set(days.length > 0 ? days : DAYS);
  const out: string[] = [];
  for (let offset = 0; offset < 28 && out.length < count; offset++) {
    const iso = addDaysIso(todayIso, offset);
    if (allowed.has(weekdayCodeForIso(iso))) {
      out.push(iso);
    }
  }
  return out;
}

function defaultFormatForFaculty(f: FacultyMember): FacultyBooking['meeting_format'] {
  if (f.booking_links.length > 0) return 'external';
  if (f.zoom_links.length > 0 && f.rooms.length === 0) return 'zoom';
  if (f.rooms.length > 0) return 'in_person';
  if (f.zoom_links.length > 0) return 'zoom';
  return 'in_person';
}

function mailtoHref(faculty: FacultyMember, dateIso: string, slot: string, format: string, course: string, topic: string): string | null {
  if (!faculty.email) return null;
  const subject = `Office Hours Request${course ? ` (${course})` : ''} – ${fmtDateLabel(dateIso)} ${slot}`;
  const lines = [
    `Hi ${faculty.name},`,
    '',
    `I would like to book an office hours slot on ${fmtDateLabel(dateIso)} at ${slot} (${format}).`,
    course ? `Course: ${course}` : '',
    topic ? `Topic: ${topic}` : '',
    '',
    'Please let me know if this works for you. Thank you!',
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));
  return `mailto:${encodeURIComponent(faculty.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\n'))}`;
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

interface BookingModalProps {
  faculty: FacultyMember;
  bookedSlots: BookedSlot[];
  user: any;
  onClose: () => void;
  onBooked: (booking: FacultyBooking) => void;
  onOpenBookingsTab: () => void;
}

function BookingModal({
  faculty,
  bookedSlots,
  user,
  onClose,
  onBooked,
  onOpenBookingsTab,
}: BookingModalProps) {
  const today = useMemo(() => pacificTodayIso(), []);
  const quickDates = useMemo(() => upcomingDatesForFaculty(faculty.days, today, 5), [faculty.days, today]);
  const [selectedDate, setSelectedDate] = useState<string>(quickDates[0] || today);

  const slotsForSelectedDay = useMemo(() => {
    const weekday = weekdayCodeForIso(selectedDate);
    const matching = faculty.schedules
      .filter((s) => s.days.includes(weekday))
      .flatMap((s) => s.slots);
    const uniqueMatching = [...new Set(matching)];
    if (uniqueMatching.length > 0) return uniqueMatching;
    return faculty.time_slots;
  }, [faculty, selectedDate]);

  const occupiedSet = useMemo(() => {
    const set = new Set<string>();
    for (const s of bookedSlots) {
      if (s.faculty_id === faculty.id && s.date === selectedDate) {
        set.add(s.time_slot);
      }
    }
    return set;
  }, [bookedSlots, faculty.id, selectedDate]);

  const firstOpenSlot = useMemo(
    () => slotsForSelectedDay.find((s) => !occupiedSet.has(s)) || '',
    [slotsForSelectedDay, occupiedSet],
  );

  const [selectedSlot, setSelectedSlot] = useState<string>(firstOpenSlot || '');
  const [useCustomSlot, setUseCustomSlot] = useState<boolean>(slotsForSelectedDay.length === 0);
  const [customSlot, setCustomSlot] = useState<string>('');
  const [meetingFormat, setMeetingFormat] = useState<FacultyBooking['meeting_format']>(() =>
    defaultFormatForFaculty(faculty),
  );
  const [studentName, setStudentName] = useState<string>(
    () => user?.user_metadata?.full_name || user?.user_metadata?.name || '',
  );
  const [studentEmail, setStudentEmail] = useState<string>(() => user?.email || '');
  const [course, setCourse] = useState<string>('');
  const [topic, setTopic] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState<FacultyBooking | null>(null);

  useEffect(() => {
    if (slotsForSelectedDay.length === 0) {
      setUseCustomSlot(true);
      setSelectedSlot('');
    } else {
      setUseCustomSlot(false);
      setSelectedSlot(slotsForSelectedDay.find((s) => !occupiedSet.has(s)) || '');
    }
  }, [selectedDate, slotsForSelectedDay, occupiedSet]);

  const effectiveSlot = useCustomSlot ? customSlot.trim() : selectedSlot;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!effectiveSlot) {
      setError('Please select or enter a time slot.');
      return;
    }
    if (!studentName.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (!studentEmail.trim()) {
      setError('Please enter your email address.');
      return;
    }

    setSubmitting(true);
    try {
      const { booking } = await createFacultyBooking({
        faculty_id: faculty.id,
        date: selectedDate,
        time_slot: effectiveSlot,
        meeting_format: meetingFormat,
        student_name: studentName.trim(),
        student_email: studentEmail.trim(),
        course: course.trim() || undefined,
        topic: topic.trim() || undefined,
      });
      setConfirmed(booking);
      onBooked(booking);
    } catch (err: any) {
      setError(err?.message || 'Could not complete booking.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-border-color bg-bg-surface shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-border-color px-6 py-4">
          <div>
            <p className="kicker">Book office hours</p>
            <h2 id="booking-modal-title" className="font-display text-xl font-bold text-text-primary mt-0.5">
              {faculty.name}
            </h2>
            {faculty.role_note && (
              <p className="mt-1 text-xs text-text-secondary">{faculty.role_note}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="rounded-md p-1.5 text-text-secondary hover:bg-bg-hover hover:text-text-primary"
          >
            <X size={18} />
          </button>
        </div>

        {confirmed ? (
          <div className="p-6 space-y-5">
            <div className="flex items-start gap-3 rounded-lg border border-success/30 bg-success-soft p-4">
              <CheckCircle2 className="mt-0.5 shrink-0 text-success" size={20} />
              <div>
                <p className="text-sm font-semibold text-text-primary">Office hours slot reserved</p>
                <p className="mt-1 text-sm text-text-secondary">
                  {fmtDateLabel(confirmed.date)} · {confirmed.time_slot} ({FORMAT_LABELS[confirmed.meeting_format]})
                </p>
                <p className="mt-0.5 text-xs text-text-secondary">Location: {confirmed.location}</p>
              </div>
            </div>

            {faculty.mode === 'appointment' && faculty.email && (
              <p className="text-xs leading-relaxed text-text-secondary">
                This instructor notes appointments are arranged via email or external calendar. Use the button below to send your confirmed slot request directly.
              </p>
            )}

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() =>
                  downloadBookingIcs(
                    confirmed.id,
                    `office-hours-${confirmed.faculty_id}-${confirmed.date}.ics`,
                  )
                }
                className="inline-flex items-center gap-2 rounded-md bg-brand px-3.5 py-2 text-xs font-medium text-on-brand hover:bg-brand-hover"
              >
                <CalendarPlus size={14} />
                Add to Calendar (.ics)
              </button>

              {faculty.email && (
                <a
                  href={
                    mailtoHref(
                      faculty,
                      confirmed.date,
                      confirmed.time_slot,
                      FORMAT_LABELS[confirmed.meeting_format],
                      confirmed.course || '',
                      confirmed.topic || '',
                    ) || '#'
                  }
                  className="inline-flex items-center gap-2 rounded-md border border-border-color bg-bg-main px-3.5 py-2 text-xs font-medium text-text-primary hover:bg-bg-hover"
                >
                  <Mail size={14} />
                  Email {faculty.name.split(' ')[0]}
                </a>
              )}

              {faculty.booking_links.map((link) => (
                <a
                  key={link}
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border border-border-color bg-bg-main px-3.5 py-2 text-xs font-medium text-primary hover:bg-bg-hover"
                >
                  Open booking link
                  <ArrowUpRight size={14} />
                </a>
              ))}
            </div>

            <div className="flex justify-end gap-2 border-t border-border-color pt-4">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBookingsTab();
                }}
                className="rounded-md border border-border-color px-3.5 py-2 text-xs font-medium text-text-primary hover:bg-bg-hover"
              >
                View My Bookings
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-md bg-brand px-4 py-2 text-xs font-medium text-on-brand hover:bg-brand-hover"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            {/* Schedule summary */}
            <div className="rounded-lg border border-border-color bg-bg-main p-3.5 text-xs text-text-secondary space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text-primary">Published hours</span>
                <ModeBadge mode={faculty.mode} />
              </div>
              {faculty.schedules.map((s, idx) => (
                <p key={idx} className="leading-relaxed">
                  <span className="font-medium text-text-primary">{s.days_raw || 'Flexible'}:</span>{' '}
                  {s.time_raw || s.mode_raw || 'By appointment'}
                </p>
              ))}
              {faculty.booking_links.length > 0 && (
                <div className="pt-1 flex flex-wrap gap-2">
                  {faculty.booking_links.map((url) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      <ExternalLink size={12} />
                      Official booking calendar
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* Date */}
            <div>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                1. Pick a date
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {quickDates.map((iso) => (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => setSelectedDate(iso)}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      selectedDate === iso
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border-color bg-bg-main text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {fmtDateLabel(iso)}
                  </button>
                ))}
              </div>
              <input
                type="date"
                min={today}
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-9 rounded-md border border-border-color bg-bg-input px-3 text-sm text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>

            {/* Time slot */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  2. Choose a 20-min slot ({weekdayCodeForIso(selectedDate)})
                </label>
                {slotsForSelectedDay.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setUseCustomSlot((v) => !v)}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    {useCustomSlot ? 'Use listed slots' : 'Request custom time'}
                  </button>
                )}
              </div>

              {!useCustomSlot && slotsForSelectedDay.length > 0 ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {slotsForSelectedDay.map((slot) => {
                    const taken = occupiedSet.has(slot);
                    const active = selectedSlot === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={taken}
                        onClick={() => setSelectedSlot(slot)}
                        className={`rounded-md border px-2.5 py-2 text-left text-xs font-mono transition-colors ${
                          taken
                            ? 'cursor-not-allowed border-border-color bg-bg-main/50 text-text-secondary/50 line-through'
                            : active
                              ? 'border-primary bg-brand text-on-brand'
                              : 'border-border-color bg-bg-main text-text-primary hover:border-primary/50 hover:bg-bg-hover'
                        }`}
                      >
                        {slot}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <input
                  type="text"
                  value={customSlot}
                  onChange={(e) => setCustomSlot(e.target.value)}
                  placeholder="e.g. 2:00 PM - 2:20 PM"
                  className="h-9 w-full rounded-md border border-border-color bg-bg-input px-3 text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              )}
            </div>

            {/* Format */}
            <div>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                3. Meeting format
              </label>
              <div className="flex flex-wrap gap-2">
                {(['in_person', 'zoom', 'external'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setMeetingFormat(fmt)}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                      meetingFormat === fmt
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border-color bg-bg-main text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {FORMAT_LABELS[fmt]}
                  </button>
                ))}
              </div>
            </div>

            {/* Student info */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Your name
                </span>
                <input
                  type="text"
                  required
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Sammy Spartan"
                  className="h-9 w-full rounded-md border border-border-color bg-bg-input px-3 text-sm text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Your email
                </span>
                <input
                  type="email"
                  required
                  value={studentEmail}
                  onChange={(e) => setStudentEmail(e.target.value)}
                  placeholder="sammy@sjsu.edu"
                  className="h-9 w-full rounded-md border border-border-color bg-bg-input px-3 text-sm text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Course (optional)
                </span>
                <input
                  type="text"
                  value={course}
                  onChange={(e) => setCourse(e.target.value)}
                  placeholder="e.g. CMPE 273"
                  className="h-9 w-full rounded-md border border-border-color bg-bg-input px-3 text-sm text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Topic (optional)
                </span>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Project feedback, advising..."
                  className="h-9 w-full rounded-md border border-border-color bg-bg-input px-3 text-sm text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </label>
            </div>

            {error && (
              <p role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5 border-t border-border-color pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-border-color px-4 py-2 text-xs font-medium text-text-secondary hover:bg-bg-hover hover:text-text-primary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 text-xs font-medium text-on-brand hover:bg-brand-hover disabled:opacity-60"
              >
                <CalendarPlus size={14} />
                {submitting ? 'Booking...' : 'Confirm booking'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

interface FacultyHoursPageProps {
  onBack: () => void;
  onOpenMap?: (buildingCode: string) => void;
  user?: any;
}

export default function FacultyHoursPage({ onBack, onOpenMap, user }: FacultyHoursPageProps) {
  const [tab, setTab] = useState<TabId>('directory');
  const [data, setData] = useState<FacultyDirectoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [dayFilter, setDayFilter] = useState<string>('all');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');
  const [bookingTarget, setBookingTarget] = useState<FacultyMember | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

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
  const bookings = data?.my_bookings || [];
  const activeBookingsCount = useMemo(
    () => bookings.filter((b) => b.status === 'confirmed').length,
    [bookings],
  );

  const filteredFaculty = useMemo(() => {
    const q = query.trim().toLowerCase();
    return facultyList.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (dayFilter !== 'all' && !f.days.includes(dayFilter)) return false;
      if (modeFilter === 'walk_in' && f.mode !== 'walk_in' && f.mode !== 'both') return false;
      if (modeFilter === 'appointment' && f.mode !== 'appointment' && f.mode !== 'both') return false;
      if (modeFilter === 'zoom' && f.zoom_links.length === 0 && !f.location_notes.some((n) => n.toLowerCase().includes('zoom'))) {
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
  }, [facultyList, query, categoryFilter, dayFilter, modeFilter]);

  const handleBooked = (booking: FacultyBooking) => {
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        booked_slots: [
          ...prev.booked_slots,
          { faculty_id: booking.faculty_id, date: booking.date, time_slot: booking.time_slot },
        ],
        my_bookings: [...prev.my_bookings, booking],
      };
    });
  };

  const handleCancelBooking = async (bookingId: string) => {
    setCancellingId(bookingId);
    try {
      const { booking } = await cancelFacultyBooking(bookingId);
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          booked_slots: prev.booked_slots.filter(
            (s) =>
              !(
                s.faculty_id === booking.faculty_id &&
                s.date === booking.date &&
                s.time_slot === booking.time_slot
              ),
          ),
          my_bookings: prev.my_bookings.map((b) => (b.id === booking.id ? booking : b)),
        };
      });
    } catch (err: any) {
      setError(err?.message || 'Could not cancel booking.');
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-bg-main text-text-primary">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
        {/* Top bar */}
        <div className="mb-8">
          <button
            type="button"
            onClick={onBack}
            className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
          >
            <ArrowLeft size={14} />
            Back to chat
          </button>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="kicker">
                {data?.term || 'Fall 2026'} · Faculty &amp; Advisory
              </p>
              <h1 className="font-display text-3xl font-bold tracking-tight text-text-primary mt-1">
                Faculty Office Hours
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm text-text-secondary">
                Browse professor and ESSC advisor office hours, reserve a 20-minute slot, and add sessions to your calendar.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {data?.sheet_url && (
                <a
                  href={data.sheet_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                >
                  Source sheet
                  <ArrowUpRight size={13} />
                </a>
              )}
              <button
                type="button"
                onClick={() => loadDirectory(true)}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-bg-hover disabled:opacity-60"
              >
                <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
                {refreshing ? 'Syncing...' : 'Sync sheet'}
              </button>
            </div>
          </div>

          {/* Tabs */}
          <div className="mt-6 flex items-center gap-1 border-b border-border-color">
            <button
              type="button"
              onClick={() => setTab('directory')}
              className={`border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                tab === 'directory'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              Directory
              {facultyList.length > 0 && (
                <span className="ml-2 rounded-full bg-bg-hover px-2 py-0.5 text-[11px] font-mono text-text-secondary">
                  {facultyList.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('bookings')}
              className={`border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                tab === 'bookings'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              My Bookings
              {activeBookingsCount > 0 && (
                <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-mono font-semibold text-primary">
                  {activeBookingsCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {error && (
          <div role="alert" className="mb-6 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
            {error}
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
        ) : tab === 'directory' ? (
          <>
            {/* Search & Filters */}
            <div className="mb-6 space-y-3 rounded-lg border border-border-color bg-bg-surface p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <label className="relative flex-1">
                  <span className="sr-only">Search faculty or advisors</span>
                  <Search
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search by name, advisor, room (e.g. E277), or email..."
                    className="h-9 w-full rounded-md border border-border-color bg-bg-input pl-9 pr-3 text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </label>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['all', 'All'],
                      ['faculty', 'Faculty'],
                      ['advisor', 'Advisors'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setCategoryFilter(id)}
                      className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        categoryFilter === id
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-border-color bg-bg-main text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                    Day:
                  </span>
                  {(['all', ...DAYS] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDayFilter(d)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        dayFilter === d
                          ? 'border-primary bg-brand text-on-brand'
                          : 'border-border-color bg-bg-main text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {d === 'all' ? 'All' : d}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', 'Any format'],
                      ['walk_in', 'Walk-in'],
                      ['appointment', 'Appointment'],
                      ['zoom', 'Has Zoom'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setModeFilter(id)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        modeFilter === id
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-border-color bg-bg-main text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <p className="mb-3 text-xs text-text-secondary">
              Showing <span className="font-semibold text-text-primary">{filteredFaculty.length}</span> of{' '}
              {facultyList.length} entries
              {data?.from_fallback ? ' (using local snapshot)' : ''}
            </p>

            {filteredFaculty.length === 0 ? (
              <div className="rounded-lg border border-border-color bg-bg-surface p-8 text-center">
                <p className="text-sm font-medium text-text-primary">No matching faculty or advisors found.</p>
                <p className="mt-1 text-xs text-text-secondary">
                  Try clearing your search or selecting &ldquo;All&rdquo; days.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {filteredFaculty.map((f) => {
                  const mapCode = f.rooms.map(resolveMapBuildingCode).find(Boolean) || null;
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
                                  {s.time_raw || (f.bookable ? 'See notes / by appointment' : f.sabbatical_note)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Location / Contact */}
                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-text-secondary">
                          {f.rooms.length > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={13} className="text-primary" />
                              <span className="font-medium text-text-primary">{f.rooms.join(', ')}</span>
                              {onOpenMap && mapCode && (
                                <button
                                  type="button"
                                  onClick={() => onOpenMap(mapCode)}
                                  className="ml-1 text-[11px] font-medium text-primary hover:underline"
                                >
                                  (Map)
                                </button>
                              )}
                            </span>
                          )}

                          {f.zoom_links.length > 0 && (
                            <a
                              href={f.zoom_links[0]}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                              <Video size={13} />
                              Zoom link{f.zoom_links.length > 1 ? ` (${f.zoom_links.length})` : ''}
                            </a>
                          )}

                          {f.email && (
                            <a
                              href={`mailto:${f.email}`}
                              className="inline-flex items-center gap-1 hover:text-text-primary"
                            >
                              <Mail size={13} />
                              <span className="truncate max-w-[200px]">{f.email}</span>
                            </a>
                          )}

                          {f.phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone size={12} />
                              {f.phone}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Footer action */}
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border-color pt-3.5">
                        <div className="flex flex-wrap gap-1">
                          {f.days.map((d) => (
                            <span
                              key={d}
                              className="rounded border border-border-color bg-bg-main px-1.5 py-0.5 text-[10px] font-mono text-text-secondary"
                            >
                              {d}
                            </span>
                          ))}
                        </div>

                        <div className="flex items-center gap-2">
                          {f.booking_links.length > 0 && (
                            <a
                              href={f.booking_links[0]}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-border-color bg-bg-main px-2.5 py-1.5 text-xs font-medium text-text-primary hover:bg-bg-hover"
                            >
                              Calendar
                              <ArrowUpRight size={12} />
                            </a>
                          )}

                          <button
                            type="button"
                            disabled={!f.bookable}
                            onClick={() => setBookingTarget(f)}
                            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                              f.bookable
                                ? 'bg-brand text-on-brand hover:bg-brand-hover'
                                : 'cursor-not-allowed border border-border-color bg-bg-main text-text-secondary opacity-60'
                            }`}
                          >
                            <CalendarPlus size={13} />
                            {f.bookable ? 'Book hours' : 'Unavailable'}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          /* My Bookings Tab */
          <div className="space-y-3">
            {bookings.length === 0 ? (
              <div className="rounded-lg border border-border-color bg-bg-surface p-10 text-center">
                <Calendar size={28} className="mx-auto text-text-secondary/60" />
                <p className="mt-3 text-sm font-medium text-text-primary">No office hours booked yet</p>
                <p className="mt-1 text-xs text-text-secondary">
                  Pick any faculty member or advisor in the Directory to reserve a 20-minute slot.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('directory')}
                  className="mt-4 rounded-md bg-brand px-4 py-2 text-xs font-medium text-on-brand hover:bg-brand-hover"
                >
                  Browse Directory
                </button>
              </div>
            ) : (
              bookings.map((b) => {
                const isCancelled = b.status === 'cancelled';
                const mapCode = resolveMapBuildingCode(b.location);
                return (
                  <div
                    key={b.id}
                    className={`flex flex-col justify-between gap-4 rounded-lg border border-border-color bg-bg-surface p-5 sm:flex-row sm:items-center ${
                      isCancelled ? 'opacity-60' : ''
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-bold text-text-primary">
                          {b.faculty_name}
                        </h3>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            isCancelled
                              ? 'bg-danger-soft text-danger'
                              : 'bg-success-soft text-success'
                          }`}
                        >
                          {isCancelled ? 'Cancelled' : 'Confirmed'}
                        </span>
                        <span className="rounded border border-border-color bg-bg-main px-2 py-0.5 text-[11px] text-text-secondary">
                          {FORMAT_LABELS[b.meeting_format]}
                        </span>
                      </div>

                      <p className="text-sm font-mono text-text-primary">
                        {fmtDateLabel(b.date)} · {b.time_slot}
                      </p>

                      <p className="text-xs text-text-secondary">
                        Location:{' '}
                        {b.location.startsWith('http') ? (
                          <a
                            href={b.location}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-primary hover:underline"
                          >
                            {b.location}
                          </a>
                        ) : (
                          <span className="text-text-primary">{b.location}</span>
                        )}
                        {onOpenMap && mapCode && (
                          <button
                            type="button"
                            onClick={() => onOpenMap(mapCode)}
                            className="ml-2 font-medium text-primary hover:underline"
                          >
                            View on map
                          </button>
                        )}
                      </p>

                      {(b.course || b.topic) && (
                        <p className="text-xs text-text-secondary">
                          {[b.course, b.topic].filter(Boolean).join(' — ')}
                        </p>
                      )}
                    </div>

                    {!isCancelled && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            downloadBookingIcs(
                              b.id,
                              `office-hours-${b.faculty_id}-${b.date}.ics`,
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-md border border-border-color bg-bg-main px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-bg-hover"
                        >
                          <CalendarPlus size={13} />
                          .ics
                        </button>
                        {b.faculty_email && (
                          <a
                            href={`mailto:${b.faculty_email}?subject=${encodeURIComponent(
                              `Office Hours${b.course ? ` (${b.course})` : ''} – ${fmtDateLabel(b.date)} ${b.time_slot}`,
                            )}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-border-color bg-bg-main px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-bg-hover"
                          >
                            <Mail size={13} />
                            Email
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={cancellingId === b.id}
                          onClick={() => handleCancelBooking(b.id)}
                          className="rounded-md border border-danger/30 bg-danger-soft px-3 py-1.5 text-xs font-medium text-danger hover:opacity-90 disabled:opacity-60"
                        >
                          {cancellingId === b.id ? 'Cancelling...' : 'Cancel'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {bookingTarget && (
        <BookingModal
          faculty={bookingTarget}
          bookedSlots={data?.booked_slots || []}
          user={user}
          onClose={() => setBookingTarget(null)}
          onBooked={handleBooked}
          onOpenBookingsTab={() => setTab('bookings')}
        />
      )}
    </div>
  );
}
