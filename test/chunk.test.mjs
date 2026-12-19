/* Checks the parts of retrieval that do not need a network call. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Load chunk() without pulling in the browser-only modules rag.js imports.
const src = readFileSync(new URL('../src/lib/rag.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('export function chunk'), src.indexOf('/* ---------- indexing'));
const { chunk } = await import(`data:text/javascript,${encodeURIComponent(
  'const CHUNK=1100, OVERLAP=150;\n' + body)}`);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok', name); };

test('splits a long document into bounded chunks', () => {
  const text = Array.from({ length: 40 }, (_, i) => `Paragraph ${i}. ${'Hetionet links compounds to genes. '.repeat(6)}`).join('\n\n');
  const out = chunk(text);
  assert.ok(out.length > 5, 'should produce several chunks');
  assert.ok(out.every((c) => c.length < 1600), 'no chunk runs far past the target size');
  assert.ok(out.every((c) => c.trim().length > 40), 'no scraps');
});

test('keeps a short document in one piece', () => {
  const out = chunk('A single short paragraph about drug repurposing research methods.');
  assert.equal(out.length, 1);
});

test('drops text too short to be worth embedding', () => {
  assert.deepEqual(chunk('tiny'), []);
  assert.deepEqual(chunk('   \n\n  '), []);
});

test('splits one very long paragraph on sentence ends, not mid-word', () => {
  const out = chunk('Compounds bind genes. '.repeat(200));
  assert.ok(out.length > 1, 'a 4,400 character paragraph must be split');
  for (const c of out) assert.ok(/[.!?]$/.test(c.trim()), `chunk should end at a sentence: ...${c.slice(-30)}`);
});

test('carries overlap between chunks so a sentence on a boundary is still findable', () => {
  const text = Array.from({ length: 12 }, (_, i) => `Block ${i}. ${'word '.repeat(60)}`).join('\n\n');
  const out = chunk(text);
  assert.ok(out.length > 1);
  const tail = out[0].slice(-60).trim().split(' ').slice(1).join(' ');
  assert.ok(out[1].includes(tail.slice(0, 20)), 'the next chunk should repeat the tail of the last one');
});

test('keeps page markers so a citation can name the page', () => {
  const out = chunk(`[page 1]\n${'Text about Hetionet. '.repeat(40)}\n\n[page 2]\n${'More text here. '.repeat(40)}`);
  assert.ok(out.join('\n').includes('[page 1]'));
  assert.ok(out.join('\n').includes('[page 2]'));
});

test('normalises whitespace a PDF leaves behind', () => {
  const out = chunk('Some   text\t\twith  odd   spacing that should be tidied up before it is embedded for search.');
  assert.ok(!out[0].includes('   '), 'runs of spaces should collapse');
});

console.log(`\n${passed} checks passed`);
