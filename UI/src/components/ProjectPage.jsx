import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRightFromLine, Check, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import NotebookEditor from './BlockNotebookEditor';
import NotesAskPanel from './NotesAskPanel';

// A project as a notebook: a ledger of its chats on the left, and in the margin
// the student's own notes, how answers are styled here, and the way out.

const STYLE_LABELS = {
  response_tone: ['Tone', { professional: 'Professional', friendly: 'Friendly', casual: 'Casual', academic: 'Academic' }],
  response_length: ['Length', { concise: 'Concise', balanced: 'Balanced', detailed: 'Detailed' }],
  response_format: ['Format', { plain: 'Plain text', markdown: 'Rich text', 'bullet-heavy': 'Structured' }],
  emoji_usage: ['Emoji', { none: 'None', occasional: 'Some', frequent: 'Lots' }],
};

const iconBtn =
  'rounded p-1 text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-1 focus-visible:ring-primary';
const dangerIconBtn =
  'rounded p-1 text-text-secondary transition-colors hover:bg-danger-soft hover:text-danger focus:outline-none focus-visible:ring-1 focus-visible:ring-primary';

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

const fmtDate = (iso, opts) => new Date(iso).toLocaleDateString('en-US', opts);

function ChatRow({ chat, onOpen, onRename, onRemove, onDelete }) {
  const [renaming, setRenaming] = useState(false);
  const [value, setValue] = useState('');
  const [confirming, setConfirming] = useState(false);
  const title = chat.title || chat.last_message_preview || 'New chat';
  const when = chat.updated_at;

  const save = () => {
    const v = value.trim();
    if (v && v !== chat.title) onRename(chat.id, v);
    setRenaming(false);
  };

  return (
    <li className="group grid grid-cols-[3rem_1fr_auto] items-start gap-x-4 border-b border-border-color py-4">
      <span className="text-center leading-none">
        <span className="block font-display text-[22px] font-semibold text-text-primary">{fmtDate(when, { day: 'numeric' })}</span>
        <span className="mt-1 block font-mono text-[10.5px] uppercase tracking-wider text-text-secondary">
          {fmtDate(when, { weekday: 'short' })}
        </span>
      </span>

      {renaming ? (
        <span className="flex items-center gap-1">
          <input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save();
              if (e.key === 'Escape') setRenaming(false);
            }}
            aria-label="Chat title"
            className="w-full border-b border-primary bg-transparent py-0.5 font-display text-[18px] font-semibold text-text-primary focus:outline-none"
          />
          <button type="button" onClick={save} className={iconBtn} title="Save"><Check size={14} /></button>
          <button type="button" onClick={() => setRenaming(false)} className={iconBtn} title="Cancel"><X size={14} /></button>
        </span>
      ) : (
        <button
          type="button"
          onClick={() => onOpen(chat.id)}
          className="min-w-0 rounded-sm text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="block truncate font-display text-[18px] font-semibold leading-snug text-text-primary transition-colors group-hover:text-primary">
            {title}
          </span>
          {chat.title && chat.last_message_preview && (
            <span className="mt-1 line-clamp-1 block text-[13.5px] text-text-secondary">{chat.last_message_preview}</span>
          )}
        </button>
      )}

      {!renaming && (
        confirming ? (
          <span className="flex items-center gap-2 pt-1 text-[13px]">
            <button type="button" onClick={() => onDelete(chat.id)} className="font-medium text-danger hover:underline">Delete</button>
            <button type="button" onClick={() => setConfirming(false)} className="text-text-secondary hover:text-text-primary">Keep</button>
          </span>
        ) : (
          <span className="flex items-center gap-0.5 pt-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            <button type="button" onClick={() => { setValue(chat.title || ''); setRenaming(true); }} className={iconBtn} title="Rename">
              <Pencil size={14} />
            </button>
            <button type="button" onClick={() => onRemove(chat.id)} className={iconBtn} title="Move out of project">
              <ArrowRightFromLine size={14} />
            </button>
            <button type="button" onClick={() => setConfirming(true)} className={dangerIconBtn} title="Delete">
              <Trash2 size={14} />
            </button>
          </span>
        )
      )}
    </li>
  );
}

