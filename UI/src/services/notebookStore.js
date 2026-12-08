// Helpers the notes pages share, and the small preferences kept in the browser.
//
// Note text and folders live in the principal's store (notesService.js). What
// stays here are page settings and "last touched" times, keyed by note id and
// holding no note text.

export const GENERAL_KEY = 'general';
export const SETTINGS_STORE_KEY = 'copilot-notebook-settings-v1';
export const META_STORE_KEY = 'copilot-notebook-meta-v1';

export function loadStore(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}') || {};
  } catch {
    return {};
  }
}

export function saveStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private mode — preferences just don't persist
  }
}

function newId(prefix) {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return `${prefix}-${crypto.randomUUID()}`;
    }
  } catch {
    // fall through to the timestamp id
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createStandaloneNotebook(title = 'Untitled', folderId = null) {
  const now = new Date().toISOString();
  return {
    id: newId('note'),
    title,
    markdown: '',
    folderId: folderId || null,
    createdAt: now,
    updatedAt: now,
  };
}

export function createFolder(name) {
  return {
    id: newId('folder'),
    name: (name || '').trim() || 'Untitled folder',
    createdAt: new Date().toISOString(),
  };
}

/** Remove every local preference keyed to a deleted note. */
export function forgetNotePrefs(id) {
  [SETTINGS_STORE_KEY, META_STORE_KEY].forEach((key) => {
    const store = loadStore(key);
    if (Object.prototype.hasOwnProperty.call(store, id)) {
      delete store[id];
      saveStore(key, store);
    }
  });
}

/** Where notes were kept before accounts: shared by everyone on the browser. */
const LEGACY_KEYS = [
  'copilot-general-notes-v1',
  'copilot-notebooks-v1',
  'copilot-notebook-folders-v1',
  'copilot-sample-notes-auto-v1',
];

/**
 * Delete those notes, with the preferences tied to them. Does nothing once they
 * are gone, so later preferences are left alone.
 */
export function deleteLegacyNotes() {
  try {
    if (!LEGACY_KEYS.some((key) => localStorage.getItem(key) !== null)) return;
    [...LEGACY_KEYS, SETTINGS_STORE_KEY, META_STORE_KEY].forEach((key) => localStorage.removeItem(key));
  } catch {
    // storage unavailable — there is nothing to remove
  }
}

/** Record that a notebook was opened or edited, for the home page ordering. */
export function touchNotebookMeta(key, kind = 'edited') {
  if (!key) return;
  const meta = loadStore(META_STORE_KEY);
  const field = kind === 'opened' ? 'lastOpenedAt' : 'lastEditedAt';
  meta[key] = { ...(meta[key] || {}), [field]: new Date().toISOString() };
  saveStore(META_STORE_KEY, meta);
}

/**
 * Markdown → readable text for previews, search and word counts. This is
 * deliberately lossy: it strips syntax rather than rendering, so a row can
 * show the first sentence without mounting an editor.
 */
export function plainText(markdown) {
  return (markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_~]/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function wordCount(markdown) {
  const text = plainText(markdown);
  if (!text) return 0;
  return text.split(/\s+/).filter((word) => /[a-zA-Z0-9]/.test(word)).length;
}

export function preview(markdown, limit = 140) {
  const text = plainText(markdown);
  if (!text) return '';
  return text.length > limit ? `${text.slice(0, limit).trimEnd()}…` : text;
}

/** A preview centred on the search hit, so body matches show their context. */
export function searchSnippet(markdown, query, limit = 140) {
  const text = plainText(markdown);
  const needle = (query || '').trim().toLowerCase();
  if (!text || !needle) return preview(text, limit);

  const index = text.toLowerCase().indexOf(needle);
  if (index < 0) return preview(text, limit);

  const start = Math.max(0, index - Math.floor(limit / 3));
  const end = Math.min(text.length, start + limit);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

export function relativeTime(iso) {
  const then = Date.parse(iso || '');
  if (!Number.isFinite(then)) return '';

  const diff = Date.now() - then;
  if (diff < 45_000) return 'Just now';
  if (diff < 3_600_000) return `${Math.max(1, Math.round(diff / 60_000))}m ago`;
  if (diff < 86_400_000) return `${Math.max(1, Math.round(diff / 3_600_000))}h ago`;
  if (diff < 172_800_000) return 'Yesterday';
  if (diff < 604_800_000) return `${Math.floor(diff / 86_400_000)}d ago`;

  const date = new Date(then);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}
