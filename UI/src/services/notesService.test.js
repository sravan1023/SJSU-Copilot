import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guestNotes, clearGuestNotes, supabaseNotes } from './notesService.js';

test('guest notes keep what is written until cleared', async () => {
  clearGuestNotes();
  const store = guestNotes();
  const folder = await store.createFolder('  CS 147  ');
  const note = await store.createNote({ title: '', folderId: folder.id });
  assert.equal(folder.name, 'CS 147');
  assert.equal(note.title, 'Untitled');
  await store.updateNote(note.id, { markdown: 'cache misses' });
  await store.saveGeneralNote('scratch');

  const loaded = await guestNotes().loadNotes();
  assert.equal(loaded.general, 'scratch');
  assert.equal(loaded.notebooks[0].markdown, 'cache misses');

  clearGuestNotes();
  assert.deepEqual(await store.loadNotes(), { general: '', notebooks: [], folders: [] });
});

test('deleting a guest folder keeps its notes and their edit time', async () => {
  clearGuestNotes();
  const store = guestNotes();
  const folder = await store.createFolder('f');
  const note = await store.createNote({ folderId: folder.id });
  await store.deleteFolder(folder.id);
  const [kept] = (await store.loadNotes()).notebooks;
  assert.equal(kept.folderId, null);
  assert.equal(kept.updatedAt, note.updatedAt);
});

test('callers cannot change guest notes through returned objects', async () => {
  clearGuestNotes();
  const store = guestNotes();
  const note = await store.createNote({ title: 'a' });
  note.title = 'changed outside';
  assert.equal((await store.loadNotes()).notebooks[0].title, 'a');
  await assert.rejects(store.updateNote('missing', { title: 'x' }), /no longer exists/);
});

test('account writes run in order, and a failure does not block the next', async () => {
  const log = [];
  let calls = 0;
  const client = {
    from: () => ({
      delete: () => ({
        eq: async (_, id) => {
          const call = ++calls;
          log.push(`start ${id}`);
          await new Promise((resolve) => setTimeout(resolve, call === 1 ? 30 : 0));
          log.push(`end ${id}`);
          return { error: call === 1 ? new Error('offline') : null };
        },
      }),
    }),
  };
  const store = supabaseNotes(client, 'user');
  const first = store.deleteNote('a');
  const second = store.deleteNote('b');
  await assert.rejects(first, /offline/);
  await second;
  assert.deepEqual(log, ['start a', 'end a', 'start b', 'end b']);
});

test('old browser notes are deleted once, with their preferences', async () => {
  const items = new Map([
    ['copilot-notebooks-v1', '[]'],
    ['copilot-general-notes-v1', 'old'],
    ['copilot-notebook-meta-v1', '{}'],
    ['copilot-theme', 'dark'],
  ]);
  globalThis.localStorage = {
    getItem: (key) => items.get(key) ?? null,
    removeItem: (key) => items.delete(key),
  };
  const { deleteLegacyNotes } = await import('./notebookStore.js');
  deleteLegacyNotes();
  assert.deepEqual([...items.keys()], ['copilot-theme']);

  // Preferences written for the new notes survive the next call.
  items.set('copilot-notebook-meta-v1', '{"id":1}');
  deleteLegacyNotes();
  assert.ok(items.has('copilot-notebook-meta-v1'));
  delete globalThis.localStorage;
});
