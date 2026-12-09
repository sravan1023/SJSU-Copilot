// Resume-to-job match scoring for the Job Board. This runs entirely in the
// browser on the student's saved resume; no role/candidate pair is sent to a
// model.
//
// The score is an IDF-weighted keyword similarity, not a probability:
//   1. Resume terms are extracted by section (skills and titles weigh most).
//   2. Role terms come from the title plus skills the title implies
//      ("machine learning" implies python), because the feed has no JD.
//   3. Rare terms (kubernetes) count more than ubiquitous ones (software)
//      via IDF computed over the live feed.
//   4. Coverage (how much of the role you have) carries the score; cosine
//      similarity (how central those terms are to your resume) refines it.
//   5. Seniority and field mismatches are penalized so a student resume does
//      not top-rank staff roles.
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
  spring internship intern interns co op 2024 2025 2026 2027`
    .split(/\s+/)
    .filter(Boolean),
);

/** Generic title words: real signal, but weak on their own. */
const TITLE_GENERIC = new Set(
  `engineer engineering software developer development intern internship new grad graduate senior
  staff lead principal associate junior entry summer fall spring co op analyst manager product
  program`
    .split(/\s+/)
    .filter(Boolean),
);

/** Domain terms that actually discriminate one role from another. */
const TITLE_SPECIFIC = new Set(
  `machine learning ai artificial intelligence data analytics science backend back end frontend
  front end fullstack full stack cloud security cyber embedded firmware infrastructure platform
  distributed system systems network mobile ios android nlp vision robotics quantitative devops
  reliability database api web gpu compiler graphics research algorithm test testing automation
  kubernetes docker aws azure gcp java python cpp csharp c javascript typescript react node sql
  nosql spark hadoop terraform linux git machine learning operations mlops llm genai qa sre
  microservices kafka redis postgres postgresql spark pytorch tensorflow swift kotlin golang rust
  scala php ruby rails django flask spring nodejs nextjs html css ios android`
    .split(/\s+/)
    .filter(Boolean),
);

/** Never stem these: the stemmer would mangle them (kubernetes -> kubernet). */
const PROTECTED = new Set<string>([
  ...TITLE_SPECIFIC,
  ...TITLE_GENERIC,
  'analytics',
  'analysis',
  'physics',
  'mathematics',
  'economics',
  'logistics',
  'nodejs',
  'nextjs',
  'reactjs',
  'vuejs',
  'cplusplus',
  'cplusplus',
  'cpp',
  'csharp',
  'golang',
  'devops',
  'mlops',
  'sre',
  'qa',
  'api',
  'apis',
  'ios',
  'aws',
  'gcp',
  'azure',
]);

const NOISE_TAG =
  /^(strong|good|broad swe|adjacent|technical \/ adjacent|unverified flat technical title|explicit title signal|entry-level|not)$/i;

/** Canonicalize the short forms students and titles actually use. */
const ALIASES: Record<string, string[]> = {
  ml: ['phrase:machine learning', 'ml'],
  ai: ['phrase:artificial intelligence', 'ai'],
  llm: ['phrase:large language model', 'llm'],
  llms: ['phrase:large language model', 'llm'],
  genai: ['phrase:generative ai', 'genai'],
  'gen ai': ['phrase:generative ai'],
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
  'react.js': ['react'],
  nextjs: ['nextjs'],
  'next.js': ['nextjs'],
  postgres: ['postgresql'],
  postgresql: ['postgresql'],
  k8s: ['kubernetes'],
  kubernetes: ['kubernetes'],
  aws: ['aws', 'phrase:amazon web services'],
  gcp: ['gcp', 'phrase:google cloud'],
  azure: ['azure'],
  qa: ['qa', 'phrase:quality assurance'],
  sre: ['sre', 'phrase:site reliability engineer'],
  devops: ['devops'],
  frontend: ['frontend', 'phrase:front end'],
  'front-end': ['frontend'],
  backend: ['backend', 'phrase:back end'],
  'back-end': ['backend'],
  fullstack: ['fullstack', 'phrase:full stack'],
  'full-stack': ['fullstack'],
  microservices: ['microservices'],
  analysis: ['analytics'],
  analytics: ['analytics'],
  developer: ['develop'],
  development: ['develop'],
  designer: ['design'],
  researcher: ['research'],
  consultant: ['consult'],
  manager: ['manage'],
  testing: ['test'],
  automated: ['automation'],
  golang: ['golang', 'go'],
  cpp: ['cpp'],
  csharp: ['csharp'],
  'c/c++': ['cpp', 'c'],
  'rust/c++': ['rust', 'cpp'],
  cicd: ['phrase:ci cd'],
  'ci/cd': ['phrase:ci cd'],
  rest: ['phrase:rest api', 'api'],
  graphql: ['graphql', 'api'],
  etl: ['etl', 'phrase:data pipeline'],
  nlp: ['nlp', 'phrase:natural language processing'],
  cv: ['phrase:computer vision'],
  rl: ['phrase:reinforcement learning'],
  // Plural forms that stemming must not leave split (both sides are protected
  // vocabulary, so without these "systems" never meets resume "system").
  systems: ['system'],
  services: ['service'],
  operations: ['operation'],
  networks: ['network'],
  apis: ['api'],
  models: ['model'],
  pipelines: ['pipeline', 'phrase:data pipeline'],
};

const PHRASES = [
  'machine learning',
  'deep learning',
  'artificial intelligence',
  'data science',
  'data engineering',
  'data analysis',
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

/**
 * Skills a title implies, so "frontend engineer" can match a resume that says
 * React/TypeScript without saying "frontend". Implied terms weigh less than
 * literal title terms: matching them helps, missing them hurts only a little.
 */
const ROLE_IMPLIED: Array<[RegExp, string[]]> = [
  [/machine learning|deep learning|\bml\b/, ['python', 'phrase:machine learning', 'pytorch', 'tensorflow', 'statistics']],
  [/artificial intelligence|\bai\b|generative ai|llm/, ['python', 'phrase:artificial intelligence', 'phrase:machine learning', 'pytorch']],
  [/natural language|nlp/, ['python', 'nlp', 'phrase:natural language processing', 'phrase:machine learning']],
  [/computer vision/, ['python', 'phrase:computer vision', 'pytorch', 'phrase:machine learning']],
  [/data engineer|data platform|data pipeline/, ['sql', 'python', 'spark', 'etl', 'phrase:data pipeline', 'phrase:data engineering']],
  [/data scientist/, ['python', 'statistics', 'phrase:machine learning', 'sql', 'phrase:data science']],
  [/data analyst|analytics|business intelligence/, ['sql', 'python', 'analytics', 'tableau', 'excel']],
  [/frontend|front end|web\b|ui\b.*engineer|client platform/, ['javascript', 'typescript', 'react', 'html', 'css', 'frontend']],
  [/\bbackend\b|back end|server/, ['python', 'java', 'nodejs', 'sql', 'api', 'backend', 'microservices']],
  [/full.?stack/, ['javascript', 'typescript', 'react', 'nodejs', 'sql', 'fullstack']],
  [/\bmobile\b/, ['swift', 'kotlin', 'ios', 'android', 'react native']],
  [/\bios\b/, ['swift', 'ios', 'xcode']],
  [/\bandroid\b/, ['kotlin', 'java', 'android']],
  [/devops|sre|platform engineer|infrastructure|reliability/, ['docker', 'kubernetes', 'aws', 'linux', 'phrase:ci cd', 'terraform']],
  [/cloud/, ['aws', 'docker', 'kubernetes', 'cloud']],
  [/embedded|firmware|hardware/, ['c', 'cpp', 'firmware', 'embedded', 'rtos']],
  [/security|cyber|infosec/, ['security', 'network', 'cryptography', 'linux']],
  [/distributed|systems|infrastructure|platform/, ['phrase:distributed systems', 'microservices', 'docker', 'kubernetes', 'systems']],
  [/\bapi\b/, ['api', 'phrase:rest api', 'nodejs', 'python']],
  [/database|sql/, ['sql', 'postgresql', 'database']],
  [/test|qa|quality/, ['test', 'phrase:quality assurance', 'phrase:test automation', 'selenium', 'pytest']],
  [/network/, ['network', 'tcp', 'linux']],
  [/robotics/, ['python', 'cpp', 'ros', 'phrase:computer vision']],
  [/quant|trading/, ['python', 'statistics', 'cpp', 'mathematics']],
  [/product/, ['product', 'analytics', 'sql', 'stakeholder management']],
];

const SENIOR_RE = /\b(senior|sr\.?|staff|principal|lead|manager|director|vp|vice president|chief|architect|distinguished|partner)\b/i;
const ENTRY_RE = /\b(intern|internship|co-?op|new grad|entry|junior|university|grad)\b/i;

type TermVector = Map<string, number>;
const JOB_VECTORS = new Map<string, TermVector>();

/* Corpus IDF: rare terms count more than ubiquitous ones. */
let CORPUS_N = 0;
let CORPUS_VERSION = 0;
const CORPUS_DF = new Map<string, number>();
const CORPUS_IDF = new Map<string, number>();
let CORPUS_MEDIAN_IDF = 3;

function idfOf(term: string): number {
  return CORPUS_IDF.get(term) ?? CORPUS_MEDIAN_IDF;
}

/** Recompute document frequencies over the live feed. Cheap for ~2k roles. */
export function updateMatchCorpus(jobs: BoardJob[]): void {
  CORPUS_N = jobs.length;
  CORPUS_VERSION += 1;
  CORPUS_DF.clear();
  CORPUS_IDF.clear();
  JOB_VECTORS.clear();
  JOB_IMPLIED.clear();
  if (jobs.length === 0) {
    CORPUS_MEDIAN_IDF = 3;
    return;
  }
  for (const job of jobs) {
    const base = jobBaseVector(job);
    for (const term of base.keys()) {
      CORPUS_DF.set(term, (CORPUS_DF.get(term) || 0) + 1);
    }
  }
  const values: number[] = [];
  for (const [term, df] of CORPUS_DF) {
    const idf = Math.log(1 + CORPUS_N / (1 + df)) + 1;
    CORPUS_IDF.set(term, idf);
    values.push(idf);
  }
  values.sort((a, b) => a - b);
  CORPUS_MEDIAN_IDF = values.length > 0 ? values[Math.floor(values.length / 2)] : 3;
}

export function matchCorpusVersion(): number {
  return CORPUS_VERSION;
}

const CATEGORY_KEYWORDS: Array<[string, string[]]> = [
  [
    'Machine Learning and AI',
    [
      'machine learning', 'artificial intelligence', 'deep learning', 'computer vision',
      'natural language processing', 'data scientist', 'ml engineer', 'ai engineer',
      'generative ai', 'large language model', ' llm ', ' nlp ', ' ml ', ' ai ',
    ],
  ],
  [
    'Data Analysis',
    [
      'data analyst', 'analytics', 'business intelligence', 'data engineer',
      'data engineering', 'data platform', 'data pipeline', 'data warehouse', ' etl ', ' sql ',
    ],
  ],
  [
    'Software Engineering',
    [
      'software', 'developer', 'frontend', 'front end', 'backend', 'back end',
      'full stack', 'fullstack', 'mobile', 'swe', 'platform', 'infrastructure',
      'devops', 'site reliability', 'embedded', 'firmware', 'cloud', ' api ',
    ],
  ],
  ['Cybersecurity', ['security', 'cyber', 'infosec', 'information security']],
  ['Product Management', ['product manager', 'product owner', 'product management']],
  ['Design', ['design', 'designer', ' ux ', ' ui ']],
  [
    'Engineering and Development',
    [
      'engineer', 'engineering', 'systems', 'hardware', 'mechanical', 'electrical',
      'civil', 'chemical', 'manufacturing', 'operations', 'research',
    ],
  ],
];

function normalizeText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/c\+\+/g, ' cpp ')
    .replace(/c#/g, ' csharp ')
    .replace(/[^a-z0-9+#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stem(word: string): string {
  if (PROTECTED.has(word)) return word;
  if (word.length <= 4 || /[+#]$/.test(word)) return word;
  if (word.endsWith('ies') && word.length > 5) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 6) return word.slice(0, -3);
  if (word.endsWith('ment') && word.length > 7) return word.slice(0, -4);
  if (word.endsWith('ed') && word.length > 5) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 5 && /(ches|shes|sses|xes|zes)$/.test(word)) {
    return word.slice(0, -2);
  }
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

/** Terms we recognize as skills. Anything else in a title is usually a team or
 * product name (DeepMind, ChatGPT, Behavior) and must not dominate the score
 * just because it is rare. */
function isSkillTerm(term: string): boolean {
  if (term.startsWith('phrase:')) return true;
  return TITLE_SPECIFIC.has(term) || TITLE_GENERIC.has(term);
}

/** Literal title terms (what the score covers). Cached by role id. */
const JOB_IMPLIED = new Map<string, TermVector>();

function jobBaseVector(job: BoardJob): TermVector {
  const key = `${job.id}:${job.title}`;
  const cached = JOB_VECTORS.get(key);
  if (cached) return cached;

  const vector: TermVector = new Map();
  addText(vector, job.title, 1, titleTokenWeight);
  for (const tag of job.tags || []) {
    const trimmed = tag.trim();
    if (!trimmed || NOISE_TAG.test(trimmed)) continue;
    addText(vector, trimmed, 0.6);
  }
  JOB_VECTORS.set(key, vector);
  return vector;
}

/**
 * Skills the title implies ("frontend" implies React). Matched implied skills
 * add a small bonus; missing ones never sink the score, because the feed has
 * no JD to prove the role actually needs them.
 */
function jobImpliedVector(job: BoardJob): TermVector {
  const key = `${job.id}:${job.title}`;
  const cached = JOB_IMPLIED.get(key);
  if (cached) return cached;

  const vector: TermVector = new Map();
  const titleLower = ` ${normalizeText(job.title)} `;
  for (const [pattern, skills] of ROLE_IMPLIED) {
    if (pattern.test(titleLower)) {
      for (const skill of skills) {
        addTerm(vector, skill.startsWith('phrase:') ? skill : stem(skill), 0.35);
      }
    }
  }
  JOB_IMPLIED.set(key, vector);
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
  const literal = jobBaseVector(job);
  if (literal.size === 0) return null;
  const implied = jobImpliedVector(job);

  const hasCorpus = CORPUS_N > 0;
  const weigh = (term: string, jobWeight: number): number => {
    let idf = hasCorpus ? idfOf(term) : 1;
    let weight = jobWeight;
    if (!isSkillTerm(term)) {
      // Team/product names: keep them visible in the evidence, but cap their
      // influence so missing "deepmind" cannot sink an otherwise strong match.
      weight = Math.min(weight, 0.4);
      idf = Math.min(idf, 2.5);
    }
    return weight * idf;
  };

  let total = 0;
  let matched = 0;
  let matchedTerms = 0;
  let dot = 0;
  let jobNormSq = 0;
  const matchedEntries: Array<[string, number]> = [];
  const missingEntries: Array<[string, number]> = [];

  for (const [term, jobWeight] of literal) {
    const weighted = weigh(term, jobWeight);
    total += weighted;
    jobNormSq += weighted * weighted;
    const resumeWeight = profile.vector.get(term) || 0;
    if (resumeWeight > 0) {
      matched += weighted;
      matchedTerms += 1;
      dot += weighted * resumeWeight * idfOf(term);
      matchedEntries.push([term, weighted]);
    } else {
      missingEntries.push([term, weighted]);
    }
  }
  if (total === 0) return null;

  // Implied skills are bonus-only: matching "docker" on a platform role helps,
  // but the feed never proves the role needs it, so missing it never hurts.
  let impliedTotal = 0;
  let impliedMatched = 0;
  for (const [term, jobWeight] of implied) {
    const weighted = weigh(term, jobWeight);
    impliedTotal += weighted;
    jobNormSq += weighted * weighted;
    const resumeWeight = profile.vector.get(term) || 0;
    if (resumeWeight > 0) {
      impliedMatched += weighted;
      matchedTerms += 1;
      dot += weighted * resumeWeight * idfOf(term);
      matchedEntries.push([term, weighted]);
    } else {
      missingEntries.push([term, weighted]);
    }
  }
  const impliedBonus =
    impliedTotal > 0 ? (impliedMatched / impliedTotal) * 8 : 0;

  let resumeNormSq = 0;
  for (const [, resumeWeight] of profile.vector) {
    // Norm uses the median IDF so resume-only terms do not inflate it.
    const weighted = resumeWeight * CORPUS_MEDIAN_IDF;
    resumeNormSq += weighted * weighted;
  }
  const cosine =
    resumeNormSq > 0 && jobNormSq > 0
      ? dot / (Math.sqrt(resumeNormSq) * Math.sqrt(jobNormSq))
      : 0;

  const coverage = matched / total;
  // Generic titles ("software engineer") carry little IDF evidence, so they
  // cannot reach the top band on coverage alone.
  const confidence = Math.min(1, total / 14);
  const category = categoryOf(job.title);
  const categoryMatch = profile.categories.has(category);
  const categoryMismatch =
    category !== 'Other' &&
    profile.categories.size > 0 &&
    ![...profile.categories].some((c) => c === category);
  const seniorPenalty = SENIOR_RE.test(job.title) ? -12 : 0;
  const entryBonus = ENTRY_RE.test(job.title) ? 2 : 0;
  const depthBonus = matchedTerms >= 6 ? 4 : matchedTerms >= 4 ? 2 : 0;

  const raw =
    coverage * 80 * (0.5 + 0.5 * confidence) +
    impliedBonus +
    Math.min(12, Math.max(0, cosine) * 40) +
    (categoryMatch ? 5 : 0) +
    (categoryMismatch ? -6 : 0) +
    depthBonus +
    seniorPenalty +
    entryBonus;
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

/** A 0–97 IDF-weighted keyword score, or null without a saved resume. */
export function scoreJob(job: BoardJob, profile: ResumeProfile | null): number | null {
  return explainJobMatch(job, profile)?.score ?? null;
}
