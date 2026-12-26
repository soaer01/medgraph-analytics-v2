// Renders the answer component to static HTML and checks the Markdown subset
// the model is asked for, including half an answer mid-stream.
import { build } from 'esbuild';
import { createRequire } from 'module';
import { writeFileSync, rmSync } from 'fs';
import assert from 'assert/strict';

const out = 'test/.answer.bundle.cjs';
await build({
  stdin: {
    contents: "import React from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import Answer from '../src/components/Answer.jsx'; module.exports = (t) => renderToStaticMarkup(React.createElement(Answer, { text: t }));",
    resolveDir: 'test', loader: 'jsx',
  },
  bundle: true, platform: 'node', format: 'cjs', outfile: out, jsx: 'automatic', logLevel: 'error',
});
const render = createRequire(import.meta.url)('./.answer.bundle.cjs');
const ok = (name, fn) => { fn(); console.log('ok', name); };

ok('bullets become a list with bold names and chips', () => {
  const h = render('Docetaxel treats several cancers [G1].\n\n- **Breast cancer** [G1][D2]\n- **Prostate cancer** [G1, G3]');
  assert.match(h, /<p>Docetaxel treats several cancers <button[^>]*class="cite cite-G"[^>]*>G1<\/button>\.<\/p>/);
  assert.match(h, /<ul><li><strong>Breast cancer<\/strong> <button[^>]*>G1<\/button><button[^>]*cite-D[^>]*>D2<\/button><\/li>/);
  assert.equal((h.match(/>G3</g) || []).length, 1, 'comma-separated markers split into chips');
  assert.ok(!h.includes('**'), 'no asterisks left');
});
ok('headings and numbered lists', () => {
  const h = render('### Direct links\n1. First [G2]\n2. Second\n\n### Further out\nText.');
  assert.match(h, /<h3>Direct links<\/h3><ol><li>First/);
  assert.match(h, /<h3>Further out<\/h3><p>Text\.<\/p>/);
});
ok('nested bullets and italics', () => {
  const h = render('- Parent\n  - child *note*\n- Next');
  assert.match(h, /<li>Parent<ul><li>child <em>note<\/em><\/li><\/ul><\/li><li>Next<\/li>/);
});
ok('half a bold mid-stream shows text, not asterisks', () => {
  const h = render('The strongest is **Topot');
  assert.ok(!h.includes('*'), h);
  assert.match(h, /Topot/);
});
ok('a half-written marker stays plain text', () => {
  const h = render('Linked to TP53 [G');
  assert.match(h, /\[G<\/p><\/div>$/);
});
ok('text with no Markdown is one paragraph per block', () => {
  const h = render('One line\nwraps here.\n\nSecond paragraph.');
  assert.equal(h, '<div class="answer"><p>One line wraps here.</p><p>Second paragraph.</p></div>');
});
rmSync(out);
