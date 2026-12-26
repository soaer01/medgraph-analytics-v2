/* The graph engine.
 *
 * v1 asked a Python server for every neighbour lookup, and that server slept on
 * the free tier. v2 ships the whole graph as static files: small arrays are
 * fetched once, and the 4.5 MB adjacency list is read one byte range at a time,
 * straight from the CDN. Nothing here needs a server.
 */

import * as overlay from './overlay.js';
import { findMentions } from './match.js';

const BASE = import.meta.env.BASE_URL || '/';
const url = (f) => `${BASE}data/${f}`;

export const KIND = { COMPOUND: 0, DISEASE: 1, GENE: 2 };
export const KIND_NAME = ['Compound', 'Disease', 'Gene'];

let G = null;

export function graph() {
  if (!G) throw new Error('The graph has not finished loading.');
  return G;
}

/** Fetch every small artifact in parallel, then expose typed-array views over them. */
export async function loadGraph(onProgress = () => {}) {
  if (G) return G;
  const steps = ['meta.json', 'names.json', 'nodes.bin', 'adj_offsets.bin', 'predictions.bin', 'pairs.json'];
  let done = 0;
  const tick = (name) => { done += 1; onProgress(done / steps.length, name); };

  const get = async (file, as) => {
    const res = await fetch(url(file));
    if (!res.ok) throw new Error(`Could not load ${file} (${res.status}).`);
    const out = as === 'json' ? await res.json() : await res.arrayBuffer();
    tick(file);
    return out;
  };

  const t0 = performance.now();
  const [meta, names, nodesBuf, offsetsBuf, predsBuf, pairs] = await Promise.all([
    get('meta.json', 'json'), get('names.json', 'json'), get('nodes.bin'),
    get('adj_offsets.bin'), get('predictions.bin'), get('pairs.json', 'json'),
  ]);

  const n = meta.nodes;
  const f = (i) => i * 4 * n;
  G = {
    meta,
    n,
    ids: names.ids,
    names: names.names,
    lowerNames: names.names.map((s) => s.toLowerCase()),
    outDegree:    new Uint32Array(nodesBuf, f(0), n),
    inDegree:     new Uint32Array(nodesBuf, f(1), n),
    pagerank:     new Float32Array(nodesBuf, f(2), n),
    betweenness:  new Float32Array(nodesBuf, f(3), n),
    eigenvector:  new Float32Array(nodesBuf, f(4), n),
    clustering:   new Float32Array(nodesBuf, f(5), n),
    louvain:      new Uint32Array(nodesBuf, f(6), n),
    kind:         new Uint8Array(nodesBuf, f(7), n),
    offsets: new Uint32Array(offsetsBuf),
    predictions: new Uint16Array(predsBuf),
    compounds: pairs.compounds,
    diseases: pairs.diseases,
    diseaseSlot: new Map(pairs.diseases.map((d, i) => [d, i])),
    compoundSlot: new Map(pairs.compounds.map((c, i) => [c, i])),
    known: new Set(pairs.known),
    byId: new Map(names.ids.map((id, i) => [id, i])),
    metaedges: meta.metaedges,
    loadMs: 0,
    adjCache: new Map(),
    rangeSupported: null,
  };
  G.loadMs = Math.round(performance.now() - t0);
  // Anything added since the snapshot was built, layered on top.
  await overlay.loadOverlay(
    n,
    (id) => G.byId.get(id) ?? null,
    new Map(G.metaedges.map((m, i) => [m.code, i])),
  ).catch(() => {});
  return G;
}

export const node = (i) => {
  const g = graph();
  if (i >= g.n) return addedNodeRecord(i);
  return {
    index: i,
    id: g.ids[i],
    name: g.names[i],
    kind: KIND_NAME[g.kind[i]],
    kindId: g.kind[i],
    outDegree: g.outDegree[i],
    inDegree: g.inDegree[i],
    degree: g.outDegree[i] + g.inDegree[i],
    pagerank: g.pagerank[i],
    betweenness: g.betweenness[i],
    eigenvector: g.eigenvector[i],
    clustering: g.clustering[i],
    louvain: g.louvain[i],
    added: false,
  };
};

/** An entity added after the snapshot. It has no centrality, because the
 *  measures were computed once over the original graph and are not recomputed. */
