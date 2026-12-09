import { useRef, useState } from 'react';
import { AUDIENCES, ONBOARDING_ORDER } from '../config/audiences';
import { completeOnboarding } from '../services/profileService';
import { SUPPORT_URL } from '../services/buildInfo';

/**
 * Shown once, after sign-in, when `profiles.onboarded_at` is null.
 *
 * The role chosen here is fixed: the database refuses any change to
 * `active_audience` after `onboarded_at` is set (20261209000200). So there is
 * no skip, nothing is preselected, and Continue asks for confirmation first.
 */
const AS_PHRASE = { student: 'a student', faculty: 'faculty or staff' };

export default function Onboarding({ user, profile, onDone }) {
  const initial = ONBOARDING_ORDER.includes(profile?.active_audience) ? profile.active_audience : null;
  const [audience, setAudience] = useState(initial);
  const [declare, setDeclare] = useState(true);
  const [details, setDetails] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const confirmDialog = useRef(null);

  const selected = audience ? AUDIENCES[audience] : null;
  const phrase = AS_PHRASE[audience] || selected?.label.toLowerCase();
  // Fields with no `column` have no home in `profiles` and go to
  // profile_audience_details.details as jsonb.
  const extraFields = (selected?.profileFields || []).filter(f => !f.column);

  const finish = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await completeOnboarding(user.id, {
        audience,
        affiliation: declare ? selected?.declaresAffiliation : null,
        details,
      });
      confirmDialog.current?.close();
      onDone(updated);
    } catch (err) {
      confirmDialog.current?.close();
      setError(err?.message || 'Could not save your choice.');
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg-main text-text-primary">
      <div className="mx-auto w-full max-w-2xl px-6 py-12 md:py-16">
        <div className="mb-12 flex items-center gap-2.5">
          <img src="/spartan.svg" alt="" className="size-7 shrink-0" />
          <span className="font-display text-xl font-semibold tracking-tight">SJSU Student Support</span>
        </div>

        <p className="kicker mb-2">Before you start</p>
        <h1 className="font-display text-[40px] font-semibold leading-tight">
          Which best <span className="mark">describes you</span>?
        </h1>
        <p className="mt-3 mb-8 max-w-xl text-[15px] leading-relaxed text-text-secondary">
          This sets which tools you see and how answers are written. It can&apos;t be changed later.
          {' '}If you pick the wrong one,{' '}
          {SUPPORT_URL
            ? <a href={SUPPORT_URL} className="underline underline-offset-4 hover:text-text-primary">contact us</a>
            : 'contact the team'}.
        </p>

        {error && (
          <div role="alert" className="mb-6 border-l-2 border-danger bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            {error}
          </div>
        )}

        <div role="radiogroup" aria-label="Who you are" className="mb-8 border-t-[1.5px] border-rule">
          {ONBOARDING_ORDER.map((id, index) => {
            const option = AUDIENCES[id];
            if (!option) return null;
            const active = id === audience;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => { setAudience(id); setDetails({}); }}
                className={`group relative flex w-full items-start gap-5 border-b border-border-color py-4 pl-4 pr-3 text-left transition-colors ${
                  active ? 'bg-gold-soft/60' : 'hover:bg-bg-hover/60'
                }`}
              >
                {active && <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-sjsu-gold" aria-hidden="true" />}
                <span className="pt-1 font-mono text-xs text-text-secondary">0{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-xl font-semibold leading-snug">{option.label}</span>
                  <span className="mt-0.5 block text-sm text-text-secondary">{option.blurb}</span>
                </span>
                <span
                  aria-hidden="true"
                  className={`mt-1.5 h-4 w-4 shrink-0 rounded-full border-[1.5px] transition-colors ${
                    active ? 'border-brand bg-brand shadow-[inset_0_0_0_3px_var(--bg-main)]' : 'border-text-secondary'
                  }`}
                />
              </button>
            );
          })}
        </div>

        {/* A declaration, never a verification. Staff verify affiliations; the
            database will not let a user set their own status above 'declared'. */}
        {selected?.declaresAffiliation && (
          <label className="mb-8 flex cursor-pointer select-none items-start gap-2.5">
            <input
              type="checkbox"
              checked={declare}
              onChange={(e) => setDeclare(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-border-color accent-primary"
            />
            <span className="text-sm text-text-primary">
              Record that I said I am {phrase}.
              <span className="mt-0.5 block text-xs text-text-secondary">
                Saved as something you told us, not as something we checked.
              </span>
            </span>
          </label>
        )}

        {extraFields.length > 0 && (
          <div className="mb-10">
            <h2 className="rule-title mb-4 text-lg">
              A little more <span className="font-normal italic text-text-secondary">(optional)</span>
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {extraFields.map((field) => (
                <div key={field.name} className={field.span === 2 ? 'md:col-span-2' : ''}>
                  <label htmlFor={`onb-${field.name}`} className="mb-1.5 block text-[13px] font-medium text-text-primary">
                    {field.label}
                  </label>
                  <input
                    id={`onb-${field.name}`}
                    type={field.type === 'month' ? 'month' : 'text'}
                    value={details[field.name] || ''}
                    placeholder={field.placeholder || ''}
                    onChange={(e) => setDetails(prev => ({ ...prev, [field.name]: e.target.value }))}
                    className="w-full rounded-md border border-border-color bg-bg-input px-3.5 py-2.5 text-[15px] text-text-primary placeholder:text-text-secondary/70 transition-colors focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={saving || !selected}
          onClick={() => { setError(''); confirmDialog.current?.showModal(); }}
          className="rounded-md bg-brand px-8 py-2.5 text-[15px] font-semibold text-on-brand transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-45"
        >
          Continue
        </button>
      </div>

      <dialog
        ref={confirmDialog}
        aria-labelledby="role-confirm-title"
        aria-describedby="role-confirm-description"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border border-border-color bg-bg-surface p-6 text-text-primary shadow-xl backdrop:bg-black/55"
        onCancel={(event) => { if (saving) event.preventDefault(); }}
      >
        <h2 id="role-confirm-title" className="font-display text-2xl font-semibold">
          Join as {selected?.label}?
        </h2>
        <p id="role-confirm-description" className="mt-2 text-sm leading-relaxed text-text-secondary">
          You&apos;re joining as {phrase}. This can&apos;t be changed later.
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            disabled={saving}
            onClick={() => confirmDialog.current?.close()}
            className="rounded-md border border-border-color px-4 py-2 text-sm font-medium transition-colors hover:bg-bg-hover disabled:opacity-50"
          >
            Go back
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={finish}
            className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand transition-colors hover:bg-brand-hover disabled:opacity-45"
          >
            {saving ? 'Saving…' : 'Confirm'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
