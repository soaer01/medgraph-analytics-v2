import { keyFrom, json, TEXT_MODEL, EMBED_MODEL } from '../shared/gemini.js';
export const config = { runtime: 'edge' };
export default (request) => json({
  ok: true,
  // Tells the interface whether to ask the visitor for their own key.
  serverKey: keyFrom(request).source === 'server',
  models: { text: TEXT_MODEL, embedding: EMBED_MODEL },
});
