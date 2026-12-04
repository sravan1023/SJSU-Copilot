// Resume content is stored as structured JSON, never as a PDF or HTML blob.
// Parsing is heuristic: the student reviews every line before saving, and AI
// tailoring receives plain text rather than the uploaded file.
//
// Version 2 gives each line a kind:
//   entry  - a role, school, or project title (bold, no bullet)
//   bullet - an achievement under an entry
//   plain  - summary or skills text

const HEADINGS = [
  ['summary', 'Summary'],
  ['profile', 'Summary'],
  ['objective', 'Objective'],
  ['education', 'Education'],
  ['experience', 'Experience'],
  ['work experience', 'Experience'],
  ['professional experience', 'Experience'],
  ['employment', 'Experience'],
  ['projects', 'Projects'],
  ['project experience', 'Projects'],
  ['skills', 'Skills'],
  ['technical skills', 'Skills'],
  ['technologies', 'Skills'],
  ['certifications', 'Certifications'],
  ['certificates', 'Certifications'],
  ['awards', 'Awards'],
  ['honors', 'Awards'],
  ['leadership', 'Leadership'],
  ['activities', 'Activities'],
  ['volunteer', 'Volunteer'],
  ['publications', 'Publications'],
  ['interests', 'Interests'],
];

const ACTION_VERBS = new Set([
  'built',
  'created',
  'designed',
  'developed',
  'led',
  'launched',
  'implemented',
  'improved',
  'reduced',
  'increased',
  'managed',
  'wrote',
  'engineered',
  'automated',
  'analyzed',
  'collaborated',
  'delivered',
  'supported',
  'researched',
  'taught',
  'mentored',
  'organized',
  'shipped',
  'migrated',
  'optimized',
  'maintained',
  'presented',
  'published',
  'translated',
  'coordinated',
]);

