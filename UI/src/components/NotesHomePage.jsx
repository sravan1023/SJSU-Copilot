import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  FileText,
  Folder,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  GENERAL_KEY,
  META_STORE_KEY,
  loadStore,
  plainText,
  preview,
  relativeTime,
  searchSnippet,
  wordCount,
} from '../services/notebookStore';
import NotesAskPanel from './NotesAskPanel';

// The Notes landing surface: a General scratchpad, the student's notes, and
// folders that group notes by class or subject. Notes are rows, not cards.
// Nothing here edits note bodies — rows open the document page.

const OUTLINE_BUTTON =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-3 text-xs font-medium text-text-secondary shadow-sm transition-colors hover:bg-bg-hover hover:text-text-primary';

const BRAND_BUTTON =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-brand px-3 text-xs font-medium text-on-brand transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40';

const GHOST_BUTTON =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

const MENU_ITEM =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-text-primary transition-colors hover:bg-bg-hover';

function itemTime(item) {
  return Date.parse(item.updatedAt) || 0;
}

function GroupHeader({ id, kind = 'folder', title, hint, count, children }) {
  return (
    <div className="flex items-center gap-2">
      {kind === 'file' ? (
        <FileText size={15} className="shrink-0 text-text-secondary" aria-hidden="true" />
      ) : (
        <Folder size={15} className="shrink-0 text-text-secondary" aria-hidden="true" />
      )}
      <h2 id={id} className="truncate text-sm font-semibold text-text-primary">
        {title}
      </h2>
      {typeof count === 'number' && (
        <span className="text-xs text-text-secondary">{count}</span>
      )}
      {hint && (
        <span className="rounded-full bg-bg-hover px-1.5 py-0.5 text-[10px] font-medium text-text-secondary">
          {hint}
        </span>
      )}
      {children && <div className="ml-auto flex items-center gap-1">{children}</div>}
    </div>
  );
}

