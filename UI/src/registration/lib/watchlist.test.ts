import test from 'node:test';
import assert from 'node:assert/strict';
import { deadlineCalendar, deadlineId, readDates, type WatchedDate } from './watchlist.ts';

const date: WatchedDate = {
  term: 'fall-2026', termLabel: 'Fall 2026', label: 'Winter recess, campus closed',
  start: '2026-12-31', end: '2027-01-03', dateRaw: 'Dec 31 – Jan 3',
  sources: [{ category: 'registrar', url: 'https://www.sjsu.edu/registrar/calendar/fall-2026.php' }],
};
test('all-day export preserves the inclusive final day across years, source and term', () => {
  const result = deadlineCalendar([date]).replaceAll('\r\n ', '');
  assert.match(result, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270104/);
  assert.ok(result.includes('URL:' + date.sources[0].url));
  assert.ok(result.includes('DESCRIPTION:Fall 2026\\n'));
  assert.ok(result.includes('SUMMARY:Winter recess\\, campus closed'));
  assert.ok(deadlineCalendar([{...date, start: null}]).includes('END:VCALENDAR'));
  assert.ok(!deadlineCalendar([{...date, start: null}]).includes('BEGIN:VEVENT'));
});
test('repeated exports use the same UID, distinct terms use different UIDs', () => {
  const single = {...date, end: null};
  const uid = (d: WatchedDate, now: Date) => deadlineCalendar([d],now).replaceAll('\r\n ', '').match(/^UID:(.+)$/m)?.[1];
  assert.equal(uid(single,new Date(0)), uid(single,new Date(10000)));
  assert.notEqual(uid(single,new Date()),uid({...single,term:'spring-2027'},new Date()));
  assert.match(deadlineCalendar([single]), /DTEND;VALUE=DATE:20270101/);
});
test('saved dates are scoped to the owner and malformed records do not hide healthy ones', () => {
  const prefix = 'sjsu-deadline-v1:user:';
  const entries = new Map([[prefix + deadlineId(date),JSON.stringify(date)], [prefix + 'broken','{'],
    ['sjsu-deadline-v1:other:' + deadlineId(date),JSON.stringify(date)]]);
  const storage = { length: entries.size, key: (i: number) => [...entries.keys()][i], getItem: (k:string) => entries.get(k) } as Storage;
  assert.deepEqual(readDates(storage,prefix),[date]);
});