const TEMPLATE_STYLES = {
  classic: {
    fontFamily: "Georgia, 'Times New Roman', serif",
    padding: '0.65in',
    nameSize: '30pt',
    headingSize: '10.5pt',
    bodySize: '10.5pt',
    lineHeight: 1.38,
    ink: '#171717',
    accent: '#171717',
    rule: '#8b8b8b',
  },
  modern: {
    fontFamily: "Arial, Helvetica, sans-serif",
    padding: '0.62in',
    nameSize: '29pt',
    headingSize: '10pt',
    bodySize: '10.5pt',
    lineHeight: 1.4,
    ink: '#111827',
    accent: '#0055A2',
    rule: '#9DB7D5',
  },
  compact: {
    fontFamily: "Arial, Helvetica, sans-serif",
    padding: '0.5in',
    nameSize: '25pt',
    headingSize: '9.5pt',
    bodySize: '10pt',
    lineHeight: 1.28,
    ink: '#171717',
    accent: '#171717',
    rule: '#a3a3a3',
  },
};

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}/;
const LINK_RE = /(?:https?:\/\/|www\.)[^\s,;]+|(?:linkedin\.com|github\.com)\/[^\s,;]+/gi;
const HAS_LINK_RE = /(?:https?:\/\/|www\.|linkedin\.com|github\.com)/i;
const LOCATION_RE = /^[A-Za-z .'-]+,\s*[A-Z]{2}(?:\s+\d{5})?$/;

export function newSectionId() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    // Fall through to a local id.
  }
  return `section-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function newLineId() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    // Fall through to a local id.
  }
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createLine(text = '', kind = 'bullet') {
  return { id: newLineId(), text, kind };
}

export function createSection(heading = 'New section', lines = []) {
  const normalized = lines.map((line) => {
    if (line && typeof line === 'object') {
      return {
        id: typeof line.id === 'string' ? line.id : newLineId(),
        text: typeof line.text === 'string' ? line.text : '',
        kind: ['entry', 'bullet', 'plain'].includes(line.kind) ? line.kind : 'bullet',
      };
    }
    const text = String(line || '');
    return createLine(text, defaultKind(heading, text, 0));
  });
  return { id: newSectionId(), heading, lines: normalized };
}

export function emptyResume() {
  return {
    version: 2,
    template: 'classic',
    contact: { name: '', email: '', phone: '', location: '', links: [] },
    sections: [
      createSection('Summary', [createLine('', 'plain')]),
      createSection('Education', [createLine('', 'entry')]),
      createSection('Experience', [createLine('', 'entry'), createLine('', 'bullet')]),
      createSection('Projects', [createLine('', 'entry'), createLine('', 'bullet')]),
      createSection('Skills', [createLine('', 'plain')]),
    ],
  };
}

function knownHeading(line) {
  const clean = line
    .replace(/^\s*(?:[•●▪◦*-]|–|—)\s*/, '')
    .replace(/^[#\s]+/, '')
    .replace(/[:]\s*$/, '')
    .trim();
  if (!clean || clean.length > 36) return null;
  const lower = clean.toLowerCase();
  const found = HEADINGS.find(([key]) => lower === key || lower.startsWith(`${key}:`));
  if (!found) return null;
  const inline = clean.includes(':') ? clean.slice(clean.indexOf(':') + 1).trim() : '';
  return { heading: found[1], inline };
}

function stripBullet(line) {
  return line.replace(/^\s*(?:[•●▪◦*-]|–|—)\s*/, '').trim();
}

function cleanupText(line) {
  return line
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function wordCount(text) {
  return String(text || '').split(/\s+/).filter(Boolean).length;
}

export function defaultKind(heading, text, index) {
  const h = String(heading || '').toLowerCase();
  const value = String(text || '').trim();
  if (!value) return h.includes('experience') || h.includes('project') ? 'entry' : 'bullet';
  if (/summary|profile|objective|skills|interests/.test(h)) return 'plain';
  if (/certification|award/.test(h)) return 'plain';
  if (/education|experience|employment|project|leadership|activity|volunteer/.test(h)) {
    const firstWord = value.toLowerCase().split(/\s+/)[0].replace(/[^a-z]/g, '');
    if (ACTION_VERBS.has(firstWord)) return 'bullet';
    if (/\b(19|20)\d{2}\b/.test(value) || /\b(present|current)\b/i.test(value)) return 'entry';
    if (/[—|]/.test(value) && wordCount(value) <= 16) return 'entry';
    if (/university|college|institute|b\.?s\.?|m\.?s\.?|bachelor|master|ph\.?d/i.test(value)) {
      return 'entry';
    }
    if (wordCount(value) <= 8) return 'entry';
    return index === 0 ? 'entry' : 'bullet';
  }
  return 'bullet';
}

function normalizeTemplate(value) {
  return TEMPLATE_STYLES[value] ? value : 'classic';
}

export function normalizeResumeContent(value) {
  const base = emptyResume();
  if (!value || typeof value !== 'object') return base;
  const contact = value.contact && typeof value.contact === 'object' ? value.contact : {};
  const sections = Array.isArray(value.sections)
    ? value.sections
        .filter((section) => section && typeof section === 'object')
        .map((section) => {
          const heading = typeof section.heading === 'string' ? section.heading : 'Section';
          const lines = Array.isArray(section.lines)
            ? section.lines.map((line, index) => {
                if (line && typeof line === 'object') {
                  return {
                    id: typeof line.id === 'string' ? line.id : newLineId(),
                    text: typeof line.text === 'string' ? line.text : '',
                    kind: ['entry', 'bullet', 'plain'].includes(line.kind)
                      ? line.kind
                      : defaultKind(heading, line.text, index),
                  };
                }
                const text = String(line || '');
                return createLine(text, defaultKind(heading, text, index));
              })
            : [];
          return {
            id: typeof section.id === 'string' ? section.id : newSectionId(),
            heading,
            lines,
          };
        })
    : base.sections;

  return {
    version: 2,
    template: normalizeTemplate(value.template),
    contact: {
      name: typeof contact.name === 'string' ? contact.name : '',
      email: typeof contact.email === 'string' ? contact.email : '',
      phone: typeof contact.phone === 'string' ? contact.phone : '',
      location: typeof contact.location === 'string' ? contact.location : '',
      links: Array.isArray(contact.links)
        ? contact.links.map((link) => String(link || '')).filter(Boolean)
        : [],
    },
    sections: sections.length > 0 ? sections : base.sections,
  };
}

export function parseResumeText(raw) {
  const content = emptyResume();
  const allLines = String(raw || '')
    .split(/\r?\n/)
    .map(cleanupText)
    .filter(Boolean);
  if (allLines.length === 0) return content;

  const contact = content.contact;
  const remaining = [];

  allLines.forEach((line, index) => {
    const email = line.match(EMAIL_RE)?.[0] || '';
    const phone = line.match(PHONE_RE)?.[0] || '';
    const links = line.match(LINK_RE) || [];
    const words = line.split(/\s+/).filter(Boolean);
    const looksLikeName =
      index === 0 &&
      !knownHeading(line) &&
      !email &&
      !phone &&
      !links.length &&
      /^[A-Za-z][A-Za-z .'-]{1,48}$/.test(line) &&
      words.length <= 5;
    const isContactLine =
      (Boolean(email || phone) && words.length <= 6) ||
      (links.length > 0 && words.length <= 4) ||
      LOCATION_RE.test(line) ||
      looksLikeName;

    if (isContactLine) {
      if (email && !contact.email) contact.email = email;
      if (phone && !contact.phone) contact.phone = phone;
      if (links.length && contact.links.length < 4) {
        for (const link of links) {
          const normalized = /^https?:\/\//i.test(link) ? link : `https://${link}`;
          if (!contact.links.includes(normalized)) contact.links.push(normalized);
        }
      }
      if (LOCATION_RE.test(line) && !contact.location) contact.location = line;
      if (looksLikeName && !contact.name) contact.name = line;
      return;
    }
    remaining.push(line);
  });

  if (!contact.name) {
    const nameIndex = remaining.findIndex(
      (line) =>
        !knownHeading(line) &&
        !EMAIL_RE.test(line) &&
        !PHONE_RE.test(line) &&
        !HAS_LINK_RE.test(line) &&
        /^[A-Za-z][A-Za-z .'-]{1,48}$/.test(line),
    );
    if (nameIndex >= 0) contact.name = remaining.splice(nameIndex, 1)[0];
  }

  const sections = [];
  let current = null;
  let preHeading = [];

  const flush = () => {
    if (current && current.lines.some((line) => line.text)) sections.push(current);
    current = null;
  };

  for (const line of remaining) {
    const heading = knownHeading(line);
    if (heading) {
      flush();
      current = createSection(heading.heading);
      if (heading.inline) {
        const text = stripBullet(heading.inline);
        current.lines.push(createLine(text, defaultKind(heading.heading, text, 0)));
      }
      continue;
    }
    if (!current) {
      preHeading.push(stripBullet(line));
    } else {
      const text = stripBullet(line);
      current.lines.push(
        createLine(text, defaultKind(current.heading, text, current.lines.length)),
      );
    }
  }
  flush();

  if (preHeading.length > 0) {
    sections.unshift(
      createSection(
        'Summary',
        preHeading.map((text) => createLine(text, 'plain')),
      ),
    );
  }

  if (sections.length === 0) {
    sections.push(
      createSection(
        'Experience',
        remaining.map((text) => createLine(stripBullet(text), defaultKind('Experience', text, 0))),
      ),
    );
  }

  content.sections = sections.filter((section) => section.lines.some((line) => line.text));
  if (content.sections.length === 0) content.sections = emptyResume().sections;
  return content;
}

