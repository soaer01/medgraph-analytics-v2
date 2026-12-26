/* Retrieval.
 *
 * Two kinds of evidence go to the model: passages from documents the visitor
 * uploaded, and facts read straight out of the knowledge graph. Both are
 * labelled so every sentence in the answer can point at what it came from.
 */

import { embed } from './api.js';
import { allChunks, putChunks, putDocument } from './store.js';
import {
  graph, node, neighbours, mentionedNodes, metaedgeLabel,
  probability, isKnown, rankPairs, sharedNeighbours, hopGraph, KIND, KIND_NAME,
} from './graph.js';

export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const CHUNK = 1100;   // characters; roughly 250 tokens, small enough to cite precisely
const OVERLAP = 150;
const BATCH = 32;

/* ---------- reading files ---------- */

export async function readFile(file) {
  const name = file.name.toLowerCase();
  if (file.size > MAX_FILE_BYTES) throw new Error('That file is larger than 8 MB.');
  if (name.endsWith('.pdf')) return readPdf(file);
  if (/\.(txt|md|markdown|csv|tsv|json|rtf)$/.test(name)) return file.text();
  throw new Error('Supported files are PDF, TXT, Markdown, CSV and JSON.');
}

async function readPdf(file) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const content = await (await doc.getPage(p)).getTextContent();
    pages.push(`[page ${p}]\n` + content.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim());
  }
  return pages.join('\n\n');
}

/* ---------- chunking ---------- */

export function chunk(text) {
  const clean = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim();
  const paragraphs = clean.split(/\n{2,}/).filter((p) => p.trim().length > 1);
  const out = [];
  let buffer = '';
  const flush = () => {
    const t = buffer.trim();
    if (t.length > 40) out.push(t);
    buffer = '';
  };
  for (const p of paragraphs) {
    if (buffer.length + p.length > CHUNK && buffer) {
      flush();
      const tail = out.at(-1)?.slice(-OVERLAP) ?? '';
      buffer = tail ? `${tail} ` : '';
    }
    if (p.length > CHUNK * 1.6) {
      // One very long block: split on sentences rather than mid-word.
      for (const s of p.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) ?? [p]) {
        if (buffer.length + s.length > CHUNK) flush();
        buffer += s;
      }
    } else {
      buffer += (buffer ? '\n\n' : '') + p;
    }
  }
  flush();
  return out;
}

/* ---------- indexing ---------- */

/** Read, split and embed one file, saving it to this browser. */
export async function indexFile(file, onProgress = () => {}) {
  onProgress({ stage: 'reading' });
  const text = await readFile(file);
  const pieces = chunk(text);
  if (!pieces.length) throw new Error('No readable text was found in that file.');

  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const vectors = [];
  for (let i = 0; i < pieces.length; i += BATCH) {
    onProgress({ stage: 'embedding', done: i, total: pieces.length });
    vectors.push(...await embed(pieces.slice(i, i + BATCH), 'passage'));
  }

  const chunks = pieces.map((t, i) => ({
    id: `${id}:${i}`, doc: id, ordinal: i, text: t,
    vector: Float32Array.from(vectors[i]),
    page: (t.match(/\[page (\d+)\]/) ?? [])[1] ?? null,
  }));
  await putChunks(chunks);
  const doc = {
    id, name: file.name, size: file.size, chunks: chunks.length,
    characters: text.length, added: Date.now(),
    dims: chunks[0].vector.length,
  };
  await putDocument(doc);
  onProgress({ stage: 'done', total: pieces.length });
  return doc;
}

/* ---------- retrieval ---------- */

const dot = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/** Passages closest to the question. Vectors are unit length, so a dot product is the cosine. */
export async function retrievePassages(question, k = 5) {
  const chunks = await allChunks();
  if (!chunks.length) return [];
  const [q] = await embed([question], 'query');
  const query = Float32Array.from(q);
  const scored = chunks
    .filter((c) => c.vector?.length === query.length)
    .map((c) => ({ chunk: c, score: dot(query, c.vector) }));
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k);
}

