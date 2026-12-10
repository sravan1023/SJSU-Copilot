import { createContext, useContext, useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  ThumbsUp,
  ThumbsDown,
  Pencil,
  RotateCw,
  Copy,
  Check,
  BookOpen,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Folder,
  Bookmark,
  Clock,
  Ellipsis,
  Ghost,
} from 'lucide-react';
import { SuggestionCard } from './Common';
import RightPanel from './RightPanel';
import { answerWithSources, rehypeCitations } from '../services/chatSources';
import { CHAT_MODES, isChatSubmitShortcut } from '../services/chatPreferences';

// ── CodeBlock — rendered inside markdown for fenced code ─────
function CodeBlock({ language, children }) {
  const [copied, setCopied] = useState(false);
  const code = String(children).replace(/\n$/, '');

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-4 overflow-hidden rounded-md border border-border-color">
      <div className="flex items-center justify-between border-b border-white/10 bg-[#1C1B18] px-3.5 py-1.5">
        <span className="font-mono text-[11px] uppercase tracking-wider text-[#A39D91]">{language || 'code'}</span>
        <button onClick={handleCopy} className="flex items-center gap-1 text-[11px] text-[#A39D91] hover:text-[#ECE6DA] transition-colors">
          {copied ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy</>}
        </button>
      </div>
      <pre className="overflow-x-auto bg-[#1C1B18] px-4 py-3 text-[13px] leading-relaxed">
        <code className={`font-mono text-[#ECE6DA] ${language ? `language-${language}` : ''}`}>{code}</code>
      </pre>
    </div>
  );
}

// ── Markdown renderer with custom code blocks ────────────────
// Models break lines inside table cells with `<br>`, since a markdown table
// cell can't hold a newline. Raw HTML is otherwise shown as text, so this turns
// only that one tag into a real line break; every other tag stays inert text.
const BR_TAG = /^<br\s*\/?>$/i;
function rehypeLineBreaks() {
  const walk = (node) => {
    if (!node.children) return;
    node.children = node.children.map((child) =>
      child.type === 'raw' && BR_TAG.test(child.value.trim())
        ? { type: 'element', tagName: 'br', properties: {}, children: [] }
        : child,
    );
    node.children.forEach(walk);
  };
  return walk;
}

const markdownText = (node) => node.value ?? (node.children || []).map(markdownText).join('');

function isCourseTable(node) {
  const head = node.children.find((child) => child.tagName === 'thead');
  const row = head?.children.find((child) => child.tagName === 'tr');
  const cells = row?.children.filter((child) => child.tagName === 'th') ?? [];
  return cells.length === 3 && /^(semester|term)\b/i.test(markdownText(cells[0]).trim())
    && /\b(courses?|classes)\b/i.test(markdownText(cells[1]));
}

const CitationAction = createContext(null);

function CitationButton({ node, children }) {
  const onCitation = useContext(CitationAction);
  const number = node.properties.dataCitation;
  return (
    <button
      type="button" aria-label={`Open source ${number}`}
      className="mx-0.5 inline-flex min-h-[1.25rem] items-center rounded bg-primary-soft px-1.5 align-baseline text-[0.74em] font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
      onClick={(event) => onCitation?.(number, event.currentTarget)}
    >
      {children}
    </button>
  );
}

const markdownComponents = {
  pre({ node }) {
    const code = node.children.find((child) => child.tagName === 'code');
    const language = code?.properties?.className?.find((name) => name.startsWith('language-'))?.slice(9);
    return <CodeBlock language={language}>{markdownText(code ?? node)}</CodeBlock>;
  },
  button: CitationButton,
  a({ href, children }) {
    return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
  },
  p({ children }) {
    return <p className="mb-3.5 last:mb-0">{children}</p>;
  },
  ul({ children }) {
    return <ul className="mb-3.5 ml-5 list-disc space-y-1.5 marker:text-sjsu-gold">{children}</ul>;
  },
  ol({ children }) {
    return <ol className="mb-3.5 ml-5 list-decimal space-y-1.5 marker:font-mono marker:text-[0.85em] marker:text-text-secondary">{children}</ol>;
  },
  table({ node, children }) {
    const courseTable = isCourseTable(node);
    return (
      <div className="chat-table-scroll" tabIndex={0} role="region" aria-label="Answer table">
        <table className={courseTable ? 'chat-table chat-table-courses' : 'chat-table'}>
          {courseTable && (
            <colgroup><col className="w-[17%]" /><col className="w-[46%]" /><col className="w-[37%]" /></colgroup>
          )}
          {children}
        </table>
      </div>
    );
  },
  th({ children, style }) {
    return <th scope="col" style={style}>{children}</th>;
  },
  td({ children, style }) {
    return <td style={style}>{children}</td>;
  },
};

