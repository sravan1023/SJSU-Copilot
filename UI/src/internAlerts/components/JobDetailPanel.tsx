import { useEffect, useRef, useState } from 'react';
import { Bookmark, ChevronDown, Ellipsis, ExternalLink, X } from 'lucide-react';
import type { BoardJob, JobDetail } from '../types/jobs';
import JobFitRead from './JobFitRead';
import type { JobMatchDetails } from '../lib/resumeMatch';
import CompanyLogo from './CompanyLogo';
import { jobTypeLabel, plainText, postedText, remoteLabel, sourceLabel, statusLabel, type TrackRecord, type TrackStatus } from '../lib/jobDisplay';

interface JobDetailPanelProps {
  job: BoardJob;
  detail: JobDetail | null;
  loading: boolean;
  tracked: TrackRecord | null;
  matchDetails: JobMatchDetails | null;
  resumeReady: boolean;
  resumeBrief: string;
  autoAnalyze: boolean;
  onClose: () => void;
  onHideFromMatches?: () => void;
  onSetStatus: (status: TrackStatus | null) => void;
  onOpenResume?: () => void;
}

const DESCRIPTION_LIMIT = 520;
const STATUS_OPTIONS: TrackStatus[] = ['saved', 'applied', 'interviewing', 'offer'];
const LINK = 'rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline';
const DISCLOSURE = 'flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-semibold [&::-webkit-details-marker]:hidden';
const ICON_BUTTON = 'grid size-10 shrink-0 place-items-center rounded-md text-text-secondary hover:bg-bg-hover hover:text-text-primary';

function displayLocation(location: string): string {
  const parts = location.split(',').map((part) => part.trim());
  const [country, state, city] = parts;
  return parts.length === 3 && country === 'US' && /^[A-Z]{2}$/.test(state) && city
    ? city + ', ' + state
    : location;
}

