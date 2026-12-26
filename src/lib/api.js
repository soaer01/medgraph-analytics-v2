/* Calls to the two serverless functions. The Gemini key is read from the
 * deployment environment; if there isn't one, the visitor's own key is sent
 * per request and kept only in this browser. */

const KEY = 'medgraph.geminiKey';

export const userKey = () => localStorage.getItem(KEY) || '';
export const setUserKey = (k) => (k ? localStorage.setItem(KEY, k.trim()) : localStorage.removeItem(KEY));

const headers = () => {
  const h = { 'content-type': 'application/json' };
  const k = userKey();
  if (k) h['x-gemini-key'] = k;
  return h;
};

export async function health() {
  try {
    const r = await fetch('/api/health', { headers: headers() });
    if (!r.ok) return { ok: false, serverKey: false };
    return await r.json();
  } catch {
    return { ok: false, serverKey: false, offline: true };
  }
}

export async function embed(texts, kind = 'passage') {
  const r = await fetch('/api/embed', { method: 'POST', headers: headers(), body: JSON.stringify({ texts, kind }) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.hint ? `${data.error} ${data.hint}` : data.error || `Embedding failed (${r.status}).`);
  return data.vectors;
}

/** Stream an answer, handing each piece of text to `onText` as it arrives. */
export async function ask({ question, context, history, draft = null }, onText, signal) {
  const r = await fetch('/api/chat', {
    method: 'POST', headers: headers(), signal,
    body: JSON.stringify({ question, context, history, draft }),
  });
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    throw new Error(data.hint ? `${data.error} ${data.hint}` : data.error || `The request failed (${r.status}).`);
  }
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let full = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const piece = decoder.decode(value, { stream: true });
    full += piece;
    onText(full);
  }
  return full;
}
