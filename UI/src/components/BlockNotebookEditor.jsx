import { useEffect, useRef, useState } from 'react';
import { useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/shadcn';
import NoteSectionMove from './NoteSectionMove';
import '@blocknote/shadcn/style.css';

// RAG budget mirrored from services/projectNotesRag.js MAX_NOTES_CHARS.
export const BLOCK_NOTES_RAG_BUDGET = 3000;

function ago(iso) {
  const t = new Date(iso).getTime();
  if (!iso || Number.isNaN(t)) return '';
  const mins = Math.round((Date.now() - t) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * Notion-style block editor (BlockNote, MPL-2.0 core — no xl/* packages).
 *
 * Same contract as NotebookEditor so callers swap with one import:
 * markdown in via `initial`, markdown out via `onSave(next)`.
 * Storage stays markdown (projects.description / localStorage), so the
 * Task-1 RAG path (projectNotesRag chunk + select) is unchanged.
 */
export default function BlockNotebookEditor({
  initial,
  onSave,
  placeholder,
  showStatus = true,
  onStatus,
  onEditorReady,
  sectionMoves = false,
}) {
  const editor = useCreateBlockNote();
  const [state, setState] = useState('idle'); // idle | saving | saved | error
  const [savedAt, setSavedAt] = useState(null);
  const [chars, setChars] = useState((initial || '').length);
  const saved = useRef((initial || '').trim());
  const timer = useRef(null);
  const pendingSave = useRef(null);
  const inFlight = useRef(0);
  const initialized = useRef(false);
  const lastStatus = useRef('idle');
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  // Follow the app's dark toggle without needing it passed as a prop.
  useEffect(() => {
    const obs = new MutationObserver(() =>
      setDark(document.documentElement.classList.contains('dark'))
    );
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  // Expose the live editor so the page can render Zotion's TOC rail and
  // page-actions menu (word count) against the same document.
  useEffect(() => {
    onEditorReady?.(editor);
  }, [editor, onEditorReady]);

  // Mount-once: parents remount per notebook via key={...}, so no prop sync.
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const md = (initial || '').trim();
    if (!md) return;
    try {
      const blocks = editor.tryParseMarkdownToBlocks(md);
      if (blocks && blocks.length) editor.replaceBlocks(editor.document, blocks);
    } catch {
      // Keep the empty document — notes are never worth a crash.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Unmount: flush a pending autosave so switching notebooks never drops text.
  useEffect(() => () => {
    clearTimeout(timer.current);
    pendingSave.current?.();
    pendingSave.current = null;
  }, []);

  // Closing the tab would drop text still waiting for the autosave or on its
  // way to the server: save it now and ask before leaving.
  useEffect(() => {
    const beforeUnload = (event) => {
      if (!pendingSave.current && !inFlight.current) return;
      clearTimeout(timer.current);
      pendingSave.current?.();
      pendingSave.current = null;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);

  const notify = (next) => {
    if (lastStatus.current === next) return;
    lastStatus.current = next;
    onStatus?.(next);
  };

  const commit = async (md) => {
    const next = (md ?? '').trim();
    if (next === saved.current) return;
    setState('saving');
    notify('saving');
    // Marked before the write: text changed back while it is in flight must
    // still count as a change.
    const previous = saved.current;
    saved.current = next;
    inFlight.current += 1;
    try {
      await onSave(next);
      setState('saved');
      setSavedAt(Date.now());
      notify('saved');
    } catch (err) {
      console.warn('Notebook save failed:', err?.message || err);
      if (saved.current === next) saved.current = previous;
      setState('error');
      notify('error');
    } finally {
      inFlight.current -= 1;
    }
  };

  const handleChange = () => {
    let md = '';
    try {
      md = editor.blocksToMarkdownLossy().trim();
    } catch {
      return;
    }
    setChars(md.length);
    setState((s) => (s === 'saved' || s === 'error' ? 'idle' : s));
    if (lastStatus.current !== 'saving') notify('idle');
    clearTimeout(timer.current);
    pendingSave.current = () => commit(md);
    timer.current = setTimeout(() => {
      pendingSave.current?.();
      pendingSave.current = null;
    }, 900);
  };

  const overBudget = chars > BLOCK_NOTES_RAG_BUDGET;
  const statusLabel =
    state === 'saving' ? 'Saving…' :
    state === 'saved' ? `Saved${savedAt ? ` · ${ago(new Date(savedAt).toISOString())}` : ''}` :
    state === 'error' ? 'Not saved — retry' : '';

  return (
    <div>
      <BlockNoteView
        editor={editor}
        theme={dark ? 'dark' : 'light'}
        placeholder={placeholder !== undefined ? placeholder : 'Type / for blocks, # for headings…'}
        onChange={handleChange}
        formattingToolbar={sectionMoves ? false : undefined}
      >
        {sectionMoves && <NoteSectionMove editor={editor} />}
      </BlockNoteView>
      {showStatus && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-text-secondary">
          <span aria-live="polite" className={state === 'error' ? 'text-danger' : ''}>{statusLabel}</span>
          <span className={overBudget ? 'text-danger' : ''}>
            {chars.toLocaleString()} / {BLOCK_NOTES_RAG_BUDGET.toLocaleString()} for chat
            {overBudget ? ' — top matches only' : ''}
          </span>
        </div>
      )}
    </div>
  );
}
