/**
 * Project Notebook RAG-lite (Task 1/4).
 *
 * Best-RAG ideas reused from the existing codebase, adapted for personal notes:
 * - backend/kb/chunker.py: TARGET_CHARS=900, OVERLAP_CHARS=120, sentence/paragraph
 *   boundaries, never mid-word. Notes are small, so we chunk the same way.
 * - backend/services/kb_retrieval.fts_query: tokenise to words, drop `or/and/not`
 *   operators, de-dupe. Same tokeniser here so scoring agrees with the KB path.
 * - backend/services/web_search.prepare_rag_query: conversational + meta gates.
 *   "thanks" / "make that shorter" must not retrieve notebook either.
 * - backend/services/token_budget.fit_prompt: memory (notes) is smallest and most
 *   user-visible, trimmed last — so we cap notes to leave room for edge memory.
 *
 * Privacy (career-ops DATA_CONTRACT mapping):
 * - projects.description is User Layer: never auto-updated, only read.
 * - This module is client-side only. No embeddings, no server writes, no
 *   cross-user leakage. Guests have no projects, so they get ''.
 *
 * Task 2 will promote this to cited context (notes:// source in RightPanel).
 * Task 3 will add heading-aware markdown chunking parity.
 * Task 4 will add per-user pgvector hybrid (only if GOOGLE_EMBEDDING_KEY + migration).
 */

const TARGET_CHARS = 900;
const OVERLAP_CHARS = 120;
const MAX_NOTES_CHARS = 3000; // leaves room inside MAX_MEMORY_PROMPT_CHARS=4000
const MAX_CHUNKS = 4;

// Same operator set as kb_retrieval.fts_query — these are query syntax, not terms.
const TSQUERY_OPERATORS = new Set(['or', 'and', 'not']);

// Common English words carry no retrieval signal. Without this, "the" appears
// in nearly every note and every note looks relevant, filling the whole budget.
const STOPWORDS = new Set([
  'a', 'about', 'after', 'again', 'all', 'also', 'an', 'and', 'another', 'any',
  'are', 'as', 'at', 'back', 'be', 'because', 'been', 'before', 'being',
  'between', 'both', 'but', 'by', 'can', 'could', 'did', 'do', 'does', 'doing',
  'done', 'during', 'each', 'either', 'every', 'few', 'for', 'from', 'get',
  'got', 'had', 'has', 'have', 'he', 'her', 'here', 'hers', 'him', 'his',
  'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'just', 'least', 'less',
  'like', 'made', 'make', 'many', 'may', 'me', 'might', 'more', 'most', 'much',
  'must', 'my', 'neither', 'new', 'next', 'no', 'nor', 'not', 'now', 'of',
  'off', 'old', 'on', 'once', 'one', 'only', 'or', 'other', 'our', 'ours',
  'out', 'over', 'own', 'per', 'same', 'several', 'shall', 'she', 'should',
  'so', 'some', 'such', 'than', 'that', 'the', 'their', 'them', 'then',
  'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too', 'two',
  'under', 'up', 'upon', 'us', 'use', 'used', 'using', 'very', 'via', 'was',
  'we', 'were', 'what', 'when', 'where', 'which', 'who', 'whom', 'whose',
  'why', 'will', 'with', 'within', 'without', 'would', 'yet', 'you', 'your',
]);

