import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * In development the same handlers that run as serverless functions are mounted
 * as middleware, so `npm run dev` behaves like the deployed app.
 */
function apiDuringDev() {
  return {
    name: 'medgraph-dev-api',
    configureServer(server) {
      server.middlewares.use('/api', async (req, res, next) => {
        const route = req.url.split('?')[0].replace(/^\//, '');
        const mod = { chat: './api/chat.js', embed: './api/embed.js', health: './api/health.js' }[route];
        if (!mod) return next();
        try {
          const { default: handler } = await server.ssrLoadModule(mod);
          const chunks = [];
          for await (const c of req) chunks.push(c);
          const request = new Request(`http://localhost${req.url}`, {
            method: req.method,
            headers: req.headers,
            body: chunks.length ? Buffer.concat(chunks) : undefined,
          });
          const out = await handler(request);
          res.statusCode = out.status;
          out.headers.forEach((v, k) => res.setHeader(k, v));
          if (out.body) {
            const reader = out.body.getReader();
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              res.write(Buffer.from(value));
            }
          }
          res.end();
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: err.message }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), apiDuringDev()],
  build: {
    rollupOptions: {
      // pdf.js is only needed once someone uploads a PDF, so keep it out of the first load.
      output: { manualChunks: (id) => (id.includes('pdfjs-dist') ? 'pdf' : undefined) },
    },
  },
  server: { port: 5178 },
});
