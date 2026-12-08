/**
 * Where notes and note folders live. Two implementations of one surface, picked
 * by `createPersistence`:
 *
 *   supabaseNotes  the signed-in account's rows (`notes`, `note_folders`)
 *   guestNotes     memory only; gone on refresh or when the tab closes
 *
 * Both speak the shape the notes pages already use:
 *   note    {id, title, markdown, folderId, createdAt, updatedAt}
 *   folder  {id, name, createdAt}
 * The General scratchpad is a plain markdown string.
 *
 * The Supabase client is passed in, so this file imports nothing that needs
 * Vite and `node --test` can load it.
 */

const NOTE_COLUMNS = 'id, folder_id, title, body, is_general, created_at, updated_at';
const FOLDER_COLUMNS = 'id, name, created_at';
/** PostgREST caps a response at this many rows. */
const PAGE_SIZE = 1000;

/** Fit a name to its column: not blank, at most `max` characters. */
function clean(value, max, fallback) {
  return Array.from((value || '').trim()).slice(0, max).join('') || fallback;
}

const cleanTitle = (title) => clean(title, 200, 'Untitled');
const cleanFolderName = (name) => clean(name, 120, 'Untitled folder');

const toNote = (row) => ({
  id: row.id,
  title: row.title,
  markdown: row.body,
  folderId: row.folder_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toFolder = (row) => ({ id: row.id, name: row.name, createdAt: row.created_at });

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

// ── Signed in ────────────────────────────────────────────────────────────────

// Writes run one at a time, in the order they were made. Two autosaves of one
// note could otherwise arrive out of order and leave the older text stored.
let writes = Promise.resolve();

function queued(write) {
  const result = writes.then(write);
  writes = result.catch(() => {});
  return result;
}

/**
 * `userId` goes on every insert and on the General lookup. A write still queued
 * when someone else signs in is then refused by RLS instead of landing in the
 * new account.
 */
export function supabaseNotes(client, userId) {
  const fetchAll = async (table, columns) => {
    const rows = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const page = unwrap(await client.from(table).select(columns)
        .order('created_at').order('id').range(from, from + PAGE_SIZE - 1));
      rows.push(...page);
      if (page.length < PAGE_SIZE) return rows;
    }
  };

  const updateGeneral = async (body) => unwrap(await client.from('notes')
    .update({ body }).eq('user_id', userId).eq('is_general', true).select('id'));

  return {
    /** Resolves once every write made so far has finished, well or badly. */
    flushNotes: () => writes,

    loadNotes: async () => {
      await writes;
      const [notes, folders] = await Promise.all([
        fetchAll('notes', NOTE_COLUMNS),
        fetchAll('note_folders', FOLDER_COLUMNS),
      ]);
      return {
        general: notes.find((row) => row.is_general)?.body ?? '',
        notebooks: notes.filter((row) => !row.is_general).map(toNote),
        folders: folders.map(toFolder),
      };
    },

    saveGeneralNote: (markdown) => queued(async () => {
      const body = markdown || '';
      if ((await updateGeneral(body)).length) return;
      const { error } = await client.from('notes')
        .insert({ user_id: userId, title: 'General', body, is_general: true });
      // Another tab created it between the two statements.
      if (error?.code === '23505') await updateGeneral(body);
      else if (error) throw error;
    }),

    createNote: ({ title, markdown = '', folderId = null } = {}) => queued(async () =>
      toNote(unwrap(await client.from('notes')
        .insert({ user_id: userId, title: cleanTitle(title), body: markdown, folder_id: folderId })
        .select(NOTE_COLUMNS).single()))),

    // `single()` makes a write that matched no row an error, so a note deleted
    // elsewhere reports "not saved" and not success.
    updateNote: (id, { title, markdown, folderId }) => queued(async () => {
      const patch = {};
      if (title !== undefined) patch.title = cleanTitle(title);
      if (markdown !== undefined) patch.body = markdown;
      if (folderId !== undefined) patch.folder_id = folderId;
      return toNote(unwrap(await client.from('notes')
        .update(patch).eq('id', id).select(NOTE_COLUMNS).single()));
    }),

    deleteNote: (id) => queued(async () => {
      unwrap(await client.from('notes').delete().eq('id', id));
    }),

    createFolder: (name) => queued(async () =>
      toFolder(unwrap(await client.from('note_folders')
        .insert({ user_id: userId, name: cleanFolderName(name) })
        .select(FOLDER_COLUMNS).single()))),

    renameFolder: (id, name) => queued(async () =>
      toFolder(unwrap(await client.from('note_folders')
        .update({ name: cleanFolderName(name) }).eq('id', id)
        .select(FOLDER_COLUMNS).single()))),

    // The database unfiles the folder's notes and keeps them.
    deleteFolder: (id) => queued(async () => {
      unwrap(await client.from('note_folders').delete().eq('id', id));
    }),
  };
}

// ── Guest ────────────────────────────────────────────────────────────────────

const guest = { general: '', notebooks: new Map(), folders: new Map(), seq: 0 };

/** Called on sign-out and when a guest session ends. */
export function clearGuestNotes() {
  guest.general = '';
  guest.notebooks.clear();
  guest.folders.clear();
}

const guestId = (prefix) => `guest-${prefix}-${++guest.seq}`;

function existing(map, id, what) {
  const row = map.get(id);
  if (!row) throw new Error(`That ${what} no longer exists.`);
  return row;
}

export function guestNotes() {
  return {
    flushNotes: async () => {},

    loadNotes: async () => ({
      general: guest.general,
      notebooks: [...guest.notebooks.values()].map((note) => ({ ...note })),
      folders: [...guest.folders.values()].map((folder) => ({ ...folder })),
    }),

    saveGeneralNote: async (markdown) => {
      guest.general = markdown || '';
    },

    createNote: async ({ title, markdown = '', folderId = null } = {}) => {
      const now = new Date().toISOString();
      const note = {
        id: guestId('note'), title: cleanTitle(title), markdown, folderId,
        createdAt: now, updatedAt: now,
      };
      guest.notebooks.set(note.id, note);
      return { ...note };
    },

    updateNote: async (id, { title, markdown, folderId }) => {
      const note = existing(guest.notebooks, id, 'note');
      if (title !== undefined) note.title = cleanTitle(title);
      if (markdown !== undefined) note.markdown = markdown;
      if (folderId !== undefined) note.folderId = folderId;
      // As in the database, only writing counts as an edit.
      if (title !== undefined || markdown !== undefined) note.updatedAt = new Date().toISOString();
      return { ...note };
    },

    deleteNote: async (id) => {
      guest.notebooks.delete(id);
    },

    createFolder: async (name) => {
      const folder = { id: guestId('folder'), name: cleanFolderName(name), createdAt: new Date().toISOString() };
      guest.folders.set(folder.id, folder);
      return { ...folder };
    },

    renameFolder: async (id, name) => {
      const folder = existing(guest.folders, id, 'folder');
      folder.name = cleanFolderName(name);
      return { ...folder };
    },

    deleteFolder: async (id) => {
      guest.folders.delete(id);
      for (const note of guest.notebooks.values()) {
        if (note.folderId === id) note.folderId = null;
      }
    },
  };
}
