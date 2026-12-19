import { streamAnswer } from '../shared/gemini.js';
export const config = { runtime: 'edge' };
export default (request) => streamAnswer(request);
