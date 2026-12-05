// Resume-to-job match scoring for the Job Board. This runs entirely in the
// browser on the student's saved resume; no role/candidate pair is sent to a
// model. The percentage is weighted keyword coverage: the resume terms are
// extracted by section, the role terms come from its title (and any
// non-generic feed tags), and the two vectors are compared with a small
// category prior.
// @ts-expect-error resumeContent is a plain JS module shared with the resume page.
import { normalizeResumeContent, resumeToLatexPayload } from '../../resume/resumeContent';
import type { BoardJob } from '../types/jobs';

const STOP = new Set(
  `a an and are as at be been by for from had has have in is it its of on or that the to was
  were will with you your we our they their this these those using used use built build building
  developed developing work worked working experience experiences project projects team teams role
  roles job jobs candidate candidates responsibility responsibilities requirement requirements
  preferred required plus etc via per across including include includes strong good ability skills
  skill knowledge familiarity proficiency proficient excellent great new grad graduate summer fall
  spring internship intern co op 2024 2025 2026 2027`
    .split(/\s+/)
    .filter(Boolean),
);

// Generic role words carry less evidence than domain words. They still matter,
// but a title full of them should not look like a perfect match on its own.
const TITLE_GENERIC = new Set(
  `engineer engineering software developer development intern internship new grad graduate senior
  staff lead principal associate summer fall spring co op analyst manager product program`
    .split(/\s+/)
    .filter(Boolean),
);

const TITLE_SPECIFIC = new Set(
  `machine learning ai artificial intelligence data analytics science backend back end frontend
  front end fullstack full stack cloud security cyber embedded firmware infrastructure platform
  distributed systems system network mobile ios android nlp vision robotics quantitative devops
  reliability database api web gpu compiler graphics research algorithms algorithm test testing
  automation kubernetes docker aws azure gcp java python cpp csharp javascript typescript react
  node sql nosql spark hadoop terraform linux git`
    .split(/\s+/)
    .filter(Boolean),
);

const NOISE_TAG =
  /^(strong|good|broad swe|adjacent|technical \/ adjacent|unverified flat technical title|explicit title signal|entry-level|not)$/i;

// Aliases are deliberately narrow. They map the short forms students actually
// use into the same vocabulary as employer titles without inventing meaning.
const ALIASES: Record<string, string[]> = {
  ml: ['phrase:machine learning', 'ml'],
  ai: ['phrase:artificial intelligence', 'ai'],
  llm: ['phrase:large language model', 'llm'],
  llms: ['phrase:large language model', 'llm'],
  nlp: ['phrase:natural language processing', 'nlp'],
  genai: ['phrase:generative ai', 'genai'],
  mlops: ['phrase:ml ops', 'mlops'],
  swe: ['phrase:software engineer', 'phrase:software engineering', 'swe'],
  js: ['javascript'],
  ts: ['typescript'],
  py: ['python'],
  'c++': ['cpp'],
  'c#': ['csharp'],
  node: ['nodejs'],
  nodejs: ['nodejs'],
  react: ['react'],
  reactjs: ['react'],
  nextjs: ['nextjs'],
  postgres: ['postgresql'],
  postgresql: ['postgresql'],
  k8s: ['kubernetes'],
  kubernetes: ['kubernetes'],
  aws: ['aws', 'phrase:amazon web services'],
  gcp: ['gcp', 'phrase:google cloud'],
  azure: ['azure'],
  qa: ['qa', 'phrase:quality assurance'],
  sre: ['sre', 'phrase:site reliability engineer', 'phrase:site reliability engineering'],
  devops: ['devops'],
  frontend: ['frontend', 'phrase:front end'],
  backend: ['backend', 'phrase:back end'],
  fullstack: ['fullstack', 'phrase:full stack'],
  microservices: ['microservices', 'phrase:micro services'],
  analysis: ['analytics'],
  analytics: ['analytics'],
  developer: ['develop'],
  development: ['develop'],
  designer: ['design'],
  researcher: ['research'],
  consultant: ['consult'],
  manager: ['manage'],
};

const PHRASES = [
  'machine learning',
  'deep learning',
  'artificial intelligence',
  'data science',
  'data engineering',
  'data analytics',
  'data pipeline',
  'data pipelines',
  'data warehouse',
  'software engineer',
  'software engineering',
  'software development',
  'computer science',
  'computer engineering',
  'electrical engineering',
  'distributed systems',
  'operating systems',
  'computer vision',
  'natural language processing',
  'full stack',
  'front end',
  'back end',
  'rest api',
  'rest apis',
  'api design',
  'cloud computing',
  'cloud infrastructure',
  'cyber security',
  'information security',
  'product management',
  'project management',
  'business intelligence',
  'embedded systems',
  'real time',
  'signal processing',
  'reinforcement learning',
  'generative ai',
  'large language model',
  'large language models',
  'site reliability engineer',
  'site reliability engineering',
  'platform engineering',
  'infrastructure engineering',
  'mobile development',
  'ios development',
  'android development',
  'web development',
  'game development',
  'quality assurance',
  'unit testing',
  'integration testing',
  'test automation',
  'test coverage',
  'continuous integration',
  'continuous delivery',
  'ci cd',
  'object oriented',
  'micro services',
  'distributed computing',
  'parallel computing',
  'amazon web services',
  'google cloud',
  'spring boot',
  'node js',
  'react js',
  'next js',
  'vue js',
  'machine learning operations',
  'ml ops',
  'large scale',
  'high volume',
  'data structures',
  'algorithms',
  'database management',
  'version control',
  'code review',
  'cross functional',
  'stakeholder management',
  'financial analysis',
  'financial modeling',
];

