// One Gemini client used by both the Vercel and the Netlify entry points.
// The key never reaches the browser: it comes from the deployment environment,
// or from a key the visitor pasted, which is forwarded for that request only.

// gemini-4-hydrogen was the first choice and spent days answering 503 "this
// model is currently experiencing high demand" on the free tier, taking 11s to
// say so. Probing the deployment found gemini-flash-latest answering the same
// call in about 2s. The -latest aliases track Google's current generally
// available build, so this does not go stale with the next release.
// Probing the deployment on 26 Dec 2026 found gemini-flash-latest answering 429
// (free-tier quota spent) or 503 (high demand), while gemini-flash-lite-latest,
// Gemini 3.5 Flash-Lite, streamed a grounded three-sentence answer in about 1.6s
// with no thinking step. Answers here are summaries of facts handed to the model
// with markers, which the lite model does well, so it leads and the larger
// model is the fallback rather than the other way round.
export const TEXT_MODEL = 'gemini-flash-lite-latest';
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

/**
 * What went wrong upstream, in words a reader can act on.
 *
 * Every non-2xx used to come back as "Gemini refused the request", which is
 * only true for one of these. An overloaded model and a spent quota both look
 * like a refusal to someone reading the interface, and they lead to opposite
 * next steps, so each one says what it is.
 */
function upstreamError(status, detail) {
  let message = '';
  try { message = JSON.parse(detail)?.error?.message ?? ''; } catch { /* not JSON */ }
  const say = (error, hint) => ({ error, hint, status, detail: detail.slice(0, 600) });

  if (status === 429) {
    return say('Gemini is rate limiting this key.', 'The free tier allows a few requests a minute. Wait a moment and ask again, or add your own key in Settings.');
  }
  if (status === 504) {
    return say('Gemini did not answer in time.', 'The model and the alternatives were all too slow to respond. This is load on their side; ask again in a minute.');
  }
  if (status === 503 || status === 500 || status === 502) {
    return say('Gemini is busy and could not answer.', 'Google reports the model as overloaded. This clears on its own; ask again in a minute.');
  }
  if (status === 401 || status === 403) {
    return say('Gemini would not accept the key.', message || 'Check the key in Settings, or the GEMINI_API_KEY set on the deployment.');
  }
  if (status === 404) {
    return say('That Gemini model is not available to this key.', message || 'The model may have been renamed or withdrawn.');
  }
  return say('Gemini could not answer.', message || `The API replied ${status}.`);
}

/**
 * Models this key can actually call, fetched once and kept for the process.
 *
 * The list is mixed: alongside the chat models it carries music, image,
 * transcription and embedding models, which all advertise generateContent but
 * cannot answer a question. Reported as-is for diagnostics; the fallback below
 * picks from it by name rather than taking whatever comes first.
 */
let modelList = null;
export async function usableModels(key) {
  if (modelList) return modelList;
  try {
    const r = await fetch(`${BASE}?pageSize=200`, { headers: { 'x-goog-api-key': key } });
    if (!r.ok) return [];
    const data = await r.json();
    modelList = (data.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''));
    return modelList;
  } catch { return []; }
}

/**
 * Where to go when the usual model is busy, in order of preference.
 *
 * Google keeps `-latest` aliases pointed at the current generally available
 * flash and pro text models, so naming those rather than a dated build means
 * this keeps working after the next release. Anything not on this list is left
 * alone: picking by pattern once landed on a music model.
 */
// Pro is left out: on the free tier it is slower than the whole budget allows.
// Flash is asked to think briefly, since a long think holds back the first word.
const FALLBACKS = ['gemini-flash-latest', 'gemini-4-hydrogen'];
const CONFIG_FOR = { 'gemini-flash-latest': { thinkingConfig: { thinkingLevel: 'low' } } };

// A model that refused for quota or load is skipped for a minute by this
// instance, so the next question does not wait on the same refusal again.
const resting = new Map();
// Google says how long to wait in a RetryInfo detail ("retryDelay": "12s"); a
// per-minute limit clears in seconds, a spent daily quota does not, so the rest
// follows what it says rather than a fixed minute.
export const retryDelayMs = (detail) => {
  try {
    const info = JSON.parse(detail)?.error?.details?.find((d) => String(d['@type']).endsWith('RetryInfo'));
    const secs = parseFloat(info?.retryDelay);
    return Number.isFinite(secs) ? secs * 1000 : null;
  } catch { return null; }
};
const rest = (model, status, detail) => {
  if (status !== 429 && status !== 503) return null;
  const ms = retryDelayMs(detail) ?? (status === 429 ? 20000 : 15000);
  resting.set(model, Date.now() + ms);
  return ms;
};
const isResting = (model) => (resting.get(model) ?? 0) > Date.now();

