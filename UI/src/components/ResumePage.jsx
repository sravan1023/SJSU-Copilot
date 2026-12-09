import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileCode,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  Save,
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
import { parseLatexResume } from '../resume/parseLatexResume';
import { compileTypstPdf } from '../typst/compilePdf';
import { toTypstData } from '../typst/resumeData';
import ResumeCheckPanel from './ResumeCheckPanel';
import {
  AwardsEditor,
  EducationEditor,
  ExperienceEditor,
  ExtraEditor,
  InterestsEditor,
  MobileSectionBar,
  ProfileEditor,
  ProjectsEditor,
  PublicationsEditor,
  SectionRail,
  SkillsEditor,
  SummaryEditor,
} from './resume/ResumeForms';
import { STANDARD_SECTIONS } from './resume/sections';
import { supabase } from '../supabaseClient';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

const TEXTAREA =
  'w-full resize-y rounded-md border border-border-color bg-bg-main px-3 py-2 text-[13px] leading-relaxed text-text-primary placeholder:text-text-secondary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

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
  /^(summary|profile|objective|education|experience|work experience|professional experience|employment|projects?|project experience|publications?|papers?|skills|technical skills|technologies|leadership|volunteer|volunteership|community service|awards?|honors?|interests?)$/i;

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

/** Wide layout (xl): the form and the PDF sit side by side. */
function useWideScreen() {
  const [wide, setWide] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1280px)').matches : false,
  );
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1280px)');
    const update = () => setWide(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return wide;
}

