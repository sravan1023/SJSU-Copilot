import { useEffect, useMemo, useState } from 'react';
import TextareaAutosize from 'react-textarea-autosize';
import {
  AArrowDown,
  ArrowLeft,
  FileDown,
  FileText,
  Folder,
  Maximize2,
  MoreHorizontal,
  Search,
  Sparkles,
  TableOfContents as TocIcon,
} from 'lucide-react';
import NotebookEditor from './BlockNotebookEditor';
import NoteSearchPalette from './NoteSearchPalette';
import NotesAskPanel from './NotesAskPanel';
import TableOfContents from './TableOfContents';
import NoteExportStatus from './NoteExportStatus';
import { useNoteExport } from '../services/useNoteExport';
import {
  GENERAL_KEY,
  SETTINGS_STORE_KEY,
  loadStore,
  saveStore,
  touchNotebookMeta,
} from '../services/notebookStore';

const DEFAULT_SETTINGS = { fullWidth: true, smallText: false, showToc: true };

// Notebook UX translated from Zotion (adityaphasu/notion-clone, MIT):
// absolute navbar, 48px title gutter, full-width editor, TOC rail.
// Data model: General plus standalone notes and folders, owned by the caller
// (services/useNotes). Project notes live on their project page.

function snippet(text) {
  const s = (text || '').trim().replace(/\s+/g, ' ');
  return s ? (s.length > 60 ? `${s.slice(0, 60)}…` : s) : 'Empty';
}

function countStats(editor) {
  if (!editor) return { words: 0, chars: 0 };
  let words = 0;
  let chars = 0;
  const addText = (content) => {
    (content || []).forEach((item) => {
      if (item.type === 'text') {
        const text = item.text || '';
        chars += text.length;
        words += text.trim().split(/\s+/).filter((word) => /[a-zA-Z0-9]/.test(word)).length;
      } else if (item.content) {
        addText(item.content);
      }
    });
  };
  editor.forEachBlock((block) => {
    if (block.type === 'table') {
      block.content.rows.forEach((row) => row.cells.forEach((cell) => addText(cell.content)));
    } else {
      addText(block.content);
    }
    return true;
  });
  return { words, chars };
}

const OUTLINE_BUTTON =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-3 text-xs font-medium text-text-secondary shadow-sm transition-colors hover:bg-bg-hover hover:text-text-primary';

const GHOST_BUTTON =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary';

const TITLE_CLASS =
  'w-full resize-none break-words bg-transparent font-bold text-text-primary outline-none placeholder:text-text-secondary/50';

function NotebookTitle({ id, name, canRename, onRename, smallText, onStartWriting }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);

  const className = `${TITLE_CLASS} ${smallText ? 'text-4xl' : 'text-5xl'}`;

  if (!canRename) {
    return (
      <h1 id={id} className={className}>
        {name}
      </h1>
    );
  }

  if (!editing) {
    return (
      <button
        type="button"
        id={id}
        title="Click to rename"
        onClick={() => {
          setValue(name);
          setEditing(true);
        }}
        className={`${className} block cursor-text border-0 p-0 text-left`}
      >
        {name}
      </button>
    );
  }

  return (
    <TextareaAutosize
      id={id}
      autoFocus
      rows={1}
      value={value}
      placeholder="Untitled"
      spellCheck="false"
      onFocus={(event) => event.target.select()}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        const trimmed = (value || '').trim();
        if (trimmed && trimmed !== name) onRename?.(trimmed);
        else setValue(name);
        setEditing(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.currentTarget.blur();
          onStartWriting();
        }
        if (event.key === 'Escape') {
          setValue(name);
          setEditing(false);
        }
      }}
      className={className}
    />
  );
}

