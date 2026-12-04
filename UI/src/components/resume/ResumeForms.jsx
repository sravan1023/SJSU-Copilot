import { useEffect, useRef } from 'react';
import { Calendar, ChevronDown, ChevronUp, FileText, GripVertical, Plus, Sparkles, Trash2 } from 'lucide-react';

const INPUT =
  'w-full min-w-0 border-0 border-b border-border-color bg-transparent px-0 py-1.5 text-[16px] text-text-primary outline-none transition-colors placeholder:text-text-secondary/70 hover:border-text-secondary/70 focus:outline-none xl:text-[15px]';
const TEXTAREA =
  'min-h-24 w-full resize-y border-0 border-b border-border-color bg-transparent px-0 py-1.5 text-[16px] leading-relaxed text-text-primary outline-none transition-colors placeholder:text-text-secondary/70 hover:border-text-secondary/70 focus:outline-none xl:text-[15px]';

const ENTRY = 'rounded-2xl border border-border-color bg-bg-surface p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_28px_-24px_rgba(16,24,40,0.25)]';
const SMALL_ACTION =
  'inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary';
const ADD_BUTTON =
  'inline-flex h-8 items-center gap-1.5 rounded-md border border-dashed border-border-color px-2.5 text-[11px] font-medium text-text-secondary transition-colors hover:border-text-secondary hover:text-text-primary';
const ADD_PILL =
  'w-full rounded-full border border-dashed border-border-color py-3 text-[13px] font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary-soft/30';

