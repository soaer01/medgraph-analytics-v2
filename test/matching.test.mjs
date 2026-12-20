/* Checks entity-mention matching, which needs no graph in memory.

   Written after "how is crohn's disease treated?" returned "nothing relevant
   was found" while the graph held "Crohn's disease" all along: the question was
   stripped of punctuation and the names were not, so the two never met. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/lib/graph.js', import.meta.url), 'utf8');
const line = src.slice(src.indexOf('export const forMatching'), src.indexOf('export function mentionedNodes'));
const { forMatching } = await import(`data:text/javascript,${encodeURIComponent(line)}`);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok', name); };

// How mentionedNodes looks a name up inside a question.
const mentions = (text, name) => {
  const hay = forMatching(text);
  const n = forMatching(name).slice(1, -1);
  return hay.includes(` ${n} `) || hay.includes(` ${n}s `);
};

test("a possessive name is found in a question that spells it the same way", () => {
  assert.ok(mentions("how is crohn's disease treated?", "Crohn's disease"));
});

test('names with other punctuation are found too', () => {
  assert.ok(mentions('what about non-alcoholic fatty liver disease?', 'non-alcoholic fatty liver disease'));
  assert.ok(mentions('tell me about gilles de la tourette syndrome', 'Gilles de la Tourette syndrome'));
  assert.ok(mentions('does it treat alzheimer disease, early onset?', 'Alzheimer disease, early onset'));
});

test('plain names still match, in any case', () => {
  assert.ok(mentions('Which drugs target BREAST CANCER?', 'breast cancer'));
  assert.ok(mentions('is metformin useful here', 'Metformin'));
});

test('a plural in the question still finds the singular name', () => {
  assert.ok(mentions('what do the hypertensions share', 'hypertension'));
});

test('a name that is not mentioned is not matched', () => {
  assert.ok(!mentions('how is asthma treated?', "Crohn's disease"));
  assert.ok(!mentions('tell me about cancer', 'breast cancer'));
});

test('a partial word is not a mention', () => {
  assert.ok(!mentions('metformination is not a word', 'Metformin'));
});

console.log(`\n${passed} checks passed`);
