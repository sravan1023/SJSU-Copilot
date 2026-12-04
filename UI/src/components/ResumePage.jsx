import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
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
  formatAwardEntry,
  formatEducationEntry,
  formatExperienceEntry,
  formatProjectEntry,
  isResumeEmpty,
  normalizeResumeContent,
  parseAwardLine,
  parseEducationLine,
  parseExperienceLine,
  parseProjectLine,
  parseResumeText,
  resumeToHtml,
  resumeToLatexPayload,
  resumeToText,
} from '../resume/resumeContent';
import { checkResume } from '../resume/resumeCheck';
import ResumeCheckPanel from './ResumeCheckPanel';
import { supabase } from '../supabaseClient';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

const INPUT =
  'h-9 w-full rounded-md border border-border-color bg-bg-main px-3 text-[13px] text-text-primary placeholder:text-text-secondary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const TEXTAREA =
  'w-full resize-y rounded-md border border-border-color bg-bg-main px-3 py-2 text-[13px] leading-relaxed text-text-primary placeholder:text-text-secondary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

// Inline paper inputs: transparent until hovered or focused, so the page reads
// as Jake's Resume while every field stays editable.
const PAPER_INPUT =
  'min-w-0 bg-transparent outline-none placeholder:text-[#b5b5b5] hover:bg-[#f7faff] focus:bg-[#eef4fb] rounded-sm px-1 -mx-1 transition-colors';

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

