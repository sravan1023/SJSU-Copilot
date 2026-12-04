// ATS-style resume check, inspired by resumezip's open-source checker (MIT):
// https://github.com/ian-hoang/resumezip — adapted to this app's Jake's-resume
// data model. Pure functions, runs in the browser on the same payload the
// LaTeX export uses — no backend needed.
import { normalizeResumeContent, resumeToLatexPayload } from './resumeContent.js';

const ACTION_VERBS = new Set(
  'accelerated accomplished achieved acted adapted addressed administered advanced advised allocated analyzed applied appointed approved arranged assessed assigned assisted attained audited authored automated balanced boosted briefed budgeted built calculated catalogued chaired clarified closed coached collaborated compiled completed composed computed conceived condensed conducted configured conserved consolidated constructed consulted contained contracted contributed controlled converted coordinated corrected counseled created critiqued cultivated customized cut debugged decided decreased defined delegated delivered demonstrated designed detected developed devised diagnosed directed discovered discussed displayed distributed documented doubled drafted drove earned edited educated eliminated enabled enforced engineered enhanced enlarged enlisted ensured established estimated evaluated examined exceeded executed expanded expedited extracted fabricated facilitated fashioned finalized financed fixed forecasted forged formed formulated fortified founded generated guided handled headed hired hosted identified illustrated implemented improved improvised increased influenced initiated inspected installed instituted instructed insured integrated interpreted interviewed introduced invented invested investigated issued joined judged launched led leveraged licensed lifted logged lowered maintained managed mapped marketed maximized measured mediated mentored merged met minimized modeled modernized modified monitored motivated moved navigated negotiated observed obtained offered opened operated optimized ordered organized oversaw overhauled owned packaged partnered penciled performed persuaded photographed piloted pioneered placed planned positioned prepared presented prevented priced printed prioritized processed produced programmed projected promoted proposed protected proved provided publicized published purchased pursued quantified raised ranked rated reached realigned received recognized recommended reconciled recorded recovered recruited redesigned reduced referred refined reformed regulated rehabilitated reinforced remodeled repaired reported represented researched resolved responded restored restructured retained retrieved revamped reviewed revised revitalized saved scheduled screened secured selected served serviced settled shaped shared shortened showed simplified simulated sold solved sorted sourced sparked spearheaded specified spoke staffed staged standardized started steamed steered stimulated stopped streamlined strengthened stretched structured studied succeeded suggested summarized supervised supplied supported surpassed surveyed sustained tailored taught targeted tested tightened tracked traded trained transcribed transformed translated trimmed tripled turned tutored uncovered underestimated undertook unified updated upgraded used utilized validated valued verified visited volunteered weighed widened won worked wrote'
    .split(' '),
);

// Base forms resume bullets actually use that stemming would miss,
// plus the irregulars.
const EXTRA_VERBS = [
  'enable', 'enables', 'enabling', 'enabled',
  'expand', 'expands', 'expanding', 'expanded',
  'architect', 'architects', 'architecting', 'architected',
  'replace', 'replaces', 'replacing', 'replaced',
  'integrate', 'integrates', 'integrating', 'integrated',
  'run', 'runs', 'running', 'ran',
  'separate', 'separates', 'separating', 'separated',
  'scale', 'scales', 'scaling', 'scaled',
  'extend', 'extends', 'extending', 'extended',
  'exceed', 'exceeds', 'exceeding', 'exceeded',
  'diagnose', 'diagnoses', 'diagnosing', 'diagnosed',
  'resolve', 'resolves', 'resolving', 'resolved',
  'verify', 'verifies', 'verifying', 'verified',
  'deploy', 'deploys', 'deploying', 'deployed',
  'test', 'tests', 'testing', 'tested',
  'troubleshoot', 'troubleshoots', 'troubleshooting',
  'draft', 'drafts', 'drafting', 'drafted',
  'monitor', 'monitors', 'monitoring', 'monitored',
  'debug', 'debugs', 'debugging', 'debugged',
];
for (const verb of EXTRA_VERBS) ACTION_VERBS.add(verb);

const WEAK_STARTS = [
  /^(responsible for|worked on|helped( with)?|tasked with|in charge of|duties included)\b/i,
];

