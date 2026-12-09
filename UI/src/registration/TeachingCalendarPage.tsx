import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import ServiceHeader from '../components/ServiceHeader';
import AsOfBadge from './AsOfBadge';
import FinalExamLookup from './FinalExamLookup';
import { fetchDeadlines, fetchTerms, type DeadlinesPayload, type TermsPayload } from './lib/api';
import { downloadCalendar } from './lib/ical';
import { teachingDates } from './lib/teachingCalendar';
import { deadlineCalendar, deadlineId, SOURCE_NAME } from './lib/watchlist';
import { failureText, fmtLong, Notice, primaryBtn, textLink } from './shared';

function TermCalendar({ term, label }: { term: string; label: string }) {
  const [result, setResult] = useState<DeadlinesPayload | string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchDeadlines(term, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResult(data); })
      .catch(error => { if (!controller.signal.aborted) setResult(failureText(error)); });
    return () => controller.abort();
  }, [term, attempt]);

  const data = typeof result === 'object' ? result : null;
  const dates = data ? teachingDates(data) : [];
  const exportable = dates.filter(date => date.start && date.sources.length);
  return (
    <div className="mt-6 space-y-8">
      <section aria-labelledby="teaching-dates-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-color pb-3">
          <h2 id="teaching-dates-heading" className="font-display text-xl font-semibold">{label} dates</h2>
          {exportable.length > 0 && (
            <button type="button" className={`inline-flex items-center gap-2 ${primaryBtn}`}
              onClick={() => downloadCalendar(deadlineCalendar(exportable), `sjsu-teaching-calendar-${term}.ics`)}>
              <Download size={16} aria-hidden="true" />
              Add to my calendar
            </button>
          )}
        </div>
        <AsOfBadge title="Registrar" snapshot={data?.snapshot ?? null} />
        <AsOfBadge title="Academic calendar" snapshot={data?.academic_snapshot ?? null} />
        {result === null ? <Notice>Loading teaching dates…</Notice>
          : typeof result === 'string' ? <Notice tone="error" action={
            <button type="button" className={textLink} onClick={() => { setResult(null); setAttempt(n => n + 1); }}>Try again</button>
          }>{result}</Notice>
          : dates.length === 0 ? <Notice>Teaching dates are unavailable for {label}.</Notice>
          : (
            <ul className="divide-y divide-border-color border-b border-border-color">
              {dates.map(date => (
                <li key={deadlineId(date)} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-x-5">
                  <p className="text-sm text-text-secondary">{date.dateRaw || fmtLong(date.start) || 'Date to be confirmed'}</p>
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium">{date.label}</p>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                      {date.sources.map(source => (
                        <a key={source.category} href={source.url} target="_blank" rel="noreferrer" className={textLink}>
                          {SOURCE_NAME[source.category]}
                        </a>
                      ))}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
      </section>
      <FinalExamLookup term={term} />
    </div>
  );
}

export default function TeachingCalendarPage({ onBack }: { onBack: () => void }) {
  const [terms, setTerms] = useState<TermsPayload | string | null>(null);
  const [selection, setSelection] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchTerms(controller.signal)
      .then(data => { if (!controller.signal.aborted) setTerms(data); })
      .catch(error => { if (!controller.signal.aborted) setTerms(failureText(error)); });
    return () => controller.abort();
  }, [attempt]);

  const options = terms && typeof terms !== 'string'
    ? [terms.this, terms.next].filter((choice, index, choices) =>
        choice.term && choice.label && (index === 0 || choice.term !== choices[0].term))
    : [];
  const choice = options.find(option => option.term === selection) ?? options[0];
  return (
    <section aria-labelledby="teaching-calendar-heading" className="min-w-0 flex-1 overflow-y-auto bg-bg-main">
      <div className="mx-auto max-w-5xl px-4 py-5 sm:px-8 sm:py-7">
        <ServiceHeader kicker="Faculty & Staff" title="Teaching Calendar" titleId="teaching-calendar-heading"
          onBack={onBack} actions={choice && (
            <label className="flex items-center gap-2 text-sm font-medium">
              Term
              <select value={choice.term ?? ''} onChange={event => setSelection(event.target.value)}
                className="rounded-md border border-border-color bg-bg-surface px-3 py-2">
                {options.map(option => <option key={option.term} value={option.term ?? ''}>{option.label}</option>)}
              </select>
            </label>
          )} />
        {choice?.term && choice.label ? <TermCalendar key={choice.term} term={choice.term} label={choice.label} />
          : (
            <div className="mt-6">
              {typeof terms === 'string' ? <Notice tone="error" action={
                <button type="button" className={textLink} onClick={() => { setTerms(null); setAttempt(n => n + 1); }}>Try again</button>
              }>{terms}</Notice>
              : <Notice>{terms ? 'Term dates are unavailable.' : 'Loading terms…'}</Notice>}
            </div>
          )}
      </div>
    </section>
  );
}
