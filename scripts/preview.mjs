import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {handleVault} from '../worker/vault.js';
import {handleResidentAuth} from '../worker/resident-auth.js';
import {ASSET_TYPES} from './assets.mjs';
import {launchLocalServer} from './local-server.mjs';

// Preview never manufactures a resident identity or loads production secrets.
export function createPreviewServer() {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname.startsWith('/auth/')) {
        const response = await handleResidentAuth(new Request(url, {method: req.method}), {});
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
        return;
      }
      if (url.pathname === '/api/session') {
        const response = await handleVault(
          new Request(url, {method: req.method}),
          {}
        );
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(JSON.stringify({...await response.json(), authAvailable: false, authMode: 'unconfigured'}));
        return;
      }
      if (url.pathname.startsWith('/api/') || url.pathname === '/mcp') {
        res.writeHead(503, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store'
        });
        res.end(
          JSON.stringify({
            available: false,
            error:
              'Local preview has no authenticated storage or external services. Use synthetic details only; this workspace is temporary.'
          })
        );
        return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405);
        res.end('Method not allowed');
        return;
      }
      const file = url.pathname === '/' ? 'free-check.html' : url.pathname.slice(1);
      if (!Object.hasOwn(ASSET_TYPES, file)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      let body;
      try {
        body = await readFile(new URL('../dist/' + file, import.meta.url));
      } catch (error) {
        if (error.code === 'ENOENT') {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        throw error;
      }
      const type = ASSET_TYPES[file];
      res.writeHead(200, {
        'Content-Type':
          type + (type === 'application/zip' ? '' : '; charset=utf-8'),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(500);
      res.end('Preview unavailable');
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  launchLocalServer(createPreviewServer(), {defaultPort:4173, label:'Local preview',
    notice:'synthetic data only; no authenticated storage'});
