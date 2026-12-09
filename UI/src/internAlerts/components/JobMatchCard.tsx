import { Bookmark, BookmarkCheck } from 'lucide-react';
import type { BoardJob } from '../types/jobs';
import CompanyLogo from './CompanyLogo';

interface JobMatchCardProps {
  job: BoardJob;
  saved: boolean;
  tone: 'blue' | 'green' | 'gold';
  onOpen: () => void;
  onToggleSaved: () => void;
}

const TONE = {
  blue: 'bg-primary-soft/60',
  green: 'bg-success-soft/70',
  gold: 'bg-gold-soft/45',
};

export default function JobMatchCard({ job, saved, tone, onOpen, onToggleSaved }: JobMatchCardProps) {
  return (
    <article className="relative flex min-h-[7rem] min-w-0 overflow-hidden rounded-xl border border-border-color bg-bg-surface hover:border-primary/40">
      <button
        type="button"
        aria-label={'View ' + job.title + ' at ' + job.company}
        onClick={onOpen}
        className={'flex min-w-0 flex-1 flex-col items-start px-4 pb-3.5 pt-3.5 pr-14 text-left focus-visible:outline-offset-[-3px] ' + TONE[tone]}
      >
        <span className="flex w-full min-w-0 items-center gap-2 text-xs text-text-secondary">
          <CompanyLogo company={job.company} size={22} />
          <span className="truncate">{job.company}</span>
        </span>
        <span className="mt-2 line-clamp-2 break-words text-[15px] font-semibold leading-snug">{job.title}</span>
        {job.location && <span className="mt-1 line-clamp-1 w-full text-xs text-text-secondary">{job.location}</span>}
      </button>
      <button
        type="button"
        aria-pressed={saved}
        aria-label={(saved ? 'Remove saved role ' : 'Save ') + job.title}
        onClick={onToggleSaved}
        className="absolute right-2 top-2 inline-flex size-10 items-center justify-center rounded-md text-text-secondary hover:bg-bg-surface hover:text-primary aria-pressed:text-primary"
      >
        {saved ? <BookmarkCheck size={17} aria-hidden="true" /> : <Bookmark size={17} aria-hidden="true" />}
      </button>
    </article>
  );
}