function Field({ label, children, className = '' }) {
  return (
    <label className={`group/field relative flex min-w-0 flex-col gap-1.5 ${className}`}>
      <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-text-secondary transition-colors group-focus-within/field:text-primary">
        {label}
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-10 rounded-t-[6px] bg-gradient-to-t from-primary/[0.09] to-transparent opacity-0 transition-opacity duration-200 group-focus-within/field:opacity-100"
      />
      {children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left scale-x-0 bg-primary shadow-[0_0_10px_rgba(47,128,237,0.45)] transition-transform duration-300 group-focus-within/field:scale-x-100"
      />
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
      className="m-0 min-w-0 flex-1 resize-none overflow-hidden border-0 bg-transparent p-0 text-[12.5px] leading-relaxed text-text-primary outline-none placeholder:text-text-secondary"
    />
  );
}

function EntryControls({ onUp, onDown, upDisabled, downDisabled, onRemove, label }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      <button type="button" onClick={onUp} disabled={upDisabled} aria-label={`Move ${label} up`} className={SMALL_ACTION}>
        <ChevronUp size={13} aria-hidden="true" />
      </button>
      <button type="button" onClick={onDown} disabled={downDisabled} aria-label={`Move ${label} down`} className={SMALL_ACTION}>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${label}`}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-danger-soft hover:text-danger"
      >
        <Trash2 size={13} aria-hidden="true" />
      </button>
    </span>
  );
}

function EntryHeader({ title, subtitle, children }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="flex min-w-0 items-start gap-2">
        <GripVertical size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-text-secondary/60" />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-text-primary">{title || 'Untitled entry'}</p>
          {subtitle && <p className="truncate text-[11px] text-text-secondary">{subtitle}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

function SectionShell({ title, subtitle, children }) {
  return (
    <section className="pb-10">
      <h3 className="font-display text-[34px] font-normal leading-none tracking-tight text-text-primary">
        {title}
      </h3>
      {subtitle && <p className="mt-1.5 text-[12px] text-text-secondary">{subtitle}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

// ── Rail ─────────────────────────────────────────────────────────────────────

export function SectionRail({ items, active, onSelect, onAdd, onUpload, onImportLatex, onPaste, onBlank, onTailor, tailorLabel, uploading, tailorBusy }) {
  return (
    <aside className="hidden xl:sticky xl:top-4 xl:flex xl:max-h-[calc(100vh-2rem)] xl:flex-col xl:gap-4 xl:self-start xl:overflow-y-auto xl:pr-1">
      <nav aria-label="Resume sections">
        <ul className="space-y-0.5">
          {items.map((item) => {
            const Icon = item.icon;
            const selected = active === item.key;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => onSelect(item.key)}
                  aria-current={selected ? 'true' : undefined}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[14px] transition-colors ${
                    selected
                      ? 'bg-primary-soft/60 font-medium text-primary'
                      : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                  }`}
                >
                  <Icon size={18} aria-hidden="true" className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.count > 0 && (
                    <span className="shrink-0 text-[12px] font-medium text-text-secondary">
                      {item.count}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={onAdd} className="mt-3 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[14px] font-medium text-primary hover:bg-primary-soft/40">
          <Plus size={16} aria-hidden="true" /> Add section
        </button>
        <p className="mt-4 px-3 text-[12px] leading-relaxed text-text-secondary">
          Pick a section to edit it. Changes save automatically.
        </p>
      </nav>

      <div className="border-t border-border-color pt-3">
        <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">Source</p>
        <div className="mt-2 grid gap-1">
          <button
            type="button"
            onClick={onUpload}
            disabled={uploading}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border-color text-[11px] font-medium text-text-primary transition-colors hover:border-text-secondary disabled:opacity-50"
          >
            <Plus size={12} aria-hidden="true" /> {uploading ? 'Reading PDF…' : 'Upload PDF'}
          </button>
          <button
            type="button"
            onClick={onImportLatex}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border-color text-[11px] font-medium text-text-primary transition-colors hover:border-text-secondary"
          >
            <FileText size={12} aria-hidden="true" /> Upload .tex
          </button>
          <button
            type="button"
            onClick={onPaste}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border-color text-[11px] font-medium text-text-primary transition-colors hover:border-text-secondary"
          >
            <FileText size={12} aria-hidden="true" /> Paste text
          </button>
          <button type="button" onClick={onBlank} className="text-[11px] font-medium text-text-secondary hover:text-text-primary">
            Start blank
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={onTailor}
        disabled={tailorBusy}
        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-primary/25 bg-primary-soft/40 px-3 py-2.5 text-[12px] font-medium text-primary transition-colors hover:bg-primary-soft/60 disabled:opacity-50"
      >
        <Sparkles size={13} aria-hidden="true" />
        {tailorBusy ? 'Loading role…' : tailorLabel || 'Tailor with Copilot'}
      </button>
    </aside>
  );
}

