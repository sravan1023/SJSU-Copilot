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
  /** A bounded, human-readable summary used only for on-demand AI analysis. */
  brief: string;
}

export function buildResumeProfile(content: unknown): ResumeProfile {
  const normalized = normalizeResumeContent(content);
  const data = resumeToLatexPayload(normalized);
  const experience = (data.experience || []) as Array<{
    role?: string;
    company?: string;
    dates?: string;
    bullets?: string[];
  }>;
  const projects = (data.projects || []) as Array<{
    name?: string;
    context?: string;
    dates?: string;
    bullets?: string[];
  }>;
  const education = (data.education || []) as Array<{
    institution?: string;
    degree?: string;
    dates?: string;
  }>;
  const skillGroups = (data.skills || []) as Array<{ category?: string; items?: string }>;

  const skills = new Set<string>();
  for (const group of skillGroups) {
    for (const item of `${group.category}, ${group.items}`.split(/[,/|]+/)) {
      const skill = item.trim().toLowerCase();
      if (skill.length > 1) skills.add(skill);
    }
  }
  const titles = [
    ...experience.map((entry) => entry.role),
    ...projects.map((entry) => entry.name),
    education[0]?.degree || '',
  ].filter(Boolean) as string[];
  const resumeText = [
    data.summary,
    ...titles,
    ...experience.flatMap((entry) => entry.bullets || []),
    ...projects.flatMap((entry) => [entry.context, ...(entry.bullets || [])]),
    ...skillGroups.flatMap((entry) => [entry.category, entry.items]),
  ]
    .filter(Boolean)
    .join(' ');
  const terms = new Set(words(`${resumeText} ${titles.join(' ')}`));
  const categories = new Set([categoryOf(`${titles.join(' ')} ${resumeText}`)]);
  for (const title of titles) categories.add(categoryOf(title));

  const brief = [
    data.summary ? `Summary: ${data.summary}` : '',
    education[0]
      ? `Education: ${[education[0].institution, education[0].degree, education[0].dates]
          .filter(Boolean)
          .join(' · ')}`
      : '',
    ...experience.map((entry) =>
      [
        `Experience: ${[entry.role, entry.company, entry.dates].filter(Boolean).join(' · ')}`,
        ...(entry.bullets || []).map((bullet) => `- ${bullet}`),
      ].join('\n'),
    ),
    ...projects.map((entry) =>
      [
        `Project: ${[entry.name, entry.context, entry.dates].filter(Boolean).join(' · ')}`,
        ...(entry.bullets || []).map((bullet) => `- ${bullet}`),
      ].join('\n'),
    ),
    ...skillGroups.map(
      (group) => `Skills: ${[group.category, group.items].filter(Boolean).join(' · ')}`,
    ),
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 4_000);

  return {
    terms,
    skills: [...skills],
    categories: new Set([...categories].filter((category) => category !== 'Other')),
    titles,
    brief,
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
