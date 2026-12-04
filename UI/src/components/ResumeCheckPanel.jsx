import { AlertTriangle, ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';

/**
 * ATS-style resume check panel, in this app's visual language.
 * Pure presentational: scoring lives in resumeCheck.js and recomputes
 * live from the resume content.
 */
const BAND_STYLES = {
  Strong: { ring: '#1F9D55', chip: 'bg-success-soft text-success' },
  Solid: { ring: '#2F80ED', chip: 'bg-primary-soft/40 text-primary' },
  'Needs work': { ring: '#C2700E', chip: 'bg-sjsu-gold/15 text-sjsu-gold' },
  'Not scored yet': { ring: '#9AA3B2', chip: 'bg-bg-hover text-text-secondary' },
};

function ScoreRing({ score, band, hint }) {
  const style = BAND_STYLES[band] || BAND_STYLES['Not scored yet'];
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score));
  return (
    <div className="flex shrink-0 items-center gap-4">
      <div
        className="relative h-24 w-24 shrink-0 rounded-full"
        role="img"
        aria-label={score === null ? 'No score yet' : `Resume score ${score} out of 100`}
        style={{ background: `conic-gradient(${style.ring} ${pct}%, var(--color-bg-hover) ${pct}%)` }}
      >
        <div
          className="absolute inset-[7px] flex flex-col items-center justify-center rounded-full"
          style={{ background: 'var(--color-bg-surface)' }}
        >
          <span className="font-display text-[26px] font-semibold leading-none text-text-primary">
            {score === null ? '–' : score}
          </span>
          <span className="mt-0.5 text-[10px] font-medium text-text-secondary">/ 100</span>
        </div>
      </div>
      <div className="min-w-0">
        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${style.chip}`}>
          {band}
        </span>
        <p className="mt-1.5 max-w-sm text-[12px] leading-relaxed text-text-secondary">
          {hint}
        </p>
      </div>
    </div>
  );
}

function Finding({ finding, onFix }) {
  const must = finding.level === 'must';
  return (
    <li className="flex items-start gap-2.5 rounded-lg border border-border-color bg-bg-main px-3 py-2.5">
      {must ? (
        <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-danger" />
      ) : (
        <Sparkles size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-semibold text-text-primary">
          {finding.title}
          <span
            className={`ml-2 inline-flex items-center rounded-full px-1.5 py-px align-middle text-[9px] font-bold uppercase tracking-wide ${
              must ? 'bg-danger-soft text-danger' : 'bg-bg-hover text-text-secondary'
            }`}
          >
            {must ? 'Must fix' : 'Tip'}
          </span>
        </p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-text-secondary">{finding.detail}</p>
      </div>
      <button
        type="button"
        onClick={onFix}
        className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-1 text-[11px] font-medium text-primary hover:bg-primary-soft/40"
      >
        Fix <ArrowRight size={11} aria-hidden="true" />
      </button>
    </li>
  );
}

export default function ResumeCheckPanel({ report, onFix }) {
  const { score, band, mustFix, tips, categories, words } = report;
  return (
    <div className="space-y-4 pb-2">
      <section className="rounded-2xl border border-border-color bg-bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <ScoreRing score={score} band={band.label} hint={band.hint} />
          <dl className="flex shrink-0 gap-6 text-center">
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
                Must fix
              </dt>
              <dd className="mt-0.5 font-display text-[22px] font-semibold text-text-primary">
                {mustFix}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
                Tips
              </dt>
              <dd className="mt-0.5 font-display text-[22px] font-semibold text-text-primary">
                {tips}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
                Words
              </dt>
              <dd className="mt-0.5 font-display text-[22px] font-semibold text-text-primary">
                {words}
              </dd>
            </div>
          </dl>
        </div>
        <p className="mt-3 border-t border-border-color pt-3 text-[11px] leading-relaxed text-text-secondary">
          Scored like applicant software reads it: contact info, sections, bullet
          impact, dates, polish and length. It updates as you edit — nothing
          leaves your browser.
        </p>
      </section>

      {categories.map((category) => (
        <section
          key={category.id}
          className="rounded-2xl border border-border-color bg-bg-surface p-5"
        >
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-display text-[16px] font-semibold tracking-tight text-text-primary">
              {category.title}
            </h3>
            <p className="shrink-0 text-[11px] font-medium text-text-secondary">
              {category.earned}/{category.points}
            </p>
          </div>
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-bg-hover"
            role="img"
            aria-label={`${category.title}: ${category.earned} of ${category.points} points`}
          >
            <div
              className="h-full rounded-full bg-brand transition-all"
              style={{ width: `${category.points ? (100 * category.earned) / category.points : 0}%` }}
            />
          </div>
          {category.findings.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {category.findings.map((finding, index) => (
                <Finding
                  key={`${finding.title}-${index}`}
                  finding={finding}
                  onFix={onFix}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-3 flex items-center gap-1.5 text-[12px] text-success">
              <CheckCircle2 size={14} aria-hidden="true" />
              All checks pass here.
            </p>
          )}
        </section>
      ))}
    </div>
  );
}