export function isResumeEmpty(content) {
  if (!content) return true;
  const contact = content.contact || {};
  if (
    contact.name ||
    contact.email ||
    contact.phone ||
    contact.location ||
    (contact.links || []).length
  ) {
    return false;
  }
  return !(content.sections || []).some((section) =>
    (section.lines || []).some((line) => (typeof line === 'string' ? line : line.text)),
  );
}


// ── Jake's Resume export ─────────────────────────────────────────────────────
// Jake's template needs entries, dates and skills as separate fields. The
// document editor deliberately stays line-based, so this mapping is heuristic:
// it understands "Role, Company — Summer 2026" and "School — Degree, 2027".
// The student can still edit the generated .tex in Overleaf.

const MONTH =
  '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const DATE_RE = new RegExp(
  `(Expected\\s+(?:19|20)\\d{2}|(?:(?:${MONTH}|Summer|Fall|Spring|Winter)\\s*)?(?:19|20)\\d{2}(?:\\s*(?:-|–|—|to)\\s*(?:(?:${MONTH}|Summer|Fall|Spring|Winter)\\s*)?(?:(?:19|20)\\d{2}|Present|Current))?)`,
  'i',
);

function splitEntry(text) {
  const match = String(text || '').match(/^(.*?)\s+(?:—|–|\||-)\s+(.+)$/);
  if (!match) return { left: String(text || '').trim(), right: '' };
  return { left: match[1].trim(), right: match[2].trim() };
}

