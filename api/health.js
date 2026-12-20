import { keyFrom, json, usableModels, TEXT_MODEL, EMBED_MODEL } from '../shared/gemini.js';
export const config = { runtime: 'edge' };

export default async (request) => {
  const { key, source } = keyFrom(request);
  const base = {
    ok: true,
    // Tells the interface whether to ask the visitor for their own key.
    serverKey: source === 'server',
    models: { text: TEXT_MODEL, embedding: EMBED_MODEL },
  };
  // ?models=1 reports what this key can actually reach, which is the only way
  // to tell a withdrawn model from a busy one without reading the logs.
  if (!key || new URL(request.url).searchParams.get('models') !== '1') return json(base);
  return json({ ...base, available: await usableModels(key) });
};
