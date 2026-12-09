function sourceUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {
    // Older messages may contain a source label without a URL.
  }
  return null;
}

const REFERENCE_HEADING = /^(?:#{1,6}[ \t]+)?(?:\*\*)?(?:References|Sources):?(?:\*\*)?:?[ \t]*\r?$/gim;
const REFERENCE_ITEM = /^(?:[-*+]\s+)?\[(\d+)\]\s+(.+)$/;
const URL_IN_REFERENCE = /https?:\/\/[^\s<>]+/i;

/**
 * Show only the sources the answer actually cites. Retrieval returns every page
 * it read, and listing uncited ones makes unrelated pages look like support for
 * the answer. Numbers are kept, so [N] in the text still matches. An answer with
 * no resolvable [N] keeps the full list rather than showing nothing.
 */
function citedOnly(text, sources) {
  const cited = new Set([...text.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1])));
  const used = sources.filter((source) => cited.has(source.number));
  return used.length ? used : sources;
}

export function answerWithSources(text, citations) {
  const retrieved = (Array.isArray(citations) ? citations : []).flatMap((citation, index) => {
    const url = sourceUrl(citation?.url);
    return url ? [{ number: index + 1, title: typeof citation.title === 'string' ? citation.title : '', url }] : [];
  });
  const sources = citedOnly(text, retrieved);
  const heading = [...text.matchAll(REFERENCE_HEADING)].at(-1);
  if (!heading) return { text, sources };
  const body = text.slice(0, heading.index);
  // A heading inside a code example is answer content, even if it looks like a bibliography.
  if ((body.match(/^\s*(?:```|~~~)/gm) || []).length % 2) return { text, sources };
  const items = text.slice(heading.index + heading[0].length).trim().split(/\r?\n/).filter((line) => line.trim());
  const references = items.map((line) => {
    const match = REFERENCE_ITEM.exec(line.trim());
    if (!match) return null;
    const [, number, label] = match;
    const rawUrl = URL_IN_REFERENCE.exec(label)?.[0];
    const url = rawUrl ? sourceUrl(rawUrl.replace(/[).,]+$/, '')) : null;
    return { number: Number(number), title: label, url };
  });
  if (!references.length || references.some((reference) => !reference)) return { text, sources };
  if (sources.length) {
    const redundant = references.every((reference) => sources.some((source) =>
      source.number === reference.number && (!reference.url || source.url === reference.url)
    ));
    return { text: redundant ? body.trimEnd() : text, sources };
  }
  // Only recover explicit links supplied in the old answer. Keep their printed numbers.
  if (!references.every((reference) => reference.url) ||
      new Set(references.map((reference) => reference.number)).size !== references.length) return { text, sources };
  return {
    text: body.trimEnd(),
    sources: references.map(({ number, url }) => ({ number, url })),
  };
}

export function rehypeCitations(numbers) {
  function visit(node) {
    if (!node.children || ['a', 'code', 'pre', 'button'].includes(node.tagName)) return;
    node.children = node.children.flatMap((child) => {
      if (child.type !== 'text') {
        visit(child);
        return child;
      }
      const parts = [];
      let start = 0;
      for (const match of child.value.matchAll(/\[(\d+)\]/g)) {
        const number = Number(match[1]);
        if (!numbers.has(number)) continue;
        parts.push(
          { type: 'text', value: child.value.slice(start, match.index) },
          {
            type: 'element', tagName: 'button',
            properties: { type: 'button', dataCitation: number },
            children: [{ type: 'text', value: match[0] }],
          },
        );
        start = match.index + match[0].length;
      }
      if (!parts.length) return child;
      parts.push({ type: 'text', value: child.value.slice(start) });
      return parts;
    });
  }
  return visit;
}
