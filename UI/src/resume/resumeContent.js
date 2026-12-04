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
// Bare personal domains (no scheme): whitelist TLDs so "Node.js" never matches.
const BARE_DOMAIN_RE =
  /\b(?:[A-Za-z0-9-]+\.)+(?:com|io|dev|app|me|net|org|edu|gov|co|ai|so|site|tech|blog|pages?)\b(?:\/[^\s,;|]*)?/i;
const LOCATION_RE = /^[A-Za-z .'-]+,\s*[A-Z]{2}(?:\s+\d{5})?$/;

// A location line is "City, ST" (or "City, Country") with a short city part.
// The word cap keeps role lines like "Software Engineering Intern Durham, NC"
// from being mistaken for a location.
function isLocationLine(line) {
  const match = String(line || '')
    .trim()
    .match(/^([A-Za-z .'-]+),\s*([A-Za-z .'-]+)$/);
  if (!match) return false;
  const cityWords = match[1].trim().split(/\s+/).filter(Boolean).length;
  if (cityWords < 1 || cityWords > 3) return false;
  return /^(?:[A-Z]{2}(?:\s+\d{5})?|[A-Za-z .'-]+)$/.test(match[2].trim());
}

// Segments like "Live Demo" or "GitHub" after a "|" are link labels, not skills.
const LINK_LABEL_RE =
  /^(live(\s*demo)?|demo|github|gitlab|website|site|portfolio|link|video|slides|paper|docs?|play\s*store|app\s*store)$/i;

function cleanProjectContext(context) {
  const parts = String(context || '').split(/\s*[|·•]\s*/);
  if (parts.length <= 1) {
    const single = cleanEdge(context);
    return LINK_LABEL_RE.test(single) ? '' : single;
  }
  const kept = parts.filter((part) => !LINK_LABEL_RE.test(part.trim()));
  return cleanEdge(kept.join(' | '));
}

// PDF text extraction wraps long lines visually. Rejoin continuations:
// a line starting lowercase continues the previous line, as does a fragment
// following a line that ends with a comma or hyphen. Contact-carrying lines
// (email/phone/links) always stand alone.
const HAS_CONTACT_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}|(?:https?:\/\/|www\.|linkedin\.com|github\.com)/i;

// A bullet item starts with one of these markers (dash requires a space so
// hyphenated words like "dead-letter" never count).
const BULLET_START_RE = /^(?:[•●▪◦·]|-\s)/;

function joinWrappedLines(lines) {
  const out = [];
  for (const rawLine of lines) {
    const line = rawLine;
    const prev = out[out.length - 1];
    if (
      prev !== undefined &&
      !knownHeading(line) &&
      !knownHeading(prev) &&
      !/\b(19|20)\d{2}\b/.test(line) &&
      !HAS_CONTACT_RE.test(prev) &&
      !HAS_CONTACT_RE.test(line)
    ) {
      const prevEndsJoiner = /[,\-–—]$/.test(prev);
      const prevIsBullet = BULLET_START_RE.test(prev);
      // Continuations rejoin the open bullet. PDF wraps keep no marker on
      // continuation lines ("Events to a React..."); Docs-style pastes repeat
      // "• " on every visual line ("• web calls..."), so the marker is
      // stripped for the lowercase test. A previous line ending in terminal
      // punctuation never absorbs the next line.
      let addition = line;
      let continuation = false;
      if (!/^[a-z]/.test(line) && !prevEndsJoiner && prevIsBullet) {
        if (!BULLET_START_RE.test(line)) {
          continuation = !/[.!?;:]$/.test(prev);
        } else {
          const stripped = line.replace(/^(?:[•●▪◦·]\s*|-\s+)/, '');
          if (
            stripped !== line &&
            /^[a-z]/.test(stripped) &&
            !/[.!?;:]$/.test(prev)
          ) {
            continuation = true;
            addition = stripped;
          }
        }
      }
      if (/^[a-z]/.test(line) || prevEndsJoiner || continuation) {
        const hyphenWrap =
          prev.endsWith('-') && !prev.endsWith(' -') && !prev.endsWith('--');
        const sep = hyphenWrap ? '' : ' ';
        out[out.length - 1] = (prev + sep + addition).replace(/\s+/g, ' ').trim();
        continue;
      }
    }
    out.push(line);
  }
  return out;
}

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

export function createLine(text = '', kind = 'bullet', links = []) {
  const line = { id: newLineId(), text, kind };
  if (Array.isArray(links) && links.length > 0) line.links = links;
  return line;
}

export function createSection(heading = 'New section', lines = []) {
  const normalized = lines.map((line) => {
    if (line && typeof line === 'object') {
      return {
        id: typeof line.id === 'string' ? line.id : newLineId(),
        text: typeof line.text === 'string' ? line.text : '',
        kind: ['entry', 'bullet', 'plain'].includes(line.kind) ? line.kind : 'bullet',
        links: normalizeLinks(line.links),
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
    contact: { name: '', email: '', phone: '', location: '', availability: '', links: [], portfolio_label: '' },
    sections: [
      createSection('Summary', [createLine('', 'plain')]),
      createSection('Education', [createLine('', 'entry')]),
      createSection('Experience', [createLine('', 'entry'), createLine('', 'bullet')]),
      createSection('Projects', [createLine('', 'entry'), createLine('', 'bullet')]),
      createSection('Skills', [createLine('', 'plain')]),
    ],
  };
}

function looksLikePersonName(line) {
  const text = String(line || '').trim();
  if (!/^[A-Za-z][A-Za-z .'-]{1,48}$/.test(text)) return false;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 4) return false;
  const first = words[0].toLowerCase().replace(/[^a-z]/g, '');
  if (ACTION_VERBS.has(first)) return false;
  return true;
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

function normalizeLinks(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((link) => link && typeof link === 'object')
    .map((link) => ({
      label: typeof link.label === 'string' ? link.label : '',
      url: typeof link.url === 'string' ? link.url : '',
    }))
    .filter((link) => link.label || link.url);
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
                    links: normalizeLinks(line.links),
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
      availability: typeof contact.availability === 'string' ? contact.availability : '',
      portfolio_label: typeof contact.portfolio_label === 'string' ? contact.portfolio_label : '',
      links: Array.isArray(contact.links)
        ? contact.links.map((link) => String(link || '')).filter(Boolean)
        : [],
    },
    sections: sections.length > 0 ? sections : base.sections,
  };
}

export function parseResumeText(raw) {
  const content = emptyResume();
  const rawLines = String(raw || '')
    .split(/\r?\n/)
    .map(cleanupText)
    .filter(Boolean);
  const allLines = joinWrappedLines(rawLines);
  if (allLines.length === 0) return content;

  const contact = content.contact;
  const takeLink = (rawLink) => {
    const normalized = /^https?:\/\//i.test(rawLink) ? rawLink : `https://${rawLink}`;
    if (contact.links.length < 6 && !contact.links.includes(normalized)) {
      contact.links.push(normalized);
    }
  };

  // Header rows (before the first section heading) may be pipe-joined:
  // "San Francisco, CA | Available Jan. 2027" or
  // "510-266-4173 | name@mail.com | linkedin.com/in/x | github.com/y | mysite.com".
  // Returns leftover text, or null when the whole line was contact info.
  const parseHeaderLine = (line, isFirst) => {
    const segments = line
      .split(/\s*[|·•]\s*/)
      .map((segment) => segment.trim())
      .filter(Boolean);
    const leftover = [];
    for (const segment of segments) {
      const email = segment.match(EMAIL_RE)?.[0] || '';
      if (email) {
        if (!contact.email) contact.email = email;
        continue;
      }
      const phone = segment.match(PHONE_RE)?.[0] || '';
      if (phone) {
        if (!contact.phone) contact.phone = phone;
        continue;
      }
      const urlLinks = segment.match(LINK_RE) || [];
      if (urlLinks.length > 0) {
        urlLinks.forEach(takeLink);
        continue;
      }
      const bare = segment.match(BARE_DOMAIN_RE)?.[0] || '';
      if (bare) {
        takeLink(bare);
        continue;
      }
      if (isLocationLine(segment)) {
        if (!contact.location) contact.location = segment;
        continue;
      }
      if (/availab/i.test(segment)) {
        if (!contact.availability) contact.availability = segment;
        continue;
      }
      leftover.push(segment);
    }
    if (leftover.length === 0) return null;
    if (isFirst && segments.length === 1 && !contact.name && looksLikePersonName(line)) {
      contact.name = line;
      return null;
    }
    return leftover.join(' | ');
  };

  const firstHeadingIndex = allLines.findIndex((line) => knownHeading(line));
  const headerLines = firstHeadingIndex < 0 ? allLines : allLines.slice(0, firstHeadingIndex);
  const bodyLines = firstHeadingIndex < 0 ? [] : allLines.slice(firstHeadingIndex);
  const remaining = [];

  headerLines.forEach((line, index) => {
    const rest = parseHeaderLine(line, index === 0);
    if (rest) remaining.push(rest);
  });

  if (!contact.name) {
    const nameIndex = remaining.findIndex(
      (line) =>
        !knownHeading(line) &&
        !EMAIL_RE.test(line) &&
        !PHONE_RE.test(line) &&
        !HAS_LINK_RE.test(line) &&
        looksLikePersonName(line),
    );
    if (nameIndex >= 0) contact.name = remaining.splice(nameIndex, 1)[0];
  }

  // In the body, only pull contact bits out of short lines so real bullets
  // that mention a tool like Node.js are never mangled.
  const stripBodyContact = (line) => {
    const words = line.split(/\s+/).filter(Boolean);
    const email = line.match(EMAIL_RE)?.[0] || '';
    const phone = line.match(PHONE_RE)?.[0] || '';
    const links = line.match(LINK_RE) || [];
    if (email && words.length <= 6) {
      if (!contact.email) contact.email = email;
      const rest = line.replace(email, '').replace(/\s*[|·•]\s*/g, ' ').trim();
      return rest || null;
    }
    if (phone && words.length <= 6) {
      if (!contact.phone) contact.phone = phone;
      const rest = line.replace(phone, '').replace(/\s*[|·•]\s*/g, ' ').trim();
      return rest || null;
    }
    if (links.length > 0 && words.length <= 4) {
      links.forEach(takeLink);
      return null;
    }
    return line;
  };

  const sections = [];
  let current = null;

  const flush = () => {
    if (current && current.lines.some((line) => line.text)) sections.push(current);
    current = null;
  };

  for (const rawLine of bodyLines) {
    const cleaned = stripBodyContact(rawLine);
    if (!cleaned) continue;
    const heading = knownHeading(cleaned);
    if (heading) {
      flush();
      current = createSection(heading.heading);
      if (heading.inline) {
        const text = stripBullet(heading.inline);
        current.lines.push(createLine(text, defaultKind(heading.heading, text, 0)));
      }
      continue;
    }
    const text = stripBullet(cleaned);
    if (!current) {
      remaining.push(text);
    } else {
      current.lines.push(
        createLine(text, defaultKind(current.heading, text, current.lines.length)),
      );
    }
  }
  flush();

  if (remaining.length > 0) {
    sections.unshift(
      createSection(
        'Summary',
        remaining.map((text) => createLine(text, 'plain')),
      ),
    );
  }

  if (sections.length === 0) {
    sections.push(
      createSection(
        'Experience',
        [...remaining, ...bodyLines.map(stripBullet)].map((text) =>
          createLine(stripBullet(text), defaultKind('Experience', text, 0)),
        ),
      ),
    );
  }

  // Rebuild dated sections into canonical one-line entries ("Role, Company —
  // Location, Dates") so company-first source text maps to Jake fields.
  for (const section of sections) {
    if (/^(experience|work experience|professional experience|employment)$/i.test(section.heading)) {
      section.lines = rebuildExperienceLines(section.lines);
    } else if (/^education$/i.test(section.heading)) {
      section.lines = rebuildEducationLines(section.lines);
    } else if (/^(projects?|project experience)$/i.test(section.heading)) {
      section.lines = rebuildProjectLines(section.lines);
    } else if (/^(skills|technical skills|technologies)$/i.test(section.heading)) {
      section.lines = rebuildSkillLines(section.lines);
    }
  }

  content.sections = sections.filter((section) => section.lines.some((line) => line.text));
  if (content.sections.length === 0) content.sections = emptyResume().sections;
  return content;
}

// ── Import rebuilders ────────────────────────────────────────────────────────
// Pasted resumes usually list the company first ("Google May 2026 -- Aug. 2026"
// then "Software Engineering Intern Durham, NC"), while the editor stores one
// canonical line ("Role, Company — Location, Dates"). These rebuild the former
// into the latter at import time. The editor's own lines already carry commas
// and pass through verbatim.

// Trailing "Role, City, ST" split (comma-anchored, so "Intern Durham, NC"
// stays whole — that boundary is genuinely ambiguous and left for the editor).
function splitTrailingLocation(text) {
  const match = String(text || '').match(
    /^(.*),\s*([A-Z][A-Za-z .'-]*,\s*(?:[A-Z]{2}|[A-Za-z]{3,}))\s*$/,
  );
  if (!match || !cleanEdge(match[1])) return null;
  return { head: cleanEdge(match[1]), location: cleanEdge(match[2]) };
}

function pushEntry(out, text, kind) {
  out.push({ id: newLineId(), text, kind });
}

function rebuildExperienceLines(lines) {
  const out = [];
  let current = null;
  const startBlock = () => {
    current = { company: '', dates: '', role: '', location: '', bullets: [] };
    return current;
  };
  for (const line of lines || []) {
    const text = cleanEdge(line?.text || '');
    if (!text) continue;
    const { dates, rest } = extractDates(text);
    if (dates && !rest) {
      // Date-only line ("June 2025"): attach to the open block when possible.
      if (current && !current.keep && !current.dates) {
        current.dates = formatDates(dates);
        continue;
      }
      current = startBlock();
      current.dates = formatDates(dates);
      continue;
    }
    const parsed = parseExperienceLine(text);
    if (parsed.role && parsed.company && dates) {
      // Already canonical ("Role, Company — Location, Dates"): keep verbatim.
      // The dates requirement keeps "Role City, ST" (no dates) on the merge path.
      current = { keep: text, bullets: [] };
      out.push({ entry: current, lines: null });
      continue;
    }
    if (dates) {
      // Company-first entry ("Google May 2026 -- Aug. 2026").
      const block = startBlock();
      block.company = rest;
      block.dates = formatDates(dates);
      out.push({ entry: block, lines: null });
      current = block;
      continue;
    }
    if (!current || current.keep) {
      if (current?.keep) {
        current.bullets.push(text);
        continue;
      }
      current = startBlock();
      current.role = text;
      out.push({ entry: current, lines: null });
      continue;
    }
    if (!current.role && !current.bullets.length && wordCount(text) <= 12) {
      // A job title never starts with an action verb ("Led standups" is a bullet).
      const firstWord = text.toLowerCase().split(/\s+/)[0].replace(/[^a-z]/g, '');
      if (!ACTION_VERBS.has(firstWord)) {
        const split = splitTrailingLocation(text);
        if (split) {
          current.role = split.head;
          current.location = split.location;
        } else {
          current.role = text;
        }
        continue;
      }
    }
    if (!current.location && isLocationLine(text)) {
      current.location = text;
      continue;
    }
    current.bullets.push(text);
  }
  const rebuilt = [];
  for (const { entry } of out) {
    if (entry.keep) {
      pushEntry(rebuilt, entry.keep, 'entry');
    } else {
      const text = formatExperienceEntry(entry);
      if (text) pushEntry(rebuilt, text, 'entry');
    }
    for (const bullet of entry.bullets || []) pushEntry(rebuilt, bullet, 'bullet');
  }
  return rebuilt.length > 0 ? rebuilt : lines;
}

function rebuildEducationLines(lines) {
  const out = [];
  let current = null;
  const startBlock = () => {
    current = { institution: '', dates: '', degree: '', location: '', details: [] };
    return current;
  };
  for (const line of lines || []) {
    const text = cleanEdge(line?.text || '');
    if (!text) continue;
    const { dates, rest } = extractDates(text);
    if (dates && !rest) {
      if (current && !current.keep && !current.dates) {
        current.dates = formatDates(dates);
        continue;
      }
      current = startBlock();
      current.dates = formatDates(dates);
      continue;
    }
    const parsed = parseEducationLine(text);
    if (parsed.institution && parsed.degree && dates) {
      current = { keep: text, details: [] };
      out.push(current);
      continue;
    }
    if (dates) {
      const block = startBlock();
      // Institution-first entry ("San Jose State University Jan. 2025 -- Dec. 2026").
      // A trailing ", Location" belongs to the location, not the school.
      const firstComma = rest.indexOf(',');
      if (firstComma > 0) {
        block.institution = cleanEdge(rest.slice(0, firstComma));
        block.location = cleanEdge(rest.slice(firstComma + 1));
      } else {
        block.institution = rest;
      }
      block.dates = formatDates(dates);
      out.push(block);
      current = block;
      continue;
    }
    if (!current || current.keep) {
      if (current?.keep) {
        current.details.push(text);
        continue;
      }
      current = startBlock();
      const split = splitTrailingLocation(text);
      if (split) {
        current.degree = split.head;
        current.location = split.location;
      } else {
        current.degree = text;
      }
      out.push(current);
      continue;
    }
    if (!current.degree && !current.details.length && wordCount(text) <= 14) {
      const firstWord = text.toLowerCase().split(/\s+/)[0].replace(/[^a-z]/g, '');
      if (!ACTION_VERBS.has(firstWord)) {
        const split = splitTrailingLocation(text);
        if (split) {
          current.degree = split.head;
          if (!current.location) current.location = split.location;
        } else {
          current.degree = text;
        }
        continue;
      }
    }
    if (!current.location && isLocationLine(text)) {
      current.location = text;
      continue;
    }
    current.details.push(text);
  }
  const rebuilt = [];
  for (const entry of out) {
    if (entry.keep) {
      pushEntry(rebuilt, entry.keep, 'entry');
    } else {
      const text = formatEducationEntry(entry);
      if (text) pushEntry(rebuilt, text, 'entry');
    }
    for (const detail of entry.details || []) pushEntry(rebuilt, detail, 'bullet');
  }
  return rebuilt.length > 0 ? rebuilt : lines;
}

function rebuildProjectLines(lines) {
  const blocks = [];
  let current = null;
  for (const line of lines || []) {
    const text = cleanEdge(line?.text || '');
    if (!text) continue;
    const { dates, rest } = extractDates(text);
    if (dates && !rest) {
      // Date-only line ("June 2025"): attach to the open project.
      if (current && !current.dates) {
        current.dates = formatDates(dates);
        continue;
      }
      current = { name: '', context: '', dates: formatDates(dates), links: [], bullets: [] };
      blocks.push(current);
      continue;
    }
    const parsed = parseProjectLine(text);
    // A new project needs a date, links, or a "—" separator: a bare short
    // line ("Does things.") after an open project is a bullet, not a title.
    const looksLikeTitle =
      line?.kind === 'entry' &&
      (dates ||
        (line?.links || []).length > 0 ||
        /—|–|\||--/.test(text) ||
        !current);
    if (looksLikeTitle || !current) {
      current = {
        name: parsed.name || text,
        context: parsed.context,
        dates: parsed.dates,
        links: normalizeLinks(line?.links),
        bullets: [],
      };
      blocks.push(current);
    } else {
      current.bullets.push(text);
    }
  }
  const rebuilt = [];
  for (const block of blocks) {
    const text = formatProjectEntry(block);
    if (text) {
      const entry = { id: newLineId(), text, kind: 'entry' };
      const links = normalizeLinks(block.links);
      if (links.length > 0) entry.links = links;
      rebuilt.push(entry);
    }
    for (const bullet of block.bullets || []) pushEntry(rebuilt, bullet, 'bullet');
  }
  return rebuilt.length > 0 ? rebuilt : lines;
}

function rebuildSkillLines(lines) {
  // "Languages:" on one line and the items on the next (PDF wraps) rejoin here,
  // and stray LaTeX line breaks ("\\") from pasted sources are stripped.
  const out = [];
  let pendingCategory = '';
  for (const line of lines || []) {
    const text = cleanEdge(String(line?.text || '').replace(/\\+$/, ''));
    if (!text) continue;
    const colon = text.indexOf(':');
    if (colon > 0 && !text.slice(colon + 1).trim()) {
      pendingCategory = text.slice(0, colon).trim();
      continue;
    }
    if (pendingCategory && colon < 0) {
      pushEntry(out, `${pendingCategory}: ${text}`, 'plain');
      pendingCategory = '';
      continue;
    }
    pendingCategory = '';
    pushEntry(out, text, 'plain');
  }
  if (pendingCategory) pushEntry(out, `${pendingCategory}:`, 'plain');
  return out.length > 0 ? out : lines;
}

export function isResumeEmpty(content) {
  if (!content) return true;
  const contact = content.contact || {};
  if (
    contact.name ||
    contact.email ||
    contact.phone ||
    contact.location ||
    contact.availability ||
    contact.portfolio_label ||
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
  '(?:Jan(?:uary)?\\.?|Feb(?:ruary)?\\.?|Mar(?:ch)?\\.?|Apr(?:il)?\\.?|May\\.?|Jun(?:e)?\\.?|Jul(?:y)?\\.?|Aug(?:ust)?\\.?|Sep(?:tember)?\\.?|Oct(?:ober)?\\.?|Nov(?:ember)?\\.?|Dec(?:ember)?\\.?|Summer|Fall|Spring|Winter)';
const YEAR = '\\b(?:19|20)\\d{2}\\b';
const DATE_RE = new RegExp(
  `(Expected\\s+${YEAR}|(?:(?:${MONTH}\\s*)?${YEAR}(?:\\s*(?:-{1,2}|–|—|to)\\s*(?:(?:${MONTH}\\s*)?(?:${YEAR}|Present\\.?|Current)))?))`,
  'i',
);

function splitEntry(text) {
  const match = String(text || '').match(/^(.*?)\s+(?:—|–|\||-{1,2})\s+(.+)$/);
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

export function parseEducationLine(text) {
  // Dates first so "School Jan. 2025 -- Dec. 2026" doesn't swallow the range.
  const foundDates = extractDates(text);
  const dates = foundDates.dates;
  const { left, right } = splitEntry(foundDates.rest);
  let institution = cleanEdge(left);
  let degree = cleanEdge(right);
  let location = '';
  if (degree) {
    // Canonical "School, City, ST — Degree, Dates": split off the location.
    // School names rarely contain commas, so split on the first one.
    const firstComma = institution.indexOf(',');
    if (firstComma > 0) {
      location = cleanEdge(institution.slice(firstComma + 1));
      institution = cleanEdge(institution.slice(0, firstComma));
    }
  } else {
    // Fragment without "—": "School, City, ST" vs "School, Degree".
    const comma = institution.indexOf(',');
    if (comma > 0) {
      const tail = cleanEdge(institution.slice(comma + 1));
      institution = cleanEdge(institution.slice(0, comma));
      if (tail.includes(',')) location = tail;
      else degree = tail;
    }
  }
  return {
    institution,
    degree,
    dates: formatDates(dates),
    location,
    details: [],
  };
}

export function parseExperienceLine(text) {
  // Dates first so "Google May 2026 -- Aug. 2026" keeps the full range.
  const foundDates = extractDates(text);
  const dates = foundDates.dates;
  const { left, right } = splitEntry(foundDates.rest);
  let role = cleanEdge(left);
  const location = cleanEdge(right);
  let company = '';
  // Split on the LAST comma: imported role lines may carry a glued location
  // ("Software Engineering Intern Durham, NC, Google"), and the company is
  // the final segment.
  const comma = role.lastIndexOf(',');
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
    location,
    dates: formatDates(dates),
    bullets: [],
  };
}

export function parseProjectLine(text) {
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
    context: cleanProjectContext(cleanEdge(rest)),
    dates: formatDates(dates),
    bullets: [],
  };
}

export function parseAwardLine(text) {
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
    org: cleanEdge(rest),
    year: formatDates(dates),
  };
}

// ── Jake's Resume serializers ────────────────────────────────────────────────
// These are the inverse of the parsers above: editing a Jake field rebuilds the
// single entry line, so the on-screen document and the LaTeX export stay in sync.

export function formatEducationEntry(entry = {}) {
  const institution = cleanEdge(entry.institution);
  const location = cleanEdge(entry.location);
  const degree = cleanEdge(entry.degree);
  const dates = cleanEdge(entry.dates);
  const left = [institution, location].filter(Boolean).join(', ');
  const right = [degree, dates].filter(Boolean).join(', ');
  if (left && right) return `${left} — ${right}`;
  return left || right;
}

export function formatExperienceEntry(entry = {}) {
  const role = cleanEdge(entry.role);
  const company = cleanEdge(entry.company);
  const location = cleanEdge(entry.location);
  const dates = cleanEdge(entry.dates);
  const left = [role, company].filter(Boolean).join(', ');
  const right = [location, dates].filter(Boolean).join(', ');
  if (left && right) return `${left} — ${right}`;
  return left || right;
}

export function formatProjectEntry(entry = {}) {
  const name = cleanEdge(entry.name);
  const context = cleanEdge(entry.context);
  const dates = cleanEdge(entry.dates);
  const right = [context, dates].filter(Boolean).join(', ');
  if (name && right) return `${name} — ${right}`;
  return name || right;
}

export function formatAwardEntry(entry = {}) {
  const title = cleanEdge(entry.title);
  const org = cleanEdge(entry.org);
  const year = cleanEdge(entry.year);
  const right = [org, year].filter(Boolean).join(', ');
  if (title && right) return `${title} — ${right}`;
  return title || right;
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
  const portfolio = withScheme(
    links.find((link) => !/linkedin\.com/i.test(link) && !/github\.com/i.test(link)) || '',
  );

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
      if (!line.text && !(line.links || []).length) continue;
      if (line.kind === 'entry' || !current) {
        current = { ...parseProjectLine(line.text), links: normalizeLinks(line.links) };
        projects.push(current);
      } else {
        current.bullets.push(line.text);
      }
    }
  }

  const leadership = [];
  const leadershipSection = section(/^leadership$/i);
  if (leadershipSection) {
    let current = null;
    for (const line of leadershipSection.lines) {
      if (!line.text) continue;
      if (line.kind === 'entry' || !current) {
        current = parseExperienceLine(line.text);
        leadership.push(current);
      } else {
        current.bullets.push(line.text);
      }
    }
  }

  const volunteer = [];
  const volunteerSection = section(/^(volunteer|volunteership|community service)$/i);
  if (volunteerSection) {
    let current = null;
    for (const line of volunteerSection.lines) {
      if (!line.text) continue;
      if (line.kind === 'entry' || !current) {
        current = parseExperienceLine(line.text);
        volunteer.push(current);
      } else {
        current.bullets.push(line.text);
      }
    }
  }

  const publications = [];
  const publicationsSection = section(/^(publications?|papers?)$/i);
  if (publicationsSection) {
    for (const line of publicationsSection.lines) {
      if (!line.text && !(line.links || []).length) continue;
      publications.push({ text: line.text || '', links: normalizeLinks(line.links) });
    }
  }

  const interestsSection = section(/^interests?$/i);
  const interests = textLines(interestsSection).join(' ');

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
      // LaTeX imports keep the original \textbf{Category:} as **Category:**.
      // Match that first, so the colon inside the markers isn't split.
      const bold = text.match(/^\*\*(.+?)\*\*:?\s*(.*)$/);
      if (bold) {
        skills.push({
          category: bold[1].replace(/:$/, '').trim(),
          items: bold[2].trim(),
        });
        continue;
      }
      const colon = text.indexOf(':');
      if (colon > 0) {
        skills.push({ category: text.slice(0, colon).trim(), items: text.slice(colon + 1).trim() });
      } else {
        loose.push(text);
      }
    }
    if (loose.length) skills.push({ category: 'Skills', items: loose.join(', ') });
  }

  const known = /^(summary|profile|objective|education|experience|work experience|professional experience|employment|projects?|project experience|publications?|papers?|skills|technical skills|technologies|leadership|volunteer|volunteership|community service|awards?|honors?|interests?)$/i;
  const extra_sections = sections
    .filter((item) => !known.test(item.heading) && textLines(item).length > 0)
    .map((item) => ({ heading: item.heading, items: textLines(item) }));

  return {
    name: contact.name || '',
    location: contact.location || '',
    availability: contact.availability || '',
    phone: contact.phone || '',
    email: contact.email || '',
    linkedin,
    github,
    portfolio,
    portfolio_label: contact.portfolio_label || '',
    summary,
    education: education.filter((entry) => entry.institution || entry.degree),
    experience: experience.filter((entry) => entry.company || entry.role),
    projects: projects.filter((entry) => entry.name),
    publications: publications.filter((entry) => entry.text),
    skills,
    leadership: leadership.filter((entry) => entry.company || entry.role),
    volunteer: volunteer.filter((entry) => entry.company || entry.role),
    awards: awards.filter((entry) => entry.title),
    interests,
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

/** Mirror of the backend's **bold**: escape first, then restore markers. */
export function richHtml(value) {
  return escapeHtml(value)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<u>$1</u>')
    .replace(/\*([^*\n]+?)\*/g, '<em>$1</em>');
}

function _linesToHtml(lines) {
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
  // Print fallback mirrors resumezip's Jake's Resume: serif New Computer
  // Modern, role/company and school/degree in Jake's order, underlined links.
  const data = resumeToLatexPayload(content);
  const stripScheme = (url) => String(url || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  const contacts = [
    [data.location, data.availability].filter(Boolean).map(escapeHtml).join(' | '),
    data.phone ? escapeHtml(data.phone) : '',
    data.email ? `<a href="mailto:${escapeHtml(data.email)}">${escapeHtml(data.email)}</a>` : '',
    stripScheme(data.linkedin)
      ? `<a href="${escapeHtml(data.linkedin)}">${escapeHtml(stripScheme(data.linkedin))}</a>`
      : '',
    stripScheme(data.portfolio)
      ? `<a href="${escapeHtml(data.portfolio)}">${escapeHtml(data.portfolio_label || stripScheme(data.portfolio))}</a>`
      : '',
    stripScheme(data.github)
      ? `<a href="${escapeHtml(data.github)}">${escapeHtml(stripScheme(data.github))}</a>`
      : '',
  ].filter(Boolean);

  const entry = (left, right, subLeft, subRight) => {
    if (!left && !right && !subLeft && !subRight) return '';
    return `<div class="entry"><div class="row"><strong class="left">${left}</strong><strong class="right">${right}</strong></div><div class="row sub"><em class="left">${subLeft}</em><em class="right">${subRight}</em></div></div>`;
  };
  const bullets = (items) =>
    (items || []).filter(Boolean).length
      ? `<ul>${(items || []).filter(Boolean).map((item) => `<li>${richHtml(item)}</li>`).join('')}</ul>`
      : '';

  const education = (data.education || [])
    .map(
      (item) =>
        `${entry(richHtml(item.institution), escapeHtml(item.dates), richHtml(item.degree), escapeHtml(item.location))}${bullets(item.details)}`,
    )
    .join('');
  const experience = (data.experience || [])
    .map(
      (item) =>
        `${entry(richHtml(item.role), escapeHtml(item.dates), richHtml(item.company), escapeHtml(item.location))}${bullets(item.bullets)}`,
    )
    .join('');
  const projects = (data.projects || [])
    .map((item) => {
      const parts = [
        item.name ? `<strong>${richHtml(item.name)}</strong>` : '',
        item.context ? `<em>${richHtml(item.context)}</em>` : '',
        ...(item.links || [])
          .filter((link) => link.url)
          .map(
            (link) =>
              `<a href="${escapeHtml(link.url)}">${richHtml(link.label) || escapeHtml(stripScheme(link.url))}</a>`,
          ),
      ].filter(Boolean);
      return `<div class="entry"><div class="row"><span class="left project">${parts.join(' | ')}</span><strong class="right">${escapeHtml(item.dates)}</strong></div>${bullets(item.bullets)}</div>`;
    })
    .join('');
  const publications = (data.publications || [])
    .map((item) => {
      const links = (item.links || [])
        .filter((link) => link.url)
        .map(
          (link) =>
            ` <a href="${escapeHtml(link.url)}">${escapeHtml(link.label || stripScheme(link.url))}</a>`,
        )
        .join('');
      return `<li>${richHtml(item.text)}${links}</li>`;
    })
    .join('');
  const leadership = (data.leadership || [])
    .map(
      (item) =>
        `${entry(richHtml(item.company), escapeHtml(item.dates), richHtml(item.role), escapeHtml(item.location))}${bullets(item.bullets)}`,
    )
    .join('');
  const volunteer = (data.volunteer || [])
    .map(
      (item) =>
        `${entry(richHtml(item.company), escapeHtml(item.dates), richHtml(item.role), escapeHtml(item.location))}${bullets(item.bullets)}`,
    )
    .join('');
  const awards = (data.awards || [])
    .map(
      (item) =>
        `<div class="entry"><div class="row"><span class="left"><strong>${richHtml(item.title)}</strong>${item.org ? `, ${richHtml(item.org)}` : ''}</span><strong class="right">${escapeHtml(item.year)}</strong></div></div>`,
    )
    .join('');
  const skills = (data.skills || [])
    .map(
      (skill) =>
        `<p class="block">${skill.category ? `<strong>${richHtml(skill.category)}:</strong> ` : ''}{${richHtml(skill.items)}}</p>`,
    )
    .join('');
  const extra = (data.extra_sections || [])
    .map(
      (section) => `<section><h2>${escapeHtml(section.heading)}</h2>${bullets(section.items)}</section>`,
    )
    .join('');
  const section = (title, body) => (body ? `<section><h2>${title}</h2>${body}</section>` : '');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(data.name || 'Resume')}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; color: #111; font-family: 'New Computer Modern', 'Latin Modern Roman', 'Times New Roman', serif; }
  .page { max-width: 8.5in; margin: 0 auto; padding: 0.5in 0.4in; }
  h1 { font-size: 24.88pt; line-height: 1.2; margin: 0; text-align: center; font-variant: small-caps; font-weight: 700; }
  .contact { font-size: 10pt; line-height: 1.45; margin: 1pt 0 0; text-align: center; }
  .contact a { color: inherit; text-decoration: underline; }
  section { margin-top: 10.8pt; }
  h2 { font-size: 12pt; font-variant: small-caps; font-weight: 400; margin: 0 0 3pt; padding-bottom: 1pt; border-bottom: 1px solid #111; }
  .entry { margin-top: 3pt; }
  .row { display: flex; justify-content: space-between; gap: 12pt; font-size: 11pt; }
  .row.sub { font-size: 10pt; }
  .row .right { white-space: nowrap; }
  .row .left { min-width: 0; }
  .project { font-size: 10pt; }
  .project a { color: inherit; text-decoration: underline; }
  ul { margin: 2pt 0 0; padding-left: 0.15in; font-size: 10pt; }
  li { line-height: 1.35; margin: 0 0 1pt; }
  p { margin: 0; }
  p.block { font-size: 10pt; line-height: 1.45; margin: 0 0 1pt; padding-left: 0.15in; }
  ol.pubs { margin: 1pt 0 0; padding-left: 0.15in; font-size: 10pt; }
  ol.pubs li { margin: 0 0 1pt; line-height: 1.35; }
  section > p.block:first-of-type { margin-top: 2pt; }
  @media print { @page { margin: 0.5in 0.4in; } .page { padding: 0; max-width: none; } }
</style>
</head>
<body>
  <main class="page">
    <h1>${escapeHtml(data.name || 'Your name')}</h1>
    ${contacts.length ? `<div class="contact">${contacts.join(' | ')}</div>` : ''}
    ${section('Summary', data.summary ? `<p class="block">${richHtml(data.summary)}</p>` : '')}
    ${section('Education', education)}
    ${section('Experience', experience)}
    ${section('Projects', projects)}
    ${section('Publications', publications ? `<ol class="pubs">${publications}</ol>` : '')}
    ${section('Skills', skills)}
    ${section('Leadership', leadership)}
    ${section('Volunteer', volunteer)}
    ${section('Awards &amp; Certifications', awards)}
    ${section('Interests', data.interests ? `<p class="block">${richHtml(data.interests)}</p>` : '')}
    ${extra || (data.name ? '' : '<p class="block">Add your experience to build this resume.</p>')}
  </main>
</body>
</html>`;
}