function withScheme(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  return /^(?:https?:\/\/|mailto:)/i.test(text) ? text : `https://${text}`;
}

function cleanEdge(text) {
  return String(text || '')
    .replace(/^[\s,|·—–-]+/, '')
    .replace(/[\s,|·—–-]+$/, '')
    .trim();
}

function formatDates(value) {
  return cleanEdge(value)
    .replace(/\bexpected\b/gi, 'Expected')
    .replace(/\bpresent\b/gi, 'Present')
    .replace(/\bcurrent\b/gi, 'Current');
}

function extractDates(text) {
  const value = String(text || '');
  const match = value.match(DATE_RE);
  if (!match) return { dates: '', rest: cleanEdge(value) };
  return {
    dates: match[0].trim(),
    rest: cleanEdge(value.replace(match[0], '')),
  };
}

function parseEducationLine(text) {
  const { left, right } = splitEntry(text);
  let institution = left;
  let rest = right;
  let dates = '';
  if (rest) {
    const found = extractDates(rest);
    dates = found.dates;
    rest = found.rest;
  }
  if (!dates) {
    const found = extractDates(institution);
    dates = found.dates;
    institution = found.rest;
  }
  let degree = rest;
  if (!degree) {
    const comma = institution.indexOf(',');
    if (comma > 0) {
      degree = institution.slice(comma + 1).trim();
      institution = institution.slice(0, comma).trim();
    }
  }
  return {
    institution: cleanEdge(institution),
    degree: cleanEdge(degree),
    dates: formatDates(dates),
    location: '',
    details: [],
  };
}

function parseExperienceLine(text) {
  const { left, right } = splitEntry(text);
  let role = left;
  let rest = right;
  let dates = '';
  if (rest) {
    const found = extractDates(rest);
    dates = found.dates;
    rest = found.rest;
  }
  if (!dates) {
    const found = extractDates(role);
    dates = found.dates;
    role = found.rest;
  }
  let company = '';
  const comma = role.indexOf(',');
  if (comma > 0) {
    company = role.slice(comma + 1).trim();
    role = role.slice(0, comma).trim();
  } else {
    const at = role.match(/^(.*?)\s+at\s+(.*)$/i);
    if (at) {
      role = at[1].trim();
      company = at[2].trim();
    }
  }
  return {
    company: cleanEdge(company),
    role: cleanEdge(role),
    location: dates ? '' : cleanEdge(rest),
    dates: formatDates(dates),
    bullets: [],
  };
}

function parseProjectLine(text) {
  const { left, right } = splitEntry(text);
  let name = left;
  let rest = right;
  let dates = '';
  if (rest) {
    const found = extractDates(rest);
    dates = found.dates;
    rest = found.rest;
  }
  if (!dates && !rest) {
    const found = extractDates(name);
    dates = found.dates;
    name = found.rest;
  }
  return {
    name: cleanEdge(name),
    context: dates ? '' : cleanEdge(rest),
    dates: formatDates(dates),
    bullets: [],
  };
}

