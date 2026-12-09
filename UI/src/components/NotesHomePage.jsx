import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  FileDown,
  FileText,
  Folder,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  GENERAL_KEY,
  META_STORE_KEY,
  loadStore,
  plainText,
  preview,
  relativeTime,
  searchSnippet,
} from '../services/notebookStore';
import NotesAskPanel from './NotesAskPanel';
import NoteExportStatus from './NoteExportStatus';
import { useNoteExport } from '../services/useNoteExport';

const OUTLINE_BUTTON =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-border-color bg-bg-surface px-3 text-sm font-medium text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary';

const BRAND_BUTTON =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-brand px-3 text-sm font-medium text-on-brand hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40';

const GHOST_BUTTON =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';

const MENU_ITEM =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-text-primary transition-colors hover:bg-bg-hover';

function itemTime(item) {
  return Date.parse(item.updatedAt) || 0;
}

function NoteRow({
  item,
  folderName,
  query,
  menuOpen,
  onOpen,
  onToggleMenu,
  onAsk,
  onRename,
  onMove,
  onExport,
  onDelete,
}) {
  const isGeneral = item.kind === 'general';
  const Icon = isGeneral ? Pin : FileText;
  const needle = query.trim().toLowerCase();
  const bodyMatches = needle && plainText(item.text).toLowerCase().includes(needle);
  const body = bodyMatches ? searchSnippet(item.text, query) : preview(item.text, 140);

  return (
    <li className="group relative flex items-center gap-2 border-b border-border-color hover:bg-bg-hover/60 sm:gap-3">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${item.title}`}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-sm py-3 pl-1 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      >
        <Icon size={16} className={`mt-0.5 shrink-0 ${isGeneral ? 'text-primary' : 'text-text-secondary'}`} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-sm font-semibold text-text-primary">{item.title}</span>
            {isGeneral && <span className="shrink-0 text-xs text-text-secondary">Scratchpad</span>}
          </span>
          <span className="mt-1 block truncate text-xs text-text-secondary">
            {folderName && <span className="font-medium text-text-secondary">{folderName}{body && ' · '}</span>}
            {body || (isGeneral ? 'Quick notes and drafts' : !folderName && 'Empty note')}
          </span>
        </span>
      </button>

      <div className="hidden w-20 shrink-0 text-right text-xs text-text-secondary sm:block">
        {item.updatedAt && <time dateTime={item.updatedAt}>{relativeTime(item.updatedAt)}</time>}
      </div>

      {isGeneral ? <div aria-hidden="true" className="hidden w-8 sm:block" /> : (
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
              <button type="button" onClick={() => onExport('pdf')} className={MENU_ITEM}>
                <FileDown size={14} aria-hidden="true" /> Export as PDF
              </button>
              <button type="button" onClick={() => onExport('markdown')} className={MENU_ITEM}>
                <FileText size={14} aria-hidden="true" /> Export as Markdown
              </button>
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

function FolderRow({
  folder,
  selected,
  onSelect,
  folderMenuOpen,
  onToggleFolderMenu,
  onNewNote,
  onRenameFolder,
  onDeleteFolder,
}) {
  return (
    <li className="flex items-center justify-between gap-2 border-b border-border-color last:border-b-0">
      <button type="button" aria-pressed={selected} onClick={onSelect}
        className={`flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-sm px-1 text-left text-sm focus-visible:outline-2 focus-visible:outline-primary ${selected ? 'font-semibold text-primary' : 'text-text-primary hover:bg-bg-hover'}`}>
        <Folder size={15} className="shrink-0" aria-hidden="true" />
        <span className="truncate">{folder.name}</span>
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
    </li>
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
  saved = true,
}) {
  const [meta] = useState(() => loadStore(META_STORE_KEY));
  const [query, setQuery] = useState('');
  const [menuFor, setMenuFor] = useState(null);
  const [folderMenuFor, setFolderMenuFor] = useState(null);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [selectedFolderId, setSelectedFolderId] = useState(null);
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
  const exporter = useNoteExport();
  const foldersRef = useRef(null);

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

  const [general] = items;
  const activeFolder = folderById.get(selectedFolderId);

  const sortedNotebooks = useMemo(
    () =>
      items
        .filter((item) => item.kind === 'notebook')
        .sort((a, b) => itemTime(b) - itemTime(a)),
    [items]
  );

  const allCandidates = useMemo(() => {
    const list = [];
    if (plainText(generalNotes).trim()) {
      list.push({
        key: GENERAL_KEY,
        label: 'General',
        shortLabel: 'General',
        text: generalNotes,
      });
    }
    for (const item of sortedNotebooks) {
      if (!plainText(item.text).trim()) continue;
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

  const hasWrittenNotes = allCandidates.length > 0;
  const needle = query.trim().toLowerCase();

  const visibleNotes = useMemo(() => {
    const list = activeFolder
      ? sortedNotebooks.filter((item) => item.folderId === activeFolder.id)
      : [general, ...sortedNotebooks];
    if (!needle) return list;
    return list.filter((item) => (
      item.title.toLowerCase().includes(needle) ||
      plainText(item.text).toLowerCase().includes(needle) ||
      folderById.get(item.folderId)?.name.toLowerCase().includes(needle)
    ));
  }, [activeFolder, folderById, general, needle, sortedNotebooks]);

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
        if (hasWrittenNotes) {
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
  }, [query, hasWrittenNotes]);

  const folderNameFor = (item) =>
    item.folderId ? folderById.get(item.folderId)?.name || '' : '';

  const rowProps = (item) => ({
    item,
    folderName: activeFolder ? '' : folderNameFor(item),
    query,
    menuOpen: menuFor === item.key,
    onOpen: () => {
      setMenuFor(null);
      onOpenNotebook?.(item.key);
    },
    onToggleMenu: () => {
      setFolderMenuFor(null);
      setMenuFor((current) => (current === item.key ? null : item.key));
    },
    onAsk: plainText(item.text).trim() ? () => {
      setMenuFor(null);
      setAskNoteKey(item.key);
      setAskOpen(true);
    } : undefined,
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
    onExport: (format) => {
      setMenuFor(null);
      const note = exportable(item);
      if (format === 'pdf') exporter.pdf([note], note.title);
      else exporter.markdown(note);
    },
    onDelete: () => {
      setMenuFor(null);
      setDeleteTarget({ kind: 'notebook', id: item.key, title: item.title });
    },
  });

  const exportable = (item) => ({
    title: item.title,
    folder: folderNameFor(item),
    updatedAt: item.kind === 'general' ? null : item.updatedAt,
    markdown: item.text,
  });

  // General first, then the newest notes; empty ones are left out.
  const exportAll = () => {
    const written = [general, ...sortedNotebooks].filter((item) => plainText(item.text).trim());
    exporter.pdf(written.map(exportable), 'Notes');
  };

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
      <div className="mx-auto w-full max-w-3xl px-4 pb-10 pt-6 sm:px-8 sm:pt-9">
        <header className="flex items-center justify-between gap-3">
          <div>
            <h1 id="notes-home-title" className="font-display text-3xl font-semibold tracking-tight">Notes</h1>
            {!saved && (
              <p className="mt-1 text-xs text-text-secondary">
                Guest notes disappear when you close or refresh this tab. Export to keep them.
              </p>
            )}
          </div>
          <button type="button" onClick={() => onNewNotebook?.(activeFolder?.id)} className={BRAND_BUTTON}>
            <Plus size={16} aria-hidden="true" /> New note
          </button>
        </header>

        <div className="mt-5 flex flex-col gap-2 sm:mt-6 sm:flex-row sm:items-center sm:gap-3">
          <div className="relative min-w-0 flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-3 text-text-secondary" aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setMenuFor(null);
                setFolderMenuFor(null);
              }}
              placeholder={activeFolder ? 'Search this folder…' : 'Search notes…'}
              aria-label="Search notes"
              className="h-10 w-full rounded-md border border-border-color bg-bg-surface pl-9 pr-3 text-sm text-text-primary placeholder:text-text-secondary focus-visible:outline-2 focus-visible:outline-primary"
            />
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <button ref={foldersRef} type="button" aria-expanded={foldersOpen} aria-controls="notes-home-folders"
              onClick={() => {
                setFoldersOpen(!foldersOpen);
                setMenuFor(null);
                setFolderMenuFor(null);
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-1 text-sm font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary">
              <Folder size={15} aria-hidden="true" /> Folders
              <ChevronDown size={13} aria-hidden="true" className={foldersOpen ? 'rotate-180' : undefined} />
            </button>
            {hasWrittenNotes && (
              <button type="button" onClick={() => { setAskNoteKey(null); setAskOpen(true); }}
                className="rounded-md px-1 py-2 text-sm font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary">
                Ask all notes
              </button>
            )}
            {hasWrittenNotes && (
              <button type="button" onClick={exportAll}
                className="inline-flex items-center gap-1.5 rounded-md px-1 py-2 text-sm font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary">
                <FileDown size={15} aria-hidden="true" /> Export all
              </button>
            )}
          </div>
        </div>

        <section id="notes-home-folders" aria-label="Folders" hidden={!foldersOpen}
          className="mt-3 rounded-md border border-border-color bg-bg-surface px-3 py-1">
          {folders.length > 0 && (
            <ul className="border-b border-border-color">
              {folders.map((folder) => (
                <FolderRow
                  key={folder.id}
                  folder={folder}
                  selected={activeFolder?.id === folder.id}
                  onSelect={() => {
                    setSelectedFolderId(folder.id);
                    setFolderMenuFor(null);
                    setFoldersOpen(false);
                    foldersRef.current?.focus();
                  }}
                  folderMenuOpen={folderMenuFor === folder.id}
                  onToggleFolderMenu={() => {
                    setMenuFor(null);
                    setFolderMenuFor((current) => current === folder.id ? null : folder.id);
                  }}
                  onNewNote={() => {
                    setFolderMenuFor(null);
                    onNewNotebook?.(folder.id);
                  }}
                  onRenameFolder={() => {
                    setFolderMenuFor(null);
                    setRenameTarget({ kind: 'folder', id: folder.id, title: folder.name });
                    setRenameValue(folder.name);
                  }}
                  onDeleteFolder={() => {
                    setFolderMenuFor(null);
                    setDeleteTarget({
                      kind: 'folder',
                      id: folder.id,
                      title: folder.name,
                      count: notebooks.filter((notebook) => notebook.folderId === folder.id).length,
                    });
                  }}
                />
              ))}
            </ul>
          )}
          <button type="button" onClick={openCreateFolder}
            className="inline-flex min-h-10 items-center gap-2 rounded-sm px-1 text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">
            <FolderPlus size={15} aria-hidden="true" /> New folder
          </button>
        </section>

        {activeFolder && (
          <div className="mt-4 inline-flex max-w-full items-center gap-2 rounded-md bg-bg-hover pl-2.5 text-sm text-text-primary">
            <Folder size={14} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{activeFolder.name}</span>
            <button type="button" aria-label={`Clear ${activeFolder.name} folder filter`} className={GHOST_BUTTON}
              onClick={() => { setSelectedFolderId(null); setMenuFor(null); foldersRef.current?.focus(); }}>
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        )}

        <section aria-label={activeFolder ? `Notes in ${activeFolder.name}` : 'Notes list'} className="mt-4 border-t border-border-color">
          {visibleNotes.length > 0 ? (
            <ul>
              {visibleNotes.map((item) => <NoteRow key={item.key} {...rowProps(item)} />)}
            </ul>
          ) : (
            <p className="py-5 text-sm text-text-secondary" role="status">
              {needle ? 'No matching notes.' : 'No notes in this folder yet.'}
            </p>
          )}
        </section>

        <p className="mt-10 text-xs text-text-secondary">
          Notes are yours. Student Support reads them only when you ask.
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
                  } back to the main list.`
                : 'This will remove the empty folder.'
              : 'Deleting this note removes its text for good.'}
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
              <span className="flex-1 truncate">No folder</span>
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

      <NoteExportStatus status={exporter.status} />
    </section>
  );
}
