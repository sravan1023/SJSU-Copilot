import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClassSection, Meeting } from '../lib/api.ts';
import { schedule, conflicts, calendar, weeklyStats } from './schedule.ts';

const section = (n: number, changes: Partial<ClassSection> = {}) => ({
  class_number: n, course_key: 'AE ' + n, section: '01', title: 'Dynamics', mode: 'In Person',
  days: 'T', start_time: '11:00', end_time: '12:00', location: 'ENG189', meetings: [],
  start_date: '2026-08-19', end_date: '2026-12-07', ...changes,
}) as ClassSection;
const lab: Meeting = { days: 'R', start_time: '13:00', end_time: '14:00', location: 'ENG101' };
const first: Meeting = { days: 'T', start_time: '11:00', end_time: '12:00', location: 'ENG189' };

test('each meeting carries its weekday, time and room into the conflict check', () => {
  const a = section(1, { meetings: [first, lab] });
  const b = section(2, { days: 'TR', start_time: '13:30:00', end_time: '14:45:00' });
  const result = conflicts(schedule([a, b]).slots);
  assert.equal(result.length, 1);
  assert.deepEqual([result[0].a.room, result[0].a.day, result[0].start, result[0].end], ['ENG101', 3, 810, 840]);
});

test('back-to-back classes and sections without a shared meeting date do not conflict', () => {
  const a = section(1);
  for (const b of [section(2, { start_time: '12:00', end_time: '13:15' }),
    section(2, { start_date: '2026-12-07', end_date: '2026-12-18' }),
    section(2, { start_date: '2027-01-01', end_date: '2027-03-01' })]) {
    assert.equal(conflicts(schedule([a,b]).slots).length, 0);
  }
  assert.equal(conflicts(schedule([a,section(2,{ start_date: null })]).slots)[0].uncertain, true);
});

test('unpublished times stay pending, including one missing meeting in an otherwise timed course', () => {
  const a = section(1, { meetings: [first, { ...lab, days: 'TBA', start_time: null }] });
  assert.equal(schedule([a]).pending.length, 1);
  const file = calendar([a,section(2,{end_date:null})],'fall-2026','B');
  assert.equal(file.count,1);
  assert.deepEqual(file.skipped,[1,2]);
});

test('calendar events start on the right day and stop within the section dates across DST', () => {
  const file = calendar([section(1, { days:'TR', title:'Water, Energy; Systems' })], 'fall-2026', 'A', new Date('2026-08-01T12:00:00Z'));
  assert.match(file.text,/America\/Los_Angeles:20260825T110000/);
  assert.match(file.text,/America\/Los_Angeles:20260820T110000/);
  assert.deepEqual([...file.text.matchAll(/FREQ=WEEKLY;COUNT=(\d+)/g)].map(m=>+m[1]),[15,16]);
  assert.ok(file.text.includes('Water\\, Energy\\; Systems'));
  assert.ok(file.text.endsWith('END:VCALENDAR\r\n'));
});

test('known campus days and weekly gaps use merged meeting intervals', () => {
  const slots = schedule([section(1),section(2,{start_time:'11:30',end_time:'12:30'}),
    section(3,{start_time:'13:00',end_time:'14:00'}),section(4,{days:'R',mode:'Fully Online',location:'ONLINE'})]).slots;
  assert.deepEqual(weeklyStats(slots),{campus:1,gaps:30});
});