function NoteRow({
  item,
  folderName,
  query,
  showFolder,
  menuOpen,
  onOpen,
  onToggleMenu,
  onAsk,
  onRename,
  onMove,
  onDelete,
}) {
  const words = wordCount(item.text);
  const needle = query.trim().toLowerCase();
  const bodyMatches = needle && plainText(item.text).toLowerCase().includes(needle);
  const body = bodyMatches ? searchSnippet(item.text, query) : preview(item.text, 140);

  return (
    <li className="group relative flex items-center gap-3 px-3 py-3 transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-bg-hover sm:px-4">
      <FileText size={16} className="shrink-0 text-text-secondary" aria-hidden="true" />

      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${item.title}`}
        className="min-w-0 flex-1 rounded-sm text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium text-text-primary">{item.title}</span>
          {item.kind === 'general' && (
            <span className="shrink-0 rounded-full bg-bg-hover px-1.5 py-0.5 text-[10px] font-medium text-text-secondary">
              Scratchpad
            </span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-xs text-text-secondary">
          {body || 'No notes yet.'}
        </span>
      </button>

      <div className="hidden shrink-0 items-center gap-2 text-[11px] text-text-secondary md:flex">
        {showFolder && folderName && (
          <span className="max-w-32 truncate rounded-full bg-bg-hover px-2 py-0.5">
            {folderName}
          </span>
        )}
        {item.updatedAt && <span>{relativeTime(item.updatedAt)}</span>}
        <span>
          {words} {words === 1 ? 'word' : 'words'}
        </span>
      </div>

      {item.kind !== 'general' && (
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={onToggleMenu}
            aria-label={`Actions for ${item.title}`}
            aria-expanded={menuOpen}
            className={`${GHOST_BUTTON} opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100 max-md:opacity-100`}
          >
            <MoreHorizontal size={16} />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full z-30 mt-1 w-48 rounded-lg border border-border-color bg-bg-surface p-1 shadow-2xl">
              <button type="button" onClick={onOpen} className={MENU_ITEM}>
                <ArrowRight size={14} aria-hidden="true" /> Open
              </button>
              {onAsk && (
                <button type="button" onClick={onAsk} className={MENU_ITEM}>
                  <Sparkles size={14} aria-hidden="true" /> Ask about this note
                </button>
              )}
              <button type="button" onClick={onRename} className={MENU_ITEM}>
                <Pencil size={14} aria-hidden="true" /> Rename note
              </button>
              {onMove && (
                <button type="button" onClick={onMove} className={MENU_ITEM}>
                  <Folder size={14} aria-hidden="true" /> Move to folder…
                </button>
              )}
              <button
                type="button"
                onClick={onDelete}
                className={`${MENU_ITEM} text-danger hover:bg-danger-soft`}
              >
                <Trash2 size={14} aria-hidden="true" /> Delete
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function NoteList({ items, rowProps }) {
  return (
    <ul className="mt-2 divide-y divide-border-color rounded-xl border border-border-color bg-bg-surface">
      {items.map((item) => (
        <NoteRow key={item.key} {...rowProps(item)} />
      ))}
    </ul>
  );
}

function FolderSection({
  folder,
  items,
  rowProps,
  folderMenuOpen,
  onToggleFolderMenu,
  onNewNote,
  onRenameFolder,
  onDeleteFolder,
}) {
  return (
    <section className="mt-6" aria-labelledby={`folder-${folder.id}`}>
      <GroupHeader id={`folder-${folder.id}`} title={folder.name} count={items.length}>
        <button
          type="button"
          onClick={onNewNote}
          title={`New note in ${folder.name}`}
          aria-label={`New note in ${folder.name}`}
          className={GHOST_BUTTON}
        >
          <Plus size={16} />
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={onToggleFolderMenu}
            aria-label={`Folder actions for ${folder.name}`}
            aria-expanded={folderMenuOpen}
            className={GHOST_BUTTON}
          >
            <MoreHorizontal size={16} />
          </button>
          {folderMenuOpen && (
            <div className="absolute right-0 top-full z-30 mt-1 w-44 rounded-lg border border-border-color bg-bg-surface p-1 shadow-2xl">
              <button type="button" onClick={onNewNote} className={MENU_ITEM}>
                <Plus size={14} aria-hidden="true" /> New note
              </button>
              <button type="button" onClick={onRenameFolder} className={MENU_ITEM}>
                <Pencil size={14} aria-hidden="true" /> Rename folder
              </button>
              <button
                type="button"
                onClick={onDeleteFolder}
                className={`${MENU_ITEM} text-danger hover:bg-danger-soft`}
              >
                <Trash2 size={14} aria-hidden="true" /> Delete folder
              </button>
            </div>
          )}
        </div>
      </GroupHeader>

      {items.length ? (
        <NoteList items={items} rowProps={rowProps} />
      ) : (
        <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-dashed border-border-color px-4 py-3">
          <p className="text-xs text-text-secondary">No notes in this folder yet.</p>
          <button
            type="button"
            onClick={onNewNote}
            className="text-xs font-medium text-primary hover:underline"
          >
            Add one
          </button>
        </div>
      )}
    </section>
  );
}

function ContinueWriting({ item, folderName, onOpen }) {
  const words = wordCount(item.text);

  return (
    <section aria-label="Continue writing" className="mt-6">
      <div className="relative flex items-center gap-4 overflow-hidden rounded-xl border border-border-color bg-bg-surface px-4 py-3 shadow-sm sm:px-5">
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Continue ${item.title}`}
          className="absolute inset-0 z-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />

        <span className="pointer-events-none relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
          <FileText size={17} aria-hidden="true" />
        </span>

        <div className="pointer-events-none relative min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-text-secondary">
            Continue writing
          </p>
          <div className="mt-0.5 flex min-w-0 items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-text-primary">{item.title}</h2>
            {folderName && (
              <span className="hidden max-w-36 shrink-0 truncate rounded-full bg-bg-hover px-2 py-0.5 text-[10px] font-medium text-text-secondary sm:inline">
                {folderName}
              </span>
            )}
          </div>
          <p className="truncate text-xs text-text-secondary">{preview(item.text, 160)}</p>
        </div>

        <div className="pointer-events-none relative hidden shrink-0 items-center gap-3 text-[11px] text-text-secondary sm:flex">
          {item.updatedAt && <span>{relativeTime(item.updatedAt)}</span>}
          <span>
            {words} {words === 1 ? 'word' : 'words'}
          </span>
        </div>

        <span className="pointer-events-none relative hidden shrink-0 items-center gap-1 text-xs font-medium text-primary sm:inline-flex">
          Open <ArrowRight size={14} aria-hidden="true" />
        </span>
      </div>
    </section>
  );
}

