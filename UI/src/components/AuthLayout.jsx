// Shared pieces of the sign-in screen, in the
// campus editorial style: a masthead on the left, the form on a sheet of paper
// on the right, thin rules instead of boxes.

export const inputCls =
  'w-full rounded-md border border-border-color bg-bg-input px-3.5 py-2.5 text-[15px] text-text-primary placeholder:text-text-secondary/70 transition-colors focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15';

export const primaryBtn =
  'w-full rounded-md bg-brand py-2.5 text-[15px] font-semibold text-on-brand transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-brand';

export const secondaryBtn =
  'w-full flex items-center justify-center gap-2.5 rounded-md border border-border-color bg-bg-surface py-2.5 text-[15px] font-medium text-text-primary transition-colors hover:border-text-secondary hover:bg-bg-hover disabled:cursor-not-allowed disabled:opacity-50';

export const textLink =
  'font-medium text-primary underline decoration-primary/30 underline-offset-4 transition-colors hover:decoration-sjsu-gold';

export function Field({ label, htmlFor, children }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-text-primary">
        {label}
      </label>
      {children}
    </div>
  );
}

/** A one-line message above the form. tone: 'error' | 'warn' | 'ok'. */
export function Notice({ tone = 'error', children }) {
  const tones = {
    error: 'border-danger text-danger bg-danger-soft',
    warn: 'border-sjsu-gold text-text-primary bg-gold-soft',
    ok: 'border-success text-success bg-bg-surface',
  };
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`mb-5 border-l-2 px-3.5 py-2.5 text-sm ${tones[tone]}`}>
      {children}
    </div>
  );
}

export function OrRule() {
  return (
    <div className="my-6 flex items-center gap-4" aria-hidden="true">
      <div className="h-px flex-1 bg-border-color" />
      <span className="font-display text-sm italic text-text-secondary">or</span>
      <div className="h-px flex-1 bg-border-color" />
    </div>
  );
}

export function GoogleIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
    </svg>
  );
}

// U.S. News & World Report, 2027 Best Colleges (National Universities).
const RANKINGS = [
  { rank: '37', label: 'Social Mobility', note: 'tied' },
  { rank: '42', label: 'Best Value, In-State' },
  { rank: '67', label: 'Top Public Schools' },
  { rank: '137', label: 'National Universities', note: 'top third' },
];

// SJSU blue, set like the university's own ranking cards: white type, gold numbers.
function Masthead() {
  return (
    <div className="relative hidden w-[44%] flex-col justify-between overflow-hidden bg-[#0055A2] px-12 py-12 text-white lg:flex">
      {/* The gold stripe at the inner edge, where the panel meets the page. */}
      <div aria-hidden="true" className="absolute inset-y-0 right-0 w-1.5 bg-sjsu-gold" />
      <div>
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white">
            <img src="/spartan.svg" alt="" className="h-8 w-8" />
          </span>
          <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/80">San José State University</span>
        </div>
        <h2 className="mt-10 font-display text-[clamp(2.75rem,4vw,4rem)] leading-none font-semibold tracking-tight text-balance">SJSU Student Support</h2>
        <div className="mt-4 border-t-[3px] border-double border-sjsu-gold pt-1.5" />
        <p className="mt-5 max-w-sm font-display text-xl italic leading-snug text-white/80">
          Answers about classes, deadlines and campus life, drawn from <span className="not-italic text-white underline decoration-sjsu-gold decoration-2 underline-offset-4">SJSU&rsquo;s own pages</span>.
        </p>
      </div>

      <section aria-labelledby="rankings-heading">
        <h3 id="rankings-heading" className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/70">
          U.S. News 2027 &middot; National Universities
        </h3>
        <dl className="mt-3 grid grid-cols-2 gap-x-8">
          {RANKINGS.map((r) => (
            <div key={r.rank} className="flex flex-col-reverse border-t border-white/25 pt-3 pb-5">
              <dt className="mt-1.5 text-[13.5px] leading-snug text-white/85">
                {r.label}
                {r.note && <span className="italic text-white/65"> ({r.note})</span>}
              </dt>
              <dd className="font-display text-[48px] font-bold leading-none tracking-tight text-sjsu-gold">
                <span className="mr-0.5 align-top text-[24px]">#</span>
                {r.rank}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

export default function AuthLayout({ kicker, title, subtitle, children, footer, narrow = false }) {
  return (
    <div className={`flex bg-bg-main text-text-primary ${footer ? 'h-dvh' : 'min-h-screen'}`}>
      {!narrow && <Masthead />}
      <div className="flex min-w-0 flex-1 flex-col">
        <main className="flex min-h-0 flex-1 justify-center overflow-y-auto px-6 py-12">
          <div className="my-auto w-full max-w-[400px]">
            {/* On small screens, and on the narrow pages, the masthead shrinks to a nameplate. */}
            <div className={`mb-10 flex items-center gap-2.5 ${narrow ? '' : 'lg:hidden'}`}>
              <img src="/spartan.svg" alt="" className="size-7 shrink-0" />
              <span className="font-display text-xl font-semibold tracking-tight">SJSU Student Support</span>
            </div>

            {kicker && <p className="kicker mb-2">{kicker}</p>}
            <h1 className="font-display text-[34px] font-semibold leading-tight text-text-primary">{title}</h1>
            {subtitle && <p className="mt-2 mb-8 text-[15px] leading-relaxed text-text-secondary">{subtitle}</p>}
            {!subtitle && <div className="mb-8" />}

            {children}
          </div>
        </main>
        {footer && (
          <footer className="shrink-0 bg-bg-main px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-right text-xs text-text-secondary">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
