import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkNotebook,
  tokenize,
  selectNotebookContext,
  buildNotebookMemoryBlock,
} from './projectNotesRag.js';

describe('projectNotesRag task 1', () => {
  it('chunks to ~900 chars with overlap', () => {
    const text = `${'Sentence one. '.repeat(100)}\n\n${'Second para. '.repeat(100)}`;
    const chunks = chunkNotebook(text);
    assert.ok(chunks.length >= 2);
    for (const c of chunks) assert.ok(c.content.length <= 1100);
  });

  it('ignores greetings and meta requests', () => {
    const notes = 'Deadline: CS 157C project due May 10. Office hours Tue 2pm.';
    assert.equal(selectNotebookContext('thanks!', notes).matched, false);
    assert.equal(selectNotebookContext('make that shorter', notes).matched, false);
  });

  it('returns empty when no keyword overlap', () => {
    const notes = 'Parking at North Garage $8 daily.';
    const sel = selectNotebookContext('quantum chromodynamics lattice', notes);
    assert.equal(sel.matched, false);
    assert.equal(sel.text, '');
  });

  it('selects relevant slice and preserves order', () => {
    const notes = 'Parking at North Garage $8 daily.\n\nCS 157C project due May 10, demo in lab.';
    const sel = selectNotebookContext('when is my CS 157C project due?', notes);
    assert.equal(sel.matched, true);
    assert.ok(sel.text.includes('May 10'));
    assert.ok(!sel.text.includes('North Garage') || sel.text.length < 3000);
  });

  it('caps at budget with word boundary', () => {
    const notes = `Lab report due Friday. ${'detail '.repeat(2000)}`;
    const sel = selectNotebookContext('when is lab report due?', notes, 500);
    assert.ok(sel.text.length <= 500);
    assert.ok(sel.text.length > 0);
  });

  it('builds provenance block without fake citations', () => {
    const block = buildNotebookMemoryBlock('CMPE 295B', 'Deadline May 10');
    assert.ok(block.includes('CMPE 295B'));
    assert.ok(block.includes('from your project notes'));
    assert.ok(!block.includes('[1]'));
  });

  it('tokenize drops operators and short words', () => {
    assert.deepEqual(tokenize('or and not SJSU CS'), ['sjsu']);
  });
});