function addedNodeRecord(i) {
  const rec = overlay.addedNode(i);
  if (!rec) return null;
  const degree = overlay.addedEdges(i).length;
  return {
    index: i, id: rec.id, name: rec.name, kind: rec.kind,
    kindId: KIND_NAME.indexOf(rec.kind),
    outDegree: degree, inDegree: 0, degree,
    pagerank: null, betweenness: null, eigenvector: null, clustering: null, louvain: null,
    added: true, source: rec.source, externalId: rec.externalId,
    fullName: rec.fullName ?? null, description: rec.description ?? null,
  };
}

/** Find an entity already in the snapshot by name, for matching incoming data. */
export function matchByName(name, kind) {
  const g = graph();
  const want = String(name ?? '').trim().toLowerCase();
  if (!want) return null;
  // Built once. A parcel calls this for every entity it carries, and a scan of
  // 22,634 names each time made fetching one record noticeably slow.
  if (!g.nameIndex) {
    g.nameIndex = new Map();
    for (let i = 0; i < g.n; i++) {
      const key = `${g.kind[i]}:${g.lowerNames[i]}`;
      if (!g.nameIndex.has(key)) g.nameIndex.set(key, { index: i, id: g.ids[i] });
    }
  }
  const kindId = KIND_NAME.indexOf(kind);
  if (kindId < 0) return null;
  return g.nameIndex.get(`${kindId}:${want}`) ?? null;
}

export const overlayCount = () => overlay.count();
export const overlayState = () => overlay.state;

export const nodeById = (id) => {
  const i = graph().byId.get(id) ?? overlay.state.byId.get(id);
  return i === undefined || i === null ? null : node(i);
};

/**
 * Edges touching one node.
 * Reads only that node's slice of adj.bin with a Range request. If the host
 * ignores Range (some dev servers do), fall back to the whole file once.
 */
export async function neighbours(i) {
  const g = graph();
  // An added entity has no slice in the snapshot's adjacency file.
  if (i >= g.n) return overlay.addedEdges(i);
  if (g.adjCache.has(i)) return g.adjCache.get(i).concat(overlay.addedEdges(i));

  const start = g.offsets[i] * 4;
  const end = g.offsets[i + 1] * 4;
  let packed;

  if (end === start) {
    packed = new Uint32Array(0);
  } else if (g.rangeSupported === false) {
    packed = (await wholeAdj()).subarray(g.offsets[i], g.offsets[i + 1]);
  } else {
    const res = await fetch(url('adj.bin'), { headers: { Range: `bytes=${start}-${end - 1}` } });
    if (res.status === 206) {
      g.rangeSupported = true;
      packed = new Uint32Array(await res.arrayBuffer());
    } else {
      g.rangeSupported = false;
      packed = (await wholeAdj()).subarray(g.offsets[i], g.offsets[i + 1]);
    }
  }

  const edges = Array.from(packed, (v) => ({
    other: v >>> 8,
    metaedge: (v >>> 1) & 0x7f,
    incoming: (v & 1) === 1,
    added: false,
  }));
  g.adjCache.set(i, edges);
  return edges.concat(overlay.addedEdges(i));
}

let wholeAdjPromise = null;
function wholeAdj() {
  const g = graph();
  wholeAdjPromise ??= fetch(url('adj.bin'))
    .then((r) => r.arrayBuffer())
    .then((b) => { g.adj = new Uint32Array(b); return g.adj; });
  return wholeAdjPromise;
}

/**
 * The neighbourhood around one node, for drawing.
 * Links between the neighbours themselves are included as well, because those
 * are what make the picture show structure instead of a bare star.
 */