export function MobileSectionBar({ items, active, onSelect, onAdd }) {
  return (
    <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1 xl:hidden" role="tablist" aria-label="Resume sections">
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
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors ${
              selected
                ? 'border-primary bg-primary-soft/60 text-primary'
                : 'border-border-color bg-bg-surface text-text-secondary hover:text-text-primary'
            }`}
          >
            <Icon size={12} aria-hidden="true" />
            {item.label}
          </button>
        );
      })}
      <button
        type="button"
        onClick={onAdd}
        aria-label="Add section"
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-border-color px-3 py-1.5 text-[11px] font-medium text-text-secondary hover:text-text-primary"
      >
        <Plus size={12} aria-hidden="true" /> Add
      </button>
    </div>
  );
}

// ── Profile ──────────────────────────────────────────────────────────────────

export function ProfileEditor({ contact, linkedin, github, portfolio, summary, onSummaryChange, actions }) {
  return (
    <SectionShell
      kicker="Profile"
      title="Profile"
      description="The header line of the compiled PDF. Recruiters and applicant systems read this first."
    >
      <div className="grid gap-5 2xl:grid-cols-2">
        <Field label="Full name" className="xl:col-span-2">
          <input
            value={contact.name || ''}
            onChange={(event) => actions.setContactField('name', event.target.value)}
            placeholder="Rishith Saginala"
            className={INPUT}
          />
        </Field>
        <Field label="Email">
          <input
            type="email"
            value={contact.email || ''}
            onChange={(event) => actions.setContactField('email', event.target.value)}
            placeholder="you@sjsu.edu"
            className={INPUT}
          />
        </Field>
        <Field label="Phone">
          <input
            value={contact.phone || ''}
            onChange={(event) => actions.setContactField('phone', event.target.value)}
            placeholder="(408) 555-0100"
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
      <div className="mt-8">
        <Field label="Summary">
          <textarea
            value={summary}
            onChange={(event) => onSummaryChange(event.target.value)}
            rows={3}
            placeholder="Software engineer who builds fast, reliable web apps."
            className={TEXTAREA}
          />
        </Field>
      </div>
      <p className="mt-8 text-[11px] text-text-secondary">**bold** · *italic* · __underline__</p>
    </SectionShell>
  );
}

// ── Summary ──────────────────────────────────────────────────────────────────

export function SummaryEditor({ value, onChange }) {
  return (
    <SectionShell
      kicker="Summary"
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
  const countLabel = `${blocks.length} ${blocks.length === 1 ? 'entry' : 'entries'}`;
  return (
    <SectionShell title="Education" subtitle={countLabel}>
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
            <article
              key={block.entryLine.id}
              className="rounded-2xl border border-border-color bg-bg-surface p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_28px_-24px_rgba(16,24,40,0.25)]"
            >
              <div className="flex items-center gap-2">
                <GripVertical size={15} aria-hidden="true" className="shrink-0 text-text-secondary/60" />
                <input
                  value={parsed.institution}
                  onChange={(event) =>
                    actions.updateEntryField(pattern, index, 'institution', event.target.value, 'education')
                  }
                  placeholder="School"
                  aria-label="School"
                  className="min-w-0 flex-1 bg-transparent text-[15px] font-semibold text-text-primary outline-none placeholder:text-text-secondary"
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

              <div className="mt-4 grid gap-5 xl:grid-cols-2">
                <Field label="Degree" className="xl:col-span-2">
                  <input
                    value={parsed.degree}
                    onChange={(event) =>
                      actions.updateEntryField(pattern, index, 'degree', event.target.value, 'education')
                    }
                    placeholder="B.S. in Computer Science"
                    className={INPUT}
                  />
                </Field>
                <Field label="Location">
                  <input
                    value={parsed.location}
                    onChange={(event) =>
                      actions.updateEntryField(pattern, index, 'location', event.target.value, 'education')
                    }
                    placeholder="San Jose, CA"
                    className={INPUT}
                  />
                </Field>
                <Field label="GPA">
                  <input
                    value={gpa}
                    onChange={(event) => actions.setEducationGpa(pattern, index, event.target.value, baseDegree)}
                    placeholder="3.9 / 4.0"
                    className={INPUT}
                  />
                </Field>
                <Field label="Start date">
                  <div className="relative">
                    <input
                      value={start}
                      onChange={(event) =>
                        actions.setEducationRange(pattern, index, event.target.value, end)
                      }
                      placeholder="Sep 2024"
                      className={`${INPUT} pr-7`}
                    />
                    <Calendar size={14} aria-hidden="true" className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-text-secondary" />
                  </div>
                </Field>
                <Field label="End date">
                  <div className="relative">
                    <input
                      value={end}
                      onChange={(event) =>
                        actions.setEducationRange(pattern, index, start, event.target.value)
                      }
                      placeholder="Jun 2028"
                      className={`${INPUT} pr-7`}
                    />
                    <Calendar size={14} aria-hidden="true" className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-text-secondary" />
                  </div>
                </Field>
                <Field label="Relevant coursework" className="xl:col-span-2">
                  <input
                    value={coursework}
                    onChange={(event) =>
                      actions.setEducationDetail(pattern, index, 'coursework', event.target.value)
                    }
                    placeholder="Data Structures, Operating Systems"
                    className={INPUT}
                  />
                </Field>
                <Field label="Involvement" className="xl:col-span-2">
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
        <button
          type="button"
          onClick={() => actions.addEntryBlock(pattern, 'Education')}
          className="w-full rounded-full border border-dashed border-border-color py-3 text-[13px] font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary-soft/30"
        >
          + Add education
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
  title = 'Roles and impact',
  description = 'Company, role, dates, then 2–4 bullets. Start every bullet with a verb and put the number where you can.',
  addLabel = 'Add role',
  companyLabel = 'Company',
  companyPlaceholder = 'Google',
  rolePlaceholder = 'Software Engineering Intern',
}) {
  return (
    <SectionShell
      kicker={kicker}
      title={title}
      subtitle={`${blocks.length} ${blocks.length === 1 ? 'entry' : 'entries'}`}
      description={description}
    >
      <div className="space-y-3">
        {blocks.map((block, index) => {
          const parsed = actions.parseExperienceLine(block.entryLine.text || '');
          const range = parsed.dates.split(/\s*(?:--|–|—)\s*/);
          const startDate = range[0] || '';
          const endDate = range.slice(1).join(' - ') || '';
          return (
            <article key={block.entryLine.id} className={ENTRY}>
              <EntryHeader
                title={parsed.company || 'Company'}
                subtitle={[parsed.role, parsed.dates].filter(Boolean).join(' · ')}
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
              <div className="mt-4 grid gap-5 xl:grid-cols-2">
                <Field label="Role">
                  <input
                    value={parsed.role}
                    onChange={(event) => actions.updateEntryField(pattern, index, 'role', event.target.value, 'experience')}
                    placeholder={rolePlaceholder}
                    className={INPUT}
                  />
                </Field>
                <Field label={companyLabel}>
                  <input
                    value={parsed.company}
                    onChange={(event) => actions.updateEntryField(pattern, index, 'company', event.target.value, 'experience')}
                    placeholder={companyPlaceholder}
                    className={INPUT}
                  />
                </Field>
                <Field label="Location">
                  <input
                    value={parsed.location}
                    onChange={(event) => actions.updateEntryField(pattern, index, 'location', event.target.value, 'experience')}
                    placeholder="Durham, NC"
                    className={INPUT}
                  />
                </Field>
                <Field label="Start date">
                  <div className="relative">
                    <input
                      value={startDate}
                      onChange={(event) => actions.setEntryRange(pattern, index, event.target.value, endDate, 'experience')}
                      placeholder="May 2026"
                      className={`${INPUT} pr-7`}
                    />
                    <Calendar size={14} aria-hidden="true" className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-text-secondary" />
                  </div>
                </Field>
                <Field label="End date">
                  <div className="relative">
                    <input
                      value={endDate}
                      onChange={(event) => actions.setEntryRange(pattern, index, startDate, event.target.value, 'experience')}
                      placeholder="Aug. 2026"
                      className={`${INPUT} pr-7`}
                    />
                    <Calendar size={14} aria-hidden="true" className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-text-secondary" />
                  </div>
                </Field>
              </div>
              <ul className="mt-3 space-y-1.5">
                {block.details.map((line) => (
                  <li key={line.id} className="flex items-start gap-1.5 rounded-md bg-bg-surface px-2 py-1.5">
                    <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-text-secondary" />
                    <LineInput
                      value={line.text}
                      onChange={(event) => actions.updateLine(sectionId, line.id, { text: event.target.value, kind: 'bullet' })}
                      onEnter={() => actions.addDetailLine(pattern, kicker, index)}
                      placeholder="What did you build, measure, or improve?"
                      ariaLabel="Role bullet"
                    />
                    <button
                      type="button"
                      onClick={() => actions.removeDetailLine(pattern, line.id)}
                      aria-label="Remove bullet"
                      className="shrink-0 rounded p-0.5 text-text-secondary hover:text-danger"
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => actions.addDetailLine(pattern, kicker, index)} className={`${ADD_BUTTON} mt-2`}>
                <Plus size={11} aria-hidden="true" /> Add bullet
              </button>
            </article>
          );
        })}
        <button type="button" onClick={() => actions.addEntryBlock(pattern, kicker)} className={ADD_PILL}>
          + {addLabel}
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
      kicker="Projects"
      title="Projects"
      subtitle={`${blocks.length} ${blocks.length === 1 ? 'entry' : 'entries'}`}
    >
      <div className="space-y-3">
        {blocks.map((block, index) => {
          const parsed = actions.parseProjectLine(block.entryLine.text || '');
          const range = parsed.dates.split(/\s*(?:--|–|—)\s*/);
          const startDate = range[0] || '';
          const endDate = range.slice(1).join(' - ') || '';
          return (
            <article key={block.entryLine.id} className={ENTRY}>
              <EntryHeader title={parsed.name || 'Project'} subtitle={parsed.dates}>
                <EntryControls
                  label="project"
                  upDisabled={index === 0}
                  downDisabled={index === blocks.length - 1}
                  onUp={() => actions.moveEntryBlock(pattern, index, -1)}
                  onDown={() => actions.moveEntryBlock(pattern, index, 1)}
                  onRemove={() => actions.removeEntryBlock(pattern, index)}
                />
              </EntryHeader>
              <div className="mt-4 grid gap-5 xl:grid-cols-2">
                <Field label="Name">
                  <input
                    value={parsed.name}
                    onChange={(event) => actions.updateEntryField(pattern, index, 'name', event.target.value, 'project')}
                    placeholder="SJSU Copilot"
                    className={INPUT}
                  />
                </Field>
                <Field label="Tech stack">
                  <input
                    value={parsed.context}
                    onChange={(event) => actions.updateEntryField(pattern, index, 'context', event.target.value, 'project')}
                    placeholder="React, FastAPI, Supabase"
                    className={INPUT}
                  />
                </Field>
                <Field label="Start date">
                  <div className="relative">
                    <input
                      value={startDate}
                      onChange={(event) => actions.setEntryRange(pattern, index, event.target.value, endDate, 'project')}
                      placeholder="June 2026"
                      className={`${INPUT} pr-7`}
                    />
                    <Calendar size={14} aria-hidden="true" className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-text-secondary" />
                  </div>
                </Field>
                <Field label="End date">
                  <div className="relative">
                    <input
                      value={endDate}
                      onChange={(event) => actions.setEntryRange(pattern, index, startDate, event.target.value, 'project')}
                      placeholder="Present"
                      className={`${INPUT} pr-7`}
                    />
                    <Calendar size={14} aria-hidden="true" className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-text-secondary" />
                  </div>
                </Field>
              </div>
              <div className="mt-3 space-y-2">
                {(block.entryLine.links || []).map((link, linkIndex) => (
                  <div key={linkIndex} className="flex flex-wrap items-center gap-2">
                    <input
                      value={link.label || ''}
                      onChange={(event) => actions.updateProjectLink(index, linkIndex, 'label', event.target.value)}
                      placeholder="Live Demo"
                      className={`${INPUT} w-28`}
                    />
                    <input
                      value={link.url || ''}
                      onChange={(event) => actions.updateProjectLink(index, linkIndex, 'url', event.target.value)}
                      placeholder="https://…"
                      className={`${INPUT} min-w-[12rem] flex-1`}
                    />
                    <button
                      type="button"
                      onClick={() => actions.removeProjectLink(index, linkIndex)}
                      aria-label="Remove project link"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md text-text-secondary hover:bg-danger-soft hover:text-danger"
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                ))}
                <button type="button" onClick={() => actions.addProjectLink(index)} className={ADD_BUTTON}>
                  <Plus size={11} aria-hidden="true" /> Add link
                </button>
              </div>
              <ul className="mt-3 space-y-1.5">
                {block.details.map((line) => (
                  <li key={line.id} className="flex items-start gap-1.5 rounded-md bg-bg-surface px-2 py-1.5">
                    <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-text-secondary" />
                    <LineInput
                      value={line.text}
                      onChange={(event) => actions.updateLine(sectionId, line.id, { text: event.target.value, kind: 'bullet' })}
                      onEnter={() => actions.addDetailLine(pattern, 'Projects', index)}
                      placeholder="What does it do, and what did you use to build it?"
                      ariaLabel="Project bullet"
                    />
                    <button
                      type="button"
                      onClick={() => actions.removeDetailLine(pattern, line.id)}
                      aria-label="Remove bullet"
                      className="shrink-0 rounded p-0.5 text-text-secondary hover:text-danger"
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => actions.addDetailLine(pattern, 'Projects', index)} className={`${ADD_BUTTON} mt-2`}>
                <Plus size={11} aria-hidden="true" /> Add bullet
              </button>
            </article>
          );
        })}
        <button type="button" onClick={() => actions.addEntryBlock(pattern, 'Projects')} className={ADD_PILL}>
          + Add project
        </button>
      </div>
    </SectionShell>
  );
}

// ── Skills ───────────────────────────────────────────────────────────────────

export function SkillsEditor({ lines, actions }) {
  return (
    <SectionShell
      kicker="Skills"
      title="Skills"
      subtitle={`${lines.length} ${lines.length === 1 ? 'entry' : 'entries'}`}
    >
      <div className="space-y-3">
        {lines.map((line) => {
          const colon = line.text.indexOf(':');
          const category = colon > 0 ? line.text.slice(0, colon).trim() : '';
          const items = colon > 0 ? line.text.slice(colon + 1).trim() : line.text;
          return (
            <article key={line.id} className={ENTRY}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[15px] font-semibold text-text-primary">
                  {category || 'Skill group'}
                </p>
                <button
                  type="button"
                  onClick={() => actions.removeSkillRow(line.id)}
                  aria-label="Remove skill group"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary hover:bg-danger-soft hover:text-danger"
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              </div>
              <div className="mt-4 grid gap-5 xl:grid-cols-2">
                <Field label="Category">
                  <input
                    value={category}
                    onChange={(event) => actions.updateSkillRow(line.id, 'category', event.target.value)}
                    placeholder="Languages"
                    aria-label="Skill category"
                    className={INPUT}
                  />
                </Field>
                <Field label="Skills" className="xl:col-span-2">
                  <input
                    value={items}
                    onChange={(event) => actions.updateSkillRow(line.id, 'items', event.target.value)}
                    placeholder="TypeScript, Python, Go"
                    aria-label="Skills"
                    className={INPUT}
                  />
                </Field>
              </div>
            </article>
          );
        })}
        <button type="button" onClick={actions.addSkillRow} className={ADD_PILL}>
          + Add skill group
        </button>
      </div>
    </SectionShell>
  );
}

// ── Awards ───────────────────────────────────────────────────────────────────

export function AwardsEditor({ blocks, actions }) {
  return (
    <SectionShell
      kicker="Awards"
      title="Awards & Certifications"
      subtitle={`${blocks.length} ${blocks.length === 1 ? 'entry' : 'entries'}`}
    >
      <div className="space-y-3">
        {blocks.map((block, index) => {
          const parsed = actions.parseAwardLine(block.entryLine.text || '');
          return (
            <article key={block.entryLine.id} className={ENTRY}>
              <div className="flex items-center justify-between gap-2">
                <input
                  value={parsed.title}
                  onChange={(event) => actions.updateAwardField(index, 'title', event.target.value)}
                  placeholder="Award or certification"
                  aria-label="Award name"
                  className="min-w-0 flex-1 bg-transparent text-[15px] font-semibold text-text-primary outline-none placeholder:text-text-secondary"
                />
                <EntryControls
                  label="award"
                  upDisabled={index === 0}
                  downDisabled={index === blocks.length - 1}
                  onUp={() => actions.moveEntryBlock(/^(awards?|honors?)$/i, index, -1)}
                  onDown={() => actions.moveEntryBlock(/^(awards?|honors?)$/i, index, 1)}
                  onRemove={() => actions.removeAward(index)}
                />
              </div>
              <div className="mt-4 grid gap-5 xl:grid-cols-2">
                <Field label="Date">
                  <input
                    value={parsed.year}
                    onChange={(event) => actions.updateAwardField(index, 'year', event.target.value)}
                    placeholder="May 2023"
                    className={INPUT}
                  />
                </Field>
                <Field label="Issued by">
                  <input
                    value={parsed.org}
                    onChange={(event) => actions.updateAwardField(index, 'org', event.target.value)}
                    placeholder="Amazon Web Services"
                    className={INPUT}
                  />
                </Field>
              </div>
            </article>
          );
        })}
        <button type="button" onClick={actions.addAward} className={ADD_PILL}>
          + Add award
        </button>
      </div>
    </SectionShell>
  );
}

// ── Publications ─────────────────────────────────────────────────────────────

export function PublicationsEditor({ lines, actions }) {
  return (
    <SectionShell
      kicker="Publications"
      title="Publications"
      subtitle={`${lines.length} ${lines.length === 1 ? 'entry' : 'entries'}`}
    >
      <div className="space-y-2">
        {lines.map((line) => (
          <div key={line.id} className="rounded-lg border border-border-color bg-bg-main p-2">
            <div className="flex items-start gap-2">
              <textarea
                value={line.text || ''}
                onChange={(event) => actions.updatePublicationText(line.id, event.target.value)}
                rows={2}
                placeholder="R. Conde, J. Smith, “Purging caches at the edge,” Proc. NSDI, 2025."
                aria-label="Publication citation"
                className={TEXTAREA}
              />
              <button
                type="button"
                onClick={() => actions.removePublication(line.id)}
                aria-label="Remove publication"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-danger-soft hover:text-danger"
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </div>
            <input
              value={line.links?.[0]?.url || ''}
              onChange={(event) => actions.updatePublicationUrl(line.id, event.target.value)}
              placeholder="DOI or URL (optional)"
              aria-label="Publication link"
              className={`${INPUT} mt-2`}
            />
          </div>
        ))}
        <button type="button" onClick={actions.addPublication} className={ADD_PILL}>
          + Add publication
        </button>
      </div>
    </SectionShell>
  );
}

// ── Interests ────────────────────────────────────────────────────────────────

export function InterestsEditor({ value, onChange }) {
  return (
    <SectionShell
      kicker="Interests"
      title="Interests"
    >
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
      kicker="Custom section"
      title={section.heading || 'New section'}
      description="Anything that doesn’t fit above: publications, leadership, volunteering."
    >
      <div className="flex flex-wrap items-end gap-2">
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
          className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-text-secondary hover:text-danger"
        >
          <Trash2 size={12} aria-hidden="true" /> Remove section
        </button>
      </div>
      <ul className="mt-3 space-y-1.5">
        {(section.lines || []).map((line) => (
          <li key={line.id} className="flex items-start gap-1.5 rounded-md bg-bg-main px-2 py-1.5">
            <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-text-secondary" />
            <LineInput
              value={line.text}
              onChange={(event) => actions.updateLine(section.id, line.id, { text: event.target.value, kind: 'bullet' })}
              placeholder="Write here…"
              ariaLabel={`${section.heading} line`}
            />
            <button
              type="button"
              onClick={() => actions.removeExtraLine(section.id, line.id)}
              aria-label="Remove line"
              className="shrink-0 rounded p-0.5 text-text-secondary hover:text-danger"
            >
              <Trash2 size={11} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => actions.addExtraLine(section.id)}
        className={`${ADD_BUTTON} mt-2`}
      >
        <Plus size={11} aria-hidden="true" /> Add line
      </button>
    </SectionShell>
  );
}

