// Maps this app's resume JSON into the TemplateData that resumezip's Jake's
// Typst template reads. Text marks (**bold**, *italic*, __underline__) become
// Typst runs; everything else is plain strings, so user input cannot inject
// Typst code.

const MARK_RE = /(\*\*.+?\*\*|__.+?__|\*[^*\n]+?\*)/g;

function stripScheme(url) {
  return String(url || '')
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
}

export function runsOf(value) {
  const runs = [];
  for (const part of String(value || '').split(MARK_RE)) {
    if (!part) continue;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      runs.push({ text: part.slice(2, -2), bold: true, italic: false });
    } else if (part.startsWith('__') && part.endsWith('__') && part.length > 4) {
      runs.push({ text: part.slice(2, -2), bold: false, italic: false, underline: true });
    } else if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      runs.push({ text: part.slice(1, -1), bold: false, italic: true });
    } else {
      runs.push({ text: part, bold: false, italic: false });
    }
  }
  return runs.length ? runs : [{ text: '', bold: false, italic: false }];
}

function bulletsOf(items) {
  return (items || []).filter(Boolean).map((item) => runsOf(item));
}

function splitDates(dates) {
  const text = String(dates || '').trim();
  if (!text) return { start: '', end: '' };
  const parts = text.split(/\s*(?:--|–|—)\s*/);
  if (parts.length >= 2) return { start: parts[0].trim(), end: parts.slice(1).join(' - ').trim() };
  return { start: text, end: '' };
}

function withoutPrefix(text, prefixes) {
  const value = String(text || '').trim();
  for (const prefix of prefixes) {
    if (value.toLowerCase().startsWith(prefix.toLowerCase())) {
      return value.slice(prefix.length).replace(/^[:\s]+/, '').trim();
    }
  }
  return value;
}

export function toTypstData(payload) {
  const profile = {
    name: payload.name || '',
    location: payload.location || '',
    phone: payload.phone || '',
    email: payload.email || '',
    linkedin: stripScheme(payload.linkedin),
    github: stripScheme(payload.github),
    website: stripScheme(payload.portfolio),
  };

  const education = (payload.education || []).map((entry) => {
    const details = (entry.details || []).filter(Boolean);
    const findDetail = (pattern) => details.find((detail) => pattern.test(detail)) || '';
    const coursework = withoutPrefix(findDetail(/^Relevant Coursework/i), [
      'Relevant Coursework:',
      'Relevant Coursework',
    ]);
    const involvement = withoutPrefix(findDetail(/^Involvement/i), ['Involvement:', 'Involvement']);
    const dates = splitDates(entry.dates);
    return {
      school: entry.institution || '',
      location: entry.location || '',
      degree: entry.degree || '',
      gpa: '',
      start: dates.start,
      end: dates.end,
      coursework,
      involvement,
    };
  });

  const work = (payload.experience || []).map((entry) => {
    const dates = splitDates(entry.dates);
    return {
      company: entry.company || '',
      location: entry.location || '',
      role: entry.role || '',
      start: dates.start,
      end: dates.end,
      bullets: bulletsOf(entry.bullets),
    };
  });

  const projects = (payload.projects || []).map((entry) => {
    const dates = splitDates(entry.dates);
    return {
      name: entry.name || '',
      link: '',
      links: (entry.links || []).filter((link) => link.url).map((link) => stripScheme(link.url)),
      techStack: entry.context || '',
      start: dates.start,
      end: dates.end,
      bullets: bulletsOf(entry.bullets),
    };
  });

  const publications = (payload.publications || []).map((entry) => {
    const link = stripScheme((entry.links || []).find((item) => item.url)?.url || '');
    return {
      title: '',
      authors: [],
      venue: '',
      details: entry.text || '',
      date: '',
      doi: '',
      link,
    };
  });

  const skills = (payload.skills || []).map((entry) => ({
    name: entry.category || '',
    details: entry.items || '',
  }));

  const roles = (entries) =>
    (entries || []).map((entry) => {
      const dates = splitDates(entry.dates);
      return {
        organization: entry.company || '',
        location: entry.location || '',
        role: entry.role || '',
        start: dates.start,
        end: dates.end,
        bullets: bulletsOf(entry.bullets),
      };
    });

  const awards = (payload.awards || []).map((entry) => ({
    name: entry.title || '',
    organization: entry.org || '',
    date: entry.year || '',
  }));

  const extras = {};
  const order = ['Education', 'Work', 'Projects', 'Publications', 'Skills', 'Leadership', 'Volunteer', 'Awards'];
  const extraSections = [...(payload.extra_sections || [])];
  if (payload.interests) {
    extraSections.unshift({ heading: 'Interests', items: [payload.interests] });
  }
  extraSections.forEach((section, index) => {
    if (!section.heading || !(section.items || []).length) return;
    const key = `extra:${index}`;
    extras[key] = {
      kind: 'list',
      heading: section.heading,
      bullets: bulletsOf(section.items),
    };
    order.push(key);
  });

  return {
    tune: { size: 1, margin: 1, leading: 1, gap: 1, paper: '', onePage: false },
    profile,
    summary: payload.summary ? [[runsOf(payload.summary)]] : [],
    headings: {
      education: '',
      work: '',
      projects: '',
      publications: '',
      skills: '',
      leadership: '',
      volunteer: '',
      awards: '',
    },
    order,
    extras,
    education,
    work,
    projects,
    publications,
    skills,
    leadership: roles(payload.leadership),
    volunteer: roles(payload.volunteer),
    awards,
  };
}
