import { keyFrom, json, usableModels, TEXT_MODEL, EMBED_MODEL } from '../../shared/gemini.js';
export const config = { path: '/api/health' };

export default async (request) => {
  const { key, source } = keyFrom(request);
  const base = { ok: true, serverKey: source === 'server', models: { text: TEXT_MODEL, embedding: EMBED_MODEL } };
  if (!key || new URL(request.url).searchParams.get('models') !== '1') return json(base);
  return json({ ...base, available: await usableModels(key) });
};
