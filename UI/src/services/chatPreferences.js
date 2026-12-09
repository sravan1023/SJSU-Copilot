export const CHAT_MODES = Object.freeze({ fast: 'Fast', quality: 'Thorough' });
export const DEFAULT_MODEL_KEY = 'quality';

export const DEFAULT_CHAT_PREFERENCES = Object.freeze({
  mode: DEFAULT_MODEL_KEY,
  enterToSend: true,
  showSuggestions: true,
});

const PREFIXES = {
  mode: 'sjsuss-chat-mode',
  enterToSend: 'sjsuss-enter-to-send',
  showSuggestions: 'sjsuss-show-suggestions',
};

const storageKey = (field, userId) => `${PREFIXES[field]}:${userId}`;

export function chatPreferenceKeys(userId) {
  return Object.keys(PREFIXES).map(field => storageKey(field, userId));
}

export function loadChatPreferences(userId, storage) {
  if (!userId) return DEFAULT_CHAT_PREFERENCES;
  try {
    const local = storage ?? globalThis.localStorage;
    const mode = local.getItem(storageKey('mode', userId));
    return {
      mode: Object.hasOwn(CHAT_MODES, mode) ? mode : DEFAULT_MODEL_KEY,
      enterToSend: local.getItem(storageKey('enterToSend', userId)) !== 'false',
      showSuggestions: local.getItem(storageKey('showSuggestions', userId)) !== 'false',
    };
  } catch {
    return DEFAULT_CHAT_PREFERENCES;
  }
}

export function saveChatPreference(userId, field, value, storage) {
  if (!userId || !Object.hasOwn(PREFIXES, field)) return;
  if (field === 'mode' ? !Object.hasOwn(CHAT_MODES, value) : typeof value !== 'boolean') return;
  try {
    const local = storage ?? globalThis.localStorage;
    local.setItem(storageKey(field, userId), String(value));
  } catch { /* The current tab can still apply the setting. */ }
}

export function isChatSubmitShortcut(event, enterToSend) {
  if (
    event.key !== 'Enter' || event.shiftKey || event.altKey ||
    event.nativeEvent?.isComposing || event.nativeEvent?.keyCode === 229
  ) return false;
  return Boolean(enterToSend || event.ctrlKey || event.metaKey);
}
