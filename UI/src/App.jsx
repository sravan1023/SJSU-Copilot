import { useState, useRef, useEffect, useCallback, useMemo, lazy, Suspense } from 'react';
import { flushSync } from 'react-dom';
import { Menu, X } from 'lucide-react';
import Sidebar from './components/Sidebar';
import MainChat from './components/MainChat';
import Settings from './components/Settings';
import InternJobsAlertsPage from './internAlerts/InternJobsAlertsPage.tsx';
import RegistrationInfoPage from './registration/RegistrationInfoPage.tsx';
import TeachingCalendarPage from './registration/TeachingCalendarPage.tsx';
import TeachingResourcesPage from './registration/TeachingResourcesPage.tsx';
// Lazy: only students who open it pay for the page and the tag vocabulary.
const DegreeProgressPage = lazy(() => import('./degreeProgress/DegreeProgressPage'));
// Block editor (BlockNote) is heavy — only load it when Notes opens.
const NotesPage = lazy(() => import('./components/NotesPage'));
const NotesHomePage = lazy(() => import('./components/NotesHomePage'));
// Lazy as well: the map library loads only when the map is opened.
const CampusMapPage = lazy(() => import('./campusMap/CampusMapPage'));
const FacultyHoursPage = lazy(() => import('./facultyHours/FacultyHoursPage.tsx'));
import Login from './components/Login';
import { authRedirectError } from './services/authRedirectError';
import { sessionAccessError } from './services/signInPolicy';
import Onboarding from './components/Onboarding';
import { supabase, supabaseAuthStorageKey } from './supabaseClient';
import { ensureProfile } from './supabaseHelpers';
import { sendMessage, generateTitle } from './services/llamaService';
import { changeMemory, loadChatMemory, loadMemories, loadMemoryFeatures } from './services/memoryService';
import { loadChatPreferences, saveChatPreference } from './services/chatPreferences';
import { startTurn } from './services/telemetryService';
import { primeAuthToken, clearAuthToken, getAuthToken } from './services/authToken';
// Conversations, messages, behaviour overrides, feedback and memory all go
// through one store, so where they are kept is decided once (see
// services/persistence.js) rather than at every call site.
import {
  createPersistence, createTemporaryPersistence, clearEphemeralStore, featureCapabilities,
} from './services/persistence';
import { selectNotebookContext, buildNotebookMemoryBlock, NOTEBOOK_RAG_BUDGET } from './services/projectNotesRag';
import { GENERAL_KEY, touchNotebookMeta } from './services/notebookStore';
import { ACCOUNT_EVENT_KEY, clearDeletedAccountData, publishAccountEvent, readAccountEvent } from './services/accountStorage';
import { useNotes } from './services/useNotes';
import { startGuestSession, endGuestSession } from './services/guestSession';
import { AUDIENCES, resolveAudience } from './config/audiences';
import {
  FEATURE_PAGES, clearFeatureBookmark, featurePageAt, initialFeaturePage, updateFeaturePath,
} from './services/featureNavigation';
import { upsertScopedBehavior, clearScopedBehaviorFields, deleteScopedBehavior } from './services/behaviorService';
import ScopedBehaviorPanel from './components/ScopedBehaviorPanel';
const ProjectPage = lazy(() => import('./components/ProjectPage'));
const ResumePage = lazy(() => import('./components/ResumePage'));
import {
  fetchProjects,
  createProject,
  renameProject,
  deleteProject,
  fetchProjectConversations,
  assignConversationToProject,
  unassignConversationFromProject,
  updateProjectNotes,
} from './services/projectService';
import './App.css';

const THEME_KEY = 'copilot-theme';
const readThemeChoice = () => {
  try { return localStorage.getItem(THEME_KEY); } catch { return null; }
};

