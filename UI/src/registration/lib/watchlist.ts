import { escapeIcs, fold } from './ical.ts';
import type { DeadlineEvent, DeadlinesPayload } from './api.ts';

type Category = DeadlineEvent['category'];
export const SOURCE_NAME: Record<Category, string> = { registrar: 'Registrar', academic: 'Academic calendar' };
export interface WatchedDate {
  term: string;
  termLabel: string;
  label: string;
  start: string | null;
  end: string | null;
  dateRaw: string;
  sources: { category: Category; url: string }[];
}
export function deadlineId(item: WatchedDate) {
  return JSON.stringify([item.term, item.label, item.start ?? item.dateRaw, item.end]);
}
function official(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && (url.hostname === 'sjsu.edu' || url.hostname.endsWith('.sjsu.edu'));
  } catch { return false; }
}
export function watchable(row: Pick<WatchedDate, 'label'|'start'|'end'|'dateRaw'> & { sources: Category[] }, data: DeadlinesPayload): WatchedDate {
  const sources = row.sources.flatMap(category => {
    const url = (category === 'registrar' ? data.snapshot : data.academic_snapshot)?.source_url;
    return official(url) ? [{category, url}] : [];
  });
  return { term: data.term, termLabel: data.label, label: row.label, start: row.start, end: row.end, dateRaw: row.dateRaw, sources };
}
function validDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().startsWith(s);
}
export function readDates(storage: Storage, prefix: string): WatchedDate[] {
  const dates: WatchedDate[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      const d = JSON.parse(storage.getItem(key) ?? 'null');
      if (d && [d.term, d.termLabel, d.label, d.dateRaw].every(v => typeof v === 'string') &&
          [d.start, d.end].every(v => v === null || validDate(v)) && Array.isArray(d.sources) && d.sources.length &&
          d.sources.every((s: WatchedDate['sources'][number]) => s && Object.hasOwn(SOURCE_NAME, s.category) && official(s.url)) &&
          key === prefix + deadlineId(d)) dates.push(d);
    } catch { /* Ignore a malformed entry while keeping the remaining dates available. */ }
  }
  return dates;
}

// The API returns the outer bounds of a published cell. Preserve gaps in entries
// such as "December 9-11, 14-15" when creating calendar events.
function periods(item: WatchedDate): [string, string][] {
  const { start, end, dateRaw } = item;
  if (!validDate(start)) return [];
  if (!end || end === start) return [[start, start]];
  if (!validDate(end) || end < start) return [];
  if (start.slice(0,7) === end.slice(0,7)) {
    const split = /^[a-z]+\.?\s+(\d{1,2}(?:\s*[-–—]\s*\d{1,2})?(?:\s*,\s*\d{1,2}(?:\s*[-–—]\s*\d{1,2})?)+)\s*\*?$/i.exec(dateRaw.trim());
    if (split) {
      const iso = (d: string) => start.slice(0,8) + d.trim().padStart(2,'0');
      const ranges = split[1].split(',').map((part): [string,string] => {
        const [a,b = a] = part.split(/[-–—]/);
        return [iso(a),iso(b)];
      });
      if (ranges[0][0] === start && ranges.at(-1)?.[1] === end && ranges.every(([a,b]) => validDate(a) && validDate(b) && start <= a && a <= b && b <= end)) return ranges;
    }
  }
  if (item.sources.some(s => s.category === 'registrar') && !/[-–—]/.test(dateRaw)) return [[start,start],[end,end]];
  return [[start,end]];
}
export function deadlineCalendar(items: WatchedDate[], now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//SJSU Student Support//Deadline Watchlist//EN','CALSCALE:GREGORIAN'];
  for (const item of items) {
    const sources = item.sources.map(s => SOURCE_NAME[s.category] + ': ' + s.url);
    for (const [first,last] of periods(item)) {
      const after = new Date(last + 'T00:00:00Z');
      after.setUTCDate(after.getUTCDate() + 1);
      lines.push('BEGIN:VEVENT', 'UID:' + encodeURIComponent(deadlineId(item)) + '-' + first + '@sjsu-copilot',
        'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + first.replaceAll('-',''),
        'DTEND;VALUE=DATE:' + after.toISOString().slice(0,10).replaceAll('-',''),
        'SUMMARY:' + escapeIcs(item.label), 'DESCRIPTION:' + escapeIcs([item.termLabel, item.dateRaw, ...sources].join('\n')),
        'URL:' + item.sources[0].url, 'TRANSP:TRANSPARENT', 'END:VEVENT');
    }
  }
  return [...lines,'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
