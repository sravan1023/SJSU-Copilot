// Resume content is stored as structured JSON, never as a PDF or HTML blob.
// Parsing is deliberately heuristic: the student reviews every section before
// saving, and AI tailoring receives plain text rather than the uploaded file.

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

export function createSection(heading = 'New section', lines = []) {
  return { id: newSectionId(), heading, lines };
}

export function emptyResume() {
  return {
    version: 1,
    contact: { name: '', email: '', phone: '', location: '', links: [] },
    sections: [
      createSection('Education'),
      createSection('Experience'),
      createSection('Projects'),
      createSection('Skills'),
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

  // Fall back to the first plausible name line if the first line was contact.
  if (!contact.name) {
    const nameIndex = remaining.findIndex(
      (line) =>
        !knownHeading(line) &&
        !EMAIL_RE.test(line) &&
        !PHONE_RE.test(line) &&
        !HAS_LINK_RE.test(line) &&
        /^[A-Za-z][A-Za-z .'-]{1,48}$/.test(line),
    );
    if (nameIndex >= 0) {
      contact.name = remaining.splice(nameIndex, 1)[0];
    }
  }

  const sections = [];
  let current = null;
  let preHeading = [];

  const flush = () => {
    if (current && current.lines.length > 0) sections.push(current);
    current = null;
  };

  for (const line of remaining) {
    const heading = knownHeading(line);
    if (heading) {
      flush();
      current = createSection(heading.heading);
      if (heading.inline) current.lines.push(stripBullet(heading.inline));
      continue;
    }
    if (!current) {
      preHeading.push(stripBullet(line));
    } else {
      current.lines.push(stripBullet(line));
    }
  }
  flush();

  if (preHeading.length > 0) {
    sections.unshift(createSection('Summary', preHeading));
  }

  if (sections.length === 0) {
    sections.push(createSection('Experience', remaining.map(stripBullet)));
  }

  content.sections = sections.filter((section) => section.lines.length > 0);
  if (content.sections.length === 0) content.sections = emptyResume().sections;
  return content;
}

export function isResumeEmpty(content) {
  if (!content) return true;
  const contact = content.contact || {};
  if (contact.name || contact.email || contact.phone || contact.location || (contact.links || []).length) {
    return false;
  }
  return !(content.sections || []).some((section) => (section.lines || []).some(Boolean));
}

export function resumeToText(content) {
  if (!content) return '';
  const contact = content.contact || {};
  const lines = [];
  if (contact.name) lines.push(contact.name);
  const contactBits = [contact.email, contact.phone, contact.location].filter(Boolean);
  if (contactBits.length) lines.push(contactBits.join(' | '));
  if ((contact.links || []).length) lines.push(contact.links.join(' | '));
  for (const section of content.sections || []) {
    const sectionLines = (section.lines || []).filter(Boolean);
    if (!section.heading || sectionLines.length === 0) continue;
    lines.push('', section.heading.toUpperCase());
    for (const line of sectionLines) lines.push(`- ${line}`);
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

export function resumeToHtml(content) {
  const contact = content?.contact || {};
  const contactBits = [contact.email, contact.phone, contact.location].filter(Boolean);
  const links = (contact.links || []).map(
    (link) =>
      `<a href="${escapeHtml(link)}" target="_blank" rel="noreferrer">${escapeHtml(link.replace(/^https?:\/\//, ''))}</a>`,
  );
  const sections = (content?.sections || [])
    .filter((section) => (section.lines || []).some(Boolean))
    .map(
      (section) => `
        <section>
          <h2>${escapeHtml(section.heading)}</h2>
          <ul>${(section.lines || [])
            .filter(Boolean)
            .map((line) => `<li>${escapeHtml(line)}</li>`)
            .join('')}</ul>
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
  body { margin: 0; background: #fff; color: #111; font-family: Arial, Helvetica, sans-serif; }
  .page { max-width: 8.5in; margin: 0 auto; padding: 0.55in 0.65in; }
  h1 { font-size: 24pt; line-height: 1.1; margin: 0 0 6pt; letter-spacing: -0.01em; }
  .contact { font-size: 10pt; color: #333; line-height: 1.5; margin-bottom: 14pt; }
  .contact a { color: #1a4f8a; text-decoration: none; }
  section { margin-top: 13pt; }
  h2 { font-size: 10.5pt; text-transform: uppercase; letter-spacing: 0.1em; margin: 0 0 5pt; padding-bottom: 2pt; border-bottom: 1px solid #999; }
  ul { margin: 0; padding-left: 15pt; }
  li { font-size: 10.5pt; line-height: 1.4; margin: 0 0 2.5pt; }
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
    ${sections || '<p>Add your experience to build this resume.</p>'}
  </main>
</body>
</html>`;
}
