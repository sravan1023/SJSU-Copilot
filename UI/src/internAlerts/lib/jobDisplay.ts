import type { SnapshotJob } from '../types/pipeline';

const DAY_MS = 86_400_000;

export type TrackStatus = 'saved' | 'applied' | 'interviewing';

export interface TrackRecord {
  status: TrackStatus;
  updatedAt: string;
}

export type TrackMap = Record<string, TrackRecord>;

export const TRACK_KEY = 'copilot-intern-track-v1';

/** The URL survives snapshot refreshes; the snapshot row id does not. */
export function jobKey(job: SnapshotJob): string {
  return job.job_url || `job-${job.id}`;
}

export function loadTracked(): TrackMap {
  try {
    const raw = localStorage.getItem(TRACK_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: TrackMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const record = value as Record<string, unknown>;
      if (
        record.status !== 'saved' &&
        record.status !== 'applied' &&
        record.status !== 'interviewing'
      ) {
        continue;
      }
      out[key] = {
        status: record.status,
        updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveTracked(tracked: TrackMap): void {
  try {
    localStorage.setItem(TRACK_KEY, JSON.stringify(tracked));
  } catch {
    // Private mode: tracking is a convenience, never a requirement.
  }
}

export function field(job: SnapshotJob, key: string): string {
  const value = job.raw_record?.[key];
  return typeof value === 'string' ? value.trim() : '';
}

/** 'Today', 'Yesterday', '3 days ago', or 'Nov 28' past a week. */
export function postedText(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return '';
  const posted = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today - posted) / DAY_MS);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(posted).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function updatedText(iso: string | null | undefined): string {
  if (!iso) return '';
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '';
  const mins = Math.round((Date.now() - time) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return 'yesterday';
  if (days < 45) return `${days} days ago`;
  return new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function initials(company: string): string {
  const clean = (company || '?').replace(/[^a-zA-Z0-9 ]/g, ' ').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

const TINTS = ['bg-gold-soft', 'bg-primary-soft', 'bg-danger-soft', 'bg-bg-hover'];

/** A deterministic, theme-aware tile so companies are easy to scan. */
export function tintFor(company: string): string {
  let hash = 0;
  for (let i = 0; i < company.length; i += 1) {
    hash = (hash * 31 + company.charCodeAt(i)) % 997;
  }
  return TINTS[hash % TINTS.length];
}

export function statusLabel(status: TrackStatus): string {
  if (status === 'applied') return 'Applied';
  if (status === 'interviewing') return 'Interviewing';
  return 'Saved';
}

/**
 * Listing descriptions arrive as HTML. Keep paragraph breaks, then treat the
 * result as text: the panel never injects employer markup into the app.
 */
export function plainText(html: string): string {
  if (!html) return '';
  const spaced = html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n');
  try {
    const doc = new DOMParser().parseFromString(spaced, 'text/html');
    return (doc.body.textContent || '')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } catch {
    return spaced.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
}
