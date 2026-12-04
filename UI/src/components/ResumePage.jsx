import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileCode,
  FileText,
  Github,
  Linkedin,
  Loader2,
  Mail,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { authedJsonHeaders } from '../services/authToken';
import { extractLines } from '../degreeProgress/parse/extractText';
import { fetchJobDetail } from '../internAlerts/lib/api';
import { loadTracked, plainText } from '../internAlerts/lib/jobDisplay';
import {
  createLine,
  createSection,
  emptyResume,
  isResumeEmpty,
  normalizeResumeContent,
  parseResumeText,
  resumeToLatexPayload,
  resumeToHtml,
  resumeToText,
} from '../resume/resumeContent';
import { supabase } from '../supabaseClient';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

// The paper is a Jake's Resume document. This theme only styles the editable
// surface; the exported PDF is compiled from the real LaTeX template.
const EDIT_THEME = {
  fontFamily: "'Times New Roman', Georgia, serif",
  nameSize: '30px',
  headingSize: '11px',
  bodySize: '12px',
  lineHeight: 1.45,
  ink: '#111111',
  accent: '#171717',
  rule: '#8b8b8b',
  pad: '2.6rem',
};

const INPUT =
  'h-9 w-full rounded-md border border-border-color bg-bg-main px-3 text-[13px] text-text-primary placeholder:text-text-secondary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const TEXTAREA =
  'w-full resize-y rounded-md border border-border-color bg-bg-main px-3 py-2 text-[13px] leading-relaxed text-text-primary placeholder:text-text-secondary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

function Field({ label, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
        {label}
      </span>
      {children}
    </label>
  );
}

function LineInput({
  value,
  onChange,
  onEnter,
  onBackspaceEmpty,
  placeholder,
  ariaLabel,
  className = '',
  style,
}) {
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
  }, [value, style?.fontSize, style?.lineHeight]);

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
        if (event.key === 'Backspace' && !value) {
          event.preventDefault();
          onBackspaceEmpty?.();
        }
      }}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={`m-0 min-w-0 flex-1 resize-none overflow-hidden border-0 bg-transparent p-0 outline-none placeholder:text-[#a3a3a3] ${className}`}
      style={style}
    />
  );
}

function linePlaceholder(section, line) {
  const heading = section.heading.toLowerCase();
  if (line.kind === 'entry') {
    if (heading.includes('education')) return 'School, degree — dates';
    if (heading.includes('project')) return 'Project name — dates';
    return 'Role, company — dates';
  }
  if (line.kind === 'plain') {
    if (heading.includes('summary')) return 'Write a short summary…';
    if (heading.includes('skill')) return 'Python, React, SQL…';
    return 'Write here…';
  }
  return 'Achievement or responsibility';
}

