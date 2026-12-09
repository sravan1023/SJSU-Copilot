import type { DeadlineEvent, DeadlinesPayload } from './api.ts';
import { watchable } from './watchlist.ts';

const TEACHING_EVENTS = new Set([
  'census_date',
  'instructor_drops_last',
  'instruction_first_day',
  'instruction_last_day',
  'study_day',
  'finals_period',
  'make_up_day',
  'non_instructional_day',
  'grade_posting_opens',
  'grades_due',
  'final_grade_submission_deadline',
  'grades_finalized',
]);

const isHoliday = (key: string) => key.startsWith('holiday_');

function teachingBoundary(events: DeadlineEvent[], key: string) {
  const dated = events.filter(event => event.start_date && event.event_keys.includes(key));
  return (dated.find(event => event.category === 'registrar') ?? dated[0])?.start_date ?? null;
}

export function teachingDates(data: DeadlinesPayload) {
  const firstInstructionDay = teachingBoundary(data.events, 'instruction_first_day');
  const gradesFinalized = teachingBoundary(data.events, 'grades_finalized');
  const rows: { key: string; event: DeadlineEvent; sources: DeadlineEvent['category'][] }[] = [];
  for (const event of data.events) {
    const key = event.event_keys.find(key => TEACHING_EVENTS.has(key) || isHoliday(key));
    if (!key) continue;

    // Registrar calendars can list holidays outside the teaching term.
    if (event.event_keys.some(isHoliday)) {
      const { start_date: start, end_date: end } = event;
      if (!firstInstructionDay || !gradesFinalized || !start ||
          start < firstInstructionDay || (end ?? start) > gradesFinalized) continue;
    }

    // Keep separate dates when sources disagree. The academic finals listing
    // is more precise and can exclude the separately published make-up day.
    const twin = event.start_date && rows.find(row =>
      row.key === key && row.event.start_date === event.start_date
      && !row.sources.includes(event.category)
      && (key === 'finals_period' || row.event.end_date === event.end_date),
    );
    if (!twin) {
      rows.push({ key, event, sources: [event.category] });
      continue;
    }
    if (key === 'finals_period' && event.category === 'academic') {
      twin.event = event;
      twin.sources = ['academic'];
    } else if (key !== 'finals_period') {
      twin.sources.push(event.category);
      if (event.category === 'registrar') twin.event = event;
    }
  }
  return rows
    .sort((a, b) => (a.event.start_date ?? '9999').localeCompare(b.event.start_date ?? '9999'))
    .map(({ event, sources }) => watchable({
      label: event.label_raw,
      dateRaw: event.date_raw,
      start: event.start_date,
      end: event.end_date,
      sources,
    }, data));
}