export default function JobDetailPanel({
  job, detail, loading, tracked, matchDetails, resumeReady, resumeBrief, autoAnalyze,
  onClose, onHideFromMatches, onSetStatus, onOpenResume,
}: JobDetailPanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const statusRef = useRef<HTMLSelectElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const returnToStatus = useRef(false);
  const [showFullDescription, setShowFullDescription] = useState(false);
  const [matchOpen, setMatchOpen] = useState(autoAnalyze);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    if (!dialog) return;
    dialog.showModal();
    closeRef.current?.focus();
    return () => {
      dialog.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    if (!returnToStatus.current) return;
    returnToStatus.current = false;
    (statusRef.current ?? saveRef.current)?.focus();
  }, [tracked?.status]);

  const location = displayLocation(job.location || detail?.location || '');
  const workplace = remoteLabel(job.remote_status || detail?.remote_status || null);
  const posted = postedText(job.posted_date || detail?.posted_date || '').replace(/^(Today|Yesterday)$/, (value) => value.toLowerCase());
  const metadata = [
    job.company,
    location,
    workplace && !location.toLowerCase().includes(workplace.toLowerCase()) ? workplace : '',
    jobTypeLabel(job.job_type || detail?.job_type),
    posted && 'Posted ' + posted,
    job.salary || detail?.salary,
  ].filter(Boolean);
  const description = detail?.description ? plainText(detail.description) : '';
  const truncated = description.length > DESCRIPTION_LIMIT;
  const overview = truncated ? description.slice(0, DESCRIPTION_LIMIT).replace(/\s+\S*$/, '').trimEnd() + '…' : description;
  const applicationUrl = job.apply_url || detail?.apply_url;
  const hasFitResume = resumeReady && resumeBrief.trim().length >= 20;
  const source = sourceLabel(job.source_name || detail?.source_name || null);

  function changeStatus(status: TrackStatus | null) {
    returnToStatus.current = true;
    onSetStatus(status);
  }

  function closeActionsMenu(): boolean {
    const menu = menuRef.current;
    if (!menu?.open) return false;
    menu.open = false;
    menu.querySelector('summary')?.focus();
    return true;
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="job-detail-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!closeActionsMenu()) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && closeActionsMenu()) event.preventDefault();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
        else if (event.target instanceof Node && menuRef.current && !menuRef.current.contains(event.target)) menuRef.current.open = false;
      }}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-[38rem] flex-col bg-bg-surface p-0 text-text-primary shadow-xl backdrop:bg-black/30 open:flex sm:border-l sm:border-border-color"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 sm:px-7">
          <header className="pt-4 pb-5 sm:pt-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <CompanyLogo company={job.company} size={36} />
              <div className="flex items-center gap-1">
                {onHideFromMatches && (
                  <details ref={menuRef} className="relative">
                    <summary aria-label="More actions" className={ICON_BUTTON + ' cursor-pointer list-none [&::-webkit-details-marker]:hidden'}>
                      <Ellipsis size={19} aria-hidden="true" />
                    </summary>
                    <div className="absolute top-full right-0 z-10 w-max rounded-md border border-border-color bg-bg-surface p-1 shadow-sm">
                      <button type="button" onClick={onHideFromMatches} className="rounded px-3 py-2 text-sm hover:bg-bg-hover">
                        Hide from matches
                      </button>
                    </div>
                  </details>
                )}
                <button ref={closeRef} type="button" onClick={onClose} aria-label="Close role details" className={ICON_BUTTON}>
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
            <h2 id="job-detail-title" className="break-words text-[24px] leading-tight font-semibold tracking-tight sm:text-[26px]">{job.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-text-secondary">{metadata.join(' · ')}</p>
          </header>

          <section aria-labelledby="job-about" className="border-t border-border-color pt-4 pb-5">
            <h3 id="job-about" className="text-sm font-semibold">About the role</h3>
            {loading ? (
              <p role="status" className="mt-2 text-sm text-text-secondary">Loading description…</p>
            ) : description ? (
              <>
                <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-text-secondary">
                  {showFullDescription ? description : overview}
                </p>
                {truncated && (
                  <button type="button" className={LINK + ' mt-2'} aria-expanded={showFullDescription} onClick={() => setShowFullDescription((open) => !open)}>
                    {showFullDescription ? 'Show less' : 'Read more'}
                  </button>
                )}
              </>
            ) : applicationUrl ? (
              <a href={applicationUrl} target="_blank" rel="noopener noreferrer" className={LINK + ' mt-2 inline-flex items-center gap-1.5'}>
                Read the full posting on the employer&apos;s site
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            ) : (
              <p className="mt-2 text-sm text-text-secondary">The employer&apos;s description is unavailable.</p>
            )}
          </section>

          {hasFitResume || matchDetails ? (
            <details open={matchOpen} onToggle={(event) => setMatchOpen(event.currentTarget.open)} className="group border-t border-border-color">
              <summary className={DISCLOSURE}>
                Résumé match
                <ChevronDown size={15} aria-hidden="true" className="text-text-secondary group-open:rotate-180" />
              </summary>
              <div className="pb-4">
                {matchDetails && (
                  <div className="space-y-1.5 text-sm leading-relaxed text-text-secondary">
                    <p className="font-medium text-text-primary">{matchDetails.score}% keyword match</p>
                    <p>{matchDetails.matched.length ? 'In your résumé: ' + matchDetails.matched.join(', ') : 'No role keywords found in your résumé.'}</p>
                    {matchDetails.missing.length > 0 && <p>Other role keywords: {matchDetails.missing.join(', ')}</p>}
                  </div>
                )}
                {hasFitResume && <JobFitRead job={job} resumeReady={resumeReady} resumeBrief={resumeBrief} autoAnalyze={autoAnalyze} />}
              </div>
            </details>
          ) : onOpenResume && (
            <div className="border-t border-border-color py-3">
              <button type="button" className={LINK} onClick={onOpenResume}>Add résumé to check fit</button>
            </div>
          )}

          <p className="mt-4 text-xs text-text-secondary">Listing source: {source}</p>
        </div>

        <footer className="shrink-0 border-t border-border-color bg-bg-surface px-5 py-3 sm:px-7">
          <div className="flex flex-wrap items-center gap-2">
            {applicationUrl ? (
              <a href={applicationUrl} target="_blank" rel="noopener noreferrer"
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-brand px-3 text-center text-sm font-medium text-on-brand hover:bg-brand-hover sm:flex-none">
                Apply on employer site <ExternalLink size={14} aria-hidden="true" className="shrink-0" />
              </a>
            ) : <p className="min-h-11 content-center text-sm text-text-secondary">Application link unavailable</p>}
            {tracked ? (
              <div className="relative">
                <select ref={statusRef} aria-label="Application status" value={tracked.status}
                  onChange={(event) => changeStatus(event.target.value ? event.target.value as TrackStatus : null)}
                  className="min-h-11 w-[8rem] appearance-none rounded-md border border-border-color bg-bg-surface px-3 pr-8 text-sm font-medium text-text-primary"
                >
                  {STATUS_OPTIONS.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
                  <option value="">Remove from applications</option>
                </select>
                <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-text-secondary" />
              </div>
            ) : (
              <button ref={saveRef} type="button" onClick={() => changeStatus('saved')}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-border-color px-3 text-sm font-medium hover:bg-bg-hover">
                <Bookmark size={15} aria-hidden="true" /> Save
              </button>
            )}
          </div>
          <p className="mt-3 text-[10px] leading-relaxed text-text-secondary">
            Student Support links to the employer&apos;s application and never submits one for you. Your
            status stays in this browser.
          </p>
        </footer>
      </div>
    </dialog>
  );
}
