import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import TextareaAutosize from 'react-textarea-autosize';
import {
  ArrowUp,
  ArrowUpRight,
  FileText,
  Loader2,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { sendMessage } from '../services/llamaService';
import {
  NOTEBOOK_RAG_BUDGET,
  buildNotebookMemoryBlock,
  selectNotebookContext,
} from '../services/projectNotesRag';

const PER_NOTEBOOK_CAP = 1500;
const MIN_SLICE = 200;

// Questions that are not about one fact need the shape of every note, not a
// keyword match. Without this, "summarize my notes" would inject nothing.
const SUMMARY_RE =
  /\b(summar(?:ize|ise|y)|recap|overview|key (?:dates?|deadlines?|points?)|what(?:'s| is) due|deadlines?|to-?dos?)\b/i;

const SCOPE_BUTTON =
  'inline-flex h-7 items-center rounded-md px-2 text-[11px] font-medium transition-colors';

const SOURCE_CHIP =
  'inline-flex max-w-full items-center gap-1 rounded-full bg-bg-hover px-2 py-0.5 text-[10px] text-text-secondary transition-colors hover:text-text-primary';

const SUGGESTION =
  'rounded-full border border-border-color bg-bg-surface px-2.5 py-1 text-[11px] text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary';

/** Pick the slices that should travel as notes_context, and remember which notes they came from. */
function buildAskContext(candidates, question) {
  const usable = candidates.filter((candidate) => (candidate.text || '').trim());
  if (!usable.length) return { notesContext: '', usedNotes: [] };

  const blocks = [];
  const usedNotes = [];
  let used = 0;

  if (SUMMARY_RE.test(question)) {
    // A broad question gets a preview of every note, evenly divided. One note
    // gets the whole budget; many notes get a smaller slice each.
    const per = Math.max(
      MIN_SLICE,
      Math.floor(NOTEBOOK_RAG_BUDGET / usable.length)
    );
    for (const candidate of usable) {
      const text = candidate.text.trim();
      const slice =
        text.length > per ? `${text.slice(0, per).trimEnd()}…` : text;
      if (used + slice.length > NOTEBOOK_RAG_BUDGET) break;
      blocks.push(
        buildNotebookMemoryBlock(candidate.label, slice, 'Your notes', 'from your notes')
      );
      used += slice.length;
      usedNotes.push({
        key: candidate.key,
        label: candidate.label,
        shortLabel: candidate.shortLabel || candidate.label,
      });
    }
  } else {
    for (const candidate of usable) {
      const remaining = NOTEBOOK_RAG_BUDGET - used;
      if (remaining < MIN_SLICE) break;
      const selected = selectNotebookContext(
        question,
        candidate.text,
        Math.min(PER_NOTEBOOK_CAP, remaining)
      );
      if (!selected.matched || !selected.text) continue;
      blocks.push(
        buildNotebookMemoryBlock(
          candidate.label,
          selected.text,
          'Your notes',
          'from your notes'
        )
      );
      used += selected.text.length;
      usedNotes.push({
        key: candidate.key,
        label: candidate.label,
        shortLabel: candidate.shortLabel || candidate.label,
      });
    }
  }

  return { notesContext: blocks.join('\n\n'), usedNotes };
}

function ScopeButton({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`${SCOPE_BUTTON} ${
        active
          ? 'bg-brand text-on-brand'
          : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Floating notes Q&A. Ephemeral by design: it reads the selected notes, streams
 * an answer, and never writes a note or a chat row. Long threads escalate to
 * the main chat through onContinueInChat.
 */
export default function NotesAskPanel({
  note = null,
  allNotes = [],
  initialScope = 'all',
  audience = null,
  onClose,
  onOpenNote,
  onContinueInChat,
}) {
  const [scope, setScope] = useState(
    note && initialScope === 'note' ? 'note' : 'all'
  );
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const abortRef = useRef(null);
  const inputRef = useRef(null);
  const scrollRef = useRef(null);

  const canToggle = Boolean(note) && allNotes.length > 1;
  const candidates = scope === 'note' && note ? [note] : allNotes;
  const canAsk = candidates.some((candidate) => (candidate.text || '').trim());
  const scopeLabel = scope === 'note' && note ? note.label : 'All notes';
  const lastQuestion = [...messages].reverse().find((m) => m.role === 'user')?.text;
  const hasAnswer = messages.some((m) => m.role === 'assistant' && m.text);

  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages, loading]);

  const changeScope = (next) => {
    if (next === scope) return;
    abortRef.current?.abort();
    setScope(next);
    setMessages([]);
    setError('');
    setStatus('');
  };

  const stop = () => {
    abortRef.current?.abort();
    setLoading(false);
    setStatus('');
  };

  const ask = async (question) => {
    const trimmed = (question || '').trim();
    if (!trimmed || loading || !canAsk) return;

    setError('');
    setInput('');
    const userMessage = { id: `u-${Date.now()}`, role: 'user', text: trimmed };
    const history = [...messages, userMessage];
    setMessages(history);
    setLoading(true);
    setStatus('Searching your notes…');

    const { notesContext, usedNotes } = buildAskContext(candidates, trimmed);
    const controller = new AbortController();
    abortRef.current = controller;
    const assistantId = `a-${Date.now()}`;
    let answer = '';

    setMessages((current) => [
      ...current,
      { id: assistantId, role: 'assistant', text: '', used: usedNotes },
    ]);

    try {
      await sendMessage({
        messages: history.map(({ role, text }) => ({ role, content: text })),
        notesContext,
        audience,
        signal: controller.signal,
        onStatus: (next) => {
          if (next === 'generating') setStatus('Writing the answer…');
        },
        onChunk: (chunk) => {
          answer += chunk;
          setStatus('');
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId ? { ...message, text: answer } : message
            )
          );
        },
        onReplace: (replacement) => {
          answer = replacement;
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId ? { ...message, text: answer } : message
            )
          );
        },
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        // Keep the partial answer that already streamed.
      } else {
        setError(err?.message || 'Could not reach Student Support. Try again.');
        setMessages((current) =>
          current.filter((message) => message.id !== assistantId || message.text)
        );
      }
    } finally {
      setLoading(false);
      setStatus('');
      abortRef.current = null;
    }
  };

  const suggestions =
    scope === 'note'
      ? ['Summarize this note', 'What are the key dates and deadlines?', 'Give me an overview']
      : ['Summarize my notes', 'What are the key dates and deadlines?', 'Give me an overview'];

  return (
    <div
      role="dialog"
      aria-label="Ask your notes"
      aria-modal="false"
      className="fixed bottom-4 right-4 z-[60] flex max-h-[min(640px,calc(100vh-6rem))] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border-color bg-bg-surface shadow-2xl max-sm:inset-x-3 max-sm:bottom-3 max-sm:w-auto"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border-color px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand">
            <Sparkles size={15} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-text-primary">Ask your notes</p>
            <p className="truncate text-[11px] text-text-secondary">{scopeLabel}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close notes question"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary"
        >
          <X size={16} />
        </button>
      </div>

      {canToggle && (
        <div className="flex items-center gap-1 border-b border-border-color px-4 py-2">
          <ScopeButton active={scope === 'note'} onClick={() => changeScope('note')}>
            This note
          </ScopeButton>
          <ScopeButton active={scope === 'all'} onClick={() => changeScope('all')}>
            All notes
          </ScopeButton>
          <span className="ml-auto text-[10px] text-text-secondary">Read-only</span>
        </div>
      )}

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
        {messages.length === 0 && (
          <div className="py-4 text-center">
            <p className="text-sm font-medium text-text-primary">
              {scope === 'note' ? 'Ask about this note' : 'Ask across your notes'}
            </p>
            <p className="mx-auto mt-1 max-w-[280px] text-xs leading-relaxed text-text-secondary">
              Student Support reads only the notes in this scope and answers here. It never
              edits them.
            </p>
            {canAsk ? (
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => ask(suggestion)}
                    className={SUGGESTION}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-text-secondary">
                This scope has no written notes yet.
              </p>
            )}
          </div>
        )}

        {messages.map((message) =>
          message.role === 'user' ? (
            <div key={message.id} className="flex justify-end">
              <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-bg-hover px-3 py-2 text-sm leading-relaxed text-text-primary">
                {message.text}
              </p>
            </div>
          ) : (
            <div key={message.id} className="space-y-2">
              <div className="prose-answer text-sm text-text-primary">
                {message.text ? (
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {message.text}
                  </ReactMarkdown>
                ) : (
                  <span className="text-text-secondary">…</span>
                )}
              </div>
              {message.text && message.used?.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-medium uppercase tracking-wide text-text-secondary">
                    From
                  </span>
                  {message.used.map((source) => {
                    // A chip opens the note when the host can navigate. Inside
                    // a project, the note is already on screen, so it is a label.
                    const Tag = onOpenNote ? 'button' : 'span';
                    return (
                      <Tag
                        key={source.key}
                        {...(onOpenNote
                          ? { type: 'button', onClick: () => onOpenNote(source.key) }
                          : {})}
                        className={SOURCE_CHIP}
                        title={source.label}
                      >
                        <FileText size={10} aria-hidden="true" />
                        <span className="max-w-40 truncate">
                          {source.shortLabel || source.label}
                        </span>
                      </Tag>
                    );
                  })}
                </div>
              )}
              {message.text && message.used?.length === 0 && (
                <p className="text-[10px] text-text-secondary">
                  No notes matched, so this answer did not use your notes.
                </p>
              )}
            </div>
          )
        )}

        {loading && (
          <div className="flex items-center gap-2 text-xs text-text-secondary" aria-live="polite">
            <Loader2 size={13} className="animate-spin" aria-hidden="true" />
            {status || (hasAnswer ? 'Writing…' : 'Thinking…')}
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-md bg-danger-soft px-2 py-1.5 text-xs text-danger">
            {error}
          </p>
        )}
      </div>

      <div className="border-t border-border-color p-3">
        {lastQuestion && onContinueInChat && (
          <div className="mb-2 flex justify-end">
            <button
              type="button"
              onClick={() => onContinueInChat(lastQuestion)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-brand transition-colors hover:text-brand-hover"
            >
              Continue in chat
              <ArrowUpRight size={12} aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="flex items-end gap-2 rounded-xl border border-border-color bg-bg-input p-2 transition-colors focus-within:border-text-secondary">
          <TextareaAutosize
            ref={inputRef}
            rows={1}
            maxRows={4}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                ask(input);
              }
            }}
            disabled={!canAsk}
            placeholder={
              canAsk
                ? scope === 'note'
                  ? 'Ask about this note…'
                  : 'Ask across your notes…'
                : 'Add something to your notes first'
            }
            aria-label="Ask your notes"
            className="max-h-24 flex-1 resize-none bg-transparent px-1 py-1 text-sm leading-relaxed text-text-primary placeholder:text-text-secondary focus:outline-none disabled:cursor-not-allowed"
          />
          <button
            type="button"
            onClick={() => (loading ? stop() : ask(input))}
            disabled={!loading && (!input.trim() || !canAsk)}
            aria-label={loading ? 'Stop answer' : 'Ask'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand text-on-brand transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? <Square size={12} fill="currentColor" /> : <ArrowUp size={16} />}
          </button>
        </div>
        <p className="mt-1.5 text-[10px] text-text-secondary">
          Student Support reads these notes only. Nothing is written back.
        </p>
      </div>
    </div>
  );
}
