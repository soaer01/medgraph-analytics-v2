import { embed } from '../shared/gemini.js';
export const config = { runtime: 'edge' };
export default (request) => embed(request);
