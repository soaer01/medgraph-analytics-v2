import { streamAnswer } from '../../shared/gemini.js';
export const config = { path: '/api/chat' };
export default (request) => streamAnswer(request);
