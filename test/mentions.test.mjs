/* Checks the four matching passes against a small stand-in index.

   Written after "what relationships does docetaxcel carry?" came back with
   "nothing relevant was found": the matcher needed an exact spelling, skipped
   genes, and could not read "type 2 diabetes" as "type 2 diabetes mellitus". */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findMentions, distance } from '../src/lib/match.js';

const src = readFileSync(new URL('../src/lib/graph.js', import.meta.url), 'utf8');
const line = src.slice(src.indexOf('export const forMatching'), src.indexOf('\n', src.indexOf('export const forMatching')));
const { forMatching } = await import(`data:text/javascript,${encodeURIComponent(line)}`);

const NAMES = ['Docetaxel', 'Paclitaxel', 'Doxorubicin', 'Metformin', 'breast cancer', 'lung cancer', "Crohn's disease",
  "Alzheimer's disease", 'type 2 diabetes mellitus', 'type 1 diabetes mellitus', 'hypertension', 'Semaglutide'];
const GENES = ['TP53', 'EGFR', 'SET', 'APOE'];
const exact = new Map(), named = [], symbols = new Map();
NAMES.forEach((n, i) => { const k = forMatching(n).trim(); exact.set(k, [i]); named.push({ i, name: k }); });
GENES.forEach((g, j) => symbols.set(g.toLowerCase(), 100 + j));
const index = { exact, named, symbols };
const find = (q) => [...findMentions(q, index, forMatching).entries()]
  .map(([i, m]) => `${i >= 100 ? GENES[i - 100] : NAMES[i]}:${m.how}`).sort();

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok', name); };

test('a misspelt drug is read as the closest name', () => {
  assert.deepEqual(find('what other features or relationships does docetaxcel carry?'), ['Docetaxel:spelling']);
  assert.deepEqual(find('compare doxorubicin and paclitaxl'), ['Doxorubicin:name', 'Paclitaxel:spelling']);
});
test('gene symbols are found when written as symbols', () => {
  assert.deepEqual(find('what does TP53 do?'), ['TP53:symbol']);
  assert.deepEqual(find('EGFR and lung cancer'), ['EGFR:symbol', 'lung cancer:name']);
});
test('an English word that is also a gene symbol is left alone', () => {
  assert.deepEqual(find('what is the set of genes for hypertension'), ['hypertension:name']);
});
test('the start of a longer name is enough', () => {
  assert.deepEqual(find('metformin and type 2 diabetes'), ['Metformin:name', 'type 2 diabetes mellitus:start']);
});
test("possessives match however they are typed", () => {
  assert.deepEqual(find("how is crohn's disease treated?"), ["Crohn's disease:name"]);
  assert.deepEqual(find('how is crohns disease treated?'), ["Crohn's disease:name"]);
  assert.deepEqual(find('genes linked to alzheimers'), ["Alzheimer's disease:start"]);
});
test('ordinary question words never become entities', () => {
  assert.deepEqual(find('tell me about the relationships and characteristics of these nodes'), []);
});
test('a name that is not there is not invented', () => {
  assert.deepEqual(find('is aspirin useful?'), []);
});
test('distance counts a swap of neighbouring letters as one mistake', () => {
  assert.equal(distance('metfromin', 'metformin', 2), 1);
  assert.equal(distance('docetaxcel', 'docetaxel', 2), 1);
  assert.ok(distance('insulin', 'docetaxel', 2) > 2);
});
console.log(`\n${passed} checks passed`);