async function fallbackModels(key) {
  const have = new Set(await usableModels(key));
  return FALLBACKS.filter((m) => m !== TEXT_MODEL && have.has(m));
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A busy model can take 11s just to return its 503, so an attempt is given
// long enough to read the refusal rather than abort it: a reported cause beats
// a timeout. Two attempts and a fallback still fit inside the deadline.
const ATTEMPT_MS = 7000;
const DEADLINE_MS = 22000;  // the whole call, under the platform's own gateway timeout

/**
 * One streaming call, retried while the model is merely busy, then tried
 * against another model the key can reach.
 *
 * A 503 means "try again later" rather than "no", so answering it with a
 * failure throws away a question the API would have taken a second later. The
 * budget is split per attempt rather than spent on the first one: an
 * overloaded model does not refuse, it hangs, and a single long wait used to
 * eat the whole deadline and leave no room to try anywhere else.
 *
 * The timer is cleared the moment the response headers arrive, so it bounds
 * how long we wait to be answered, never how long the answer may run.
 */
async function generate(key, payload) {
  const started = Date.now();
  const left = () => DEADLINE_MS - (Date.now() - started);
  let last = null;

  const attempt = async (model) => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), Math.min(ATTEMPT_MS, Math.max(2000, left())));
    try {
      return await fetch(`${BASE}/${model}:streamGenerateContent?alt=sse`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(CONFIG_FOR[model]
          ? { ...payload, generationConfig: { ...payload.generationConfig, ...CONFIG_FOR[model] } }
          : payload),
        signal: abort.signal,
      });
    } finally { clearTimeout(timer); }
  };

  // The usual model twice, then whatever else this key can reach.
  const run = async (model) => {
    try {
      const r = await attempt(model);
      if (r.ok && r.body) return { response: r, model };
      last = { status: r.status, detail: await r.text().catch(() => '') };
      last.retryMs = rest(model, r.status, last.detail);
    } catch (err) {
      last = { status: 504, detail: `${model} did not answer within ${ATTEMPT_MS / 1000}s (${err.message}).` };
    }
    return null;
  };

  // The usual model, and once more only if it was merely slow or briefly busy:
  // a spent quota (429) will not clear in 300ms, so it goes straight on.
  for (let i = 0; i < 2 && left() > 3000 && !isResting(TEXT_MODEL); i++) {
    const got = await run(TEXT_MODEL);
    if (got) return got;
    if (!RETRYABLE.has(last.status)) return { error: last };
    // A limit that clears in a few seconds is worth waiting for: the usual
    // model then answers in about a second, faster than any fallback would.
    if (last.retryMs != null && last.retryMs <= 4000 && left() > last.retryMs + 4000) {
      await wait(last.retryMs); resting.delete(TEXT_MODEL); continue;
    }
    if (last.status === 429 || last.status === 503) break;
    if (left() > 4000) await wait(300);
  }

  for (const model of await fallbackModels(key)) {
    if (left() < 3000) break;
    if (isResting(model)) continue;
    const got = await run(model);
    if (got) return got;
  }

  // Everything was resting: try the usual model once rather than fail unasked.
  if (!last && left() > 3000) {
    const got = await run(TEXT_MODEL);
    if (got) return got;
  }
  return { error: last ?? { status: 503, detail: '' } };
}

