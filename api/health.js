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


/**
 * Time one realistic streamed answer under a given generationConfig, to the
 * first byte of text rather than to the headers. Thinking models hold the
 * response back until they finish thinking, so this is the delay a reader sees.
 */
async function timeAnswer(key, model, generationConfig) {
  const started = Date.now();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 20000);
  try {
    const r = await fetch(`${BASE}/${model}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Using only this fact, answer in three sentences with the marker [G1]. [G1] Docetaxel is a compound with 210 edges; it treats breast cancer and prostate cancer and binds TUBB and BCL2. Question: tell me about docetaxel.' }] }],
        generationConfig: { maxOutputTokens: 600, ...generationConfig },
      }),
      signal: abort.signal,
    });
    const headersMs = Date.now() - started;
    if (!r.ok) return { model, config: generationConfig, status: r.status, headersMs, body: (await r.text()).slice(0, 200) };
    const reader = r.body.getReader(); const dec = new TextDecoder();
    let all = '', firstText = null;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      const piece = dec.decode(value, { stream: true }); all += piece;
      if (firstText === null && /"text":/.test(piece)) firstText = Date.now() - started;
    }
    const version = all.match(/"modelVersion":\s*"([^"]+)"/)?.[1];
    const thoughts = [...all.matchAll(/"thoughtsTokenCount":\s*(\d+)/g)].pop()?.[1] ?? '0';
    return { model, config: generationConfig, status: r.status, version, headersMs, firstTextMs: firstText, totalMs: Date.now() - started, thoughts: Number(thoughts) };
  } catch (err) {
    return { model, config: generationConfig, status: 'aborted', ms: Date.now() - started, body: err.message };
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
  if (q.get('probe') === 'think') {
    const variants = [
      [TEXT_MODEL, {}],
      [TEXT_MODEL, { thinkingConfig: { thinkingBudget: 0 } }],
      [TEXT_MODEL, { thinkingConfig: { thinkingLevel: 'minimal' } }],
      [TEXT_MODEL, { thinkingConfig: { thinkingLevel: 'low' } }],
      ['gemini-flash-lite-latest', {}],
    ];
    const runs = await Promise.all(variants.map(([m, c]) => timeAnswer(key, m, c)));
    return json({ ...base, runs });
  }
  return json(base);
};
