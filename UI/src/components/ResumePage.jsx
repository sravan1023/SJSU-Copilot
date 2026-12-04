import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { extractLines } from '../degreeProgress/parse/extractText';
import { fetchJobDetail } from '../internAlerts/lib/api';
import { loadTracked, plainText } from '../internAlerts/lib/jobDisplay';
import {
  createSection,
  emptyResume,
  isResumeEmpty,
  newSectionId,
  parseResumeText,
  resumeToHtml,
  resumeToText,
} from '../resume/resumeContent';
import { supabase } from '../supabaseClient';

const INPUT =
  'h-9 w-full rounded-md border border-border-color bg-bg-main px-3 text-[13px] text-text-primary placeholder:text-text-secondary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const TEXTAREA =
  'w-full resize-y rounded-md border border-border-color bg-bg-main px-3 py-2 text-[13px] leading-relaxed text-text-primary placeholder:text-text-secondary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

function normalizeContent(value) {
  const base = emptyResume();
  if (!value || typeof value !== 'object') return base;
  const contact = value.contact && typeof value.contact === 'object' ? value.contact : {};
  const sections = Array.isArray(value.sections)
    ? value.sections
        .filter((section) => section && typeof section === 'object')
        .map((section) => ({
          id: typeof section.id === 'string' ? section.id : newSectionId(),
          heading: typeof section.heading === 'string' ? section.heading : 'Section',
          lines: Array.isArray(section.lines)
            ? section.lines.map((line) => String(line || '')).filter(Boolean)
            : [],
        }))
    : base.sections;
  return {
    version: 1,
    contact: {
      name: typeof contact.name === 'string' ? contact.name : '',
      email: typeof contact.email === 'string' ? contact.email : '',
      phone: typeof contact.phone === 'string' ? contact.phone : '',
      location: typeof contact.location === 'string' ? contact.location : '',
      links: Array.isArray(contact.links)
        ? contact.links.map((link) => String(link || '')).filter(Boolean)
        : [],
    },
    sections,
  };
}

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

