import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, ClipboardPaste, Eraser, FileCode, Plus, Sparkles, Trash2, Upload } from 'lucide-react';

// The resume editor's forms. Boxed fields with plain labels, entries as quiet
// numbered cards, and layouts that follow the width of the editor column
// (container queries on <main className="@container">), not the window.

const INPUT =
  'h-10 w-full min-w-0 rounded-md border border-border-color bg-bg-input px-3 text-[14px] text-text-primary transition-colors placeholder:text-text-secondary/60 hover:border-text-secondary/50 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15';
const TEXTAREA =
  'min-h-24 w-full resize-y rounded-md border border-border-color bg-bg-input px-3 py-2 text-[14px] leading-relaxed text-text-primary transition-colors placeholder:text-text-secondary/60 hover:border-text-secondary/50 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15';
// The entry's own title, typed in place: reads as a heading, edits like a field.
const TITLE_INPUT =
  '-mx-1.5 min-w-0 flex-1 rounded-md bg-transparent px-1.5 py-0.5 text-[15px] font-semibold text-text-primary outline-none transition-colors placeholder:text-text-secondary/70 hover:bg-bg-hover/60 focus:bg-bg-input focus:ring-2 focus:ring-primary/15';
const LABEL = 'text-[12.5px] font-medium text-text-secondary';

const ENTRY = 'rounded-lg border border-border-color bg-bg-surface p-4 @md:p-5';
const ICON_ACTION =
  'inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-30';
const ADD_INLINE =
  'inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-primary transition-colors hover:bg-primary-soft/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const ADD_ENTRY =
  'flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border-color py-3 text-[13px] font-medium text-text-secondary transition-colors hover:border-primary/60 hover:bg-primary-soft/30 hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

const entries = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;

function Field({ label, children, className = '', heading = false }) {
  const labelClass = heading ? 'text-[14px] font-semibold text-text-primary' : LABEL;
  return (
    <label className={`group/field flex min-w-0 flex-col gap-1.5 ${className}`}>
      <span className={`${labelClass} transition-colors group-focus-within/field:text-primary`}>{label}</span>
      {children}
    </label>
  );
}

function LineInput({ value, onChange, onEnter, placeholder, ariaLabel }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const resize = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={onChange}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          onEnter?.();
        }
      }}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className="m-0 min-w-0 flex-1 resize-none overflow-hidden border-0 bg-transparent p-0 text-[14px] leading-relaxed text-text-primary outline-none placeholder:text-text-secondary/60"
    />
  );
}

