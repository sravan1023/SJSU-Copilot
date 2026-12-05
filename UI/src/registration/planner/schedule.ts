import type { ClassSection } from '../lib/api.ts';

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_CODES = 'MTWRFSU';
export type PlanId = 'A' | 'B';
export type Plans = { active: PlanId; preferred: PlanId; A: ClassSection[]; B: ClassSection[] };
export const emptyPlans = (): Plans => ({ active: 'A', preferred: 'A', A: [], B: [] });

export function meetingsOf(section: ClassSection) {
  return section.meetings?.length ? section.meetings : [{
    days: section.days ?? 'TBA', start_time: section.start_time, end_time: section.end_time, location: section.location,
  }];
}

function minutes(time: string | null) {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(time)) return NaN;
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function clock(min: number) {
  const h = Math.floor(min / 60);
  return `${h % 12 || 12}:${String(min % 60).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`;
}

export type Slot = { section: ClassSection; index: number; day: number; start: number; end: number; room: string | null };
export function schedule(sections: ClassSection[]) {
  const slots: Slot[] = [];
  const pending: { section: ClassSection; index: number }[] = [];
  for (const section of sections) {
    meetingsOf(section).forEach((m, index) => {
      const days = m.days?.replace(/\s/g, '').toUpperCase() ?? '';
      const start = minutes(m.start_time), end = minutes(m.end_time);
      if (!/^[MTWRFSU]+$/.test(days) || !(end > start)) {
        pending.push({ section, index });
        return;
      }
      for (const code of new Set(days)) slots.push({ section, index, day: DAY_CODES.indexOf(code), start, end, room: m.location });
    });
  }
  slots.sort((a, b) => a.day - b.day || a.start - b.start || a.end - b.end);
  return { slots, pending };
}

const DAY_MS = 86400000;
function epoch(iso: string | null) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return NaN;
  return Date.parse(iso + 'T00:00:00Z');
}
function firstMeeting(start: number, day: number) {
  const weekday = (new Date(start).getUTCDay() + 6) % 7;
  return start + (day - weekday + 7) % 7 * DAY_MS;
}

export function conflicts(slots: Slot[]) {
  const out: { a: Slot; b: Slot; start: number; end: number; uncertain: boolean }[] = [];
  for (let i = 0; i < slots.length; i++) {
    const a = slots[i];
    for (const b of slots.slice(i + 1)) {
      if (b.day !== a.day || b.start >= a.end) break;
      if (a.section.class_number === b.section.class_number) continue;
      const starts = [epoch(a.section.start_date), epoch(b.section.start_date)];
      const ends = [epoch(a.section.end_date), epoch(b.section.end_date)];
      const first = Math.max(...starts.filter(Number.isFinite)), last = Math.min(...ends.filter(Number.isFinite));
      if (Number.isFinite(first) && firstMeeting(first, a.day) > last) continue;
      out.push({ a, b, start: b.start, end: Math.min(a.end, b.end), uncertain: [...starts, ...ends].some(Number.isNaN) });
    }
  }
  return out;
}

export function weeklyStats(slots: Slot[]) {
  const campus = new Set<number>();
  let gaps = 0;
  for (let day = 0; day < 7; day++) {
    let end = 0;
    for (const s of slots.filter(s => s.day === day)) {
      if (s.section.mode !== 'Fully Online' && s.room && !/online|hybrid|tba|zoom|virtual/i.test(s.room)) campus.add(day);
      if (end && s.start > end) gaps += s.start - end;
      end = Math.max(end, s.end);
    }
  }
  return { campus: campus.size, gaps };
}

const escapeIcs = (s: string) => s.replaceAll('\\', '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, c => '\\' + c);
function fold(line: string) {
  const encoder = new TextEncoder();
  let output = '', length = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (length + bytes > 75) { output += '\r\n '; length = 1; }
    output += char;
    length += bytes;
  }
  return output;
}
export function calendar(sections: ClassSection[], term: string, plan: PlanId, now = new Date()) {
  const { slots, pending } = schedule(sections);
  const skipped = new Set(pending.map(p => p.section.class_number));
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SJSU Copilot//Schedule Planner//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VTIMEZONE','TZID:America/Los_Angeles',
    'BEGIN:DAYLIGHT','DTSTART:20070311T020000','RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU','TZOFFSETFROM:-0800','TZOFFSETTO:-0700','END:DAYLIGHT',
    'BEGIN:STANDARD','DTSTART:20071104T020000','RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU','TZOFFSETFROM:-0700','TZOFFSETTO:-0800','END:STANDARD','END:VTIMEZONE'];
  let count = 0;
  for (const s of slots) {
    const first = firstMeeting(epoch(s.section.start_date), s.day), last = epoch(s.section.end_date);
    if (!Number.isFinite(first) || !Number.isFinite(last) || first > last) { skipped.add(s.section.class_number); continue; }
    const date = new Date(first).toISOString().slice(0, 10).replaceAll('-', '');
    const local = (m: number) => date + 'T' + String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0') + '00';
    lines.push('BEGIN:VEVENT', `UID:${term}-${plan}-${s.section.class_number}-${s.index}-${s.day}@sjsu-copilot`,
      'DTSTAMP:' + stamp, 'DTSTART;TZID=America/Los_Angeles:' + local(s.start), 'DTEND;TZID=America/Los_Angeles:' + local(s.end),
      'RRULE:FREQ=WEEKLY;COUNT=' + (1 + Math.floor((last - first) / (7 * DAY_MS))),
      'SUMMARY:' + escapeIcs(s.section.course_key + ' · ' + (s.section.title ?? s.section.class_number)),
      'LOCATION:' + escapeIcs(s.room ?? ''), 'END:VEVENT');
    count++;
  }
  return { text: [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n', skipped: [...skipped], count };
}
