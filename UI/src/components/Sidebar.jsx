import { useState, useRef, useCallback } from 'react';
import {
  Plus,
  Search,
  GraduationCap,
  Calendar,
  CalendarClock,
  BookOpen,
  Briefcase,
  FileUser,
  MapPin,
  NotebookPen,
  Sun,
  Moon,
  LogOut,
  FolderPlus,
  Check,
  X,
} from 'lucide-react';
import { SidebarToolItem, HistoryItem, ProjectItem } from './Common';

export default function Sidebar({
  open = false,
  onClose,
  startNewChat,
  isDarkMode,
  setIsDarkMode,
  onSettingsClick,
  onInternAlertsClick,
  onRegistrationClick,
  onTeachingCalendarClick,
  onTeachingResourcesClick,
  onFacultyHoursClick,
  onDegreeProgressClick,
  onCampusMapClick,
  onNotesClick,
  onResumeClick,
  onLogout,
  user,
  currentPage,
  // What this principal may be offered. Comes from the persistence store, so
  // the sidebar asks "can they?" rather than "are they a guest?".
  capabilities = {},
  isGuest = false,
  // Standalone conversations (no project)
  conversations = [],
  currentConversationId,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  hasMoreConversations,
  onLoadMoreConversations,
  // Projects
  projects = [],
  onCreateProject,
  onOpenProject,
  currentProjectId,
  onAssignToProject,
}) {
  const scrollRef = useRef(null);
  const [creatingProject, setCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const newProjectInputRef = useRef(null);
  const [query, setQuery] = useState('');

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !hasMoreConversations) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 40) {
      onLoadMoreConversations?.();
    }
  }, [hasMoreConversations, onLoadMoreConversations]);

  const submitNewProject = () => {
    const trimmed = newProjectName.trim();
    if (trimmed) onCreateProject?.(trimmed);
    setNewProjectName('');
    setCreatingProject(false);
  };

  // Filters the chats already loaded, by title or preview.
  const needle = query.trim().toLowerCase();
  const shownConversations = needle
    ? conversations.filter((c) => `${c.title || ''} ${c.last_message_preview || ''}`.toLowerCase().includes(needle))
    : conversations;

  const displayName = isGuest
    ? 'Guest'
    : (user?.user_metadata?.full_name || user?.user_metadata?.name || 'Your account');
  const initials = isGuest
    ? 'G'
    : displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || 'S';

  return (
    <aside
      aria-label="Chats and services"
      onKeyDown={(e) => { if (e.key === 'Escape') onClose?.(); }}
      className={`app-sidebar fixed inset-y-0 left-0 z-40 flex w-[min(20rem,86vw)] shrink-0 flex-col border-r border-sidebar-border bg-bg-sidebar text-sidebar-text-main transition-[transform,visibility] duration-200 md:visible md:static md:z-auto md:w-64 md:translate-x-0 ${
        open ? 'visible translate-x-0' : 'invisible -translate-x-full'
      }`}
    >
      {/* SJSU stripe: blue over gold, across the top of the sidebar. */}
      <div aria-hidden="true">
        <div className="h-1 bg-brand" />
        <div className="h-[3px] bg-sjsu-gold" />
      </div>

      {/* Nameplate */}
      <div className="relative px-5 pt-6 pb-5">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className="absolute right-3 top-4 rounded-md p-1.5 text-sidebar-text-muted hover:bg-sidebar-hover hover:text-sidebar-text-main md:hidden"
        >
          <X size={18} />
        </button>
        <h1 className="pr-7 font-display text-xl leading-tight font-bold tracking-tight text-sidebar-text-main md:pr-0">
          SJSU Student Support
        </h1>
      </div>

      <div className="px-4 mb-2.5">
        <button
          onClick={startNewChat}
          className="w-full flex items-center justify-center gap-2 rounded-md bg-brand text-on-brand py-2 px-4 text-sm font-medium transition-opacity hover:bg-brand-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg-sidebar"
        >
          <Plus size={15} aria-hidden="true" />
          New chat
        </button>
      </div>

      <div className="px-4 mb-7">
        <label className="relative block">
          <span className="sr-only">Search chats</span>
          <Search size={14} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-sidebar-text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats"
            className="w-full rounded-md border border-transparent bg-sidebar-hover pl-9 pr-2 py-1.5 text-[13px] text-sidebar-text-main placeholder:text-sidebar-text-muted focus:outline-none focus:border-sidebar-border transition-colors"
          />
        </label>
      </div>

      {(capabilities.degreeProgress || capabilities.registrationInfo || capabilities.teachingCalendar || capabilities.teachingResources || capabilities.facultyHours || capabilities.internAlerts || capabilities.resume || capabilities.campusMap || capabilities.notes) && (
        <nav aria-label="Services" className="px-2 mb-7">
          <h3 className="kicker px-3 mb-2 text-sidebar-text-muted">Services</h3>
          <div className="space-y-0.5">
            {capabilities.notes && (
              <SidebarToolItem
                icon={<NotebookPen size={15} />}
                label="Notes"
                active={currentPage === 'notes'}
                onClick={onNotesClick}
              />
            )}
            {capabilities.registrationInfo && (
              <SidebarToolItem
                icon={<Calendar size={15} />}
                label="Registration Info"
                active={currentPage === 'registration'}
                onClick={onRegistrationClick}
              />
            )}
            {capabilities.teachingCalendar && (
              <SidebarToolItem
                icon={<Calendar size={15} />}
                label="Teaching Calendar"
                active={currentPage === 'teaching-calendar'}
                onClick={onTeachingCalendarClick}
              />
            )}
            {capabilities.teachingResources && (
              <SidebarToolItem
                icon={<BookOpen size={15} />}
                label="Teaching Resources"
                active={currentPage === 'teaching-resources'}
                onClick={onTeachingResourcesClick}
              />
            )}
            {capabilities.facultyHours && (
              <SidebarToolItem
                icon={<CalendarClock size={15} />}
                label="Faculty Hours"
                active={currentPage === 'faculty-hours'}
                onClick={onFacultyHoursClick}
              />
            )}
            {capabilities.degreeProgress && (
              <SidebarToolItem
                icon={<GraduationCap size={15} />}
                label="Degree Progress"
                active={currentPage === 'degree'}
                onClick={onDegreeProgressClick}
              />
            )}
            {capabilities.campusMap && (
              <SidebarToolItem
                icon={<MapPin size={15} />}
                label="Campus Map"
                active={currentPage === 'map'}
                onClick={onCampusMapClick}
              />
            )}
            {capabilities.internAlerts && (
              <SidebarToolItem
                icon={<Briefcase size={15} />}
                label="Job Board"
                active={currentPage === 'intern-alerts'}
                onClick={onInternAlertsClick}
              />
            )}
            {capabilities.resume && (
              <SidebarToolItem
                icon={<FileUser size={15} />}
                label="Resume"
                active={currentPage === 'resume'}
                onClick={onResumeClick}
              />
            )}
          </div>
        </nav>
      )}

      {/* Scrollable area: Projects + Recent */}
      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-2 scrollbar-hide">
        {capabilities.projects && (
          <div className="mb-7">
            <div className="flex items-center justify-between px-3 mb-1.5">
              <h3 className="kicker text-sidebar-text-muted">Projects</h3>
              <button
                onClick={() => { setCreatingProject(true); setTimeout(() => newProjectInputRef.current?.focus(), 50); }}
                className="p-1 -mr-1 rounded text-sidebar-text-muted hover:text-sidebar-text-main hover:bg-sidebar-hover transition-colors"
                title="New project"
              >
                <FolderPlus size={14} />
              </button>
            </div>

            {creatingProject && (
              <div className="flex items-center gap-1 px-3 mb-2">
                <input
                  ref={newProjectInputRef}
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitNewProject();
                    if (e.key === 'Escape') { setCreatingProject(false); setNewProjectName(''); }
                  }}
                  placeholder="Project name"
                  className="w-full rounded border border-sidebar-border bg-bg-input px-2 py-1 text-sm text-sidebar-text-main placeholder:text-sidebar-text-muted focus:outline-none focus:border-primary"
                />
                <button onClick={submitNewProject} className="shrink-0 p-1 rounded text-success hover:bg-sidebar-hover" title="Create"><Check size={14} /></button>
                <button onClick={() => { setCreatingProject(false); setNewProjectName(''); }} className="shrink-0 p-1 rounded text-sidebar-text-muted hover:bg-sidebar-hover" title="Cancel"><X size={14} /></button>
              </div>
            )}

            <ul className="space-y-0.5">
              {projects.map((p) => (
                <ProjectItem
                  key={p.id}
                  id={p.id}
                  name={p.name}
                  active={p.id === currentProjectId}
                  onOpen={onOpenProject}
                />
              ))}
              {projects.length === 0 && !creatingProject && (
                <li className="px-3 py-1 font-display text-[13px] italic text-sidebar-text-muted">No projects yet</li>
              )}
            </ul>
          </div>
        )}

        <div className="pb-4">
          <h3 className="kicker px-3 mb-2 text-sidebar-text-muted">{needle ? 'Matches' : 'Recent'}</h3>
          <ul className="space-y-0.5">
            {shownConversations.map((c) => (
              <HistoryItem
                key={c.id}
                id={c.id}
                title={c.title}
                preview={c.last_message_preview}
                active={c.id === currentConversationId}
                onClick={onSelectConversation}
                onRename={onRenameConversation}
                onDelete={onDeleteConversation}
                projects={projects}
                onMoveToProject={onAssignToProject}
              />
            ))}
            {shownConversations.length === 0 && (
              <li className="px-3 py-2 font-display text-[13px] italic leading-snug text-sidebar-text-muted">
                {needle
                  ? 'No chats match that.'
                  : capabilities.history
                    ? 'No conversations yet.'
                    : 'Guest chats are not saved. Sign in to keep your history.'}
              </li>
            )}
          </ul>
        </div>
      </div>

      {/* Account */}
      <div className="px-3 py-3 border-t border-sidebar-border">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onSettingsClick}
            disabled={!capabilities.settings}
            title="Settings"
            aria-label="Settings"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-primary"
          >
          <div
            aria-hidden="true"
            className="w-8 h-8 rounded-full border border-rule/70 shrink-0 flex items-center justify-center font-display text-[13px] font-semibold text-sidebar-text-main"
          >
            {initials}
          </div>
          <div className="flex-1 min-w-0">
            {/* A display name, not a role. 'Student' used to be the fallback
                here, which quietly labelled every unnamed account -- and would
                have labelled every visitor -- as one. */}
            <p className="text-sm font-medium text-sidebar-text-main truncate">{displayName}</p>
          </div>
          </button>
          <div className="flex items-center gap-0.5">
            <button
              onClick={(e) => { e.stopPropagation(); setIsDarkMode(!isDarkMode); }}
              className="p-1.5 rounded text-sidebar-text-muted hover:text-sidebar-text-main hover:bg-bg-hover transition-colors"
              title={isDarkMode ? 'Light mode' : 'Dark mode'}
              aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDarkMode ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onLogout(); }}
              className="p-1.5 rounded text-sidebar-text-muted hover:text-danger hover:bg-danger-soft transition-colors"
              title={isGuest ? 'End guest session' : 'Log out'}
              aria-label={isGuest ? 'End guest session' : 'Log out'}
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>
        <p className="px-2 pt-2 text-[11px] text-sidebar-text-muted">Unofficial SJSU service</p>
      </div>
    </aside>
  );
}