function JakeSection({ title, children }) {
  return (
    <section className="mt-4">
      <h2
        className="border-b border-[#8b8b8b] pb-0.5 text-[11px] font-bold"
        style={{ fontVariantCaps: 'small-caps' }}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

function Bullets({ items }) {
  if (!items?.length) return null;
  return (
    <ul className="ml-4 mt-0.5 list-disc space-y-0.5 text-[11.5px] leading-snug">
      {items.filter(Boolean).map((item, index) => (
        <li key={`${item}-${index}`}>{item}</li>
      ))}
    </ul>
  );
}

/** A close HTML rendering of the Jake's Resume PDF, using the same mapped payload. */
function JakeResumePreview({ content }) {
  const data = resumeToLatexPayload(content);
  const linkedin = data.linkedin?.replace(/^https?:\/\//, '');
  const github = data.github?.replace(/^https?:\/\//, '');

  return (
    <article
      className="resume-paper mx-auto w-full max-w-[8.5in] bg-white px-10 py-10 text-[#111] shadow-[0_1px_3px_rgba(16,24,40,0.08),0_18px_40px_-24px_rgba(16,24,40,0.28)]"
      style={{ fontFamily: "'Times New Roman', Georgia, serif" }}
      aria-label="Jake's Resume preview"
    >
      <header className="text-center">
        <h1
          className="text-[30px] font-bold leading-tight"
          style={{ fontVariantCaps: 'small-caps' }}
        >
          {data.name || 'Your Name'}
        </h1>
        {data.contact_line && <p className="mt-0.5 text-[11px]">{data.contact_line}</p>}
        {(data.email || linkedin || github) && (
          <div className="mt-0.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[11px]">
            {data.email && (
              <a
                href={`mailto:${data.email}`}
                className="inline-flex items-center gap-1 hover:underline"
              >
                <Mail size={11} aria-hidden="true" />
                {data.email}
              </a>
            )}
            {linkedin && (
              <a
                href={data.linkedin}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:underline"
              >
                <Linkedin size={11} aria-hidden="true" />
                {linkedin}
              </a>
            )}
            {github && (
              <a
                href={data.github}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:underline"
              >
                <Github size={11} aria-hidden="true" />
                {github}
              </a>
            )}
          </div>
        )}
      </header>

      {data.summary && (
        <JakeSection title="Summary">
          <p className="mt-1 text-[11.5px] leading-relaxed">{data.summary}</p>
        </JakeSection>
      )}

      {data.education.length > 0 && (
        <JakeSection title="Education">
          {data.education.map((entry) => (
            <div key={`${entry.institution}-${entry.dates}`} className="mt-2">
              <div className="flex justify-between gap-4">
                <p className="text-[12px] font-bold">{entry.institution}</p>
                <p className="text-[11px] font-semibold">{entry.location}</p>
              </div>
              <div className="flex justify-between gap-4">
                <p className="text-[11.5px] italic">{entry.degree}</p>
                <p className="text-[11px] italic">{entry.dates}</p>
              </div>
              <Bullets items={entry.details} />
            </div>
          ))}
        </JakeSection>
      )}

      {data.experience.length > 0 && (
        <JakeSection title="Work Experience">
          {data.experience.map((entry) => (
            <div key={`${entry.company}-${entry.dates}`} className="mt-2">
              <div className="flex justify-between gap-4">
                <p className="text-[12px] font-bold">{entry.company}</p>
                <p className="text-[11px] font-semibold">{entry.dates}</p>
              </div>
              <div className="flex justify-between gap-4">
                <p className="text-[11.5px] italic">{entry.role}</p>
                <p className="text-[11px] italic">{entry.location}</p>
              </div>
              <Bullets items={entry.bullets} />
            </div>
          ))}
        </JakeSection>
      )}

      {data.projects.length > 0 && (
        <JakeSection title="Personal Projects">
          {data.projects.map((entry) => (
            <div key={`${entry.name}-${entry.dates}`} className="mt-2">
              <div className="flex justify-between gap-4">
                <p className="text-[12px] font-bold">
                  {entry.name}
                  {entry.context && (
                    <span className="font-normal italic"> | {entry.context}</span>
                  )}
                </p>
                <p className="text-[11px] font-semibold">{entry.dates}</p>
              </div>
              <Bullets items={entry.bullets} />
            </div>
          ))}
        </JakeSection>
      )}

      {data.awards.length > 0 && (
        <JakeSection title="Awards & Honors">
          {data.awards.map((entry) => (
            <div
              key={`${entry.title}-${entry.year}`}
              className="mt-1 flex justify-between gap-4"
            >
              <p className="text-[12px] font-bold">
                {entry.title}
                {entry.org && <span className="font-normal italic"> | {entry.org}</span>}
              </p>
              <p className="text-[11px] font-semibold">{entry.year}</p>
            </div>
          ))}
        </JakeSection>
      )}

      {data.skills.length > 0 && (
        <JakeSection title="Technical Skills">
          <div className="mt-0.5 space-y-0.5 text-[11.5px]">
            {data.skills.map((skill) => (
              <p key={`${skill.category}-${skill.items}`}>
                {skill.category && <strong>{skill.category}: </strong>}
                {skill.items}
              </p>
            ))}
          </div>
        </JakeSection>
      )}

      {data.extra_sections.map((section) => (
        <JakeSection key={section.heading} title={section.heading}>
          <Bullets items={section.items} />
        </JakeSection>
      ))}
    </article>
  );
}

export default function ResumePage({ user, onBack, onTailor, onOpenJobBoard }) {
  const [resumeRow, setResumeRow] = useState(null);
  const [content, setContent] = useState(() => emptyResume());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(true);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [tailorKey, setTailorKey] = useState('');
  const [tailorBusy, setTailorBusy] = useState(false);
  const [exporting, setExporting] = useState(null);
  const fileRef = useRef(null);

  const trackedRoles = useMemo(() => {
    const tracked = loadTracked();
    const seen = new Set();
    const roles = [];
    for (const record of Object.values(tracked)) {
      const job = record?.job;
      if (!job?.title || !job?.company || !job?.apply_url || seen.has(job.apply_url)) continue;
      seen.add(job.apply_url);
      roles.push(job);
    }
    return roles;
  }, []);

  const selectedRole =
    trackedRoles.find((job) => job.apply_url === tailorKey) || trackedRoles[0] || null;

  const theme = EDIT_THEME;
  const contactBits = [content.contact.email, content.contact.phone, content.contact.location].filter(
    Boolean,
  );

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setLoading(false);
      return undefined;
    }
    (async () => {
      const { data, error: loadError } = await supabase
        .from('resumes')
        .select('*')
        .eq('user_id', user.id)
        .eq('is_master', true)
        .maybeSingle();
      if (!active) return;
      if (loadError) {
        setError(loadError.message || 'Could not load your resume.');
        setContent(emptyResume());
      } else if (data) {
        setResumeRow(data);
        setContent(normalizeResumeContent(data.content));
        setEditing(false);
      } else {
        setContent(emptyResume());
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const markDirty = () => {
    setDirty(true);
    setStatus('');
    setError('');
  };

  const setContact = (field, value) => {
    setContent((current) => ({
      ...current,
      contact: { ...current.contact, [field]: value },
    }));
    markDirty();
  };

  const setLinks = (value) => {
    setContact(
      'links',
      value
        .split(/[\n,·]+/)
        .map((link) => link.trim())
        .filter(Boolean),
    );
  };

  const updateSection = (id, patch) => {
    setContent((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === id ? { ...section, ...patch } : section,
      ),
    }));
    markDirty();
  };

  const addSection = () => {
    setContent((current) => ({
      ...current,
      sections: [
        ...current.sections,
        createSection('New section', [createLine('', 'bullet')]),
      ],
    }));
    markDirty();
  };

  const removeSection = (id) => {
    if (!window.confirm('Remove this section? You can add it back later.')) return;
    setContent((current) => ({
      ...current,
      sections: current.sections.filter((section) => section.id !== id),
    }));
    markDirty();
  };

  const moveSection = (index, direction) => {
    setContent((current) => {
      const next = [...current.sections];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...current, sections: next };
    });
    markDirty();
  };

  const updateLine = (sectionId, lineId, patch) => {
    setContent((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === sectionId
          ? {
              ...section,
              lines: section.lines.map((line) =>
                line.id === lineId ? { ...line, ...patch } : line,
              ),
            }
          : section,
      ),
    }));
    markDirty();
  };

  const addLine = (sectionId, kind = 'bullet') => {
    setContent((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === sectionId
          ? { ...section, lines: [...section.lines, createLine('', kind)] }
          : section,
      ),
    }));
    markDirty();
  };

  const addLineAfter = (sectionId, lineId) => {
    setContent((current) => ({
      ...current,
      sections: current.sections.map((section) => {
        if (section.id !== sectionId) return section;
        const index = section.lines.findIndex((line) => line.id === lineId);
        if (index < 0) return section;
        const lines = [...section.lines];
        lines.splice(index + 1, 0, createLine('', 'bullet'));
        return { ...section, lines };
      }),
    }));
    markDirty();
  };

  const removeLine = (sectionId, lineId) => {
    setContent((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === sectionId
          ? { ...section, lines: section.lines.filter((line) => line.id !== lineId) }
          : section,
      ),
    }));
    markDirty();
  };

  const moveLine = (sectionId, index, direction) => {
    setContent((current) => ({
      ...current,
      sections: current.sections.map((section) => {
        if (section.id !== sectionId) return section;
        const next = [...section.lines];
        const target = index + direction;
        if (target < 0 || target >= next.length) return section;
        [next[index], next[target]] = [next[target], next[index]];
        return { ...section, lines: next };
      }),
    }));
    markDirty();
  };

  const save = async () => {
    if (!user?.id || saving) return;
    if (isResumeEmpty(content)) {
      setError('Add your name or some experience before saving.');
      return;
    }
    setSaving(true);
    setError('');
    const name = (content.contact?.name || 'My resume').slice(0, 120);
    const payload = { user_id: user.id, name, content, is_master: true };
    try {
      let result;
      if (resumeRow?.id) {
        result = await supabase
          .from('resumes')
          .update({ name, content })
          .eq('id', resumeRow.id)
          .eq('user_id', user.id)
          .select()
          .single();
      } else {
        result = await supabase.from('resumes').insert(payload).select().single();
      }

      if (result.error) {
        if (result.error.code === '23505') {
          const { data: existing } = await supabase
            .from('resumes')
            .select('*')
            .eq('user_id', user.id)
            .eq('is_master', true)
            .maybeSingle();
          if (existing) {
            const retry = await supabase
              .from('resumes')
              .update({ name, content })
              .eq('id', existing.id)
              .eq('user_id', user.id)
              .select()
              .single();
            if (retry.error) throw retry.error;
            setResumeRow(retry.data);
            setDirty(false);
            setStatus('Saved just now');
            return;
          }
        }
        throw result.error;
      }

      setResumeRow(result.data);
      setDirty(false);
      setEditing(false);
      setStatus('Saved just now');
    } catch (saveError) {
      setError(saveError?.message || 'Could not save your resume.');
      setStatus('Not saved');
    } finally {
      setSaving(false);
    }
  };

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError('Keep the PDF under 8 MB.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const lines = await extractLines(await file.arrayBuffer());
      const text = lines.map((line) => line.text).join('\n').trim();
      if (!text) throw new Error('No text found. The PDF may be a scan; paste the text instead.');
      setContent(parseResumeText(text));
      setEditing(true);
      setDirty(true);
      setStatus('Parsed. Review the sections, then save.');
    } catch (uploadError) {
      setError(uploadError?.message || 'Could not read that PDF. Paste the text instead.');
    } finally {
      setUploading(false);
    }
  };

  const applyPastedText = () => {
    const text = pasteText.trim();
    if (!text) return;
    setContent(parseResumeText(text));
    setPasteText('');
    setPasteOpen(false);
    setEditing(true);
    setDirty(true);
    setStatus('Parsed. Review the sections, then save.');
  };

  const startBlank = () => {
    setContent(emptyResume());
    setEditing(true);
    setDirty(true);
    setStatus('Blank resume ready.');
  };

  const exportResume = async (format) => {
    if (!user?.id || exporting) return;
    if (isResumeEmpty(content)) {
      setError('Add something to your resume before exporting it.');
      return;
    }
    setExporting(format);
    setError('');
    setStatus(format === 'pdf' ? 'Compiling Jake’s Resume PDF…' : 'Preparing LaTeX…');
    try {
      const payload = resumeToLatexPayload(content);
      const response = await fetch(`${API_BASE}/api/resume/export`, {
        method: 'POST',
        headers: await authedJsonHeaders(),
        body: JSON.stringify({ ...payload, format }),
      });
      if (!response.ok) {
        let detail = '';
        try {
          const body = await response.json();
          detail = body?.detail || '';
        } catch {
          // Keep the status-based fallback.
        }
        throw new Error(detail || `Export failed (${response.status})`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = format === 'pdf' ? 'jakes-resume.pdf' : 'jakes-resume.tex';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setStatus(format === 'pdf' ? 'Jake’s Resume PDF downloaded' : 'LaTeX file downloaded');
    } catch (exportError) {
      setStatus('');
      setError(
        format === 'pdf'
          ? `PDF compile failed: ${exportError.message}. Download the .tex instead and open it in Overleaf.`
          : `Could not export the LaTeX file: ${exportError.message}`,
      );
    } finally {
      setExporting(null);
    }
  };

  const downloadPdf = () => {
    if (isResumeEmpty(content)) {
      setError('Add something to your resume before downloading it.');
      return;
    }
    const win = window.open('', '_blank');
    if (!win) {
      setError('Allow pop-ups to print or save the PDF.');
      return;
    }
    win.document.open();
    win.document.write(resumeToHtml(content));
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 300);
  };

  const tailor = async () => {
    if (!selectedRole || !onTailor || isResumeEmpty(content)) return;
    setTailorBusy(true);
    setError('');
    try {
      const detail = await fetchJobDetail(selectedRole.id).catch(() => null);
      const description = detail?.description ? plainText(detail.description).slice(0, 3500) : '';
      const prompt = `Here is my current resume:\n\n${resumeToText(content)}\n\nTailor it to this role.\n\nRole: ${selectedRole.title}\nCompany: ${selectedRole.company}\nLocation: ${selectedRole.location || 'Not listed'}\nPosting: ${selectedRole.apply_url}\n\nJob description:\n${description || 'Not available; use the role title and company to make the suggestions.'}\n\nGive me:\n1. Three to five rewritten resume bullets that match the role, using only experience already in my resume.\n2. A short list of missing keywords or skills that would strengthen this application, but only ones I could truthfully claim.\n3. A three-sentence cover letter opening.\n\nDo not invent experience, employers, dates, or skills. Show suggested rewrites as before/after pairs.`;
      onTailor(prompt);
    } catch {
      setError('Could not load that role. Try again from the Job Board.');
    } finally {
      setTailorBusy(false);
    }
  };

  const wrap = 'mx-auto w-full max-w-7xl px-5 md:px-10';
  const statusLabel = saving
    ? 'Saving…'
    : status || (dirty ? 'Unsaved changes' : resumeRow ? 'Saved' : '');
  const visibleSections = editing
    ? content.sections
    : content.sections.filter((section) => section.lines.some((line) => line.text));

  return (
    <section
      aria-labelledby="resume-heading"
      className="flex h-full min-h-0 min-w-0 w-full flex-col bg-bg-main text-text-primary transition-colors duration-300"
    >
      <header className="border-b border-border-color">
        <div className={`${wrap} pt-5 pb-5`}>
          <button
            type="button"
            onClick={onBack}
            className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-sm text-text-secondary transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            Back to chat
          </button>

          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="kicker">Career</p>
              <h2
                id="resume-heading"
                className="mt-1 font-display text-[34px] font-semibold leading-none tracking-tight"
              >
                Resume
              </h2>
              <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-text-secondary">
                A real, ATS-safe resume in Jake&apos;s Resume format. Click any line to edit, then
                export the matching PDF or LaTeX source.
              </p>
              {statusLabel && (
                <p
                  className={`mt-2 text-[12px] ${dirty ? 'text-sjsu-gold' : 'text-text-secondary'}`}
                  aria-live="polite"
                >
                  {statusLabel}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setEditing((value) => !value)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-3 text-[12px] font-medium text-text-primary transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {editing ? <Eye size={14} aria-hidden="true" /> : <Pencil size={14} aria-hidden="true" />}
                {editing ? 'Preview' : 'Edit'}
              </button>
              <button
                type="button"
                onClick={() => exportResume('pdf')}
                disabled={Boolean(exporting) || isResumeEmpty(content)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-3 text-[12px] font-medium text-text-primary transition-colors hover:border-text-secondary disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {exporting === 'pdf' ? (
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download size={14} aria-hidden="true" />
                )}
                {exporting === 'pdf' ? 'Compiling…' : 'Download PDF'}
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving || !dirty || isResumeEmpty(content)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3.5 text-[12px] font-medium text-on-brand transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {saving ? (
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Save size={14} aria-hidden="true" />
                )}
                {saving ? 'Saving…' : 'Save resume'}
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className={`${wrap} py-8`}>
          {error && (
            <div
              role="alert"
              className="mb-6 border-l-2 border-danger bg-danger-soft px-4 py-3 text-sm text-danger"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="animate-pulse space-y-4" aria-label="Loading resume">
              <div className="h-24 rounded-2xl bg-bg-hover" />
              <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
                <div className="h-[70vh] rounded-2xl bg-bg-hover" />
                <div className="h-96 rounded-2xl bg-bg-hover" />
              </div>
            </div>
          ) : (
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
              <div className="min-w-0">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-secondary">
                    Jake's Resume · ATS-safe
                  </p>
                  <p className="text-[11px] text-text-secondary">
                    {editing ? (
                      <>
                        Click any line to edit
                        <span className="hidden sm:inline"> · Enter adds a line</span>
                      </>
                    ) : (
                      'Preview mode'
                    )}
                  </p>
                </div>

                {!resumeRow && isResumeEmpty(content) && (
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-border-color bg-bg-surface px-3 py-2.5">
                    <p className="mr-auto text-[12px] text-text-secondary">
                      Start from your current resume, or type directly on the page.
                    </p>
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-brand px-2.5 text-[11px] font-medium text-on-brand hover:bg-brand-hover"
                    >
                      <Upload size={11} aria-hidden="true" /> Upload
                    </button>
                    <button
                      type="button"
                      onClick={() => setPasteOpen(true)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border-color px-2.5 text-[11px] font-medium text-text-primary hover:border-text-secondary"
                    >
                      <FileText size={11} aria-hidden="true" /> Paste
                    </button>
                    <button
                      type="button"
                      onClick={startBlank}
                      className="text-[11px] font-medium text-text-secondary hover:text-text-primary"
                    >
                      Start blank
                    </button>
                  </div>
                )}

                {editing ? (
                  <div className="overflow-x-auto pb-2">
                  <article
                    className="resume-paper mx-auto w-full max-w-[8.5in] bg-white shadow-[0_1px_3px_rgba(16,24,40,0.08),0_18px_40px_-24px_rgba(16,24,40,0.28)]"
                    aria-label="Resume document"
                    style={{
                      fontFamily: theme.fontFamily,
                      color: theme.ink,
                      padding: theme.pad,
                    }}
                  >
                    <header>
                      {editing ? (
                        <input
                          value={content.contact.name}
                          onChange={(event) => setContact('name', event.target.value)}
                          placeholder="Your name"
                          aria-label="Full name"
                          className="w-full bg-transparent text-center font-bold leading-tight tracking-tight outline-none placeholder:text-[#a3a3a3] focus:bg-[#f3f7fc]"
                          style={{
                            fontSize: theme.nameSize,
                            color: theme.accent,
                            fontVariantCaps: 'small-caps',
                          }}
                        />
                      ) : (
                        <h1
                          className="font-bold leading-tight tracking-tight"
                          style={{ fontSize: theme.nameSize, color: theme.accent }}
                        >
                          {content.contact.name || 'Your name'}
                        </h1>
                      )}

                      {editing ? (
                        <div
                          className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5"
                          style={{ fontSize: theme.bodySize, color: '#444' }}
                        >
                          <input
                            value={content.contact.email}
                            onChange={(event) => setContact('email', event.target.value)}
                            placeholder="email"
                            aria-label="Email"
                            size={Math.max(10, (content.contact.email || 'email').length)}
                            className="min-w-[8ch] bg-transparent outline-none placeholder:text-[#a3a3a3] focus:bg-[#f3f7fc]"
                          />
                          <span aria-hidden="true">·</span>
                          <input
                            value={content.contact.phone}
                            onChange={(event) => setContact('phone', event.target.value)}
                            placeholder="phone"
                            aria-label="Phone"
                            size={Math.max(9, (content.contact.phone || 'phone').length)}
                            className="min-w-[8ch] bg-transparent outline-none placeholder:text-[#a3a3a3] focus:bg-[#f3f7fc]"
                          />
                          <span aria-hidden="true">·</span>
                          <input
                            value={content.contact.location}
                            onChange={(event) => setContact('location', event.target.value)}
                            placeholder="location"
                            aria-label="Location"
                            size={Math.max(8, (content.contact.location || 'location').length)}
                            className="min-w-[8ch] bg-transparent outline-none placeholder:text-[#a3a3a3] focus:bg-[#f3f7fc]"
                          />
                        </div>
                      ) : (
                        <p
                          className="mt-1"
                          style={{ fontSize: theme.bodySize, color: '#444', lineHeight: 1.5 }}
                        >
                          {contactBits.join(' · ') || 'email · phone · location'}
                        </p>
                      )}

                      {editing ? (
                        <input
                          value={(content.contact.links || []).join(' · ')}
                          onChange={(event) => setLinks(event.target.value)}
                          placeholder="linkedin.com/in/you · github.com/you"
                          aria-label="Links"
                          className="mt-0.5 w-full bg-transparent text-[11px] text-[#3c6f9f] outline-none placeholder:text-[#a3a3a3] focus:bg-[#f3f7fc]"
                        />
                      ) : (
                        (content.contact.links || []).length > 0 && (
                          <p className="mt-0.5 text-[11px] text-[#3c6f9f]">
                            {(content.contact.links || []).map((link, index) => (
                              <span key={link}>
                                {index > 0 && ' · '}
                                <a
                                  href={link}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="hover:underline"
                                >
                                  {link.replace(/^https?:\/\//, '')}
                                </a>
                              </span>
                            ))}
                          </p>
                        )
                      )}
                    </header>

                    {visibleSections.map((section, sectionIndex) => (
                      <section key={section.id} className="resume-section group/section mt-5">
                        <div
                          className="flex items-center gap-2 border-b pb-1"
                          style={{ borderColor: theme.rule }}
                        >
                          {editing ? (
                            <input
                              value={section.heading}
                              onChange={(event) =>
                                updateSection(section.id, { heading: event.target.value })
                              }
                              aria-label="Section heading"
                              className="min-w-0 flex-1 bg-transparent font-bold outline-none focus:bg-[#f3f7fc]"
                              style={{
                                fontSize: theme.headingSize,
                                letterSpacing: '0.1em',
                                color: theme.accent,
                                fontVariantCaps: 'small-caps',
                              }}
                            />
                          ) : (
                            <h2
                              className="min-w-0 flex-1 font-bold uppercase"
                              style={{
                                fontSize: theme.headingSize,
                                letterSpacing: '0.1em',
                                color: theme.accent,
                              }}
                            >
                              {section.heading}
                            </h2>
                          )}
                          {editing && (
                            <div className="resume-section-controls flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => moveSection(sectionIndex, -1)}
                                disabled={sectionIndex === 0}
                                aria-label="Move section up"
                                className="rounded p-0.5 text-[#777] hover:bg-[#eef4fb] hover:text-[#111] disabled:opacity-25"
                              >
                                <ChevronUp size={13} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveSection(sectionIndex, 1)}
                                disabled={sectionIndex === content.sections.length - 1}
                                aria-label="Move section down"
                                className="rounded p-0.5 text-[#777] hover:bg-[#eef4fb] hover:text-[#111] disabled:opacity-25"
                              >
                                <ChevronDown size={13} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeSection(section.id)}
                                aria-label="Remove section"
                                className="rounded p-0.5 text-[#777] hover:bg-[#fdecec] hover:text-[#a3261a]"
                              >
                                <Trash2 size={12} aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="mt-1">
                          {section.lines.map((line, lineIndex) => (
                            <div
                              key={line.id}
                              className="resume-line group/line -mx-1 flex items-start gap-1 rounded-sm px-1 transition-colors focus-within:bg-[#f7faff] hover:bg-[#f7faff]"
                            >
                              {line.kind === 'bullet' && (
                                <span
                                  aria-hidden="true"
                                  className="mt-[0.62em] flex h-1 w-1 shrink-0 items-center justify-center rounded-full bg-current"
                                />
                              )}
                              {editing ? (
                                <LineInput
                                  value={line.text}
                                  onChange={(event) =>
                                    updateLine(section.id, line.id, { text: event.target.value })
                                  }
                                  onEnter={() => addLineAfter(section.id, line.id)}
                                  onBackspaceEmpty={() => {
                                    if (section.lines.length > 1) {
                                      removeLine(section.id, line.id);
                                    }
                                  }}
                                  placeholder={linePlaceholder(section, line)}
                                  ariaLabel={`${section.heading} line`}
                                  className={line.kind === 'entry' ? 'font-semibold' : ''}
                                  style={{
                                    fontSize: theme.bodySize,
                                    lineHeight: theme.lineHeight,
                                  }}
                                />
                              ) : (
                                <p
                                  className={`min-w-0 flex-1 ${
                                    line.kind === 'entry' ? 'font-semibold' : ''
                                  }`}
                                  style={{
                                    fontSize: theme.bodySize,
                                    lineHeight: theme.lineHeight,
                                  }}
                                >
                                  {line.text}
                                </p>
                              )}
                              {editing && (
                                <div className="resume-line-controls flex shrink-0 items-center gap-0.5 pt-0.5">
                                  <select
                                    value={line.kind}
                                    onChange={(event) =>
                                      updateLine(section.id, line.id, {
                                        kind: event.target.value,
                                      })
                                    }
                                    aria-label={`Style for ${section.heading} line`}
                                    className="h-5 rounded border border-[#d6d6d6] bg-white px-1 text-[9px] text-[#444] focus:outline-none"
                                  >
                                    <option value="entry">Entry</option>
                                    <option value="bullet">Bullet</option>
                                    <option value="plain">Plain</option>
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => moveLine(section.id, lineIndex, -1)}
                                    disabled={lineIndex === 0}
                                    aria-label="Move line up"
                                    className="rounded p-0.5 text-[#888] hover:bg-[#eef4fb] hover:text-[#111] disabled:opacity-25"
                                  >
                                    <ChevronUp size={11} aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => moveLine(section.id, lineIndex, 1)}
                                    disabled={lineIndex === section.lines.length - 1}
                                    aria-label="Move line down"
                                    className="rounded p-0.5 text-[#888] hover:bg-[#eef4fb] hover:text-[#111] disabled:opacity-25"
                                  >
                                    <ChevronDown size={11} aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeLine(section.id, line.id)}
                                    aria-label="Remove line"
                                    className="rounded p-0.5 text-[#888] hover:bg-[#fdecec] hover:text-[#a3261a]"
                                  >
                                    <Trash2 size={11} aria-hidden="true" />
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>

                        {editing && (
                          <button
                            type="button"
                            onClick={() => addLine(section.id, 'bullet')}
                            className="resume-add-line mt-1 ml-1 inline-flex items-center gap-1 text-[10px] text-[#7a7a7a] hover:text-[#111]"
                          >
                            <Plus size={10} aria-hidden="true" />
                            Add line
                          </button>
                        )}
                      </section>
                    ))}

                    {editing && (
                      <button
                        type="button"
                        onClick={addSection}
                        className="mt-7 inline-flex items-center gap-1 rounded border border-dashed border-[#c9c9c9] px-2.5 py-1 text-[10px] text-[#777] hover:border-[#888] hover:text-[#111]"
                      >
                        <Plus size={11} aria-hidden="true" />
                        Add section
                      </button>
                    )}
                  </article>
                </div>
                ) : (
                  <div className="overflow-x-auto pb-2">
                    <JakeResumePreview content={content} />
                  </div>
                )}
              </div>

              <aside className="space-y-4 xl:sticky xl:top-6 xl:self-start">
                <section className="rounded-2xl border border-border-color bg-bg-surface p-5">
                  <p className="kicker">{resumeRow ? 'Replace' : 'Start here'}</p>
                  <h3 className="mt-1 font-display text-[19px] font-semibold tracking-tight">
                    {resumeRow ? 'Bring in a new version' : 'Start with your current resume'}
                  </h3>
                  <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
                    Upload a PDF or paste text. The browser extracts it locally; only the edited
                    sections are saved.
                  </p>
                  <div className="mt-3 grid gap-2">
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      disabled={uploading}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-brand px-3 text-[12px] font-medium text-on-brand transition-colors hover:bg-brand-hover disabled:opacity-50"
                    >
                      {uploading ? (
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Upload size={14} aria-hidden="true" />
                      )}
                      {uploading ? 'Reading PDF…' : 'Upload PDF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPasteOpen(true)}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border-color px-3 text-[12px] font-medium text-text-primary transition-colors hover:border-text-secondary"
                    >
                      <FileText size={14} aria-hidden="true" />
                      Paste text
                    </button>
                    <button
                      type="button"
                      onClick={startBlank}
                      className="text-[11px] font-medium text-text-secondary hover:text-text-primary"
                    >
                      Start blank
                    </button>
                  </div>
                </section>

                <section className="rounded-2xl border border-border-color bg-bg-surface p-5">
                  <p className="kicker">Export</p>
                  <h3 className="mt-1 font-display text-[19px] font-semibold tracking-tight">
                    Jake&apos;s Resume (LaTeX)
                  </h3>
                  <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
                    The PDF is compiled from Jake&apos;s Resume, an ATS-friendly LaTeX template.
                    The .tex file opens directly in Overleaf.
                  </p>
                  <div className="mt-3 grid gap-2">
                    <button
                      type="button"
                      onClick={() => exportResume('pdf')}
                      disabled={Boolean(exporting) || isResumeEmpty(content)}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-brand px-3 text-[12px] font-medium text-on-brand transition-colors hover:bg-brand-hover disabled:opacity-45"
                    >
                      {exporting === 'pdf' ? (
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Download size={14} aria-hidden="true" />
                      )}
                      {exporting === 'pdf' ? 'Compiling PDF…' : 'Download PDF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => exportResume('tex')}
                      disabled={Boolean(exporting) || isResumeEmpty(content)}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border-color px-3 text-[12px] font-medium text-text-primary transition-colors hover:border-text-secondary disabled:opacity-45"
                    >
                      {exporting === 'tex' ? (
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <FileCode size={14} aria-hidden="true" />
                      )}
                      {exporting === 'tex' ? 'Preparing…' : 'Download .tex'}
                    </button>
                    <button
                      type="button"
                      onClick={downloadPdf}
                      className="text-[11px] font-medium text-text-secondary hover:text-text-primary"
                    >
                      Print a simple copy instead
                    </button>
                  </div>
                  <p className="mt-3 text-[10px] leading-relaxed text-text-secondary">
                    Based on Jake&apos;s Resume (MIT). The preview above matches the exported
                    PDF; the .tex file opens in Overleaf.
                  </p>
                </section>

                <section className="rounded-2xl border border-border-color bg-bg-surface p-5">
                  <p className="kicker">Format</p>
                  <h3 className="mt-1 font-display text-[19px] font-semibold tracking-tight">
                    Jake&apos;s Resume
                  </h3>
                  <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
                    A single-column, ATS-friendly LaTeX resume. The page above previews the same
                    layout that the PDF export compiles, so what you see is what you apply with.
                  </p>
                  <p className="mt-3 text-[10px] leading-relaxed text-text-secondary">
                    Based on Jake&apos;s Resume (MIT). Entry lines like
                    <span className="font-medium text-text-primary"> Role, Company — Summer 2026</span>{' '}
                    become the role, company and date columns automatically.
                  </p>
                </section>

                <section className="rounded-2xl border border-primary/20 bg-primary-soft/40 p-5">
                  <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
                    <Sparkles size={12} aria-hidden="true" />
                    Tailor with Copilot
                  </p>
                  <h3 className="mt-1 font-display text-[19px] font-semibold tracking-tight">
                    Make this resume fit a role
                  </h3>
                  {trackedRoles.length === 0 ? (
                    <>
                      <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
                        Save a role on the Job Board and it will appear here for tailoring.
                      </p>
                      <button
                        type="button"
                        onClick={onOpenJobBoard}
                        className="mt-3 text-[13px] font-medium text-primary hover:underline"
                      >
                        Open Job Board →
                      </button>
                    </>
                  ) : (
                    <>
                      <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
                        Copilot suggests bullet rewrites, keywords and a cover-letter opening
                        from the role description. It never edits or sends your resume.
                      </p>
                      <label className="mt-3 block">
                        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
                          Role
                        </span>
                        <select
                          value={tailorKey || trackedRoles[0]?.apply_url || ''}
                          onChange={(event) => setTailorKey(event.target.value)}
                          className={INPUT}
                        >
                          {trackedRoles.map((job) => (
                            <option key={job.apply_url} value={job.apply_url}>
                              {job.company} — {job.title}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        onClick={tailor}
                        disabled={tailorBusy || isResumeEmpty(content) || dirty}
                        title={dirty ? 'Save your resume changes before tailoring.' : undefined}
                        className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-brand px-3 text-[12px] font-medium text-on-brand transition-colors hover:bg-brand-hover disabled:opacity-45"
                      >
                        {tailorBusy ? (
                          <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles size={14} aria-hidden="true" />
                        )}
                        {tailorBusy ? 'Loading role…' : 'Tailor this resume'}
                      </button>
                      {dirty && (
                        <p className="mt-2 text-[10px] text-text-secondary">
                          Save your changes before tailoring so the suggestions use the latest
                          version.
                        </p>
                      )}
                    </>
                  )}
                </section>

                <p className="text-[10px] leading-relaxed text-text-secondary">
                  Your resume is stored in your account. The uploaded PDF is parsed in this
                  browser and is not retained. Copilot reads the text only when you ask it to.
                </p>
              </aside>
            </div>
          )}
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={handleFile}
      />

      {pasteOpen && (
        <>
          <div
            aria-hidden="true"
            className="fixed inset-0 z-40 bg-[#1C1B18]/35"
            onClick={() => setPasteOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="paste-resume-title"
            className="fixed left-1/2 top-1/2 z-50 w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border-color bg-bg-surface p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="kicker">Import</p>
                <h3 id="paste-resume-title" className="mt-1 font-display text-[22px] font-semibold">
                  Paste your resume
                </h3>
                <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
                  Plain text works best. We will split it into editable sections.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                aria-label="Close paste dialog"
                className="rounded p-1 text-text-secondary hover:bg-bg-hover hover:text-text-primary"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <textarea
              autoFocus
              value={pasteText}
              onChange={(event) => setPasteText(event.target.value)}
              rows={12}
              className={`${TEXTAREA} mt-4`}
              placeholder="Paste the text from your resume here…"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="inline-flex h-9 items-center rounded-md border border-border-color px-3 text-[12px] font-medium text-text-primary hover:border-text-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyPastedText}
                disabled={!pasteText.trim()}
                className="inline-flex h-9 items-center rounded-md bg-brand px-3.5 text-[12px] font-medium text-on-brand hover:bg-brand-hover disabled:opacity-40"
              >
                Use this text
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
