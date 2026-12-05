// Import a Jake-style resume from its LaTeX source. Users often have the
// .tex they wrote in Overleaf; parsing it preserves the structure that a PDF
// extraction loses (which role belongs to which company, dates, links).
import {
  createLine,
  createSection,
  formatAwardEntry,
  formatEducationEntry,
  formatExperienceEntry,
  formatProjectEntry,
  normalizeResumeContent,
  parseAwardLine,
} from './resumeContent.js';

function stripComments(source) {
  return String(source || '').replace(/(?<!\\)%.*$/gm, '');
}

function replaceHrefs(value) {
  let out = '';
  let i = 0;
  while (i < value.length) {
    const idx = value.indexOf('\\href{', i);
    if (idx < 0) {
      out += value.slice(i);
      break;
    }
    out += value.slice(i, idx);
    const urlGroup = braceGroup(value, idx + 5);
    let j = urlGroup.end;
    while (j < value.length && /\s/.test(value[j])) j += 1;
    if (value[j] === '{') {
      const labelGroup = braceGroup(value, j);
      out += cleanInline(labelGroup.value);
      j = labelGroup.end;
    } else {
      out += urlGroup.value;
    }
    i = j;
  }
  return out;
}

function cleanInline(value) {
  return replaceHrefs(String(value || ''))
    .replace(/\\(?:vspace|hspace)\*?\{[^{}]*\}/g, ' ')
    .replace(/\\hfill\b/g, ' ')
    .replace(/\\begin\{[^{}]*\}|\\end\{[^{}]*\}/g, ' ')
    .replace(/\\\\[^\n]*/g, ' ')
    .replace(/\\textcolor\{[^{}]*\}\{([^{}]*)\}/g, '$1')
    .replace(/\\textbf\{([^{}]*)\}/g, '**$1**')
    .replace(/\\textit\{([^{}]*)\}/g, '*$1*')
    .replace(/\\emph\{([^{}]*)\}/g, '*$1*')
    .replace(/\\underline\{([^{}]*)\}/g, '__$1__')
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?\{([^{}]*)\}/g, '$1')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\\([%&_#$])/g, '$1')
    .replace(/\\ /g, ' ')
    .replace(/\$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Read a brace group starting at `start` (the index of "{"); nested braces
 *  count, so \resumeItem{\textbf{x}} keeps the inner command. */
function braceGroup(text, start) {
  if (text[start] !== '{') return { value: '', end: start };
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return { value: text.slice(start + 1, i), end: i + 1 };
    }
  }
  return { value: text.slice(start + 1), end: text.length };
}

function itemsIn(body) {
  const items = [];
  let pos = 0;
  while (pos < body.length) {
    const rest = body.slice(pos);
    const jakeMatch = rest.match(/\\resumeItem(?!List|End)\s*\{/);
    const plainMatch = rest.match(/\\item(?![A-Za-z])\s+/);
    const nextJake = jakeMatch ? pos + jakeMatch.index : -1;
    const nextPlain = plainMatch ? pos + plainMatch.index : -1;
    if (nextJake < 0 && nextPlain < 0) break;
    if (nextJake >= 0 && (nextPlain < 0 || nextJake < nextPlain)) {
      const brace = body.indexOf('{', nextJake);
      const group = braceGroup(body, brace);
      const text = cleanInline(group.value);
      if (text) items.push(text);
      pos = group.end;
    } else {
      const start = nextPlain + 5;
      const next = body.indexOf('\\item', start);
      const end = next >= 0 ? next : body.length;
      const text = cleanInline(body.slice(start, end).replace(/\\end\{[^{}]*\}/g, ''));
      if (text) items.push(text);
      pos = end;
    }
  }
  return items;
}

export function linksIn(value) {
  const links = [];
  const re = /\\href\{((?:https?:\/\/|mailto:)[^{}]*)\}\s*\{/g;
  let match = re.exec(value);
  while (match) {
    const group = braceGroup(value, match.index + match[0].length - 1);
    const label = cleanInline(group.value);
    if (match[1].trim()) links.push({ label: label || '', url: match[1].trim() });
    re.lastIndex = group.end;
    match = re.exec(value);
  }
  return links;
}

// \resumeSubheading has four slots. Jake's original fills them
// {School}{City, ST}{Degree}{Dates}; this app's export and many forks put the
// dates top right instead. Take the dates from whichever slot reads as dates.
const DATES_RE = /\b(?:19|20)\d{2}\b|\b(?:present|current|now|expected)\b/i;

function datesAndLocation(entry) {
  if (!DATES_RE.test(entry.b) && DATES_RE.test(entry.d)) return { dates: entry.d, location: entry.b };
  return { dates: entry.b, location: entry.d };
}

function splitEntries(body) {
  const re = /\\resume(Entry|Subheading)\s*\{([^{}]*)\}\s*\{([^{}]*)\}\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g;
  const entries = [];
  let match = re.exec(body);
  while (match) {
    const start = match.index + match[0].length;
    const next = re.exec(body);
    const end = next ? next.index : body.length;
    entries.push({
      macro: match[1],
      a: cleanInline(match[2]),
      b: cleanInline(match[3]),
      c: cleanInline(match[4]),
      d: cleanInline(match[5]),
      body: body.slice(start, end),
    });
    if (!next) break;
    match = next;
  }
  return entries;
}

export function customProjectBlocks(body) {
  const blocks = [];
  const re = /(?:^|\n)[ \t]*\\textbf\{/g;
  const starts = [];
  let match = re.exec(body);
  while (match) {
    const brace = match.index + match[0].length - 1;
    const group = braceGroup(body, brace);
    const after = body.slice(group.end).replace(/^\s+/, '');
    if (/^(?:\$\|\$|\\href|\\hfill)/.test(after)) starts.push(brace);
    match = re.exec(body);
  }
  for (let i = 0; i < starts.length; i += 1) {
    const group = braceGroup(body, starts[i]);
    const title = cleanInline(group.value);
    if (!title) continue;
    const end = i + 1 < starts.length ? starts[i + 1] : body.length;
    const block = body.slice(group.end, end);
    const dates = cleanInline(block.match(/\\hfill\s*\\textbf\{([^{}]*)\}/)?.[1] || '');
    const parts = title.split(/\s+--\s+/);
    blocks.push({
      name: parts[0].trim(),
      context: parts.slice(1).join(' -- ').trim(),
      dates,
      links: linksIn(block),
      bullets: itemsIn(block),
    });
  }
  return blocks;
}

function jakeProjectBlocks(body) {
  const blocks = [];
  const re = /\\resumeProjectHeading\s*\{([\s\S]*?)\}\s*\{([^{}]*)\}/g;
  let match = re.exec(body);
  while (match) {
    const header = match[1];
    const dates = cleanInline(match[2]);
    const name = cleanInline(header.match(/\\textbf\{([^{}]*)\}/)?.[1] || '');
    const context = cleanInline(header.match(/\\emph\{([^{}]*)\}/)?.[1] || '');
    const links = linksIn(header);
    const start = match.index + match[0].length;
    const next = re.exec(body);
    const end = next ? next.index : body.length;
    blocks.push({
      name,
      context,
      dates,
      links,
      bullets: itemsIn(body.slice(start, end)),
    });
    if (!next) break;
    match = next;
  }
  return blocks;
}

function sectionLines(body) {
  // Plain text sections (Summary / Interests): strip the resumeText wrapper.
  return cleanInline(
    body
      .replace(/\\resumeTextStart(?:\\small)?/g, '')
      .replace(/\\resumeTextEnd/g, '')
      .replace(/\\begin\{itemize\}\[[^\]]*\]/g, '')
      .replace(/\\end\{itemize\}/g, '')
      .replace(/\\item\s*/g, ' '),
  );
}

function parseHeader(preamble) {
  const name =
    cleanInline(preamble.match(/\{\\Huge\s*\\scshape\s*([^{}]*)\}/)?.[1] || '') ||
    cleanInline(preamble.match(/\\textbf\{\\Huge\s*\\scshape\s*([^{}]*)\}/)?.[1] || '');
  const emails = [...preamble.matchAll(/\\href\{mailto:([^{}]*)\}/g)].map((m) => m[1].trim());
  const links = linksIn(preamble)
    .map((link) => link.url)
    .filter((url) => /^https?:/i.test(url));
  const center = preamble.match(/\\begin\{center\}([\s\S]*?)\\end\{center\}/)?.[1] || preamble;
  const lines = center
    .split(/\\\\\\\\|\\vspace\{[^{}]*\}|\n/)
    .map((line) => cleanInline(line))
    .filter(Boolean);
  const contactLines = lines.filter((line) => !line.includes(name));
  const segments = contactLines
    .flatMap((line) => line.split(/\s*[|]\s*/))
    .map((part) => part.trim())
    .filter(Boolean);
  const text = cleanInline(center);
  const phone = text.match(/(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}/)?.[0] || '';
  const location = segments.find((part) => /^[A-Z][A-Za-z .'-]+,\s*[A-Z]{2}$/.test(part)) || '';
  const availability = segments.find((part) => /^Available\b/i.test(part)) || '';
  const linkedin = links.find((url) => /linkedin\.com/i.test(url)) || '';
  const github = links.find((url) => /github\.com/i.test(url)) || '';
  const portfolio = links.find((url) => !/linkedin\.com|github\.com/i.test(url)) || '';
  return {
    name,
    email: emails[0] || '',
    phone,
    location,
    availability,
    links: [linkedin, github, portfolio].filter(Boolean),
  };
}

/** "**Languages**: Python" or "**Languages:** Python" → "Languages: Python",
 *  the form the Skills editor reads and writes. */
function plainSkillRow(line) {
  const bold = line.match(/^\*\*(.+?)\*\*\s*:?\s*(.*)$/);
  if (!bold || !bold[2]) return line;
  return `${bold[1].replace(/:\s*$/, '').trim()}: ${bold[2].trim()}`;
}

function parseSkills(body) {
  return body
    .replace(/\\resumeTextStart(?:\\small)?/g, '')
    .replace(/\\resumeTextEnd/g, '')
    // Jake's original wraps the rows in \begin{itemize}[leftmargin=…] and
    // \small{\item{…}}; drop the wrapper so its options don't become a skill.
    .replace(/\\begin\{itemize\}(?:\[[^\]]*\])?/g, '')
    .replace(/\\end\{itemize\}/g, '')
    .replace(/\\(?:small|item)\b/g, '')
    .split(/\\\\/)
    .map((line) => plainSkillRow(cleanInline(line)))
    .filter(Boolean);
}

export function parseLatexResume(source) {
  const text = stripComments(source);
  const firstSection = text.indexOf('\\section{');
  const preamble = firstSection >= 0 ? text.slice(0, firstSection) : text;
  const contact = parseHeader(preamble);
  const pieces = text.split(/\\section\{([^{}]*)\}/);
  const sections = [];

  if (contact.name) {
    // Summary is a section or the text before the first section.
  }

  for (let index = 1; index < pieces.length; index += 2) {
    const heading = cleanInline(pieces[index]);
    const body = pieces[index + 1] || '';
    const lower = heading.toLowerCase();

    if (/summary|profile|objective/.test(lower)) {
      const value = sectionLines(body);
      if (value) sections.push(createSection('Summary', [createLine(value, 'plain')]));
      continue;
    }
    if (/interests?/.test(lower)) {
      const value = sectionLines(body);
      if (value) sections.push(createSection('Interests', [createLine(value, 'plain')]));
      continue;
    }
    if (/^(education)$/.test(lower)) {
      const lines = [];
      for (const entry of splitEntries(body)) {
        const { dates, location } = datesAndLocation(entry);
        const canonical = formatEducationEntry({ institution: entry.a, dates, degree: entry.c, location });
        if (canonical) lines.push(createLine(canonical, 'entry'));
        for (const detail of itemsIn(entry.body)) lines.push(createLine(detail, 'bullet'));
      }
      if (lines.length) sections.push(createSection('Education', lines));
      continue;
    }
    if (/^(experience|work experience|professional experience|employment)$/.test(lower)) {
      const lines = [];
      for (const entry of splitEntries(body)) {
        const isJake = entry.macro === 'Subheading';
        const { dates, location } = datesAndLocation(entry);
        const canonical = formatExperienceEntry({
          company: isJake ? entry.c : entry.a,
          dates,
          role: isJake ? entry.a : entry.c,
          location,
        });
        if (canonical) lines.push(createLine(canonical, 'entry'));
        for (const bullet of itemsIn(entry.body)) lines.push(createLine(bullet, 'bullet'));
      }
      if (lines.length) sections.push(createSection('Experience', lines));
      continue;
    }
    if (/^(leadership)$/.test(lower) || /^(volunteer|volunteership|community service)$/.test(lower)) {
      const lines = [];
      for (const entry of splitEntries(body)) {
        const isJake = entry.macro === 'Subheading';
        const { dates, location } = datesAndLocation(entry);
        const canonical = formatExperienceEntry({
          company: isJake ? entry.c : entry.a,
          dates,
          role: isJake ? entry.a : entry.c,
          location,
        });
        if (canonical) lines.push(createLine(canonical, 'entry'));
        for (const bullet of itemsIn(entry.body)) lines.push(createLine(bullet, 'bullet'));
      }
      const title = /volunteer/i.test(heading) ? 'Volunteer' : 'Leadership';
      if (lines.length) sections.push(createSection(title, lines));
      continue;
    }
    if (/^(projects?|project experience)$/.test(lower)) {
      const lines = [];
      const blocks = body.includes('\\resumeProjectHeading')
        ? jakeProjectBlocks(body)
        : customProjectBlocks(body);
      for (const project of blocks) {
        const canonical = formatProjectEntry(project);
        if (canonical) {
          const line = createLine(canonical, 'entry');
          if (project.links.length) line.links = project.links;
          lines.push(line);
        }
        for (const bullet of project.bullets) lines.push(createLine(bullet, 'bullet'));
      }
      if (lines.length) sections.push(createSection('Projects', lines));
      continue;
    }
    if (/^(skills|technical skills|technologies)$/.test(lower)) {
      const lines = parseSkills(body).map((line) => createLine(line, 'plain'));
      if (lines.length) sections.push(createSection('Skills', lines));
      continue;
    }
    if (/^(publications?|papers?)$/.test(lower)) {
      const lines = itemsIn(body).map((item) => createLine(item, 'plain'));
      if (lines.length) sections.push(createSection('Publications', lines));
      continue;
    }
    if (/^(awards?|honors?)/.test(lower)) {
      const lines = [];
      const blocks = jakeProjectBlocks(body);
      for (const award of blocks) {
        const parsed = parseAwardLine(
          formatAwardEntry({ title: award.name, org: award.context, year: award.dates }),
        );
        const canonical = formatAwardEntry(parsed);
        if (canonical) lines.push(createLine(canonical, 'entry'));
      }
      if (lines.length) sections.push(createSection('Awards', lines));
      continue;
    }

    const items = itemsIn(body);
    if (items.length) {
      sections.push(createSection(heading, items.map((item) => createLine(item, 'bullet'))));
    } else {
      const value = sectionLines(body);
      if (value) sections.push(createSection(heading, [createLine(value, 'plain')]));
    }
  }

  return normalizeResumeContent({
    version: 2,
    contact,
    sections,
  });
}
