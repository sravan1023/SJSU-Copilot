/**
 * Notes as files: Markdown, or a PDF made in the browser by the Typst worker
 * the resume page uses.
 *
 * A note reaches the PDF template as JSON data (`blocksToNodes`), never as
 * Typst markup, and the template only ever prints the strings in it. So
 * nothing a person writes in a note can run in the compiler.
 *
 * Heavy pieces (BlockNote's parser, the compiler) load on the first export.
 */

const SAFE_LINK = /^(https?:|mailto:)/i;
const LIST_STYLES = {
  bulletListItem: 'bullet',
  toggleListItem: 'bullet',
  numberedListItem: 'number',
  checkListItem: 'check',
};

function run(text, styles = {}, link = '') {
  return {
    text: text || '',
    bold: Boolean(styles.bold),
    italic: Boolean(styles.italic),
    underline: Boolean(styles.underline),
    strike: Boolean(styles.strike),
    code: Boolean(styles.code),
    link,
  };
}

/** A block's inline content as styled runs. Links keep http(s) and mailto only. */
function runs(content) {
  if (!Array.isArray(content)) return [];
  const out = [];
  for (const item of content) {
    if (item?.type === 'text') out.push(run(item.text, item.styles));
    else if (item?.type === 'link') {
      const href = SAFE_LINK.test(item.href || '') ? item.href : '';
      for (const part of item.content || []) out.push(run(part.text, part.styles, href));
    }
  }
  return out.filter((part) => part.text);
}

function table(content) {
  const rows = (content?.rows || []).map((row) =>
    (row.cells || []).map((cell) => runs(Array.isArray(cell) ? cell : cell?.content)));
  const columns = Math.max(0, ...rows.map((row) => row.length));
  if (!columns) return null;
  return {
    kind: 'table',
    columns,
    header: content.headerRows ? 1 : 0,
    rows: rows.map((row) => [...row, ...Array(columns - row.length).fill([])]),
  };
}

function node(block) {
  switch (block.type) {
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(block.props?.level) || 1));
      return { kind: 'heading', level, runs: runs(block.content) };
    }
    case 'quote':
      return { kind: 'quote', runs: runs(block.content) };
    case 'codeBlock':
      return {
        kind: 'code',
        text: (block.content || []).map((part) => part.text || '').join(''),
      };
    case 'table':
      return table(block.content);
    default: {
      // Paragraphs, and any other block with text. Images and files have
      // none and are left out.
      const parts = runs(block.content);
      return parts.length ? { kind: 'paragraph', runs: parts } : null;
    }
  }
}

/**
 * BlockNote blocks as the PDF template's nodes. Neighbouring list items of one
 * style become one list; nested blocks stay with their item, or are indented
 * under a block that isn't one.
 */
export function blocksToNodes(blocks = []) {
  const nodes = [];
  for (const block of blocks || []) {
    const style = LIST_STYLES[block.type];
    if (style) {
      const item = {
        runs: runs(block.content),
        checked: Boolean(block.props?.checked),
        children: blocksToNodes(block.children),
      };
      const last = nodes.at(-1);
      if (last?.kind === 'list' && last.style === style) last.items.push(item);
      else nodes.push({ kind: 'list', style, start: Number(block.props?.start) || 1, items: [item] });
      continue;
    }
    const own = node(block);
    if (own) nodes.push(own);
    if (block.children?.length) nodes.push({ kind: 'indent', children: blocksToNodes(block.children) });
  }
  return nodes;
}

/** A safe file name from a note title. */
export function fileName(title, fallback = 'note') {
  const name = Array.from((title || '').replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, 80).join('').replace(/[. ]+$/, '');
  return name || fallback;
}

/** The note as one Markdown file, its title as the first heading. */
export function markdownFile({ title, markdown }) {
  const body = (markdown || '').trim();
  return `# ${(title || 'Untitled').trim() || 'Untitled'}\n${body ? `\n${body}\n` : ''}`;
}

function formatDate(iso) {
  const time = Date.parse(iso || '');
  return Number.isFinite(time)
    ? new Date(time).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
    : '';
}

let parser = null;

/** Markdown as BlockNote blocks, with an editor that is never shown. */
async function parseMarkdown(markdown) {
  if (!(markdown || '').trim()) return [];
  parser ??= import('@blocknote/core').then(({ BlockNoteEditor }) => BlockNoteEditor.create());
  return (await parser).tryParseMarkdownToBlocks(markdown);
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportMarkdown(note) {
  download(new Blob([markdownFile(note)], { type: 'text/markdown;charset=utf-8' }), `${fileName(note.title)}.md`);
}

/**
 * One PDF of `notes`, each starting on a new page. A note gives `blocks` when
 * an editor has it open (exact and current), or else its `markdown`.
 */
export async function exportPdf(notes, title) {
  const data = {
    title: (title || '').trim() || 'Notes',
    notes: await Promise.all(notes.map(async (note) => ({
      title: (note.title || '').trim() || 'Untitled',
      folder: note.folder || '',
      updated: formatDate(note.updatedAt),
      nodes: blocksToNodes(note.blocks ?? await parseMarkdown(note.markdown)),
    }))),
  };
  const { compileTypstPdf } = await import('../typst/compilePdf');
  const pdf = await compileTypstPdf(data, 'note');
  download(new Blob([pdf], { type: 'application/pdf' }), `${fileName(title, 'notes')}.pdf`);
}
