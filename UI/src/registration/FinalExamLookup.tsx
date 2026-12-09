import { useEffect, useRef, useState, type FormEvent } from 'react';
import AsOfBadge from './AsOfBadge';
import { fetchFinalExam, type ExamSlot, type FinalExamPayload } from './lib/api';
import { failureText, fmtLong, fmtTimeRange, Notice, primaryBtn } from './shared';

function slotText(slot: ExamSlot) {
  return [slot.date && fmtLong(slot.date), fmtTimeRange(slot.start, slot.end)].filter(Boolean).join(' · ');
}

export default function FinalExamLookup({ term }: { term: string }) {
  const [number, setNumber] = useState('');
  const [result, setResult] = useState<FinalExamPayload | string | null>(null);
  const [loading, setLoading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setResult(null);
    try {
      const exam = await fetchFinalExam(term, number.trim(), controller.signal);
      if (!controller.signal.aborted) setResult(exam);
    } catch (error) {
      if (!controller.signal.aborted) setResult(failureText(error));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  const data = typeof result === 'object' ? result : null;
  const exam = data?.exam;
  return (
    <section aria-labelledby="final-exam-heading">
      <h2 id="final-exam-heading" className="font-display text-xl font-semibold">Final exam lookup</h2>
      <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={search}>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Class number
          <input required inputMode="numeric" pattern="[1-9][0-9]{3,5}" maxLength={6} value={number}
            onChange={event => setNumber(event.target.value)} className="w-40 rounded-md border border-border-color bg-bg-surface px-3 py-2"
            placeholder="e.g. 41234" />
        </label>
        <button type="submit" className={primaryBtn} disabled={loading}>Find final exam</button>
      </form>
      <div className="mt-3">
        {loading && <Notice>Looking up the final exam…</Notice>}
        {typeof result === 'string' && <Notice tone="error">{result}</Notice>}
        {data?.status === 'not_found' && <Notice>No class with that number was found in this term’s schedule.</Notice>}
        {data?.status === 'not_loaded' && <Notice>Final exam lookup is unavailable for this term.</Notice>}
        {exam && (
          <div role="status" className="space-y-1 border-l-2 border-border-color bg-bg-surface px-4 py-3 text-sm">
            {data?.section && <p className="font-semibold">{data.section.course_key}{data.section.section && ` · Section ${data.section.section}`}</p>}
            {exam.slot && <p className="font-semibold">{slotText(exam.slot)}</p>}
            <p>{exam.why}</p>
            {exam.periods?.length ? (
              <ul aria-label="Available exam periods" className="list-inside list-disc">
                {exam.periods.map(slot => <li key={slotText(slot)}>{slotText(slot)}</li>)}
              </ul>
            ) : null}
            {exam.status === 'cant_compute' && exam.makeup && <p>Published make-up slot: {slotText(exam.makeup)}</p>}
          </div>
        )}
        <AsOfBadge title="Final exam schedule" snapshot={data?.exam_snapshot ?? null} />
      </div>
    </section>
  );
}