function ModalShell({ label, onClose, children }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close dialog"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[#0E1B2C]/45"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="relative w-full max-w-sm rounded-xl border border-border-color bg-bg-surface p-5 shadow-2xl"
      >
        {children}
      </div>
    </div>
  );
}

export default function NotesHomePage({
  generalNotes = '',
  notebooks = [],
  folders = [],
  onOpenNotebook,
  onNewNotebook,
  onRenameNotebook,
  onDeleteNotebook,
  onMoveNotebook,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onAskAll,
  audience,
}) {
  const [meta] = useState(() => loadStore(META_STORE_KEY));
  const [query, setQuery] = useState('');
  const [menuFor, setMenuFor] = useState(null);
  const [folderMenuFor, setFolderMenuFor] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [moveTarget, setMoveTarget] = useState(null);
  const [moveFolderId, setMoveFolderId] = useState('');
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [askOpen, setAskOpen] = useState(false);
  const [askNoteKey, setAskNoteKey] = useState(null);
  const searchRef = useRef(null);

  const items = useMemo(() => {
    const list = [
      {
        key: GENERAL_KEY,
        kind: 'general',
        title: 'General',
        text: generalNotes || '',
        folderId: null,
        updatedAt:
          meta[GENERAL_KEY]?.lastEditedAt || meta[GENERAL_KEY]?.lastOpenedAt || '',
      },
      ...notebooks.map((notebook) => ({
        key: notebook.id,
        kind: 'notebook',
        title: notebook.title || 'Untitled',
        text: notebook.markdown || '',
        folderId: notebook.folderId || null,
        updatedAt:
          meta[notebook.id]?.lastEditedAt ||
          notebook.updatedAt ||
          meta[notebook.id]?.lastOpenedAt ||
          '',
      })),
    ];

    return list;
  }, [generalNotes, notebooks, meta]);

  const folderById = useMemo(
    () => new Map(folders.map((folder) => [folder.id, folder])),
    [folders]
  );

  const general = items.find((item) => item.kind === 'general');

  const sortedNotebooks = useMemo(
    () =>
      items
        .filter((item) => item.kind === 'notebook')
        .sort((a, b) => itemTime(b) - itemTime(a)),
    [items]
  );

  const allCandidates = useMemo(() => {
    const list = [];
    if ((generalNotes || '').trim()) {
      list.push({
        key: GENERAL_KEY,
        label: 'General',
        shortLabel: 'General',
        text: generalNotes,
      });
    }
    for (const item of sortedNotebooks) {
      if (!item.text.trim()) continue;
      const folderName = item.folderId
        ? folderById.get(item.folderId)?.name || ''
        : '';
      list.push({
        key: item.key,
        label: folderName ? `${folderName} / ${item.title}` : item.title,
        shortLabel: item.title,
        text: item.text,
      });
    }
    return list;
  }, [generalNotes, sortedNotebooks, folderById]);

  const askNote = useMemo(() => {
    if (!askNoteKey) return null;
    const item = items.find((entry) => entry.key === askNoteKey);
    if (!item) return null;
    const folderName = item.folderId
      ? folderById.get(item.folderId)?.name || ''
      : '';
    return {
      key: item.key,
      label: folderName ? `${folderName} / ${item.title}` : item.title,
      shortLabel: item.title,
      text: item.text,
    };
  }, [askNoteKey, items, folderById]);

  const folderGroups = useMemo(
    () =>
      folders.map((folder) => ({
        folder,
        items: sortedNotebooks.filter((item) => item.folderId === folder.id),
      })),
    [folders, sortedNotebooks]
  );

  const unfiled = useMemo(
    () =>
      sortedNotebooks.filter(
        (item) => !item.folderId || !folderById.has(item.folderId)
      ),
    [sortedNotebooks, folderById]
  );

  const totalWords = useMemo(
    () => items.reduce((sum, item) => sum + wordCount(item.text), 0),
    [items]
  );

  const needle = query.trim().toLowerCase();

  const searchResults = useMemo(() => {
    if (!needle) return [];
    return items
      .filter((item) => {
        const folderName = item.folderId
          ? folderById.get(item.folderId)?.name || ''
          : '';
        return (
          item.title.toLowerCase().includes(needle) ||
          plainText(item.text).toLowerCase().includes(needle) ||
          folderName.toLowerCase().includes(needle)
        );
      })
      .sort((a, b) => {
        if (a.kind === 'general') return -1;
        if (b.kind === 'general') return 1;
        return itemTime(b) - itemTime(a);
      });
  }, [items, needle, folderById]);

  const recent = useMemo(() => {
    if (needle) return null;
    const written = items.filter((item) => item.text.trim());
    if (written.length < 2) return null;
    return [...written].sort((a, b) => itemTime(b) - itemTime(a))[0];
  }, [items, needle]);

  const summary = needle
    ? `${searchResults.length} of ${items.length} ${
        items.length === 1 ? 'note' : 'notes'
      }`
    : [
        `${items.length} ${items.length === 1 ? 'note' : 'notes'}`,
        folders.length
          ? `${folders.length} ${folders.length === 1 ? 'folder' : 'folders'}`
          : '',
        totalWords
          ? `${totalWords.toLocaleString()} ${totalWords === 1 ? 'word' : 'words'}`
          : '',
      ]
        .filter(Boolean)
        .join(' · ');

  // Cmd/Ctrl+K focuses the inline search on this surface; the document page
  // keeps its own quick-switch palette.
  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        if (totalWords > 0) {
          setAskNoteKey(null);
          setAskOpen(true);
        }
      }
      if (event.key === 'Escape') {
        if (document.activeElement === searchRef.current && query) setQuery('');
        setMenuFor(null);
        setFolderMenuFor(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [query, totalWords]);

  const folderNameFor = (item) =>
    item.folderId ? folderById.get(item.folderId)?.name || '' : '';

  const rowProps = (item) => ({
    item,
    folderName: folderNameFor(item),
    query,
    showFolder: Boolean(needle),
    menuOpen: menuFor === item.key,
    onOpen: () => {
      setMenuFor(null);
      onOpenNotebook?.(item.key);
    },
    onToggleMenu: () => {
      setFolderMenuFor(null);
      setMenuFor((current) => (current === item.key ? null : item.key));
    },
    onAsk: () => {
      setMenuFor(null);
      setAskNoteKey(item.key);
      setAskOpen(true);
    },
    onRename: () => {
      setMenuFor(null);
      setRenameTarget({ kind: 'notebook', id: item.key, title: item.title });
      setRenameValue(item.title);
    },
    onMove:
      folders.length > 0
        ? () => {
            setMenuFor(null);
            setMoveTarget(item);
            setMoveFolderId(item.folderId || '');
          }
        : undefined,
    onDelete: () => {
      setMenuFor(null);
      setDeleteTarget({ kind: 'notebook', id: item.key, title: item.title });
    },
  });

  const openCreateFolder = () => {
    setFolderName('');
    setCreateFolderOpen(true);
  };

  const commitCreateFolder = () => {
    const trimmed = folderName.trim();
    if (!trimmed) return;
    onCreateFolder?.(trimmed);
    setCreateFolderOpen(false);
    setFolderName('');
  };

  const commitRename = () => {
    if (!renameTarget) return;
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    if (renameTarget.kind === 'folder') {
      if (trimmed !== renameTarget.title) onRenameFolder?.(renameTarget.id, trimmed);
    } else if (trimmed !== renameTarget.title) {
      onRenameNotebook?.(renameTarget.id, trimmed);
    }
    setRenameTarget(null);
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === 'folder') onDeleteFolder?.(deleteTarget.id);
    else onDeleteNotebook?.(deleteTarget.id);
    setDeleteTarget(null);
  };

  const commitMove = () => {
    if (!moveTarget) return;
    onMoveNotebook?.(moveTarget.key, moveFolderId || null);
    setMoveTarget(null);
  };

  return (
    <section
      aria-labelledby="notes-home-title"
      className="h-full min-h-0 min-w-0 flex-1 overflow-y-auto bg-bg-main text-text-primary"
    >
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 md:px-10 md:py-10">
        <header>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 id="notes-home-title" className="text-3xl font-bold tracking-tight">
                Notes
              </h1>
              <p className="mt-1 text-sm text-text-secondary">{summary}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setMenuFor(null);
                    setFolderMenuFor(null);
                  }}
                  placeholder="Search notes…"
                  aria-label="Search notes"
                  className="h-9 w-full rounded-md border border-border-color bg-bg-surface pl-8 pr-3 text-sm text-text-primary outline-none placeholder:text-text-secondary/70 focus:border-primary"
                />
              </div>
              <button
                type="button"
                onClick={() => onNewNotebook?.()}
                className={BRAND_BUTTON}
              >
                <Plus size={15} aria-hidden="true" /> New note
              </button>
              <button
                type="button"
                onClick={() => {
                  setAskNoteKey(null);
                  setAskOpen(true);
                }}
                disabled={totalWords === 0}
                title="Ask across your notes (⌘J)"
                className={OUTLINE_BUTTON}
              >
                <Sparkles size={14} aria-hidden="true" /> Ask my notes
              </button>
            </div>
          </div>
        </header>

        {recent && (
          <ContinueWriting
            item={recent}
            folderName={folderNameFor(recent)}
            onOpen={() => onOpenNotebook?.(recent.key)}
          />
        )}

        <div className="mt-8 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-text-primary">
            {needle ? 'Search results' : 'Your notes'}
          </h2>
          <button type="button" onClick={openCreateFolder} className={OUTLINE_BUTTON}>
            <FolderPlus size={15} aria-hidden="true" /> New folder
          </button>
        </div>

        {needle ? (
          searchResults.length ? (
            <NoteList items={searchResults} rowProps={rowProps} />
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-border-color p-10 text-center">
              <p className="text-sm text-text-secondary">
                No notes match “{query}”.
              </p>
              <button
                type="button"
                onClick={() => setQuery('')}
                className={`${OUTLINE_BUTTON} mt-4`}
              >
                Clear search
              </button>
            </div>
          )
        ) : (
          <>
            <section className="mt-4" aria-labelledby="notes-general">
              <h2 id="notes-general" className="sr-only">
                General
              </h2>
              <NoteList items={general ? [general] : []} rowProps={rowProps} />
            </section>

            {folderGroups.map(({ folder, items: folderItems }) => (
              <FolderSection
                key={folder.id}
                folder={folder}
                items={folderItems}
                rowProps={rowProps}
                folderMenuOpen={folderMenuFor === folder.id}
                onToggleFolderMenu={() => {
                  setMenuFor(null);
                  setFolderMenuFor((current) =>
                    current === folder.id ? null : folder.id
                  );
                }}
                onNewNote={() => {
                  setFolderMenuFor(null);
                  onNewNotebook?.(folder.id);
                }}
                onRenameFolder={() => {
                  setFolderMenuFor(null);
                  setRenameTarget({
                    kind: 'folder',
                    id: folder.id,
                    title: folder.name,
                  });
                  setRenameValue(folder.name);
                }}
                onDeleteFolder={() => {
                  setFolderMenuFor(null);
                  setDeleteTarget({
                    kind: 'folder',
                    id: folder.id,
                    title: folder.name,
                    count: notebooks.filter(
                      (notebook) => notebook.folderId === folder.id
                    ).length,
                  });
                }}
              />
            ))}

            {unfiled.length > 0 && (
              <section className="mt-6" aria-labelledby="notes-unfiled">
                <GroupHeader
                  id="notes-unfiled"
                  kind="file"
                  title="Unfiled"
                  count={unfiled.length}
                />
                <NoteList items={unfiled} rowProps={rowProps} />
              </section>
            )}

            {notebooks.length === 0 && folders.length === 0 && (
              <div className="mt-6 rounded-xl border border-dashed border-border-color p-8 text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-bg-hover text-text-secondary">
                  <FolderPlus size={18} aria-hidden="true" />
                </div>
                <h2 className="mt-3 text-sm font-semibold text-text-primary">
                  Group notes by subject
                </h2>
                <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-text-secondary">
                  Create a folder for a class or project, then keep its notes
                  together. General stays as your scratchpad.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={openCreateFolder}
                    className={OUTLINE_BUTTON}
                  >
                    <FolderPlus size={15} aria-hidden="true" /> New folder
                  </button>
                  <button
                    type="button"
                    onClick={() => onNewNotebook?.()}
                    className={BRAND_BUTTON}
                  >
                    <Plus size={15} aria-hidden="true" /> New note
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        <p className="mt-10 text-xs text-text-secondary">
          Notes are yours. The assistant reads them only when you ask.
        </p>
      </div>

      {(menuFor || folderMenuFor) && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => {
            setMenuFor(null);
            setFolderMenuFor(null);
          }}
          className="fixed inset-0 z-10 cursor-default"
        />
      )}

      {createFolderOpen && (
        <ModalShell label="New folder" onClose={() => setCreateFolderOpen(false)}>
          <h2 className="text-sm font-semibold text-text-primary">New folder</h2>
          <p className="mt-1 text-xs text-text-secondary">
            Group notes for one class, project or subject.
          </p>
          <input
            autoFocus
            value={folderName}
            onChange={(event) => setFolderName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitCreateFolder();
              }
              if (event.key === 'Escape') setCreateFolderOpen(false);
            }}
            aria-label="Folder name"
            placeholder="e.g. CMPE 295B"
            className="mt-4 h-9 w-full rounded-md border border-border-color bg-bg-surface px-2 text-sm text-text-primary outline-none placeholder:text-text-secondary/70 focus:border-primary"
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateFolderOpen(false)}
              className={OUTLINE_BUTTON}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={commitCreateFolder}
              disabled={!folderName.trim()}
              className={BRAND_BUTTON}
            >
              Create
            </button>
          </div>
        </ModalShell>
      )}

      {renameTarget && (
        <ModalShell
          label={renameTarget.kind === 'folder' ? 'Rename folder' : 'Rename note'}
          onClose={() => setRenameTarget(null)}
        >
          <h2 className="text-sm font-semibold text-text-primary">
            {renameTarget.kind === 'folder' ? 'Rename folder' : 'Rename note'}
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            {renameTarget.kind === 'folder'
              ? 'This changes the folder name only.'
              : 'The new name appears everywhere this note does.'}
          </p>
          <input
            autoFocus
            value={renameValue}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setRenameValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitRename();
              }
              if (event.key === 'Escape') setRenameTarget(null);
            }}
            aria-label={renameTarget.kind === 'folder' ? 'Folder name' : 'Note name'}
            className="mt-4 h-9 w-full rounded-md border border-border-color bg-bg-surface px-2 text-sm text-text-primary outline-none focus:border-primary"
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRenameTarget(null)}
              className={OUTLINE_BUTTON}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={commitRename}
              disabled={!renameValue.trim()}
              className={BRAND_BUTTON}
            >
              Save
            </button>
          </div>
        </ModalShell>
      )}

      {deleteTarget && (
        <ModalShell label="Delete" onClose={() => setDeleteTarget(null)}>
          <h2 className="text-sm font-semibold text-text-primary">
            Delete “{deleteTarget.title}”?
          </h2>
          <p className="mt-1 text-xs leading-5 text-text-secondary">
            {deleteTarget.kind === 'folder'
              ? deleteTarget.count
                ? `The folder is removed and its ${deleteTarget.count} ${
                    deleteTarget.count === 1 ? 'note moves' : 'notes move'
                  } to Unfiled. Nothing is deleted.`
                : 'The folder is removed. No notes are affected.'
              : 'This note is stored in this browser. Deleting it removes its text for good.'}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className={OUTLINE_BUTTON}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              className="inline-flex h-9 items-center justify-center rounded-md bg-danger px-3 text-xs font-medium text-white transition-opacity hover:opacity-90"
            >
              {deleteTarget.kind === 'folder' ? 'Delete folder' : 'Delete note'}
            </button>
          </div>
        </ModalShell>
      )}

      {moveTarget && (
        <ModalShell label="Move note" onClose={() => setMoveTarget(null)}>
          <h2 className="text-sm font-semibold text-text-primary">
            Move “{moveTarget.title}”
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            Choose a folder for this note.
          </p>

          <div className="mt-4 space-y-1">
            <button
              type="button"
              onClick={() => setMoveFolderId('')}
              aria-pressed={moveFolderId === ''}
              className={`flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                moveFolderId === ''
                  ? 'border-primary bg-primary-soft text-text-primary'
                  : 'border-border-color text-text-primary hover:bg-bg-hover'
              }`}
            >
              <FileText size={15} className="shrink-0 text-text-secondary" aria-hidden="true" />
              <span className="flex-1 truncate">Unfiled</span>
              {moveFolderId === '' && <Check size={15} className="shrink-0" />}
            </button>
            {folders.map((folder) => (
              <button
                key={folder.id}
                type="button"
                onClick={() => setMoveFolderId(folder.id)}
                aria-pressed={moveFolderId === folder.id}
                className={`flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                  moveFolderId === folder.id
                    ? 'border-primary bg-primary-soft text-text-primary'
                    : 'border-border-color text-text-primary hover:bg-bg-hover'
                }`}
              >
                <Folder size={15} className="shrink-0 text-text-secondary" aria-hidden="true" />
                <span className="flex-1 truncate">{folder.name}</span>
                {moveFolderId === folder.id && (
                  <Check size={15} className="shrink-0" />
                )}
              </button>
            ))}
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMoveTarget(null)}
              className={OUTLINE_BUTTON}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={commitMove}
              disabled={(moveTarget.folderId || '') === moveFolderId}
              className={BRAND_BUTTON}
            >
              Move
            </button>
          </div>
        </ModalShell>
      )}

      {askOpen && (
        <NotesAskPanel
          key={askNoteKey || 'all'}
          note={askNote}
          allNotes={allCandidates}
          initialScope={askNote ? 'note' : 'all'}
          audience={audience}
          onClose={() => setAskOpen(false)}
          onOpenNote={(key) => {
            setAskOpen(false);
            onOpenNotebook?.(key);
          }}
          onContinueInChat={(question) => {
            setAskOpen(false);
            onAskAll?.(question);
          }}
        />
      )}
    </section>
  );
}