const WORD_RE = /[A-Za-z0-9']+/g;

// Same conversational gate as web_search._CONVERSATIONAL_RE (short ack only).
const CONVERSATIONAL_RE =
  /^(hi+|hello+|hey+|yo|sup|thanks?|thank\s*you|thx|ty|ok(?:ay)?|cool|nice|great|awesome|yes|yep|yeah|no|nope|nah|sure|got\s*it|understood|please|sorry|bye|goodbye)[\s!.?,]*$/i;

// Same meta-operation gate shape as web_search: operation + target, or standalone.
const META_OPERATION_RE =
  /\b(rewrite|rephrase|reword|reformat|shorten|lengthen|expand|simplify|clarify|condense|elaborate|summar(?:ise|ize|y)|recap|translate|repeat|bullet|bullets|table|shorter|longer|simpler|concise|verbose)\b/i;
const META_TARGET_RE =
  /\b(that|this|it|above|again|your\s+(?:answer|response|reply)|the\s+(?:answer|response|reply)|(?:everything|all|what)\s+(?:we|you|i)\s+(?:discussed|said|talked\s+about|covered|went\s+over)|(?:our|the|this)\s+(?:conversation|chat|discussion|thread)|so\s+far)\b/i;
const META_STANDALONE_RE =
  /^(tl;?dr|shorter|longer|simpler|briefer|bullet\s*points?|in\s*bullets|as\s*a\s*list|in\s*a\s*table|again|continue|go\s*on)[\s!.?,]*$/i;

function isConversational(text) {
  return CONVERSATIONAL_RE.test((text || '').trim());
}

function isMetaRequest(text) {
  const stripped = (text || '').trim();
  if (!stripped) return false;
  if (META_STANDALONE_RE.test(stripped)) return true;
  if (stripped.split(/\s+/).length > 12) return false;
  return META_OPERATION_RE.test(stripped) && META_TARGET_RE.test(stripped);
}

export function tokenize(text) {
  const seen = [];
  const found = new Set();
  const words = ((text || '').toLowerCase().match(WORD_RE) || [])
    // "advisor's" and "advisor" should score as the same term.
    .map((w) => w.replace(/'s$/, '').replace(/'+$/, ''))
    .filter(
      (w) =>
        w.length > 2 &&
        !TSQUERY_OPERATORS.has(w) &&
        !STOPWORDS.has(w)
    );
  for (const w of words) {
    if (!found.has(w)) {
      found.add(w);
      seen.push(w);
    }
  }
  return seen;
}

function splitLong(text) {
  if (text.length <= TARGET_CHARS) return [text];
  const pieces = [];
  for (const para of text.split(/\n\n+/)) {
    const p = para.trim();
    if (!p) continue;
    if (p.length <= TARGET_CHARS) {
      pieces.push(p);
      continue;
    }
    // Sentence, then word fallback — same priority as kb/chunker._split_long.
    const sentences = p.split(/(?<=[.!?])\s+/);
    let current = '';
    for (const s of sentences) {
      if (!s) continue;
      if ((current + ' ' + s).trim().length <= TARGET_CHARS) {
        current = `${current} ${s}`.trim();
        continue;
      }
      if (current) pieces.push(current);
      if (s.length <= TARGET_CHARS) {
        current = s;
      } else {
        const words = s.split(' ');
        current = '';
        for (const w of words) {
          if ((current + ' ' + w).trim().length > TARGET_CHARS) {
            if (current) pieces.push(current);
            current = w;
          } else {
            current = `${current} ${w}`.trim();
          }
        }
      }
    }
    if (current) pieces.push(current);
  }
  return pieces.length ? pieces : [text];
}

function tailOverlap(text) {
  if (text.length <= OVERLAP_CHARS) return text;
  const tail = text.slice(-OVERLAP_CHARS);
  const idx = tail.search(/(?<=[.!?])\s+/);
  return (idx >= 0 ? tail.slice(idx).trim() : tail.trim()) || tail.trim();
}

/** Chunk notebook text the way kb/chunker.chunk_text does: pack to ~900 chars. */
export function chunkNotebook(text) {
  const cleaned = (text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return [];
  const chunks = [];
  let carry = '';
  for (const piece of splitLong(cleaned)) {
    const body = carry ? `${carry} ${piece}`.trim() : piece;
    if (!body.trim()) continue;
    chunks.push({ index: chunks.length, content: body });
    carry = tailOverlap(body);
  }
  return chunks;
}

function scoreChunk(chunkTerms, queryTerms) {
  const set = new Set(chunkTerms);
  let distinct = 0;
  for (const t of queryTerms) if (set.has(t)) distinct += 1;
  return distinct;
}

/**
 * Select notebook slices relevant to the question, within a char budget.
 * Returns '' when nothing should be injected (no notes, greeting, meta-op,
 * or no keyword overlap) so the caller falls back to today's behaviour.
 */
export function selectNotebookContext(question, notesText, maxChars = MAX_NOTES_CHARS) {
  const notes = (notesText || '').trim();
  const q = (question || '').trim();
  if (!notes || !q) return { text: '', chunksUsed: 0, matched: false };
  if (isConversational(q) || isMetaRequest(q)) return { text: '', chunksUsed: 0, matched: false };

  const queryTerms = tokenize(q);
  if (!queryTerms.length) return { text: '', chunksUsed: 0, matched: false };
  const minScore = queryTerms.length >= 2 ? 2 : 1;

  const chunks = chunkNotebook(notes);
  if (!chunks.length) return { text: '', chunksUsed: 0, matched: false };

  const scored = chunks.map((c) => ({
    ...c,
    terms: tokenize(c.content),
    score: 0,
  }));
  for (const c of scored) c.score = scoreChunk(c.terms, queryTerms);

  const matched = scored.filter((c) => c.score >= minScore).sort((a, b) => b.score - a.score || a.index - b.index);
  // Conservative like kb_retrieval.sufficient(): one weak hit is often coincidence.
  // A two-term question must share two distinct terms, not just "hours" or "demo".
  if (matched.length === 0) return { text: '', chunksUsed: 0, matched: false };

  const picked = matched.slice(0, MAX_CHUNKS).sort((a, b) => a.index - b.index);
  const SEP = '\n\n---\n\n';
  let total = 0;
  const bodies = [];
  for (const c of picked) {
    const sepLen = bodies.length ? SEP.length : 0;
    const remaining = maxChars - total - sepLen;
    if (remaining <= 0) break;
    let body = c.content;
    if (body.length > remaining) {
      const cut = body.slice(0, Math.max(0, remaining - 3));
      const lastSpace = cut.lastIndexOf(' ');
      body = (lastSpace > 0 ? cut.slice(0, lastSpace) : cut) + '...';
    }
    bodies.push(body);
    total += sepLen + body.length;
    if (total >= maxChars) break;
  }
  if (!bodies.length) return { text: '', chunksUsed: 0, matched: false };
  return { text: bodies.join(SEP), chunksUsed: bodies.length, matched: true };
}

/** Wrap selected slices as a notes_context block with provenance (no fake citations). */
export function buildNotebookMemoryBlock(
  projectName,
  notebookText,
  kind = 'Project notebook',
  attribution = 'from your project notes'
) {
  if (!notebookText) return '';
  const label = projectName ? `${kind} (${projectName})` : kind;
  return (
    `${label} — the student's own notes, use only if relevant. ` +
    `Say "${attribution}" when you use it, never invent entries.\n` +
    `${notebookText}`
  );
}

export const __internal = { isConversational, isMetaRequest, MAX_NOTES_CHARS, MAX_CHUNKS };

/** Total budget shared by all notebooks on one turn (notes_context channel). */
export const NOTEBOOK_RAG_BUDGET = MAX_NOTES_CHARS;
