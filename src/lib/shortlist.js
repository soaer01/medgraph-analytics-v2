/* Candidates set aside to look at later.
 *
 * Browsing a ranking and then losing the three pairs that looked interesting is
 * the obvious way this tool would waste someone's afternoon, so pairs can be
 * marked and taken away as a CSV.
 */

const KEY = 'medgraph.shortlist';
const listeners = new Set();

const read = () => {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
};

let items = read();

const write = () => {
  try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* storage may be refused */ }
  for (const fn of listeners) fn(items);
};

export const all = () => items;
export const key = (compoundId, diseaseId) => `${compoundId}|${diseaseId}`;
export const has = (compoundId, diseaseId) => items.some((i) => i.key === key(compoundId, diseaseId));

export function toggle(entry) {
  const k = key(entry.compound.id, entry.disease.id);
  items = has(entry.compound.id, entry.disease.id)
    ? items.filter((i) => i.key !== k)
    : [...items, {
        key: k,
        compoundId: entry.compound.id, compoundName: entry.compound.name,
        diseaseId: entry.disease.id, diseaseName: entry.disease.name,
        probability: entry.probability, known: Boolean(entry.known), added: Date.now(),
      }];
  write();
  return has(entry.compound.id, entry.disease.id);
}

export function remove(k) {
  items = items.filter((i) => i.key !== k);
  write();
}

export function clear() {
  items = [];
  write();
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const cell = (v) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** A CSV that opens cleanly in a spreadsheet and keeps the identifiers. */
export function toCSV() {
  const head = ['compound_id', 'compound_name', 'disease_id', 'disease_name', 'model_score', 'already_in_graph', 'saved_at'];
  const rows = items
    .slice()
    .sort((a, b) => b.probability - a.probability)
    .map((i) => [i.compoundId, i.compoundName, i.diseaseId, i.diseaseName,
      i.probability.toFixed(4), i.known ? 'yes' : 'no', new Date(i.added).toISOString()].map(cell).join(','));
  return [head.join(','), ...rows].join('\r\n') + '\r\n';
}

export function download() {
  const blob = new Blob([toCSV()], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `medgraph-shortlist-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