function parseAwardLine(text) {
  const { left, right } = splitEntry(text);
  let title = left;
  let rest = right;
  let dates = '';
  if (rest) {
    const found = extractDates(rest);
    dates = found.dates;
    rest = found.rest;
  }
  if (!dates) {
    const found = extractDates(title);
    dates = found.dates;
    title = found.rest;
  }
  return {
    title: cleanEdge(title),
    org: dates ? cleanEdge(rest) : '',
    year: formatDates(dates),
  };
}

export function resumeToLatexPayload(content) {
  const normalized = normalizeResumeContent(content);
  const contact = normalized.contact || {};
  const sections = normalized.sections || [];
  const section = (pattern) => sections.find((item) => pattern.test(item.heading));
  const textLines = (item) => (item?.lines || []).map((line) => line.text).filter(Boolean);

  const links = contact.links || [];
  const linkedin = withScheme(links.find((link) => /linkedin\.com/i.test(link)) || '');
  const github = withScheme(links.find((link) => /github\.com/i.test(link)) || '');

  const summarySection = section(/^(summary|profile|objective)$/i);
  const summary = textLines(summarySection).join(' ');

  const education = [];
  const educationSection = section(/^education$/i);
  if (educationSection) {
    let current = null;
    for (const line of educationSection.lines) {
      if (!line.text) continue;
      if (line.kind === 'entry' || !current) {
        current = parseEducationLine(line.text);
        education.push(current);
      } else {
        current.details.push(line.text);
      }
    }
  }

  const experience = [];
  const experienceSection = section(/^(experience|work experience|professional experience|employment)$/i);
  if (experienceSection) {
    let current = null;
    for (const line of experienceSection.lines) {
      if (!line.text) continue;
      if (line.kind === 'entry' || !current) {
        current = parseExperienceLine(line.text);
        experience.push(current);
      } else {
        current.bullets.push(line.text);
      }
    }
  }

  const projects = [];
  const projectsSection = section(/^(projects?|project experience)$/i);
  if (projectsSection) {
    let current = null;
    for (const line of projectsSection.lines) {
      if (!line.text) continue;
      if (line.kind === 'entry' || !current) {
        current = parseProjectLine(line.text);
        projects.push(current);
      } else {
        current.bullets.push(line.text);
      }
    }
  }

  const awards = [];
  const awardsSection = section(/^(awards?|honors?)$/i);
  if (awardsSection) {
    for (const line of awardsSection.lines) {
      if (line.text) awards.push(parseAwardLine(line.text));
    }
  }

  const skills = [];
  const skillsSection = section(/^(skills|technical skills|technologies)$/i);
  if (skillsSection) {
    const loose = [];
    for (const line of skillsSection.lines) {
      const text = line.text?.trim();
      if (!text) continue;
      const colon = text.indexOf(':');
      if (colon > 0) {
        skills.push({ category: text.slice(0, colon).trim(), items: text.slice(colon + 1).trim() });
      } else {
        loose.push(text);
      }
    }
    if (loose.length) skills.push({ category: 'Skills', items: loose.join(', ') });
  }

  const known = /^(summary|profile|objective|education|experience|work experience|professional experience|employment|projects?|project experience|skills|technical skills|technologies|awards?|honors?)$/i;
  const extra_sections = sections
    .filter((item) => !known.test(item.heading) && textLines(item).length > 0)
    .map((item) => ({ heading: item.heading, items: textLines(item) }));

  return {
    name: contact.name || '',
    contact_line: [contact.phone, contact.location].filter(Boolean).join(' | '),
    email: contact.email || '',
    linkedin,
    github,
    summary,
    education: education.filter((entry) => entry.institution || entry.degree),
    experience: experience.filter((entry) => entry.company || entry.role),
    projects: projects.filter((entry) => entry.name),
    awards: awards.filter((entry) => entry.title),
    skills,
    extra_sections,
  };
}

