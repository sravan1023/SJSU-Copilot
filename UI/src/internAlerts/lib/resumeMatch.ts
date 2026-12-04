// Resume-to-job match scoring for the Job Board. This runs entirely in the
// browser on the student's saved resume; no job text is sent to a model.
// @ts-expect-error resumeContent is a plain JS module shared with the resume page.
import { normalizeResumeContent, resumeToLatexPayload } from '../../resume/resumeContent';
import type { BoardJob } from '../types/jobs';

const STOP = new Set(
  'a an and are as at be by for from has have in is it its of on or that the to was were will with you your'.split(
    ' ',
  ),
);

const CATEGORY_KEYWORDS: Array<[string, string[]]> = [
  ['Software Engineering', ['software', 'developer', 'frontend', 'backend', 'full stack', 'full-stack', 'mobile', 'swe', 'platform', 'infrastructure']],
  ['Data Analysis', ['data analyst', 'analytics', 'business intelligence', 'sql']],
  ['Machine Learning and AI', ['machine learning', 'artificial intelligence', ' ml ', ' ai ', 'data scientist', 'deep learning']],
  ['Product Management', ['product manager', 'product owner']],
  ['Cybersecurity', ['security', 'cyber', 'infosec']],
  ['Design', ['design', 'designer', 'ux', 'ui']],
  ['Engineering and Development', ['engineer', 'engineering', 'devops', 'systems']],
];

function words(value: string): string[] {
  return String(value || '')
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .map((word) => word.replace(/^\.+|\.+$/g, ''))
    .filter((word) => word.length > 1 && !STOP.has(word));
}

function categoryOf(text: string): string {
  const lower = ` ${String(text || '').toLowerCase()} `;
  for (const [label, keywords] of CATEGORY_KEYWORDS) {
    if (keywords.some((keyword) => lower.includes(keyword))) return label;
  }
  return 'Other';
}

export interface ResumeProfile {
  terms: Set<string>;
  skills: string[];
  categories: Set<string>;
  titles: string[];
}

export function buildResumeProfile(content: unknown): ResumeProfile {
  const normalized = normalizeResumeContent(content);
  const data = resumeToLatexPayload(normalized);
  const skills = new Set<string>();
  for (const group of data.skills) {
    for (const item of `${group.category}, ${group.items}`.split(/[,/|]+/)) {
      const skill = item.trim().toLowerCase();
      if (skill.length > 1) skills.add(skill);
    }
  }
  const titles = [
    ...data.experience.map((entry: { role?: string }) => entry.role),
    ...data.projects.map((entry: { name?: string }) => entry.name),
    data.education[0]?.degree || '',
  ].filter(Boolean);
  const resumeText = [
    data.summary,
    ...titles,
    ...data.experience.flatMap((entry: { bullets?: string[] }) => entry.bullets || []),
    ...data.projects.flatMap((entry: { context?: string; bullets?: string[] }) => [entry.context, ...(entry.bullets || [])]),
    ...data.skills.flatMap((entry: { category?: string; items?: string }) => [entry.category, entry.items]),
  ]
    .filter(Boolean)
    .join(' ');
  const terms = new Set(words(`${resumeText} ${titles.join(' ')}`));
  const categories = new Set([categoryOf(`${titles.join(' ')} ${resumeText}`)]);
  for (const title of titles) categories.add(categoryOf(title));
  return {
    terms,
    skills: [...skills],
    categories: new Set([...categories].filter((category) => category !== 'Other')),
    titles,
  };
}

/** A 0–100 score, or null when the student has no saved resume content. */
export function scoreJob(job: BoardJob, profile: ResumeProfile | null): number | null {
  if (!profile) return null;
  const titleWords = words(job.title);
  if (titleWords.length === 0) return null;
  const titleOverlap =
    titleWords.filter((word) => profile.terms.has(word)).length / titleWords.length;
  const jobText = `${job.title} ${(job.tags || []).join(' ')}`.toLowerCase();
  const skillHits = profile.skills.filter((skill) => jobText.includes(skill)).length;
  const categoryMatch = profile.categories.has(categoryOf(job.title));
  const fit = (job.tags || []).find((tag) =>
    /^(strong|good|broad swe|adjacent|technical \/ adjacent)$/i.test(tag),
  );
  const fitBonus = fit
    ? /^strong$/i.test(fit)
      ? 7
      : /^good$/i.test(fit)
        ? 5
        : /^broad/i.test(fit)
          ? 4
          : 2
    : 0;
  const internBonus = /intern|co-op|coop/i.test(job.title) ? 2 : 0;
  const freshness = job.posted_date && Date.now() - Date.parse(job.posted_date) < 14 * 86_400_000;
  // A small deterministic spread keeps otherwise similar roles from tying.
  let hash = 0;
  for (let i = 0; i < job.id.length; i += 1) hash = (hash * 31 + job.id.charCodeAt(i)) % 5;
  const raw =
    52 +
    titleOverlap * 24 +
    Math.min(skillHits, 8) * 2.2 +
    (categoryMatch ? 8 : 0) +
    fitBonus +
    internBonus +
    (freshness ? 1 : 0) +
    hash;
  return Math.max(58, Math.min(96, Math.round(raw)));
}
