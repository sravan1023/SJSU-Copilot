import { useState, useRef, useCallback, useEffect } from 'react';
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
  X,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Folder,
} from 'lucide-react';
import { SuggestionCard } from './Common';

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
function formatReferences(text) {
  const marker = 'references';
  const idx = text.toLowerCase().indexOf(marker);
  if (idx === -1) return text;

  const before = text.slice(0, idx);
  const after = text.slice(idx + marker.length).replace(/^:\s*/i, '');
  const matches = [...after.matchAll(/\[(\d+)\]\s*([\s\S]*?)(?=\s*\[\d+\]|$)/g)];

  if (matches.length === 0) return text;

  const items = matches.map((match) => {
    const num = match[1];
    const body = match[2].replace(/\s+/g, ' ').trim();
    return `- [${num}] ${body}`;
  });

  return `${before}References\n${items.join('\n')}`.trimEnd();
}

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

export function MarkdownContent({ text }) {
  const formatted = formatReferences(text);
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeLineBreaks]}
      components={{
        code({ inline, className, children, ...props }) {
          const match = /language-(\w+)/.exec(className || '');
          if (!inline && (match || String(children).includes('\n'))) {
            return <CodeBlock language={match?.[1]}>{children}</CodeBlock>;
          }
          return <code {...props}>{children}</code>;
        },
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
        table({ children }) {
          return (
            <div className="my-4 overflow-x-auto">
              <table className="w-full border-collapse text-sm">{children}</table>
            </div>
          );
        },
        th({ children }) {
          return <th className="border-b-[1.5px] border-rule px-2 py-1.5 text-left font-semibold">{children}</th>;
        },
        td({ children }) {
          return <td className="border-b border-border-color px-2 py-1.5 align-top">{children}</td>;
        },
      }}
    >
      {formatted}
    </ReactMarkdown>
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
  messagesEndRef,
  selectedModel,
  setSelectedModel,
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
}) {
  const chatContainerRef = useRef(null);

  // Scroll-to-load-older
  const handleChatScroll = useCallback(() => {
    const el = chatContainerRef.current;
    if (!el || !hasMoreMessages || loadingMessages) return;
    if (el.scrollTop < 80) {
      const prevHeight = el.scrollHeight;
      onLoadOlderMessages?.();
      requestAnimationFrame(() => {
        if (chatContainerRef.current) {
          chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight - prevHeight;
        }
      });
    }
  }, [hasMoreMessages, loadingMessages, onLoadOlderMessages]);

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
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    // No scrollbar until the text outgrows the cap.
    el.style.overflowY = el.scrollHeight > 200 ? 'auto' : 'hidden';
  }, [input]);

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

  const composer = (
    <>
      <div className="rounded-xl border border-border-color bg-bg-input shadow-[0_1px_2px_rgba(28,27,24,0.05)] transition-colors focus-within:border-text-secondary">
        <textarea
          ref={composerRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (input.trim()) handleSend();
            }
          }}
          aria-label="Your question"
          placeholder="Ask about deadlines, classes, your program…"
          className="block max-h-[200px] w-full resize-none overflow-y-hidden bg-transparent px-4 pt-3.5 pb-1 text-[15px] leading-relaxed text-text-primary placeholder:text-text-secondary focus:outline-none"
        />
        <div className="flex items-center justify-between gap-3 px-2.5 pb-2.5 pt-1">
          <div className="flex items-center gap-2">
            <div role="radiogroup" aria-label="Model" className="flex rounded-full border border-border-color p-0.5 text-xs">
              {[['fast', 'Fast'], ['quality', 'Thorough']].map(([value, label]) => (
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
            onClick={handleSend}
            disabled={!input.trim()}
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
    </>
  );

  return (
    <main className="flex-1 flex flex-col relative bg-bg-main transition-colors duration-300 min-w-0">
      {/* Chat content */}
      <div
        ref={chatContainerRef}
        onScroll={handleChatScroll}
        className={`relative flex-1 overflow-y-auto px-6 md:px-12 ${messages.length === 0 ? 'py-10' : 'pt-10 pb-44'}`}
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

            <div className="mt-8">{composer}</div>

            {(audience?.suggestions || []).length > 0 && (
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
          <div className="mx-auto max-w-2xl">
            {projectCrumb && <p className="-mt-4 mb-8">{projectCrumb}</p>}
            {loadingMessages && (
              <div className="flex justify-center py-3">
                <Loader2 size={18} className="animate-spin text-text-secondary" />
              </div>
            )}
            {hasMoreMessages && !loadingMessages && (
              <button
                onClick={onLoadOlderMessages}
                className="mb-6 w-full py-2 text-center text-xs text-text-secondary hover:text-text-primary"
              >
                Load earlier messages
              </button>
            )}

            {messages.map((msg, i) => (
              <div key={msg.id} className="group">
                {msg.sender === 'user' ? (
                  /* ── The question ── */
                  <div className={`${i > 0 ? 'mt-12 pt-8 border-t border-border-color' : ''}`}>
                    {editingId === msg.id ? (
                      <div className="rounded-md border border-primary bg-bg-input p-2">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submitEdit(); }
                            if (e.key === 'Escape') cancelEditing();
                          }}
                          className="min-h-15 w-full resize-none bg-transparent px-2 py-1.5 font-display text-xl text-text-primary focus:outline-none"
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
                      <div className="flex items-start gap-3">
                        <p className="flex-1 whitespace-pre-wrap font-display text-[21px] font-semibold leading-snug text-text-primary">
                          {msg.text}
                        </p>
                        <button
                          onClick={() => startEditing(msg.id, msg.text)}
                          className={`${quietButton} mt-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}
                          title="Edit and ask again"
                          aria-label="Edit and ask again"
                        >
                          <Pencil size={14} />
                        </button>
                      </div>
                    )}
                    <VersionNav msg={msg} />
                  </div>
                ) : (
                  /* ── The answer ── */
                  <div className="mt-5">
                    <div className="prose-answer text-text-primary">
                      <MarkdownContent text={msg.text} />
                      {isStreaming(msg) && !msg.text && <StatusLine status={streamStatus} />}
                      {isStreaming(msg) && msg.text && (
                        <span aria-hidden="true" className="ml-0.5 inline-block h-[1.05em] w-[2px] animate-pulse bg-text-primary align-[-0.15em]" />
                      )}
                    </div>

                    {!isStreaming(msg) && msg.text && (
                      <div className="mt-3 flex items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                        <button onClick={() => copyResponse(msg.id, msg.text)} className={quietButton} title="Copy answer" aria-label="Copy answer">
                          {copiedMsgId === msg.id ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                        </button>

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
                      </div>
                    )}
                    <VersionNav msg={msg} />
                  </div>
                )}
              </div>
            ))}

            {/* Before streaming starts */}
            {isTyping && !messages.some((m) => isStreaming(m)) && (
              <div className="mt-5"><StatusLine status={streamStatus} /></div>
            )}
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Composer, docked once the conversation has started */}
      {messages.length > 0 && (
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-20 bg-gradient-to-t from-bg-main from-60% to-transparent px-6 md:px-12 pt-10 pb-5">
          <div className="pointer-events-auto mx-auto w-full max-w-2xl">{composer}</div>
        </div>
      )}
    </main>
  );
}
