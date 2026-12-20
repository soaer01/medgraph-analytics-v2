import { keyFrom, json, usableModels, TEXT_MODEL, EMBED_MODEL } from '../shared/gemini.js';
export const config = { runtime: 'edge' };

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/**
 * Time a minimal call against one model.
 *
 * Deployed answers were timing out against every model at once, which load
 * alone does not explain, and there is no way to tell a slow model from a
 * rejected request by reading a stream that never starts. This says, per model
 * and per mode, what came back and how long it took.
 */
async function probe(key, model, stream) {
  const url = `${BASE}/${model}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`;
  const started = Date.now();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 12000);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with the single word: ready' }] }] }),
      signal: abort.signal,
    });
    const ms = Date.now() - started;
    const body = await r.text().catch(() => '');
    return { model, stream, status: r.status, ms, body: body.slice(0, 220) };
  } catch (err) {
    return { model, stream, status: 'aborted', ms: Date.now() - started, body: err.message };
  } finally { clearTimeout(timer); }
}

export default async (request) => {
  const { key, source } = keyFrom(request);
  const base = { ok: true, serverKey: source === 'server', models: { text: TEXT_MODEL, embedding: EMBED_MODEL } };
  const q = new URL(request.url).searchParams;
  if (!key) return json(base);
  if (q.get('models') === '1') return json({ ...base, available: await usableModels(key) });
  if (q.get('probe') === '1') {
    const names = [TEXT_MODEL, 'gemini-flash-latest'];
    const probes = [];
    for (const n of names) { probes.push(await probe(key, n, false)); probes.push(await probe(key, n, true)); }
    return json({ ...base, probes });
  }
  return json(base);
};