function ResumePreview({ content }) {
  const contact = content.contact || {};
  const contactBits = [contact.email, contact.phone, contact.location].filter(Boolean);
  const sections = (content.sections || []).filter((section) =>
    (section.lines || []).some(Boolean),
  );

  return (
    <article
      className="mx-auto min-h-[11in] w-full max-w-[8.5in] rounded-sm bg-white p-8 text-[#111] shadow-lg sm:p-10"
      style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}
      aria-label="Resume preview"
    >
      <h1 className="text-[26px] font-bold leading-tight tracking-tight">
        {contact.name || 'Your name'}
      </h1>
      <p className="mt-1 text-[11px] leading-relaxed text-[#444]">
        {contactBits.join('  ·  ') || 'Email · phone · location'}
      </p>
      {(contact.links || []).length > 0 && (
        <p className="mt-0.5 break-all text-[11px] text-[#245b94]">
          {contact.links.join('  ·  ')}
        </p>
      )}

      {sections.length === 0 ? (
        <p className="mt-8 text-[13px] text-[#777]">
          Your resume preview will appear here as you add sections.
        </p>
      ) : (
        sections.map((section) => (
          <section key={section.id} className="mt-5">
            <h2 className="border-b border-[#b8b8b8] pb-1 text-[11px] font-bold uppercase tracking-[0.12em]">
              {section.heading}
            </h2>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[12px] leading-relaxed">
              {(section.lines || []).filter(Boolean).map((line, index) => (
                <li key={`${section.id}-${index}`}>{line}</li>
              ))}
            </ul>
          </section>
        ))
      )}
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
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [tailorKey, setTailorKey] = useState('');
  const [tailorBusy, setTailorBusy] = useState(false);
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
        setContent(normalizeContent(data.content));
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
        .split(/[\n,]+/)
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
      sections: [...current.sections, createSection('New section')],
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
    setDirty(true);
    setStatus('Parsed. Review the sections, then save.');
  };

  const startBlank = () => {
    setContent(emptyResume());
    setDirty(true);
    setStatus('Blank resume ready.');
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

  const wrap = 'mx-auto w-full max-w-6xl px-5 md:px-10';
  const statusLabel = saving
    ? 'Saving…'
    : dirty
      ? 'Unsaved changes'
      : status || (resumeRow ? 'Saved' : '');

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
                One master resume, built to be read by people and applicant tracking systems.
                Tailor it to a role when you are ready.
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
                onClick={downloadPdf}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-3 text-[12px] font-medium text-text-primary transition-colors hover:border-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Download size={14} aria-hidden="true" />
                Download PDF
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
              <div className="h-32 rounded-2xl bg-bg-hover" />
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="h-96 rounded-2xl bg-bg-hover" />
                <div className="h-96 rounded-2xl bg-bg-hover" />
              </div>
            </div>
          ) : (
            <>
              {!resumeRow && isResumeEmpty(content) && (
                <section className="mb-6 rounded-2xl border border-border-color bg-bg-surface p-5 sm:p-6">
                  <p className="kicker">Start here</p>
                  <h3 className="mt-1 font-display text-[22px] font-semibold tracking-tight">
                    Bring your current resume
                  </h3>
                  <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-text-secondary">
                    Upload a PDF or paste the text. The browser extracts it locally, then you
                    review the sections before anything is saved.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      disabled={uploading}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3.5 text-[12px] font-medium text-on-brand transition-colors hover:bg-brand-hover disabled:opacity-50"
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
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-3.5 text-[12px] font-medium text-text-primary transition-colors hover:border-text-secondary"
                    >
                      <FileText size={14} aria-hidden="true" />
                      Paste text
                    </button>
                    <button
                      type="button"
                      onClick={startBlank}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium text-text-secondary transition-colors hover:text-text-primary"
                    >
                      Start blank
                    </button>
                  </div>
                </section>
              )}

              <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)]">
                <div className="min-w-0 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[12px] text-text-secondary">
                      PDF text never leaves this browser. Only the edited sections are saved.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        disabled={uploading}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-2.5 text-[11px] font-medium text-text-primary hover:border-text-secondary disabled:opacity-50"
                      >
                        {uploading ? (
                          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Upload size={12} aria-hidden="true" />
                        )}
                        Upload
                      </button>
                      <button
                        type="button"
                        onClick={() => setPasteOpen(true)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-2.5 text-[11px] font-medium text-text-primary hover:border-text-secondary"
                      >
                        <FileText size={12} aria-hidden="true" />
                        Paste
                      </button>
                    </div>
                  </div>

                  <section className="rounded-2xl border border-border-color bg-bg-surface p-5">
                    <p className="kicker">Contact</p>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <Field label="Full name">
                        <input
                          value={content.contact.name}
                          onChange={(event) => setContact('name', event.target.value)}
                          className={INPUT}
                          placeholder="Rishi Saginala"
                        />
                      </Field>
                      <Field label="Email">
                        <input
                          type="email"
                          value={content.contact.email}
                          onChange={(event) => setContact('email', event.target.value)}
                          className={INPUT}
                          placeholder="you@sjsu.edu"
                        />
                      </Field>
                      <Field label="Phone">
                        <input
                          value={content.contact.phone}
                          onChange={(event) => setContact('phone', event.target.value)}
                          className={INPUT}
                          placeholder="(408) 555-0100"
                        />
                      </Field>
                      <Field label="Location">
                        <input
                          value={content.contact.location}
                          onChange={(event) => setContact('location', event.target.value)}
                          className={INPUT}
                          placeholder="San Jose, CA"
                        />
                      </Field>
                      <Field label="Links" className="sm:col-span-2">
                        <textarea
                          value={(content.contact.links || []).join('\n')}
                          onChange={(event) => setLinks(event.target.value)}
                          rows={2}
                          className={TEXTAREA}
                          placeholder="linkedin.com/in/you&#10;github.com/you"
                        />
                      </Field>
                    </div>
                  </section>

                  <div className="space-y-3">
                    {content.sections.map((section, index) => (
                      <section
                        key={section.id}
                        className="rounded-2xl border border-border-color bg-bg-surface p-4"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            value={section.heading}
                            onChange={(event) =>
                              updateSection(section.id, { heading: event.target.value })
                            }
                            aria-label="Section heading"
                            className="min-w-0 flex-1 bg-transparent font-display text-[17px] font-semibold text-text-primary focus:outline-none"
                          />
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => moveSection(index, -1)}
                              disabled={index === 0}
                              aria-label="Move section up"
                              className="rounded p-1 text-text-secondary hover:bg-bg-hover hover:text-text-primary disabled:opacity-30"
                            >
                              <ChevronUp size={15} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveSection(index, 1)}
                              disabled={index === content.sections.length - 1}
                              aria-label="Move section down"
                              className="rounded p-1 text-text-secondary hover:bg-bg-hover hover:text-text-primary disabled:opacity-30"
                            >
                              <ChevronDown size={15} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeSection(section.id)}
                              aria-label="Remove section"
                              className="rounded p-1 text-text-secondary hover:bg-danger-soft hover:text-danger"
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        <textarea
                          value={(section.lines || []).join('\n')}
                          onChange={(event) =>
                            updateSection(section.id, {
                              lines: event.target.value.split('\n'),
                            })
                          }
                          rows={Math.max(3, Math.min(12, (section.lines || []).length + 2))}
                          className={`${TEXTAREA} mt-2`}
                          placeholder="One line per bullet. Keep each bullet specific and truthful."
                        />
                      </section>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={addSection}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-dashed border-border-color px-3.5 text-[12px] font-medium text-text-secondary transition-colors hover:border-text-secondary hover:text-text-primary"
                  >
                    <Plus size={14} aria-hidden="true" />
                    Add section
                  </button>
                </div>

                <div className="min-w-0 space-y-4 xl:sticky xl:top-6 xl:self-start">
                  <ResumePreview content={content} />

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
                            className="h-9 w-full rounded-md border border-border-color bg-bg-main px-2.5 text-[12px] text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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
                </div>
              </div>
            </>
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
