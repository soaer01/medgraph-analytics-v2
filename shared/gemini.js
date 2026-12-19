// One Gemini client used by both the Vercel and the Netlify entry points.
// The key never reaches the browser: it comes from the deployment environment,
// or from a key the visitor pasted, which is forwarded for that request only.

export const TEXT_MODEL = 'gemini-4-hydrogen';   // generally available, has a free tier
export const EMBED_MODEL = 'gemini-embedding-2'; // 3072 dimensions by default
export const EMBED_DIMS = 768;                   // enough for passage search, 4x smaller to store
const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export function keyFrom(request) {
  const own = request.headers.get('x-gemini-key');
  if (own && own.trim()) return { key: own.trim(), source: 'visitor' };
  const env = globalThis.process?.env?.GEMINI_API_KEY || globalThis.Netlify?.env?.get?.('GEMINI_API_KEY');
  if (env) return { key: env, source: 'server' };
  return { key: null, source: 'none' };
}

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

const NEEDS_KEY = {
  error: 'No Gemini API key available.',
  hint: 'Add a free key from aistudio.google.com in Settings, or set GEMINI_API_KEY on the deployment.',
};

/** Ask Gemini for an answer and stream the text back as it arrives. */
export async function streamAnswer(request) {
  const { key } = keyFrom(request);
  if (!key) return json(NEEDS_KEY, 401);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'Expected a JSON body.' }, 400); }
  const { question, context = [], history = [], temperature = 0.2 } = body;
  if (!question || typeof question !== 'string') return json({ error: 'Ask a question.' }, 400);
  if (question.length > 4000) return json({ error: 'That question is too long.' }, 400);

  const upstream = await fetch(`${BASE}/${TEXT_MODEL}:streamGenerateContent?alt=sse`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [
        ...history.slice(-6).map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: String(m.text).slice(0, 4000) }] })),
        { role: 'user', parts: [{ text: buildPrompt(question, context) }] },
      ],
      generationConfig: { temperature, maxOutputTokens: 1600 },
    }),
  });

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => '');
    return json({ error: 'Gemini refused the request.', status: upstream.status, detail: detail.slice(0, 600) }, 502);
  }

  // Gemini sends server-sent events; forward just the text so the client stays simple.
  const stream = new ReadableStream({
    async start(controller) {
      const reader = upstream.body.getReader();
      const decode = new TextDecoder();
      const encode = new TextEncoder();
      let buffer = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decode.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload);
              for (const part of parsed.candidates?.[0]?.content?.parts ?? []) {
                if (part.text) controller.enqueue(encode.encode(part.text));
              }
            } catch { /* a partial event; the next chunk completes it */ }
          }
        }
      } catch (err) {
        controller.enqueue(encode.encode(`\n\n[The answer stopped early: ${err.message}]`));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
  });
}

/** Embed passages for search. Returns one vector per input, in order. */
export async function embed(request) {
  const { key } = keyFrom(request);
  if (!key) return json(NEEDS_KEY, 401);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'Expected a JSON body.' }, 400); }
  const texts = Array.isArray(body.texts) ? body.texts : [];
  if (!texts.length) return json({ error: 'Send one or more texts.' }, 400);
  if (texts.length > 64) return json({ error: 'Send at most 64 texts at a time.' }, 400);

  // gemini-embedding-2 takes the task in the text itself rather than a task_type field.
  const prefix = body.kind === 'query' ? 'task: search result | query: ' : 'task: search result | passage: ';
  const upstream = await fetch(`${BASE}/${EMBED_MODEL}:batchEmbedContents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      requests: texts.map((t) => ({
        model: `models/${EMBED_MODEL}`,
        content: { parts: [{ text: prefix + String(t).slice(0, 8000) }] },
        outputDimensionality: EMBED_DIMS,
      })),
    }),
  });

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '');
    return json({ error: 'Gemini refused the request.', status: upstream.status, detail: detail.slice(0, 600) }, 502);
  }
  const data = await upstream.json();
  const vectors = (data.embeddings ?? []).map((e) => normalise(e.values ?? []));
  if (vectors.length !== texts.length) return json({ error: 'Gemini returned a different number of vectors.' }, 502);
  return json({ vectors, dims: vectors[0]?.length ?? 0, model: EMBED_MODEL });
}

/** Unit length, so a dot product is the cosine similarity. */
function normalise(v) {
  let sum = 0;
  for (const x of v) sum += x * x;
  const n = Math.sqrt(sum) || 1;
  return v.map((x) => +(x / n).toFixed(6));
}

const SYSTEM = `You are the MedGraph-Analytics assistant. You answer from two sources: passages from documents the user uploaded, and facts from the Hetionet biomedical knowledge graph.

Rules:
- Answer only from the evidence given. If it does not cover the question, say what is missing.
- Cite every claim with the markers given in the evidence, like [D2] for a document passage or [G4] for a graph fact. Put the marker right after the sentence it supports.
- Graph edges are associations in a database, not clinical findings. A model score is a ranking from graph structure alone; it is not evidence that a drug works.
- Never give medical advice or suggest anyone take a drug. If asked, say the tool is for research only.
- Be specific and brief. Prefer a short paragraph or a tight list over a long essay.`;

function buildPrompt(question, context) {
  if (!context.length) {
    return `No evidence was retrieved for this question.\n\nQuestion: ${question}\n\nSay that nothing relevant was found, and suggest what the user could upload or look up instead.`;
  }
  const blocks = context.map((c) => `[${c.marker}] ${c.source}\n${c.text}`).join('\n\n');
  return `Evidence:\n\n${blocks}\n\n---\nQuestion: ${question}\n\nAnswer from the evidence above, citing each claim with its marker.`;
}
