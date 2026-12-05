import { createRequire } from 'module';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const require = createRequire(import.meta.url);
const { handler: airtableHandler } = require('./netlify/functions/airtable/proxy.cjs');

const FUNCTION_PATH = '/.netlify/functions/airtable';

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function airtableFunctionPlugin() {
  const middleware = async (req, res, next) => {
    try {
      const path = (req.url || '').split('?')[0];
      if (path !== FUNCTION_PATH) return next();

      const body = await readRequestBody(req);
      const result = await airtableHandler({
        httpMethod: req.method || 'GET',
        body,
        isBase64Encoded: false,
      });

      res.statusCode = result.statusCode;
      for (const [key, value] of Object.entries(result.headers || {})) {
        res.setHeader(key, value);
      }
      res.end(result.body);
    } catch (error) {
      next(error);
    }
  };

  return {
    name: 'airtable-function',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Server-side only. Vite exposes VITE_-prefixed vars to the client; this
  // name is intentionally not one of those, and it is never passed to `define`.
  const fileEnv = loadEnv(mode, process.cwd(), '');
  if (fileEnv.AIRTABLE_TOKEN) process.env.AIRTABLE_TOKEN = fileEnv.AIRTABLE_TOKEN;

  return {
    plugins: [react(), airtableFunctionPlugin()],
  };
});