function EntryControls({ onUp, onDown, upDisabled, downDisabled, onRemove, label }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      <button type="button" onClick={onUp} disabled={upDisabled} aria-label={`Move ${label} up`} title="Move up" className={ICON_ACTION}>
        <ChevronUp size={15} aria-hidden="true" />
      </button>
      <button type="button" onClick={onDown} disabled={downDisabled} aria-label={`Move ${label} down`} title="Move down" className={ICON_ACTION}>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <span aria-hidden="true" className="mx-1 h-4 w-px bg-border-color" />
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${label}`}
        title="Remove"
        className={`${ICON_ACTION} hover:bg-danger-soft hover:text-danger`}
      >
        <Trash2 size={14} aria-hidden="true" />
      </button>
    </span>
  );
}

/** Position in the section, as on the page: 01, 02… */
function EntryNumber({ index }) {
  return (
    <span aria-hidden="true" className="mt-[3px] w-5 shrink-0 font-mono text-[11.5px] text-text-secondary/80">
      {String(index + 1).padStart(2, '0')}
    </span>
  );
}

function EntryHeader({ index, title, subtitle, children }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2">
        <EntryNumber index={index} />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-text-primary">{title}</p>
          {subtitle && <p className="mt-0.5 truncate text-[12.5px] text-text-secondary">{subtitle}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

function SectionShell({ title, subtitle, description, children }) {
  return (
    <section className="pb-12">
      <header className="mb-6 border-b border-border-color pb-4">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-display text-[24px] font-semibold leading-tight tracking-tight text-text-primary">{title}</h3>
          {subtitle && <span className="shrink-0 font-mono text-[12px] text-text-secondary">{subtitle}</span>}
        </div>
        {description && <p className="mt-1.5 max-w-[60ch] text-[13px] leading-relaxed text-text-secondary">{description}</p>}
      </header>
      {children}
    </section>
  );
}

/** Bullets under an entry: one bordered list, a row per line. */
function BulletList({ lines, label = 'Bullets', placeholder, ariaLabel, onChange, onEnter, onRemove, onAdd, addLabel = 'Add bullet' }) {
  return (
    <div className="mt-5">
      <div className="flex items-baseline justify-between gap-3">
        <span className={LABEL}>{label}</span>
        {onEnter && <span className="hidden text-[11.5px] text-text-secondary/80 @md:inline">Enter starts the next one</span>}
      </div>
      {lines.length > 0 && (
        <ul className="mt-1.5 overflow-hidden rounded-md border border-border-color bg-bg-input">
          {lines.map((line) => (
            <li
              key={line.id}
              className="flex items-start gap-2.5 border-b border-border-color px-3 py-2 transition-colors last:border-b-0 focus-within:bg-primary-soft/25"
            >
              <span aria-hidden="true" className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-text-primary/50" />
              <LineInput
                value={line.text}
                onChange={(event) => onChange(line, event.target.value)}
                onEnter={onEnter}
                placeholder={placeholder}
                ariaLabel={ariaLabel}
              />
              <button
                type="button"
                onClick={() => onRemove(line)}
                aria-label={`Remove ${ariaLabel.toLowerCase()}`}
                title="Remove"
                className="-mr-1 shrink-0 rounded p-1 text-text-secondary/60 transition-colors hover:bg-danger-soft hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={onAdd} className={`${ADD_INLINE} -ml-2 mt-1.5`}>
        <Plus size={14} aria-hidden="true" /> {addLabel}
      </button>
    </div>
  );
}

// ── Rail ─────────────────────────────────────────────────────────────────────

const IMPORT_ROW =
  'flex w-full items-center gap-2.5 rounded-md px-3 py-1.5 text-left text-[13px] text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50';

function TailorButton({ onTailor, tailorLabel, tailorBusy, className = '' }) {
  return (
    <button
      type="button"
      onClick={onTailor}
      disabled={tailorBusy}
      className={`inline-flex items-center justify-center gap-2 rounded-md border border-border-color bg-bg-surface px-3 py-2 text-[13px] font-medium text-text-primary transition-colors hover:border-primary hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 ${className}`}
    >
      <Sparkles size={14} aria-hidden="true" className="text-sjsu-gold" />
      {tailorBusy ? 'Loading role…' : tailorLabel || 'Tailor with Student Support'}
    </button>
  );
}

export function SectionRail({ items, active, onSelect, onAdd, onUpload, onImportLatex, onPaste, onBlank, onTailor, tailorLabel, uploading, tailorBusy }) {
  return (
    <aside className="hidden xl:sticky xl:top-5 xl:flex xl:max-h-[calc(100vh-7rem)] xl:flex-col xl:gap-5 xl:self-start xl:overflow-y-auto">
      <nav aria-label="Resume sections">
        <p className="kicker px-3">Sections</p>
        <ul className="mt-2 space-y-px">
          {items.map((item) => {
            const Icon = item.icon;
            const selected = active === item.key;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => onSelect(item.key)}
                  aria-current={selected ? 'true' : undefined}
                  className={`relative flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-[13.5px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    selected
                      ? 'bg-primary-soft font-medium text-text-primary'
                      : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                  }`}
                >
                  {selected && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-sjsu-gold" />}
                  <Icon size={16} aria-hidden="true" className={`shrink-0 ${selected ? 'text-primary' : ''}`} />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.count > 0 && <span className="shrink-0 font-mono text-[11.5px] text-text-secondary">{item.count}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={onAdd} className={`${ADD_INLINE} ml-1 mt-1`}>
          <Plus size={14} aria-hidden="true" /> Add section
        </button>
      </nav>

      <div className="border-t border-border-color pt-4">
        <p className="kicker px-3">Import</p>
        <div className="mt-1.5">
          <button type="button" onClick={onUpload} disabled={uploading} className={IMPORT_ROW}>
            <Upload size={14} aria-hidden="true" className="shrink-0" /> {uploading ? 'Reading PDF…' : 'Upload a PDF'}
          </button>
          <button type="button" onClick={onImportLatex} className={IMPORT_ROW}>
            <FileCode size={14} aria-hidden="true" className="shrink-0" /> Upload a .tex file
          </button>
          <button type="button" onClick={onPaste} className={IMPORT_ROW}>
            <ClipboardPaste size={14} aria-hidden="true" className="shrink-0" /> Paste text
          </button>
          <button type="button" onClick={onBlank} className={IMPORT_ROW}>
            <Eraser size={14} aria-hidden="true" className="shrink-0" /> Start blank
          </button>
        </div>
      </div>

      <TailorButton onTailor={onTailor} tailorLabel={tailorLabel} tailorBusy={tailorBusy} className="w-full" />
    </aside>
  );
}

/** Below xl: the rail's sections as a scrolling row, and its actions as one line. */
export function MobileSectionBar({ items, active, onSelect, onAdd, onUpload, onPaste, onTailor, tailorLabel, uploading, tailorBusy }) {
  return (
    <div className="mb-6 space-y-3 xl:hidden">
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" role="tablist" aria-label="Resume sections">
        {items.map((item) => {
          const Icon = item.icon;
          const selected = active === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onSelect(item.key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                selected
                  ? 'border-brand bg-brand text-on-brand'
                  : 'border-border-color bg-bg-surface text-text-secondary hover:border-text-secondary hover:text-text-primary'
              }`}
            >
              <Icon size={13} aria-hidden="true" />
              {item.label}
              {item.count > 0 && <span className={`font-mono text-[11px] ${selected ? 'text-on-brand/75' : 'text-text-secondary'}`}>{item.count}</span>}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-border-color px-3 py-1.5 text-[12.5px] font-medium text-text-secondary hover:border-primary hover:text-primary"
        >
          <Plus size={13} aria-hidden="true" /> Section
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
        <button type="button" onClick={onUpload} disabled={uploading} className={`${ADD_INLINE} -ml-2 text-text-secondary hover:text-primary`}>
          <Upload size={14} aria-hidden="true" /> {uploading ? 'Reading PDF…' : 'Upload PDF'}
        </button>
        <button type="button" onClick={onPaste} className={`${ADD_INLINE} text-text-secondary hover:text-primary`}>
          <ClipboardPaste size={14} aria-hidden="true" /> Paste
        </button>
        <TailorButton onTailor={onTailor} tailorLabel={tailorLabel} tailorBusy={tailorBusy} className="ml-auto h-8 py-0" />
      </div>
    </div>
  );
}

