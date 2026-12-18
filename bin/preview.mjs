// Only these static interface assets enter the HTTP process's response map.
// Request paths never become filesystem paths.
import http from 'node:http';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const types = {
  'index.html': 'text/html', 'style.css': 'text/css',
  'app.js': 'text/javascript', 'demo.js': 'text/javascript', 'receipt.js': 'text/javascript',
};

export function createPreview() {
  const assets = new Map();
  for (const [name, type] of Object.entries(types)) {
    assets.set('/' + name, { type, bytes: fs.readFileSync(new URL('../ui/' + name, import.meta.url)) });
  }
  const server = http.createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    const expectedHost = '127.0.0.1:' + server.address().port;
    if (request.headers.host !== expectedHost) { response.writeHead(403).end(); return; }
    if (!['GET','HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end(); return;
    }
    const asset = assets.get(request.url === '/' ? '/index.html' : request.url);
    if (!asset) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': asset.type + '; charset=utf-8' });
    response.end(request.method === 'HEAD' ? undefined : asset.bytes);
  });
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.argv[2] ?? 4317);
  if (!Number.isInteger(port) || port < 0 || port > 65535 || process.argv.length > 3) {
    throw new Error('Usage: node bin/preview.mjs [port 0..65535]');
  }
  const server = createPreview();
  server.once('error', error => { console.error(error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => {
    console.log('Run terminal: http://127.0.0.1:' + server.address().port + '/');
  });
}
