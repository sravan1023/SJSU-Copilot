import { useState } from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { MarkdownContent } from './MainChat';
import { DEFAULT_BEHAVIOR } from '../services/behaviorService';
import PreferenceSelect from './PreferenceSelect';

// Personalization: the controls on the left, and on the right one sample answer
// that rewrites itself from all four settings at once, set exactly as a real
// answer is set in the chat.

const STYLE_OPTIONS = [
  {
    field: 'response_tone',
    label: 'Tone',
    options: [
      { value: 'professional', label: 'Professional' },
      { value: 'friendly', label: 'Friendly' },
      { value: 'casual', label: 'Casual' },
      { value: 'academic', label: 'Academic' },
    ],
  },
  {
    field: 'response_length',
    label: 'Length',
    options: [
      { value: 'concise', label: 'Short' },
      { value: 'balanced', label: 'Medium' },
      { value: 'detailed', label: 'Long' },
    ],
  },
  {
    field: 'response_format',
    label: 'Format',
    options: [
      { value: 'plain', label: 'Plain' },
      { value: 'markdown', label: 'Rich' },
      { value: 'bullet-heavy', label: 'Steps' },
    ],
  },
  {
    field: 'emoji_usage',
    label: 'Emoji',
    options: [
      { value: 'none', label: 'None' },
      { value: 'occasional', label: 'Some' },
      { value: 'frequent', label: 'Lots' },
    ],
  },
];

// ── The sample answer ─────────────────────────────────────────────────────

const QUESTION = 'How do I find out when I can register?';

const OPENERS = {
  professional: 'Your enrollment appointment is listed in MySJSU.',
  friendly: 'Good question! Your registration time is waiting for you in MySJSU.',
  casual: "Easy one, it's in MySJSU.",
  academic: 'Each student is assigned an enrollment appointment, which is recorded in MySJSU.',
};