export default function ResumePage({ user, onBack, onTailor, onOpenJobBoard }) {
  const [resumeRow, setResumeRow] = useState(null);
  const [content, setContent] = useState(() => emptyResume());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [tailorBusy, setTailorBusy] = useState(false);
  const [exporting, setExporting] = useState(null);
  // Workspace mode: Write and Check on wide screens (the PDF always sits
  // beside them), plus Preview on narrow screens. activeSection is a rail key
  // ('profile', 'education', …) or a custom section id.
  const [mode, setMode] = useState('write');
  const [activeSection, setActiveSection] = useState('profile');
  const [pdfBytes, setPdfBytes] = useState(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [pdfFresh, setPdfFresh] = useState(false);
  const compileSeq = useRef(0);
  const compiledHash = useRef('');
  const fileRef = useRef(null);
  const latexFileRef = useRef(null);
  // Latest content, for save results that arrive after newer edits.
  const contentRef = useRef(content);
  contentRef.current = content;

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

  const selectedRole = trackedRoles[0] || null;

  const contact = content.contact || {};
  const wide = useWideScreen();
  const effectiveMode = wide && mode === 'preview' ? 'write' : mode;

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
        setMode('write');
        setActiveSection('profile');
        void compilePreview(normalized, { force: true });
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
    setSaveFailed(false);
    setPdfFresh(false);
    setStatus('');
    setError('');
  };

  // Compile the given content to PDF bytes for the preview. A newer compile
  // supersedes an older one, identical payloads are skipped, and the last good
  // PDF stays on screen while a new one builds.
  const compilePreview = async (source, { force = false } = {}) => {
    const snapshot = source || content;
    if (!user?.id || isResumeEmpty(snapshot)) return;
    const payload = resumeToLatexPayload(snapshot);
    const hash = JSON.stringify(payload);
    if (!force && hash === compiledHash.current && pdfBytes) return pdfBytes;
    const seq = compileSeq.current + 1;
    compileSeq.current = seq;
    setPdfLoading(true);
    setPdfError('');
    try {
      const buffer = await compileTypstPdf(toTypstData(payload));
      if (seq !== compileSeq.current) return null;
      compiledHash.current = hash;
      setPdfBytes(buffer);
      setPdfFresh(true);
      return buffer;
    } catch (compileError) {
      if (seq !== compileSeq.current) return null;
      setPdfError(compileError?.message || 'Could not compile the preview.');
      setPdfFresh(false);
      return null;
    } finally {
      if (seq === compileSeq.current) setPdfLoading(false);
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

  // Update one Jake field by rebuilding that block's entry line. `kind`
  // selects the parser/serializer pair: education, experience, project, award.
  const FIELD_PARTS = {
    education: [parseEducationLine, formatEducationEntry],
    experience: [parseExperienceLine, formatExperienceEntry],
    project: [parseProjectLine, formatProjectEntry],
    award: [parseAwardLine, formatAwardEntry],
  };
  const updateEntryField = (pattern, blockIndex, field, value, kind) => {
    const [parse, format] = FIELD_PARTS[kind] || FIELD_PARTS.experience;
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

  const setEducationGpa = (pattern, blockIndex, gpa, baseDegree) => {
    const suffix = gpa.trim() ? ` (GPA: ${gpa.trim()})` : '';
    updateEntryField(pattern, blockIndex, 'degree', `${baseDegree}${suffix}`.trim(), 'education');
  };

  const setEntryRange = (pattern, blockIndex, start, end, kind = 'experience') => {
    const dates = [start.trim(), end.trim()].filter(Boolean).join(' -- ');
    updateEntryField(pattern, blockIndex, 'dates', dates, kind);
  };

  const setEducationRange = (pattern, blockIndex, start, end) => {
    setEntryRange(pattern, blockIndex, start, end, 'education');
  };

  const setEducationDetail = (pattern, blockIndex, kind, value) => {
    const label = kind === 'coursework' ? 'Relevant Coursework' : 'Involvement';
    const clean = String(value || '').trim();
    setContent((current) => {
      const section = (current.sections || []).find((item) => pattern.test(item.heading));
      if (!section) return current;
      const block = splitBlocks(section)[blockIndex];
      if (!block) return current;
      const prefix = new RegExp(`^${label}:?\\s*`, 'i');
      const existing = (block.details || []).find((line) => prefix.test(line.text));
      if (existing) {
        return {
          ...current,
          sections: current.sections.map((item) =>
            item.id === section.id
              ? {
                  ...item,
                  lines: item.lines
                    .map((line) =>
                      line.id === existing.id
                        ? { ...line, text: clean ? `${label}: ${clean}` : '' }
                        : line,
                    )
                    .filter((line) => line.text !== ''),
                }
              : item,
          ),
        };
      }
      if (!clean) return current;
      const lastDetail = block.details[block.details.length - 1];
      const at = lastDetail
        ? section.lines.findIndex((line) => line.id === lastDetail.id)
        : section.lines.findIndex((line) => line.id === block.entryLine.id);
      const lines = [...section.lines];
      lines.splice(at + 1, 0, createLine(`${label}: ${clean}`, 'bullet'));
      return {
        ...current,
        sections: current.sections.map((item) =>
          item.id === section.id ? { ...item, lines } : item,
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

  const updateInterests = (value) => {
    setContent((current) => {
      let sections = current.sections || [];
      let section = sections.find((item) => /^interests?$/i.test(item.heading));
      if (!section) {
        section = createSection('Interests', []);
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

  const addPublication = () => {
    mutateSectionLines(/^(publications?|papers?)$/i, 'Publications', (lines) => [
      ...lines,
      createLine('', 'plain'),
    ]);
  };

  const updatePublicationText = (lineId, text) => {
    setContent((current) => {
      const section = (current.sections || []).find((item) => /^(publications?|papers?)$/i.test(item.heading));
      if (!section) return current;
      return {
        ...current,
        sections: current.sections.map((item) =>
          item.id === section.id
            ? {
                ...item,
                lines: item.lines.map((line) => (line.id === lineId ? { ...line, text } : line)),
              }
            : item,
        ),
      };
    });
    markDirty();
  };

  const updatePublicationUrl = (lineId, value) => {
    const clean = String(value || '').trim();
    setContent((current) => {
      const section = (current.sections || []).find((item) => /^(publications?|papers?)$/i.test(item.heading));
      if (!section) return current;
      const links = clean
        ? [{ label: '', url: /^(?:https?:\/\/|mailto:)/i.test(clean) ? clean : `https://${clean}` }]
        : [];
      return {
        ...current,
        sections: current.sections.map((item) =>
          item.id === section.id
            ? {
                ...item,
                lines: item.lines.map((line) => (line.id === lineId ? { ...line, links } : line)),
              }
            : item,
        ),
      };
    });
    markDirty();
  };

  const removePublication = (lineId) => {
    setContent((current) => {
      const section = (current.sections || []).find((item) => /^(publications?|papers?)$/i.test(item.heading));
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
    const section = createSection('New section', [createLine('', 'bullet')]);
    setContent((current) => ({
      ...current,
      sections: [...current.sections, section],
    }));
    setActiveSection(section.id);
    markDirty();
  };

  const addExtraLine = (sectionId) => {
    setContent((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === sectionId
          ? { ...section, lines: [...section.lines, createLine('', 'bullet')] }
          : section,
      ),
    }));
    markDirty();
  };

  const removeExtraLine = (sectionId, lineId) => {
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

  const removeExtraSection = (sectionId) => {
    if (!window.confirm('Remove this section? You can add it back later.')) return;
    setContent((current) => ({
      ...current,
      sections: current.sections.filter((section) => section.id !== sectionId),
    }));
    if (activeSection === sectionId) setActiveSection('profile');
    markDirty();
  };

  const save = async () => {
    if (!user?.id || saving) return;
    if (isResumeEmpty(content)) {
      setError('Add your name or some experience before saving.');
      return;
    }
    const snapshot = content;
    setSaving(true);
    setSaveFailed(false);
    setError('');
    const name = (content.contact?.name || 'My resume').slice(0, 120);
    const payload = { user_id: user.id, name, content, is_master: true };
    // A save that finishes after newer edits must not mark those edits saved.
    const settle = (row) => {
      setResumeRow(row);
      if (contentRef.current === snapshot) {
        setDirty(false);
        setSaveFailed(false);
        setPdfFresh(false);
        setStatus('Saved just now');
        void compilePreview(snapshot);
      } else {
        setStatus('Unsaved changes');
      }
    };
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
            settle(retry.data);
            return;
          }
        }
        throw result.error;
      }

      settle(result.data);
    } catch (saveError) {
      setSaveFailed(true);
      setError(saveError?.message || 'Could not save your resume.');
      setStatus('Not saved');
    } finally {
      setSaving(false);
    }
  };

  // Autosave: 900ms after typing stops. Manual Save stays as a fallback.
  useEffect(() => {
    if (!dirty || saving || saveFailed || loading || !user?.id || isResumeEmpty(content)) return undefined;
    const timer = window.setTimeout(() => {
      void save({ auto: true });
    }, 900);
    return () => window.clearTimeout(timer);
    // save is recreated each render; the timer must restart only on edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, dirty, saving, saveFailed, loading, user?.id]);

  // Debounced preview compile: 1.2s after edits settle. Save also compiles;
  // identical payloads are skipped by compilePreview's hash check.
  useEffect(() => {
    if (!dirty || isResumeEmpty(content) || !user?.id) return undefined;
    const timer = window.setTimeout(() => {
      void compilePreview(content);
    }, 1200);
    return () => window.clearTimeout(timer);
    // compilePreview is recreated each render; restart only on edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, dirty, user?.id]);

  const chooseMode = (next) => {
    setMode(next);
    if (next !== 'write' && !pdfFresh && !isResumeEmpty(content)) {
      void compilePreview(content);
    }
  };

  const handleLatexFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = parseLatexResume(await file.text());
      setContent(parsed);
      setActiveSection('profile');
      setDirty(true);
      setPdfFresh(false);
      setStatus('LaTeX imported. Review the fields, then save.');
    } catch (importError) {
      setError(`Could not read that LaTeX file: ${importError.message}`);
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
    } catch (uploadError) {
      setError(uploadError?.message || 'Could not read that PDF. Paste the text instead.');
    } finally {
      setUploading(false);
    }
  };

  const applyPastedText = () => {
    const text = pasteText.trim();
    if (!text) return;
    const isLatex = /\\(documentclass|begin\{document\}|resumeEntry|resumeSubheading|section\{)/.test(text);
    try {
      const parsed = isLatex ? parseLatexResume(text) : parseResumeText(text);
      setContent(parsed);
      setPasteText('');
      setPasteOpen(false);
      setActiveSection('profile');
      setDirty(true);
      setPdfFresh(false);
      setStatus(isLatex ? 'LaTeX imported. Review the fields, then save.' : 'Parsed. Review the fields, then save.');
    } catch (importError) {
      setError(
        `Could not read that ${isLatex ? 'LaTeX' : 'text'}: ${importError.message}. You can still paste plain text.`,
      );
    }
  };

  const startBlank = () => {
    setContent(emptyResume());
    setDirty(true);
    setPdfFresh(false);
    setStatus('Blank resume ready.');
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
    if (format === 'pdf') {
      const bytes = pdfFresh && pdfBytes ? pdfBytes : await compilePreview(content, { force: true });
      if (bytes) {
        downloadBlob(new Blob([bytes], { type: 'application/pdf' }), 'jakes-resume.pdf');
        setStatus('Jake’s Resume PDF downloaded');
      }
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

  const wrap = 'mx-auto w-full max-w-[96rem] px-5 md:px-10';
  // Columns: sections | form | preview. The rail is narrow at xl so the form
  // keeps a usable width beside the app sidebar; 2xl gives every column room.
  const grid =
    'gap-6 xl:grid-cols-[11rem_minmax(0,1fr)_minmax(20rem,0.85fr)] xl:gap-8 2xl:grid-cols-[13.5rem_minmax(0,36rem)_minmax(30rem,1fr)] 2xl:gap-10';

  const sections = content.sections || [];
  const summarySection = findSection(sections, /^(summary|profile|objective)$/i);
  const summaryText = (summarySection?.lines || []).map((line) => line.text).join(' ');
  const educationSection = findSection(sections, /^education$/i);
  const educationBlocks = splitBlocks(educationSection);
  const experienceSection = findSection(sections, /^(experience|work experience|professional experience|employment)$/i);
  const experienceBlocks = splitBlocks(experienceSection);
  const projectsSection = findSection(sections, /^(projects?|project experience)$/i);
  const projectsBlocks = splitBlocks(projectsSection);
  const publicationsSection = findSection(sections, /^(publications?|papers?)$/i);
  const publicationsLines = publicationsSection?.lines || [];
  const awardsSection = findSection(sections, /^(awards?|honors?)$/i);
  const awardsBlocks = splitBlocks(awardsSection);
  const skillsSection = findSection(sections, /^(skills|technical skills|technologies)$/i);
  const leadershipSection = findSection(sections, /^leadership$/i);
  const leadershipBlocks = splitBlocks(leadershipSection);
  const volunteerSection = findSection(sections, /^(volunteer|volunteership|community service)$/i);
  const volunteerBlocks = splitBlocks(volunteerSection);
  const interestsSection = findSection(sections, /^interests?$/i);
  const interestsText = (interestsSection?.lines || []).map((line) => line.text).join(' ');
  const extraSections = sections.filter(
    (section) => section.heading && !KNOWN_HEADINGS.test(section.heading),
  );

  const needsRepair =
    /@|linkedin\.com|github\.com/i.test(summaryText) ||
    educationBlocks.some((block) => {
      const parsed = parseEducationLine(block.entryLine.text || '');
      return parsed.institution && !parsed.degree;
    }) ||
    experienceBlocks.some((block) => {
      const parsed = parseExperienceLine(block.entryLine.text || '');
      return Boolean(parsed.company) && !parsed.role;
    });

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

  const railItems = [
    ...STANDARD_SECTIONS.map((item) => {
      let count = 0;
      if (item.key === 'summary') count = (summarySection?.lines || []).filter((line) => line.text).length;
      if (item.key === 'education') count = educationBlocks.length;
      if (item.key === 'experience') count = experienceBlocks.length;
      if (item.key === 'projects') count = projectsBlocks.length;
      if (item.key === 'publications') count = publicationsLines.length;
      if (item.key === 'skills') count = (skillsSection?.lines || []).filter((line) => line.text).length;
      if (item.key === 'leadership') count = leadershipBlocks.length;
      if (item.key === 'volunteer') count = volunteerBlocks.length;
      if (item.key === 'awards') count = awardsBlocks.length;
      if (item.key === 'interests') count = interestsText ? 1 : 0;
      return { ...item, count };
    }),
    ...extraSections.map((section) => ({
      key: section.id,
      label: section.heading || 'Section',
      icon: FileText,
      count: (section.lines || []).filter((line) => line.text).length,
    })),
  ];
  const activeKey = railItems.some((item) => item.key === activeSection)
    ? activeSection
    : 'profile';
  const activeExtra = extraSections.find((section) => section.id === activeKey) || null;

  const actions = {
    setContactField,
    setLinkFor,
    setPortfolio,
    parseEducationLine,
    parseExperienceLine,
    parseProjectLine,
    parseAwardLine,
    updateEntryField,
    addEntryBlock,
    removeEntryBlock,
    setEducationGpa,
    setEducationRange,
    setEducationDetail,
    setEntryRange,
    moveEntryBlock,
    updateLine,
    addDetailLine,
    removeDetailLine,
    updateSummary,
    addSkillRow,
    updateSkillRow,
    removeSkillRow,
    updateAwardField,
    addAward,
    removeAward,
    updateExtraHeading,
    removeExtraSection,
    addExtraLine,
    removeExtraLine,
    updateProjectLink,
    addProjectLink,
    removeProjectLink,
    addPublication,
    updatePublicationText,
    updatePublicationUrl,
    removePublication,
    updateInterests,
  };

  const tailorLabel = trackedRoles.length
    ? `Tailor for ${trackedRoles[0].company}`
    : 'Tailor with Student Support';
  const onTailorClick = trackedRoles.length ? tailor : onOpenJobBoard;

  const renderEditor = () => {
    if (activeKey === 'profile') {
      return (
        <ProfileEditor
          contact={content.contact || {}}
          linkedin={linkedin}
          github={github}
          portfolio={portfolio}
          summary={summaryText}
          onSummaryChange={updateSummary}
          actions={actions}
        />
      );
    }
    if (activeKey === 'summary') {
      return <SummaryEditor value={summaryText} onChange={updateSummary} />;
    }
    if (activeKey === 'education') {
      return (
        <EducationEditor
          blocks={educationBlocks}
          sectionId={educationSection?.id}
          actions={actions}
        />
      );
    }
    if (activeKey === 'experience') {
      return (
        <ExperienceEditor
          blocks={experienceBlocks}
          sectionId={experienceSection?.id}
          actions={actions}
        />
      );
    }
    if (activeKey === 'projects') {
      return (
        <ProjectsEditor
          blocks={projectsBlocks}
          sectionId={projectsSection?.id}
          actions={actions}
        />
      );
    }
    if (activeKey === 'publications') {
      return <PublicationsEditor lines={publicationsLines} actions={actions} />;
    }
    if (activeKey === 'skills') {
      return <SkillsEditor lines={skillsSection?.lines || []} actions={actions} />;
    }
    if (activeKey === 'leadership') {
      return (
        <ExperienceEditor
          blocks={leadershipBlocks}
          sectionId={leadershipSection?.id}
          actions={actions}
          pattern={/^leadership$/i}
          kicker="Leadership"
          title="Leadership and activities"
          description="Organizations you led or joined, with the role and what you actually did."
          addLabel="Add leadership role"
          companyLabel="Organization"
          companyPlaceholder="Longhorn Developers"
          rolePlaceholder="President"
        />
      );
    }
    if (activeKey === 'volunteer') {
      return (
        <ExperienceEditor
          blocks={volunteerBlocks}
          sectionId={volunteerSection?.id}
          actions={actions}
          pattern={/^(volunteer|volunteership|community service)$/i}
          kicker="Volunteer"
          title="Volunteer work"
          description="Community work, mentoring, service. Organization first, then the role."
          addLabel="Add volunteer role"
          companyLabel="Organization"
          companyPlaceholder="Code2040"
          rolePlaceholder="Mentor"
        />
      );
    }
    if (activeKey === 'awards') {
      return <AwardsEditor blocks={awardsBlocks} actions={actions} />;
    }
    if (activeKey === 'interests') {
      return <InterestsEditor value={interestsText} onChange={updateInterests} />;
    }
    if (activeExtra) {
      return <ExtraEditor section={activeExtra} actions={actions} />;
    }
    return null;
  };

  const busy = saving || pdfLoading;
  const statusTone = busy ? 'busy' : saveFailed ? 'bad' : dirty ? 'dirty' : resumeRow ? 'ok' : 'idle';
  const statusDot = {
    busy: 'animate-pulse bg-text-secondary',
    bad: 'bg-danger',
    dirty: 'bg-sjsu-gold',
    ok: 'bg-success',
    idle: 'bg-text-secondary/60',
  }[statusTone];
  const statusText = saving
    ? 'Saving…'
    : pdfLoading
      ? 'Compiling…'
      : status || (dirty ? 'Unsaved changes' : resumeRow ? 'Saved' : 'Not saved yet');
  const empty = isResumeEmpty(content);
  const views = [
    { id: 'write', label: 'Write', on: effectiveMode === 'write' },
    { id: 'preview', label: 'Preview', on: mode === 'preview', narrowOnly: true },
    { id: 'check', label: 'Check', on: effectiveMode === 'check', score: check.score },
  ];
  const previewState = pdfLoading ? 'Compiling' : dirty ? 'Updating' : empty ? 'Empty' : 'Up to date';

  return (
    <section
      aria-labelledby="resume-heading"
      className="flex h-full min-h-0 min-w-0 w-full flex-col bg-bg-main text-text-primary transition-colors duration-300"
    >
      <header className="border-b border-border-color">
        <div className={`${wrap} flex flex-wrap items-center gap-x-4 gap-y-3 py-3`}>
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chat"
            title="Back to chat"
            className="rounded-md p-1.5 text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <div className="mr-auto min-w-0 flex-1">
            <p className="kicker leading-none">Career · Resume</p>
            <div className="mt-1 flex min-w-0 items-baseline gap-3">
              <h2 id="resume-heading" className="truncate font-display text-[22px] font-semibold leading-tight tracking-tight">
                {contact.name?.trim() || 'Untitled resume'}
              </h2>
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[12.5px] text-text-secondary" aria-live="polite">
                <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot}`} />
                <span className="truncate">{statusText}</span>
              </span>
            </div>
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div
              role="group"
              aria-label="Resume view"
              className="grid flex-1 grid-flow-col gap-1 rounded-lg bg-bg-hover/70 p-1 sm:flex-none"
            >
              {views.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => chooseMode(v.id)}
                  aria-pressed={v.on}
                  className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3.5 text-[13px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    v.narrowOnly ? 'xl:hidden' : ''
                  } ${
                    v.on
                      ? 'bg-bg-surface font-semibold text-text-primary shadow-[0_1px_2px_rgba(14,27,44,0.12)]'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {v.label}
                  {v.score != null && (
                    <span className={`font-mono text-[11.5px] ${v.on ? 'text-primary' : 'text-text-secondary'}`}>{v.score}</span>
                  )}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => exportResume('pdf')}
              disabled={Boolean(exporting) || empty}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-brand px-4 text-[13px] font-semibold text-on-brand transition-colors hover:bg-brand-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-45"
            >
              {exporting === 'pdf' ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <Download size={15} aria-hidden="true" />
              )}
              <span className="hidden sm:inline">Download PDF</span>
              <span className="sm:hidden">PDF</span>
            </button>
            <button
              type="button"
              onClick={() => exportResume('tex')}
              disabled={Boolean(exporting) || empty}
              aria-label="Download LaTeX source"
              title="Download LaTeX source (.tex)"
              className="hidden h-10 w-10 items-center justify-center rounded-md border border-border-color bg-bg-surface text-text-secondary transition-colors hover:border-text-secondary hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-45 sm:inline-flex"
            >
              {exporting === 'tex' ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <FileCode size={15} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className={`${wrap} py-6`}>
          {error && (
            <div
              role="alert"
              className="mb-5 rounded-md border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-danger"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className={`grid animate-pulse ${grid}`}>
              <div className="hidden h-96 rounded-lg bg-bg-hover xl:block" />
              <div className="h-[70vh] rounded-lg bg-bg-hover" />
              <div className="hidden h-[70vh] rounded-lg bg-bg-hover xl:block" />
            </div>
          ) : (
            <div className={`grid ${grid}`}>
              <SectionRail
                items={railItems}
                active={activeKey}
                onSelect={setActiveSection}
                onAdd={addExtraSection}
                onUpload={() => fileRef.current?.click()}
                onImportLatex={() => latexFileRef.current?.click()}
                onPaste={() => setPasteOpen(true)}
                onBlank={startBlank}
                onTailor={onTailorClick}
                tailorLabel={tailorLabel}
                uploading={uploading}
                tailorBusy={tailorBusy}
              />

              <main className={`@container min-w-0 ${effectiveMode === 'preview' ? 'hidden xl:block' : ''}`}>
                {effectiveMode !== 'check' && (
                  <MobileSectionBar
                    items={railItems}
                    active={activeKey}
                    onSelect={setActiveSection}
                    onAdd={addExtraSection}
                    onUpload={() => fileRef.current?.click()}
                    onPaste={() => setPasteOpen(true)}
                    onTailor={onTailorClick}
                    tailorLabel={tailorLabel}
                    uploading={uploading}
                    tailorBusy={tailorBusy}
                  />
                )}
                {needsRepair && effectiveMode !== 'check' && (
                  <div className="mb-5 rounded-md border border-sjsu-gold/50 bg-sjsu-gold/10 px-4 py-3">
                    <p className="text-[13px] font-medium text-text-primary">
                      This resume was imported before the parser fix.
                    </p>
                    <p className="mt-0.5 text-[12.5px] leading-relaxed text-text-secondary">
                      Contact details sit inside Summary, and some degrees or roles are missing.
                      Re-import your LaTeX source to rebuild every field.
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => latexFileRef.current?.click()}
                        className="inline-flex h-8 items-center rounded-md bg-brand px-3 text-[12.5px] font-medium text-on-brand hover:bg-brand-hover"
                      >
                        Upload .tex
                      </button>
                      <button
                        type="button"
                        onClick={() => setPasteOpen(true)}
                        className="inline-flex h-8 items-center rounded-md border border-border-color bg-bg-surface px-3 text-[12.5px] font-medium text-text-primary hover:border-text-secondary"
                      >
                        Paste .tex
                      </button>
                    </div>
                  </div>
                )}
                {effectiveMode === 'check' ? (
                  <>
                    <header className="mb-6 border-b border-border-color pb-4">
                      <div className="flex items-baseline justify-between gap-3">
                        <h3 className="font-display text-[24px] font-semibold leading-tight tracking-tight">ATS check</h3>
                        {check.score !== null && (
                          <span className="shrink-0 font-mono text-[12px] text-text-secondary">
                            {check.mustFix} must-fix · {check.tips} tips
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 max-w-[60ch] text-[13px] leading-relaxed text-text-secondary">
                        {check.score === null
                          ? 'Add your name and at least one entry to get a score.'
                          : 'Scored the way applicant software reads a resume. It updates as you edit, and nothing leaves your browser.'}
                      </p>
                    </header>
                    <ResumeCheckPanel report={check} onFix={() => chooseMode('write')} />
                  </>
                ) : (
                  renderEditor()
                )}
              </main>

              <aside
                className={`${effectiveMode === 'preview' ? 'block' : 'hidden'} xl:sticky xl:top-5 xl:block xl:self-start`}
                aria-label="Compiled resume preview"
              >
                <div className="overflow-hidden rounded-lg border border-border-color bg-bg-surface">
                  <div className="flex items-center justify-between gap-2 border-b border-border-color py-2 pl-4 pr-2">
                    <p className="flex min-w-0 items-center gap-2 text-[12.5px]">
                      <span className="font-semibold text-text-primary">Preview</span>
                      <span className="inline-flex items-center gap-1.5 text-text-secondary">
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full ${
                            pdfLoading ? 'animate-pulse bg-text-secondary' : dirty ? 'bg-sjsu-gold' : empty ? 'bg-text-secondary/60' : 'bg-success'
                          }`}
                        />
                        {previewState}
                      </span>
                    </p>
                    <div className="flex items-center gap-0.5">
                      {!empty && (
                        <button
                          type="button"
                          onClick={() => compilePreview(content, { force: true })}
                          disabled={pdfLoading}
                          aria-label="Recompile preview"
                          title="Recompile"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary disabled:opacity-50"
                        >
                          <RefreshCw size={14} aria-hidden="true" className={pdfLoading ? 'animate-spin' : undefined} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={downloadPdf}
                        disabled={empty}
                        aria-label="Print"
                        title="Print"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary disabled:opacity-50"
                      >
                        <Printer size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => exportResume('pdf')}
                        disabled={Boolean(exporting) || empty}
                        aria-label="Download PDF"
                        title="Download PDF"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary disabled:opacity-50"
                      >
                        <Download size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* The page sits on a desk, so the white sheet reads as paper in both themes. */}
                  <div className="bg-bg-hover/70 p-4 @container sm:p-5">
                    {empty ? (
                      <div className="mx-auto flex aspect-[8.5/11] w-full max-w-[8.5in] flex-col bg-white px-[9%] py-[10%] shadow-[0_1px_3px_rgba(16,24,40,0.10),0_18px_40px_-24px_rgba(16,24,40,0.35)]">
                        <div aria-hidden="true" className="space-y-[4%]">
                          <div className="mx-auto h-[1.4em] w-1/2 rounded-sm bg-[#EEF1F5]" />
                          <div className="mx-auto h-[0.6em] w-3/4 rounded-sm bg-[#F3F5F8]" />
                        </div>
                        <div className="my-auto text-center">
                          <p className="font-display text-[17px] font-semibold text-[#0E1B2C]">Your resume shows up here</p>
                          <p className="mx-auto mt-1.5 max-w-[26ch] text-[12.5px] leading-relaxed text-[#5B6B80]">
                            Start in Profile, or bring in the resume you already have.
                          </p>
                          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => fileRef.current?.click()}
                              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3.5 text-[13px] font-medium text-on-brand hover:bg-brand-hover"
                            >
                              <Upload size={14} aria-hidden="true" /> Upload PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => setPasteOpen(true)}
                              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#D5DCE5] bg-white px-3.5 text-[13px] font-medium text-[#0E1B2C] hover:border-[#9AA6B5]"
                            >
                              <FileText size={14} aria-hidden="true" /> Paste text
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : pdfLoading && !pdfBytes ? (
                      <div
                        className="mx-auto aspect-[8.5/11] w-full max-w-[8.5in] animate-pulse bg-white/70"
                        aria-label="Compiling resume preview"
                      />
                    ) : pdfBytes ? (
                      <>
                        {pdfError && (
                          <p className="mb-3 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
                            {pdfError}
                          </p>
                        )}
                        <div className={`transition-opacity duration-300 ${pdfLoading ? 'opacity-60' : ''}`}>
                          <PdfPreview bytes={pdfBytes} />
                        </div>
                      </>
                    ) : (
                      <div className="rounded-md border border-border-color bg-bg-surface px-5 py-10 text-center">
                        <p className="font-display text-[16px] font-semibold text-text-primary">Preview unavailable</p>
                        <p className="mx-auto mt-1 max-w-xs text-[12.5px] leading-relaxed text-text-secondary">
                          {pdfError || 'The PDF could not be compiled. You can still download the .tex source.'}
                        </p>
                        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => compilePreview(content, { force: true })}
                            disabled={pdfLoading}
                            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3.5 text-[13px] font-medium text-on-brand hover:bg-brand-hover disabled:opacity-50"
                          >
                            {pdfLoading && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                            {pdfLoading ? 'Compiling…' : 'Retry'}
                          </button>
                          <button
                            type="button"
                            onClick={() => exportResume('tex')}
                            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-color px-3.5 text-[13px] font-medium text-text-primary hover:border-text-secondary"
                          >
                            <FileCode size={14} aria-hidden="true" /> Download .tex
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <p className="border-t border-border-color px-4 py-2 text-[11.5px] text-text-secondary">
                    Jake&apos;s Resume template (MIT) · one column, ATS-safe
                  </p>
                </div>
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
      <input
        ref={latexFileRef}
        type="file"
        accept=".tex,text/x-tex,text/plain"
        className="hidden"
        onChange={handleLatexFile}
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
            className="fixed left-1/2 top-1/2 z-50 w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border-color bg-bg-surface p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="kicker">Import</p>
                <h3 id="paste-resume-title" className="mt-1 font-display text-[22px] font-semibold">
                  Paste your resume
                </h3>
                <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
                  Paste plain text, or the LaTeX source of a Jake's-style resume. We rebuild the entries, dates and links.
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
              className={`${TEXTAREA} mt-4 font-mono text-[12.5px]`}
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