// Common misspellings worth flagging (not an exhaustive dictionary).
const TYPO_MAP = {
  recieve: 'receive',
  seperate: 'separate',
  definately: 'definitely',
  occured: 'occurred',
  occurance: 'occurrence',
  accomodate: 'accommodate',
  managment: 'management',
  experiance: 'experience',
  responisbility: 'responsibility',
  responsibility: 'responsibility',
  responsibile: 'responsible',
  acheivement: 'achievement',
  achievment: 'achievement',
  sucessful: 'successful',
  successful: 'successful',
  begining: 'beginning',
  writting: 'writing',
  comming: 'coming',
  calender: 'calendar',
  enviroment: 'environment',
  goverment: 'government',
  knowlege: 'knowledge',
  maintainance: 'maintenance',
  noticable: 'noticeable',
  persue: 'pursue',
  suprise: 'surprise',
  tommorow: 'tomorrow',
  upto: 'up to',
  teh: 'the',
  adn: 'and',
  hlep: 'help',
};

const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

function wordCount(text) {
  return String(text || '')
    .split(/\s+/)
    .filter(Boolean).length;
}

function yearsOf(dates) {
  const years = String(dates || '').match(/(?:19|20)\d{2}/g) || [];
  return years.map(Number);
}

function hasMetric(text) {
  return /\d/.test(String(text || ''));
}

function firstWord(text) {
  return String(text || '').trim().split(/\s+/)[0].replace(/[^A-Za-z]/g, '').toLowerCase();
}

