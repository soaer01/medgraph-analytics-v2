/* Everything added to the graph after the snapshot was built.
 *
 * The base graph is a 2017 export, shipped as read-only binary. Rather than
 * rebuild it, additions live in a layer on top: new entities get indices above
 * the base count, new relationships are kept as a plain list, and the graph
 * accessors consult both. The layer is stored in this browser, so a researcher's
 * additions are theirs and nothing is uploaded.
 */

const DB = 'medgraph-overlay';
const VERSION = 1;
let open;
const listeners = new Set();

function db() {
  open ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('nodes')) d.createObjectStore('nodes', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('edges')) d.createObjectStore('edges', { keyPath: 'key' });
      if (!d.objectStoreNames.contains('parcels')) d.createObjectStore('parcels', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return open;
}

const all = async (store) => {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = d.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
};

/** The in-memory view the graph reads. Rebuilt whenever the layer changes. */
export const state = {
  loaded: false,
  base: 0,              // how many nodes the snapshot has; overlay indices start here
  nodes: [],            // index - base -> record
  byId: new Map(),      // external id -> index
  adjacency: new Map(), // index -> [{ other, metaedge, incoming, score, via }]
  edges: [],
  parcels: [],
  metaedgeIndex: null,
};

export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const announce = () => listeners.forEach((fn) => fn(state));

/** Read the layer in and index it. Called once the base graph is ready. */
export async function loadOverlay(baseCount, resolveBaseId, metaedgeIndex) {
  state.base = baseCount;
  state.resolveBaseId = resolveBaseId;
  if (metaedgeIndex) state.metaedgeIndex = metaedgeIndex;
  const [nodes, edges, parcels] = await Promise.all([all('nodes'), all('edges'), all('parcels')]);
  state.nodes = nodes.sort((a, b) => a.added - b.added);
  state.parcels = parcels.sort((a, b) => b.added - a.added);
  state.byId = new Map(state.nodes.map((n, i) => [n.id, baseCount + i]));
  state.edges = edges;
  reindex();
  state.loaded = true;
  announce();
  return state;
}

/** Turn the stored edge list into adjacency both ways round. */
function reindex() {
  state.adjacency = new Map();
  const push = (from, entry) => {
    if (from == null) return;
    if (!state.adjacency.has(from)) state.adjacency.set(from, []);
    state.adjacency.get(from).push(entry);
  };
  for (const e of state.edges) {
    const a = resolve(e.source);
    const b = resolve(e.target);
    if (a == null || b == null || a === b) continue;
    // Stored as the snapshot's own code ('CbG'); the rest of the app works in
    // metaedge indices, so translate once here rather than at every call site.
    const metaedge = state.metaedgeIndex?.get(e.metaedge) ?? -1;
    push(a, { other: b, metaedge, incoming: false, score: e.score, added: true, via: e.via });
    push(b, { other: a, metaedge, incoming: true, score: e.score, added: true, via: e.via });
  }
}

/** An endpoint is either an id already in the snapshot or one this layer added. */
function resolve(id) {
  const own = state.byId.get(id);
  if (own !== undefined) return own;
  return state.resolveBaseId?.(id) ?? null;
}

export const isAdded = (index) => index >= state.base;
export const addedNode = (index) => state.nodes[index - state.base] ?? null;
export const addedEdges = (index) => state.adjacency.get(index) ?? [];
export const count = () => ({ nodes: state.nodes.length, edges: state.edges.length, parcels: state.parcels.length });

/** Every added entity, for the search index. */
export const addedNodes = () => state.nodes.map((n, i) => ({ ...n, index: state.base + i }));

/**
 * Commit a parcel: the entities and relationships fetched from one source.
 * Existing entries are left alone, so adding the same drug twice is harmless.
 */
export async function commit(parcel) {
  const d = await db();
  await new Promise((resolve, reject) => {
    const tx = d.transaction(['nodes', 'edges', 'parcels'], 'readwrite');
    const nodes = tx.objectStore('nodes');
    const edges = tx.objectStore('edges');
    for (const n of parcel.newNodes) nodes.put({ ...n, added: n.added ?? Date.now() });
    for (const e of parcel.edges) edges.put({ ...e, key: edgeKey(e), added: Date.now() });
    tx.objectStore('parcels').put({
      id: parcel.id, title: parcel.title, kind: parcel.kind, source: parcel.source,
      nodes: parcel.newNodes.length, edges: parcel.edges.length, added: Date.now(),
    });
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  await loadOverlay(state.base, state.resolveBaseId);
}

export const edgeKey = (e) => `${e.source}|${e.metaedge}|${e.target}`;

export async function clearOverlay() {
  const d = await db();
  await new Promise((resolve, reject) => {
    const tx = d.transaction(['nodes', 'edges', 'parcels'], 'readwrite');
    for (const s of ['nodes', 'edges', 'parcels']) tx.objectStore(s).clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  await loadOverlay(state.base, state.resolveBaseId);
}

/** Remove one parcel's own entities and every relationship it brought. */
export async function removeParcel(id) {
  const d = await db();
  const keepNodes = state.nodes.filter((n) => n.parcel !== id).map((n) => n.id);
  await new Promise((resolve, reject) => {
    const tx = d.transaction(['nodes', 'edges', 'parcels'], 'readwrite');
    const nodes = tx.objectStore('nodes');
    const edges = tx.objectStore('edges');
    for (const n of state.nodes) if (n.parcel === id) nodes.delete(n.id);
    for (const e of state.edges) {
      const orphan = e.parcel === id
        || (!keepNodes.includes(e.source) && state.byId.has(e.source))
        || (!keepNodes.includes(e.target) && state.byId.has(e.target));
      if (orphan) edges.delete(e.key);
    }
    tx.objectStore('parcels').delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  await loadOverlay(state.base, state.resolveBaseId);
}

/** Everything added, as one file, so a session can be kept or shared. */
export function exportOverlay() {
  return JSON.stringify({
    format: 'medgraph-overlay/1',
    exported: new Date().toISOString(),
    parcels: state.parcels,
    nodes: state.nodes,
    edges: state.edges.map(({ key, ...e }) => e),
  }, null, 1);
}

export async function importOverlay(text) {
  const data = JSON.parse(text);
  if (data.format !== 'medgraph-overlay/1') throw new Error('That file was not written by MedGraph.');
  const d = await db();
  await new Promise((resolve, reject) => {
    const tx = d.transaction(['nodes', 'edges', 'parcels'], 'readwrite');
    for (const n of data.nodes ?? []) tx.objectStore('nodes').put(n);
    for (const e of data.edges ?? []) tx.objectStore('edges').put({ ...e, key: edgeKey(e) });
    for (const p of data.parcels ?? []) tx.objectStore('parcels').put(p);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  await loadOverlay(state.base, state.resolveBaseId);
  return { nodes: data.nodes?.length ?? 0, edges: data.edges?.length ?? 0 };
}
