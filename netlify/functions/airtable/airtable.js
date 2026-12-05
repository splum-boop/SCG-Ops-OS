// ESM because package.json has "type": "module". A CommonJS handler in that
// package fails Netlify's function bundler.
export { handler } from './proxy.js';