function Notes({ projectId, projectName, initial, onSave, onContinueInChat, audience }) {
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskText] = useState(initial || '');
  const editorRef = useRef(null);

  // Read the live document at click time: autosave may still be 900ms out, and
  // asking about text the student just typed should not miss the last sentence.
  const openAsk = () => {
    let text = initial || '';
    try {
      const live = editorRef.current?.blocksToMarkdownLossy?.()?.trim();
      if (live) text = live;
    } catch {
      // Keep the last saved text rather than block the question.
    }
    setAskText(text);
    setAskOpen(true);
  };

  const note = {
    key: projectId,
    label: projectName || 'Project',
    shortLabel: projectName || 'Project',
    text: askText,
  };

  return (
    <section aria-labelledby="pj-notes">
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="pj-notes" className="kicker">Notes</h3>
      </div>
      <div className="mt-1">
        <NotebookEditor
          key={projectId}
          initial={initial}
          labelId="pj-notes"
          onSave={(next) => onSave(projectId, next)}
          onEditorReady={(editor) => { editorRef.current = editor; }}
        />
      </div>
      <button type="button" onClick={openAsk}
        className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-brand px-3 py-2 text-sm font-medium text-on-brand transition-colors hover:bg-brand-hover">
        <Sparkles size={14} aria-hidden="true" />
        Ask about these notes
      </button>

      {askOpen && (
        <NotesAskPanel
          note={note}
          allNotes={[note]}
          initialScope="note"
          audience={audience}
          onClose={() => setAskOpen(false)}
          onContinueInChat={(question) => {
            setAskOpen(false);
            onContinueInChat?.(question);
          }}
        />
      )}
    </section>
  );
}