/** Ask Gemini for an answer and stream the text back as it arrives. */
export async function streamAnswer(request) {
  const { key } = keyFrom(request);
  if (!key) return json(NEEDS_KEY, 401);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'Expected a JSON body.' }, 400); }
  const { question, context = [], history = [], temperature = 0.2, draft = null } = body;
  if (!question || typeof question !== 'string') return json({ error: 'Ask a question.' }, 400);
  if (question.length > 4000) return json({ error: 'That question is too long.' }, 400);

  const payload = {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [
      ...history.slice(-6).map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: String(m.text).slice(0, 4000) }] })),
      { role: 'user', parts: [{ text: buildPrompt(question, context, typeof draft === 'string' ? draft.slice(0, 6000) : null) }] },
    ],
    generationConfig: { temperature, maxOutputTokens: 1600 },
    // This is a biomedical research tool: questions name diseases, drugs and
    // doses, and the default thresholds read some of them as dangerous content.
    // Raised to the high-confidence bar rather than switched off, and the system
    // instruction still refuses to give medical advice.
    safetySettings: [
      'HARM_CATEGORY_HARASSMENT',
      'HARM_CATEGORY_HATE_SPEECH',
      'HARM_CATEGORY_SEXUALLY_EXPLICIT',
      'HARM_CATEGORY_DANGEROUS_CONTENT',
    ].map((category) => ({ category, threshold: 'BLOCK_ONLY_HIGH' })),
  };

  const { response: upstream, model, error } = await generate(key, payload);
  if (!upstream) return json(upstreamError(error.status, error.detail ?? ''), 502);

  // Gemini sends server-sent events; forward just the text so the client stays simple.
  const stream = new ReadableStream({
    async start(controller) {
      const reader = upstream.body.getReader();
      const decode = new TextDecoder();
      const encode = new TextEncoder();
      let buffer = '';
      let wrote = 0;
      let stopped = null;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decode.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const payloadLine = line.slice(5).trim();
            if (!payloadLine || payloadLine === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payloadLine);
              if (parsed.promptFeedback?.blockReason) stopped = parsed.promptFeedback.blockReason;
              const candidate = parsed.candidates?.[0];
              if (candidate?.finishReason && !['STOP', 'MAX_TOKENS'].includes(candidate.finishReason)) {
                stopped = candidate.finishReason;
              }
              for (const part of candidate?.content?.parts ?? []) {
                if (part.text) { controller.enqueue(encode.encode(part.text)); wrote += part.text.length; }
              }
            } catch { /* a partial event; the next chunk completes it */ }
          }
        }
        // A stream can end with nothing in it, which looks like a silent failure
        // unless the reason is said out loud.
        if (!wrote) {
          controller.enqueue(encode.encode(stopped === 'SAFETY'
            ? "Gemini stopped this answer on its safety filter. Try asking about the evidence itself, for example what the graph records for a named drug and disease."
            : stopped === 'RECITATION'
              ? 'Gemini stopped because the answer was reproducing its training data too closely. Rephrasing the question usually clears it.'
              : 'Gemini returned an empty answer. Ask again, or rephrase the question.'));
        }
      } catch (err) {
        controller.enqueue(encode.encode(`\n\n[The answer stopped early: ${err.message}]`));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
      'x-model': model,
    },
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
  const payload = JSON.stringify({
    requests: texts.map((t) => ({
      model: `models/${EMBED_MODEL}`,
      content: { parts: [{ text: prefix + String(t).slice(0, 8000) }] },
      outputDimensionality: EMBED_DIMS,
    })),
  });

  // Embedding a document is dozens of calls, so one busy moment would otherwise
  // fail the whole upload. Same short retry as the answer path.
  let upstream;
  for (let i = 0; i < 3; i++) {
    upstream = await fetch(`${BASE}/${EMBED_MODEL}:batchEmbedContents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: payload,
    });
    if (upstream.ok || !RETRYABLE.has(upstream.status)) break;
    await wait(400 * (i + 1));
  }

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '');
    return json(upstreamError(upstream.status, detail), 502);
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
- Be specific and brief. Prefer a short paragraph or a tight list over a long essay.

Format, in Markdown:
- Open with one or two sentences that answer the question directly.
- Use "- " bullets for lists of entities or relationships, one item per line, and **bold** only for the names of entities the answer is about.
- Use a "### " heading only when the answer has two or more distinct parts.
- No tables, no code blocks, no horizontal rules.
- Write markers exactly as given, like [G1] or [D2]; for two sources write [G1][D2].`;

function buildPrompt(question, context, draft = null) {
  if (draft && context.length) {
    const blocks = context.map((c) => `[${c.marker}] ${c.source}\n${c.text}`).join('\n\n');
    return `Evidence:\n\n${blocks}\n\n---\nQuestion: ${question}\n\n`
      + `A first answer was written from part of this evidence:\n\n<first-answer>\n${draft}\n</first-answer>\n\n`
      + 'More evidence has been added since. Write the final answer: keep what the evidence supports, correct or remove what it does not, '
      + 'and add what the new evidence shows. Cite each claim with its marker. Do not mention the first answer or that there were two passes.';
  }
  if (!context.length) {
    return `No evidence was retrieved for this question.\n\nQuestion: ${question}\n\nSay that nothing relevant was found, and suggest what the user could upload or look up instead.`;
  }
  const blocks = context.map((c) => `[${c.marker}] ${c.source}\n${c.text}`).join('\n\n');
  return `Evidence:\n\n${blocks}\n\n---\nQuestion: ${question}\n\nAnswer from the evidence above, citing each claim with its marker.`;
}