// ── Profile ──────────────────────────────────────────────────────────────────

export function ProfileEditor({ contact, linkedin, github, portfolio, summary, onSummaryChange, actions }) {
  return (
    <SectionShell
      title="Profile"
      description="The header of your resume. Recruiters and applicant tracking systems read this first."
    >
      <div className="grid gap-4 @md:grid-cols-2">
        <Field label="Full name" className="@md:col-span-2">
          <input
            value={contact.name || ''}
            onChange={(event) => actions.setContactField('name', event.target.value)}
            placeholder="Sammy Spartan"
            autoComplete="name"
            className={INPUT}
          />
        </Field>
        <Field label="Email">
          <input
            type="email"
            value={contact.email || ''}
            onChange={(event) => actions.setContactField('email', event.target.value)}
            placeholder="you@sjsu.edu"
            autoComplete="email"
            className={INPUT}
          />
        </Field>
        <Field label="Phone">
          <input
            type="tel"
            value={contact.phone || ''}
            onChange={(event) => actions.setContactField('phone', event.target.value)}
            placeholder="(408) 555-0100"
            autoComplete="tel"
            className={INPUT}
          />
        </Field>
        <Field label="Location">
          <input
            value={contact.location || ''}
            onChange={(event) => actions.setContactField('location', event.target.value)}
            placeholder="San Jose, CA"
            className={INPUT}
          />
        </Field>
        <Field label="Availability (optional)">
          <input
            value={contact.availability || ''}
            onChange={(event) => actions.setContactField('availability', event.target.value)}
            placeholder="Available Jan. 2027"
            className={INPUT}
          />
        </Field>
      </div>

      <p className="mt-8 border-t border-border-color pt-5 text-[14px] font-semibold text-text-primary">Links</p>
      <div className="mt-3 grid gap-4 @md:grid-cols-2">
        <Field label="LinkedIn">
          <input
            value={linkedin}
            onChange={(event) => actions.setLinkFor(/linkedin\.com/i, event.target.value)}
            placeholder="linkedin.com/in/you"
            className={INPUT}
          />
        </Field>
        <Field label="GitHub">
          <input
            value={github}
            onChange={(event) => actions.setLinkFor(/github\.com/i, event.target.value)}
            placeholder="github.com/you"
            className={INPUT}
          />
        </Field>
        <Field label="Portfolio URL">
          <input
            value={portfolio}
            onChange={(event) => actions.setPortfolio(event.target.value)}
            placeholder="your-site.com"
            className={INPUT}
          />
        </Field>
        <Field label="Portfolio label">
          <input
            value={contact.portfolio_label || ''}
            onChange={(event) => actions.setContactField('portfolio_label', event.target.value)}
            placeholder="your-site.com"
            className={INPUT}
          />
        </Field>
      </div>

      <div className="mt-8 border-t border-border-color pt-5">
        <Field label="Summary (optional)" heading>
          <textarea
            value={summary}
            onChange={(event) => onSummaryChange(event.target.value)}
            rows={3}
            placeholder="Software engineer who builds fast, reliable web apps."
            className={TEXTAREA}
          />
        </Field>
      </div>
    </SectionShell>
  );
}