type TermVector = Map<string, number>;
const JOB_VECTORS = new Map<string, TermVector>();

const CATEGORY_KEYWORDS: Array<[string, string[]]> = [
  [
    'Machine Learning and AI',
    [
      'machine learning',
      'artificial intelligence',
      'deep learning',
      'computer vision',
      'natural language processing',
      'data scientist',
      'ml engineer',
      'ai engineer',
      'generative ai',
      'large language model',
      ' llm ',
      ' nlp ',
      ' ml ',
      ' ai ',
    ],
  ],
  [
    'Data Analysis',
    [
      'data analyst',
      'analytics',
      'business intelligence',
      'data engineer',
      'data engineering',
      'data platform',
      'data pipeline',
      'data warehouse',
      ' etl ',
      ' sql ',
    ],
  ],
  [
    'Software Engineering',
    [
      'software',
      'developer',
      'frontend',
      'front end',
      'backend',
      'back end',
      'full stack',
      'fullstack',
      'mobile',
      'swe',
      'platform',
      'infrastructure',
      'devops',
      'site reliability',
      'embedded',
      'firmware',
      'cloud',
      ' api ',
    ],
  ],
  ['Cybersecurity', ['security', 'cyber', 'infosec', 'information security']],
  ['Product Management', ['product manager', 'product owner', 'product management']],
  ['Design', ['design', 'designer', ' ux ', ' ui ']],
  [
    'Engineering and Development',
    [
      'engineer',
      'engineering',
      'systems',
      'hardware',
      'mechanical',
      'electrical',
      'civil',
      'chemical',
      'manufacturing',
      'operations',
      'research',
    ],
  ],
];

function normalizeText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9+#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stem(word: string): string {
  if (word.length <= 4 || /[+#]$/.test(word)) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ment') && word.length > 6) return word.slice(0, -4);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
  return word;
}

function termsForToken(token: string): string[] {
  if (!token || STOP.has(token) || /^\d+$/.test(token)) return [];
  const alias = ALIASES[token];
  if (alias) return alias;
  return [stem(token)];
}

function addTerm(vector: TermVector, term: string, weight: number): void {
  vector.set(term, (vector.get(term) || 0) + weight);
}

function hasPhrase(text: string, phrase: string): boolean {
  return ` ${text} `.includes(` ${phrase} `);
}

function addText(
  vector: TermVector,
  text: string,
  weight: number,
  tokenWeight?: (token: string) => number,
): void {
  const normalized = normalizeText(text);
  if (!normalized) return;
  for (const token of normalized.split(' ')) {
    for (const term of termsForToken(token)) {
      addTerm(vector, term, weight * (tokenWeight?.(term) ?? 1));
    }
  }
  for (const phrase of PHRASES) {
    if (hasPhrase(normalized, phrase)) {
      addTerm(vector, `phrase:${phrase}`, weight * 1.8);
    }
  }
}

function categoryOf(text: string): string {
  const lower = ` ${normalizeText(text)} `;
  for (const [label, keywords] of CATEGORY_KEYWORDS) {
    if (keywords.some((keyword) => lower.includes(keyword))) return label;
  }
  return 'Other';
}

function titleTokenWeight(term: string): number {
  if (term.startsWith('phrase:')) return 1;
  if (TITLE_SPECIFIC.has(term)) return 1.5;
  if (TITLE_GENERIC.has(term)) return 0.55;
  return 0.9;
}

function jobVector(job: BoardJob): TermVector {
  const key = `${job.id}:${job.title}`;
  const cached = JOB_VECTORS.get(key);
  if (cached) return cached;

  const vector: TermVector = new Map();
  addText(vector, job.title, 1, titleTokenWeight);
  for (const tag of job.tags || []) {
    if (!NOISE_TAG.test(tag.trim())) addText(vector, tag, 0.8);
  }
  JOB_VECTORS.set(key, vector);
  return vector;
}

export interface ResumeProfile {
  vector: TermVector;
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
  const leadership = (data.leadership || []) as Array<{ role?: string; bullets?: string[] }>;
  const volunteer = (data.volunteer || []) as Array<{ role?: string; bullets?: string[] }>;
  const awards = (data.awards || []) as Array<{ title?: string; org?: string }>;
  const publications = (data.publications || []) as Array<{ text?: string }>;
  const extraSections = (data.extra_sections || []) as Array<{ heading?: string; items?: string[] }>;

  const vector: TermVector = new Map();
  if (data.summary) addText(vector, data.summary, 1.1);
  if (education[0]?.degree) addText(vector, education[0].degree, 2.2);
  for (const entry of experience) {
    if (entry.role) addText(vector, entry.role, 3.2);
    for (const bullet of entry.bullets || []) addText(vector, bullet, 1.4);
  }
  for (const project of projects) {
    if (project.name) addText(vector, project.name, 2.4);
    if (project.context) addText(vector, project.context, 2);
    for (const bullet of project.bullets || []) addText(vector, bullet, 1.3);
  }
  for (const group of skillGroups) {
    if (group.category) addText(vector, group.category, 1.2);
    if (group.items) addText(vector, group.items, 4);
  }
  for (const entry of [...leadership, ...volunteer]) {
    if (entry.role) addText(vector, entry.role, 1.8);
    for (const bullet of entry.bullets || []) addText(vector, bullet, 1);
  }
  for (const award of awards) {
    addText(vector, `${award.title || ''} ${award.org || ''}`, 1.2);
  }
  for (const publication of publications) {
    if (publication.text) addText(vector, publication.text, 1.1);
  }
  for (const section of extraSections) {
    if (section.heading) addText(vector, section.heading, 1.2);
    for (const item of section.items || []) addText(vector, item, 1);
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
    vector,
    categories: new Set([...categories].filter((category) => category !== 'Other')),
    titles,
    brief,
  };
}

function displayTerm(term: string): string {
  return term.startsWith('phrase:') ? term.slice(7) : term;
}

function pickDisplayTerms(entries: Array<[string, number]>, limit = 6): string[] {
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);
  const labels: string[] = [];
  const covered = new Set<string>();
  for (const [term] of sorted) {
    if (!term.startsWith('phrase:')) continue;
    const label = displayTerm(term);
    labels.push(label);
    for (const word of label.split(' ')) covered.add(word);
    if (labels.length === limit) return labels;
  }
  for (const [term] of sorted) {
    if (term.startsWith('phrase:') || covered.has(term)) continue;
    labels.push(displayTerm(term));
    if (labels.length === limit) break;
  }
  return labels;
}