/** Facts about anything the question names, read from the graph. */
export async function retrieveGraphFacts(question, k = 6, { hits: given = null, sayWhenEmpty = true } = {}) {
  const g = graph();
  const hits = given ?? mentionedNodes(question, { limit: 4 });
  const facts = [];

  // Every named entity's edges are read at once rather than one after another.
  const edgeLists = await Promise.all(hits.map((n) => neighbours(n.index)));

  for (const [h, n] of hits.entries()) {
    const edges = edgeLists[h];
    const byKind = { Compound: [], Disease: [], Gene: [] };
    for (const e of edges.slice(0, 4000)) byKind[e.other < g.n ? KIND_NAME[g.kind[e.other]] : (node(e.other)?.kind ?? 'Gene')]?.push(e);
    const byRelation = new Map();
    for (const e of edges) { const l = metaedgeLabel(e.metaedge); byRelation.set(l, (byRelation.get(l) ?? 0) + 1); }
    const relations = [...byRelation.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([l, c]) => `${c} ${l}`).join('; ');
    const headline = [
      (n.how === 'spelling' || n.how === 'start') && `The question's "${n.matchedAs}" was read as ${n.name}, the closest name in the graph`,
      `${n.name} (${n.id}) is a ${n.kind.toLowerCase()} with ${(n.degree ?? edges.length).toLocaleString()} edges${n.index >= g.n ? ', added to the graph from an outside source' : ' in Hetionet'}`,
      n.index < g.n && `PageRank ${n.pagerank.toFixed(3)}, in community ${n.louvain}`,
      relations && `Its relationships by type: ${relations}`,
    ].filter(Boolean).join('. ');

    const sample = (list, label) => {
      if (!list.length) return null;
      const names = list
        .slice()
        .sort((a, b) => (g.pagerank[b.other] ?? 0) - (g.pagerank[a.other] ?? 0))
        .slice(0, 8)
        .map((e) => `${g.names[e.other] ?? node(e.other)?.name} (${metaedgeLabel(e.metaedge)})`);
      return `${list.length} ${label} links, strongest: ${names.join(', ')}`;
    };

    facts.push({
      title: `${n.name} in the graph`,
      text: [headline, sample(byKind.Gene, 'gene'), sample(byKind.Disease, 'disease'), sample(byKind.Compound, 'compound')]
        .filter(Boolean).join('. ') + '.',
      node: n,
    });

    // If the question names a drug or a disease, add the model's ranking for it.
    if (n.kindId === KIND.COMPOUND || n.kindId === KIND.DISEASE) {
      const key = n.kindId === KIND.COMPOUND ? { compound: n.index } : { disease: n.index };
      const { rows } = rankPairs({ ...key, only: 'new', limit: 5 });
      if (rows.length) {
        facts.push({
          title: `Model ranking for ${n.name}`,
          text: `Highest-scoring pairs not already recorded as treatments: ` +
            rows.map((r) => `${r.compound.name} with ${r.disease.name}, score ${r.probability.toFixed(3)}`).join('; ') +
            `. Scores come from a Random Forest over graph structure only and are a ranking, not evidence of effect.`,
          node: n,
        });
      }
    }
  }

  // A named compound and a named disease together: answer the pair directly.
  const compound = hits.find((h) => h.kindId === KIND.COMPOUND);
  const disease = hits.find((h) => h.kindId === KIND.DISEASE);
  if (compound && disease) {
    const p = probability(compound.index, disease.index);
    if (p != null) {
      facts.unshift({
        title: `${compound.name} and ${disease.name}`,
        text: `The model scores this pair ${p.toFixed(3)}. Hetionet ${isKnown(compound.index, disease.index) ? 'already records' : 'does not record'} a treats edge between them.`,
        node: compound,
      });
    }
  }
  if (!hits.length && sayWhenEmpty) {
    facts.push({
      title: 'No entity matched',
      text: `No compound, disease or gene named in the question was found among the graph's ${g.n.toLocaleString()} entities, `
        + `even allowing for small spelling mistakes. Hetionet (2017) covers 1,552 approved compounds, 137 diseases and 20,945 genes; `
        + `a drug missing here can be added from Open Targets on the Add to the graph page.`,
      node: null,
    });
  }
  return facts.slice(0, k);
}

/** Put both kinds of evidence into one labelled list for the model and the citations panel. */
export async function buildContext(question, { passages = 5, facts = 6 } = {}) {
  const hits = mentionedNodes(question, { limit: 4 });
  const [docs, graphFacts] = await Promise.all([
    retrievePassages(question, passages).catch(() => []),
    retrieveGraphFacts(question, facts, { hits }).catch(() => []),
  ]);
  return label({ docs, graphFacts, hits });
}

/** Number both kinds of evidence, continuing after any markers already used. */
function label({ docs, graphFacts, hits = [], after = { D: 0, G: 0 } }) {
  const context = [];
  const sources = [];
  docs.forEach(({ chunk: c, score }, i) => {
    const marker = `D${after.D + i + 1}`;
    context.push({ marker, source: `Document chunk ${c.ordinal + 1}${c.page ? `, page ${c.page}` : ''}`, text: c.text });
    sources.push({ marker, kind: 'document', doc: c.doc, score, text: c.text, ordinal: c.ordinal, page: c.page, id: c.id });
  });
  graphFacts.forEach((f, i) => {
    const marker = `G${after.G + i + 1}`;
    context.push({ marker, source: f.title, text: f.text });
    sources.push({ marker, kind: 'graph', title: f.title, text: f.text, node: f.node });
  });
  return { context, sources, hits };
}

/* ---------- the second pass ---------- */

const RELATIONAL = /\b(between|share[sd]?|common|connect(ed|s|ion)?|path|link(ed|s)?|relat(ed|ion|ionship)s?|compare|versus|vs\.?|similar|differ|both|hops?|indirect|neighbou?r(hood|s)?|network)\b/i;
const MISSING = /\b(not (found|covered|included|provided|present|mentioned)|no (information|evidence|data)|does not (cover|include|mention|say)|missing|unclear|cannot (tell|say|determine))\b/i;