function JakeSection({ title, onAdd, addLabel, children }) {
  return (
    <section className="group/jsection mt-[7pt]">
      <div className="flex items-center gap-2 border-b border-[#333] pb-[1pt]">
        <h2 className="min-w-0 flex-1 text-[17px] font-bold leading-tight text-[#111]">
          {title}
        </h2>
        {onAdd && (
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-[#777] hover:bg-[#eef4fb] hover:text-[#111]"
          >
            <Plus size={10} aria-hidden="true" />
            {addLabel || 'Add'}
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

function EntryControls({ onUp, onDown, upDisabled, downDisabled, onRemove, label }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      <button
        type="button"
        onClick={onUp}
        disabled={upDisabled}
        aria-label={`Move ${label} up`}
        className="rounded p-0.5 text-[#999] hover:bg-[#eef4fb] hover:text-[#111] disabled:opacity-25"
      >
        <ChevronUp size={11} aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onDown}
        disabled={downDisabled}
        aria-label={`Move ${label} down`}
        className="rounded p-0.5 text-[#999] hover:bg-[#eef4fb] hover:text-[#111] disabled:opacity-25"
      >
        <ChevronDown size={11} aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${label}`}
        className="rounded p-0.5 text-[#999] hover:bg-[#fdecec] hover:text-[#a3261a]"
      >
        <Trash2 size={11} aria-hidden="true" />
      </button>
    </span>
  );
}

// ── Block helpers ────────────────────────────────────────────────────────────
// The stored document stays line-based (entry + bullets), so uploads, tailoring
// and the LaTeX export keep working. These helpers split a section into Jake
// blocks: one entry line plus its following detail lines.

function splitBlocks(section) {
  const blocks = [];
  if (!section) return blocks;
  for (const line of section.lines || []) {
    if (line.kind === 'entry' || blocks.length === 0) {
      blocks.push({ entryLine: line, details: [] });
    } else {
      blocks[blocks.length - 1].details.push(line);
    }
  }
  return blocks;
}

function findSection(sections, pattern) {
  return (sections || []).find((section) => pattern.test(section.heading));
}

const KNOWN_HEADINGS =
  /^(summary|profile|objective|education|experience|work experience|professional experience|employment|projects?|project experience|skills|technical skills|technologies|awards?|honors?)$/i;

/** Render compiled PDF bytes as page images. This is the resume itself —
 *  byte-identical to the downloaded PDF, not an approximation of it. */
function PdfPreview({ bytes }) {
  const containerRef = useRef(null);
  const [failed, setFailed] = useState('');
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    let cancelled = false;
    setFailed('');
    setPageCount(0);
    if (container) container.innerHTML = '';
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        const doc = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;
        if (cancelled) {
          return;
        }
        setPageCount(doc.numPages);
        for (let p = 1; p <= doc.numPages; p += 1) {
          if (cancelled) break;
          const page = await doc.getPage(p);
          const viewport = page.getViewport({ scale: 1.75 });
          const wrapper = document.createElement('div');
          wrapper.className =
            'mx-auto w-full max-w-[8.5in] overflow-hidden bg-white shadow-[0_1px_3px_rgba(16,24,40,0.08),0_18px_40px_-24px_rgba(16,24,40,0.28)]';
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = '100%';
          canvas.style.height = 'auto';
          canvas.style.display = 'block';
          canvas.setAttribute('aria-label', `Resume page ${p} of ${doc.numPages}`);
          wrapper.appendChild(canvas);
          container?.appendChild(wrapper);
          await page.render({
            canvasContext: canvas.getContext('2d'),
            viewport,
          }).promise;
        }
      } catch (renderError) {
        if (!cancelled) setFailed(renderError?.message || 'Could not render the PDF preview.');
      }
    })();
    return () => {
      cancelled = true;
      if (container) container.innerHTML = '';
    };
  }, [bytes]);

  if (failed) {
    return (
      <div className="rounded-xl border border-border-color bg-bg-surface px-4 py-6 text-center">
        <p className="text-[13px] font-medium text-text-primary">The preview could not be rendered.</p>
        <p className="mx-auto mt-1 max-w-md text-[12px] text-text-secondary">{failed}</p>
      </div>
    );
  }
  return (
    <div className="space-y-4" aria-label={pageCount ? `Compiled resume, ${pageCount} page(s)` : 'Compiled resume'}>
      <div ref={containerRef} className="space-y-4" />
      {pageCount === 0 && (
        <div className="mx-auto w-full max-w-[8.5in] animate-pulse rounded-sm bg-bg-hover" style={{ height: '11in', maxHeight: '70vh' }} />
      )}
    </div>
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
  const [exporting, setExporting] = useState(null);
  // Preview shows the compiled PDF (byte-identical to the download); Edit
  // shows the field editor. pdfBytes is fresh only when pdfFresh is true.
  const [view, setView] = useState('preview');
  const [pdfBytes, setPdfBytes] = useState(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [pdfFresh, setPdfFresh] = useState(false);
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

  const contact = content.contact || {};

  const check = useMemo(() => checkResume(content), [content]);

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
        const normalized = normalizeResumeContent(data.content);
        setContent(normalized);
        setView('preview');
        void compilePreview(normalized);
      } else {
        setContent(emptyResume());
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
    // Compiles the just-loaded content; intentionally runs once per login.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    setPdfFresh(false);
    setStatus('');
    setError('');
  };

  // Compile the given content to PDF bytes for the preview. Errors surface
  // in the preview pane with a retry action; the editor is unaffected.
  const compilePreview = async (source) => {
    const snapshot = source || content;
    if (!user?.id || isResumeEmpty(snapshot)) return;
    setPdfLoading(true);
    setPdfError('');
    try {
      const payload = resumeToLatexPayload(snapshot);
      const response = await fetch(`${API_BASE}/api/resume/export`, {
        method: 'POST',
        headers: await authedJsonHeaders(),
        body: JSON.stringify({ ...payload, format: 'pdf' }),
      });
      if (!response.ok) {
        let detail = '';
        try {
          const body = await response.json();
          detail = body?.detail || '';
        } catch {
          // Keep the status-based fallback.
        }
        throw new Error(detail || `Compile failed (${response.status})`);
      }
      const buffer = new Uint8Array(await response.arrayBuffer());
      setPdfBytes(buffer);
      setPdfFresh(true);
    } catch (compileError) {
      setPdfError(compileError?.message || 'Could not compile the preview.');
      setPdfFresh(false);
    } finally {
      setPdfLoading(false);
    }
  };

  const setContactField = (field, value) => {
    setContent((current) => ({
      ...current,
      contact: { ...current.contact, [field]: value },
    }));
    markDirty();
  };

  const setLinkFor = (pattern, value) => {
    const clean = String(value || '').trim();
    setContent((current) => {
      const links = [...(current.contact?.links || [])];
      const index = links.findIndex((link) => pattern.test(link));
      const normalized =
        clean && !/^(?:https?:\/\/|mailto:)/i.test(clean) ? `https://${clean}` : clean;
      if (!normalized) {
        if (index >= 0) links.splice(index, 1);
      } else if (index >= 0) {
        links[index] = normalized;
      } else {
        links.push(normalized);
      }
      return { ...current, contact: { ...current.contact, links } };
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

  const mutateSectionLines = (pattern, heading, mutate) => {
    setContent((current) => {
      let sections = current.sections || [];
      let section = sections.find((item) => pattern.test(item.heading));
      if (!section) {
        section = createSection(heading, []);
        sections = [...sections, section];
      }
      const nextLines = mutate(section.lines || [], section);
      sections = sections.map((item) =>
        item.id === section.id ? { ...item, lines: nextLines } : item,
      );
      return { ...current, sections };
    });
    markDirty();
  };

  // Update one Jake field by rebuilding that block's entry line.
  const updateEntryField = (pattern, blockIndex, field, value, parse, format) => {
    setContent((current) => {
      const section = (current.sections || []).find((item) => pattern.test(item.heading));
      if (!section) return current;
      const blocks = splitBlocks(section);
      const block = blocks[blockIndex];
      if (!block) return current;
      const parsed = parse(block.entryLine.text || '');
      const text = format({ ...parsed, [field]: value });
      return {
        ...current,
        sections: current.sections.map((item) =>
          item.id === section.id
            ? {
                ...item,
                lines: item.lines.map((line) =>
                  line.id === block.entryLine.id ? { ...line, text, kind: 'entry' } : line,
                ),
              }
            : item,
        ),
      };
    });
    markDirty();
  };

  const addEntryBlock = (pattern, heading) => {
    mutateSectionLines(pattern, heading, (lines) => [...lines, createLine('', 'entry')]);
  };

  const removeEntryBlock = (pattern, blockIndex) => {
    if (!window.confirm('Remove this entry? Its bullets go with it.')) return;
    setContent((current) => {
      const section = (current.sections || []).find((item) => pattern.test(item.heading));
      if (!section) return current;
      const blocks = splitBlocks(section);
      const block = blocks[blockIndex];
      if (!block) return current;
      const removeIds = new Set([block.entryLine.id, ...block.details.map((line) => line.id)]);
      return {
        ...current,
        sections: current.sections.map((item) =>
          item.id === section.id
            ? { ...item, lines: item.lines.filter((line) => !removeIds.has(line.id)) }
            : item,
        ),
      };
    });
    markDirty();
  };

  const moveEntryBlock = (pattern, blockIndex, direction) => {
    setContent((current) => {
      const section = (current.sections || []).find((item) => pattern.test(item.heading));
      if (!section) return current;
      const blocks = splitBlocks(section);
      const target = blockIndex + direction;
      if (target < 0 || target >= blocks.length) return current;
      const reordered = [...blocks];
      [reordered[blockIndex], reordered[target]] = [reordered[target], reordered[blockIndex]];
      return {
        ...current,
        sections: current.sections.map((item) =>
          item.id === section.id
            ? { ...item, lines: reordered.flatMap((block) => [block.entryLine, ...block.details]) }
            : item,
        ),
      };
    });
    markDirty();
  };

  const addDetailLine = (pattern, heading, blockIndex) => {
    setContent((current) => {
      let sections = current.sections || [];
      let section = sections.find((item) => pattern.test(item.heading));
      if (!section) {
        section = createSection(heading, [createLine('', 'entry')]);
        sections = [...sections, section];
      }
      const blocks = splitBlocks(section);
      const block = blocks[blockIndex] || blocks[blocks.length - 1];
      const fresh = createLine('', 'bullet');
      let lines;
      if (!block) {
        lines = [...(section.lines || []), fresh];
      } else {
        lines = [];
        for (const line of section.lines) {
          lines.push(line);
          const isLastOfBlock =
            line.id === block.entryLine.id ||
            line.id === block.details[block.details.length - 1]?.id;
          const isEndOfBlock =
            block.details.length === 0
              ? line.id === block.entryLine.id
              : line.id === block.details[block.details.length - 1]?.id;
          if (isLastOfBlock && isEndOfBlock) lines.push(fresh);
        }
      }
      return {
        ...current,
        sections: sections.map((item) =>
          item.id === section.id ? { ...item, lines } : item,
        ),
      };
    });
    markDirty();
  };

  const removeDetailLine = (pattern, lineId) => {
    setContent((current) => {
      const section = (current.sections || []).find((item) => pattern.test(item.heading));
      if (!section) return current;
      return {
        ...current,
        sections: current.sections.map((item) =>
          item.id === section.id
            ? { ...item, lines: item.lines.filter((line) => line.id !== lineId) }
            : item,
        ),
      };
    });
    markDirty();
  };

  const updateSummary = (value) => {
    setContent((current) => {
      let sections = current.sections || [];
      let section = sections.find((item) => /^(summary|profile|objective)$/i.test(item.heading));
      if (!section) {
        section = createSection('Summary', []);
        sections = [...sections, section];
      }
      const firstId = section.lines[0]?.id;
      const line = firstId
        ? { ...section.lines[0], text: value, kind: 'plain' }
        : createLine(value, 'plain');
      const lines = firstId ? section.lines.map((l, i) => (i === 0 ? line : l)).slice(0, 1) : [line];
      return {
        ...current,
        sections: sections.map((item) =>
          item.id === section.id ? { ...item, lines } : item,
        ),
      };
    });
    markDirty();
  };

  const addSkillRow = () => {
    mutateSectionLines(/^(skills|technical skills|technologies)$/i, 'Skills', (lines) => [
      ...lines,
      createLine('', 'plain'),
    ]);
  };

  const updateSkillRow = (lineId, field, value) => {
    setContent((current) => {
      const section = (current.sections || []).find((item) =>
        /^(skills|technical skills|technologies)$/i.test(item.heading),
      );
      if (!section) return current;
      return {
        ...current,
        sections: current.sections.map((item) =>
          item.id === section.id
            ? {
                ...item,
                lines: item.lines.map((line) => {
                  if (line.id !== lineId) return line;
                  const colon = line.text.indexOf(':');
                  const category = colon > 0 ? line.text.slice(0, colon).trim() : '';
                  const items = colon > 0 ? line.text.slice(colon + 1).trim() : line.text;
                  const nextCategory = field === 'category' ? value : category;
                  const nextItems = field === 'items' ? value : items;
                  const text =
                    nextCategory && nextItems
                      ? `${nextCategory}: ${nextItems}`
                      : nextCategory || nextItems;
                  return { ...line, text, kind: 'plain' };
                }),
              }
            : item,
        ),
      };
    });
    markDirty();
  };

  const removeSkillRow = (lineId) => {
    setContent((current) => {
      const section = (current.sections || []).find((item) =>
        /^(skills|technical skills|technologies)$/i.test(item.heading),
      );
      if (!section) return current;
      return {
        ...current,
        sections: current.sections.map((item) =>
          item.id === section.id
            ? { ...item, lines: item.lines.filter((line) => line.id !== lineId) }
            : item,
        ),
      };
    });
    markDirty();
  };

  const updateAwardField = (blockIndex, field, value) => {
    updateEntryField(/^(awards?|honors?)$/i, blockIndex, field, value, parseAwardLine, formatAwardEntry);
  };

  const addAward = () => {
    mutateSectionLines(/^(awards?|honors?)$/i, 'Awards', (lines) => [
      ...lines,
      createLine('', 'entry'),
    ]);
  };

  const removeAward = (blockIndex) => {
    removeEntryBlock(/^(awards?|honors?)$/i, blockIndex);
  };

  const setProjectLinks = (blockIndex, links) => {
    setContent((current) => {
      const section = (current.sections || []).find((item) =>
        /^(projects?|project experience)$/i.test(item.heading),
      );
      if (!section) return current;
      const blocks = splitBlocks(section);
      const block = blocks[blockIndex];
      if (!block) return current;
      return {
        ...current,
        sections: current.sections.map((item) =>
          item.id === section.id
            ? {
                ...item,
                lines: item.lines.map((line) =>
                  line.id === block.entryLine.id ? { ...line, links } : line,
                ),
              }
            : item,
        ),
      };
    });
    markDirty();
  };

  const updateProjectLink = (blockIndex, linkIndex, field, value) => {
    const section = sections.find((item) => /^(projects?|project experience)$/i.test(item.heading));
    const block = splitBlocks(section)[blockIndex];
    const links = [...(block?.entryLine.links || [])];
    links[linkIndex] = { ...(links[linkIndex] || { label: '', url: '' }), [field]: value };
    setProjectLinks(blockIndex, links.filter((link) => link.label || link.url));
  };

  const addProjectLink = (blockIndex) => {
    const section = sections.find((item) => /^(projects?|project experience)$/i.test(item.heading));
    const block = splitBlocks(section)[blockIndex];
    setProjectLinks(blockIndex, [...(block?.entryLine.links || []), { label: '', url: '' }]);
  };

  const removeProjectLink = (blockIndex, linkIndex) => {
    const section = sections.find((item) => /^(projects?|project experience)$/i.test(item.heading));
    const block = splitBlocks(section)[blockIndex];
    setProjectLinks(
      blockIndex,
      (block?.entryLine.links || []).filter((_, i) => i !== linkIndex),
    );
  };

  const updateExtraHeading = (sectionId, heading) => {
    setContent((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === sectionId ? { ...section, heading } : section,
      ),
    }));
    markDirty();
  };

  const addExtraSection = () => {
    setContent((current) => ({
      ...current,
      sections: [...current.sections, createSection('New section', [createLine('', 'bullet')])],
    }));
    markDirty();
  };

  const removeExtraSection = (sectionId) => {
    if (!window.confirm('Remove this section? You can add it back later.')) return;
    setContent((current) => ({
      ...current,
      sections: current.sections.filter((section) => section.id !== sectionId),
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
            setPdfFresh(false);
            setStatus('Saved just now');
            setView('preview');
            void compilePreview(content);
            return;
          }
        }
        throw result.error;
      }

      setResumeRow(result.data);
      setDirty(false);
      setPdfFresh(false);
      setStatus('Saved just now');
      setView('preview');
      void compilePreview(content);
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
      setPdfFresh(false);
      setStatus('Parsed. Review the fields, then save.');
      setView('edit');
    } catch (uploadError) {
      setError(uploadError?.message || 'Could not read that PDF. Paste the text instead.');
    } finally {
      setUploading(false);
    }
  };

  const applyPastedText = () => {
    const text = pasteText.trim();
    if (!text) return;
    if (/\\(documentclass|begin\{document\}|resumeEntry|section\{)/.test(text)) {
      setError(
        'That looks like LaTeX source. Paste the plain text of your resume instead — or upload the PDF and let the browser extract it.',
      );
      return;
    }
    setContent(parseResumeText(text));
    setPasteText('');
    setPasteOpen(false);
    setDirty(true);
    setPdfFresh(false);
    setStatus('Parsed. Review the fields, then save.');
    setView('edit');
  };

  const startBlank = () => {
    setContent(emptyResume());
    setDirty(true);
    setPdfFresh(false);
    setStatus('Blank resume ready.');
    setView('edit');
  };

  const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const exportResume = async (format) => {
    if (!user?.id || exporting) return;
    if (isResumeEmpty(content)) {
      setError('Add something to your resume before exporting it.');
      return;
    }
    // The preview already holds these exact bytes: no need to compile twice.
    if (format === 'pdf' && pdfFresh && pdfBytes) {
      downloadBlob(new Blob([pdfBytes], { type: 'application/pdf' }), 'jakes-resume.pdf');
      setStatus('Jake’s Resume PDF downloaded');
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
      downloadBlob(blob, format === 'pdf' ? 'jakes-resume.pdf' : 'jakes-resume.tex');
      if (format === 'pdf') {
        try {
          setPdfBytes(new Uint8Array(await blob.arrayBuffer()));
          setPdfFresh(true);
        } catch {
          // Download succeeded; the preview cache is a nice-to-have.
        }
      }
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

  const sections = content.sections || [];
  const summarySection = findSection(sections, /^(summary|profile|objective)$/i);
  const summaryText = (summarySection?.lines || []).map((line) => line.text).join(' ');
  const educationSection = findSection(sections, /^education$/i);
  const educationBlocks = splitBlocks(educationSection);
  const experienceSection = findSection(sections, /^(experience|work experience|professional experience|employment)$/i);
  const experienceBlocks = splitBlocks(experienceSection);
  const projectsSection = findSection(sections, /^(projects?|project experience)$/i);
  const projectsBlocks = splitBlocks(projectsSection);
  const awardsSection = findSection(sections, /^(awards?|honors?)$/i);
  const awardsBlocks = splitBlocks(awardsSection);
  const skillsSection = findSection(sections, /^(skills|technical skills|technologies)$/i);
  const extraSections = sections.filter(
    (section) => section.heading && !KNOWN_HEADINGS.test(section.heading),
  );

  const linkedin = (contact.links || []).find((link) => /linkedin\.com/i.test(link)) || '';
  const github = (contact.links || []).find((link) => /github\.com/i.test(link)) || '';
  const portfolio =
    (contact.links || []).find(
      (link) => !/linkedin\.com/i.test(link) && !/github\.com/i.test(link),
    ) || '';

  // First non-LinkedIn/GitHub link slot is the portfolio/website link.
  const setPortfolio = (value) => {
    const clean = String(value || '').trim();
    setContent((current) => {
      const links = [...(current.contact?.links || [])];
      const isPortfolio = (link) => !/linkedin\.com/i.test(link) && !/github\.com/i.test(link);
      const index = links.findIndex(isPortfolio);
      const normalized =
        clean && !/^(?:https?:\/\/|mailto:)/i.test(clean) ? `https://${clean}` : clean;
      if (!normalized) {
        if (index >= 0) links.splice(index, 1);
      } else if (index >= 0) {
        links[index] = normalized;
      } else {
        links.push(normalized);
      }
      return { ...current, contact: { ...current.contact, links } };
    });
    markDirty();
  };

  const detailPlaceholder = (heading) => {
    const h = String(heading || '').toLowerCase();
    if (h.includes('education')) return 'GPA, coursework, honors…';
    return 'Achievement or responsibility…';
  };

  return (
    <section
      aria-labelledby="resume-heading"
      className="flex h-full min-h-0 min-w-0 w-full flex-col bg-bg-main text-text-primary transition-colors duration-300"
    >
      <header className="border-b border-border-color">
        <div className={`${wrap} flex flex-wrap items-center gap-x-4 gap-y-3 py-3.5`}>
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chat"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
          <span aria-hidden="true" className="hidden h-8 w-px shrink-0 bg-border-color sm:block" />
          <div className="mr-auto min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2
                id="resume-heading"
                className="truncate font-display text-[17px] font-semibold leading-tight tracking-tight"
              >
                {content.contact?.name?.trim() || 'Untitled resume'}
              </h2>
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  saving || pdfLoading
                    ? 'border-border-color text-text-secondary'
                    : dirty
                      ? 'border-sjsu-gold/50 text-sjsu-gold'
                      : resumeRow
                        ? 'border-success/40 text-success'
                        : 'border-border-color text-text-secondary'
                }`}
                aria-live="polite"
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    saving || pdfLoading
                      ? 'animate-pulse bg-text-secondary'
                      : dirty
                        ? 'bg-sjsu-gold'
                        : resumeRow
                          ? 'bg-success'
                          : 'bg-text-secondary'
                  }`}
                />
                {saving
                  ? 'Saving…'
                  : pdfLoading
                    ? 'Compiling…'
                    : statusLabel || (resumeRow ? 'Saved' : 'New')}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[12px] text-text-secondary">
              Jake&apos;s Resume · LaTeX · ATS-safe
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Resume view"
                className="inline-flex h-9 items-center rounded-md border border-border-color bg-bg-surface p-1"
              >
                <button
                  type="button"
                  onClick={() => setView('preview')}
                  aria-pressed={view === 'preview'}
                  className={`inline-flex h-7 items-center rounded px-3 text-[12px] font-medium transition-colors ${
                    view === 'preview'
                      ? 'bg-brand text-on-brand'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => setView('edit')}
                  aria-pressed={view === 'edit'}
                  className={`inline-flex h-7 items-center rounded px-3 text-[12px] font-medium transition-colors ${
                    view === 'edit'
                      ? 'bg-brand text-on-brand'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setView('check')}
                  aria-pressed={view === 'check'}
                  className={`inline-flex h-7 items-center gap-1 rounded px-3 text-[12px] font-medium transition-colors ${
                    view === 'check'
                      ? 'bg-brand text-on-brand'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Check
                  {check.score !== null && (
                    <span
                      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                        view === 'check' ? 'bg-white/25 text-on-brand' : 'bg-bg-hover text-text-secondary'
                      }`}
                    >
                      {check.score}
                    </span>
                  )}
                </button>
              </div>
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
              <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
                <div className="h-[70vh] rounded-2xl bg-bg-hover" />
                <div className="h-96 rounded-2xl bg-bg-hover" />
              </div>
            </div>
          ) : (
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
              <div className="min-w-0">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  {view === 'check' ? (
                    <>
                      <p className="text-[12px] font-medium text-text-secondary">
                        ATS check
                        <span className="font-normal">
                          {check.score === null
                            ? ' · add content to get scored'
                            : ` · ${check.mustFix} must-fix, ${check.tips} tips`}
                        </span>
                      </p>
                      <p className="text-[11px] text-text-secondary">
                        Updates as you edit · nothing leaves your browser
                      </p>
                    </>
                  ) : view === 'preview' ? (
                    <>
                      <p className="text-[12px] font-medium text-text-secondary">
                        Compiled PDF
                        <span className="font-normal">
                          {dirty
                            ? ' · showing the last saved version'
                            : ' · identical to the download'}
                        </span>
                      </p>
                      {!isResumeEmpty(content) && (
                        <button
                          type="button"
                          onClick={() => compilePreview()}
                          disabled={pdfLoading}
                          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-2.5 text-[11px] font-medium text-text-primary transition-colors hover:border-text-secondary disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <RefreshCw
                            size={12}
                            aria-hidden="true"
                            className={pdfLoading ? 'animate-spin' : undefined}
                          />
                          {pdfLoading ? 'Compiling…' : 'Refresh'}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="text-[12px] font-medium text-text-secondary">
                        Edit mode
                      </p>
                      <p className="text-[11px] text-text-secondary">
                        Click any field to edit · Wrap text in ** to bold it in the PDF ·
                        Save to recompile
                      </p>
                    </>
                  )}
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

                {view === 'check' ? (
                  <ResumeCheckPanel report={check} onFix={() => setView('edit')} />
                ) : view === 'preview' ? (
                  <div className="pb-2">
                    {isResumeEmpty(content) ? (
                      <div className="mx-auto w-full max-w-[8.5in] rounded-sm border border-dashed border-border-color bg-white px-10 py-16 text-center shadow-[0_1px_3px_rgba(16,24,40,0.08),0_18px_40px_-24px_rgba(16,24,40,0.28)]">
                        <p className="font-display text-[20px] font-semibold text-text-primary">
                          No resume yet
                        </p>
                        <p className="mx-auto mt-1 max-w-sm text-[13px] text-text-secondary">
                          Upload your PDF or paste your resume text, then save — this
                          page becomes the compiled PDF.
                        </p>
                        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => fileRef.current?.click()}
                            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3.5 text-[12px] font-medium text-on-brand hover:bg-brand-hover"
                          >
                            <Upload size={14} aria-hidden="true" /> Upload PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => setPasteOpen(true)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-color px-3.5 text-[12px] font-medium text-text-primary hover:border-text-secondary"
                          >
                            <FileText size={14} aria-hidden="true" /> Paste text
                          </button>
                          <button
                            type="button"
                            onClick={startBlank}
                            className="text-[12px] font-medium text-text-secondary hover:text-text-primary"
                          >
                            Start blank
                          </button>
                        </div>
                      </div>
                    ) : pdfLoading && !pdfBytes ? (
                      <div
                        className="mx-auto w-full max-w-[8.5in] animate-pulse rounded-sm bg-bg-hover"
                        style={{ height: '11in', maxHeight: '70vh' }}
                        aria-label="Compiling resume preview"
                      />
                    ) : pdfBytes ? (
                      <>
                        {dirty && (
                          <p className="mx-auto mb-3 w-full max-w-[8.5in] rounded-md border border-sjsu-gold/40 bg-sjsu-gold/10 px-3 py-2 text-center text-[12px] text-text-secondary">
                            You have unsaved edits — this page shows the last saved version.
                          </p>
                        )}
                        <PdfPreview bytes={pdfBytes} />
                      </>
                    ) : (
                      <div className="mx-auto w-full max-w-[8.5in] rounded-sm border border-border-color bg-white px-10 py-16 text-center shadow-[0_1px_3px_rgba(16,24,40,0.08),0_18px_40px_-24px_rgba(16,24,40,0.28)]">
                        <p className="font-display text-[20px] font-semibold text-text-primary">
                          Preview unavailable
                        </p>
                        <p className="mx-auto mt-1 max-w-md text-[13px] text-text-secondary">
                          {pdfError ||
                            'The PDF could not be compiled. You can still edit your details or download the .tex source.'}
                        </p>
                        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => compilePreview()}
                            disabled={pdfLoading}
                            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3.5 text-[12px] font-medium text-on-brand hover:bg-brand-hover disabled:opacity-50"
                          >
                            {pdfLoading ? (
                              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                            ) : null}
                            {pdfLoading ? 'Compiling…' : 'Retry compile'}
                          </button>
                          <button
                            type="button"
                            onClick={() => exportResume('tex')}
                            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-color px-3.5 text-[12px] font-medium text-text-primary hover:border-text-secondary"
                          >
                            <FileCode size={14} aria-hidden="true" /> Download .tex
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                <div className="overflow-x-auto pb-2">
                  <article
                    className="resume-paper mx-auto w-full max-w-[8.5in] bg-white px-10 py-8 text-[#111] shadow-[0_1px_3px_rgba(16,24,40,0.08),0_18px_40px_-24px_rgba(16,24,40,0.28)]"
                    style={{
                      fontFamily:
                        "'Source Sans Pro', 'Segoe UI', Helvetica, Arial, sans-serif",
                    }}
                    aria-label="Jake's Resume document. Click any field to edit."
                  >
                    {/* ── Header ─────────────────────────────────────────── */}
                    <header className="text-center">
                      <input
                        value={contact.name || ''}
                        onChange={(event) => setContactField('name', event.target.value)}
                        placeholder="Your Name"
                        aria-label="Full name"
                        className={`${PAPER_INPUT} w-full text-center text-[30px] font-bold leading-tight`}
                        style={{ fontVariantCaps: 'small-caps' }}
                      />
                      <div className="mt-[1pt] flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[11px] text-[#333]">
                        <input
                          value={contact.location || ''}
                          onChange={(event) => setContactField('location', event.target.value)}
                          placeholder="City, ST"
                          aria-label="Location"
                          size={Math.max(10, (contact.location || 'City, ST').length)}
                          className={`${PAPER_INPUT} min-w-[10ch] text-center`}
                        />
                        <span aria-hidden="true">|</span>
                        <input
                          value={contact.availability || ''}
                          onChange={(event) => setContactField('availability', event.target.value)}
                          placeholder="Available Jan. 2027"
                          aria-label="Availability"
                          size={Math.max(14, (contact.availability || 'Available Jan. 2027').length)}
                          className={`${PAPER_INPUT} min-w-[14ch] text-center`}
                        />
                      </div>
                      <div className="mt-[1pt] flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[11px] text-[#333]">
                        <input
                          value={contact.phone || ''}
                          onChange={(event) => setContactField('phone', event.target.value)}
                          placeholder="phone"
                          aria-label="Phone"
                          size={Math.max(10, (contact.phone || 'phone').length)}
                          className={`${PAPER_INPUT} min-w-[10ch] text-center`}
                        />
                        <span aria-hidden="true">|</span>
                        <input
                          value={contact.email || ''}
                          onChange={(event) => setContactField('email', event.target.value)}
                          placeholder="email"
                          aria-label="Email"
                          size={Math.max(14, (contact.email || 'email').length)}
                          className={`${PAPER_INPUT} min-w-[14ch] text-center`}
                        />
                        <span aria-hidden="true">|</span>
                        <input
                          value={linkedin}
                          onChange={(event) => setLinkFor(/linkedin\.com/i, event.target.value)}
                          placeholder="linkedin.com/in/you"
                          aria-label="LinkedIn URL"
                          size={Math.max(16, (linkedin || 'linkedin.com/in/you').length)}
                          className={`${PAPER_INPUT} min-w-[16ch] text-center text-[#2F80ED]`}
                        />
                        <span aria-hidden="true">|</span>
                        <input
                          value={github}
                          onChange={(event) => setLinkFor(/github\.com/i, event.target.value)}
                          placeholder="github.com/you"
                          aria-label="GitHub URL"
                          size={Math.max(14, (github || 'github.com/you').length)}
                          className={`${PAPER_INPUT} min-w-[14ch] text-center text-[#2F80ED]`}
                        />
                        <span aria-hidden="true">|</span>
                        <input
                          value={portfolio}
                          onChange={(event) => setPortfolio(event.target.value)}
                          placeholder="your-site.com"
                          aria-label="Portfolio or website URL"
                          size={Math.max(12, (portfolio || 'your-site.com').length)}
                          className={`${PAPER_INPUT} min-w-[12ch] text-center text-[#2F80ED]`}
                        />
                        <input
                          value={contact.portfolio_label || ''}
                          onChange={(event) => setContactField('portfolio_label', event.target.value)}
                          placeholder="site label"
                          aria-label="Portfolio link label shown in the PDF"
                          title="Shown in place of the URL in the compiled PDF"
                          size={Math.max(10, (contact.portfolio_label || 'site label').length)}
                          className={`${PAPER_INPUT} min-w-[10ch] text-center text-[#777] italic`}
                        />
                      </div>
                    </header>

                    {/* ── Summary ────────────────────────────────────────── */}
                    <JakeSection title="Summary">
                      <LineInput
                        value={summaryText}
                        onChange={(event) => updateSummary(event.target.value)}
                        placeholder="One or two lines: year, major, what you build, what you want next…"
                        ariaLabel="Summary"
                        className="mt-1 w-full text-[11px] leading-relaxed"
                        style={{ fontSize: '11px', lineHeight: 1.45 }}
                      />
                    </JakeSection>

                    {/* ── Education ──────────────────────────────────────── */}

                    {/* ── Work Experience ────────────────────────────────── */}
                    <JakeSection
                      title="Experience"
                      onAdd={() =>
                        addEntryBlock(
                          /^(experience|work experience|professional experience|employment)$/i,
                          'Experience',
                        )
                      }
                      addLabel="Add role"
                    >
                      {experienceBlocks.length === 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            addEntryBlock(
                              /^(experience|work experience|professional experience|employment)$/i,
                              'Experience',
                            )
                          }
                          className="mt-2 inline-flex items-center gap-1 text-[11px] text-[#777] hover:text-[#111]"
                        >
                          <Plus size={11} aria-hidden="true" /> Add your first role
                        </button>
                      )}
                      {experienceBlocks.map((block, blockIndex) => {
                        const parsed = parseExperienceLine(block.entryLine.text || '');
                        const pattern =
                          /^(experience|work experience|professional experience|employment)$/i;
                        return (
                          <div key={block.entryLine.id} className="group mt-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-start justify-between gap-4">
                                <input
                                  value={parsed.company}
                                  onChange={(event) =>
                                    updateEntryField(
                                      pattern,
                                      blockIndex,
                                      'company',
                                      event.target.value,
                                      parseExperienceLine,
                                      formatExperienceEntry,
                                    )
                                  }
                                  placeholder="Company"
                                  aria-label="Company"
                                  className={`${PAPER_INPUT} min-w-0 flex-1 text-[13px] font-bold`}
                                />
                                <input
                                  value={parsed.dates}
                                  onChange={(event) =>
                                    updateEntryField(
                                      pattern,
                                      blockIndex,
                                      'dates',
                                      event.target.value,
                                      parseExperienceLine,
                                      formatExperienceEntry,
                                    )
                                  }
                                  placeholder="Dates"
                                  aria-label="Role dates"
                                  className={`${PAPER_INPUT} w-32 shrink-0 text-right text-[11px] font-semibold`}
                                />
                              </div>
                              <EntryControls
                                label="role"
                                upDisabled={blockIndex === 0}
                                downDisabled={blockIndex === experienceBlocks.length - 1}
                                onUp={() => moveEntryBlock(pattern, blockIndex, -1)}
                                onDown={() => moveEntryBlock(pattern, blockIndex, 1)}
                                onRemove={() => removeEntryBlock(pattern, blockIndex)}
                              />
                            </div>
                            <div className="flex min-w-0 items-start justify-between gap-4">
                              <input
                                value={parsed.role}
                                onChange={(event) =>
                                  updateEntryField(
                                    pattern,
                                    blockIndex,
                                    'role',
                                    event.target.value,
                                    parseExperienceLine,
                                    formatExperienceEntry,
                                  )
                                }
                                placeholder="Role"
                                aria-label="Role"
                                className={`${PAPER_INPUT} min-w-0 flex-1 text-[11px] italic`}
                              />
                              <input
                                value={parsed.location}
                                onChange={(event) =>
                                  updateEntryField(
                                    pattern,
                                    blockIndex,
                                    'location',
                                    event.target.value,
                                    parseExperienceLine,
                                    formatExperienceEntry,
                                  )
                                }
                                placeholder="Location"
                                aria-label="Role location"
                                className={`${PAPER_INPUT} w-32 shrink-0 text-right text-[11px] italic`}
                              />
                            </div>
                            <ul className="ml-[0.19in] mt-0.5 list-disc space-y-[1pt] text-[11px]">
                              {block.details.map((line) => (
                                <li key={line.id} className="text-[11px] leading-snug">
                                  <span className="flex items-start gap-1">
                                    <LineInput
                                      value={line.text}
                                      onChange={(event) =>
                                        updateLine(experienceSection.id, line.id, {
                                          text: event.target.value,
                                          kind: 'bullet',
                                        })
                                      }
                                      onEnter={() => addDetailLine(pattern, 'Experience', blockIndex)}
                                      onBackspaceEmpty={() => removeDetailLine(pattern, line.id)}
                                      placeholder="What did you build, measure, or improve? Start with a verb…"
                                      ariaLabel="Role achievement"
                                      style={{ fontSize: '11px', lineHeight: 1.4 }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => removeDetailLine(pattern, line.id)}
                                      aria-label="Remove bullet"
                                      className="shrink-0 rounded p-0.5 text-[#bbb] hover:bg-[#fdecec] hover:text-[#a3261a]"
                                    >
                                      <Trash2 size={10} aria-hidden="true" />
                                    </button>
                                  </span>
                                </li>
                              ))}
                            </ul>
                            <button
                              type="button"
                              onClick={() => addDetailLine(pattern, 'Experience', blockIndex)}
                              className="ml-1 mt-0.5 inline-flex items-center gap-1 text-[10px] text-[#999] hover:text-[#111]"
                            >
                              <Plus size={10} aria-hidden="true" /> Add bullet
                            </button>
                          </div>
                        );
                      })}
                    </JakeSection>

                    {/* ── Projects ───────────────────────────────────────── */}
                    <JakeSection
                      title="Projects"
                      onAdd={() =>
                        addEntryBlock(/^(projects?|project experience)$/i, 'Projects')
                      }
                      addLabel="Add project"
                    >
                      {projectsBlocks.length === 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            addEntryBlock(/^(projects?|project experience)$/i, 'Projects')
                          }
                          className="mt-2 inline-flex items-center gap-1 text-[11px] text-[#777] hover:text-[#111]"
                        >
                          <Plus size={11} aria-hidden="true" /> Add your first project
                        </button>
                      )}
                      {projectsBlocks.map((block, blockIndex) => {
                        const parsed = parseProjectLine(block.entryLine.text || '');
                        const pattern = /^(projects?|project experience)$/i;
                        return (
                          <div key={block.entryLine.id} className="group mt-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-start justify-between gap-4">
                                <span className="flex min-w-0 flex-1 items-baseline gap-1 text-[12px]">
                                  <input
                                    value={parsed.name}
                                    onChange={(event) =>
                                      updateEntryField(
                                        pattern,
                                        blockIndex,
                                        'name',
                                        event.target.value,
                                        parseProjectLine,
                                        formatProjectEntry,
                                      )
                                    }
                                    placeholder="Project name"
                                    aria-label="Project name"
                                    className={`${PAPER_INPUT} min-w-[8ch] flex-1 font-bold`}
                                  />
                                  <input
                                    value={parsed.context}
                                    onChange={(event) =>
                                      updateEntryField(
                                        pattern,
                                        blockIndex,
                                        'context',
                                        event.target.value,
                                        parseProjectLine,
                                        formatProjectEntry,
                                      )
                                    }
                                    placeholder="stack"
                                    aria-label="Project context"
                                    className={`${PAPER_INPUT} min-w-[6ch] flex-1 font-normal italic`}
                                  />
                                </span>
                                <input
                                  value={parsed.dates}
                                  onChange={(event) =>
                                    updateEntryField(
                                      pattern,
                                      blockIndex,
                                      'dates',
                                      event.target.value,
                                      parseProjectLine,
                                      formatProjectEntry,
                                    )
                                  }
                                  placeholder="Dates"
                                  aria-label="Project dates"
                                  className={`${PAPER_INPUT} w-32 shrink-0 text-right text-[11px] font-semibold`}
                                />
                              </div>
                              <EntryControls
                                label="project"
                                upDisabled={blockIndex === 0}
                                downDisabled={blockIndex === projectsBlocks.length - 1}
                                onUp={() => moveEntryBlock(pattern, blockIndex, -1)}
                                onDown={() => moveEntryBlock(pattern, blockIndex, 1)}
                                onRemove={() => removeEntryBlock(pattern, blockIndex)}
                              />
                            </div>
                            {(block.entryLine.links || []).length > 0 && (
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px]">
                                {(block.entryLine.links || []).map((link, linkIndex) => (
                                  <span key={linkIndex} className="inline-flex items-center gap-0.5">
                                    <span aria-hidden="true" className="text-[#999]">|</span>
                                    <input
                                      value={link.label || ''}
                                      onChange={(event) =>
                                        updateProjectLink(blockIndex, linkIndex, 'label', event.target.value)
                                      }
                                      placeholder="Live Demo"
                                      aria-label="Project link label"
                                      size={Math.max(8, ((link.label || 'Live Demo').length))}
                                      className={`${PAPER_INPUT} min-w-[8ch] text-[#2F80ED]`}
                                    />
                                    <input
                                      value={link.url || ''}
                                      onChange={(event) =>
                                        updateProjectLink(blockIndex, linkIndex, 'url', event.target.value)
                                      }
                                      placeholder="https://…"
                                      aria-label="Project link URL"
                                      size={Math.max(10, ((link.url || 'https://…').length))}
                                      className={`${PAPER_INPUT} min-w-[10ch] text-[#777]`}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => removeProjectLink(blockIndex, linkIndex)}
                                      aria-label="Remove project link"
                                      className="rounded p-0.5 text-[#bbb] hover:bg-[#fdecec] hover:text-[#a3261a]"
                                    >
                                      <Trash2 size={10} aria-hidden="true" />
                                    </button>
                                  </span>
                                ))}
                              </div>
                            )}
                            <div className="ml-1 mt-0.5 flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => addProjectLink(blockIndex)}
                                className="inline-flex items-center gap-1 text-[10px] text-[#999] hover:text-[#111]"
                              >
                                <Plus size={10} aria-hidden="true" /> Add link
                              </button>
                            </div>
                            <ul className="ml-[0.19in] mt-0.5 list-disc space-y-[1pt] text-[11px]">
                              {block.details.map((line) => (
                                <li key={line.id} className="text-[11px] leading-snug">
                                  <span className="flex items-start gap-1">
                                    <LineInput
                                      value={line.text}
                                      onChange={(event) =>
                                        updateLine(projectsSection.id, line.id, {
                                          text: event.target.value,
                                          kind: 'bullet',
                                        })
                                      }
                                      onEnter={() => addDetailLine(pattern, 'Projects', blockIndex)}
                                      onBackspaceEmpty={() => removeDetailLine(pattern, line.id)}
                                      placeholder="What does it do, and what did you use to build it?…"
                                      ariaLabel="Project bullet"
                                      style={{ fontSize: '11px', lineHeight: 1.4 }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => removeDetailLine(pattern, line.id)}
                                      aria-label="Remove bullet"
                                      className="shrink-0 rounded p-0.5 text-[#bbb] hover:bg-[#fdecec] hover:text-[#a3261a]"
                                    >
                                      <Trash2 size={10} aria-hidden="true" />
                                    </button>
                                  </span>
                                </li>
                              ))}
                            </ul>
                            <button
                              type="button"
                              onClick={() => addDetailLine(pattern, 'Projects', blockIndex)}
                              className="ml-1 mt-0.5 inline-flex items-center gap-1 text-[10px] text-[#999] hover:text-[#111]"
                            >
                              <Plus size={10} aria-hidden="true" /> Add bullet
                            </button>
                          </div>
                        );
                      })}
                    </JakeSection>
                    <JakeSection
                      title="Education"
                      onAdd={() => addEntryBlock(/^education$/i, 'Education')}
                      addLabel="Add school"
                    >
                      {educationBlocks.length === 0 && (
                        <button
                          type="button"
                          onClick={() => addEntryBlock(/^education$/i, 'Education')}
                          className="mt-2 inline-flex items-center gap-1 text-[11px] text-[#777] hover:text-[#111]"
                        >
                          <Plus size={11} aria-hidden="true" /> Add your school
                        </button>
                      )}
                      {educationBlocks.map((block, blockIndex) => {
                        const parsed = parseEducationLine(block.entryLine.text || '');
                        return (
                          <div key={block.entryLine.id} className="group mt-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-start justify-between gap-4">
                                <input
                                  value={parsed.institution}
                                  onChange={(event) =>
                                    updateEntryField(
                                      /^education$/i,
                                      blockIndex,
                                      'institution',
                                      event.target.value,
                                      parseEducationLine,
                                      formatEducationEntry,
                                    )
                                  }
                                  placeholder="School"
                                  aria-label="School"
                                  className={`${PAPER_INPUT} min-w-0 flex-1 text-[13px] font-bold`}
                                />
                                <input
                                  value={parsed.location}
                                  onChange={(event) =>
                                    updateEntryField(
                                      /^education$/i,
                                      blockIndex,
                                      'location',
                                      event.target.value,
                                      parseEducationLine,
                                      formatEducationEntry,
                                    )
                                  }
                                  placeholder="Location"
                                  aria-label="School location"
                                  className={`${PAPER_INPUT} w-32 shrink-0 text-right text-[11px] font-semibold`}
                                />
                              </div>
                              <EntryControls
                                label="school"
                                upDisabled={blockIndex === 0}
                                downDisabled={blockIndex === educationBlocks.length - 1}
                                onUp={() => moveEntryBlock(/^education$/i, blockIndex, -1)}
                                onDown={() => moveEntryBlock(/^education$/i, blockIndex, 1)}
                                onRemove={() => removeEntryBlock(/^education$/i, blockIndex)}
                              />
                            </div>
                            <div className="flex min-w-0 items-start justify-between gap-4">
                              <input
                                value={parsed.degree}
                                onChange={(event) =>
                                  updateEntryField(
                                    /^education$/i,
                                    blockIndex,
                                    'degree',
                                    event.target.value,
                                    parseEducationLine,
                                    formatEducationEntry,
                                  )
                                }
                                placeholder="Degree, major"
                                aria-label="Degree"
                                className={`${PAPER_INPUT} min-w-0 flex-1 text-[11px] italic`}
                              />
                              <input
                                value={parsed.dates}
                                onChange={(event) =>
                                  updateEntryField(
                                    /^education$/i,
                                    blockIndex,
                                    'dates',
                                    event.target.value,
                                    parseEducationLine,
                                    formatEducationEntry,
                                  )
                                }
                                placeholder="Dates"
                                aria-label="Education dates"
                                className={`${PAPER_INPUT} w-32 shrink-0 text-right text-[11px] italic`}
                              />
                            </div>
                            <ul className="ml-[0.19in] mt-0.5 list-disc space-y-[1pt] text-[11px]">
                              {block.details.map((line) => (
                                <li key={line.id} className="text-[11px] leading-snug">
                                  <span className="flex items-start gap-1">
                                    <LineInput
                                      value={line.text}
                                      onChange={(event) =>
                                        updateLine(educationSection.id, line.id, {
                                          text: event.target.value,
                                          kind: 'bullet',
                                        })
                                      }
                                      onEnter={() => addDetailLine(/^education$/i, 'Education', blockIndex)}
                                      onBackspaceEmpty={() =>
                                        removeDetailLine(/^education$/i, line.id)
                                      }
                                      placeholder={detailPlaceholder('education')}
                                      ariaLabel="Education detail"
                                      style={{ fontSize: '11px', lineHeight: 1.4 }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => removeDetailLine(/^education$/i, line.id)}
                                      aria-label="Remove education detail"
                                      className="shrink-0 rounded p-0.5 text-[#bbb] hover:bg-[#fdecec] hover:text-[#a3261a]"
                                    >
                                      <Trash2 size={10} aria-hidden="true" />
                                    </button>
                                  </span>
                                </li>
                              ))}
                            </ul>
                            <button
                              type="button"
                              onClick={() => addDetailLine(/^education$/i, 'Education', blockIndex)}
                              className="ml-1 mt-0.5 inline-flex items-center gap-1 text-[10px] text-[#999] hover:text-[#111]"
                            >
                              <Plus size={10} aria-hidden="true" /> Add detail
                            </button>
                          </div>
                        );
                      })}
                    </JakeSection>

                    {/* ── Awards ─────────────────────────────────────────── */}
                    <JakeSection
                      title="Awards"
                      onAdd={addAward}
                      addLabel="Add award"
                    >
                      {awardsBlocks.length > 0 &&
                        awardsBlocks.map((block, blockIndex) => {
                          if (!block.entryLine.text && awardsBlocks.length > 1) {
                            // Still render empty rows so they can be filled in.
                          }
                          const parsed = parseAwardLine(block.entryLine.text || '');
                          return (
                            <div
                              key={block.entryLine.id}
                              className="mt-1 flex items-start justify-between gap-2"
                            >
                              <div className="flex min-w-0 flex-1 items-baseline justify-between gap-4">
                                <span className="flex min-w-0 flex-1 items-baseline gap-1 text-[12px]">
                                  <input
                                    value={parsed.title}
                                    onChange={(event) =>
                                      updateAwardField(blockIndex, 'title', event.target.value)
                                    }
                                    placeholder="Award"
                                    aria-label="Award title"
                                    className={`${PAPER_INPUT} min-w-[8ch] flex-1 font-bold`}
                                  />
                                  <input
                                    value={parsed.org}
                                    onChange={(event) =>
                                      updateAwardField(blockIndex, 'org', event.target.value)
                                    }
                                    placeholder="organization"
                                    aria-label="Award organization"
                                    className={`${PAPER_INPUT} min-w-[6ch] flex-1 font-normal italic`}
                                  />
                                </span>
                                <input
                                  value={parsed.year}
                                  onChange={(event) =>
                                    updateAwardField(blockIndex, 'year', event.target.value)
                                  }
                                  placeholder="Year"
                                  aria-label="Award year"
                                  className={`${PAPER_INPUT} w-24 shrink-0 text-right text-[11px] font-semibold`}
                                />
                              </div>
                              <EntryControls
                                label="award"
                                upDisabled={blockIndex === 0}
                                downDisabled={blockIndex === awardsBlocks.length - 1}
                                onUp={() =>
                                  moveEntryBlock(/^(awards?|honors?)$/i, blockIndex, -1)
                                }
                                onDown={() =>
                                  moveEntryBlock(/^(awards?|honors?)$/i, blockIndex, 1)
                                }
                                onRemove={() => removeAward(blockIndex)}
                              />
                            </div>
                          );
                        })}
                    </JakeSection>

                    {/* ── Skills ─────────────────────────────────────────── */}
                    <JakeSection title="Technical Skills" onAdd={addSkillRow} addLabel="Add row">
                      {(skillsSection?.lines || []).map((line) => {
                        const colon = line.text.indexOf(':');
                        const category = colon > 0 ? line.text.slice(0, colon).trim() : '';
                        const items = colon > 0 ? line.text.slice(colon + 1).trim() : line.text;
                        return (
                          <div key={line.id} className="mt-0.5 flex items-baseline gap-1 text-[11.5px]">
                            <input
                              value={category}
                              onChange={(event) =>
                                updateSkillRow(line.id, 'category', event.target.value)
                              }
                              placeholder="Category"
                              aria-label="Skill category"
                              className={`${PAPER_INPUT} w-32 shrink-0 font-bold`}
                            />
                            {category && <span aria-hidden="true" className="shrink-0">:</span>}
                            <span className="flex min-w-0 flex-1 items-start gap-1">
                              <LineInput
                                value={items}
                                onChange={(event) =>
                                  updateSkillRow(line.id, 'items', event.target.value)
                                }
                                onEnter={addSkillRow}
                                onBackspaceEmpty={() =>
                                  (skillsSection?.lines || []).length > 1 &&
                                  removeSkillRow(line.id)
                                }
                                placeholder="Python, JavaScript, React, SQL, Git"
                                ariaLabel="Skills"
                                style={{ fontSize: '11px', lineHeight: 1.4 }}
                              />
                              <button
                                type="button"
                                onClick={() => removeSkillRow(line.id)}
                                aria-label="Remove skill row"
                                className="shrink-0 rounded p-0.5 text-[#bbb] hover:bg-[#fdecec] hover:text-[#a3261a]"
                              >
                                <Trash2 size={10} aria-hidden="true" />
                              </button>
                            </span>
                          </div>
                        );
                      })}
                    </JakeSection>

                    {/* ── Extra sections ─────────────────────────────────── */}
                    {extraSections.map((section) => (
                      <JakeSection
                        key={section.id}
                        title={
                          <input
                            value={section.heading}
                            onChange={(event) =>
                              updateExtraHeading(section.id, event.target.value)
                            }
                            aria-label="Section heading"
                            className={`${PAPER_INPUT} min-w-0 flex-1 font-bold`}
                          />
                        }
                        onAdd={() =>
                          mutateSectionLines(
                            new RegExp(`^${section.heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
                            section.heading,
                            (lines) => [...lines, createLine('', 'bullet')],
                          )
                        }
                        addLabel="Add line"
                      >
                        <div className="mb-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => removeExtraSection(section.id)}
                            className="inline-flex items-center gap-1 text-[10px] text-[#999] hover:text-[#a3261a]"
                          >
                            <Trash2 size={10} aria-hidden="true" /> Remove section
                          </button>
                        </div>
                        <ul className="ml-[0.19in] mt-0.5 list-disc space-y-[1pt] text-[11px]">
                          {(section.lines || []).map((line) => (
                            <li key={line.id} className="text-[11px] leading-snug">
                              <span className="flex items-start gap-1">
                                <LineInput
                                  value={line.text}
                                  onChange={(event) =>
                                    updateLine(section.id, line.id, {
                                      text: event.target.value,
                                      kind: 'bullet',
                                    })
                                  }
                                  placeholder="Write here…"
                                  ariaLabel={`${section.heading} line`}
                                  style={{ fontSize: '11px', lineHeight: 1.4 }}
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setContent((current) => ({
                                      ...current,
                                      sections: current.sections.map((item) =>
                                        item.id === section.id
                                          ? {
                                              ...item,
                                              lines: item.lines.filter((l) => l.id !== line.id),
                                            }
                                          : item,
                                      ),
                                    }))
                                  }
                                  aria-label="Remove line"
                                  className="shrink-0 rounded p-0.5 text-[#bbb] hover:bg-[#fdecec] hover:text-[#a3261a]"
                                >
                                  <Trash2 size={10} aria-hidden="true" />
                                </button>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </JakeSection>
                    ))}

                    <button
                      type="button"
                      onClick={addExtraSection}
                      className="mt-5 inline-flex items-center gap-1 rounded border border-dashed border-[#c9c9c9] px-2.5 py-1 text-[10px] text-[#777] hover:border-[#888] hover:text-[#111]"
                    >
                      <Plus size={11} aria-hidden="true" />
                      Add section
                    </button>
                  </article>
                </div>
                )}
              </div>

              <aside className="space-y-4 xl:sticky xl:top-6 xl:self-start">
                <section className="rounded-2xl border border-border-color bg-bg-surface p-5">
                  <p className="kicker">Source</p>
                  <h3 className="mt-1 font-display text-[19px] font-semibold tracking-tight">
                    Resume source
                  </h3>
                  <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
                    {resumeRow
                      ? 'Replace the saved resume with a new version. The browser extracts it locally; only the edited sections are saved.'
                      : 'Start with your current resume. The browser extracts it locally; only the edited sections are saved.'}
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
                    Single-column, ATS-friendly LaTeX (MIT). The preview is the
                    compiled PDF itself; the .tex file opens in Overleaf.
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
