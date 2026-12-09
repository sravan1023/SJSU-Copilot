/**
 * Where a conversation lives, decided once instead of everywhere.
 *
 * App.jsx used to call `chatService`, `behaviorService`, `projectService`,
 * `feedbackLogService` and `memoryService` directly, threading `user.id`
 * through nine call sites and guarding each with `!user?.id`. A guest has no
 * `user.id`, so supporting one that way would have meant `if (isGuest)`
 * scattered through 1,100 lines.
 *
 * Instead there are two implementations of one surface:
 *
 *   supabasePersistence   delegates to the existing services, unchanged
 *   ephemeralPersistence  in-memory Maps; nothing leaves the tab
 *
 * `createPersistence(principal)` picks one. Two properties fall out of that
 * and are worth stating, because the rest of the design leans on them:
 *
 * 1. **The principal's id is closed over, not passed per call.** That is why
 *    `userId` disappears from the call sites, and why the ephemeral branch
 *    cannot accidentally send `user_id: null` to PostgREST.
 * 2. **`capabilities` is a data answer to "what can this principal do".** The
 *    three surfaces a guest never sees -- projects, the profile page, the
 *    intern-alerts console -- read one boolean each instead of testing
 *    `principal.kind` inline.
 *
 * Deliberately NOT behind this adapter, because a guest cannot reach them and
 * an ephemeral stand-in would be worse than their absence:
 *   - UserProfile.jsx / MemoryManagement.jsx  account-only pages
 *   - internAlerts/lib/api.ts                 capability-gated operator console
 *   - supabaseHelpers.ensureProfile           account-only by definition
 */
import {
  fetchConversations,
  createConversation,
  renameConversation,
  deleteConversation,
  fetchMessages,
  insertMessage,
  deleteMessage,
  deleteMessagesAfter,
  autoTitleIfNeeded,
} from './chatService';
import {
  fetchBehaviorSettings, updateBehaviorSettings, clearBehaviorFields,
  resolveEffectiveBehavior, detectActiveScope, fetchScopedBehavior,
} from './behaviorService';
import { insertFeedbackLog, updateFeedbackVote } from './feedbackLogService';
import { supabaseNotes, guestNotes, clearGuestNotes } from './notesService';
import { supabase } from '../supabaseClient';
import { AUDIENCE_FEATURES, audienceFeatures } from '../config/audiences';

/** What the UI may offer this principal. Read by JSX, not by logic. */
const ACCOUNT_CAPABILITIES = {
  history: true,
  projects: true,
  profile: true,
  settings: true,
  personalization: true,
  securitySettings: true,
  helpSettings: true,
  accountDeletion: true,
  memory: true,
  internAlerts: true,
  resume: true,
  registrationInfo: true,
  teachingCalendar: true,
  teachingResources: true,
  facultyHours: true,
  nearbyDining: true,
  campusMap: true,
  // Self-reported progress is stored on the account; a guest has none.
  degreeProgress: true,
  notes: true,
  // Whether notes outlive the tab.
  savedNotes: true,
};

const GUEST_CAPABILITIES = {
  history: false,
  projects: false,
  profile: false,
  settings: true,
  personalization: true,
  securitySettings: false,
  helpSettings: true,
  accountDeletion: false,
  memory: false,
  internAlerts: false,
  resume: false,
  registrationInfo: true,
  facultyHours: true,
  nearbyDining: true,
  campusMap: true,
  degreeProgress: false,
  notes: true,
  savedNotes: false,
};

/** Apply the current profile to the UI without rebuilding the storage adapter. */
export function featureCapabilities(store, audienceId) {
  const capabilities = { ...store?.capabilities };
  const features = audienceFeatures(audienceId);
  for (const feature of AUDIENCE_FEATURES) {
    capabilities[feature] = Boolean(capabilities[feature] && features.includes(feature));
  }
  return capabilities;
}

// ── Supabase-backed ───────────────────────────────────────────────────────────

function supabasePersistence(principal) {
  const userId = principal.id;

  return {
    kind: 'supabase',
    capabilities: ACCOUNT_CAPABILITIES,

    // Notes and note folders
    ...supabaseNotes(supabase, userId),

    // Conversations
    listConversations: (opts) => fetchConversations(opts),
    createConversation: (title = null, projectId = null, audience = null) =>
      createConversation(userId, title, projectId, audience),
    renameConversation: (conversationId, title) => renameConversation(conversationId, title),
    deleteConversation: (conversationId) => deleteConversation(conversationId),
    autoTitle: (conversationId, firstMessage, generator) =>
      autoTitleIfNeeded(conversationId, firstMessage, generator),

    // Messages
    listMessages: (opts) => fetchMessages(opts),
    insertMessage: (opts) => insertMessage(opts),
    deleteMessage: (messageId) => deleteMessage(messageId),
    deleteMessagesAfter: (conversationId, createdAt) =>
      deleteMessagesAfter(conversationId, createdAt),

    // Behavior
    loadBehaviorSettings: () => fetchBehaviorSettings(userId),
    saveBehaviorSettings: (updates) => updateBehaviorSettings(userId, updates),
    clearBehaviorSettings: (fields) => clearBehaviorFields(userId, fields),
    resolveBehavior: (projectId, conversationId) =>
      resolveEffectiveBehavior(userId, projectId, conversationId),
    detectActiveScope: (opts) => detectActiveScope(userId, opts),
    fetchScopedBehavior: (opts) => fetchScopedBehavior(userId, opts),

    // Feedback
    logFeedback: (payload) => insertFeedbackLog({ ...payload, userId }),
    voteFeedback: (responseId, type) => updateFeedbackVote(responseId, userId, type),

    // Memory
  };
}

