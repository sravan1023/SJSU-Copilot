import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { ArrowUpRight, X } from 'lucide-react';

const DESKTOP_QUERY = '(min-width: 1280px)';
const desktopView = () => window.matchMedia(DESKTOP_QUERY).matches;
function subscribeToViewport(notify) {
  const media = window.matchMedia(DESKTOP_QUERY);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}

function hostOf(url) {
  return new URL(url).hostname.replace(/^www\./, '');
}

/** The numbered sources for the selected answer. */
export default function RightPanel({ sources, activeNumber, onClose }) {
  const desktop = useSyncExternalStore(subscribeToViewport, desktopView, () => false);
  const panel = useRef(null);
  const closeButton = useRef(null);

  useLayoutEffect(() => {
    const dialog = panel.current;
    if (desktop) return;
    dialog.showModal();
    return () => dialog.close();
  }, [desktop]);

  useLayoutEffect(() => {
    const activeLink = panel.current.querySelector('[aria-current="true"]');
    if (activeLink) {
      activeLink.focus({ preventScroll: true });
      activeLink.scrollIntoView({ block: 'nearest' });
    } else {
      closeButton.current.focus({ preventScroll: true });
    }
  }, [sources, activeNumber, desktop]);

  const content = (
    <>
      <div className="flex shrink-0 items-center justify-between border-b border-border-color px-5 py-3">
        <h2 id="chat-sources-title" className="text-base font-semibold">Sources</h2>
        <button
          ref={closeButton} type="button" onClick={onClose} aria-label="Close sources"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md text-text-secondary hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-primary"
        >
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      <ol className="min-h-0 overflow-y-auto overscroll-contain p-2">
        {sources.map(({ url, title, number }) => (
          <li key={number}>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-current={number === activeNumber ? 'true' : undefined}
              className={`flex gap-2 rounded-md px-3 py-3 text-sm hover:bg-bg-hover focus-visible:outline-2 focus-visible:outline-primary ${
                number === activeNumber ? 'bg-primary-soft text-primary' : 'text-text-primary'
              }`}
            >
              <span className="shrink-0 font-mono text-xs leading-5">[{number}]</span>
              <span className="min-w-0 flex-1 break-words leading-snug">
                {title || hostOf(url)}
                <span className="mt-1 block truncate text-xs text-text-secondary">{hostOf(url)}</span>
              </span>
              <ArrowUpRight size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-text-secondary" />
            </a>
          </li>
        ))}
      </ol>
    </>
  );

  return desktop ? (
    <aside
      ref={panel} aria-labelledby="chat-sources-title" id="chat-sources"
      onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}
      className="flex min-h-0 w-72 shrink-0 flex-col border-l border-border-color bg-bg-surface text-text-primary 2xl:w-80"
    >
      {content}
    </aside>
  ) : (
    <dialog
      ref={panel} aria-labelledby="chat-sources-title" id="chat-sources"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 w-full max-w-none overflow-hidden rounded-t-2xl border border-border-color bg-bg-surface text-text-primary shadow-xl backdrop:bg-black/40"
    >
      <div className="flex max-h-[min(70dvh,34rem)] min-h-0 flex-col pb-[env(safe-area-inset-bottom)]">
        {content}
      </div>
    </dialog>
  );
}
