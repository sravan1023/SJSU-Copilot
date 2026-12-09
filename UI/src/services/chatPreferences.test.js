import assert from 'node:assert/strict';
import test from 'node:test';
import { chatPreferenceKeys, DEFAULT_CHAT_PREFERENCES, isChatSubmitShortcut, loadChatPreferences, saveChatPreference } from './chatPreferences.js';
import { readBrowserData } from './accountStorage.js';

class TestStorage {
  values = new Map();

  get length() { return this.values.size; }
  key(index) { return [...this.values.keys()][index] ?? null; }
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, value); }
}

test('browser preferences are isolated and validated', () => {
  const storage = new TestStorage();
  for (const [field, value] of Object.entries({ mode: 'fast', enterToSend: false, showSuggestions: false })) {
    saveChatPreference('first', field, value, storage);
  }
  saveChatPreference('second', 'mode', 'unknown', storage);
  saveChatPreference(null, 'mode', 'fast', storage);
  assert.deepEqual(loadChatPreferences('first', storage), { mode: 'fast', enterToSend: false, showSuggestions: false });
  assert.deepEqual(loadChatPreferences('second', storage), DEFAULT_CHAT_PREFERENCES);
  assert.deepEqual(loadChatPreferences(null, storage), DEFAULT_CHAT_PREFERENCES);
  assert.deepEqual([...storage.values.keys()], chatPreferenceKeys('first'));
});

test('browser download includes only the current account planner and preferences', () => {
  const storage = new TestStorage();
  storage.setItem('sjsu-planner-v1:first:fall-2026', '{"sections":[]}');
  storage.setItem('sjsu-planner-v1:second:fall-2026', '{"sections":[1]}');
  storage.setItem('sjsu-deadline-v1:first:add', '{"name":"Add"}');
  saveChatPreference('first', 'mode', 'fast', storage);
  assert.deepEqual(readBrowserData('first', storage), {
    plans: [{ term: 'fall-2026', data: { sections: [] } }],
    deadline_watchlist: [{ name: 'Add' }],
    chat_preferences: { ...DEFAULT_CHAT_PREFERENCES, mode: 'fast' },
  });
});

test('blocked storage keeps the built-in defaults available', () => {
  const storage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.deepEqual(loadChatPreferences('first', storage), DEFAULT_CHAT_PREFERENCES);
  assert.doesNotThrow(() => saveChatPreference('first', 'mode', 'fast', storage));
});

test('send shortcuts honor the preference and ignore composition and Shift+Enter', () => {
  assert.equal(isChatSubmitShortcut({ key: 'Enter' }, true), true);
  assert.equal(isChatSubmitShortcut({ key: 'Enter' }, false), false);
  assert.equal(isChatSubmitShortcut({ key: 'Enter', ctrlKey: true }, false), true);
  assert.equal(isChatSubmitShortcut({ key: 'Enter', metaKey: true }, false), true);
  for (const event of [
    { shiftKey: true },
    { altKey: true },
    { nativeEvent: { isComposing: true } },
    { nativeEvent: { keyCode: 229 } },
  ]) {
    assert.equal(isChatSubmitShortcut({ key: 'Enter', ctrlKey: true, ...event }, true), false);
  }
});