// [plain, rich]
const STEPS = [
  ['sign in to MySJSU', 'sign in to [MySJSU](https://my.sjsu.edu)'],
  ['open Student Center', 'open **Student Center**'],
  ['look under Enrollment Dates', 'look under **Enrollment Dates**'],
  ['note the date and time of your appointment', 'note the **date and time** of your appointment'],
];
const HOLDS = ['clear any holds first, or enrollment will be blocked', 'clear any **holds** first, or enrollment will be blocked'];

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const series = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`);

function sampleAnswer({ response_tone: tone, response_length: length, response_format: format, emoji_usage: emoji }) {
  const rich = format !== 'plain';
  const pick = (pair) => pair[rich ? 1 : 0];
  const steps = STEPS.slice(0, length === 'concise' ? 3 : 4).map(pick);
  const withHolds = length === 'detailed';
  const some = emoji === 'occasional' || emoji === 'frequent';
  const lots = emoji === 'frequent';

  const opener = `${OPENERS[tone] || OPENERS.friendly}${some ? ' 📅' : ''}`;

  if (format === 'bullet-heavy') {
    const list = steps.map((s, i) => `${i + 1}. ${cap(s)}${lots && i === steps.length - 1 ? ' ✅' : ''}`).join('\n');
    const holds = withHolds ? `\n\n**Before your appointment:** ${HOLDS[1]}.${lots ? ' ⚠️' : ''}` : '';
    return `${opener}\n\n${list}${holds}`;
  }

  const body = `${cap(series(steps))}.${lots ? ' 👍' : ''}`;
  const holds = withHolds ? ` ${cap(pick(HOLDS))}.${lots ? ' ⚠️' : ''}` : '';
  return length === 'concise' ? `${opener} ${body}` : `${opener}\n\n${body}${holds}`;
}

// ── Controls ──────────────────────────────────────────────────────────────

function Segmented({ label, value, options, onChange, disabled, autoLabel, autoTitle }) {
  const seg = (on) =>
    `rounded px-3 py-1.5 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
      on ? 'bg-brand text-on-brand' : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
    }`;
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-md border border-border-color p-0.5">
      <button type="button" role="radio" aria-checked={value == null} disabled={disabled} onClick={() => onChange(null)} title={autoTitle} className={`${seg(value == null)} italic`}>
        {autoLabel}
      </button>
      <span aria-hidden="true" className="mx-0.5 my-1.5 w-px bg-border-color" />
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} disabled={disabled} onClick={() => onChange(o.value)} className={seg(value === o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const FOCUS = [
  { id: 'balanced', label: 'Balanced', desc: 'Accuracy first, then getting it done', stack: ['safety', 'accuracy', 'task_completion', 'clarity', 'speed', 'warmth', 'creativity', 'personalization'] },
  { id: 'accuracy', label: 'Accuracy', desc: 'Sources and correctness over speed', stack: ['safety', 'accuracy', 'clarity', 'task_completion', 'speed', 'warmth', 'creativity', 'personalization'] },
  { id: 'speed', label: 'Speed', desc: 'Direct answers, no preamble', stack: ['safety', 'speed', 'task_completion', 'accuracy', 'clarity', 'warmth', 'creativity', 'personalization'] },
  { id: 'warmth', label: 'Support', desc: 'A gentler voice for stressful topics', stack: ['safety', 'warmth', 'accuracy', 'clarity', 'task_completion', 'speed', 'personalization', 'creativity'] },
  { id: 'safety', label: 'Caution', desc: 'Conservative advice, more caveats', stack: ['safety', 'accuracy', 'clarity', 'warmth', 'task_completion', 'speed', 'creativity', 'personalization'] },
];

function focusOf(stack) {
  if (!Array.isArray(stack) || stack.length === 0) return 'balanced';
  const head = stack.slice(0, 3).join(',');
  return FOCUS.find((f) => f.stack.slice(0, 3).join(',') === head)?.id ?? 'custom';
}

/**
 * overrides - the fields the user has set (a missing field is Auto)
 * onUpdate  - (updates) => Promise, writes values
 * onClear   - (fields) => Promise, returns fields to Auto
 */
export default function BehaviorSettings({
  overrides,
  onUpdate,
  onClear,
  stacked = false,
  children,
  autoLabel = 'Auto',
  autoTitle = 'Adapts to each conversation',
}) {
  const [busy, setBusy] = useState(null);
  const [pendingStyle, setPendingStyle] = useState(null);
  const set = overrides || {};
  const styleFields = STYLE_OPTIONS.map((o) => o.field);
  const anySet = styleFields.some((f) => set[f] != null);
  const focus = focusOf(set.priority_stack);

  const run = async (key, fn) => {
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  const choose = (field, value) => {
    if ((set[field] ?? null) === value) return;
    run(field, () => (value == null ? onClear([field]) : onUpdate({ [field]: value })));
  };

  // Auto fields read as the defaults in the sample.
  const shown = { ...DEFAULT_BEHAVIOR, ...set };

  if (!stacked) {
    const storedOrder = Array.isArray(set.priority_stack) ? set.priority_stack.join(',') : null;
    const priority = FOCUS.find(option => option.stack.join(',') === storedOrder) ?? FOCUS.find(option => option.id === focus);
    const style = { ...set, ...pendingStyle };
    const sample = Object.fromEntries(styleFields.map(field => [field, style[field] ?? DEFAULT_BEHAVIOR[field]]));

    const applyStyle = async (changes, save) => {
      if (busy) return;
      setPendingStyle(changes);
      try {
        await run('style', save);
      } finally {
        setPendingStyle(null);
      }
    };
    const changeStyle = (field, value) => {
      if ((set[field] ?? null) === value) return;
      return applyStyle({ [field]: value }, () => value == null ? onClear([field]) : onUpdate({ [field]: value }));
    };

    return (
      <div className="personalization-layout">
        <section className="settings-card response-style-card" aria-labelledby="response-style-title">
          <header className="response-style-heading">
            <h3 id="response-style-title" className="settings-card-title">Response style</h3>
            {anySet && <button className="preferences-reset me-4 md:me-5" type="button" disabled={!!busy} onClick={() =>
              applyStyle(Object.fromEntries(styleFields.map(field => [field, null])), () => onClear(styleFields))}>
              <RotateCcw size={13} aria-hidden="true" /> Reset to Auto
            </button>}
          </header>
          {STYLE_OPTIONS.map(({ field, label, options }) => (
            <PreferenceSelect key={field} id={`style-${field}`} label={label} value={style[field] ?? ''}
              description={field === 'response_tone' ? 'Auto adapts to each conversation.' : undefined}
              disabled={!!busy} onChange={value => changeStyle(field, value || null)}>
              <option value="">Auto</option>
              {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </PreferenceSelect>
          ))}
          <details className="response-preview">
            <summary className="settings-row preference-row">
              Answer preview
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <div className="settings-row" id="personalization-sample">
              <p className="preview-question">{QUESTION}</p>
              <div className="preview-answer prose-answer">
                <MarkdownContent text={sampleAnswer(sample)} />
              </div>
            </div>
          </details>
        </section>
        <section className="settings-card" aria-labelledby="chat-settings-title">
          <h3 id="chat-settings-title" className="settings-card-title">Chat preferences</h3>
          <div className="chat-preference-list">
            {children}
            <PreferenceSelect id="response-priority" label="When goals conflict" value={priority?.id ?? 'custom'} disabled={!!busy}
              description={priority?.desc} onChange={value => {
                const next = FOCUS.find(item => item.id === value);
                if (next) run(value, () => onUpdate({ priority_stack: next.stack }));
              }}>
              {!priority && <option value="custom" disabled>Custom order</option>}
              {FOCUS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </PreferenceSelect>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <div className="answer-style-controls min-w-0">
        <section className="answer-style-options">
        <div className="flex items-baseline justify-between border-b-[1.5px] border-rule pb-2">
          <h3 className="kicker">How answers read</h3>
          {anySet && (
            <button type="button" onClick={() => run('all', () => onClear(styleFields))} className="text-[13px] font-medium text-primary hover:underline">
              Set all to {autoLabel}
            </button>
          )}
        </div>
        {STYLE_OPTIONS.map(({ field, label, options }) => (
          <div key={field} className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border-color py-4 transition-opacity ${busy === field || busy === 'all' ? 'opacity-60' : ''}`}>
            <span className="font-display text-lg font-semibold">{label}</span>
            <Segmented label={label} value={set[field] ?? null} options={options} onChange={(v) => choose(field, v)} disabled={!!busy} autoLabel={autoLabel} autoTitle={autoTitle} />
          </div>
        ))}
        </section>

        <section className="answer-style-priorities mt-12">
        <div className="border-b-[1.5px] border-rule pb-2">
          <h3 className="kicker">When goals conflict</h3>
        </div>
        <div role="radiogroup" aria-label="When goals conflict">
          {FOCUS.map((f) => {
            const on = focus === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={!!busy}
                onClick={() => !on && run(f.id, () => onUpdate({ priority_stack: f.stack }))}
                className={`flex w-full items-baseline gap-4 border-b border-border-color py-3 text-left transition-colors hover:bg-bg-hover/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${busy === f.id ? 'opacity-60' : ''}`}
              >
                <span
                  aria-hidden="true"
                  className={`relative top-0.5 h-3.5 w-3.5 shrink-0 rounded-full border-[1.5px] ${on ? 'border-brand bg-brand shadow-[inset_0_0_0_2.5px_var(--bg-main)]' : 'border-text-secondary'}`}
                />
                <span className={`w-24 shrink-0 font-display text-[17px] font-semibold ${on ? 'text-text-primary' : 'text-text-primary/85'}`}>{f.label}</span>
                <span className="text-[14px] text-text-secondary">{f.desc}</span>
              </button>
            );
          })}
        </div>
        {focus === 'custom' && <p className="mt-3 text-[13px] italic text-text-secondary">Custom order</p>}
        </section>
      </div>

      {/* The sample, held in view while the controls change */}
      <aside aria-label="Sample answer">
        <div className="rounded-lg border border-border-color bg-bg-surface">
          <div className="flex items-center justify-between border-b border-border-color px-5 py-2.5">
            <span className="kicker">Sample answer</span>
            <span className="flex gap-1" aria-hidden="true">
              <span className="h-1.5 w-4 rounded-full bg-brand" />
              <span className="h-1.5 w-2 rounded-full bg-sjsu-gold" />
            </span>
          </div>
          <div className="px-5 pt-5 pb-6">
            <p className="font-display text-[19px] font-medium leading-snug">{QUESTION}</p>
            <div key={JSON.stringify(shown)} className="prose-answer mt-4 text-[15px] text-text-primary">
              <MarkdownContent text={sampleAnswer(shown)} />
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