export interface JobMatchDetails {
  score: number;
  matched: string[];
  missing: string[];
  matchedCount: number;
}

/** The same score `scoreJob` returns, plus the evidence a reader can inspect. */
export function explainJobMatch(
  job: BoardJob,
  profile: ResumeProfile | null,
): JobMatchDetails | null {
  if (!profile || profile.vector.size === 0) return null;
  const role = jobVector(job);
  if (role.size === 0) return null;

  let total = 0;
  let matched = 0;
  let matchedTerms = 0;
  let specificWeight = 0;
  let neutralWeight = 0;
  let genericWeight = 0;
  const matchedEntries: Array<[string, number]> = [];
  const missingEntries: Array<[string, number]> = [];

  for (const [term, weight] of role) {
    total += weight;
    if (profile.vector.has(term)) {
      matched += weight;
      matchedTerms += 1;
      matchedEntries.push([term, weight]);
    } else {
      missingEntries.push([term, weight]);
    }
    if (term.startsWith('phrase:') || TITLE_SPECIFIC.has(term)) {
      specificWeight += weight;
    } else if (TITLE_GENERIC.has(term)) {
      genericWeight += weight;
    } else {
      neutralWeight += weight;
    }
  }
  if (total === 0) return null;

  // A title made only of "software engineer" is fully covered by almost every
  // software resume. Evidence weighting keeps that from looking like a perfect
  // match while still letting specific titles reach the top band.
  const evidence = specificWeight + neutralWeight * 0.5 + genericWeight * 0.2;
  const confidence = Math.min(1, evidence / 3.8);
  const coverage = matched / total;
  const categoryMatch = profile.categories.has(categoryOf(job.title));
  const depthBonus = matchedTerms >= 5 ? 5 : matchedTerms >= 3 ? 3 : 0;
  const raw =
    coverage * 100 * (0.55 + 0.45 * confidence) +
    (categoryMatch ? 8 : 0) +
    depthBonus;
  const score = Math.max(0, Math.min(97, Math.round(raw)));

  return {
    score,
    matched: pickDisplayTerms(matchedEntries),
    missing: pickDisplayTerms(
      missingEntries.filter(
        ([term]) => term.startsWith('phrase:') || TITLE_SPECIFIC.has(term),
      ),
      5,
    ),
    matchedCount: matchedTerms,
  };
}

/** A 0–100 weighted keyword-coverage score, or null without a saved resume. */
export function scoreJob(job: BoardJob, profile: ResumeProfile | null): number | null {
  return explainJobMatch(job, profile)?.score ?? null;
}