function NavTitle({ name, canRename, onRename }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);

  const commit = () => {
    setEditing(false);
    const trimmed = (value || '').trim();
    if (trimmed && trimmed !== name) onRename?.(trimmed);
  };

  if (!canRename) {
    return <span className="max-w-[40vw] truncate text-sm md:max-w-[50vw]">{name}</span>;
  }

  if (!editing) {
    return (
      <button
        type="button"
        title={name}
        onClick={() => {
          setValue(name);
          setEditing(true);
        }}
        className="h-auto max-w-[40vw] min-w-0 shrink overflow-hidden rounded-sm p-1 text-left text-sm font-normal text-text-primary transition-colors hover:bg-bg-hover md:max-w-[50vw]"
      >
        <span className="block truncate">{name}</span>
      </button>
    );
  }

  return (
    <input
      autoFocus
      value={value}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === 'Escape') setEditing(false);
      }}
      aria-label="Notebook title"
      className="h-7 w-40 min-w-0 max-w-[45vw] rounded-md border border-border-color bg-transparent px-2 text-sm text-text-primary outline-none focus:border-primary"
    />
  );
}

function MenuToggle({ label, icon, checked, onChange, rotate }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-sm text-text-primary transition-colors hover:bg-bg-hover"
    >
      <span className="flex items-center gap-2">
        <span className={`text-text-secondary ${rotate ? 'rotate-45' : ''}`}>{icon}</span>
        {label}
      </span>
      <span
        className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
          checked ? 'bg-brand' : 'bg-border-color'
        }`}
      >
        <span
          className={`block h-3 w-3 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-3.5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}

const MENU_ACTION =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-text-primary hover:bg-bg-hover';

