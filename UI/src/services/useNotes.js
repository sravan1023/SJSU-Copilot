/**
 * The notes pages' state, backed by whichever store the principal has.
 *
 * `status` is 'loading', 'ready' or 'error'. Pages must not offer editing until
 * it is 'ready': an editor opened on notes that failed to load is empty, and
 * saving it would overwrite the real ones.
 *
 * Edits show immediately and are then written. A failed write is reported, and
 * for everything but typing the list is re-read so it matches what is stored.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GENERAL_KEY, deleteLegacyNotes, forgetNotePrefs, touchNotebookMeta,
} from './notebookStore';

const EMPTY = { status: 'loading', general: '', notebooks: [], folders: [] };

// One load of the sample pack per store, however many reads ask for it at once.
const seeded = new WeakMap();

async function read(store) {
  let notes = await store.loadNotes();
  // Dev only, and only for guests, whose notes never leave the tab: a sample
  // pack for trying the notes answers in chat.
  if (import.meta.env.DEV && !store.capabilities.savedNotes
      && !notes.general && !notes.notebooks.length && !notes.folders.length) {
    if (!seeded.has(store)) {
      seeded.set(store, import('./sampleNotes').then((m) => m.loadSampleNotes(store)));
    }
    await seeded.get(store);
    notes = await store.loadNotes();
  }
  return { status: 'ready', ...notes, folders: [...notes.folders].reverse() };
}

export function useNotes(store, reportError) {
  // `owner` is the store the data came from. Another principal's notes are
  // never returned, not even for the render before the effect below runs.
  const [data, setData] = useState({ ...EMPTY, owner: null });
  const view = data.owner === store ? data : EMPTY;
  const [wrote, setWrote] = useState(null);
  const creating = useRef(false);
  const latest = useRef(store);

  const change = useCallback((fn) => {
    setData((prev) => (prev.owner === store ? { ...prev, ...fn(prev) } : prev));
  }, [store]);

  // Resolves to the state to show, or null if another principal has taken over.
  const load = useCallback(async () => {
    try {
      const next = await read(store);
      if (latest.current !== store) return null;
      // Only once the new storage has answered, so notes are never removed
      // while there is nowhere to keep their replacements. In dev that means
      // a signed-in account.
      if (store.capabilities.savedNotes || import.meta.env.PROD) deleteLegacyNotes();
      return () => ({ ...next, owner: store });
    } catch (err) {
      console.warn('Notes failed to load:', err?.message || err);
      if (latest.current !== store) return null;
      // A failed re-read after a write keeps what is already showing.
      return (prev) => (prev.owner === store && prev.status === 'ready'
        ? prev
        : { ...EMPTY, status: 'error', owner: store });
    }
  }, [store]);

  const reload = useCallback(
    () => load().then((update) => { if (update) setData(update); }),
    [load],
  );

  useEffect(() => {
    latest.current = store;
    if (!store) return;
    load().then((update) => { if (update) setData(update); });
  }, [store, load]);

  // A guest's notes end with the tab, so ask before closing one they wrote in.
  const warnOnLeave = wrote === store && !store?.capabilities.savedNotes
    && Boolean(view.general.trim() || view.notebooks.length || view.folders.length);
  useEffect(() => {
    if (!warnOnLeave) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [warnOnLeave]);

  /** Run a write; on failure say so and re-read. Resolves to undefined then. */
  const attempt = useCallback(async (message, write) => {
    setWrote(store);
    try {
      return await write();
    } catch (err) {
      reportError(message, err);
      await reload();
      return undefined;
    }
  }, [store, reportError, reload]);

  // Typing is different: the editor shows "Not saved" and tries again on the
  // next change, so the text stays on screen and the error is passed on.
  const keep = async (write) => {
    setWrote(store);
    try {
      return await write();
    } catch (err) {
      reportError("Couldn't save that note.", err);
      throw err;
    }
  };

  const patchNote = (id, patch) => change((prev) => ({
    notebooks: prev.notebooks.map((note) => (note.id === id ? { ...note, ...patch } : note)),
  }));

  return {
    status: view.status,
    generalNotes: view.general,
    notebooks: view.notebooks,
    folders: view.folders,
    reload: () => {
      change(() => ({ status: 'loading' }));
      return reload();
    },

    saveGeneral: async (markdown) => {
      change(() => ({ general: markdown || '' }));
      await keep(() => store.saveGeneralNote(markdown));
      touchNotebookMeta(GENERAL_KEY, 'edited');
    },

    saveNotebook: async (id, markdown) => {
      patchNote(id, { markdown: markdown || '', updatedAt: new Date().toISOString() });
      await keep(() => store.updateNote(id, { markdown: markdown || '' }));
      touchNotebookMeta(id, 'edited');
    },

    /** Resolves to the new note, or undefined if it could not be created. */
    createNotebook: async (folderId) => {
      if (creating.current) return undefined; // a double click makes one note
      creating.current = true;
      const note = await attempt("Couldn't create the note.", () =>
        store.createNote({ title: 'Untitled', folderId: folderId || null }));
      creating.current = false;
      if (note) change((prev) => ({ notebooks: [note, ...prev.notebooks] }));
      return note;
    },

    renameNotebook: (id, title) => {
      patchNote(id, { title, updatedAt: new Date().toISOString() });
      touchNotebookMeta(id, 'edited');
      return attempt("Couldn't rename the note.", () => store.updateNote(id, { title }));
    },

    moveNotebook: (id, folderId) => {
      patchNote(id, { folderId: folderId || null });
      return attempt("Couldn't move the note.", () => store.updateNote(id, { folderId: folderId || null }));
    },

    deleteNotebook: (id) => {
      change((prev) => ({ notebooks: prev.notebooks.filter((note) => note.id !== id) }));
      forgetNotePrefs(id);
      return attempt("Couldn't delete the note.", () => store.deleteNote(id));
    },

    createFolder: async (name) => {
      const folder = await attempt("Couldn't create the folder.", () => store.createFolder(name));
      if (folder) change((prev) => ({ folders: [folder, ...prev.folders] }));
    },

    renameFolder: (id, name) => {
      change((prev) => ({
        folders: prev.folders.map((folder) => (folder.id === id ? { ...folder, name } : folder)),
      }));
      return attempt("Couldn't rename the folder.", () => store.renameFolder(id, name));
    },

    deleteFolder: (id) => {
      change((prev) => ({
        folders: prev.folders.filter((folder) => folder.id !== id),
        notebooks: prev.notebooks.map((note) => (note.folderId === id ? { ...note, folderId: null } : note)),
      }));
      return attempt("Couldn't delete the folder.", () => store.deleteFolder(id));
    },
  };
}