// ── Summary ──────────────────────────────────────────────────────────────────

export function SummaryEditor({ value, onChange }) {
  return (
    <SectionShell
      title="One-line pitch"
      description="Two sentences at most: who you are, what you build, and what you want next. Leave it empty if your resume is tight on space."
    >
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={4}
        placeholder="Computer engineering student focused on full-stack products and applied AI…"
        className={TEXTAREA}
      />
    </SectionShell>
  );
}

// ── Education ────────────────────────────────────────────────────────────────

export function EducationEditor({ blocks, actions }) {
  const pattern = /^education$/i;
  return (
    <SectionShell
      title="Education"
      subtitle={entries(blocks.length)}
      description="School, degree and dates. Add coursework when it matches the roles you want."
    >
      <div className="space-y-4">
        {blocks.map((block, index) => {
          const parsed = actions.parseEducationLine(block.entryLine.text || '');
          const gpa = parsed.degree.match(/\(GPA:\s*([^)]+)\)/i)?.[1] || '';
          const baseDegree = parsed.degree.replace(/\s*\(GPA:[^)]*\)\s*$/i, '').trim();
          const dates = parsed.dates.split(/\s*(?:--|–|—)\s*/);
          const start = dates[0] || '';
          const end = dates.slice(1).join(' - ') || '';
          const detail = (prefix) =>
            (block.details || [])
              .map((line) => line.text)
              .find((text) => new RegExp(`^${prefix}`, 'i').test(text)) || '';
          const coursework = detail('Relevant Coursework').replace(/^Relevant Coursework:?\s*/i, '');
          const involvement = detail('Involvement').replace(/^Involvement:?\s*/i, '');
          return (
            <article key={block.entryLine.id} className={ENTRY}>
              <div className="flex items-start gap-2">
                <EntryNumber index={index} />
                <input
                  value={parsed.institution}
                  onChange={(event) =>
                    actions.updateEntryField(pattern, index, 'institution', event.target.value, 'education')
                  }
                  placeholder="School"
                  aria-label="School"
                  className={TITLE_INPUT}
                />
                <EntryControls
                  label="education"
                  upDisabled={index === 0}
                  downDisabled={index === blocks.length - 1}
                  onUp={() => actions.moveEntryBlock(pattern, index, -1)}
                  onDown={() => actions.moveEntryBlock(pattern, index, 1)}
                  onRemove={() => actions.removeEntryBlock(pattern, index)}
                />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4 @md:grid-cols-6">
                <Field label="Degree" className="col-span-2 @md:col-span-4">
                  <input
                    value={parsed.degree}
                    onChange={(event) =>
                      actions.updateEntryField(pattern, index, 'degree', event.target.value, 'education')
                    }
                    placeholder="B.S. in Computer Science"
                    className={INPUT}
                  />
                </Field>
                <Field label="GPA" className="@md:col-span-2">
                  <input
                    value={gpa}
                    onChange={(event) => actions.setEducationGpa(pattern, index, event.target.value, baseDegree)}
                    placeholder="3.9 / 4.0"
                    className={INPUT}
                  />
                </Field>
                <Field label="Location" className="@md:col-span-2">
                  <input
                    value={parsed.location}
                    onChange={(event) =>
                      actions.updateEntryField(pattern, index, 'location', event.target.value, 'education')
                    }
                    placeholder="San Jose, CA"
                    className={INPUT}
                  />
                </Field>
                <Field label="Start" className="@md:col-span-2">
                  <input
                    value={start}
                    onChange={(event) => actions.setEducationRange(pattern, index, event.target.value, end)}
                    placeholder="Sep 2024"
                    className={INPUT}
                  />
                </Field>
                <Field label="End" className="@md:col-span-2">
                  <input
                    value={end}
                    onChange={(event) => actions.setEducationRange(pattern, index, start, event.target.value)}
                    placeholder="Jun 2028"
                    className={INPUT}
                  />
                </Field>
                <Field label="Relevant coursework" className="col-span-2 @md:col-span-6">
                  <input
                    value={coursework}
                    onChange={(event) =>
                      actions.setEducationDetail(pattern, index, 'coursework', event.target.value)
                    }
                    placeholder="Data Structures, Operating Systems"
                    className={INPUT}
                  />
                </Field>
                <Field label="Involvement" className="col-span-2 @md:col-span-6">
                  <input
                    value={involvement}
                    onChange={(event) =>
                      actions.setEducationDetail(pattern, index, 'involvement', event.target.value)
                    }
                    placeholder="ACM, Google Developer Student Club"
                    className={INPUT}
                  />
                </Field>
              </div>
            </article>
          );
        })}
        <button type="button" onClick={() => actions.addEntryBlock(pattern, 'Education')} className={ADD_ENTRY}>
          <Plus size={15} aria-hidden="true" /> Add education
        </button>
      </div>
    </SectionShell>
  );
}

