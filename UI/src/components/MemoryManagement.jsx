import { useState, useEffect, useCallback } from 'react';
import { Trash2, Archive, RotateCcw, Search, X, Pencil, Check, RefreshCw } from 'lucide-react';
import { supabase } from '../supabaseClient';

// ── Helpers ───────────────────────────────────────────────
const SCOPE_LABELS = { global: 'Global', project: 'Project', conversation: 'Chat' };
const CATEGORY_LABELS = {
  preference: 'Preference', decision: 'Decision', constraint: 'Constraint',
  fact: 'Fact', task: 'Task', context: 'Context',
};

function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

// ── Memory row ────────────────────────────────────────────
function MemoryRow({ memory, projectName, onArchive, onRestore, onDelete, onEdit }) {
  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState(memory.content);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const isLong = memory.content.length > 140;
  const isArchived = memory.status === 'archived';

  const handleSave = async () => {
    if (!editContent.trim() || editContent.trim() === memory.content) {
      setEditing(false);
      return;
    }
    setSaving(true);
    await onEdit(memory.id, editContent.trim());
    setSaving(false);
    setEditing(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSave();
    if (e.key === 'Escape') { setEditing(false); setEditContent(memory.content); }
  };

  const iconBtn = 'rounded p-1 text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary';

  return (
    <li className={`group relative flex gap-4 py-4 transition-opacity ${isArchived ? 'opacity-55' : ''}`}>
      {/* Importance, out of 10 */}
      <span
        className="w-7 shrink-0 pt-0.5 text-right font-mono text-xs text-text-secondary"
        title={`Importance: ${memory.importance}/10`}
      >
        {String(memory.importance).padStart(2, '0')}
      </span>

      {/* Content */}
      <div className="min-w-0 flex-1">
        {editing ? (
          <div className="space-y-2">
            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              onKeyDown={handleKeyDown}
              aria-label="Edit memory"
              className="w-full resize-none rounded-md border border-border-color bg-bg-input px-3 py-2 text-[15px] text-text-primary transition-colors focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              rows={2}
              autoFocus
            />
            <div className="flex items-center gap-3">
              <button
                onClick={handleSave}
                disabled={saving}
                className="rounded-md bg-brand px-3 py-1 text-xs font-semibold text-on-brand transition-colors hover:bg-brand-hover disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button
                onClick={() => { setEditing(false); setEditContent(memory.content); }}
                className="text-xs text-text-secondary hover:text-text-primary"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <p className="text-[15px] leading-relaxed text-text-primary">
            {isLong && !expanded ? `${memory.content.slice(0, 140)}…` : memory.content}
            {isLong && (
              <button
                onClick={() => setExpanded(v => !v)}
                className="ml-1.5 text-xs text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-sjsu-gold"
              >
                {expanded ? 'less' : 'more'}
              </button>
            )}
          </p>
        )}

        {/* Meta row */}
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[11px] text-text-secondary">
          <span className="font-semibold uppercase tracking-[0.1em]">{CATEGORY_LABELS[memory.category] || memory.category}</span>
          <span aria-hidden="true">·</span>
          <span>{SCOPE_LABELS[memory.scope] || memory.scope}{memory.scope === 'project' && projectName ? `: ${projectName}` : ''}</span>
          <span aria-hidden="true">·</span>
          <span>{timeAgo(memory.created_at)}</span>
          {isArchived && <><span aria-hidden="true">·</span><span className="italic">archived</span></>}
        </p>
      </div>

      {/* Actions, on hover or keyboard focus */}
      <div className="flex shrink-0 items-start gap-0.5 pt-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        {!editing && !isArchived && (
          <button onClick={() => { setEditing(true); setEditContent(memory.content); }} className={iconBtn} title="Edit" aria-label="Edit memory">
            <Pencil size={13} />
          </button>
        )}
        {!isArchived ? (
          <button onClick={() => onArchive(memory.id)} className={iconBtn} title="Archive" aria-label="Archive memory">
            <Archive size={13} />
          </button>
        ) : (
          <button onClick={() => onRestore(memory.id)} className={iconBtn} title="Restore" aria-label="Restore memory">
            <RotateCcw size={13} />
          </button>
        )}
        {confirmDelete ? (
          <span className="flex items-center gap-0.5">
            <button onClick={() => onDelete(memory.id)} className="rounded p-1 text-danger hover:bg-danger-soft" title="Confirm delete" aria-label="Confirm delete">
              <Check size={13} />
            </button>
            <button onClick={() => setConfirmDelete(false)} className={iconBtn} title="Cancel" aria-label="Cancel delete">
              <X size={13} />
            </button>
          </span>
        ) : (
          <button
            onClick={() => setConfirmDelete(true)}
            className="rounded p-1 text-text-secondary transition-colors hover:bg-danger-soft hover:text-danger"
            title="Delete"
            aria-label="Delete memory"
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
    </li>
  );
}

// ── Main component ────────────────────────────────────────
export default function MemoryManagement({ user }) {
  const [memories, setMemories] = useState([]);
  const [projectNames, setProjectNames] = useState({});
  const [loading, setLoading] = useState(true);
  const [scopeFilter, setScopeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const loadMemories = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('memories')
        .select('*')
        .eq('user_id', user.id)
        .order('importance', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) throw error;
      setMemories(data || []);

      const projectIds = [...new Set((data || []).filter(m => m.project_id).map(m => m.project_id))];
      if (projectIds.length > 0) {
        const { data: pData } = await supabase.from('projects').select('id, name').in('id', projectIds);
        const map = {};
        (pData || []).forEach(p => { map[p.id] = p.name; });
        setProjectNames(map);
      }
    } catch (err) {
      console.error('Failed to load memories:', err.message);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => { loadMemories(); }, [loadMemories]);

  const handleArchive = async (id) => {
    const { error } = await supabase.from('memories').update({ status: 'archived' }).eq('id', id);
    if (!error) setMemories(prev => prev.map(m => m.id === id ? { ...m, status: 'archived' } : m));
  };
  const handleRestore = async (id) => {
    const { error } = await supabase.from('memories').update({ status: 'active' }).eq('id', id);
    if (!error) setMemories(prev => prev.map(m => m.id === id ? { ...m, status: 'active' } : m));
  };
  const handleDelete = async (id) => {
    const { error } = await supabase.from('memories').delete().eq('id', id);
    if (!error) setMemories(prev => prev.filter(m => m.id !== id));
  };
  const handleEdit = async (id, newContent) => {
    const { error } = await supabase
      .from('memories')
      .update({ content: newContent, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (!error) setMemories(prev => prev.map(m => m.id === id ? { ...m, content: newContent } : m));
  };
  const handleClearAll = async () => {
    const ids = memories.filter(m => m.status === 'active').map(m => m.id);
    if (!ids.length) return;
    const { error } = await supabase.from('memories').delete().in('id', ids);
    if (!error) {
      setMemories(prev => prev.filter(m => m.status !== 'active'));
      setConfirmClearAll(false);
    }
  };

  const filtered = memories.filter(m => {
    if (scopeFilter !== 'all' && m.scope !== scopeFilter) return false;
    if (statusFilter !== 'all' && m.status !== statusFilter) return false;
    if (searchQuery && !m.content.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    return true;
  });

  const activeCount = memories.filter(m => m.status === 'active').length;

  const filterClass = (active) =>
    `-mb-px border-b-2 pb-1.5 text-[13px] font-medium transition-colors ${
      active
        ? 'border-sjsu-gold text-text-primary'
        : 'border-transparent text-text-secondary hover:text-text-primary'
    }`;

  // ── Render ──────────────────────────────────────────────
  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="space-y-4">
        {/* Search */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-text-secondary" />
            <input
              type="search"
              aria-label="Search memories"
              placeholder="Search memories"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full border-0 border-b border-border-color bg-transparent py-2 pl-6 pr-7 text-[15px] text-text-primary placeholder:text-text-secondary/70 transition-colors focus:border-primary focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} aria-label="Clear search" className="absolute right-0 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text-primary">
                <X size={14} />
              </button>
            )}
          </div>
          <button
            onClick={loadMemories}
            className="rounded p-2 text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary"
            title="Refresh"
            aria-label="Refresh memories"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>

        {/* Filters row */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border-color">
          <div className="flex items-center gap-4" role="group" aria-label="Scope">
            {['all', 'global', 'project', 'conversation'].map(s => (
              <button key={s} onClick={() => setScopeFilter(s)} aria-pressed={scopeFilter === s} className={filterClass(scopeFilter === s)}>
                {s === 'all' ? 'All' : s === 'conversation' ? 'Chat' : s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
          <span className="h-4 w-px bg-border-color pb-1.5" aria-hidden="true" />
          <div className="flex items-center gap-4" role="group" aria-label="Status">
            {[
              { key: 'active', label: 'Active' },
              { key: 'archived', label: 'Archived' },
              { key: 'all', label: 'Any status' },
            ].map(({ key, label }) => (
              <button key={key} onClick={() => setStatusFilter(key)} aria-pressed={statusFilter === key} className={filterClass(statusFilter === key)}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex-1" />
          {activeCount > 0 && (
            confirmClearAll ? (
              <div className="flex items-center gap-2 pb-1.5">
                <span className="text-xs font-medium text-danger">Delete every active memory?</span>
                <button onClick={handleClearAll} className="rounded bg-danger px-2 py-0.5 text-xs font-semibold text-bg-main hover:opacity-90">Delete</button>
                <button onClick={() => setConfirmClearAll(false)} className="text-xs text-text-secondary hover:text-text-primary">Keep</button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmClearAll(true)}
                className="pb-1.5 text-xs text-text-secondary transition-colors hover:text-danger"
              >
                Clear all
              </button>
            )
          )}
        </div>
      </div>

      {/* List */}
      {loading ? (
        <div className="animate-pulse">
          {[1, 2, 3].map(i => (
            <div key={i} className="flex gap-4 border-b border-border-color py-4">
              <div className="h-3 w-7 rounded bg-border-color" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-3/4 rounded bg-border-color" />
                <div className="h-3 w-1/2 rounded bg-border-color/60" />
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-14 text-center">
          <p className="font-display text-xl font-semibold text-text-primary">
            {memories.length === 0 ? 'Nothing remembered yet' : 'Nothing matches'}
          </p>
          <p className="mx-auto mt-1.5 max-w-sm font-display text-[15px] italic text-text-secondary">
            {memories.length === 0 ? '' : 'Try another filter.'}
          </p>
        </div>
      ) : (
        <>
          <p className="kicker">
            {filtered.length} {filtered.length === 1 ? 'memory' : 'memories'} <span className="normal-case tracking-normal font-normal">· sorted by importance</span>
          </p>
          <ul className="divide-y divide-border-color border-t border-border-color">
            {filtered.map(memory => (
              <MemoryRow
                key={memory.id}
                memory={memory}
                projectName={memory.project_id ? projectNames[memory.project_id] : null}
                onArchive={handleArchive}
                onRestore={handleRestore}
                onDelete={handleDelete}
                onEdit={handleEdit}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
