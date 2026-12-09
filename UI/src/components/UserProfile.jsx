import { useState, useEffect, useMemo } from 'react';
import { Check } from 'lucide-react';
import { supabase } from '../supabaseClient';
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

export default function UserProfile({ user, audience, appRole, onProfileChange }) {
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

  return (
    <form onSubmit={handleSubmit} className="settings-stack">

        {/* Nameplate */}
        <div className="settings-card flex flex-wrap items-center gap-4 p-4 sm:px-5">
          <div
            aria-hidden="true"
            className="flex size-13 shrink-0 items-center justify-center rounded-full bg-primary-soft text-lg font-bold text-primary"
          >
            {initials}
          </div>
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <p className="text-lg font-bold tracking-tight">{fullName || 'Your profile'}</p>
            {formData.email && <p className="text-sm text-text-secondary">{formData.email}</p>}
          </div>
        </div>

        {/* Personal Information -- the same for every audience */}
        <section className="settings-card" aria-labelledby="settings-personal-details">
          <h3 id="settings-personal-details" className="settings-card-title">Personal details</h3>
          <div className="settings-row grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                className={`${inputClass} bg-bg-main text-text-secondary`}
              />
            </div>
          </div>
          <dl className="settings-row">
            <dt className="settings-label">App role</dt>
            <dd className="mt-0.5 text-sm text-text-secondary">{appRole}</dd>
          </dl>
        </section>

        {/* Audience-specific -- driven by UI/src/config/audiences.json, so a
            visitor is not asked for a GPA and an alum is not offered a class
            standing of 'Freshman'. */}
        {fields.length > 0 && (
          <section className="settings-card" aria-labelledby="settings-campus-details">
            <h3 id="settings-campus-details" className="settings-card-title">
              {audience?.label ? `${audience.label} details` : 'Details'}
            </h3>
            <div className="settings-row grid grid-cols-1 gap-4 sm:grid-cols-2">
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
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            className="min-h-10 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-on-brand transition-colors hover:bg-brand-hover"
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
  );
}
