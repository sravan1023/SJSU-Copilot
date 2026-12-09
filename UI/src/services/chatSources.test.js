import assert from 'node:assert/strict';
import test from 'node:test';
import { answerWithSources, rehypeCitations } from './chatSources.js';

test('keeps citation numbers when a source URL is unavailable', () => {
  const result = answerWithSources('Answer [2].', [
    { url: 'javascript:invalid' },
    { title: 'Registrar', url: 'https://example.edu/registrar' },
  ]);
  assert.deepEqual(result.sources, [
    { number: 2, title: 'Registrar', url: 'https://example.edu/registrar' },
  ]);
});

test('lists only the sources the answer cites, keeping their numbers', () => {
  const citations = [
    { title: 'Library', url: 'https://library.example.edu/borrow' },
    { title: 'Registrar', url: 'https://example.edu/registrar' },
    { title: 'Software', url: 'https://example.edu/software' },
  ];
  assert.deepEqual(answerWithSources('Drop by census [2].', citations).sources.map((s) => s.number), [2]);
  assert.equal(answerWithSources('No citations here.', citations).sources.length, 3);
});

test('moves a trailing bibliography into Sources when numbered URLs are known', () => {
  const url = 'https://example.edu/registrar';
  const text = `Answer [1].\n\n## References\n- [1] [Registrar](${url})`;
  assert.equal(answerWithSources(text, [{ url }]).text, 'Answer [1].');
  assert.equal(answerWithSources(text, []).sources[0].url, url);
  assert.equal(answerWithSources(text, [{ url: 'https://example.edu/other' }]).text, text);
  assert.equal(answerWithSources(`~~~\n${text}\n~~~`, []).sources.length, 0);
});

test('links only resolvable citation numbers in ordinary answer text', () => {
  const text = { type: 'text', value: 'Keep [4] and link [2].' };
  const code = { type: 'element', tagName: 'code', children: [{ type: 'text', value: '[2]' }] };
  const root = { type: 'root', children: [text, code] };
  rehypeCitations(new Set([2]))(root);
  assert.deepEqual(root.children.map((child) => child.value ?? child.tagName),
    ['Keep [4] and link ', 'button', '.', 'code']);
  assert.equal(root.children[1].properties.dataCitation, 2);
  assert.equal(code.children[0].value, '[2]');
});