// ── Experience ───────────────────────────────────────────────────────────────

export function ExperienceEditor({
  blocks,
  sectionId,
  actions,
  pattern = /^(experience|work experience|professional experience|employment)$/i,
  kicker = 'Experience',
  title = 'Experience',
  description = 'Company, role, dates, then 2–4 bullets. Start every bullet with a verb and put the number where you can.',
  addLabel = 'Add role',
  companyLabel = 'Company',
  companyPlaceholder = 'Google',
  rolePlaceholder = 'Software Engineering Intern',
}) {
  return (
    <SectionShell title={title} subtitle={entries(blocks.length)} description={description}>
      <div className="space-y-4">
        {blocks.map((block, index) => {
          const parsed = actions.parseExperienceLine(block.entryLine.text || '');
          const range = parsed.dates.split(/\s*(?:--|–|—)\s*/);
          const startDate = range[0] || '';
          const endDate = range.slice(1).join(' - ') || '';
          return (
            <article key={block.entryLine.id} className={ENTRY}>
              <EntryHeader
                index={index}
                title={parsed.company || parsed.role || `New ${companyLabel.toLowerCase()}`}
                subtitle={[parsed.company && parsed.role, parsed.dates.replace(/\s*--\s*/, ' – ')].filter(Boolean).join(' · ')}
              >
                <EntryControls
                  label="role"
                  upDisabled={index === 0}
                  downDisabled={index === blocks.length - 1}
                  onUp={() => actions.moveEntryBlock(pattern, index, -1)}
                  onDown={() => actions.moveEntryBlock(pattern, index, 1)}
                  onRemove={() => actions.removeEntryBlock(pattern, index)}
                />
              </EntryHeader>
              <div className="mt-4 grid grid-cols-2 gap-4 @md:grid-cols-6">
                <Field label="Role" className="col-span-2 @md:col-span-3">
                  <input
                    value={parsed.role}
                    onChange={(event) => actions.updateEntryField(pattern, index, 'role', event.target.value, 'experience')}
                    placeholder={rolePlaceholder}
                    className={INPUT}
                  />
                </Field>
                <Field label={companyLabel} className="col-span-2 @md:col-span-3">
                  <input
                    value={parsed.company}
                    onChange={(event) => actions.updateEntryField(pattern, index, 'company', event.target.value, 'experience')}
                    placeholder={companyPlaceholder}
                    className={INPUT}
                  />
                </Field>
                <Field label="Location" className="col-span-2 @md:col-span-2">
                  <input
                    value={parsed.location}
                    onChange={(event) => actions.updateEntryField(pattern, index, 'location', event.target.value, 'experience')}
                    placeholder="San Jose, CA"
                    className={INPUT}
                  />
                </Field>
                <Field label="Start" className="@md:col-span-2">
                  <input
                    value={startDate}
                    onChange={(event) => actions.setEntryRange(pattern, index, event.target.value, endDate, 'experience')}
                    placeholder="May 2026"
                    className={INPUT}
                  />
                </Field>
                <Field label="End" className="@md:col-span-2">
                  <input
                    value={endDate}
                    onChange={(event) => actions.setEntryRange(pattern, index, startDate, event.target.value, 'experience')}
                    placeholder="Aug 2026"
                    className={INPUT}
                  />
                </Field>
              </div>
              <BulletList
                lines={block.details}
                placeholder="What did you build, measure, or improve?"
                ariaLabel="Role bullet"
                onChange={(line, text) => actions.updateLine(sectionId, line.id, { text, kind: 'bullet' })}
                onEnter={() => actions.addDetailLine(pattern, kicker, index)}
                onRemove={(line) => actions.removeDetailLine(pattern, line.id)}
                onAdd={() => actions.addDetailLine(pattern, kicker, index)}
              />
            </article>
          );
        })}
        <button type="button" onClick={() => actions.addEntryBlock(pattern, kicker)} className={ADD_ENTRY}>
          <Plus size={15} aria-hidden="true" /> {addLabel}
        </button>
      </div>
    </SectionShell>
  );
}

