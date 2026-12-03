import { ArrowUpRight } from 'lucide-react';

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** The answer's sources, numbered as the answer cites them ([1], [2], ...). */
export default function RightPanel({ rightPanelContent, links = [] }) {
  return (
    <aside className="hidden xl:flex w-80 shrink-0 flex-col border-l border-border-color bg-bg-main px-6 py-6 transition-colors duration-300">
      <h2 className="rule-title text-lg text-text-primary">Sources</h2>
      {rightPanelContent === 'empty' || links.length === 0 ? (
        <p className="mt-4 font-display text-[15px] italic leading-relaxed text-text-secondary">
          The pages each answer is drawn from are listed here, numbered the way the answer cites them.
        </p>
      ) : (
        <ol className="mt-1 overflow-y-auto">
          {links.map((link, index) => (
            <li key={`${link.url}-${index}`} className="border-b border-border-color last:border-b-0">
              <a
                href={link.url}
                target="_blank"
                rel="noreferrer"
                className="group flex gap-3 py-3.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded-sm"
              >
                <span className="font-mono text-xs text-text-secondary pt-0.5">[{index + 1}]</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm leading-snug text-text-primary group-hover:text-primary group-hover:underline decoration-sjsu-gold underline-offset-4">
                    {link.title || link.url}
                  </span>
                  {hostOf(link.url) && (
                    <span className="mt-1 block truncate font-mono text-[11px] text-text-secondary">{hostOf(link.url)}</span>
                  )}
                </span>
                <ArrowUpRight size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-text-secondary group-hover:text-primary" />
              </a>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
