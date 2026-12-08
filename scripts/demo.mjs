import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createDemoData} from './demo-data.mjs';
import {ASSET_TYPES} from './assets.mjs';
import {launchLocalServer} from './local-server.mjs';
import {handleVault} from '../worker/vault.js';
import {handleWorkspace} from '../worker/workspace.js';
import {handleDocuments} from '../worker/documents.js';

const routes = new Map([
  ['/api/session', handleVault], ['/api/vault', handleVault],
  ['/api/council-snapshot', handleVault], ['/api/workspace', handleWorkspace],
  ['/api/workspace/moving-import', handleWorkspace], ['/api/documents', handleDocuments]
]);
const localAssets = {
  '/__demo__/client.js': ['demo-client.js', 'text/javascript'],
  '/__demo__/style.css': ['demo.css', 'text/css'],
  '/__demo__/sample.pdf': ['../tests/fixtures/synthetic-bill.pdf', 'application/pdf']
};

// Separate entry point: production never serves this server, its identity or seed.
export function createDemoServer() {
  let seed;
  return createServer(async (req, res) => {
    const origin = `http://127.0.0.1:${req.socket.localPort}`;
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, {'Content-Type': type, 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
          "img-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'self'"});
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const error = (status, message) => send(status, JSON.stringify({available: false, error: message}));
    try {
      const entryNavigation = req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' &&
        req.headers['sec-fetch-dest'] === 'document' &&
        ['/', '/index.html', '/free-check.html', '/about.html'].includes(req.url.split('?')[0]);
      if (req.headers.host !== new URL(origin).host || !req.url.startsWith('/') || req.url.startsWith('//') ||
          (req.headers['sec-fetch-site'] === 'cross-site' && !entryNavigation) ||
          (req.headers.origin && req.headers.origin !== origin) ||
          (!['GET', 'HEAD'].includes(req.method) && req.headers.origin !== origin)) {
        error(403, 'Demo requests must come from this local page.'); return;
      }
      const url = new URL(req.url, origin);
      if (url.pathname === '/__demo__/reset' && req.method === 'POST') {
        seed = createDemoData(origin);
        await seed;
        send(200, '{"reset":true}'); return;
      }
      if (routes.has(url.pathname)) {
        const parts = []; let size = 0;
        for await (const part of req) {
          size += part.length;
          if (size > 10 * 1024 * 1024) {error(413, 'Demo request is too large.'); return;}
          parts.push(part);
        }
        seed ??= createDemoData(origin);
        const {env, userId} = await seed;
        const request = new Request(url, {method: req.method,
          headers: {origin, 'content-type': req.headers['content-type'] || 'application/json',
            'oai-authenticated-user-id': userId},
          ...(!['GET', 'HEAD'].includes(req.method) ? {body: Buffer.concat(parts)} : {})});
        const response = await routes.get(url.pathname)(request, env);
        if (url.pathname === '/api/session' && response.ok) {
          send(200, JSON.stringify({...await response.json(), authAvailable: false, authMode: 'synthetic-demo'}));
          return;
        }
        send(response.status, Buffer.from(await response.arrayBuffer()), response.headers.get('content-type') || 'application/json');
        return;
      }
      if (url.pathname.startsWith('/api/') || url.pathname === '/mcp' || url.pathname.startsWith('/signin') || url.pathname.startsWith('/auth/')) {
        error(503, 'This local demo cannot connect accounts, send messages, enrol notifications or contact councils.'); return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) {error(405, 'Method not allowed'); return;}
      if (Object.hasOwn(localAssets, url.pathname)) {
        const [file, type] = localAssets[url.pathname];
        send(200, await readFile(new URL(file, import.meta.url)), type); return;
      }
      const file = url.pathname === '/' ? 'free-check.html' : url.pathname.slice(1);
      if (!Object.hasOwn(ASSET_TYPES, file) || ASSET_TYPES[file] === 'application/zip' || file === 'payment-reminders-sw.js') {
        error(404, 'Not found'); return;
      }
      let body = await readFile(new URL('../dist/' + file, import.meta.url));
      if (file === 'index.html' || file === 'free-check.html') body = body.toString().replace('<head>',
        '<head><link rel="stylesheet" href="/__demo__/style.css"><script src="/__demo__/client.js"></script>');
      send(200, body, ASSET_TYPES[file]);
    } catch (failure) {
      error(failure.code === 'ENOENT' ? 404 : 500, 'Local demo unavailable. Restart npm run demo to reset it.');
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  launchLocalServer(createDemoServer(), {defaultPort:4174, label:'Councilo synthetic demo',
    notice:'memory only; no external services'});