// ── In-memory ─────────────────────────────────────────────────────────────────

/**
 * Module-level, not component state, so a re-render does not wipe a guest's
 * conversation. Nothing persists it, so a refresh ends the session -- which is
 * the requirement rather than an accident.
 */
const guestStore = {
  conversations: new Map(),
  messages: new Map(), // conversationId -> row[]
  seq: 0,
  behavior: {},
};

/** Reset the in-memory store. Called on sign-out and when a guest session ends. */
export function clearEphemeralStore() {
  guestStore.conversations.clear();
  guestStore.messages.clear();
  guestStore.seq = 0;
  guestStore.behavior = {};
  clearGuestNotes();
}

function ephemeralPersistence(store = guestStore) {
  const nextId = prefix => `${prefix}-${++store.seq}-${Date.now().toString(36)}`;
  return {
    kind: 'ephemeral',
    capabilities: GUEST_CAPABILITIES,

    ...guestNotes(),

    // A guest's sidebar is always empty: nothing is listed because nothing is
    // kept. The conversation they are in lives in React state like anyone
    // else's, so the chat itself works normally.
    listConversations: async () => [],

    createConversation: async (title = null, projectId = null, audience = null) => {
      const now = new Date().toISOString();
      const row = {
        id: nextId('guest-convo'),
        title,
        last_message_preview: null,
        created_at: now,
        updated_at: now,
        // Always null in practice -- a guest has no projects to file it under
        // -- but kept in the shape so the two implementations return the same
        // row and nothing downstream has to know which one it came from.
        project_id: projectId,
        audience,
      };
      store.conversations.set(row.id, row);
      store.messages.set(row.id, []);
      return row;
    },

    renameConversation: async (conversationId, title) => {
      const row = store.conversations.get(conversationId);
      if (row) row.title = title;
      return row ?? null;
    },

    deleteConversation: async (conversationId) => {
      store.conversations.delete(conversationId);
      store.messages.delete(conversationId);
    },

    // Titles are generated by the backend and then written to the row. There
    // is no row worth writing to, and no sidebar entry to label.
    autoTitle: async () => null,

    listMessages: async ({ conversationId }) => [...(store.messages.get(conversationId) || [])],

    // The returned shape is load-bearing: runAssistantTurn reads `.id` and
    // `.created_at` off it to reconcile the optimistic row.
    insertMessage: async ({ conversationId, role, content, citations = [] }) => {
      const row = {
        id: nextId('guest-msg'),
        conversation_id: conversationId,
        role,
        content,
        citations,
        created_at: new Date().toISOString(),
      };
      const thread = store.messages.get(conversationId) || [];
      thread.push(row);
      store.messages.set(conversationId, thread);
      return row;
    },

    deleteMessage: async (messageId) => {
      for (const [convoId, thread] of store.messages) {
        const next = thread.filter(m => m.id !== messageId);
        if (next.length !== thread.length) store.messages.set(convoId, next);
      }
    },

    deleteMessagesAfter: async (conversationId, createdAt) => {
      const thread = store.messages.get(conversationId) || [];
      store.messages.set(
        conversationId,
        thread.filter(m => m.created_at < createdAt)
      );
    },

    loadBehaviorSettings: async () => store.behavior,
    saveBehaviorSettings: async (updates) => {
      store.behavior = { ...store.behavior, ...updates };
      return store.behavior;
    },
    clearBehaviorSettings: async (fields) => {
      const next = { ...store.behavior };
      for (const field of fields) delete next[field];
      store.behavior = next;
      return next;
    },
    resolveBehavior: async () => store.behavior,
    detectActiveScope: async () => 'user',
    fetchScopedBehavior: async () => null,

    // Both need a user id to attribute a row to. There is none.
    logFeedback: async () => {},
    voteFeedback: async () => {},

  };
}

// ── Selection ─────────────────────────────────────────────────────────────────

/**
 * The store for a principal.
 *
 * @param {{kind: 'user'|'guest', id: string}|null} principal
 * @returns {object|null} null before sign-in, so callers can guard on the store
 *   itself rather than on a user id.
 */
export function createPersistence(principal) {
  if (!principal?.id) return null;
  return principal.kind === 'guest' ? ephemeralPersistence() : supabasePersistence(principal);
}

export function createTemporaryPersistence() {
  return ephemeralPersistence({ conversations: new Map(), messages: new Map(), seq: 0, behavior: {} });
}
