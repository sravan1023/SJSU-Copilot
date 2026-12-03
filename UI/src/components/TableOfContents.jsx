import { useCallback, useEffect, useRef, useState } from 'react';

// Translated from Zotion's components/table-of-contents.tsx
// (adityaphasu/notion-clone, MIT): a ten-segment scroll rail on the right
// edge; hover it to open a "Page Navigation" list of the editor's headings.
// Ported off Radix Popover onto plain hover state; same sizes and behaviour.
//
// One fix over the original: the rail also re-measures when the document
// changes, so it appears as soon as typing makes the page taller than the
// viewport (Zotion only measured on resize/scroll).

const SEGMENTS = 10;

function extractHeadings(editor) {
  if (!editor) return [];
  const items = [];
  editor.forEachBlock((block) => {
    if (
      block.type === 'heading' &&
      (block.props.level === 1 || block.props.level === 2 || block.props.level === 3)
    ) {
      const text = (block.content || [])
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join('');
      if (text.trim()) {
        items.push({ id: block.id, text, level: block.props.level });
      }
    }
    return true;
  });
  return items;
}

export default function TableOfContents({ editor }) {
  const [headings, setHeadings] = useState(() => extractHeadings(editor));
  const [activeId, setActiveId] = useState(null);
  const [open, setOpen] = useState(false);
  const [canScroll, setCanScroll] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [tocTop, setTocTop] = useState(65);
  const containerRef = useRef(null);

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const docHeight = container.scrollHeight - container.clientHeight;
    setCanScroll(docHeight > 0);
    const progress = docHeight > 0 ? container.scrollTop / docHeight : 0;
    setScrollProgress(progress);
    setTocTop(Math.max(50, 65 - progress * 50));
  }, []);

  useEffect(() => {
    const container = document.querySelector('[data-notes-scroll]');
    containerRef.current = container;
    if (!container) return undefined;

    container.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => {
      container.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [measure]);

  useEffect(() => {
    if (!editor) return undefined;
    return editor.onChange(() => {
      setHeadings(extractHeadings(editor));
      measure();
    });
  }, [editor, measure]);

  if (!headings.length || !canScroll) return null;

  const filledSegments = Math.round(scrollProgress * SEGMENTS);

  const handleClick = (id) => {
    setActiveId(id);
    const el = document.querySelector(`[data-id="${id}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div
      className="fixed right-5 z-50 -translate-y-1/2"
      style={{ top: `${tocTop}%` }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <div className="flex cursor-default flex-col items-center gap-4 px-1.5 py-3" aria-hidden="true">
        {Array.from({ length: SEGMENTS }).map((_, i) => (
          <div
            key={i}
            className={`h-1 w-5 rounded-full transition-all duration-200 ${
              i < filledSegments
                ? 'scale-[1.15] bg-primary'
                : 'scale-100 bg-muted-foreground/40'
            }`}
          />
        ))}
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Page navigation"
          className="absolute right-full top-1/2 mr-[-30px] w-56 -translate-y-1/2 rounded-lg border border-border-color bg-bg-surface px-1 py-3 shadow-2xl"
        >
          <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-widest text-text-secondary">
            Page Navigation
          </p>
          <div className="max-h-[50vh] space-y-0.5 overflow-y-auto">
            {headings.map((heading) => (
              <button
                key={heading.id}
                type="button"
                onClick={() => handleClick(heading.id)}
                className={`w-full truncate rounded-sm px-3 py-1 text-left text-sm text-text-primary/80 transition-colors hover:bg-accent hover:text-accent-foreground ${
                  activeId === heading.id ? 'bg-accent font-semibold text-accent-foreground' : ''
                }`}
              >
                {heading.text}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
