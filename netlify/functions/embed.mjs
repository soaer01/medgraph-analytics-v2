import { embed } from '../../shared/gemini.js';
export const config = { path: '/api/embed' };
export default (request) => embed(request);
