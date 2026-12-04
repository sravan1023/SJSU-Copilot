import { useMemo, useState } from 'react';
import { Search, FileText } from 'lucide-react';

// Translated from Zotion's components/search-command.tsx
// (adityaphasu/notion-clone, MIT): Cmd/Ctrl+K palette, title-first filter,
// file rows, Enter to jump, Esc to close.
// Ported off cmdk/Convex/Next: local state, local note index, no new deps.

/**
 * @param {{ id: string, name: string, snippet?: string }[]} items
 */
export default function NoteSearchPalette({ open, items, onSelect, onClose }) {
  // Fresh per open: the parent keys this component by `open`, so mount state
  // (empty query, top selection, autofocused input) replaces open/close effects.
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return items;
    const byTitle = items.filter((i) => i.name.toLowerCase().includes(needle));
    const byBody = items.filter(
      (i) => !i.name.toLowerCase().includes(needle) && (i.snippet || '').toLowerCase().includes(needle)
    );
    return [...byTitle, ...byBody];
  }, [items, q]);

  if (!open) return null;
  const safeIdx = filtered.length ? Math.min(idx, filtered.length - 1) : 0;

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIdx((i) => (i + 1) % Math.max(1, filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIdx((i) => (i - 1 + filtered.length) % Math.max(1, filtered.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = filtered[safeIdx];
      if (pick) onSelect(pick.id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[18vh]" role="dialog" aria-modal="true" aria-label="Search notebooks">
      <button type="button" aria-label="Close search" onClick={onClose}
        className="fixed inset-0 cursor-default bg-[#0E1B2C]/45" />
      <div className="relative w-full max-w-lg overflow-hidden rounded-xl border border-border-color bg-bg-surface shadow-2xl ring-1 ring-black/5">
        <div className="flex items-center gap-2 border-b border-border-color px-3">
          <Search size={16} className="shrink-0 text-text-secondary" aria-hidden="true" />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIdx(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Search notes…"
            aria-label="Search notes"
            className="w-full bg-transparent py-3 text-sm text-text-primary placeholder:text-text-secondary/70 focus:outline-none"
          />
          <kbd className="shrink-0 rounded border border-border-color px-1.5 text-[11px] text-text-secondary">esc</kbd>
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-text-secondary">No notes found.</p>
          )}
          {filtered.map((item, i) => (
            <button key={item.id} type="button" onClick={() => onSelect(item.id)}
              onMouseEnter={() => setIdx(i)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left ${i === safeIdx ? 'bg-bg-hover' : ''}`}>
              <FileText size={16} className="shrink-0 text-text-secondary" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-text-primary">{item.name}</span>
                {item.snippet && item.snippet !== 'Empty' && (
                  <span className="block truncate text-xs text-text-secondary">{item.snippet}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