export async function egoGraph(centre, { limit = 40, offset = 0, kinds = null } = {}) {
  const g = graph();
  let edges = await neighbours(centre);
  if (kinds) edges = edges.filter((e) => kinds.includes(g.kind[e.other]));
  // Rank by centrality, then show one page of it. A hub with 2,000 genes is
  // unreadable at once, but the ones past the first page are still reachable:
  // the caller steps `offset` through the ranking rather than losing them.
  const ranked = edges
    .slice()
    .sort((a, b) => (g.pagerank[b.other] - g.pagerank[a.other]));
  const start = Math.max(0, Math.min(offset, Math.max(0, ranked.length - 1)));
  const picked = ranked.slice(start, start + limit);

  const ids = new Set([centre, ...picked.map((e) => e.other)]);
  const drawn = picked.map((e) => ({
    source: e.incoming ? e.other : centre,
    target: e.incoming ? centre : e.other,
    metaedge: e.metaedge,
  }));

  return {
    nodes: [...ids].map(node).filter(Boolean),
    edges: drawn,
    centre,
    picked,
    ids,
    linksBetweenNeighbours: 0,
    offset: start,
    rank: { from: start + 1, to: start + picked.length },
    more: start + picked.length < edges.length,
    total: edges.length,
  };
}

/**
 * Links between the neighbours themselves, which are what make the picture show
 * structure rather than a bare star.
 *
 * Each one needs that neighbour's own slice of the adjacency file, so this is
 * kept apart from egoGraph: the view draws on one request and fills in once
 * these arrive, instead of waiting on forty round trips before showing anything.
 */
