import { keyFrom, json, TEXT_MODEL, EMBED_MODEL } from '../../shared/gemini.js';
export const config = { path: '/api/health' };
export default (request) => json({ ok: true, serverKey: keyFrom(request).source === 'server', models: { text: TEXT_MODEL, embedding: EMBED_MODEL } });