/**
 * More evidence for a final answer, read in the light of the first draft, or
 * null when the first answer already had what it needed.
 *
 * The first call sees only what the question names. Its draft often names
 * more: the drugs in a ranking, a gene it leaned on, a disease it compared
 * with. Those, and how the named entities connect to each other, are what a
 * second call needs to answer properly, so they are fetched only when one of
 * these holds:
 *  - the draft names entities the evidence never mentioned;
 *  - the question asks how two or more things relate;
 *  - the question asks about a neighbourhood beyond direct links;
 *  - documents exist and the draft says the evidence was missing something.
 */
export async function refineContext(question, draft, first) {
  const known = new Set(first.hits.map((h) => h.index));
  // Entities the draft names that the evidence never mentioned are claims
  // without support; those are worth reading up. One already in the evidence
  // text (a disease in a ranking, say) is covered and does not count.
  const evidence = first.context.map((c) => c.text).join(' ').toLowerCase();
  const drafted = mentionedNodes(draft, { limit: 8 })
    .filter((n) => !known.has(n.index) && !evidence.includes(n.name.toLowerCase()))
    .slice(0, 3);
  const named = [...first.hits, ...drafted];
  const relational = RELATIONAL.test(question);
  const gaps = MISSING.test(draft);
  const used = {
    D: first.sources.filter((s) => s.kind === 'document').length,
    G: first.sources.filter((s) => s.kind === 'graph').length,
  };
  const reasons = [];
  const extra = [];

  if (drafted.length) {
    reasons.push(`the draft named ${drafted.map((n) => n.name).join(', ')}`);
    extra.push(...await retrieveGraphFacts(question, 3, { hits: drafted, sayWhenEmpty: false }).catch(() => []));
  }

  // How the named entities connect: shared neighbours and, for a drug and a
  // disease, the model's score for the pair.
  if ((relational || drafted.length) && named.length >= 2) {
    const pairs = [];
    for (let a = 0; a < named.length && pairs.length < 3; a++) {
      for (let b = a + 1; b < named.length && pairs.length < 3; b++) pairs.push([named[a], named[b]]);
    }
    const shared = await Promise.all(pairs.map(([a, b]) => sharedNeighbours(a.index, b.index, 10).catch(() => null)));
    pairs.forEach(([a, b], k) => {
      const s = shared[k];
      if (!s) return;
      const pair = a.kindId === KIND.COMPOUND && b.kindId === KIND.DISEASE ? [a, b]
        : b.kindId === KIND.COMPOUND && a.kindId === KIND.DISEASE ? [b, a] : null;
      const p = pair ? probability(pair[0].index, pair[1].index) : null;
      extra.push({
        title: `${a.name} and ${b.name}`,
        text: (s.total
          ? `${a.name} and ${b.name} share ${s.total.toLocaleString()} neighbours in the graph; the most central are `
            + s.shared.map((x) => `${x.node.name} (${x.node.kind.toLowerCase()})`).join(', ') + '.'
          : `${a.name} and ${b.name} share no direct neighbours in the graph.`)
          + (p != null ? ` The model scores ${pair[0].name} for ${pair[1].name} at ${p.toFixed(3)}; Hetionet ${isKnown(pair[0].index, pair[1].index) ? 'already records' : 'does not record'} a treats edge.` : ''),
        node: a,
      });
    });
    if (pairs.length) reasons.push('the question asks how they connect');
  }

  // Beyond direct links: what lies two hops out from the main entity.
  if (relational && first.hits.length) {
    const centre = first.hits[0];
    const d = await hopGraph(centre.index, { hops: 2, limit: 12 }).catch(() => null);
    if (d) {
      const outer = d.nodes.filter((n) => n.hop === 2);
      const byKind = (k) => outer.filter((n) => n.kind === k).slice(0, 6).map((n) => n.name);
      extra.push({
        title: `Two hops from ${centre.name}`,
        text: `A sample of what lies two hops from ${centre.name}, reached through its most central direct neighbours (not a complete list). `
          + [['Compound', 'compounds'], ['Disease', 'diseases'], ['Gene', 'genes']]
            .map(([k, l]) => byKind(k).length ? `Among them, ${l}: ${byKind(k).join(', ')}.` : '').filter(Boolean).join(' '),
        node: centre,
      });
      reasons.push('it asks past direct links');
    }
  }

  // Documents the first pass did not reach, searched with the draft's wording.
  let docs = [];
  if (gaps && used.D > 0) {
    const seen = new Set(first.sources.filter((s) => s.kind === 'document').map((s) => s.id));
    docs = (await retrievePassages(`${question}\n${draft.slice(0, 600)}`, 6).catch(() => []))
      .filter((d) => !seen.has(d.chunk.id)).slice(0, 3);
    if (docs.length) reasons.push('the draft found a gap the documents may fill');
  }

  if (!extra.length && !docs.length) return null;
  return { ...label({ docs, graphFacts: extra.slice(0, 5), after: used }), reasons };
}
