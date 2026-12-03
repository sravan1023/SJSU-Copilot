import { useState, useRef, useEffect } from 'react';
import { ArrowRight, Pencil, Trash2, Check, X, Folder, ArrowRightToLine } from 'lucide-react';

// Shared pieces of the sidebar and the chat's empty state, in the campus
// editorial style: lists read like a table of contents, the active row carries a
// gold rule at its left edge, and row actions appear on hover or keyboard focus.

const rowBase =
    'group relative flex items-center gap-2 rounded-md cursor-pointer transition-colors';
// `quiet` rows (past chats) sit a step back so the open one stands out.
const rowState = (active, quiet = false) =>
    active
        ? 'bg-sidebar-hover text-sidebar-text-main font-medium before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-full before:bg-sjsu-gold'
        : `${quiet ? 'text-sidebar-text-main/70' : 'text-sidebar-text-main/90'} hover:bg-sidebar-hover hover:text-sidebar-text-main`;
const iconButton =
    'p-1 rounded text-sidebar-text-muted hover:text-sidebar-text-main hover:bg-bg-hover transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-primary';
const dangerButton =
    'p-1 rounded text-sidebar-text-muted hover:text-danger hover:bg-danger-soft transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-primary';
const inlineInput =
    'w-full rounded border border-sidebar-border bg-bg-input px-1.5 py-0.5 text-sm text-sidebar-text-main focus:outline-none focus:border-primary';
// Actions take no room until wanted, so titles get the full width.
const actionsCls = 'hidden group-hover:flex group-focus-within:flex items-center gap-0.5 shrink-0';

export function SuggestionCard({ title, subtitle, onClick }) {
    return (
        <button
            onClick={onClick}
            className="group w-full text-left py-3 border-b border-border-color flex items-start justify-between gap-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
        >
            <span className="min-w-0">
                <span className="block text-[15px] text-text-primary leading-snug group-hover:text-primary transition-colors">
                    {subtitle}
                </span>
                <span className="mt-0.5 block text-[12.5px] text-text-secondary">{title}</span>
            </span>
            <ArrowRight
                size={15}
                aria-hidden="true"
                className="mt-1 shrink-0 text-text-secondary opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100 group-hover:text-primary group-focus-visible:opacity-100"
            />
        </button>
    );
}

export function SidebarToolItem({ icon, label, active = false, onClick }) {
    return (
        <button
            onClick={onClick}
            aria-current={active ? 'page' : undefined}
            className={`${rowBase} ${rowState(active)} w-full px-3 py-1.5 text-left text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-primary`}
        >
            <span className={active ? 'text-primary' : 'text-sidebar-text-muted group-hover:text-sidebar-text-main'}>{icon}</span>
            <span>{label}</span>
        </button>
    );
}

export function HistoryItem({ id, title, preview, active, onClick, onRename, onDelete, projects = [], onMoveToProject }) {
    const [renaming, setRenaming] = useState(false);
    const [renameValue, setRenameValue] = useState(title || '');
    const [showProjectPicker, setShowProjectPicker] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const inputRef = useRef(null);

    useEffect(() => {
        if (renaming) inputRef.current?.focus();
    }, [renaming]);

    const submitRename = () => {
        const trimmed = renameValue.trim();
        if (trimmed && trimmed !== title) onRename?.(id, trimmed);
        setRenaming(false);
    };

    const displayTitle = title || preview || 'New chat';

    return (
        <li
            onClick={() => !renaming && !showProjectPicker && !confirming && onClick?.(id)}
            aria-current={active ? 'true' : undefined}
            className={`${rowBase} ${rowState(active, true)} px-3 py-1.5`}
        >
            {renaming ? (
                <div className="flex items-center gap-1 min-w-0 flex-1" onClick={(e) => e.stopPropagation()}>
                    <input
                        ref={inputRef}
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') submitRename();
                            if (e.key === 'Escape') setRenaming(false);
                        }}
                        className={inlineInput}
                    />
                    <button onClick={submitRename} className={iconButton} title="Save"><Check size={13} /></button>
                    <button onClick={() => setRenaming(false)} className={iconButton} title="Cancel"><X size={13} /></button>
                </div>
            ) : confirming ? (
                <div className="flex min-w-0 flex-1 items-center gap-3 text-sm" onClick={(e) => e.stopPropagation()}>
                    <span className="min-w-0 flex-1 truncate">Delete this chat?</span>
                    <button onClick={() => { setConfirming(false); onDelete?.(id); }} className="shrink-0 font-medium text-danger hover:underline">Delete</button>
                    <button autoFocus onClick={() => setConfirming(false)} className="shrink-0 text-sidebar-text-muted hover:text-sidebar-text-main">Keep</button>
                </div>
            ) : (
                <>
                    <span className="truncate flex-1 min-w-0 text-[13.5px]">{displayTitle}</span>
                    <div className={`${actionsCls} ${showProjectPicker ? '!flex' : ''}`} onClick={(e) => e.stopPropagation()}>
                        {projects.length > 0 && (
                            <div className="relative">
                                <button
                                    onClick={() => setShowProjectPicker((v) => !v)}
                                    className={iconButton}
                                    title="Move to project"
                                    aria-expanded={showProjectPicker}
                                >
                                    <ArrowRightToLine size={13} />
                                </button>
                                {showProjectPicker && (
                                    <div className="absolute right-0 top-full mt-1 z-20 min-w-[160px] rounded-md border border-border-color bg-bg-surface py-1 shadow-[0_6px_24px_-8px_rgba(28,27,24,0.25)]">
                                        <p className="kicker px-3 pt-1 pb-1.5">Move to</p>
                                        {projects.map((p) => (
                                            <button
                                                key={p.id}
                                                onClick={() => { onMoveToProject?.(id, p.id); setShowProjectPicker(false); }}
                                                className="w-full truncate px-3 py-1.5 text-left text-sm text-text-primary hover:bg-bg-hover"
                                            >
                                                {p.name}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                        <button onClick={() => { setRenameValue(title || ''); setRenaming(true); }} className={iconButton} title="Rename">
                            <Pencil size={13} />
                        </button>
                        <button onClick={() => setConfirming(true)} className={dangerButton} title="Delete">
                            <Trash2 size={13} />
                        </button>
                    </div>
                </>
            )}
        </li>
    );
}

// ── Project row in the sidebar: opens the project's own page ───────────

export function ProjectItem({ id, name, active, onOpen }) {
    return (
        <li>
            <button
                type="button"
                onClick={() => onOpen?.(id)}
                aria-current={active ? 'page' : undefined}
                className={`${rowBase} ${rowState(active)} w-full px-3 py-1.5 text-left text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-primary`}
            >
                <Folder size={14} aria-hidden="true" className={`shrink-0 ${active ? 'text-sjsu-gold' : 'text-sidebar-text-muted group-hover:text-sjsu-gold'}`} />
                <span className="min-w-0 flex-1 truncate">{name}</span>
            </button>
        </li>
    );
}
