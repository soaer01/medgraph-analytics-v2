/* Where new entities and relationships come from.
 *
 * Open Targets publishes the same three kinds of entity this graph is built
 * from, and the relationships between them, under an open licence with no key.
 * Each fetch comes back as a parcel: the entities involved, the relationships,
 * and a note of which ends already exist in the snapshot. Nothing is written
 * until someone reads the parcel and decides to keep it.
 */

const API = 'https://api.platform.opentargets.org/api/v4/graphql';

const OPEN_TARGETS = {
  id: 'opentargets',
  name: 'Open Targets Platform',
  url: 'https://platform.opentargets.org',
  licence: 'CC0 1.0',
  note: 'Target–disease associations, drug mechanisms and indications, assembled from genetics, expression, pathways, drugs and literature.',
  kinds: ['Compound', 'Disease', 'Gene'],
  placeholder: 'A drug, a disease or a gene — try semaglutide, or long COVID',
};

/** Relationship codes the snapshot already uses, so added edges are not a separate species. */
const EDGE = {
  BINDS: 'CbG',      // compound binds gene
  TREATS: 'CtD',     // compound treats disease
  ASSOCIATES: 'DaG', // disease associates gene
  INTERACTS: 'GiG',  // gene interacts gene
};

async function gql(query, variables, signal) {
  let res;
  try {
    res = await fetch(API, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Could not reach Open Targets. Check the connection and try again.');
  }
  if (!res.ok) throw new Error(`Open Targets answered ${res.status}.`);
  const body = await res.json();
  if (body.errors?.length) throw new Error(body.errors[0].message.split('\n')[0]);
  return body.data;
}

/** Find something by name, across all three kinds at once. */
async function searchOpenTargets(text, signal) {
  if (!text.trim()) return [];
  const data = await gql(`
    query($q: String!) {
      search(queryString: $q, entityNames: ["drug", "disease", "target"], page: { index: 0, size: 18 }) {
        hits { id name entity description }
      }
    }`, { q: text.trim() }, signal);
  return (data.search?.hits ?? []).map((h) => ({
    id: h.id,
    name: h.name,
    kind: { drug: 'Compound', disease: 'Disease', target: 'Gene' }[h.entity] ?? h.entity,
    entity: h.entity,
    description: h.description ?? null,
  }));
}

const QUERIES = {
  drug: `query($id: String!) {
    drug(chemblId: $id) {
      id name drugType maximumClinicalStage description
      mechanismsOfAction { rows { actionType mechanismOfAction targets { id approvedSymbol } } }
      indications { rows { disease { id name } } }
    } }`,
  disease: `query($id: String!, $n: Int!) {
    disease(efoId: $id) {
      id name description
      associatedTargets(page: { index: 0, size: $n }) { count rows { score target { id approvedSymbol approvedName } } }
    } }`,
  target: `query($id: String!, $n: Int!) {
    target(ensemblId: $id) {
      id approvedSymbol approvedName functionDescriptions
      associatedDiseases(page: { index: 0, size: $n }) { count rows { score disease { id name } } }
      interactions(page: { index: 0, size: $n }) { count rows { score targetB { id approvedSymbol approvedName } } }
    } }`,
};

/**
 * Fetch one entity and everything it connects to.
 * `match` turns a name and kind into an existing index, or null.
 */
async function fetchOpenTargets({ id, entity }, { limit = 25, match, signal } = {}) {
  const data = await gql(QUERIES[entity], entity === 'drug' ? { id } : { id, n: limit }, signal);
  const root = data.drug ?? data.disease ?? data.target;
  if (!root) throw new Error('Open Targets has no record with that identifier.');

  const nodes = new Map();
  const edges = [];
  const parcelId = `${OPEN_TARGETS.id}:${id}`;

  const put = (externalId, name, kind, extra = {}) => {
    const key = `${OPEN_TARGETS.id}:${externalId}`;
    if (!nodes.has(key)) {
      const existing = match?.(name, kind) ?? null;
      nodes.set(key, {
        id: key, externalId, name, kind, source: OPEN_TARGETS.id, parcel: parcelId,
        existingIndex: existing?.index ?? null,
        existingId: existing?.id ?? null,
        ...extra,
      });
    }
    return nodes.get(key);
  };

  const link = (a, b, metaedge, score, via) => {
    // Point at the snapshot's own id where the entity is already known, so the
    // relationship lands on the existing node instead of a duplicate beside it.
    edges.push({
      source: a.existingId ?? a.id,
      target: b.existingId ?? b.id,
      metaedge, score: score ?? null, via, parcel: parcelId, source_db: OPEN_TARGETS.id,
    });
  };

  let title, subtitle, kind;

  if (entity === 'drug') {
    kind = 'Compound';
    title = root.name;
    subtitle = [root.drugType, stage(root.maximumClinicalStage)].filter(Boolean).join(', ');
    const self = put(root.id, root.name, 'Compound', { description: root.description });
    for (const row of root.mechanismsOfAction?.rows ?? []) {
      for (const t of row.targets ?? []) {
        link(self, put(t.id, t.approvedSymbol, 'Gene'), EDGE.BINDS, null,
          row.actionType ? row.actionType.toLowerCase() : row.mechanismOfAction);
      }
    }
    for (const row of root.indications?.rows ?? []) {
      if (row.disease) link(self, put(row.disease.id, row.disease.name, 'Disease'), EDGE.TREATS, null, 'indication');
    }
  } else if (entity === 'disease') {
    kind = 'Disease';
    title = root.name;
    subtitle = `${(root.associatedTargets?.count ?? 0).toLocaleString()} associated genes on record`;
    const self = put(root.id, root.name, 'Disease', { description: root.description });
    for (const row of root.associatedTargets?.rows ?? []) {
      link(put(row.target.id, row.target.approvedSymbol, 'Gene', { fullName: row.target.approvedName }),
        self, EDGE.ASSOCIATES, row.score, 'association');
    }
  } else {
    kind = 'Gene';
    title = root.approvedSymbol;
    subtitle = root.approvedName;
    const self = put(root.id, root.approvedSymbol, 'Gene', { fullName: root.approvedName });
    for (const row of root.associatedDiseases?.rows ?? []) {
      link(put(row.disease.id, row.disease.name, 'Disease'), self, EDGE.ASSOCIATES, row.score, 'association');
    }
    for (const row of root.interactions?.rows ?? []) {
      if (row.targetB) {
        link(self, put(row.targetB.id, row.targetB.approvedSymbol, 'Gene', { fullName: row.targetB.approvedName }),
          EDGE.INTERACTS, row.score, 'interaction');
      }
    }
  }

  const everything = [...nodes.values()];
  const seen = new Set();
  const unique = edges.filter((e) => {
    const k = `${e.source}|${e.metaedge}|${e.target}`;
    if (seen.has(k) || e.source === e.target) return false;
    seen.add(k);
    return true;
  });

  return {
    id: parcelId,
    title, subtitle, kind, entity,
    source: OPEN_TARGETS.id,
    externalUrl: `${OPEN_TARGETS.url}/${entity === 'target' ? 'target' : entity}/${id}`,
    nodes: everything,
    newNodes: everything.filter((n) => n.existingIndex === null),
    knownNodes: everything.filter((n) => n.existingIndex !== null),
    edges: unique,
  };
}

const stage = (s) => ({
  APPROVAL: 'approved', PHASE_III: 'phase III', PHASE_II: 'phase II',
  PHASE_I: 'phase I', PRECLINICAL: 'preclinical',
}[s] ?? (s ? s.toLowerCase().replace(/_/g, ' ') : null));

/* ------------------------------------------------------------------ STRING */

const STRING = {
  id: 'string',
  name: 'STRING',
  url: 'https://string-db.org',
  licence: 'CC BY 4.0',
  note: 'Protein–protein interactions, scored by the strength of the evidence behind them. Genes only, which is the graph\u2019s largest relationship type by far.',
  kinds: ['Gene'],
  placeholder: 'A gene or protein \u2014 try TP53, or APOE',
};

const STRING_API = 'https://string-db.org/api/json';
const HUMAN = 9606;

async function stringCall(path, params, signal) {
  const query = new URLSearchParams({ species: String(HUMAN), ...params });
  let res;
  try {
    res = await fetch(`${STRING_API}/${path}?${query}`, { signal });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Could not reach STRING. Check the connection and try again.');
  }
  if (!res.ok) throw new Error(`STRING answered ${res.status}.`);
  const body = await res.json();
  if (!Array.isArray(body)) throw new Error('STRING returned something unexpected.');
  return body;
}

async function searchString(text, signal) {
  if (!text.trim()) return [];
  const rows = await stringCall('get_string_ids', { identifiers: text.trim(), limit: '12', echo_query: '1' }, signal);
  const seen = new Set();
  return rows
    .filter((r) => r.preferredName && !seen.has(r.preferredName) && seen.add(r.preferredName))
    .map((r) => ({
      id: r.stringId,
      name: r.preferredName,
      kind: 'Gene',
      entity: 'protein',
      // The annotation is a paragraph; the first sentence is the useful part.
      description: (r.annotation ?? '').split('. ')[0] || null,
    }));
}

/**
 * A gene and the proteins it interacts with.
 * STRING scores every interaction 0 to 1; anything under 0.4 is noise, so the
 * request asks the server to leave it out rather than filtering afterwards.
 */
async function fetchString({ id, name }, { limit = 25, match, signal } = {}) {
  const rows = await stringCall('interaction_partners', {
    identifiers: id, limit: String(limit), required_score: '400',
  }, signal);
  if (!rows.length) throw new Error('STRING records no interaction partners for that protein above the confidence floor.');

  const parcelId = `${STRING.id}:${id}`;
  const nodes = new Map();
  const put = (externalId, label) => {
    const key = `${STRING.id}:${externalId}`;
    if (!nodes.has(key)) {
      const existing = match?.(label, 'Gene') ?? null;
      nodes.set(key, {
        id: key, externalId, name: label, kind: 'Gene', source: STRING.id, parcel: parcelId,
        existingIndex: existing?.index ?? null,
        existingId: existing?.id ?? null,
      });
    }
    return nodes.get(key);
  };

  const root = put(rows[0].stringId_A, rows[0].preferredName_A ?? name);
  const edges = [];
  for (const row of rows) {
    const other = put(row.stringId_B, row.preferredName_B);
    if (other.id === root.id) continue;
    edges.push({
      source: root.existingId ?? root.id,
      target: other.existingId ?? other.id,
      metaedge: EDGE.INTERACTS,
      score: row.score ?? null,
      via: strongestEvidence(row),
      parcel: parcelId,
      source_db: STRING.id,
    });
  }

  const everything = [...nodes.values()];
  return {
    id: parcelId,
    title: root.name,
    subtitle: `${edges.length} interaction partners above 0.4 confidence`,
    kind: 'Gene',
    entity: 'protein',
    source: STRING.id,
    externalUrl: `${STRING.url}/network/${id}`,
    nodes: everything,
    newNodes: everything.filter((n) => n.existingIndex === null),
    knownNodes: everything.filter((n) => n.existingIndex !== null),
    edges,
  };
}

/** STRING splits its score by evidence channel; name the one carrying it. */
function strongestEvidence(row) {
  const channels = [
    ['experiments', row.escore], ['databases', row.dscore], ['text mining', row.tscore],
    ['co-expression', row.ascore], ['neighbourhood', row.nscore], ['gene fusion', row.fscore],
    ['co-occurrence', row.pscore],
  ].filter(([, v]) => typeof v === 'number');
  if (!channels.length) return 'interaction';
  const [best] = channels.sort((a, b) => b[1] - a[1]);
  return best[1] > 0 ? `mostly ${best[0]}` : 'interaction';
}

/* -------------------------------------------------------------- your files */

export const FILE_SOURCE = {
  id: 'file',
  name: 'A file of your own',
  licence: 'yours',
  note: 'A CSV or TSV of relationships, so data that is not in any public API can still go into the graph.',
};

/** What a relationship word means, and what the two ends must therefore be. */
const VOCABULARY = {
  treats: { code: 'CtD', from: 'Compound', to: 'Disease' },
  palliates: { code: 'CpD', from: 'Compound', to: 'Disease' },
  binds: { code: 'CbG', from: 'Compound', to: 'Gene' },
  targets: { code: 'CbG', from: 'Compound', to: 'Gene' },
  upregulates: { code: 'CuG', from: 'Compound', to: 'Gene' },
  downregulates: { code: 'CdG', from: 'Compound', to: 'Gene' },
  associates: { code: 'DaG', from: 'Disease', to: 'Gene' },
  interacts: { code: 'GiG', from: 'Gene', to: 'Gene' },
  covaries: { code: 'GcG', from: 'Gene', to: 'Gene' },
  regulates: { code: 'Gr>G', from: 'Gene', to: 'Gene' },
  resembles: { code: 'CrC', from: 'Compound', to: 'Compound' },
};

export const VOCABULARY_WORDS = Object.keys(VOCABULARY);

/**
 * Read a table of relationships.
 *
 * Columns: from, relationship, to, and optionally score. The relationship word
 * decides what each end must be, so no one has to label every row with a kind.
 */
export function parseTable(text, { name = 'file', match } = {}) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error('That file is empty.');

  const splitter = lines[0].includes('\t') ? '\t' : ',';
  const cells = (line) => line.split(splitter).map((c) => c.trim().replace(/^"(.*)"$/, '$1'));

  const header = cells(lines[0]).map((h) => h.toLowerCase());
  const wanted = ['from', 'relationship', 'to'];
  const missing = wanted.filter((w) => !header.includes(w));
  if (missing.length) {
    throw new Error(`The first row must name the columns. Missing: ${missing.join(', ')}. Expected from, relationship, to and optionally score.`);
  }
  const at = Object.fromEntries(header.map((h, i) => [h, i]));

  const parcelId = `file:${name}:${Date.now().toString(36)}`;
  const nodes = new Map();
  const edges = [];
  const problems = [];

  const put = (label, kind) => {
    const key = `file:${kind}:${label.toLowerCase()}`;
    if (!nodes.has(key)) {
      const existing = match?.(label, kind) ?? null;
      nodes.set(key, {
        id: key, externalId: label, name: label, kind, source: FILE_SOURCE.id, parcel: parcelId,
        existingIndex: existing?.index ?? null,
        existingId: existing?.id ?? null,
      });
    }
    return nodes.get(key);
  };

  lines.slice(1).forEach((line, i) => {
    const row = cells(line);
    const from = row[at.from];
    const to = row[at.to];
    const word = (row[at.relationship] ?? '').toLowerCase();
    const rule = VOCABULARY[word];
    if (!from || !to) { problems.push(`Row ${i + 2}: needs both a from and a to.`); return; }
    if (!rule) { problems.push(`Row ${i + 2}: "${row[at.relationship]}" is not a relationship this graph has.`); return; }
    const score = at.score !== undefined ? Number(row[at.score]) : NaN;
    const a = put(from, rule.from);
    const b = put(to, rule.to);
    if (a.id === b.id) { problems.push(`Row ${i + 2}: both ends are the same thing.`); return; }
    edges.push({
      source: a.existingId ?? a.id,
      target: b.existingId ?? b.id,
      metaedge: rule.code,
      score: Number.isFinite(score) ? score : null,
      via: word,
      parcel: parcelId,
      source_db: FILE_SOURCE.id,
    });
  });

  if (!edges.length) {
    throw new Error(problems[0] ?? 'No usable rows. Each needs a from, a relationship this graph has, and a to.');
  }

  const everything = [...nodes.values()];
  return {
    id: parcelId,
    title: name,
    subtitle: `${edges.length} relationships read from your file`,
    kind: 'Compound',
    entity: 'file',
    source: FILE_SOURCE.id,
    externalUrl: null,
    nodes: everything,
    newNodes: everything.filter((n) => n.existingIndex === null),
    knownNodes: everything.filter((n) => n.existingIndex !== null),
    edges,
    problems,
  };
}

/* ---------------------------------------------------------------- registry */

export const SOURCES = [
  { ...OPEN_TARGETS, search: searchOpenTargets, fetch: fetchOpenTargets },
  { ...STRING, search: searchString, fetch: fetchString },
];

export const sourceById = (id) => SOURCES.find((s) => s.id === id) ?? SOURCES[0];
