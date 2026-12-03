import { useState, useEffect, useMemo } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { supabase } from '../supabaseClient';
import MemoryManagement from './MemoryManagement';
import BehaviorSettings from './BehaviorSettings';
import {
  updateProfile,
  saveAudienceDetails,
  fetchAudienceDetails,
} from '../services/profileService';

/**
 * Fields whose stored shape differs from their input shape.
 *
 * Kept here rather than in audiences.json because this is a property of the
 * form's input types, not of the audience: `graduation_year` is an integer
 * column shown by a <input type="month">, and `gpa` is numeric shown by a text
 * input. Everything else round-trips as a string.
 */
const CONVERTERS = {
  graduation_year: {
    fromDb: (v) => (v ? `${v}-05` : ''),
    toDb: (v) => (v ? parseInt(String(v).split('-')[0], 10) : null),
  },
  gpa: {
    fromDb: (v) => (v ?? ''),
    toDb: (v) => (v === '' || v == null ? null : parseFloat(v)),
  },
};

/**
 * One field of the audience-driven section. audiences.json may name an icon
 * for a field; the editorial style sets fields plainly, so it is not drawn.
 */
function Field({ field, value, onChange, inputClass, labelClass }) {
  const id = `profile-${field.name}`;
  const common = {
    id,
    name: field.name,
    value: value ?? '',
    onChange: (e) => onChange(field.name, e.target.value),
    placeholder: field.placeholder || '',
  };

  let control;
  if (field.type === 'select') {
    control = (
      <select {...common} className={inputClass}>
        <option value="">Select...</option>
        {(field.options || []).map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
    );
  } else {
    control = (
      <input
        {...common}
        type={field.type === 'number' ? 'number' : field.type}
        className={inputClass}
        maxLength={field.maxLength}
        min={field.min}
        max={field.max}
        step={field.step}
      />
    );
  }

  return (
    <div className={field.span === 2 ? 'md:col-span-2' : ''}>
      <label htmlFor={id} className={labelClass}>{field.label}</label>
      {control}
    </div>
  );
}

export default function UserProfile({ onBack, user, audience, onProfileChange, behaviorSettings, onUpdateBehavior, onClearBehavior }) {
  // Only the fields the user has set; a missing field is Auto.
  const manualOverrides = useMemo(() => behaviorSettings || {}, [behaviorSettings]);
  // Universal identity fields, the same for every audience.
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
  });

  // The audience-driven section. Keyed by field name; a field with a `column`
  // lands in `profiles`, one without lands in profile_audience_details.details.
  const [audienceData, setAudienceData] = useState({});

  const fields = useMemo(() => audience?.profileFields ?? [], [audience]);

  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [activeTab, setActiveTab] = useState('profile'); // 'profile' | 'style' | 'memory'

  // Load profile from Supabase on mount
  useEffect(() => {
    let alive = true;
    async function fetchProfile() {
      if (!user?.id) return;

      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();

      // Fields with no `profiles` column live in a jsonb blob keyed by
      // audience, so an alum's employer and a faculty member's department do
      // not become two more mostly-null columns on a shared table.
      const details = await fetchAudienceDetails(user.id, audience?.id || 'student')
        .catch(() => ({}));

      if (!alive) return;

      if (data) {
        const nameParts = (data.full_name || '').split(' ');
        setFormData({
          firstName: nameParts[0] || '',
          lastName: nameParts.slice(1).join(' ') || '',
          email: data.email || '',
          phone: data.phone || '',
        });

        const next = {};
        for (const field of fields) {
          const raw = field.column ? data[field.column] : details[field.name];
          const convert = field.column && CONVERTERS[field.column]?.fromDb;
          next[field.name] = convert ? convert(raw) : (raw ?? '');
        }
        setAudienceData(next);
      }
    }
    fetchProfile();
    return () => { alive = false; };
  }, [user, audience, fields]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    setSaved(false);
  };

  const handleAudienceChange = (name, value) => {
    setAudienceData(prev => ({ ...prev, [name]: value }));
    setSaved(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaveError('');

    // Split the form by where each field is stored. Everything named in the
    // `profiles` patch must be in the UPDATE allowlist -- profileService
    // enforces that, because PostgREST rejects the whole statement if any one
    // column is ungranted, which would break saving every other field with it.
    const patch = {
      full_name: `${formData.firstName} ${formData.lastName}`.trim(),
      phone: formData.phone || null,
    };
    const details = {};

    for (const field of fields) {
      const value = audienceData[field.name];
      if (field.column) {
        const convert = CONVERTERS[field.column]?.toDb;
        patch[field.column] = convert ? convert(value) : (value || null);
      } else {
        // saveAudienceDetails merges: a cleared field is sent as null so it is
        // removed, and keys this form doesn't own (degree_progress) are kept.
        details[field.name] = value === undefined || value === '' ? null : value;
      }
    }

    try {
      const updated = await updateProfile(user.id, patch);
      if (Object.keys(details).length > 0) {
        await saveAudienceDetails(user.id, audience?.id || 'student', details);
      }
      onProfileChange?.(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setSaveError(err?.message || 'Could not save your profile.');
    }
  };

  const inputClass =
    'w-full rounded-md border border-border-color bg-bg-input px-3.5 py-2.5 text-[15px] text-text-primary placeholder:text-text-secondary/70 transition-colors focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15';

  const labelClass = 'mb-1.5 block text-[13px] font-medium text-text-primary';

  const fullName = `${formData.firstName} ${formData.lastName}`.trim();
  const initials = (fullName || formData.email || '?')
    .split(/[\s.@]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

  const tabs = [
    { id: 'profile', label: 'Profile' },
    { id: 'style', label: 'Answer style' },
    { id: 'memory', label: 'Memory' },
  ];

  return (
    <div className="relative flex-1 flex flex-col bg-bg-main overflow-y-auto transition-colors duration-300">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-border-color bg-bg-main/90 px-8 pt-5 backdrop-blur-sm">
        <button
          onClick={onBack}
          className="mb-3 inline-flex items-center gap-1.5 text-sm text-text-secondary transition-colors hover:text-text-primary"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          Back to chat
        </button>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="kicker">Your account</p>
            <h1 className="font-display text-[34px] font-semibold leading-tight text-text-primary">Settings</h1>
          </div>
          <div role="tablist" aria-label="Settings sections" className="flex gap-6">
            {tabs.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={activeTab === t.id}
                onClick={() => setActiveTab(t.id)}
                className={`-mb-px border-b-2 pb-3 text-sm font-medium transition-colors ${
                  activeTab === t.id
                    ? 'border-sjsu-gold text-text-primary'
                    : 'border-transparent text-text-secondary hover:text-text-primary'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Body */}
      {activeTab === 'style' ? (
        <div className="mx-auto w-full max-w-5xl px-8 py-10">
          <BehaviorSettings overrides={manualOverrides} onUpdate={onUpdateBehavior} onClear={onClearBehavior} />
        </div>
      ) : activeTab === 'memory' ? (
        <div className="mx-auto w-full max-w-3xl px-8 py-10">
          <MemoryManagement user={user} />
        </div>
      ) : (
      /* Form */
      <div className="flex-1 flex justify-center px-8 py-10">
        <form onSubmit={handleSubmit} className="w-full max-w-2xl space-y-10">

          {/* Nameplate */}
          <div className="flex items-center gap-5">
            <div
              aria-hidden="true"
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-brand font-display text-2xl font-semibold text-on-brand"
            >
              {initials}
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-semibold text-text-primary">
                {fullName || <span className="italic text-text-secondary">Your name</span>}
              </h2>
              <p className="truncate font-mono text-[13px] text-text-secondary">
                {formData.email || 'your.email@sjsu.edu'}
              </p>
              {audience?.label && <p className="kicker mt-1.5">{audience.label}</p>}
            </div>
          </div>

          {/* Personal Information -- the same for every audience */}
          <section>
            <h3 className="rule-title mb-5 text-xl text-text-primary">About you</h3>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <label htmlFor="profile-first" className={labelClass}>First name</label>
                <input
                  id="profile-first"
                  type="text"
                  name="firstName"
                  autoComplete="given-name"
                  value={formData.firstName}
                  onChange={handleChange}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="profile-last" className={labelClass}>Last name</label>
                <input
                  id="profile-last"
                  type="text"
                  name="lastName"
                  autoComplete="family-name"
                  value={formData.lastName}
                  onChange={handleChange}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="profile-phone" className={labelClass}>Phone</label>
                <input
                  id="profile-phone"
                  type="tel"
                  name="phone"
                  autoComplete="tel"
                  value={formData.phone}
                  onChange={handleChange}
                  placeholder="(408) 555-1234"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="profile-email" className={labelClass}>
                  Email <span className="font-normal text-text-secondary">· can&rsquo;t be changed</span>
                </label>
                {/* Read-only: `email` is deliberately outside the UPDATE
                    allowlist, since it is the subject of the domain gate.
                    Showing it as editable would promise a save that the
                    database refuses. */}
                <input
                  id="profile-email"
                  type="email"
                  value={formData.email}
                  readOnly
                  className={`${inputClass} cursor-not-allowed bg-bg-hover/50 font-mono text-[14px] text-text-secondary`}
                />
              </div>
            </div>
          </section>

          {/* Audience-specific -- driven by UI/src/config/audiences.json, so a
              visitor is not asked for a GPA and an alum is not offered a class
              standing of 'Freshman'. */}
          {fields.length > 0 && (
            <section>
              <h3 className="rule-title mb-5 text-xl text-text-primary">
                {audience?.label ? `${audience.label} details` : 'Details'}
              </h3>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {fields.map((field) => (
                  <Field
                    key={field.name}
                    field={field}
                    value={audienceData[field.name]}
                    onChange={handleAudienceChange}
                    inputClass={inputClass}
                    labelClass={labelClass}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Save */}
          <div className="flex items-center gap-4 border-t border-border-color pt-6 pb-8">
            <button
              type="submit"
              className="rounded-md bg-brand px-7 py-2.5 text-[15px] font-semibold text-on-brand transition-colors hover:bg-brand-hover"
            >
              Save changes
            </button>
            {saved && (
              <span role="status" className="inline-flex items-center gap-1.5 text-sm font-medium text-success">
                <Check size={15} aria-hidden="true" /> Saved
              </span>
            )}
            {saveError && (
              <span role="alert" className="text-sm font-medium text-danger">{saveError}</span>
            )}
          </div>
        </form>
      </div>
      )}
    </div>
  );
}