export default function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  // Seeded with the reason a Google sign-in just failed, if Supabase sent one back.
  const [authError, setAuthError] = useState(authRedirectError);
  const [authNotice, setAuthNotice] = useState('');
  const activeAccount = useRef(null);
  const deletingAccount = useRef(null);
  const deletedAccounts = useRef(new Set());
  const signOutPending = useRef(false);
  // A visitor with no account. Held separately from `user` because the two
  // are produced by completely different machinery: one by supabase-js, one
  // by POST /api/guest/session.
  const [guest, setGuest] = useState(null);
  // The caller's `profiles` row. `null` means 'not loaded yet', which is
  // deliberately different from 'loaded and not onboarded' -- see the gate
  // near the bottom of this file.
  const [profileRow, setProfile] = useState(null);
  const profile = profileRow?.id === user?.id ? profileRow : null;
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [profileFailure, setProfileFailure] = useState(null);
  const applyProfile = useCallback(row => {
    if (row?.id === activeAccount.current) setProfile(row);
  }, []);

  // ── Who is acting, and where their data goes ────────────────────────────────

  // One object instead of `user?.id` threaded through every call site, so
  // nothing below has to ask whether it is looking at a Supabase session or a
  // guest. Phase 2.4 adds the guest branch; today every principal is a
  // signed-in user, which is what makes this step a pure refactor.
  const principal = useMemo(() => {
    if (user?.id) return { kind: 'user', id: user.id, email: user.email };
    if (guest?.id) return { kind: 'guest', id: guest.id };
    return null;
  }, [user?.id, user?.email, guest?.id]);

  // Swapping this swaps where every conversation, message, override, feedback
  // row and memory call goes. Null until sign-in, so callers guard on the store
  // rather than on a user id.
  const store = useMemo(() => createPersistence(principal), [principal]);

  // What the UI may offer. Read by JSX; never branched on `principal.kind`.
  const [memoryAvailability, setMemoryAvailability] = useState(null);
  const [temporaryStore, setTemporaryStore] = useState(null);
  const [chatMemory, setChatMemory] = useState(null);
  const [memoryOffer, setMemoryOffer] = useState(null);
  const [memoryTabRequest, setMemoryTabRequest] = useState(false);
  const [forgetChat, setForgetChat] = useState(null);
  const memoryFeatures = memoryAvailability?.owner === user?.id ? memoryAvailability?.features : null;
  const accountAudienceId = profile?.onboarded_at ? profile.active_audience : null;
  const capabilities = featureCapabilities(store, principal?.kind === 'guest' ? 'guest' : accountAudienceId);
  const can = { ...capabilities, memory: capabilities.memory && !!memoryFeatures?.enabled };

  useEffect(() => {
    if (!user?.id) return;
    const controller = new AbortController();
    loadMemoryFeatures(controller.signal).then(features => setMemoryAvailability({ owner: user.id, features })).catch(() => {});
    return () => controller.abort();
  }, [user?.id]);

  useEffect(() => {
    if (!memoryFeatures?.enabled || !memoryFeatures.learning) return;
    const controller = new AbortController();
    loadMemories(controller.signal).then(({ settings }) => {
      let dismissed = false;
      try { dismissed = Boolean(localStorage.getItem('memory-offer:' + user.id)); } catch { /* optional cache */ }
      if (!dismissed && !settings.offer_dismissed_at && !settings.learn_from_chats) setMemoryOffer(user.id);
    }).catch(() => {});
    return () => controller.abort();
  }, [memoryFeatures, user?.id]);

  // Which experience this person gets: their saved choice, or 'guest' for a
  // visitor, who has no profile row to have chosen in. resolveAudience falls
  // back rather than throwing, so an unrecognised stored value degrades to the
  // default instead of blanking the screen.
  const audience = useMemo(
    () => resolveAudience(principal?.kind === 'guest' ? 'guest' : profile?.active_audience),
    [principal?.kind, profile?.active_audience]
  );
  const appRole = Object.hasOwn(AUDIENCES, profile?.active_audience) ? audience.label : 'Unavailable';

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = readThemeChoice();
    if (saved) return saved === 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });
  // A choice made in the app sticks; until then the device setting is followed.
  const chooseDarkMode = (dark) => {
    try { localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light'); } catch { /* private mode */ }
    setIsDarkMode(dark);
  };
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return undefined;
    const follow = (e) => { if (!readThemeChoice()) setIsDarkMode(e.matches); };
    mq.addEventListener('change', follow);
    return () => mq.removeEventListener('change', follow);
  }, []);

  // One line at the top of the screen when something the user did fails.
  const [notice, setNotice] = useState(null);
  const reportError = useCallback((message, err) => {
    console.error(message, err?.message || err);
    setNotice({ id: Date.now(), message });
  }, []);
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  // Below md the sidebar is a drawer behind a menu button.
  const [navOpen, setNavOpen] = useState(false);
  const closingNav = (fn) => (...args) => { setNavOpen(false); return fn?.(...args); };
  const [requestedPage, setRequestedPage] = useState(() => initialFeaturePage() || 'chat');
  const featurePage = FEATURE_PAGES[requestedPage];
  const canOpenRequestedPage = !featurePage || can[featurePage.capability];
  const currentPage = canOpenRequestedPage ? requestedPage : 'chat';
  const featureProfileReady = principal?.kind === 'guest' || Boolean(profile?.onboarded_at);
  const waitingForFeatureProfile = Boolean(featurePage && user && !profile);
  const featureProfileFailed = waitingForFeatureProfile
    && profileFailure?.user === user && profileFailure.attempt === profileAttempt;
  const lastPath = useRef(window.location.pathname);

  const setCurrentPage = useCallback((page, replace = false) => {
    setRequestedPage(page);
    clearFeatureBookmark();
    updateFeaturePath(page, replace);
    lastPath.current = window.location.pathname;
  }, []);

  useEffect(() => {
    function onPopState() {
      const { pathname } = window.location;
      // Supabase clears the OAuth fragment without navigating to another page.
      if (lastPath.current === pathname) return;
      lastPath.current = pathname;
      clearFeatureBookmark();
      setRequestedPage(featurePageAt(pathname) || 'chat');
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!featurePage || !featureProfileReady || authLoading) return;
    if (canOpenRequestedPage) {
      clearFeatureBookmark();
      updateFeaturePath(requestedPage, true);
      lastPath.current = window.location.pathname;
      return;
    }
    const redirect = setTimeout(() => {
      setCurrentPage('chat', true);
      setNotice({ id: Date.now(), message: "That page isn't available for your account." });
    }, 0);
    return () => clearTimeout(redirect);
  }, [authLoading, canOpenRequestedPage, featurePage, featureProfileReady, requestedPage, setCurrentPage]);
  const [preferenceState, setPreferenceState] = useState(null);
  const savedPreferences = useMemo(() => loadChatPreferences(user?.id), [user?.id]);
  const chatPreferences = preferenceState?.store === store ? preferenceState.value : savedPreferences;
  const changeChatPreference = (field, value) => {
    saveChatPreference(user?.id, field, value);
    setPreferenceState(previous => ({
      store,
      value: { ...(previous?.store === store ? previous.value : savedPreferences), [field]: value },
    }));
  };

  const [conversations, setConversations] = useState([]);
  const [currentConversationId, setCurrentConversationId] = useState(null);
  useEffect(() => {
    if (!can.memory || !currentConversationId || temporaryStore) return;
    let active = true;
    loadChatMemory(currentConversationId).then(data => {
      if (active) setChatMemory({ id: currentConversationId, enabled: data.memory_enabled });
    }).catch(() => {});
    return () => { active = false; };
  }, [can.memory, currentConversationId, temporaryStore]);

  useEffect(() => {
    if (!can.memory || !currentConversationId || temporaryStore || !memoryFeatures?.learning) return;
    return () => { void changeMemory('flush', { conversation_id: currentConversationId }).catch(() => {}); };
  }, [can.memory, currentConversationId, temporaryStore, memoryFeatures?.learning]);

  const [chatModes, setChatModes] = useState(() => new Map());
  const selectedModel = chatModes.get(currentConversationId) ?? chatPreferences.mode;
  const selectChatMode = (mode) => setChatModes(previous => new Map(previous).set(currentConversationId, mode));
  const forgetChatMode = (id) => setChatModes(previous => {
    if (!previous.has(id)) return previous;
    const next = new Map(previous);
    next.delete(id);
    return next;
  });
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  // Backend progress key ('received' | 'searching' | 'generating') shown while
  // waiting for the first answer token. MainChat maps it to display text.
  const [streamStatus, setStreamStatus] = useState(null);
  // Set by a quota 429. The backend remains the authority, but the composer
  // should stop inviting requests the user cannot make until reset_at.
  const [quotaBlocked, setQuotaBlocked] = useState(null);
  useEffect(() => {
    if (!quotaBlocked?.resetAt) return;
    const reset = Date.parse(quotaBlocked.resetAt);
    if (Number.isNaN(reset)) return;
    const delay = reset - Date.now();
    if (delay <= 0) {
      setQuotaBlocked(null);
      return;
    }
    // Leave a second of slack so the next attempt is not still inside the
    // server's window because of clock skew.
    const timer = setTimeout(
      () => setQuotaBlocked(null),
      Math.min(delay + 1000, 2_147_000_000),
    );
    return () => clearTimeout(timer);
  }, [quotaBlocked]);

  useEffect(() => {
    setQuotaBlocked(null);
  }, [principal?.kind, principal?.id]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [hasMoreConversations, setHasMoreConversations] = useState(false);
  const abortRef = useRef(null);
  const pendingChatCreation = useRef(null);
  const chatRevision = useRef(0);
  const chatPaused = useRef(false);

  const [projects, setProjects] = useState([]);
  const [projectConversations, setProjectConversations] = useState({});
  const [activeProjectId, setActiveProjectId] = useState(null); // project context for new chats
  const [openProjectId, setOpenProjectId] = useState(null);     // project whose page is showing
  const [mapFocus, setMapFocus] = useState({ code: null, nonce: 0 }); // building to show on the map
  // Notes belong to the principal: an account's rows, or a guest's memory.
  // Project notes stay in projects.description and are edited on their project
  // page, not in the Notes tab. The Notes tab always opens on its home list,
  // then drills into one document.
  const notes = useNotes(store, reportError);
  const { generalNotes, notebooks, folders } = notes;
  const [notesView, setNotesView] = useState('home');
  const [notesKey, setNotesKey] = useState(GENERAL_KEY);

  // Behavior settings
  const [behaviorState, setBehaviorState] = useState(null);
  const behaviorOwner = useRef(null);
  const behaviorSettings = behaviorState?.store === store ? behaviorState.value : null;

  // Scoped behavior panel state
  const [scopedPanel, setScopedPanel] = useState({
    open: false,
    scope: null,          // 'project' | 'conversation'
    scopeId: null,        // project_id or conversation_id
    scopeLabel: '',       // display name
  });
  const [scopedBehavior, setScopedBehavior] = useState(null);        // the override row (null = no override)

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  useEffect(() => {
    // /api/jobs/fetch is gated on a 'run_jobs' grant in admin_grants, which
    // only a real account can hold.
    if (principal?.kind !== 'user') return undefined;

    const schedulerEnabled = import.meta.env.VITE_ENABLE_JOB_FETCHER_SCHEDULER === 'true';
    if (!schedulerEnabled) return undefined;

    const schedulerMs = Number(import.meta.env.VITE_JOB_FETCHER_SCHEDULER_MS || 300000);
    let running = false;

    const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';
    const runCycle = async () => {
      if (running) return;
      running = true;
      try {
        const token = await getAuthToken();
        const res = await fetch(`${API_BASE}/api/jobs/fetch`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        // This endpoint now needs a 'run_jobs' grant in admin_grants, which is
        // seeded by hand. Without the check a 403 (no grant) or 503 (grants
        // unreadable) would be indistinguishable from a working scheduler.
        if (!res.ok) {
          console.error('Job scheduler cycle rejected:', res.status);
        }
      } catch (error) {
        console.error('Job scheduler cycle failed:', error?.message || error);
      } finally {
        running = false;
      }
    };

    runCycle();
    const intervalId = setInterval(runCycle, schedulerMs);
    return () => clearInterval(intervalId);
  }, [principal?.kind]);

  const loadConversations = useCallback(async (cursor = null) => {
    if (!store) return;
    const revision = chatRevision.current;
    try {
      const data = await store.listConversations({ limit: 20, cursor });
      if (revision !== chatRevision.current) return;
      if (cursor) {
        setConversations(prev => [...prev, ...data]);
      } else {
        setConversations(data);
      }
      setHasMoreConversations(data.length === 20);
    } catch (err) {
      reportError("Couldn't load your chats.", err);
    }
  }, [store, reportError]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  /**
   * Patch one conversation in the local lists and move it to the top.
   *
   * Refetching the entire sidebar after every message — which is what this
   * replaces — was a round trip to restate what we already knew locally.
   */
  const patchConversation = useCallback((convoId, patch) => {
    const apply = (list) => {
      const idx = list.findIndex(c => c.id === convoId);
      if (idx === -1) return list;
      const updated = { ...list[idx], ...patch };
      return [updated, ...list.slice(0, idx), ...list.slice(idx + 1)];
    };

    setConversations(apply);
    setProjectConversations(prev => {
      let changed = false;
      const next = {};
      for (const [projectId, list] of Object.entries(prev)) {
        const applied = apply(list);
        if (applied !== list) changed = true;
        next[projectId] = applied;
      }
      return changed ? next : prev;
    });
  }, []);

  /** Mirror what chatService.insertMessage writes to last_message_preview. */
  const previewFor = (text) => (text.length > 80 ? text.slice(0, 80) + '...' : text);

  const loadMoreConversations = useCallback(() => {
    if (!hasMoreConversations || !conversations.length) return;
    const oldest = conversations[conversations.length - 1];
    loadConversations(oldest.updated_at);
  }, [hasMoreConversations, conversations, loadConversations]);

  const loadProjects = useCallback(async () => {
    if (!can.projects) return;
    try {
      const data = await fetchProjects();
      setProjects(data);
    } catch (err) {
      reportError("Couldn't load your projects.", err);
    }
  }, [can.projects, reportError]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    behaviorOwner.current = store;
    if (!store?.capabilities.personalization) return;
    const load = store.loadBehaviorSettings();
    load.then(value => {
      if (behaviorOwner.current === store) setBehaviorState(current => current?.store === store ? current : { store, value });
    })
      .catch(err => {
        console.warn('Failed to load behavior settings, using empty overrides:', err.message);
        if (behaviorOwner.current === store) setBehaviorState(current => current?.store === store ? current : { store, value: {} });
      });
    return () => { behaviorOwner.current = null; };
  }, [store]);

  const handleUpdateBehavior = async (updates) => {
    if (!can.personalization || !store) return;
    try {
      const value = await store.saveBehaviorSettings(updates);
      if (behaviorOwner.current === store) setBehaviorState({ store, value });
    } catch (err) {
      reportError("Couldn't save that setting.", err);
    }
  };

  const handleClearBehavior = async (fields) => {
    if (!can.personalization || !store) return;
    try {
      const value = await store.clearBehaviorSettings(fields);
      if (behaviorOwner.current === store) setBehaviorState({ store, value });
    } catch (err) {
      reportError("Couldn't reset that setting.", err);
    }
  };

  // ── Scoped behavior panel helpers ──────────────────────────────────────────

  const openScopedPanel = async (scope, scopeId, scopeLabel) => {
    if (!store) return;
    setScopedBehavior(await store.fetchScopedBehavior({ scope, scopeId }));

    setScopedPanel({ open: true, scope, scopeId, scopeLabel });
  };

  const handleSaveScopedBehavior = async (updates) => {
    if (!can.profile || !user?.id || !scopedPanel.scopeId) return;
    try {
      const result = await upsertScopedBehavior(user.id, updates, {
        projectId: scopedPanel.scope === 'project' ? scopedPanel.scopeId : null,
        conversationId: scopedPanel.scope === 'conversation' ? scopedPanel.scopeId : null,
      });
      setScopedBehavior(result);
    } catch (err) {
      reportError("Couldn't save that style.", err);
    }
  };

  const handleClearScopedBehavior = async (fields) => {
    if (!can.profile || !user?.id || !scopedPanel.scopeId) return;
    const where = {
      projectId: scopedPanel.scope === 'project' ? scopedPanel.scopeId : null,
      conversationId: scopedPanel.scope === 'conversation' ? scopedPanel.scopeId : null,
    };
    try {
      const left = await clearScopedBehaviorFields(user.id, fields, where);
      // Nothing left set: drop the row rather than keep an empty override.
      if (Object.keys(left).length === 0) {
        await deleteScopedBehavior(user.id, where);
        setScopedBehavior(null);
      } else {
        setScopedBehavior(left);
      }
    } catch (err) {
      reportError("Couldn't reset that style.", err);
    }
  };

  const handleDeleteScopedBehavior = async () => {
    if (!can.profile || !user?.id || !scopedPanel.scopeId) return;
    try {
      await deleteScopedBehavior(user.id, {
        projectId: scopedPanel.scope === 'project' ? scopedPanel.scopeId : null,
        conversationId: scopedPanel.scope === 'conversation' ? scopedPanel.scopeId : null,
      });
      setScopedBehavior(null);
    } catch (err) {
      reportError("Couldn't reset that style.", err);
    }
  };

  const handleOpenProjectBehavior = (projectId, projectName) => {
    openScopedPanel('project', projectId, projectName);
  };

  const loadProjectConvos = useCallback(async (projectId) => {
    const revision = chatRevision.current;
    try {
      const convos = await fetchProjectConversations(projectId);
      if (revision !== chatRevision.current) return;
      setProjectConversations(prev => ({ ...prev, [projectId]: convos }));
    } catch (err) {
      reportError("Couldn't load this project's chats.", err);
    }
  }, [reportError]);

  const handleCreateProject = async (name) => {
    if (!can.projects || !user?.id) return;
    try {
      const project = await createProject(user.id, name);
      setProjects(prev => [project, ...prev]);
      setProjectConversations(prev => ({ ...prev, [project.id]: [] }));
      setOpenProjectId(project.id);
      setCurrentPage('project');
    } catch (err) {
      reportError("Couldn't create the project.", err);
    }
  };

  const handleRenameProject = async (projectId, newName) => {
    try {
      await renameProject(projectId, newName);
      setProjects(prev => prev.map(p => p.id === projectId ? { ...p, name: newName } : p));
    } catch (err) {
      reportError("Couldn't rename the project.", err);
    }
  };

  const handleDeleteProject = async (projectId) => {
    try {
      await deleteProject(projectId);
      setProjects(prev => prev.filter(p => p.id !== projectId));
      setProjectConversations(prev => {
        const next = { ...prev };
        delete next[projectId];
        return next;
      });
      if (activeProjectId === projectId) setActiveProjectId(null);
      if (openProjectId === projectId) {
        setOpenProjectId(null);
        setRequestedPage(page => (page === 'project' ? 'chat' : page));
      }
      loadConversations();
    } catch (err) {
      reportError("Couldn't delete the project.", err);
    }
  };

  const openProject = useCallback((projectId) => {
    setOpenProjectId(projectId);
    setCurrentPage('project');
    loadProjectConvos(projectId);
  }, [loadProjectConvos, setCurrentPage]);

  const handleSaveProjectNotes = async (projectId, text) => {
    await updateProjectNotes(projectId, text);
    setProjects(prev => prev.map(p => (p.id === projectId ? { ...p, description: text || null } : p)));
  };

  const loadProjectStyle = useCallback(
    (projectId) => (store ? store.fetchScopedBehavior({ scope: 'project', scopeId: projectId }) : Promise.resolve(null)),
    [store],
  );

  const handleNewChatInProject = (projectId) => {
    forgetChatMode(null);
    setActiveProjectId(projectId);
    setCurrentConversationId(null);
    setMessages([]);
    setCurrentPage('chat');
  };

  // Notebook → chat: Task 1 RAG-lite already injects top slices via
  // notes_context, so this just lands the user in project context with a
  // starter prompt.
  const handleAskProjectNotes = (projectId, question) => {
    forgetChatMode(null);
    setActiveProjectId(projectId);
    setCurrentConversationId(null);
    setMessages([]);
    setCurrentPage('chat');
    const prompt = typeof question === 'string' ? question.trim() : '';
    setInput(prompt || 'Using my project notes, list my open to-dos and deadlines: ');
  };

  const handleOpenNotebook = useCallback((key) => {
    const nextKey = key || GENERAL_KEY;
    setNotesKey(nextKey);
    setNotesView('document');
    touchNotebookMeta(nextKey, 'opened');
  }, []);

  const handleNotesBack = useCallback(() => setNotesView('home'), []);

  const handleNewNotebook = async (folderId) => {
    const notebook = await notes.createNotebook(typeof folderId === 'string' ? folderId : null);
    if (notebook) handleOpenNotebook(notebook.id);
  };

  const handleDeleteNotebook = (id) => {
    notes.deleteNotebook(id);
    if (notesKey === id) {
      setNotesKey(GENERAL_KEY);
      setNotesView('home');
    }
  };

  const handleAskGeneralNotes = (question) => {
    setCurrentPage('chat');
    const prompt = typeof question === 'string' ? question.trim() : '';
    setInput(prompt || 'Using my notes, list my open to-dos and deadlines: ');
  };

  // Job board → chat: start a fresh thread with the role brief already in the
  // composer. The student can edit it before sending; nothing is auto-sent.
  const handlePrepJob = (prompt) => {
    forgetChatMode(null);
    setActiveProjectId(null);
    setCurrentConversationId(null);
    setMessages([]);
    setCurrentPage('chat');
    setInput(typeof prompt === 'string' ? prompt : '');
  };

  const handleAssignToProject = async (conversationId, projectId) => {
    try {
      await assignConversationToProject(conversationId, projectId);
      setConversations(prev => prev.filter(c => c.id !== conversationId));
      loadProjectConvos(projectId);
      if (currentConversationId === conversationId) setActiveProjectId(projectId);
    } catch (err) {
      reportError("Couldn't move the chat.", err);
    }
  };

  const handleRemoveFromProject = async (conversationId) => {
    try {
      await unassignConversationFromProject(conversationId);
      setProjectConversations(prev => {
        const next = {};
        for (const [pid, convos] of Object.entries(prev)) {
          next[pid] = convos.filter(c => c.id !== conversationId);
        }
        return next;
      });
      if (currentConversationId === conversationId) setActiveProjectId(null);
      loadConversations();
    } catch (err) {
      reportError("Couldn't move the chat out of the project.", err);
    }
  };

  // Sidebar chats are standalone; the project page passes its own id.
  const openConversation = useCallback(async (conversationId, projectId = null) => {
    if (!store) return;
    abortRef.current?.abort();
    abortRef.current = null;
    const revision = ++chatRevision.current;
    setIsTyping(false);
    setStreamStatus(null);
    setTemporaryStore(null);
    setCurrentConversationId(conversationId);
    setActiveProjectId(projectId);
    setMessages([]);
    setCurrentPage('chat');
    setLoadingMessages(true);

    try {
      const msgs = await store.listMessages({ conversationId, limit: 30 });
      if (revision !== chatRevision.current) return;
      const mapped = msgs.map(m => ({
        id: m.id,
        text: m.content,
        sender: m.role === 'user' ? 'user' : 'bot',
        created_at: m.created_at,
        citations: m.citations,
      }));
      setMessages(mapped);
      setHasMoreMessages(msgs.length === 30);
    } catch (err) {
      reportError("Couldn't open that chat.", err);
    } finally {
      if (revision === chatRevision.current) setLoadingMessages(false);
    }
  }, [store, reportError, setCurrentPage]);

  const loadOlderMessages = useCallback(async () => {
    if (!store || !currentConversationId || !hasMoreMessages || loadingMessages) return;
    const revision = chatRevision.current;
    setLoadingMessages(true);

    try {
      const oldest = messages[0];
      const cursor = oldest?.created_at || null;
      const older = await store.listMessages({ conversationId: currentConversationId, limit: 30, cursor });
      if (revision !== chatRevision.current) return;
      const mapped = older.map(m => ({
        id: m.id,
        text: m.content,
        sender: m.role === 'user' ? 'user' : 'bot',
        created_at: m.created_at,
        citations: m.citations,
      }));
      setMessages(prev => [...mapped, ...prev]);
      setHasMoreMessages(older.length === 30);
    } catch (err) {
      reportError("Couldn't load earlier messages.", err);
    } finally {
      if (revision === chatRevision.current) setLoadingMessages(false);
    }
  }, [store, currentConversationId, hasMoreMessages, loadingMessages, messages, reportError]);

  // The shared tail of every assistant turn. Send, regenerate and
  // edit-and-resubmit differ only in how they prepare the thread, so the
  // request, the persistence and the error handling live here once instead of
  // three times.
  //
  // `prepare` runs inside the try, so a failure while creating the conversation
  // or truncating the thread lands in the same catch it always did. It returns
  // everything the turn needs, including the placeholder id it just pushed --
  // minting that here instead would reorder handleRegenerate's 'ack' mark.
  //
  // These were three near-identical copies that had already drifted: only two
  // of them recovered when the placeholder row was gone, and they marked
  // 'assistant_saved' at different points. Both are reconciled below.
  const runAssistantTurn = async ({ turn, prepare }) => {
    const chatStore = temporaryStore || store;
    if (chatPaused.current || quotaBlocked) return;
    const revision = chatRevision.current;
    // Hoisted so the catch knows whether the answer finished streaming (a save
    // failure) or was cut off (a stream failure).
    let streamFinished = false;
    try {
      const {
        conversationId,
        context,
        tempId,
        userSave = null,
      } = await prepare();
      if (revision !== chatRevision.current || chatPaused.current) return;

      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const manualBehavior = await chatStore.resolveBehavior(activeProjectId, conversationId).catch(() => null);
      if (controller.signal.aborted || revision !== chatRevision.current) return;
      // Task 1/4 Notebook RAG-lite: notes are User Layer (read-only,
      // client-side only — no embeddings, no server writes).
      // General first, then the active project, then standalone notes (most
      // recently edited first), then the remaining projects, sharing
      // NOTEBOOK_RAG_BUDGET. Selected slices travel via notes_context so
      // token_budget trims them last.
      let notesContext = '';
      if (!temporaryStore) try {
        const lastUser = [...context].reverse().find((m) => m?.role === 'user')?.content || '';
        const PER_NOTEBOOK_CAP = 1500;
        const MIN_SLICE = 200;
        const candidates = [];
        if ((generalNotes || '').trim()) {
          candidates.push({ label: 'General', text: generalNotes });
        }
        let notebookProjectId = activeProjectId || null;
        if (!notebookProjectId && conversationId) {
          for (const [pid, list] of Object.entries(projectConversations || {})) {
            if ((list || []).some((c) => c.id === conversationId)) { notebookProjectId = pid; break; }
          }
        }
        const orderedProjects = [...(projects || [])].sort((a, b) =>
          (a.id === notebookProjectId ? -1 : b.id === notebookProjectId ? 1 : 0)
        );
        // The project this chat belongs to first, then the student's standalone
        // notebooks (most recently edited first), then the remaining projects.
        const activeNotebookProject = orderedProjects.find((p) => p.id === notebookProjectId);
        if ((activeNotebookProject?.description || '').trim()) {
          candidates.push({
            label: activeNotebookProject.name || 'Project',
            text: activeNotebookProject.description,
          });
        }
        for (const notebook of [...(notebooks || [])].sort((a, b) =>
          (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
        )) {
          if ((notebook.markdown || '').trim()) {
            const folderName = notebook.folderId
              ? (folders || []).find((folder) => folder.id === notebook.folderId)?.name
              : '';
            candidates.push({
              label: folderName
                ? `${folderName} / ${notebook.title || 'Note'}`
                : notebook.title || 'Note',
              text: notebook.markdown,
            });
          }
        }
        for (const p of orderedProjects) {
          if (p.id === notebookProjectId) continue;
          if ((p.description || '').trim()) candidates.push({ label: p.name || 'Project', text: p.description });
        }
        let used = 0;
        const blocks = [];
        for (const c of candidates) {
          const remaining = NOTEBOOK_RAG_BUDGET - used;
          if (remaining < MIN_SLICE) break;
          const sel = selectNotebookContext(lastUser, c.text, Math.min(PER_NOTEBOOK_CAP, remaining));
          if (sel.matched && sel.text) {
            blocks.push(buildNotebookMemoryBlock(c.label, sel.text));
            used += sel.text.length;
          }
        }
        if (blocks.length) notesContext = blocks.join('\n\n');
      } catch { /* notebook is best-effort; never fail the turn */ }
      turn.mark('context_ready');
      let fullResponse = '';
      const assistantMeta = await sendMessage({
        messages: context,
        model: selectedModel,
        signal: controller.signal,
        behavior: manualBehavior,
        notesContext,
        memoryMode: temporaryStore ? 'temporary' : chatMemory?.id === conversationId && !chatMemory.enabled ? 'off' : 'on',
        conversationId: can.memory && !temporaryStore ? conversationId : undefined,
        projectId: can.memory && !temporaryStore ? activeProjectId : undefined,
        memoryOperationId: can.memory && !temporaryStore && userSave ? crypto.randomUUID() : undefined,
        audience: audience.id,
        onStatus: (status) => {
          if (revision === chatRevision.current) setStreamStatus(status);
        },
        onChunk: (chunk) => {
          if (revision !== chatRevision.current) return;
          fullResponse += chunk;
          setMessages(prev => prev.map(m => m.id === tempId ? { ...m, text: m.text + chunk } : m));
        },
        onReplace: (text) => {
          if (revision !== chatRevision.current) return;
          fullResponse = text;
          setMessages(prev => prev.map(m => m.id === tempId ? { ...m, text } : m));
        },
      });

      if (controller.signal.aborted || revision !== chatRevision.current) return;
      streamFinished = true;
      const citations = Array.isArray(assistantMeta?.sources) ? assistantMeta.sources : [];
      setMessages(prev => prev.map(m => m.id === tempId ? { ...m, citations } : m));

      // Persist the assistant message after the user's (created_at orders the
      // thread). Regenerate has no new user row to wait for.
      const savedUser = userSave ? await userSave : null;
      if (controller.signal.aborted || revision !== chatRevision.current) return;
      const assistantRow = await chatStore.insertMessage({
        conversationId,
        role: 'assistant',
        content: fullResponse,
        citations,
      });
      if (controller.signal.aborted || revision !== chatRevision.current) return;
      turn.mark('assistant_saved');

      chatStore.logFeedback({
        responseId:       assistantRow.id,
        conversationId,
        behaviorSnapshot: manualBehavior,
        validatorsRun:    assistantMeta?.validatorsRun    ?? [],
        validatorsPassed: assistantMeta?.validatorsPassed ?? true,
        repairsApplied:   assistantMeta?.repairsApplied   ?? [],
        modelUsed:        selectedModel,
      }).catch(() => {});

      if (assistantMeta?.memoryReceipt && savedUser) {
        void changeMemory('register', {
          conversation_id: conversationId, message_id: savedUser.id, assistant_message_id: assistantRow.id,
          receipt: assistantMeta.memoryReceipt,
        }).catch(() => {});
      }

      // Replace temp message with persisted one
      setMessages(prev => prev.map(m => m.id === tempId
        ? { ...m, id: assistantRow.id, viewId: tempId, created_at: assistantRow.created_at, memoryAction: assistantMeta?.memoryAction }
        : m));

      if (!temporaryStore) patchConversation(conversationId, {
        last_message_preview: previewFor(fullResponse),
        updated_at: assistantRow.created_at,
      });
      turn.finish({
        outcome: 'ok',
        requestId: assistantMeta?.requestId,
        model: selectedModel,
        stream: assistantMeta?.timings,
      });
    } catch (err) {
      turn.finish({
        outcome: err.name === 'AbortError' ? 'aborted' : 'error',
        requestId: err.requestId,
        model: selectedModel,
        stream: err.timings,
      });
      if (err.name === 'AbortError' || revision !== chatRevision.current) return;

      if (err.code === 'quota') {
        setQuotaBlocked({
          message: err.message,
          limit: err.limit ?? null,
          resetAt: err.resetAt || null,
        });
        // The locked composer carries the message. Drop the empty assistant
        // placeholder rather than repeating the same quota text in the thread.
        setMessages(prev => {
          const last = prev[prev.length - 1];
          return last?.sender === 'bot' && !last.text?.trim() ? prev.slice(0, -1) : prev;
        });
        return;
      }

      // Patch the placeholder while it is still the last message; append a
      // fresh row if it never got pushed or has already been replaced.
      // Regenerate used to only patch by id, so an error that arrived after the
      // placeholder went away was silent.
      // Text that is already on screen (a prefix card, a partial answer) is
      // kept and the error goes below it; only an empty placeholder is replaced.
      const notice = streamFinished
        ? `**Not saved:** ${err.message}`
        : `**Error:** ${err.message}`;
      setMessages(prev => {
        const last = prev[prev.length - 1];
        if (last?.sender === 'bot') {
          return prev.map(m => {
            if (m.id !== last.id) return m;
            return m.text && m.text.trim()
              ? { ...m, text: `${m.text}\n\n---\n${notice}` }
              : { ...m, text: notice };
          });
        }
        return [
          ...prev,
          {
            id: `err-${Date.now()}`,
            text: notice,
            sender: 'bot',
          },
        ];
      });
    } finally {
      if (revision === chatRevision.current) {
        setIsTyping(false);
        setStreamStatus(null);
        abortRef.current = null;
      }
    }
  };

  const handleSend = async () => {
    const turnStore = temporaryStore || store;
    if (!input.trim() || !store || chatPaused.current || quotaBlocked) return;
    const revision = chatRevision.current;
    const turn = startTurn('send');

    const userText = input.trim();

    setInput('');
    setIsTyping(true);
    setStreamStatus('received');

    await runAssistantTurn({
      turn,
      prepare: async () => {
        // Echo the user's own message before touching the network. This used to
        // sit behind two awaited Supabase round trips (create conversation, then
        // insert message + preview update), so the message the user just typed
        // took 2-3 network hops to appear.
        const tempUserId = `temp-user-${Date.now()}`;
        const userMsg = {
          id: tempUserId,
          text: userText,
          sender: 'user',
          created_at: new Date().toISOString(),
        };
        setMessages(prev => [...prev, userMsg]);
        turn.mark('ack');

        let convoId = currentConversationId;

        if (!convoId) {
          const creation = turnStore.createConversation(null, activeProjectId, audience.id);
          pendingChatCreation.current = creation;
          let convo;
          try {
            convo = await creation;
          } finally {
            if (pendingChatCreation.current === creation) pendingChatCreation.current = null;
          }
          if (revision !== chatRevision.current || chatPaused.current) throw new DOMException('Chat paused', 'AbortError');
          convoId = convo.id;
          setChatModes(previous => {
            if (!previous.has(null)) return previous;
            const next = new Map(previous).set(convo.id, previous.get(null));
            next.delete(null);
            return next;
          });
          setCurrentConversationId(convoId);

          if (!temporaryStore && activeProjectId) {
            setProjectConversations(prev => ({
              ...prev,
              [activeProjectId]: [convo, ...(prev[activeProjectId] || [])],
            }));
          } else if (!temporaryStore) {
            setConversations(prev => [convo, ...prev]);
          }
        }

        // Save the user's message alongside the chat request rather than before
        // it: the model doesn't need the saved row, and awaiting it here added
        // 200-600 ms to every answer. It is awaited before the assistant's row
        // is inserted, so the two still land in order.
        const userSave = turnStore.insertMessage({
          conversationId: convoId,
          role: 'user',
          content: userText,
        }).then(userRow => {
          turn.mark('user_saved');

          // Reconcile the optimistic row with the persisted one.
          setMessages(prev =>
            prev.map(m =>
              m.id === tempUserId
                ? { ...m, id: userRow.id, created_at: userRow.created_at }
                : m
            )
          );
          if (!temporaryStore) patchConversation(convoId, {
            last_message_preview: previewFor(userText),
            updated_at: userRow.created_at,
          });

          if (!temporaryStore) store.autoTitle(convoId, userText, generateTitle)
            .then(title => {
              if (title) patchConversation(convoId, { title });
            })
            .catch(() => {});

          return userRow;
        });
        // Awaited in runAssistantTurn; this only stops an early failure from
        // being reported as unhandled while the answer streams.
        userSave.catch(() => {});

        const currentMessages = [...messages, userMsg];
        const context = currentMessages.slice(-20).map(m => ({
          role: m.sender === 'user' ? 'user' : 'assistant',
          content: m.text,
        }));

        const tempId = `temp-${Date.now()}`;
        setMessages(prev => [...prev, { id: tempId, text: '', sender: 'bot' }]);

        return { conversationId: convoId, context, tempId, userSave };
      },
    });
  };

  const handleRegenerate = async () => {
    const turnStore = temporaryStore || store;
    if (!currentConversationId || !store || isTyping || chatPaused.current) return;

    const lastBotIdx = [...messages].reverse().findIndex(m => m.sender === 'bot');
    if (lastBotIdx === -1) return;

    const botIdx = messages.length - 1 - lastBotIdx;
    const botMsg = messages[botIdx];

    let userMsg = null;
    for (let i = botIdx - 1; i >= 0; i--) {
      if (messages[i].sender === 'user') {
        userMsg = messages[i];
        break;
      }
    }
    if (!userMsg) return;
    const turn = startTurn('regenerate');

    if (
      botMsg.id &&
      !String(botMsg.id).startsWith('temp-') &&
      !String(botMsg.id).startsWith('err-')
    ) {
      try {
        await turnStore.deleteMessage(botMsg.id);
      } catch {
        // best-effort delete; continue regenerating even if the row is gone
      }
    }

    setMessages(prev => prev.filter(m => m.id !== botMsg.id));
    setIsTyping(true);
    setStreamStatus('received');

    await runAssistantTurn({
      turn,
      prepare: async () => {
        const context = messages
          .slice(0, botIdx)
          .slice(-20)
          .map(m => ({
            role: m.sender === 'user' ? 'user' : 'assistant',
            content: m.text,
          }));

        const tempId = `temp-${Date.now()}`;
        setMessages(prev => [...prev, { id: tempId, text: '', sender: 'bot' }]);
        turn.mark('ack');

        // No userSave: regenerating reuses the user's existing message, so
        // there is no new row to insert or wait for.
        return {
          conversationId: currentConversationId,
          context,
          tempId,
        };
      },
    });
  };

  const handleEditAndResubmit = async (msgId, newText) => {
    const turnStore = temporaryStore || store;
    if (!currentConversationId || !store || isTyping || chatPaused.current) return;

    const msgIdx = messages.findIndex(m => m.id === msgId);
    if (msgIdx === -1) return;
    const originalMsg = messages[msgIdx];
    const turn = startTurn('edit');

    // Show the edited message at once, as send does; the database catches up.
    const preceding = messages.slice(0, msgIdx);
    const tempUserId = `temp-user-${Date.now()}`;
    const userMsg = {
      id: tempUserId,
      text: newText,
      sender: 'user',
      created_at: new Date().toISOString(),
    };
    setMessages([...preceding, userMsg]);
    turn.mark('ack');
    setIsTyping(true);
    setStreamStatus('received');

    await runAssistantTurn({
      turn,
      prepare: async () => {
        // The old message and everything after it must be gone before the
        // edited one is inserted: the delete matches created_at >= the
        // original's.
        if (originalMsg.created_at) {
          try {
            await turnStore.deleteMessagesAfter(currentConversationId, originalMsg.created_at);
          } catch {
            // best-effort cleanup; local state is the source of truth here
          }
        }

        // As in handleSend: saved alongside the chat request, awaited before
        // the assistant's row.
        const userSave = turnStore.insertMessage({
          conversationId: currentConversationId,
          role: 'user',
          content: newText,
        }).then(userRow => {
          turn.mark('user_saved');
          setMessages(prev =>
            prev.map(m =>
              m.id === tempUserId
                ? { ...m, id: userRow.id, created_at: userRow.created_at }
                : m
            )
          );
          return userRow;
        });
        userSave.catch(() => {});

        const context = [...preceding, userMsg].slice(-20).map(m => ({
          role: m.sender === 'user' ? 'user' : 'assistant',
          content: m.text,
        }));

        const tempId = `temp-${Date.now()}`;
        setMessages(prev => [...prev, { id: tempId, text: '', sender: 'bot' }]);

        return {
          conversationId: currentConversationId,
          context,
          tempId,
          userSave,
        };
      },
    });
  };

  const handleSuggestionClick = (text) => {
    setInput(text);
  };

  // ── Feedback vote (thumbs-up / thumbs-down on bot messages) ──────────────
  const handleFeedback = useCallback((msgId, type) => {
    if (!store || !type || temporaryStore) return;
    store.voteFeedback(msgId, type).catch(() => {});
  }, [store, temporaryStore]);

  // ── New chat ──────────────────────────────────────────────
  const startNewChat = () => {
    if (temporaryStore) {
      abortRef.current?.abort();
      chatRevision.current += 1;
      setIsTyping(false);
      setStreamStatus(null);
      setInput('');
    }
    setTemporaryStore(null);
    forgetChatMode(null);
    setCurrentConversationId(null);
    setActiveProjectId(null);
    setMessages([]);
    setCurrentPage('chat');
  };

  const handleRenameConversation = async (convoId, newTitle) => {
    try {
      await store.renameConversation(convoId, newTitle);
      setConversations(prev =>
        prev.map(c => (c.id === convoId ? { ...c, title: newTitle } : c))
      );
      setProjectConversations(prev => {
        const next = {};
        for (const [pid, convos] of Object.entries(prev)) {
          next[pid] = convos.map(c => (c.id === convoId ? { ...c, title: newTitle } : c));
        }
        return next;
      });
    } catch (err) {
      reportError("Couldn't rename the chat.", err);
    }
  };

  const handleDeleteConversation = async (convoId, forget = null) => {
    if (can.memory && memoryFeatures.recall && forget === null) {
      try {
        const { learned_count } = await loadChatMemory(convoId);
        if (learned_count > 0) {
          setForgetChat({ id: convoId, count: learned_count });
          return;
        }
      } catch (err) {
        reportError("Couldn't check memory for this chat.", err);
        return;
      }
    }
    try {
      if (can.memory) await changeMemory('delete_chat', { conversation_id: convoId, forget: Boolean(forget) });
      else await store.deleteConversation(convoId);
      forgetChatMode(convoId);
      setConversations(prev => prev.filter(c => c.id !== convoId));
      setProjectConversations(prev => {
        const next = {};
        for (const [pid, convos] of Object.entries(prev)) {
          next[pid] = convos.filter(c => c.id !== convoId);
        }
        return next;
      });
      if (currentConversationId === convoId) {
        setCurrentConversationId(null);
        setMessages([]);
      }
    } catch (err) {
      reportError("Couldn't delete the chat.", err);
    }
  };

  /**
   * Start a guest session.
   *
   * Throws are surfaced through `authError` on the login screen rather than
   * swallowed: a "Continue as guest" button that silently does nothing is
   * worse than a message saying why.
   */
  const handleContinueAsGuest = async () => {
    setAuthError('');
    setAuthNotice('');
    const session = await startGuestSession();
    clearEphemeralStore();
    setGuest({ id: session.guestId });
  };

  const resetChatState = useCallback((deletedChatId = null) => {
    setTemporaryStore(null);
    setChatMemory(null);
    setMemoryOffer(null);
    setMemoryTabRequest(false);
    setForgetChat(null);
    chatRevision.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setConversations([]);
    setCurrentConversationId(null);
    setChatModes(previous => {
      if (!deletedChatId) return new Map();
      const remaining = new Map(previous);
      remaining.delete(deletedChatId);
      remaining.delete(null);
      return remaining;
    });
    setProjectConversations({});
    setHasMoreMessages(false);
    setHasMoreConversations(false);
    setLoadingMessages(false);
    setIsTyping(false);
    setStreamStatus(null);
    setInput('');
    setScopedPanel({ open: false, scope: null, scopeId: null, scopeLabel: '' });
    setScopedBehavior(null);
  }, []);

  const resetSignedOut = useCallback((preserveBookmark = false) => {
    activeAccount.current = null;
    clearAuthToken();
    clearEphemeralStore();
    endGuestSession();
    chatPaused.current = false;
    resetChatState();
    setGuest(null);
    setUser(null);
    setProfile(null);
    if (!preserveBookmark) {
      setCurrentPage('chat', true);
      setNotice(null);
    }
    setProjects([]);
    behaviorOwner.current = null;
    setBehaviorState(null);
    setPreferenceState(null);
    setOpenProjectId(null);
    setActiveProjectId(null);
    setNotesView('home');
    setNotesKey(GENERAL_KEY);
  }, [resetChatState, setCurrentPage]);

  useEffect(() => {
    let alive = true;
    let deferredWork;
    const startupTimeout = setTimeout(() => {
      setAuthLoading(false);
      setAuthError(error => error || 'Sign-in took too long to load. Try again.');
    }, 12000);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!alive) return;
      clearTimeout(startupTimeout);
      setAuthLoading(false);
      const nextUser = session?.user;
      if (!nextUser) {
        if (activeAccount.current) resetSignedOut();
        return;
      }

      const userId = nextUser.id;
      if (deletedAccounts.current.has(userId) || deletingAccount.current === userId) return;
      const accessError = sessionAccessError(nextUser);
      if (accessError) {
        resetSignedOut(!activeAccount.current);
        setAuthNotice('');
        setAuthError(accessError);
        clearTimeout(deferredWork);
        // Supabase may hold its session lock while emitting auth events.
        deferredWork = setTimeout(() => {
          if (alive && !activeAccount.current) void supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        }, 0);
        return;
      }

      const changedAccount = activeAccount.current !== userId;
      if (changedAccount) {
        resetSignedOut(!activeAccount.current);
        activeAccount.current = userId;
      }
      primeAuthToken(session);
      if (!changedAccount && event !== 'USER_UPDATED') return;
      setUser(nextUser);
      setAuthError('');
      setAuthNotice('');
    });

    return () => {
      alive = false;
      clearTimeout(startupTimeout);
      clearTimeout(deferredWork);
      subscription.unsubscribe();
    };
  }, [resetSignedOut]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const isCurrent = () => active && activeAccount.current === user.id && deletingAccount.current !== user.id;
    ensureProfile(user)
      .then((row) => {
        if (!isCurrent()) return;
        if (row?.id === user.id) setProfile(row);
        else setProfileFailure({ user, attempt: profileAttempt });
      })
      .catch((error) => {
        if (!isCurrent()) return;
        console.warn('Profile sync warning:', error?.message || error);
        setProfileFailure({ user, attempt: profileAttempt });
      });
    return () => { active = false; };
  }, [user, profileAttempt]);

  const signOut = async (scope) => {
    if (signOutPending.current) throw new Error('Sign-out is already in progress.');
    signOutPending.current = true;
    try {
      const userId = activeAccount.current;
      if (!userId && scope === 'global') throw new Error('An active account is required.');
      if (currentPage === 'notes') flushSync(() => setCurrentPage('chat'));
      await Promise.race([store?.flushNotes(), new Promise((resolve) => setTimeout(resolve, 3000))]);
      if (userId) {
        if (activeAccount.current !== userId) throw new Error('The active account changed.');
        const { error } = await supabase.auth.signOut({ scope });
        if (error) {
          if (!activeAccount.current) setAuthError('There was a problem ending your session on the server.');
          throw error;
        }
      }
      resetSignedOut();
      setAuthError('');
      setAuthNotice(scope === 'global' ? 'Signed out on all devices.' : '');
    } finally {
      signOutPending.current = false;
    }
  };

  const handleLogout = () => signOut('local').catch(error => {
    if (activeAccount.current) reportError('Couldn’t sign out. Try again.', error);
  });

  const finishDeletedAccount = useCallback(async (userId, broadcast = false) => {
    deletedAccounts.current.add(userId);
    const cleaned = clearDeletedAccountData(userId);
    if (broadcast) publishAccountEvent('account_deleted', userId);
    if (activeAccount.current && activeAccount.current !== userId) return;
    resetSignedOut();
    setAuthError('');
    setAuthNotice('Your account was deleted.');
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
      if (!cleaned) setAuthError('Some browser data could not be cleared.');
    } catch {
      let clearedAuth = false;
      try {
        if (!activeAccount.current && supabaseAuthStorageKey) {
          for (const suffix of ['', '-code-verifier', '-user']) localStorage.removeItem(supabaseAuthStorageKey + suffix);
          clearedAuth = true;
        }
      } catch { /* Report storage failure below. */ }
      if (!cleaned || !clearedAuth) setAuthError('Some browser data could not be cleared.');
    }
  }, [resetSignedOut]);

  useEffect(() => {
    if (temporaryStore && currentPage !== 'chat') {
      // Normal page navigation must not carry a temporary transcript along.
      abortRef.current?.abort();
      chatRevision.current += 1;
      queueMicrotask(() => {
        setTemporaryStore(null);
        setCurrentConversationId(null);
        setMessages([]);
        setInput('');
        setIsTyping(false);
        setStreamStatus(null);
      });
    }
  }, [temporaryStore, currentPage]);

  const onAccountMutationStart = async (kind, userId) => {
    chatPaused.current = true;
    abortRef.current?.abort();
    if (kind === 'account') deletingAccount.current = userId;
    await pendingChatCreation.current?.catch(() => {});
  };

  const onAccountMutationEnd = async (kind, userId, { confirmed, uncertain }) => {
    if (kind === 'account') {
      if (confirmed) await finishDeletedAccount(userId, true);
      deletingAccount.current = null;
    } else if (activeAccount.current === userId && (confirmed || uncertain)) {
      resetChatState();
      if (confirmed) publishAccountEvent('chats_deleted', userId);
      void loadConversations();
      if (openProjectId) void loadProjectConvos(openProjectId);
    }
    chatPaused.current = false;
  };

  useEffect(() => {
    const syncAccount = (event) => {
      const change = event.key === ACCOUNT_EVENT_KEY && readAccountEvent(event.newValue);
      if (!change || change.userId !== user?.id) return;
      if (change.kind === 'account_deleted') void finishDeletedAccount(change.userId);
      if (change.kind === 'chats_deleted') {
        resetChatState();
        void loadConversations();
        if (openProjectId) void loadProjectConvos(openProjectId);
      }
    };
    window.addEventListener('storage', syncAccount);
    return () => window.removeEventListener('storage', syncAccount);
  }, [user?.id, openProjectId, finishDeletedAccount, loadConversations, loadProjectConvos, resetChatState, temporaryStore]);

  useEffect(() => {
    if (!user?.id) return;
    const reconcileChats = async () => {
      if (chatPaused.current || activeAccount.current !== user.id) return;
      const revision = chatRevision.current;
      if (currentConversationId && !temporaryStore) {
        const { data, error } = await supabase.from('conversations').select('id')
          .eq('id', currentConversationId).maybeSingle();
        if (revision !== chatRevision.current || activeAccount.current !== user.id) return;
        if (!error && !data) resetChatState(currentConversationId);
      }
      void loadConversations();
      if (openProjectId) void loadProjectConvos(openProjectId);
    };
    window.addEventListener('focus', reconcileChats);
    return () => window.removeEventListener('focus', reconcileChats);
  }, [user?.id, currentConversationId, openProjectId, loadConversations, loadProjectConvos, resetChatState, temporaryStore]);

  if (authLoading || (waitingForFeatureProfile && !featureProfileFailed)) {
    return (
      <div role="status" className="min-h-screen flex flex-col items-center justify-center bg-bg-main text-text-primary">
        <p className="px-5 text-center font-display text-3xl font-semibold tracking-tight sm:text-4xl">SJSU Student Support</p>
        <p className="mt-4 font-display italic text-text-secondary">Opening…</p>
      </div>
    );
  }

  if (!principal) {
    return (
      <Login
        onContinueAsGuest={handleContinueAsGuest}
        authError={authError}
        authNotice={authNotice}
      />
    );
  }

  if (featureProfileFailed) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-bg-main text-text-primary">
        <p role="alert">Couldn’t load your profile.</p>
        <button type="button" className="rounded-md px-3 py-2 underline" onClick={() => setProfileAttempt(attempt => attempt + 1)}>
          Try again
        </button>
        <button type="button" className="rounded-md px-3 py-2 underline" onClick={() => setCurrentPage('chat', true)}>
          Back to chat
        </button>
      </div>
    );
  }

  // The account's profile decides whether to show onboarding.
  if (user && profile && !profile.onboarded_at) {
    return <Onboarding user={user} profile={profile} onDone={applyProfile} />;
  }

  const manageMemory = () => {
    setMemoryTabRequest(true);
    setCurrentPage('settings');
  };
  const showSettings = currentPage === 'settings' && can.settings;

  return (
    <div className="relative flex h-dvh text-text-primary font-sans overflow-hidden transition-colors duration-300 bg-bg-main">
      {/* Phones: the sidebar is a drawer over a dimmed page. */}
      {navOpen && !showSettings && (
        <div aria-hidden="true" onClick={() => setNavOpen(false)} className="fixed inset-0 z-30 bg-[#0E1B2C]/45 md:hidden" />
      )}
      <div className={showSettings ? 'hidden' : 'contents'}>
      <Sidebar
        open={navOpen}
        onClose={() => setNavOpen(false)}
        startNewChat={closingNav(startNewChat)}
        isDarkMode={isDarkMode}
        setIsDarkMode={chooseDarkMode}
        onSettingsClick={closingNav(() => { setMemoryTabRequest(false); setCurrentPage('settings'); })}
        onInternAlertsClick={closingNav(() => setCurrentPage('intern-alerts'))}
        onResumeClick={closingNav(() => setCurrentPage('resume'))}
        onNotesClick={closingNav(() => { setNotesView('home'); setCurrentPage('notes'); })}
        onRegistrationClick={closingNav(() => setCurrentPage('registration'))}
        onTeachingCalendarClick={closingNav(() => setCurrentPage('teaching-calendar'))}
        onTeachingResourcesClick={closingNav(() => setCurrentPage('teaching-resources'))}
        onFacultyHoursClick={closingNav(() => setCurrentPage('faculty-hours'))}
        onDegreeProgressClick={closingNav(() => setCurrentPage('degree'))}
        onCampusMapClick={closingNav(() => { setMapFocus({ code: null, nonce: Date.now() }); setCurrentPage('map'); })}
        onLogout={handleLogout}
        user={user}
        capabilities={can}
        isGuest={principal?.kind === 'guest'}
        currentPage={currentPage}
        conversations={conversations}
        currentConversationId={currentConversationId}
        onSelectConversation={closingNav(openConversation)}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        hasMoreConversations={hasMoreConversations}
        onLoadMoreConversations={loadMoreConversations}
        projects={projects}
        onCreateProject={handleCreateProject}
        onOpenProject={closingNav(openProject)}
        currentProjectId={currentPage === 'project' ? openProjectId : currentPage === 'chat' ? activeProjectId : null}
        onAssignToProject={handleAssignToProject}
      />
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
      {/* Phones only: the way into the sidebar. */}
      {!showSettings && <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border-color bg-bg-main px-2 md:hidden">
        <button
          type="button"
          onClick={() => setNavOpen(true)}
          aria-label="Open menu"
          aria-expanded={navOpen}
          className="rounded-md p-2 text-text-primary hover:bg-bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Menu size={20} />
        </button>
        <span className="font-display text-[17px] font-semibold tracking-tight">SJSU Student Support</span>
      </div>}
      <div className="relative flex min-h-0 flex-1">

      {/* Capability-checked as well as hidden in the sidebar: the entry points
          are gone for a guest, but currentPage is state that survives a
          principal change, so the page itself must refuse too. */}
      {showSettings ? (
        <Settings
          key={principal.id}
          onBack={() => setCurrentPage('chat')}
          capabilities={can}
          memoryFeatures={memoryFeatures}
          initialSection={memoryTabRequest ? 'memory' : null}
          projects={projects}
          onOpenMemorySource={(id, projectId) => { void openConversation(id, projectId); }}
          user={user}
          audience={audience}
          appRole={appRole}
          onProfileChange={applyProfile}
          behaviorSettings={behaviorSettings}
          onUpdateBehavior={handleUpdateBehavior}
          onClearBehavior={handleClearBehavior}
          chatPreferences={chatPreferences}
          onChatPreference={changeChatPreference}
          onSignOut={signOut}
          dataControls={can.accountDeletion ? {
            onSignOut: handleLogout,
            onMutationStart: onAccountMutationStart,
            onMutationEnd: onAccountMutationEnd,
          } : null}
        />
      ) : currentPage === 'intern-alerts' && can.internAlerts ? (
        <InternJobsAlertsPage
          onBack={() => setCurrentPage('chat')}
          onOpenResume={can.resume ? () => setCurrentPage('resume') : undefined}
          userName={
            principal?.kind === 'guest'
              ? ''
              : (user?.user_metadata?.full_name || user?.user_metadata?.name || '')
                  .trim()
                  .split(/\s+/)[0]
          }
          major={profile?.major || ''}
        />
      ) : currentPage === 'resume' && can.resume ? (
        <Suspense fallback={<div className="flex-1 bg-bg-main" />}>
          <ResumePage
            user={user}
            onBack={() => setCurrentPage('chat')}
            onTailor={handlePrepJob}
            onOpenJobBoard={can.internAlerts ? () => setCurrentPage('intern-alerts') : undefined}
          />
        </Suspense>
      ) : currentPage === 'teaching-calendar' && can.teachingCalendar ? (
        <TeachingCalendarPage onBack={() => setCurrentPage('chat')} />
      ) : currentPage === 'teaching-resources' && can.teachingResources ? (
        <TeachingResourcesPage onBack={() => setCurrentPage('chat')} />
      ) : currentPage === 'registration' && can.registrationInfo ? (
        <RegistrationInfoPage
          key={user?.id ?? 'guest'}
          storageOwner={user?.id ?? 'guest'}
          onBack={() => setCurrentPage('chat')}
          onOpenMap={can.campusMap ? (code) => { setMapFocus({ code, nonce: Date.now() }); setCurrentPage('map'); } : undefined}
        />
      ) : currentPage === 'faculty-hours' && can.facultyHours ? (
        <Suspense fallback={<div className="flex-1 bg-bg-main" />}>
          <FacultyHoursPage
            canRequestAppointment={principal?.kind === 'user'}
            onBack={() => setCurrentPage('chat')}
            onOpenMap={can.campusMap ? (code) => { setMapFocus({ code, nonce: Date.now() }); setCurrentPage('map'); } : undefined}
          />
        </Suspense>
      ) : currentPage === 'map' && can.campusMap ? (
        <Suspense fallback={<div className="flex-1 bg-bg-main" />}>
          <CampusMapPage key={mapFocus.nonce} focusCode={mapFocus.code} showFood={Boolean(can.nearbyDining)} onBack={() => setCurrentPage('chat')} />
        </Suspense>
      ) : currentPage === 'notes' && can.notes ? (
        <Suspense fallback={<div className="flex-1 bg-bg-main" />}>
          {notes.status !== 'ready' ? (
            <div role="status" className="flex-1 bg-bg-main p-8 text-center text-sm text-text-secondary">
              {notes.status === 'loading' ? 'Loading notes…' : (
                <>
                  Couldn’t load your notes.{' '}
                  <button type="button" onClick={notes.reload} className="font-medium text-primary hover:underline">
                    Try again
                  </button>
                </>
              )}
            </div>
          ) : notesView === 'document' ? (
            <NotesPage
              key={notesKey}
              initialKey={notesKey}
              notebooks={notebooks}
              folders={folders}
              onSaveNotebook={notes.saveNotebook}
              onRenameNotebook={notes.renameNotebook}
              generalNotes={generalNotes}
              onSaveGeneral={notes.saveGeneral}
              onAskGeneral={handleAskGeneralNotes}
              audience={audience?.id}
              onBack={handleNotesBack}
            />
          ) : (
            <NotesHomePage
              generalNotes={generalNotes}
              notebooks={notebooks}
              folders={folders}
              onOpenNotebook={handleOpenNotebook}
              onNewNotebook={handleNewNotebook}
              onRenameNotebook={notes.renameNotebook}
              onDeleteNotebook={handleDeleteNotebook}
              onMoveNotebook={notes.moveNotebook}
              onCreateFolder={notes.createFolder}
              onRenameFolder={notes.renameFolder}
              onDeleteFolder={notes.deleteFolder}
              onAskAll={handleAskGeneralNotes}
              saved={can.savedNotes}
              audience={audience?.id}
            />
          )}
        </Suspense>
      ) : currentPage === 'project' && can.projects && openProjectId ? (
        <Suspense fallback={<div className="flex-1 bg-bg-main" />}>
          <ProjectPage
            key={openProjectId}
            project={projects.find(p => p.id === openProjectId)}
            chats={projectConversations[openProjectId]}
            onBack={() => setCurrentPage('chat')}
            onOpenChat={(id) => openConversation(id, openProjectId)}
            onNewChat={() => handleNewChatInProject(openProjectId)}
            onRename={handleRenameProject}
            onSaveNotes={handleSaveProjectNotes}
            onAskNotes={handleAskProjectNotes}
            audience={audience?.id}
            onDelete={handleDeleteProject}
            onRenameChat={handleRenameConversation}
            onRemoveChat={handleRemoveFromProject}
            onDeleteChat={handleDeleteConversation}
            onProjectMemory={can.memory && memoryFeatures.summaries ? async enabled => {
              await changeMemory('project_mode', { project_id: openProjectId, enabled });
              setProjects(items => items.map(item => item.id === openProjectId ? { ...item, use_account_memory: enabled } : item));
            } : undefined}
            onEditStyle={() => {
              const p = projects.find(x => x.id === openProjectId);
              handleOpenProjectBehavior(openProjectId, p?.name || 'Project');
            }}
            loadStyle={loadProjectStyle}
            styleVersion={scopedPanel.open}
          />
        </Suspense>
      ) : currentPage === 'degree' && can.degreeProgress ? (
        <Suspense fallback={<div className="flex-1 bg-bg-main" />}>
          <DegreeProgressPage
            onBack={() => setCurrentPage('chat')}
            user={user}
            profile={profile}
            onOpenSettings={can.settings ? () => setCurrentPage('settings') : undefined}
          />
        </Suspense>
      ) : (
        <>
          <MainChat
            audience={audience}
            messages={messages}
            input={input}
            setInput={setInput}
            handleSend={handleSend}
            isTyping={isTyping}
            streamStatus={streamStatus}
            quotaBlocked={quotaBlocked}
            conversationId={currentConversationId}
            selectedModel={selectedModel}
            setSelectedModel={selectChatMode}
            enterToSend={chatPreferences.enterToSend}
            showSuggestions={chatPreferences.showSuggestions}
            hasMoreMessages={hasMoreMessages}
            loadingMessages={loadingMessages}
            onLoadOlderMessages={loadOlderMessages}
            onRegenerate={handleRegenerate}
            onEditAndResubmit={handleEditAndResubmit}
            onSuggestionClick={handleSuggestionClick}
            onFeedback={handleFeedback}
            temporary={Boolean(temporaryStore)}
            onTemporary={can.memory && !activeProjectId && (!currentConversationId || temporaryStore) ? () => {
              startNewChat();
              if (!temporaryStore) setTemporaryStore(createTemporaryPersistence());
            } : undefined}
            memoryEnabled={chatMemory?.id === currentConversationId ? chatMemory.enabled : true}
            onChatMemory={can.memory && !temporaryStore && currentConversationId ? async enabled => {
              try {
                await changeMemory('chat_mode', { conversation_id: currentConversationId, enabled });
                setChatMemory({ id: currentConversationId, enabled });
              } catch (err) { reportError("Couldn't change memory for this chat.", err); }
            } : undefined}
            onSaveMemory={can.memory && !temporaryStore && currentConversationId && (chatMemory?.id !== currentConversationId || chatMemory.enabled) ? async (msg, text, operationId) => {
              const updated = await changeMemory('save_message', {
                conversation_id: currentConversationId, message_id: msg.id, text, operation_id: operationId,
              });
              setMessages(items => items.map(item => item.id === msg.id ? { ...item, memoryAction: updated } : item));
            } : undefined}
            onUndoMemory={can.memory ? async msg => {
              try {
                await changeMemory('undo', { operation_id: msg.memoryAction.operation_id });
                setMessages(items => items.map(item => item.id === msg.id ? { ...item, memoryAction: null } : item));
              } catch (err) { reportError("Couldn't undo the memory change.", err); }
            } : undefined}
            onManageMemory={can.memory ? manageMemory : undefined}
            onMemoryOffer={can.memory && memoryOffer === user?.id && !temporaryStore && !currentConversationId ? async accept => {
              try {
                await changeMemory('settings', { ...(accept ? { learn_from_chats: true } : {}), dismiss_offer: true });
                setMemoryOffer(null);
                try { localStorage.setItem('memory-offer:' + user.id, 'true'); } catch { /* persisted server-side */ }
              } catch (err) { reportError("Couldn't update memory preferences.", err); }
            } : undefined}
            project={activeProjectId ? projects.find(p => p.id === activeProjectId) : null}
            onOpenProject={openProject}
            firstName={principal?.kind === 'guest' ? '' : (user?.user_metadata?.full_name || user?.user_metadata?.name || '').trim().split(/\s+/)[0]}
          />
        </>
      )}
      </div>
      </div>

      {forgetChat && (
        <dialog aria-labelledby="forget-chat-title" onCancel={() => setForgetChat(null)}
          ref={node => { if (node && !node.open) node.showModal(); }}
          className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-border-color bg-bg-surface p-5 text-text-primary backdrop:bg-black/45">
          <form className="space-y-4"
            onSubmit={event => {
              event.preventDefault();
              const forget = new FormData(event.currentTarget).get('forget') === 'on';
              const id = forgetChat.id;
              setForgetChat(null);
              void handleDeleteConversation(id, forget);
            }}>
            <h2 id="forget-chat-title" className="text-lg font-semibold">Delete chat?</h2>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="forget" /> Also forget what was learned from this chat ({forgetChat.count})
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" autoFocus className="rounded border border-border-color px-3 py-2 text-sm" onClick={() => setForgetChat(null)}>Cancel</button>
              <button type="submit" className="rounded bg-danger px-3 py-2 text-sm text-bg-surface">Delete chat</button>
            </div>
          </form>
        </dialog>
      )}
      {notice && (
        <div
          key={notice.id}
          role="alert"
          className="fixed left-1/2 top-4 z-[60] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-md border-l-4 border-danger bg-text-primary py-2.5 pl-3.5 pr-2 text-sm text-bg-main shadow-[0_8px_30px_-8px_rgba(14,27,44,0.45)]"
        >
          <span>{notice.message}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="rounded p-1 opacity-70 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Scoped Behavior Panel (project or conversation override) */}
      <ScopedBehaviorPanel
        open={scopedPanel.open}
        onClose={() => setScopedPanel(prev => ({ ...prev, open: false }))}
        scope={scopedPanel.scope}
        scopeLabel={scopedPanel.scopeLabel}
        scopedBehavior={scopedBehavior}
        onSave={handleSaveScopedBehavior}
        onClear={handleClearScopedBehavior}
        onDelete={handleDeleteScopedBehavior}
      />
    </div>
  );
}
