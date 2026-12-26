/* Checks the Gemini error mapping, which needs no network call.

   These exist because the interface spent a day telling people "Gemini refused
   the request" when Google was in fact reporting an overloaded model. A refusal
   and a busy model lead to opposite next steps, so each status gets its own. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Pull upstreamError out of the module without running the browser-only parts.
const src = readFileSync(new URL('../shared/gemini.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('function upstreamError'), src.indexOf('/** Models this key can actually call'));
const { upstreamError } = await import(`data:text/javascript,${encodeURIComponent(`export ${body}`)}`);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok', name); };

const googleSays = (code, message) => JSON.stringify({ error: { code, message, status: 'X' } });

test('an overloaded model is not reported as a refusal', () => {
  const out = upstreamError(503, googleSays(503, 'This model is currently experiencing high demand.'));
  assert.ok(!/refus/i.test(out.error), 'must not say refused');
  assert.match(out.error, /busy/i);
  assert.match(out.hint, /overloaded/i);
});

test('a spent quota says so, and says what to do', () => {
  const out = upstreamError(429, googleSays(429, 'Quota exceeded'));
  assert.match(out.error, /rate limit/i);
  assert.match(out.hint, /own key|wait/i);
});

test('a timeout is reported as slowness, not as a refusal or a bad request', () => {
  const out = upstreamError(504, 'gemini-4-hydrogen did not answer within 7s.');
  assert.ok(!/refus/i.test(out.error));
  assert.match(out.error, /in time/i);
});

test('a bad key is distinguished from a bad model', () => {
  assert.match(upstreamError(403, googleSays(403, 'API key not valid')).error, /key/i);
  assert.match(upstreamError(404, googleSays(404, 'not found')).error, /model/i);
});

test("Google's own message is passed through when there is no better one", () => {
  const out = upstreamError(400, googleSays(400, 'Invalid JSON payload received.'));
  assert.match(out.hint, /Invalid JSON payload/);
});

test('a non-JSON body does not throw', () => {
  const out = upstreamError(500, '<html>502 Bad Gateway</html>');
  assert.ok(out.error.length > 0);
  assert.equal(out.status, 500);
});

test('the raw detail is kept, but bounded', () => {
  const out = upstreamError(503, 'x'.repeat(5000));
  assert.equal(out.detail.length, 600);
});

// The fallback list is written out by name because picking by pattern once
// chose a music model: Google's catalogue advertises generateContent on music,
// image and transcription models too.
const fb = src.slice(src.indexOf('const FALLBACKS'), src.indexOf('async function fallbackModels'));
const { FALLBACKS } = await import(`data:text/javascript,${encodeURIComponent(`export ${fb}`)}`);

test('every fallback is a Gemini text model, not music, image or transcription', () => {
  assert.ok(FALLBACKS.length > 0, 'there should be somewhere to fall back to');
  for (const m of FALLBACKS) {
    assert.match(m, /^gemini-/, `${m} should be a Gemini model`);
    assert.doesNotMatch(m, /lyria|banana|transcribe|embedding|tts|omni|gemma/i, `${m} cannot answer a question`);
  }
});

test("Google's retry delay sets how long a refusing model rests", async () => {
  const { retryDelayMs } = await import('../shared/gemini.js');
  const detail = JSON.stringify({ error: { code: 429, details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '12s' }] } });
  assert.equal(retryDelayMs(detail), 12000);
  assert.equal(retryDelayMs('not json'), null);
  assert.equal(retryDelayMs(JSON.stringify({ error: { code: 503 } })), null);
});

console.log(`\n${passed} checks passed`);