export default function ProjectPage({
  project,
  chats,
  onBack,
  onOpenChat,
  onNewChat,
  onRename,
  onSaveNotes,
  onAskNotes,
  audience,
  onDelete,
  onRenameChat,
  onRemoveChat,
  onDeleteChat,
  onProjectMemory,
  onEditStyle,
  loadStyle,
  styleVersion,
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [style, setStyle] = useState(undefined); // undefined = loading, null = none
  const [memoryError, setMemoryError] = useState('');
  const [savingMemory, setSavingMemory] = useState(false);

  const projectId = project?.id;
  useEffect(() => {
    let live = true;
    if (!projectId) return undefined;
    loadStyle(projectId).then((row) => live && setStyle(row ?? null)).catch(() => live && setStyle(null));
    return () => { live = false; };
  }, [projectId, loadStyle, styleVersion]);

  const months = useMemo(() => {
    const groups = [];
    for (const c of chats || []) {
      const label = fmtDate(c.updated_at, { month: 'long', year: 'numeric' });
      const last = groups[groups.length - 1];
      if (last && last.label === label) last.items.push(c);
      else groups.push({ label, items: [c] });
    }
    return groups;
  }, [chats]);

  if (!project) return <div className="flex-1 bg-bg-main" />;

  const list = chats || [];
  const lastActive = list[0]?.updated_at || project.updated_at;
  const styleRows = style
    ? Object.entries(STYLE_LABELS)
        .filter(([field]) => style[field] != null)
        .map(([field, [label, values]]) => [label, values[style[field]] || style[field]])
    : [];
  const customPriorities = style?.priority_stack != null;

  const saveName = () => {
    const v = name.trim();
    if (v && v !== project.name) onRename(project.id, v);
    setRenaming(false);
  };

  const wrap = 'mx-auto w-full max-w-5xl px-5 md:px-10';

  return (
    <section aria-labelledby="pj-title" className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-bg-main text-text-primary transition-colors duration-300">
      <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <header className={`${wrap} pt-5`}>
          <button
            type="button"
            onClick={onBack}
            className="mb-6 inline-flex items-center gap-1.5 rounded-sm text-sm text-text-secondary transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            Back to chat
          </button>

          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div className="min-w-0 flex-1">
              <p className="kicker">Project</p>
              {renaming ? (
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={saveName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveName();
                    if (e.key === 'Escape') setRenaming(false);
                  }}
                  aria-label="Project name"
                  className="mt-1 w-full border-b border-primary bg-transparent font-display text-[40px] font-semibold leading-tight tracking-tight focus:outline-none"
                />
              ) : (
                <h2 id="pj-title" className="mt-1 font-display text-[40px] font-semibold leading-tight tracking-tight">
                  <button
                    type="button"
                    onClick={() => { setName(project.name); setRenaming(true); }}
                    title="Rename"
                    className="group/t inline-flex max-w-full items-baseline gap-3 rounded-sm text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span className="truncate">{project.name}</span>
                    <Pencil size={16} aria-hidden="true" className="shrink-0 text-text-secondary opacity-0 transition-opacity group-hover/t:opacity-100" />
                  </button>
                </h2>
              )}
              <p className="mt-2 text-[15px] text-text-secondary">
                <span className="font-medium text-text-primary">{list.length} {list.length === 1 ? 'chat' : 'chats'}</span>
                {' · '}started {fmtDate(project.created_at, { month: 'short', day: 'numeric', year: 'numeric' })}
                {list.length > 0 && <> · active {ago(lastActive)}</>}
              </p>
              {onProjectMemory && <div className="mt-3">
                <label className="inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" role="switch" checked={project.use_account_memory ?? true} disabled={savingMemory}
                    onChange={async event => {
                      setSavingMemory(true);
                      setMemoryError('');
                      try { await onProjectMemory(event.target.checked); }
                      catch { setMemoryError('Couldn’t update project memory.'); }
                      finally { setSavingMemory(false); }
                    }} /> Use account memory
                </label>
                {memoryError && <p role="alert" className="text-sm text-danger">{memoryError}</p>}
              </div>}
            </div>
            <button
              type="button"
              onClick={onNewChat}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-2 text-sm font-medium text-on-brand transition-opacity hover:bg-brand-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg-main"
            >
              <Plus size={15} aria-hidden="true" />
              New chat
            </button>
          </div>
          <div className="mt-6 h-px bg-rule/80" />
          <div className="mt-[3px] h-px bg-rule/30" />
        </header>

        <div className={`${wrap} grid gap-x-12 gap-y-10 py-8 lg:grid-cols-[minmax(0,1fr)_17rem]`}>
          <div className="min-w-0">
            {chats === undefined ? (
              <div role="status" aria-label="Loading chats" className="animate-pulse border-t-[1.5px] border-rule">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="grid grid-cols-[3rem_1fr] gap-4 border-b border-border-color py-4">
                    <div className="mx-auto h-6 w-6 rounded bg-bg-hover" />
                    <div className="space-y-2">
                      <div className="h-4 w-2/3 rounded bg-bg-hover" />
                      <div className="h-3 w-1/2 rounded bg-bg-hover/70" />
                    </div>
                  </div>
                ))}
              </div>
            ) : list.length === 0 ? (
              <div className="py-12 text-center">
                <p className="font-display text-xl italic text-text-secondary">No chats here yet.</p>
                <button type="button" onClick={onNewChat} className="mt-3 text-sm font-medium text-primary hover:underline">
                  Start the first one
                </button>
              </div>
            ) : (
              months.map((m) => (
                <section key={m.label} className="mb-8 last:mb-0" aria-label={m.label}>
                  <h3 className="kicker border-b-[1.5px] border-rule pb-2">{m.label}</h3>
                  <ul>
                    {m.items.map((c) => (
                      <ChatRow
                        key={c.id}
                        chat={c}
                        onOpen={onOpenChat}
                        onRename={onRenameChat}
                        onRemove={onRemoveChat}
                        onDelete={onDeleteChat}
                      />
                    ))}
                  </ul>
                </section>
              ))
            )}
          </div>

          <aside className="space-y-9 lg:sticky lg:top-6 lg:self-start">
            <Notes
              key={project.id}
              projectId={project.id}
              projectName={project.name}
              initial={project.description}
              onSave={onSaveNotes}
              onContinueInChat={(question) => onAskNotes?.(project.id, question)}
              audience={audience}
            />

            <section aria-labelledby="pj-style">
              <div className="flex items-baseline justify-between border-b border-border-color pb-2">
                <h3 id="pj-style" className="kicker">Personalization</h3>
                <button type="button" onClick={onEditStyle} className="text-[13px] font-medium text-primary hover:underline">
                  Change
                </button>
              </div>
              {style === undefined ? (
                <div className="mt-3 h-4 w-32 animate-pulse rounded bg-bg-hover" />
              ) : styleRows.length === 0 && !customPriorities ? (
                <p className="mt-3 text-[14px] text-text-secondary">Same as your settings</p>
              ) : (
                <dl className="mt-1">
                  {styleRows.map(([label, value]) => (
                    <div key={label} className="flex justify-between border-b border-border-color/60 py-2 text-[14px]">
                      <dt className="text-text-secondary">{label}</dt>
                      <dd className="font-medium">{value}</dd>
                    </div>
                  ))}
                  {customPriorities && (
                    <div className="flex justify-between py-2 text-[14px]">
                      <dt className="text-text-secondary">Priorities</dt>
                      <dd className="font-medium">Custom</dd>
                    </div>
                  )}
                </dl>
              )}
            </section>

            <section className="border-t border-border-color pt-4 text-[13px]">
              {confirmDelete ? (
                <div>
                  <p className="text-text-primary">Delete this project? Its chats move to Recent.</p>
                  <div className="mt-2 flex gap-3">
                    <button type="button" onClick={() => onDelete(project.id)} className="font-medium text-danger hover:underline">
                      Delete project
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(false)} className="text-text-secondary hover:text-text-primary">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirmDelete(true)} className="text-text-secondary transition-colors hover:text-danger">
                  Delete project
                </button>
              )}
            </section>
          </aside>
        </div>
      </div>
    </section>
  );
}
