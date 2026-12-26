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
  probability, isKnown, rankPairs, KIND, KIND_NAME,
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
export async function retrieveGraphFacts(question, k = 6) {
  const g = graph();
  const hits = mentionedNodes(question, { limit: 4 });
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
  if (!hits.length) {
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
  const [docs, graphFacts] = await Promise.all([
    retrievePassages(question, passages).catch(() => []),
    retrieveGraphFacts(question, facts).catch(() => []),
  ]);

  const context = [];
  const sources = [];
  docs.forEach(({ chunk: c, score }, i) => {
    const marker = `D${i + 1}`;
    context.push({ marker, source: `Document chunk ${c.ordinal + 1}${c.page ? `, page ${c.page}` : ''}`, text: c.text });
    sources.push({ marker, kind: 'document', doc: c.doc, score, text: c.text, ordinal: c.ordinal, page: c.page });
  });
  graphFacts.forEach((f, i) => {
    const marker = `G${i + 1}`;
    context.push({ marker, source: f.title, text: f.text });
    sources.push({ marker, kind: 'graph', title: f.title, text: f.text, node: f.node });
  });
  return { context, sources };
}