export async function egoLinks(ego, { budget = 24 } = {}) {
  const { centre, picked, ids } = ego;
  if (!picked?.length) return ego;

  const seen = new Set(ego.edges.map((l) => `${Math.min(l.source, l.target)}:${Math.max(l.source, l.target)}`));
  const extra = [];
  // Cached neighbours cost nothing; beyond those, only fetch a bounded number.
  const cheap = picked.filter((e) => graph().adjCache.has(e.other) || e.other >= graph().n);
  const rest = picked.filter((e) => !cheap.includes(e)).slice(0, budget);

  const lists = await Promise.all([...cheap, ...rest].map((e) =>
    neighbours(e.other).then((n) => [e.other, n]).catch(() => [e.other, []])));

  for (const [from, list] of lists) {
    for (const other of list) {
      if (!ids.has(other.other) || other.other === centre || other.other === from) continue;
      const key = `${Math.min(from, other.other)}:${Math.max(from, other.other)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      extra.push({
        source: other.incoming ? other.other : from,
        target: other.incoming ? from : other.other,
        metaedge: other.metaedge,
        cross: true,
      });
    }
  }

  return { ...ego, edges: [...ego.edges, ...extra], linksBetweenNeighbours: extra.length };
}

/**
 * A neighbourhood that reaches past the first ring: up to three hops out,
 * showing only the kinds asked for.
 *
 * Hop one is a page of the centre's neighbours ranked by centrality, exactly as
 * before, so paging still walks the whole first ring. Each further hop grows
 * from the most central entities of the ring before it, a few children each,
 * so a hub does not swamp the picture and a three-hop view stays readable.
 *
 * Filtering by kind keeps the path intact. Asking for diseases two hops from
 * a drug usually goes drug -> gene -> disease; the genes are walked through
 * but not drawn, and the disease is joined back to the drawn entity it came
 * from with an indirect line that names what it passed through.
 */
export async function hopGraph(centre, { hops = 1, kinds = null, limit = 35, offset = 0 } = {}) {
  const g = graph();
  const kindOf = (i) => (i < g.n ? g.kind[i] : KIND_NAME.indexOf(node(i)?.kind));
  const wanted = (i) => !kinds || kinds.includes(kindOf(i));
  const rankDesc = (a, b) => pagerankOf(b.other) - pagerankOf(a.other);

  const meta = new Map([[centre, { hop: 0, parent: null, via: null, metaedge: null, incoming: false }]]);
  const lists = new Map();
  const read = async (i) => { if (!lists.has(i)) lists.set(i, await neighbours(i)); return lists.get(i); };

  // Hop one: a page of the ranking. At one hop only wanted kinds are useful;
  // further out, every kind can be a step on the way to one that is wanted.
  const first = (await read(centre)).filter((e) => e.other !== centre);
  // Direct links of a wanted kind come first, so "diseases, two hops" still
  // opens with the diseases this entity touches itself.
  const firstPool = (hops === 1 ? first.filter((e) => wanted(e.other)) : first).slice()
    .sort((a, b) => (wanted(b.other) - wanted(a.other)) || rankDesc(a, b));
  const start = Math.max(0, Math.min(offset, Math.max(0, firstPool.length - 1)));
  const ring1 = firstPool.slice(start, start + limit);
  for (const e of ring1) meta.set(e.other, { hop: 1, parent: centre, metaedge: e.metaedge, incoming: e.incoming });

  // Further hops: grow from the most central entities of the previous ring.
  let ring = ring1.map((e) => e.other);
  const budget = { 2: Math.round(limit * 1.1), 3: Math.round(limit * 0.9) };
  for (let h = 2; h <= hops; h++) {
    const parents = ring.slice().sort((a, b) => pagerankOf(b) - pagerankOf(a)).slice(0, 12);
    const childLists = await Promise.all(parents.map((p) => read(p).catch(() => [])));
    const perParent = Math.max(2, Math.ceil(budget[h] / Math.max(1, parents.length)));
    const next = [];
    parents.forEach((p, k) => {
      const last = h === hops;
      const pool = childLists[k]
        .filter((e) => !meta.has(e.other) && (!last || wanted(e.other)))
        .sort((a, b) => (wanted(b.other) - wanted(a.other)) || rankDesc(a, b));
      for (const e of pool.slice(0, perParent)) {
        if (meta.has(e.other) || next.length >= budget[h]) continue;
        meta.set(e.other, { hop: h, parent: p, metaedge: e.metaedge, incoming: e.incoming });
        next.push(e.other);
      }
    });
    ring = next;
  }

  // Which entities are drawn, and for a hidden one, the drawn entity it hangs from.
  const shown = (i) => i === centre || wanted(i);
  const anchorOf = (i) => {
    const through = [];
    let p = meta.get(i).parent;
    while (p != null && !shown(p)) { through.push(p); p = meta.get(p).parent; }
    return { anchor: p, through };
  };

  const ids = [...meta.keys()].filter(shown);
  const visible = new Set(ids);
  const edges = [];
  const seen = new Set();
  const key = (a, b) => `${Math.min(a, b)}:${Math.max(a, b)}`;

  for (const i of ids) {
    if (i === centre) continue;
    const m = meta.get(i);
    if (shown(m.parent)) {
      seen.add(key(i, m.parent));
      edges.push({ source: m.incoming ? i : m.parent, target: m.incoming ? m.parent : i, metaedge: m.metaedge, hop: m.hop });
    } else {
      const { anchor, through } = anchorOf(i);
      if (anchor == null || seen.has(key(i, anchor))) continue;
      seen.add(key(i, anchor));
      edges.push({ source: anchor, target: i, metaedge: null, hop: m.hop, indirect: true, via: through.map((t) => node(t)?.name).filter(Boolean) });
    }
  }
  // Direct relationships among the drawn entities, from adjacency already read.
  // Only between neighbouring rings, and only the most central, or a three-hop
  // view becomes a hairball of six hundred lines that says nothing.
  const cross = [];
  for (const [from, list] of lists) {
    if (!visible.has(from)) continue;
    for (const e of list) {
      if (!visible.has(e.other) || e.other === from || seen.has(key(from, e.other))) continue;
      const hf = meta.get(from).hop, ho = meta.get(e.other).hop;
      if (Math.abs(hf - ho) > 1) continue;
      seen.add(key(from, e.other));
      cross.push({ source: e.incoming ? e.other : from, target: e.incoming ? from : e.other, metaedge: e.metaedge, hop: Math.max(hf, ho), cross: true,
        weight: pagerankOf(from) + pagerankOf(e.other) });
    }
  }
  cross.sort((a, b) => b.weight - a.weight);
  edges.push(...cross.slice(0, Math.round(ids.length * 1.2)));

  const perHop = [0, 0, 0, 0];
  for (const i of ids) perHop[meta.get(i).hop]++;
  const nodes = ids.map((i) => {
    const m = meta.get(i);
    return { ...node(i), hop: m.hop, parent: m.parent, ...(i !== centre && !shown(m.parent) ? { via: anchorOf(i).through.map((t) => node(t)?.name) } : {}) };
  }).filter((n) => n.name);

  return {
    nodes, edges, centre, hops, perHop,
    picked: ring1, ids: visible,
    linksBetweenNeighbours: edges.filter((e) => e.cross).length,
    offset: start,
    rank: { from: start + 1, to: start + ring1.length },
    more: start + ring1.length < firstPool.length,
    total: firstPool.length,
    // For hop one with a filter, the ranking was already filtered; further out
    // the first ring holds every kind, so say how many of it are drawn.
    firstRingShown: ring1.filter((e) => wanted(e.other)).length,
  };
}

/** What two nodes have in common. Used to explain a prediction. */
export async function sharedNeighbours(a, b, limit = 25) {
  const g = graph();
  const [ea, eb] = await Promise.all([neighbours(a), neighbours(b)]);
  const mapA = new Map(ea.map((e) => [e.other, e]));
  const shared = [];
  for (const e of eb) {
    const match = mapA.get(e.other);
    if (match) shared.push({ node: node(e.other), viaA: match.metaedge, viaB: e.metaedge });
  }
  shared.sort((x, y) => g.pagerank[y.node.index] - g.pagerank[x.node.index]);
  return { shared: shared.slice(0, limit), total: shared.length };
}

/* ---------- predictions ---------- */

export function probability(compound, disease) {
  const g = graph();
  const ci = g.compoundSlot.get(compound);
  const di = g.diseaseSlot.get(disease);
  if (ci === undefined || di === undefined) return null;
  return g.predictions[ci * g.diseases.length + di] / 65535;
}

export const isKnown = (compound, disease) => graph().known.has(`${compound}:${disease}`);

/**
 * Rank candidate pairs.
 * `only: 'new'` drops pairs the graph already records as treatments, which is
 * what makes the list a repurposing shortlist rather than a recall test.
 */
export function rankPairs({ only = 'new', compound = null, disease = null, limit = 50, offset = 0, minProbability = 0 } = {}) {
  const g = graph();
  const D = g.diseases.length;
  const floorRaw = Math.round(minProbability * 65535);
  let considered = 0;

  // Keeping a bounded best-of list rather than every candidate followed by a
  // sort: the full build allocated 211,869 objects and took ~440 ms, which the
  // dashboard paid on load and the filters paid on every change.
  // A page deep in the ranking still needs everything above it selected, so the
  // bounded list holds offset + limit and the page is cut from the end of it.
  // The whole selection is ~12 ms, so paying it again per page is cheap.
  const keep = Math.max(1, offset + limit);
  const batch = keep * 4;
  let best = [];
  let cut = -1;                       // nothing below this can reach the list

  const cRange = compound != null ? [g.compoundSlot.get(compound)] : null;
  const dSlots = disease != null ? [g.diseaseSlot.get(disease)] : null;
  const cCount = cRange ? cRange.length : g.compounds.length;

  const trim = () => {
    best.sort((a, b) => b.raw - a.raw);
    if (best.length > keep) best.length = keep;
    cut = best.length === keep ? best[keep - 1].raw : -1;
  };

  for (let ci2 = 0; ci2 < cCount; ci2++) {
    const ci = cRange ? cRange[ci2] : ci2;
    if (ci === undefined) continue;
    const c = g.compounds[ci];
    const base = ci * D;
    const dCount = dSlots ? dSlots.length : D;
    for (let k = 0; k < dCount; k++) {
      const di = dSlots ? dSlots[k] : k;
      if (di === undefined) continue;
      const raw = g.predictions[base + di];
      if (raw < floorRaw) continue;
      const d = g.diseases[di];
      const isKnownPair = g.known.has(`${c}:${d}`);
      if (only === 'new' && isKnownPair) continue;
      if (only === 'known' && !isKnownPair) continue;
      considered++;
      if (raw <= cut) continue;       // cannot displace anything already held
      best.push({ compound: c, disease: d, raw, known: isKnownPair });
      if (best.length >= batch) trim();
    }
  }
  trim();

  const page = best.slice(offset, offset + limit);

  return {
    considered,
    offset,
    from: page.length ? offset + 1 : 0,
    to: offset + page.length,
    more: offset + page.length < considered,
    rows: page.map((r) => ({
      compound: node(r.compound),
      disease: node(r.disease),
      probability: r.raw / 65535,
      known: r.known,
    })),
  };
}

/** Distribution of all scores, for the histogram on the predictions page. */
export function scoreHistogram(bins = 40) {
  const g = graph();
  const counts = new Array(bins).fill(0);
  for (let i = 0; i < g.predictions.length; i++) {
    const b = Math.min(bins - 1, Math.floor((g.predictions[i] / 65536) * bins));
    counts[b]++;
  }
  return counts;
}

/* ---------- search ---------- */

/** Substring search over 22,634 names. Exact, then prefix, then contained. */
export function search(query, { kinds = null, limit = 20 } = {}) {
  const g = graph();
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits = [];
  for (let i = 0; i < g.n; i++) {
    if (kinds && !kinds.includes(g.kind[i])) continue;
    const name = g.lowerNames[i];
    let rank;
    if (name === q) rank = 0;
    else if (name.startsWith(q)) rank = 1;
    else if (name.includes(q)) rank = 2;
    else if (g.ids[i].toLowerCase().includes(q)) rank = 3;
    else continue;
    hits.push({ i, rank, deg: g.outDegree[i] + g.inDegree[i] });
    if (hits.length > 4000) break;
  }
  for (const added of overlay.addedNodes()) {
    const kindId = KIND_NAME.indexOf(added.kind);
    if (kinds && !kinds.includes(kindId)) continue;
    const name = added.name.toLowerCase();
    const rank = name === q ? 0 : name.startsWith(q) ? 1 : name.includes(q) ? 2 : -1;
    if (rank >= 0) hits.push({ i: added.index, rank, deg: overlay.addedEdges(added.index).length });
  }
  hits.sort((a, b) => a.rank - b.rank || b.deg - a.deg);
  return hits.slice(0, limit).map((h) => node(h.i)).filter(Boolean);
}

/** Names found inside free text, used to pull graph facts into an answer. */
/**
 * One spelling for matching, applied to both sides of the comparison.
 *
 * The question used to be stripped of punctuation while the entity names were
 * not, so "how is crohn's disease treated?" became "crohn s disease" and never
 * met "crohn's disease". Anything with an apostrophe, a comma or a slash in its
 * name was invisible to the assistant, which then reported that the graph held
 * nothing on it.
 */
export const forMatching = (s) => ` ${s.toLowerCase().replace(/['\u2019]s\b/g, 's').replace(/[^a-z0-9+\-\s]/g, ' ').replace(/\s+/g, ' ').trim()} `;
// Possessives fold into the word ("alzheimer's" -> "alzheimers") so the way people
// usually type a disease name meets the way Hetionet stores it.

/**
 * Lookup tables built once per session: every compound and disease name, its
 * words, and every gene symbol. Rebuilt when entities are added to the graph.
 */
function nameIndex() {
  const g = graph();
  const added = overlay.addedNodes();
  if (g.nameIndex && g.nameIndex.added === added.length) return g.nameIndex;
  const exact = new Map();   // normalised full name -> indices
  const named = [];          // compounds, diseases and added entities, for prefix and fuzzy matching
  const symbols = new Map(); // gene symbol, lower case -> index
  const put = (key, i) => { if (!exact.has(key)) exact.set(key, []); exact.get(key).push(i); };
  for (let i = 0; i < g.n; i++) {
    const name = forMatching(g.lowerNames[i]).trim();
    if (g.kind[i] === KIND.GENE) { symbols.set(name, i); continue; }
    put(name, i); named.push({ i, name });
  }
  for (const a of added) {
    const name = forMatching(a.name).trim();
    if (a.kind === 'Gene') symbols.set(name, a.index); else { put(name, a.index); named.push({ i: a.index, name }); }
  }
  g.nameIndex = { exact, named, symbols, added: added.length };
  return g.nameIndex;
}

const pagerankOf = (i) => (i < graph().n ? graph().pagerank[i] : 0);

/**
 * Entities named in free text, each with how it was recognised.
 *
 * The first version only found a name spelled exactly as Hetionet spells it,
 * left out every gene, and ignored entities added through the intake page, so
 * "docetaxcel", "TP53" and "type 2 diabetes" all came back empty and the
 * assistant reported that the graph knew nothing about them. Matching now runs
 * in four passes, cheapest first: exact names, gene symbols, a name the text
 * starts (type 2 diabetes for type 2 diabetes mellitus), and a near spelling.
 * A correction is reported in `matchedAs` so the answer can say how it read
 * the question rather than silently answering a different one.
 */
export function mentionedNodes(text, { limit = 12 } = {}) {
  const found = findMentions(text, nameIndex(), forMatching);
  return [...found.entries()]
    .sort((a, b) => pagerankOf(b[0]) - pagerankOf(a[0]))
    .slice(0, limit)
    .map(([i, m]) => ({ ...node(i), how: m.how, matchedAs: m.matchedAs }))
    .filter((n) => n.name);
}

export const topBy = (metric, { kinds = null, limit = 20 } = {}) => {
  const g = graph();
  const values = g[metric];
  if (!values) return [];
  const idx = [];
  for (let i = 0; i < g.n; i++) if (!kinds || kinds.includes(g.kind[i])) idx.push(i);
  idx.sort((a, b) => values[b] - values[a]);
  return idx.slice(0, limit).map((i) => ({ ...node(i), value: values[i] }));
};

export const metaedgeLabel = (id) => {
  const m = graph().metaedges[id];
  return m ? `${m.from} ${m.label} ${m.to}` : 'related to';
};

/** True once the overlay has anything in it, for marking the interface. */
export const hasAdditions = () => overlay.count().nodes > 0;
export const metaedgeCode = (id) => graph().metaedges[id]?.code ?? '?';

/* ---------- explaining a score ---------- */

const FEATURE_LABEL = {
  compound_out_degree: 'Compound edges out', compound_in_degree: 'Compound edges in',
  disease_out_degree: 'Disease edges out', disease_in_degree: 'Disease edges in',
  compound_pagerank: 'Compound PageRank', disease_pagerank: 'Disease PageRank',
  compound_betweenness: 'Compound betweenness', disease_betweenness: 'Disease betweenness',
  compound_eigenvector: 'Compound eigenvector', disease_eigenvector: 'Disease eigenvector',
  compound_clustering: 'Compound clustering', disease_clustering: 'Disease clustering',
  same_louvain_community: 'Same community',
};

const percentileCache = new Map();

/** Sorted values for one measure across one kind of node, kept for repeat lookups. */
function sorted(metric, kindId) {
  const key = `${metric}:${kindId}`;
  if (!percentileCache.has(key)) {
    const g = graph();
    const list = (kindId === KIND.COMPOUND ? g.compounds : g.diseases).map((i) => g[metric][i]);
    list.sort((a, b) => a - b);
    percentileCache.set(key, list);
  }
  return percentileCache.get(key);
}

/** Where a value sits among its own kind, 0 to 1. */
export function percentile(value, metric, kindId) {
  const list = sorted(metric, kindId);
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return list.length ? lo / list.length : 0;
}

/**
 * What the model was looking at for one pair.
 *
 * The forest cannot be asked why directly, so this shows the inputs it weighs
 * most and how unusual each one is for that kind of node. A pair that scores
 * highly on nothing but centrality is a pair to be sceptical about.
 */
export function explainPair(compoundIndex, diseaseIndex) {
  const g = graph();
  const importances = g.meta.model.importances;
  const rows = [];

  for (const { feature, importance } of importances) {
    if (feature === 'same_louvain_community') {
      const same = g.louvain[compoundIndex] === g.louvain[diseaseIndex];
      rows.push({
        feature, label: FEATURE_LABEL[feature], importance,
        value: same ? 1 : 0, display: same ? 'Yes' : 'No', percentile: same ? 1 : 0, flag: null,
      });
      continue;
    }
    const isCompound = feature.startsWith('compound');
    const index = isCompound ? compoundIndex : diseaseIndex;
    const kindId = isCompound ? KIND.COMPOUND : KIND.DISEASE;
    const metric = feature.replace(/^(compound|disease)_/, '');
    const value = metric === 'out_degree' ? g.outDegree[index]
      : metric === 'in_degree' ? g.inDegree[index]
      : g[metric][index];
    const p = percentile(value, metric === 'out_degree' ? 'outDegree' : metric === 'in_degree' ? 'inDegree' : metric, kindId);
    rows.push({
      feature, label: FEATURE_LABEL[feature] ?? feature, importance, value,
      display: Number.isInteger(value) ? value.toLocaleString() : value.toPrecision(3),
      percentile: p,
      // A top-decile input on a popularity measure is why famous names float up.
      flag: p > 0.9 && /pagerank|degree|betweenness|eigenvector/.test(metric) ? 'popular' : null,
    });
  }
  return rows;
}