function PageMenu({ settings, onChange, editor, onExport }) {
  const [open, setOpen] = useState(false);
  const stats = open ? countStats(editor) : { words: 0, chars: 0 };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Page actions"
        aria-expanded={open}
        className={GHOST_BUTTON}
      >
        <MoreHorizontal size={16} />
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="Close page actions"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 cursor-default"
          />
          <div className="absolute right-0 top-full z-50 mt-1 w-64 rounded-xl border border-border-color bg-bg-surface p-1 shadow-2xl">
            <MenuToggle
              label="Small text"
              icon={<AArrowDown size={16} />}
              checked={settings.smallText}
              onChange={(value) => onChange('smallText', value)}
            />
            <MenuToggle
              label="Full width"
              icon={<Maximize2 size={16} />}
              checked={settings.fullWidth}
              onChange={(value) => onChange('fullWidth', value)}
              rotate
            />
            <MenuToggle
              label="Show table of contents"
              icon={<TocIcon size={16} />}
              checked={settings.showToc}
              onChange={(value) => onChange('showToc', value)}
            />
            <div className="my-1 h-px bg-border-color" />
            <button type="button" onClick={() => { setOpen(false); onExport('pdf'); }} className={MENU_ACTION}>
              <FileDown size={16} aria-hidden="true" /> Export as PDF
            </button>
            <button type="button" onClick={() => { setOpen(false); onExport('markdown'); }} className={MENU_ACTION}>
              <FileText size={16} aria-hidden="true" /> Export as Markdown
            </button>
            <details className="px-2 py-1.5 text-sm">
              <summary className="cursor-pointer">Writing shortcuts</summary>
              <ul className="mt-2 space-y-1 text-xs leading-relaxed text-text-secondary">
                <li><kbd>#</kbd> then Space starts a heading.</li>
                <li><kbd>-</kbd> then Space starts a bullet list.</li>
                <li>Press Enter on an empty bullet to return to a paragraph.</li>
                <li>Select text and press Alt + Shift + M to move its blocks.</li>
              </ul>
            </details>
            <div className="my-1 h-px bg-border-color" />
            <div className="space-y-0.5 px-2 py-2 text-[11px] text-text-secondary">
              <p>
                Word count: {stats.words} {stats.words === 1 ? 'word' : 'words'}
              </p>
              <p>{stats.chars.toLocaleString()} characters</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Notes document surface: General scratchpad plus the student's standalone
 * notes, which can live in folders. The page chrome follows Zotion; storage
 * stays with the caller — no new table.
 */
export default function NotesPage({
  initialKey = GENERAL_KEY,
  generalNotes,
  onSaveGeneral,
  notebooks = [],
  folders = [],
  onSaveNotebook,
  onRenameNotebook,
  onAskGeneral,
  audience,
  onBack,
}) {
  const [selected, setSelected] = useState(initialKey);
  const [settings, setSettings] = useState(() => loadStore(SETTINGS_STORE_KEY));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [editor, setEditor] = useState(null);
  const [saveState, setSaveState] = useState('idle');
  const exporter = useNoteExport();

  const activeNotebook =
    selected !== GENERAL_KEY ? notebooks.find((n) => n.id === selected) : null;
  const currentKey =
    selected === GENERAL_KEY || activeNotebook ? selected : GENERAL_KEY;
  const isGeneral = currentKey === GENERAL_KEY;
  const activeInitial = isGeneral
    ? generalNotes || ''
    : activeNotebook?.markdown || '';
  const activeName = isGeneral ? 'General' : activeNotebook?.title || 'Untitled';
  const activeFolder = activeNotebook?.folderId
    ? folders.find((folder) => folder.id === activeNotebook.folderId)
    : null;
  const activeSettings = { ...DEFAULT_SETTINGS, ...(settings[currentKey] || {}) };
  const hasNotes = Boolean(
    (generalNotes || '').trim() ||
      notebooks.some((notebook) => (notebook.markdown || '').trim())
  );

  const searchItems = useMemo(
    () => [
      {
        id: GENERAL_KEY,
        name: 'General',
        snippet: snippet(generalNotes),
      },
      ...notebooks.map((notebook) => {
        const folder = notebook.folderId
          ? folders.find((item) => item.id === notebook.folderId)
          : null;
        const body = snippet(notebook.markdown);
        return {
          id: notebook.id,
          name: notebook.title || 'Untitled',
          snippet: folder ? `${folder.name} · ${body}` : body,
        };
      }),
    ],
    [notebooks, folders, generalNotes]
  );

  // Zotion search-command pattern: Cmd/Ctrl+K toggles the palette.
  useEffect(() => {
    const down = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        if (hasNotes) setAskOpen(true);
      }
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [hasNotes]);

  const askAllNotes = useMemo(() => {
    const list = [];
    if ((generalNotes || '').trim()) {
      list.push({
        key: GENERAL_KEY,
        label: 'General',
        shortLabel: 'General',
        text: generalNotes,
      });
    }
    [...notebooks]
      .sort(
        (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
      )
      .forEach((notebook) => {
        if (!(notebook.markdown || '').trim()) return;
        const folder = notebook.folderId
          ? folders.find((item) => item.id === notebook.folderId)
          : null;
        list.push({
          key: notebook.id,
          label: folder
            ? `${folder.name} / ${notebook.title || 'Untitled'}`
            : notebook.title || 'Untitled',
          shortLabel: notebook.title || 'Untitled',
          text: notebook.markdown,
        });
      });
    return list;
  }, [generalNotes, notebooks, folders]);

  const askNote = {
    key: currentKey,
    label: activeFolder ? `${activeFolder.name} / ${activeName}` : activeName,
    shortLabel: activeName,
    text: activeInitial,
  };

  const selectNotebook = (id) => {
    setSelected(id);
    touchNotebookMeta(id, 'opened');
    setEditor(null);
    setSaveState('idle');
    setPaletteOpen(false);
    setAskOpen(false);
  };

  const updateSetting = (key, value) => {
    setSettings((prev) => {
      const next = {
        ...prev,
        [currentKey]: { ...DEFAULT_SETTINGS, ...(prev[currentKey] || {}), [key]: value },
      };
      saveStore(SETTINGS_STORE_KEY, next);
      return next;
    });
  };

  // What is on screen, including edits the autosave hasn't sent yet.
  const exportActive = (format) => {
    let markdown = activeInitial;
    try {
      if (editor) markdown = editor.blocksToMarkdownLossy().trim();
    } catch {
      // fall back to the last saved text
    }
    const note = {
      title: activeName,
      folder: activeFolder?.name || '',
      updatedAt: activeNotebook?.updatedAt,
      markdown,
    };
    if (format === 'pdf') exporter.pdf([{ ...note, blocks: editor?.document }], activeName);
    else exporter.markdown(note);
  };

  const renameActive = (name) => {
    if (activeNotebook && name && name !== activeNotebook.title) {
      onRenameNotebook?.(activeNotebook.id, name);
    }
  };

  const statusLabel =
    saveState === 'saving'
      ? 'Saving…'
      : saveState === 'saved'
        ? 'Saved'
        : saveState === 'error'
          ? 'Not saved'
          : '';

  return (
    <section
      aria-labelledby="notes-title"
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col bg-bg-main text-text-primary"
    >
      {/* Zotion's document navbar: absolute over the page, title left, actions right. */}
      <nav
        aria-label="Notebook"
        className="absolute inset-x-0 top-0 z-40 flex w-full items-center gap-x-2 bg-bg-main px-3 py-2"
      >
        <button type="button" onClick={onBack} title="Back to notes" className={GHOST_BUTTON}>
          <ArrowLeft size={18} />
        </button>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          title="Search notes (⌘K)"
          className={GHOST_BUTTON}
        >
          <Search size={16} />
        </button>

        <div className="flex min-w-0 w-full items-center justify-between">
          <div className="flex min-w-0 items-center gap-x-1">
            <NavTitle
              key={currentKey}
              name={activeName}
              canRename={!isGeneral}
              onRename={renameActive}
            />
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {!!statusLabel && (
              <span
                aria-live="polite"
                className={`hidden text-[11px] sm:inline ${
                  saveState === 'error' ? 'text-danger' : 'text-text-secondary'
                }`}
              >
                {statusLabel}
              </span>
            )}
            <button
              type="button"
              onClick={() => setAskOpen(true)}
              disabled={!hasNotes}
              title="Ask about this note (⌘J)"
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-brand px-3 text-xs font-medium text-on-brand transition-colors hover:bg-brand-hover disabled:opacity-40"
            >
              <Sparkles size={14} aria-hidden="true" />
              <span className="hidden sm:inline">Ask about this note</span>
              <span className="sm:hidden">Ask</span>
            </button>
            <PageMenu settings={activeSettings} onChange={updateSetting} editor={editor} onExport={exportActive} />
          </div>
        </div>
      </nav>

      <div data-notes-scroll className="min-h-0 flex-1 overflow-y-auto pb-[140px]">
        <div
          className={`relative mx-auto pt-16 md:pt-20 md:w-[90%] ${
            activeSettings.fullWidth ? '' : 'max-w-[800px]'
          }`}
        >
          <div className="pl-12">
            {activeFolder && (
              <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                <Folder size={13} aria-hidden="true" />
                {activeFolder.name}
              </p>
            )}
            <NotebookTitle
              key={`title-${currentKey}`}
              id="notes-title"
              name={activeName}
              canRename={!isGeneral}
              onRename={renameActive}
              smallText={activeSettings.smallText}
              onStartWriting={() => {
                if (!editor) return;
                editor.setTextCursorPosition(editor.document[0], 'start');
                editor.focus();
              }}
            />
          </div>

          <div
            className="zotion-editor relative flex-1 shrink-0 px-0 pb-10"
            style={{ '--editor-font-size': activeSettings.smallText ? '15px' : '16px' }}
          >
            <NotebookEditor
              key={`editor-${currentKey}`}
              initial={activeInitial}
              sectionMoves
              placeholder=""
              showStatus={false}
              onStatus={setSaveState}
              onEditorReady={setEditor}
              onSave={(next) => (
                isGeneral ? onSaveGeneral?.(next) : onSaveNotebook?.(currentKey, next)
              )}
            />
          </div>

          {editor && activeSettings.showToc && (
            <TableOfContents key={`toc-${currentKey}`} editor={editor} />
          )}
        </div>
      </div>

      <NoteExportStatus status={exporter.status} />

      <NoteSearchPalette
        key={String(paletteOpen)}
        open={paletteOpen}
        items={searchItems}
        onSelect={selectNotebook}
        onClose={() => setPaletteOpen(false)}
      />

      {askOpen && (
        <NotesAskPanel
          key={`ask-${currentKey}`}
          note={askNote}
          allNotes={askAllNotes}
          initialScope="note"
          audience={audience}
          onClose={() => setAskOpen(false)}
          onOpenNote={(key) => {
            setAskOpen(false);
            selectNotebook(key);
          }}
          onContinueInChat={(question) => {
            setAskOpen(false);
            onAskGeneral?.(question);
          }}
        />
      )}
    </section>
  );
}