function pronounIn(text) {
  const clean = String(text || '')
    .replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+/g, (value) => ' '.repeat(value.length))
    .replace(/["“][^"”]+["”]/g, (value) => ' '.repeat(value.length));
  const match = clean.match(/(?<![A-Za-z0-9_])(I|me|my|we|our)(?![A-Za-z0-9_])/);
  if (!match) return null;
  if (/^[/&.-]\w/.test(clean.slice(match.index + match[0].length))) return null;
  return match[0];
}

function typosIn(text) {
  const found = [];
  for (const word of String(text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean)) {
    if (TYPO_MAP[word] && !found.includes(word)) found.push(word);
  }
  return found;
}

function repeatedWordIn(text) {
  const words = String(text || '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  for (let i = 1; i < words.length; i += 1) {
    if (words[i] === words[i - 1] && words[i].length > 2) return words[i];
  }
  return null;
}

export function checkResume(rawContent) {
  const content = normalizeResumeContent(rawContent);
  const data = resumeToLatexPayload(content);
  const categories = [];
  let mustFix = 0;
  let tips = 0;

  const addCategory = (id, title, points) => {
    const category = { id, title, points, earned: points, findings: [] };
    categories.push(category);
    return category;
  };
  const find = (category, level, title, detail, penalty) => {
    category.findings.push({ level, title, detail });
    category.earned = Math.max(0, category.earned - penalty);
    if (level === 'must') mustFix += 1;
    else tips += 1;
  };

  // ── Contact (20) ─────────────────────────────────────────────────────────
  const contact = addCategory('contact', 'Contact', 20);
  if (!data.name) find(contact, 'must', 'Add your name', 'Recruiters and applicant systems both key off the name at the top.', 8);
  if (!data.email) find(contact, 'must', 'Add an email address', 'Applications without a reachable email get skipped.', 7);
  else if (!EMAIL_RE.test(data.email)) find(contact, 'must', 'Fix the email address', `"${data.email}" doesn't look like a valid email.`, 7);
  if (!data.phone) find(contact, 'tip', 'Add a phone number', 'Recruiters still call; a missing number looks unfinished.', 2);
  if (!data.location) find(contact, 'tip', 'Add your location', 'City and state help with location filtering.', 2);
  if (!data.linkedin) find(contact, 'tip', 'Add your LinkedIn URL', 'Recruiters expect a LinkedIn link on an internship resume.', 3);
  if (!data.github && !data.portfolio) find(contact, 'tip', 'Link proof of work', 'A GitHub or portfolio link backs up the projects section.', 1);

  const sections = content.sections || [];
  const emptySections = sections.filter(
    (section) => section.heading && !(section.lines || []).some((line) => line.text),
  );

  // ── Sections (15) ────────────────────────────────────────────────────────
  const structure = addCategory('sections', 'Sections', 15);
  if (!data.experience.length) find(structure, 'must', 'Add work experience', 'Even class projects framed as experience count — this section carries the resume.', 8);
  if (!data.education.length) find(structure, 'must', 'Add your education', 'School, degree and dates belong on every early-career resume.', 5);
  if (!data.skills.length) find(structure, 'tip', 'Add a skills section', 'A compact skills list helps keyword matching.', 3);
  if (!data.projects.length) find(structure, 'tip', 'Add projects', 'Projects are proof for students without much work history.', 2);
  if (emptySections.length > 0) {
    const names = emptySections.map((section) => section.heading).join(', ');
    find(structure, 'tip', `Remove or fill empty section${emptySections.length > 1 ? 's' : ''}`, `Empty headings look unfinished: ${names}.`, Math.min(3, emptySections.length));
  }

  // ── Bullets & impact (25) ────────────────────────────────────────────────
  const bullets = addCategory('bullets', 'Bullets & impact', 25);
  const roleBullets = [];
  const rolesWithoutBullets = [];
  for (const entry of data.experience) {
    const entryBullets = (entry.bullets || []).filter(Boolean);
    if (entryBullets.length === 0) {
      rolesWithoutBullets.push(entry.company || entry.role || 'an experience entry');
    }
    roleBullets.push(...entryBullets);
  }
  if (rolesWithoutBullets.length > 0) {
    find(
      bullets,
      'must',
      `Add bullets under ${rolesWithoutBullets[0]}`,
      rolesWithoutBullets.length > 1
        ? `${rolesWithoutBullets.length} roles have no bullets — a title with no proof.`
        : 'A role with no bullets reads as a job title with no proof.',
      Math.min(12, rolesWithoutBullets.length * 4),
    );
  }
  const allBullets = [
    ...roleBullets,
    ...data.projects.flatMap((entry) => entry.bullets || []).filter(Boolean),
  ];
  if (allBullets.length === 0) {
    if (data.experience.length > 0 || data.projects.length > 0) {
      find(bullets, 'must', 'Write achievement bullets', 'Bullets carry the resume: what you built, measured in numbers where possible.', 12);
    }
  } else {
    const weak = allBullets.filter((bullet) => WEAK_STARTS.some((pattern) => pattern.test(bullet)));
    if (weak.length > 0) {
      find(bullets, 'tip', 'Lead with strong verbs', `Weak openings like "Responsible for" hide your contribution (${weak.length} bullet${weak.length > 1 ? 's' : ''}). Start with verbs like Built, Cut, Led.`, Math.min(6, weak.length * 2));
    }
    const nonVerbs = allBullets.filter((bullet) => !ACTION_VERBS.has(firstWord(bullet)));
    if (nonVerbs.length > 0) {
      const share = nonVerbs.length / allBullets.length;
      find(bullets, 'tip', 'Start every bullet with an action verb', `${nonVerbs.length} of ${allBullets.length} bullets don't start with one — e.g. "${nonVerbs[0].slice(0, 60)}${nonVerbs[0].length > 60 ? '…' : ''}".`, Math.round(8 * share));
    }
    const noMetric = allBullets.filter((bullet) => !hasMetric(bullet));
    if (noMetric.length > 0) {
      const share = noMetric.length / allBullets.length;
      find(bullets, 'tip', 'Quantify more bullets', `${noMetric.length} of ${allBullets.length} bullets have no numbers. Percentages, counts and times make impact concrete.`, Math.round(6 * share));
    }
    const withPronoun = allBullets.map((bullet) => ({ bullet, pronoun: pronounIn(bullet) })).filter((row) => row.pronoun);
    if (withPronoun.length > 0) {
      find(bullets, 'tip', 'Drop first-person pronouns', `Resumes skip "I" — e.g. "${withPronoun[0].bullet.slice(0, 60)}${withPronoun[0].bullet.length > 60 ? '…' : ''}".`, Math.min(4, withPronoun.length));
    }
    const long = allBullets.filter((bullet) => wordCount(bullet) > 35);
    if (long.length > 0) {
      find(bullets, 'tip', 'Trim long bullets', `${long.length} bullet${long.length > 1 ? 's run' : ' runs'} over ~35 words; two lines max keeps them scannable.`, Math.min(4, long.length));
    }
  }

  // ── Dates (15) ───────────────────────────────────────────────────────────
  const dates = addCategory('dates', 'Dates', 15);
  let missingDates = 0;
  for (const entry of [...data.experience, ...data.education]) {
    if (!String(entry.dates || '').trim()) missingDates += 1;
  }
  if (missingDates > 0) {
    find(dates, 'must', 'Date every entry', `${missingDates} experience or education ${missingDates > 1 ? 'entries have' : 'entry has'} no dates — applicant systems sort by them.`, Math.min(9, missingDates * 3));
  }
  let badRanges = 0;
  for (const entry of [...data.experience, ...data.education]) {
    const years = yearsOf(entry.dates);
    if (years.length >= 2 && years[years.length - 1] < years[0]) badRanges += 1;
  }
  if (badRanges > 0) {
    find(dates, 'must', 'Fix reversed date ranges', `${badRanges} ${badRanges > 1 ? 'ranges end' : 'range ends'} before ${badRanges > 1 ? 'they start' : 'it starts'} — check the years.`, Math.min(8, badRanges * 4));
  }

  // ── Polish (15) ──────────────────────────────────────────────────────────
  const polish = addCategory('polish', 'Polish', 15);
  const allLines = sections.flatMap((section) => (section.lines || []).map((line) => line.text).filter(Boolean));
  if (allLines.some((line) => / {2}/.test(line))) {
    find(polish, 'tip', 'Remove double spaces', 'Stray double spaces survive paste imports; they read as sloppy.', 1);
  }
  if (allLines.some((line) => /\s$/.test(line))) {
    find(polish, 'tip', 'Trim trailing whitespace', 'Some lines end with invisible spaces.', 1);
  }
  const typoHits = [];
  for (const line of allLines) {
    for (const typo of typosIn(line)) {
      if (!typoHits.includes(typo)) typoHits.push(typo);
    }
  }
  if (typoHits.length > 0) {
    find(polish, 'must', 'Fix spelling', typoHits.slice(0, 5).map((typo) => `"${typo}" → "${TYPO_MAP[typo]}"`).join('; ') + (typoHits.length > 5 ? ` (+${typoHits.length - 5} more)` : ''), Math.min(6, typoHits.length * 3));
  }
  const repeated = allLines.map(repeatedWordIn).find(Boolean);
  if (repeated) {
    find(polish, 'tip', 'Fix a repeated word', `Something reads "…${repeated} ${repeated}…" — likely a paste artifact.`, 2);
  }

  // ── Length (10) ──────────────────────────────────────────────────────────
  const length = addCategory('length', 'Length', 10);
  const totalWords =
    wordCount(data.summary) +
    allBullets.reduce((sum, bullet) => sum + wordCount(bullet), 0) +
    data.education.reduce((sum, entry) => sum + wordCount(`${entry.institution} ${entry.degree}`), 0);
  if (totalWords > 0 && totalWords < 120) {
    find(length, 'tip', 'Add more substance', `About ${totalWords} words is thin for a full page — add bullets with numbers.`, 5);
  } else if (totalWords > 850) {
    find(length, 'tip', 'Trim to one page', `About ${totalWords} words likely spills past one page — cut the weakest bullets.`, 5);
  }

  const earned = categories.reduce((sum, category) => sum + category.earned, 0);
  const possible = categories.reduce((sum, category) => sum + category.points, 0);
  let total = possible > 0 ? Math.round((100 * earned) / possible) : null;
  const hasContent = data.name || data.experience.length > 0 || data.projects.length > 0;
  if (!hasContent) total = null;
  if (total !== null && allBullets.length === 0 && (data.experience.length > 0 || data.projects.length > 0)) {
    total = Math.min(total, 65);
  }

  const band =
    total === null
      ? { label: 'Not scored yet', hint: 'Add your name and at least one entry to get a score.' }
      : total >= 85
        ? { label: 'Strong', hint: 'Reads clean to applicant systems. Fix the remaining tips if you have time.' }
        : total >= 70
          ? { label: 'Solid', hint: 'Good bones — the must-fix items below matter most.' }
          : { label: 'Needs work', hint: 'Start at the top: must-fix items hold the score down.' };

  return { score: total, band, mustFix, tips, categories, words: totalWords };
}