export function resumeToText(content) {
  if (!content) return '';
  const normalized = normalizeResumeContent(content);
  const contact = normalized.contact || {};
  const lines = [];
  if (contact.name) lines.push(contact.name);
  const contactBits = [contact.email, contact.phone, contact.location].filter(Boolean);
  if (contactBits.length) lines.push(contactBits.join(' | '));
  if ((contact.links || []).length) lines.push(contact.links.join(' | '));
  for (const section of normalized.sections || []) {
    const sectionLines = (section.lines || []).filter((line) => line.text);
    if (!section.heading || sectionLines.length === 0) continue;
    lines.push('', section.heading.toUpperCase());
    for (const line of sectionLines) {
      if (line.kind === 'bullet') lines.push(`- ${line.text}`);
      else lines.push(line.text);
    }
  }
  return lines.join('\n').trim();
}

export function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function linesToHtml(lines) {
  let html = '';
  let listOpen = false;
  const closeList = () => {
    if (listOpen) {
      html += '</ul>';
      listOpen = false;
    }
  };
  for (const line of lines) {
    if (!line.text) continue;
    if (line.kind === 'bullet') {
      if (!listOpen) {
        html += '<ul>';
        listOpen = true;
      }
      html += `<li>${escapeHtml(line.text)}</li>`;
    } else {
      closeList();
      const cls = line.kind === 'entry' ? 'entry' : 'plain';
      html += `<p class="${cls}">${escapeHtml(line.text)}</p>`;
    }
  }
  closeList();
  return html;
}

export function resumeToHtml(content) {
  const normalized = normalizeResumeContent(content);
  const theme = TEMPLATE_STYLES[normalized.template];
  const contact = normalized.contact || {};
  const contactBits = [contact.email, contact.phone, contact.location].filter(Boolean);
  const links = (contact.links || []).map(
    (link) =>
      `<a href="${escapeHtml(link)}" target="_blank" rel="noreferrer">${escapeHtml(link.replace(/^https?:\/\//, ''))}</a>`,
  );
  const sections = (normalized.sections || [])
    .filter((section) => (section.lines || []).some((line) => line.text))
    .map(
      (section) => `
        <section>
          <h2>${escapeHtml(section.heading)}</h2>
          ${linesToHtml(section.lines || [])}
        </section>`,
    )
    .join('');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(contact.name || 'Resume')}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; color: ${theme.ink}; font-family: ${theme.fontFamily}; }
  .page { max-width: 8.5in; margin: 0 auto; padding: ${theme.padding}; }
  h1 { font-size: ${theme.nameSize}; line-height: 1.05; margin: 0 0 5pt; letter-spacing: -0.01em; color: ${theme.accent}; }
  .contact { font-size: ${theme.bodySize}; color: #333; line-height: 1.5; margin-bottom: 14pt; }
  .contact a { color: ${theme.accent}; text-decoration: none; }
  section { margin-top: 12pt; }
  h2 { font-size: ${theme.headingSize}; text-transform: uppercase; letter-spacing: 0.1em; margin: 0 0 5pt; padding-bottom: 2pt; border-bottom: 1px solid ${theme.rule}; color: ${theme.accent}; }
  ul { margin: 0; padding-left: 15pt; }
  li { font-size: ${theme.bodySize}; line-height: ${theme.lineHeight}; margin: 0 0 2pt; }
  p { margin: 0; }
  p.entry { font-size: ${theme.bodySize}; font-weight: 700; line-height: ${theme.lineHeight}; margin-top: 5pt; }
  p.plain { font-size: ${theme.bodySize}; line-height: ${theme.lineHeight}; margin-bottom: 2pt; }
  @media print { @page { margin: 0.5in; } .page { padding: 0; max-width: none; } }
</style>
</head>
<body>
  <main class="page">
    <h1>${escapeHtml(contact.name || 'Your name')}</h1>
    <div class="contact">
      ${contactBits.map(escapeHtml).join(' &nbsp;·&nbsp; ')}
      ${links.length ? `<div>${links.join(' &nbsp;·&nbsp; ')}</div>` : ''}
    </div>
    ${sections || '<p class="plain">Add your experience to build this resume.</p>'}
  </main>
</body>
</html>`;
}
