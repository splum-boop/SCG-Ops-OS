// CommonJS on purpose. This site already runs that style of Netlify function
// (the removed get-token.js) while package.json has "type": "module".
const { handler } = require('./proxy.cjs');

exports.handler = handler;