// ── Projects ─────────────────────────────────────────────────────────────────

export function ProjectsEditor({ blocks, sectionId, actions }) {
  const pattern = /^(projects?|project experience)$/i;
  return (
    <SectionShell
      title="Projects"
      subtitle={entries(blocks.length)}
      description="Name, stack and dates, then what it does and what you used to build it. Link a demo or the code if you can."
    >
      <div className="space-y-4">
        {blocks.map((block, index) => {
          const parsed = actions.parseProjectLine(block.entryLine.text || '');
          const range = parsed.dates.split(/\s*(?:--|–|—)\s*/);
          const startDate = range[0] || '';
          const endDate = range.slice(1).join(' - ') || '';
          const links = block.entryLine.links || [];
          return (
            <article key={block.entryLine.id} className={ENTRY}>
              <EntryHeader
                index={index}
                title={parsed.name || 'New project'}
                subtitle={[parsed.context, parsed.dates.replace(/\s*--\s*/, ' – ')].filter(Boolean).join(' · ')}
              >
                <EntryControls
                  label="project"
                  upDisabled={index === 0}
                  downDisabled={index === blocks.length - 1}
                  onUp={() => actions.moveEntryBlock(pattern, index, -1)}
                  onDown={() => actions.moveEntryBlock(pattern, index, 1)}
                  onRemove={() => actions.removeEntryBlock(pattern, index)}
                />
              </EntryHeader>
              <div className="mt-4 grid grid-cols-2 gap-4 @md:grid-cols-6">
                <Field label="Name" className="col-span-2 @md:col-span-3">
                  <input
                    value={parsed.name}
                    onChange={(event) => actions.updateEntryField(pattern, index, 'name', event.target.value, 'project')}
                    placeholder="SJSU Student Support"
                    className={INPUT}
                  />
                </Field>
                <Field label="Tech stack" className="col-span-2 @md:col-span-3">
                  <input
                    value={parsed.context}
                    onChange={(event) => actions.updateEntryField(pattern, index, 'context', event.target.value, 'project')}
                    placeholder="React, FastAPI, Supabase"
                    className={INPUT}
                  />
                </Field>
                <Field label="Start" className="@md:col-span-3">
                  <input
                    value={startDate}
                    onChange={(event) => actions.setEntryRange(pattern, index, event.target.value, endDate, 'project')}
                    placeholder="June 2026"
                    className={INPUT}
                  />
                </Field>
                <Field label="End" className="@md:col-span-3">
                  <input
                    value={endDate}
                    onChange={(event) => actions.setEntryRange(pattern, index, startDate, event.target.value, 'project')}
                    placeholder="Present"
                    className={INPUT}
                  />
                </Field>
              </div>

              <div className="mt-5">
                <p className={LABEL}>Links</p>
                {links.length > 0 && (
                  <div className="mt-1.5 space-y-2">
                    {links.map((link, linkIndex) => (
                      <div key={linkIndex} className="flex items-center gap-2">
                        <input
                          value={link.label || ''}
                          onChange={(event) => actions.updateProjectLink(index, linkIndex, 'label', event.target.value)}
                          placeholder="Live demo"
                          aria-label="Link label"
                          className={`${INPUT} w-28 shrink-0 @md:w-36`}
                        />
                        <input
                          value={link.url || ''}
                          onChange={(event) => actions.updateProjectLink(index, linkIndex, 'url', event.target.value)}
                          placeholder="https://…"
                          aria-label="Link URL"
                          className={`${INPUT} flex-1`}
                        />
                        <button
                          type="button"
                          onClick={() => actions.removeProjectLink(index, linkIndex)}
                          aria-label="Remove project link"
                          title="Remove"
                          className={`${ICON_ACTION} h-10 w-9 shrink-0 hover:bg-danger-soft hover:text-danger`}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <button type="button" onClick={() => actions.addProjectLink(index)} className={`${ADD_INLINE} -ml-2 mt-1.5`}>
                  <Plus size={14} aria-hidden="true" /> Add link
                </button>
              </div>

              <BulletList
                lines={block.details}
                placeholder="What does it do, and what did you use to build it?"
                ariaLabel="Project bullet"
                onChange={(line, text) => actions.updateLine(sectionId, line.id, { text, kind: 'bullet' })}
                onEnter={() => actions.addDetailLine(pattern, 'Projects', index)}
                onRemove={(line) => actions.removeDetailLine(pattern, line.id)}
                onAdd={() => actions.addDetailLine(pattern, 'Projects', index)}
              />
            </article>
          );
        })}
        <button type="button" onClick={() => actions.addEntryBlock(pattern, 'Projects')} className={ADD_ENTRY}>
          <Plus size={15} aria-hidden="true" /> Add project
        </button>
      </div>
    </SectionShell>
  );
}

// ── Skills ───────────────────────────────────────────────────────────────────

export function SkillsEditor({ lines, actions }) {
  return (
    <SectionShell
      title="Skills"
      subtitle={`${lines.length} ${lines.length === 1 ? 'group' : 'groups'}`}
      description="One line per kind of skill. Lead with what the roles you want ask for."
    >
      <div className="space-y-3">
        {lines.length > 0 && (
          <div className="overflow-hidden rounded-lg border border-border-color bg-bg-surface">
            <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,5fr)_2.25rem] gap-3 border-b border-border-color px-4 py-2 @md:grid">
              <span className={LABEL}>Category</span>
              <span className={LABEL}>Skills</span>
            </div>
            {lines.map((line) => {
              const colon = line.text.indexOf(':');
              const category = colon > 0 ? line.text.slice(0, colon).trim() : '';
              const items = colon > 0 ? line.text.slice(colon + 1).trim() : line.text;
              return (
                <div
                  key={line.id}
                  className="grid grid-cols-[minmax(0,1fr)_2.25rem] gap-2 border-b border-border-color px-4 py-3 last:border-b-0 @md:grid-cols-[minmax(0,2fr)_minmax(0,5fr)_2.25rem] @md:gap-3"
                >
                  <input
                    value={category}
                    onChange={(event) => actions.updateSkillRow(line.id, 'category', event.target.value)}
                    placeholder="Languages"
                    aria-label="Skill category"
                    className={`${INPUT} col-start-1 row-start-1 font-medium`}
                  />
                  <input
                    value={items}
                    onChange={(event) => actions.updateSkillRow(line.id, 'items', event.target.value)}
                    placeholder="TypeScript, Python, Go"
                    aria-label="Skills"
                    className={`${INPUT} col-span-2 col-start-1 row-start-2 @md:col-span-1 @md:col-start-2 @md:row-start-1`}
                  />
                  <button
                    type="button"
                    onClick={() => actions.removeSkillRow(line.id)}
                    aria-label="Remove skill group"
                    title="Remove"
                    className={`${ICON_ACTION} col-start-2 row-start-1 h-10 w-9 hover:bg-danger-soft hover:text-danger @md:col-start-3`}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <button type="button" onClick={actions.addSkillRow} className={ADD_ENTRY}>
          <Plus size={15} aria-hidden="true" /> Add skill group
        </button>
      </div>
    </SectionShell>
  );
}

// ── Awards ───────────────────────────────────────────────────────────────────

export function AwardsEditor({ blocks, actions }) {
  const pattern = /^(awards?|honors?)$/i;
  return (
    <SectionShell
      title="Awards & Certifications"
      subtitle={entries(blocks.length)}
      description="What it is, who gave it and when."
    >
      <div className="space-y-4">
        {blocks.map((block, index) => {
          const parsed = actions.parseAwardLine(block.entryLine.text || '');
          return (
            <article key={block.entryLine.id} className={ENTRY}>
              <div className="flex items-start gap-2">
                <EntryNumber index={index} />
                <input
                  value={parsed.title}
                  onChange={(event) => actions.updateAwardField(index, 'title', event.target.value)}
                  placeholder="Award or certification"
                  aria-label="Award name"
                  className={TITLE_INPUT}
                />
                <EntryControls
                  label="award"
                  upDisabled={index === 0}
                  downDisabled={index === blocks.length - 1}
                  onUp={() => actions.moveEntryBlock(pattern, index, -1)}
                  onDown={() => actions.moveEntryBlock(pattern, index, 1)}
                  onRemove={() => actions.removeAward(index)}
                />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-4 @md:grid-cols-6">
                <Field label="Issued by" className="col-span-2 @md:col-span-4">
                  <input
                    value={parsed.org}
                    onChange={(event) => actions.updateAwardField(index, 'org', event.target.value)}
                    placeholder="Amazon Web Services"
                    className={INPUT}
                  />
                </Field>
                <Field label="Date" className="col-span-2 @md:col-span-2">
                  <input
                    value={parsed.year}
                    onChange={(event) => actions.updateAwardField(index, 'year', event.target.value)}
                    placeholder="May 2023"
                    className={INPUT}
                  />
                </Field>
              </div>
            </article>
          );
        })}
        <button type="button" onClick={actions.addAward} className={ADD_ENTRY}>
          <Plus size={15} aria-hidden="true" /> Add award
        </button>
      </div>
    </SectionShell>
  );
}

// ── Publications ─────────────────────────────────────────────────────────────

export function PublicationsEditor({ lines, actions }) {
  return (
    <SectionShell
      title="Publications"
      subtitle={entries(lines.length)}
      description="One citation per entry, in the style your field uses."
    >
      <div className="space-y-4">
        {lines.map((line, index) => (
          <article key={line.id} className={ENTRY}>
            <div className="flex items-start gap-2">
              <EntryNumber index={index} />
              <div className="min-w-0 flex-1 space-y-3">
                <Field label="Citation">
                  <textarea
                    value={line.text || ''}
                    onChange={(event) => actions.updatePublicationText(line.id, event.target.value)}
                    rows={2}
                    placeholder="A. Author, B. Author, “Title of the paper,” Conference or journal, 2026."
                    className={TEXTAREA}
                  />
                </Field>
                <Field label="DOI or URL (optional)">
                  <input
                    value={line.links?.[0]?.url || ''}
                    onChange={(event) => actions.updatePublicationUrl(line.id, event.target.value)}
                    placeholder="https://doi.org/…"
                    className={INPUT}
                  />
                </Field>
              </div>
              <button
                type="button"
                onClick={() => actions.removePublication(line.id)}
                aria-label="Remove publication"
                title="Remove"
                className={`${ICON_ACTION} hover:bg-danger-soft hover:text-danger`}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          </article>
        ))}
        <button type="button" onClick={actions.addPublication} className={ADD_ENTRY}>
          <Plus size={15} aria-hidden="true" /> Add publication
        </button>
      </div>
    </SectionShell>
  );
}

// ── Interests ────────────────────────────────────────────────────────────────

export function InterestsEditor({ value, onChange }) {
  return (
    <SectionShell title="Interests" description="One short line. It gives an interviewer something easy to ask about.">
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        placeholder="Climbing, film photography and bread."
        className={TEXTAREA}
      />
    </SectionShell>
  );
}

// ── Extra sections ───────────────────────────────────────────────────────────

export function ExtraEditor({ section, actions }) {
  return (
    <SectionShell
      title={section.heading || 'New section'}
      description="Anything that doesn’t fit the sections above. Name it the way it should appear on the page."
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Heading" className="min-w-[12rem] flex-1">
          <input
            value={section.heading}
            onChange={(event) => actions.updateExtraHeading(section.id, event.target.value)}
            className={INPUT}
          />
        </Field>
        <button
          type="button"
          onClick={() => actions.removeExtraSection(section.id)}
          className="inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium text-text-secondary transition-colors hover:bg-danger-soft hover:text-danger"
        >
          <Trash2 size={14} aria-hidden="true" /> Remove section
        </button>
      </div>
      <BulletList
        lines={section.lines || []}
        label="Lines"
        placeholder="Write here…"
        ariaLabel={`${section.heading || 'Section'} line`}
        onChange={(line, text) => actions.updateLine(section.id, line.id, { text, kind: 'bullet' })}
        onRemove={(line) => actions.removeExtraLine(section.id, line.id)}
        onAdd={() => actions.addExtraLine(section.id)}
        addLabel="Add line"
      />
    </SectionShell>
  );
}
