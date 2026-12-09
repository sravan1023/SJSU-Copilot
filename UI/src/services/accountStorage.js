import { LEGACY_KEYS, META_STORE_KEY, SETTINGS_STORE_KEY } from './notebookStore.js';
import { chatPreferenceKeys, loadChatPreferences } from './chatPreferences.js';

export const ACCOUNT_EVENT_KEY = 'copilot-account-event-v1';

const SHARED_PERSONAL_KEYS = [
  'copilot-job-fit-v2',
  'copilot-intern-track-v1',
  'copilot-intern-interests-v1',
  SETTINGS_STORE_KEY,
  META_STORE_KEY,
  ...LEGACY_KEYS,
];

const purgeKey = (userId) => `copilot-pending-chat-purge:${userId}`;

export function pendingChatPurge(userId) {
  try { return sessionStorage.getItem(purgeKey(userId)); } catch { return null; }
}

export function savePendingChatPurge(userId, operationId) {
  try {
    if (operationId) sessionStorage.setItem(purgeKey(userId), operationId);
    else sessionStorage.removeItem(purgeKey(userId));
  } catch { /* A retry in the current tab can still use the in-memory ID. */ }
}

function registrationKeys(storage, userId) {
  const plan = `sjsu-planner-v1:${userId}:`;
  const deadline = `sjsu-deadline-v1:${encodeURIComponent(userId)}:`;
  return Array.from({ length: storage.length }, (_, i) => storage.key(i))
    .filter((key) => key?.startsWith(plan) || key?.startsWith(deadline));
}

export function readBrowserData(userId, storage = localStorage) {
  const plans = [];
  const deadlineWatchlist = [];
  for (const key of registrationKeys(storage, userId)) {
    const raw = storage.getItem(key);
    if (raw === null) continue;
    if (key.startsWith('sjsu-planner-v1:')) plans.push({ term: key.split(':').at(-1), data: JSON.parse(raw) });
    else deadlineWatchlist.push(JSON.parse(raw));
  }
  return { plans, deadline_watchlist: deadlineWatchlist, chat_preferences: loadChatPreferences(userId, storage) };
}

export function clearDeletedAccountData(userId) {
  savePendingChatPurge(userId, null);
  try {
    localStorage.removeItem(`memory-offer:${userId}`);
    for (const key of [...registrationKeys(localStorage, userId), ...chatPreferenceKeys(userId), ...SHARED_PERSONAL_KEYS]) {
      localStorage.removeItem(key);
    }
    return true;
  } catch {
    return false;
  }
}

export function publishAccountEvent(kind, userId) {
  try {
    localStorage.setItem(ACCOUNT_EVENT_KEY, JSON.stringify({ kind, userId, eventId: crypto.randomUUID() }));
  } catch { /* The current tab still handles the result. */ }
}

export function readAccountEvent(raw) {
  try { return JSON.parse(raw); } catch { return null; }
}