export function MarkdownContent({ text, sources = [], onCitation }) {
  return (
    <CitationAction.Provider value={onCitation}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[
          rehypeLineBreaks,
          () => rehypeCitations(new Set(sources.map(({ number }) => number))),
        ]}
        components={markdownComponents}
      >
        {text}
      </ReactMarkdown>
    </CitationAction.Provider>
  );
}


// Progress keys emitted by the backend before the first answer token.
// Kept here rather than in App so the wording lives with the presentation —
// audience-specific copy will replace these.
const STATUS_LABELS = {
  received: 'Reading your question',
  searching: 'Checking SJSU sources',
  generating: 'Writing the answer',
};

const statusLabelFor = (key) => STATUS_LABELS[key] || 'Reading your question';

function StatusLine({ status }) {
  return (
    <div role="status" className="select-none">
      <p className="font-display text-[15px] italic text-text-secondary">{statusLabelFor(status)}…</p>
      <div className="mt-2 h-[2px] w-40 overflow-hidden rounded-full bg-border-color">
        <div className="h-full w-1/3 rounded-full bg-sjsu-gold animate-[copilot-progress_1.4s_ease-in-out_infinite]" />
      </div>
    </div>
  );
}

function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

const dateLine = (now = new Date()) =>
  now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

function countdownLabel(milliseconds) {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return null;
  const minutes = Math.max(1, Math.ceil(milliseconds / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

const quietButton =
  'p-1.5 rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-primary';

function VersionNav({ msg }) {
  if (!msg.versions || msg.versions.length <= 1) return null;
  return (
    <div className="mt-1.5 flex items-center gap-1 text-[11px] text-text-secondary">
      <button
        onClick={() => msg.onVersionChange?.(msg.versionIndex - 1)}
        disabled={msg.versionIndex <= 0}
        className="p-0.5 rounded hover:bg-bg-hover disabled:opacity-30"
        aria-label="Previous version"
      >
        <ChevronLeft size={12} />
      </button>
      <span className="font-mono">{msg.versionIndex + 1}/{msg.versions.length}</span>
      <button
        onClick={() => msg.onVersionChange?.(msg.versionIndex + 1)}
        disabled={msg.versionIndex >= msg.versions.length - 1}
        className="p-0.5 rounded hover:bg-bg-hover disabled:opacity-30"
        aria-label="Next version"
      >
        <ChevronRight size={12} />
      </button>
    </div>
  );
}

// ── Main component ───────────────────────────────────────────
export default function MainChat({
  audience,
  messages,
  input,
  setInput,
  handleSend,
  isTyping,
  streamStatus,
  quotaBlocked,
  conversationId,
  selectedModel,
  setSelectedModel,
  enterToSend = true,
  showSuggestions = true,
  hasMoreMessages,
  loadingMessages,
  onLoadOlderMessages,
  onRegenerate,
  onEditAndResubmit,
  onSuggestionClick,
  onFeedback,
  firstName,
  project,
  onOpenProject,
  temporary,
  onTemporary,
  memoryEnabled,
  onChatMemory,
  onSaveMemory,
  onUndoMemory,
  onManageMemory,
  onMemoryOffer,
}) {
  const chatContainerRef = useRef(null);
  const followingLatest = useRef(true);
  const lastConversation = useRef(conversationId);
  const historyAnchor = useRef(null);
  const sourcesTrigger = useRef(null);
  const [sourceSelection, setSourceSelection] = useState(null);
  const memoryDialog = useRef(null);
  const [memoryDraft, setMemoryDraft] = useState(null);
  const [memoryError, setMemoryError] = useState('');
  const [savingMemory, setSavingMemory] = useState(false);

  const saveButton = msg => onSaveMemory && !msg.id.startsWith('temp-') && (
    <button type="button" className={quietButton} title="Save to memory" aria-label="Save to memory"
      onClick={() => {
        const selected = window.getSelection()?.toString().trim();
        setMemoryDraft({ msg, text: (selected && msg.text.includes(selected) ? selected : msg.text).slice(0, 300),
          operationId: crypto.randomUUID() });
        setMemoryError('');
        memoryDialog.current.showModal();
      }}>
      <Bookmark size={14} aria-hidden="true" />
    </button>
  );

  const chip = msg => msg.memoryAction?.id && onManageMemory && (
    <div className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-md border border-border-color px-2 py-1 text-xs text-text-secondary">
      <span role="status">Memory updated</span>
      <button type="button" className="text-primary hover:underline" onClick={() => onUndoMemory(msg)}>Undo</button>
      <button type="button" className="text-primary hover:underline" onClick={onManageMemory}>Manage</button>
    </div>
  );

  const sourceMessage = sourceSelection && sourceSelection.conversationId === conversationId
    ? messages.find((message) => (message.viewId ?? message.id) === sourceSelection.messageId)
    : null;
  const selectedSources = useMemo(
    () => sourceMessage ? answerWithSources(sourceMessage.text, sourceMessage.citations).sources : [],
    [sourceMessage]
  );
  const sourcesOpen = selectedSources.length > 0;
  const isEmptyChat = messages.length === 0;

  const loadEarlier = useCallback(async () => {
    const el = chatContainerRef.current;
    if (!el || !hasMoreMessages || loadingMessages || historyAnchor.current || !onLoadOlderMessages) return;
    const first = el.querySelector('[data-chat-message]');
    if (!first) return;
    historyAnchor.current = { element: first, top: first.getBoundingClientRect().top };
    await onLoadOlderMessages();
  }, [hasMoreMessages, loadingMessages, onLoadOlderMessages]);

  const handleChatScroll = () => {
    const el = chatContainerRef.current;
    if (!el) return;
    followingLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 56;
    if (el.scrollTop < 80 && !followingLatest.current) void loadEarlier();
  };

  useLayoutEffect(() => {
    const el = chatContainerRef.current;
    if (!el) return;
    if (lastConversation.current !== conversationId) {
      lastConversation.current = conversationId;
      historyAnchor.current = null;
      followingLatest.current = true;
    }
    const anchor = historyAnchor.current;
    if (anchor) {
      if (anchor.element.isConnected) el.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top;
      if (!loadingMessages) historyAnchor.current = null;
    } else if (followingLatest.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, loadingMessages, conversationId, isTyping, sourcesOpen]);

  useLayoutEffect(() => {
    const el = chatContainerRef.current;
    if (!el) return;
    const resize = new ResizeObserver(() => {
      if (followingLatest.current && !historyAnchor.current) el.scrollTop = el.scrollHeight;
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  function openSources(message, number, trigger) {
    sourcesTrigger.current = trigger;
    setSourceSelection({ conversationId, messageId: message.viewId ?? message.id, number });
  }

  function closeSources() {
    setSourceSelection(null);
    // Wait for the mobile dialog to leave the top layer before restoring focus.
    requestAnimationFrame(() => sourcesTrigger.current?.focus({ preventScroll: true }));
  }

  // ── Edit state ────────────────────────────────────────────
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');

  const startEditing = (id, text) => { setEditingId(id); setEditText(text); };
  const cancelEditing = () => { setEditingId(null); setEditText(''); };
  const submitEdit = () => {
    if (editText.trim() && editText.trim() !== messages.find(m => m.id === editingId)?.text) {
      onEditAndResubmit?.(editingId, editText.trim());
    }
    setEditingId(null);
    setEditText('');
  };

  // ── Copy full response ────────────────────────────────────
  const [copiedMsgId, setCopiedMsgId] = useState(null);
  const copyResponse = async (msgId, text) => {
    await navigator.clipboard.writeText(text);
    setCopiedMsgId(msgId);
    setTimeout(() => setCopiedMsgId(null), 2000);
  };

  // ── Feedback state (thumbs) ───────────────────────────────
  const [feedback, setFeedback] = useState({}); // { [msgId]: 'up' | 'down' }
  const toggleFeedback = (msgId, type) => {
    setFeedback(prev => {
      const newType = prev[msgId] === type ? null : type;
      onFeedback?.(msgId, newType);
      return { ...prev, [msgId]: newType };
    });
  };

  // Check if a message is currently streaming (temp id, bot, last in list)
  const isStreaming = (msg) => {
    if (!isTyping || msg.sender !== 'bot') return false;
    const lastBot = [...messages].reverse().find(m => m.sender === 'bot');
    return lastBot?.id === msg.id;
  };

  // Is this the last bot message? (for showing regenerate)
  const isLastBot = (msg) => {
    if (msg.sender !== 'bot') return false;
    const lastBot = [...messages].reverse().find(m => m.sender === 'bot');
    return lastBot?.id === msg.id;
  };

  const handleSuggestionClick = (text) => {
    if (onSuggestionClick) {
      onSuggestionClick(text);
    } else {
      setInput(text);
    }
  };

  // The composer grows with its text, up to a limit.
  const composerRef = useRef(null);
  useLayoutEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    // No scrollbar until the text outgrows the cap.
    el.style.overflowY = el.scrollHeight > 200 ? 'auto' : 'hidden';
  }, [input, isEmptyChat, sourcesOpen]);

  function send() {
    if (isTyping || quotaBlocked || !input.trim()) return;
    followingLatest.current = true;
    handleSend();
  }

  // Inside a project, a way back to it sits where the date line would.
  const projectCrumb = project ? (
    <button
      type="button"
      onClick={() => onOpenProject?.(project.id)}
      className="group inline-flex max-w-full items-center gap-1.5 rounded-sm text-[13px] text-text-secondary transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <Folder size={13} aria-hidden="true" className="shrink-0 text-sjsu-gold" />
      <span className="truncate font-medium">{project.name}</span>
    </button>
  ) : null;

  const [quotaClock, setQuotaClock] = useState(() => Date.now());
  useEffect(() => {
    if (!quotaBlocked) return;
    setQuotaClock(Date.now());
    const timer = setInterval(() => setQuotaClock(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [quotaBlocked]);

  const quotaReset = quotaBlocked?.resetAt ? new Date(quotaBlocked.resetAt) : null;
  const quotaResetValid = quotaReset && !Number.isNaN(quotaReset.getTime());
  const quotaCountdown = quotaResetValid
    ? countdownLabel(quotaReset.getTime() - quotaClock)
    : null;
  const quotaMessage = (quotaBlocked?.message || '')
    .replace(/\s*Sign in for more answers\.?\s*$/, '');
  const quotaGuestHint = /Sign in for more answers/.test(quotaBlocked?.message || '');
  const quotaUsage = quotaBlocked?.limit
    ? `${quotaBlocked.limit} / ${quotaBlocked.limit} used`
    : 'Limit reached';

  const composer = quotaBlocked ? (
    <>
      <section
        role="alert"
        data-quota-locked
        className="relative overflow-hidden rounded-2xl border border-sjsu-gold/35 bg-gradient-to-br from-bg-input via-bg-input to-primary-soft/50 px-4 py-4 shadow-[0_10px_30px_rgba(0,0,0,0.18)]"
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-sjsu-gold/80 to-transparent" />
        <div className="flex items-start gap-3.5">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-sjsu-gold/30 bg-sjsu-gold/10 text-sjsu-gold">
            <Clock size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <div className="min-w-0">
                <h2 className="font-display text-[17px] font-medium leading-snug text-text-primary">
                  You’ve reached your answer limit
                </h2>
                <p className="mt-1 text-[13px] leading-relaxed text-text-secondary">
                  {quotaMessage}
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-sjsu-gold/30 bg-bg-main/60 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-sjsu-gold">
                {quotaUsage}
              </span>
            </div>

            <div className="mt-3.5 flex items-center gap-3">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-border-color">
                <div className="h-full w-full rounded-full bg-gradient-to-r from-sjsu-gold to-primary" />
              </div>
              {quotaCountdown && (
                <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.12em] text-text-secondary">
                  Resets in {quotaCountdown}
                </span>
              )}
            </div>

            {quotaGuestHint && (
              <p className="mt-3 text-[12px] font-medium text-primary">
                Sign in for more answers.
              </p>
            )}
          </div>
        </div>
      </section>
      <p className="mt-2 text-center text-[11px] text-text-secondary">
        The composer unlocks automatically when your window resets.
      </p>
    </>
  ) : (
    <>
      <div className="rounded-xl border border-border-color bg-bg-input shadow-[0_1px_2px_rgba(28,27,24,0.05)] transition-colors focus-within:border-text-secondary">
        <textarea
          ref={composerRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (isChatSubmitShortcut(e, enterToSend)) {
              e.preventDefault();
              send();
            }
          }}
          aria-label="Your question"
          placeholder="Ask about SJSU"
          className="block max-h-[200px] w-full resize-none overflow-y-hidden bg-transparent px-4 pt-3.5 pb-1 text-[15px] leading-relaxed text-text-primary placeholder:text-text-secondary focus:outline-none"
        />
        <div className="flex items-center justify-between gap-3 px-2.5 pb-2.5 pt-1">
          <div className="flex items-center gap-2">
            <div role="radiogroup" aria-label="Model" className="flex rounded-full border border-border-color p-0.5 text-xs">
              {Object.entries(CHAT_MODES).map(([value, label]) => (
                <button
                  key={value}
                  role="radio"
                  aria-checked={selectedModel === value}
                  onClick={() => setSelectedModel(value)}
                  className={`rounded-full px-3 py-1 font-medium transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-primary ${
                    selectedModel === value ? 'bg-brand text-on-brand' : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={send}
            disabled={isTyping || !input.trim()}
            aria-label="Send"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand transition-opacity hover:bg-brand-hover disabled:opacity-25 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg-input"
          >
            <ArrowUp size={16} />
          </button>
        </div>
      </div>
      <p className="mt-2 text-center text-[11px] text-text-secondary">
        Answers can be wrong. Check MySJSU for your own records.
      </p>
      {(onTemporary || onChatMemory) && <div className="mt-2 flex justify-center gap-3 text-xs text-text-secondary">
        {onTemporary && <button type="button" aria-pressed={temporary} onClick={onTemporary}
          className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-bg-hover">
          <Ghost size={13} aria-hidden="true" /> Temporary chat
        </button>}
        {temporary && <span className="py-1">Not saved, no memory</span>}
        {onChatMemory && <details className="relative">
          <summary aria-label="Chat options" className="cursor-pointer list-none rounded px-2 py-1 hover:bg-bg-hover"><Ellipsis size={16} /></summary>
          <label className="absolute bottom-full left-1/2 z-10 mb-1 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-md border border-border-color bg-bg-surface p-3 shadow">
            <input type="checkbox" role="switch" checked={memoryEnabled} onChange={event => onChatMemory(event.target.checked)} /> Memory for this chat
          </label>
        </details>}
      </div>}
    </>
  );

  return (
    <>
    <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg-main">
      {/* Chat content */}
      <div
        ref={chatContainerRef}
        onScroll={handleChatScroll}
        data-chat-transcript
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 [overflow-anchor:none] md:px-8 ${messages.length === 0 ? 'py-10' : 'py-7'}`}
      >
        {messages.length === 0 ? (
          <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center">
            {projectCrumb ? <p>{projectCrumb}</p> : <p className="kicker">{dateLine()}</p>}
            <h1 className="mt-3 font-display text-[44px] md:text-[56px] font-medium leading-[1.02] tracking-tight text-text-primary">
              {greeting()}{firstName ? <>, <span className="italic text-primary">{firstName}</span></> : ''}.
            </h1>
            {/* Differs per audience: an alum and a visitor ask different things. */}
            <p className="mt-3 font-display text-xl text-text-secondary">
              {audience?.welcomeHeadline || 'What can I help you find?'}
            </p>

            {onMemoryOffer && <div className="mt-4 rounded-lg border border-border-color bg-bg-surface p-3 text-sm">
              <p>SJSU Student Support can learn from your chats. You can see, edit, or delete anything it learns.</p>
              <div className="mt-2 flex gap-3">
                <button type="button" className="font-medium text-primary" onClick={() => onMemoryOffer(true)}>Turn on</button>
                <button type="button" className="text-text-secondary" onClick={() => onMemoryOffer(false)}>Not now</button>
              </div>
            </div>}
            <div className="mt-8">{composer}</div>

            {showSuggestions && (audience?.suggestions || []).length > 0 && (
              <section className="mt-12" aria-labelledby="suggestions-heading">
                <h2 id="suggestions-heading" className="kicker border-b border-border-color pb-2">Or try one of these</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 md:gap-x-10">
                  {(audience?.suggestions || []).map((card) => (
                    <SuggestionCard
                      key={card.title}
                      title={card.title}
                      subtitle={card.subtitle}
                      onClick={() => handleSuggestionClick(card.prompt)}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : (
          <div className="mx-auto max-w-3xl">
            {projectCrumb && <p className="-mt-4 mb-8">{projectCrumb}</p>}
            {loadingMessages && (
              <div className="flex justify-center py-3">
                <Loader2 size={18} className="animate-spin text-text-secondary" />
              </div>
            )}
            {hasMoreMessages && !loadingMessages && (
              <button
                onClick={loadEarlier}
                className="mb-6 w-full py-2 text-center text-xs text-text-secondary hover:text-text-primary"
              >
                Load earlier messages
              </button>
            )}

            {messages.map((msg, i) => {
              const answer = msg.sender === 'bot' ? answerWithSources(msg.text, msg.citations) : null;
              return (
              <div key={msg.viewId ?? msg.id} data-chat-message className="group min-w-0">
                {msg.sender === 'user' ? (
                  /* ── The question ── */
                  <div className={`flex flex-col items-end ${i > 0 ? 'mt-9' : ''}`}>
                    {editingId === msg.id ? (
                      <div className="w-full rounded-lg border border-primary bg-bg-input p-2">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          onKeyDown={(e) => {
                            if (isChatSubmitShortcut(e, enterToSend)) { e.preventDefault(); submitEdit(); }
                            if (e.key === 'Escape') cancelEditing();
                          }}
                          className="min-h-15 w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed text-text-primary focus:outline-none"
                          aria-label="Edit your question"
                          autoFocus
                        />
                        <div className="flex justify-end gap-2 pt-1">
                          <button onClick={cancelEditing} className="rounded px-3 py-1 text-sm text-text-secondary hover:bg-bg-hover">Cancel</button>
                          <button onClick={submitEdit} className="rounded bg-brand px-3 py-1 text-sm font-medium text-on-brand hover:bg-brand-hover">
                            Ask again
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex max-w-[92%] items-start gap-1.5 sm:max-w-[80%]">
                        <button
                          onClick={() => startEditing(msg.id, msg.text)}
                          className={`${quietButton} mt-1.5 shrink-0 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100`}
                          title="Edit and ask again"
                          aria-label="Edit and ask again"
                        >
                          <Pencil size={14} />
                        </button>
                        <p className="min-w-0 whitespace-pre-wrap break-words rounded-2xl bg-bg-hover px-3.5 py-2.5 text-[15px] leading-relaxed text-text-primary">
                          {msg.text}
                        </p>
                      </div>
                    )}
                    {saveButton(msg)}
                    {chip(msg)}
                    <VersionNav msg={msg} />
                  </div>
                ) : (
                  /* ── The answer ── */
                  <div className="mt-5 min-w-0">
                    <div className="prose-answer min-w-0 break-words text-text-primary">
                      <MarkdownContent
                        text={answer.text} sources={answer.sources}
                        onCitation={(number, trigger) => openSources(msg, number, trigger)}
                      />
                      {isStreaming(msg) && !msg.text && <StatusLine status={streamStatus} />}
                      {isStreaming(msg) && msg.text && (
                        <span aria-hidden="true" className="ml-0.5 inline-block h-[1.05em] w-[2px] animate-pulse bg-text-primary align-[-0.15em]" />
                      )}
                    </div>

                    {!isStreaming(msg) && msg.text && (
                      <div className="mt-3 flex flex-wrap items-center gap-0.5 text-text-secondary">
                        <button onClick={() => copyResponse(msg.id, msg.text)} className={quietButton} title="Copy answer" aria-label="Copy answer">
                          {copiedMsgId === msg.id ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                        </button>
                        {saveButton(msg)}

                        {isLastBot(msg) && !msg.text.startsWith('**Error:**') && (
                          <button onClick={() => onRegenerate?.()} className={quietButton} title="Write a new answer" aria-label="Write a new answer">
                            <RotateCw size={14} />
                          </button>
                        )}

                        {isLastBot(msg) && msg.text.startsWith('**Error:**') && (
                          <button
                            onClick={() => onRegenerate?.()}
                            className="flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium text-danger hover:bg-danger-soft"
                          >
                            <RotateCw size={13} /> Try again
                          </button>
                        )}

                        <span className="mx-1 h-3.5 w-px bg-border-color" aria-hidden="true" />
                        <button
                          onClick={() => toggleFeedback(msg.id, 'up')}
                          className={`${quietButton} ${feedback[msg.id] === 'up' ? '!text-success' : ''}`}
                          title="Helpful"
                          aria-label="Helpful"
                          aria-pressed={feedback[msg.id] === 'up'}
                        >
                          <ThumbsUp size={14} fill={feedback[msg.id] === 'up' ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          onClick={() => toggleFeedback(msg.id, 'down')}
                          className={`${quietButton} ${feedback[msg.id] === 'down' ? '!text-danger' : ''}`}
                          title="Not helpful"
                          aria-label="Not helpful"
                          aria-pressed={feedback[msg.id] === 'down'}
                        >
                          <ThumbsDown size={14} fill={feedback[msg.id] === 'down' ? 'currentColor' : 'none'} />
                        </button>
                        {answer.sources.length > 0 && (
                          <button
                            type="button" aria-expanded={sourceMessage === msg}
                            aria-controls={sourceMessage === msg ? 'chat-sources' : undefined}
                            className={`${quietButton} ml-2 inline-flex items-center gap-1.5 text-xs font-medium`}
                            onClick={(event) => openSources(msg, null, event.currentTarget)}
                          >
                            <BookOpen size={14} aria-hidden="true" /> Sources
                          </button>
                        )}
                      </div>
                    )}
                    {chip(msg)}
                    <VersionNav msg={msg} />
                  </div>
                )}
              </div>
              );
            })}

            {/* Before streaming starts */}
            {isTyping && !messages.some((m) => isStreaming(m)) && (
              <div className="mt-5"><StatusLine status={streamStatus} /></div>
            )}
          </div>
        )}
      </div>

      {/* Composer, docked once the conversation has started */}
      {messages.length > 0 && (
        <div data-chat-composer className="shrink-0 border-t border-border-color bg-bg-main px-4 pb-3 pt-3 md:px-8">
          <div className="mx-auto w-full max-w-3xl">{composer}</div>
        </div>
      )}
    </main>
    <dialog ref={memoryDialog} aria-labelledby="save-memory-title"
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-border-color bg-bg-surface p-5 text-text-primary backdrop:bg-black/45">
      {memoryDraft && <form className="space-y-3" onSubmit={async event => {
        event.preventDefault();
        if (savingMemory || !onSaveMemory) return;
        setSavingMemory(true);
        setMemoryError('');
        try {
          await onSaveMemory(memoryDraft.msg, memoryDraft.text, memoryDraft.operationId);
          memoryDialog.current?.close();
        } catch (err) {
          setMemoryError(err.message);
        } finally {
          setSavingMemory(false);
        }
      }}>
        <h2 id="save-memory-title" className="font-semibold">Save to memory</h2>
        <label className="block text-sm" htmlFor="memory-excerpt">Choose an excerpt from the message</label>
        <textarea id="memory-excerpt" rows={4} maxLength={300} required value={memoryDraft.text}
          className="w-full rounded-md border border-border-color bg-bg-input p-2 text-sm"
          onChange={event => setMemoryDraft(previous => ({ ...previous, text: event.target.value }))} />
        {memoryError && <p role="alert" className="text-sm text-danger">{memoryError}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded border border-border-color px-3 py-2 text-sm"
            onClick={() => memoryDialog.current.close()}>Cancel</button>
          <button disabled={savingMemory} className="rounded bg-brand px-3 py-2 text-sm text-on-brand">Save</button>
        </div>
      </form>}
    </dialog>
    {sourcesOpen && (
      <RightPanel sources={selectedSources} activeNumber={sourceSelection.number} onClose={closeSources} />
    )}
    </>
  );
}
