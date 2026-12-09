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

test('note blocks become plain data for the PDF template', async () => {
  const { blocksToNodes } = await import('./noteExport.js');
  const text = (value, styles = {}) => ({ type: 'text', text: value, styles });
  const nodes = blocksToNodes([
    { type: 'heading', props: { level: 9 }, content: [text('#set page(width: 1pt)')], children: [] },
    { type: 'paragraph', content: [text('bold', { bold: true }), { type: 'link', href: 'javascript:alert(1)', content: [text('bad')] },
      { type: 'link', href: 'https://sjsu.edu', content: [text('good')] }], children: [] },
    { type: 'bulletListItem', content: [text('a')], children: [{ type: 'bulletListItem', content: [text('a.1')], children: [] }] },
    { type: 'bulletListItem', content: [text('b')], children: [] },
    { type: 'checkListItem', props: { checked: true }, content: [text('done')], children: [] },
    { type: 'image', props: { url: 'x' }, content: undefined, children: [] },
    { type: 'paragraph', content: [], children: [] },
    { type: 'table', content: { type: 'tableContent', headerRows: 1, rows: [{ cells: [[text('h1')], [text('h2')]] }, { cells: [{ type: 'tableCell', content: [text('c')] }] }] }, children: [] },
    { type: 'codeBlock', content: [text('x = "#"')], children: [] },
  ]);
  assert.deepEqual(nodes.map((node) => node.kind), ['heading', 'paragraph', 'list', 'list', 'table', 'code']);
  assert.equal(nodes[0].level, 6);
  assert.equal(nodes[0].runs[0].text, '#set page(width: 1pt)');
  assert.deepEqual(nodes[1].runs.map((part) => [part.text, part.bold, part.link]),
    [['bold', true, ''], ['bad', false, ''], ['good', false, 'https://sjsu.edu']]);
  assert.equal(nodes[2].items.length, 2);
  assert.equal(nodes[2].items[0].children[0].items[0].runs[0].text, 'a.1');
  assert.equal(nodes[3].style, 'check');
  assert.equal(nodes[3].items[0].checked, true);
  assert.deepEqual(nodes[4].rows[1], [[{ text: 'c', bold: false, italic: false, underline: false, strike: false, code: false, link: '' }], []]);
  assert.equal(nodes[5].text, 'x = "#"');
});

test('export file names and Markdown files', async () => {
  const { fileName, markdownFile } = await import('./noteExport.js');
  assert.equal(fileName('CS 147: Cache / misses?'), 'CS 147 Cache misses');
  assert.equal(fileName('  ...  '), 'note');
  assert.equal(fileName('a'.repeat(100)).length, 80);
  assert.equal(markdownFile({ title: 'Lecture', markdown: '* one\n' }), '# Lecture\n\n* one\n');
  assert.equal(markdownFile({ title: '', markdown: '' }), '# Untitled\n');
});
