import { Bookmark, Check, Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Notice, primaryBtn, textLink } from './shared';
import { deadlineCalendar, deadlineId, readDates, SOURCE_NAME, type WatchedDate } from './lib/watchlist';

export function useWatchlist(owner: string) {
  const prefix = 'sjsu-deadline-v1:' + encodeURIComponent(owner) + ':';
  const [items, setItems] = useState<WatchedDate[]>(() => {
    try { return readDates(localStorage, prefix); } catch { return []; }
  });
  const [error, setError] = useState('');
  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (event.key && !event.key.startsWith(prefix)) return;
      try { setItems(readDates(localStorage,prefix)); } catch { setError('Browser storage is unavailable.'); }
    }
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [prefix]);
  function update(item: WatchedDate, watch: boolean) {
    const id = deadlineId(item);
    try {
      if (watch) localStorage.setItem(prefix + id, JSON.stringify(item));
      else localStorage.removeItem(prefix + id);
      setItems(readDates(localStorage, prefix));
      setError('');
    } catch { setError('Couldn’t save this change. Allow browser storage and try again.'); }
  }
  return { items, update, error };
}
export type Watchlist = ReturnType<typeof useWatchlist>;
export function WatchButton({ item, store }: { item: WatchedDate; store: Watchlist }) {
  const watched = store.items.some(d => deadlineId(d) === deadlineId(item));
  return <button type="button" aria-label={'Watch ' + item.label} aria-pressed={watched}
    disabled={!item.sources.length} title={!item.sources.length ? 'Official source unavailable' : undefined}
    onClick={() => store.update(item, !watched)}
    className="mt-1 inline-flex items-center gap-1.5 rounded px-1 py-1 text-[13px] font-medium text-primary hover:bg-primary-soft disabled:text-text-secondary">
    {watched ? <Check size={14} aria-hidden="true"/> : <Bookmark size={14} aria-hidden="true"/>}
    {watched ? 'Watching' : 'Watch'}
  </button>;
}

export function DeadlineWatchlist({ store, onBrowse }: { store: Watchlist; onBrowse: () => void }) {
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const dates = [...store.items].sort((a,b) => (a.start ?? '9999').localeCompare(b.start ?? '9999') || a.label.localeCompare(b.label));
  const eligible = dates.filter(d => d.start);
  const selected = eligible.filter(d => selection.has(deadlineId(d)));
  const all = eligible.length > 0 && eligible.length === selected.length;
  function toggle(id: string) {
    setSelection(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }
  function download() {
    const url = URL.createObjectURL(new Blob([deadlineCalendar(selected)], {type:'text/calendar;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url; link.download = 'sjsu-watched-deadlines.ics'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section aria-labelledby="watchlist-heading">
    <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-rule pb-5">
      <div><h2 id="watchlist-heading" className="text-3xl font-semibold tracking-tight">Deadline watchlist</h2>
        <p className="mt-1 text-sm text-text-secondary">Dates you saved across terms, kept in this browser.</p></div>
      <button className={textLink + ' py-2 text-sm'} onClick={onBrowse}>Browse deadlines</button>
    </div>
    {store.error && <Notice tone="error">{store.error}</Notice>}
    {!dates.length ? <div className="py-8"><p className="font-semibold">No watched deadlines yet</p><p className="mt-1 text-sm text-text-secondary">Choose Watch beside a registration or academic calendar date to save it here.</p></div> : <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-color py-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={all} disabled={!eligible.length}
          ref={el => { if (el) el.indeterminate = selected.length > 0 && !all; }}
          onChange={() => setSelection(new Set(all ? [] : eligible.map(deadlineId)))}/>Select all dated items</label>
        <button disabled={!selected.length} onClick={download} className={primaryBtn + ' inline-flex items-center gap-2'}>
          <Download size={15} aria-hidden="true"/>Export selected ({selected.length})
        </button>
      </div>
      <ul>{dates.map(d => {
        const id = deadlineId(d);
        return <li key={id} className="flex items-start gap-3 border-b border-border-color py-4">
          <input className="mt-1.5" type="checkbox" aria-label={'Select ' + d.label + ', ' + d.termLabel}
            disabled={!d.start} checked={!!d.start && selection.has(id)} onChange={() => toggle(id)}/>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-text-secondary">{d.termLabel}</p>
            <h3 className="mt-1 font-semibold">{d.label}</h3>
            <p className="mt-1 text-sm">{d.dateRaw || d.start || 'Date to be confirmed'}{!d.start && ' · Calendar export unavailable'}</p>
            <div className="mt-1 flex flex-wrap gap-x-4 text-xs">{d.sources.map(s => <a key={s.category} className={textLink} href={s.url} target="_blank" rel="noopener noreferrer">{SOURCE_NAME[s.category]}</a>)}</div>
          </div>
          <button aria-label={'Remove ' + d.label + ' from watchlist'} className="rounded p-2 text-text-secondary hover:bg-bg-hover" onClick={() => {
            store.update(d,false); setSelection(prev => { const next = new Set(prev); next.delete(id); return next; });
          }}><X size={16} aria-hidden="true"/></button>
        </li>;
      })}</ul>
    </>}
  </section>;
}
