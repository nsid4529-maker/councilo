import {createDemoData} from './demo-data.mjs';
import {handleVault} from '../worker/vault.js';
import {handleWorkspace} from '../worker/workspace.js';
import {handleDocuments} from '../worker/documents.js';
import {demoRequest} from './phone-demo-request.mjs';

// The private phone demo executes these synthetic handlers in this tab, never on a server.
const routes = new Map([
  ['/api/session', handleVault], ['/api/vault', handleVault],
  ['/api/council-snapshot', handleVault], ['/api/workspace', handleWorkspace],
  ['/api/workspace/moving-import', handleWorkspace], ['/api/documents', handleDocuments]
]);
export function demoFetch(origin, nativeFetch) {
  let seed;
  const unavailable = () => Response.json({available: false,
    error: 'Unavailable in this synthetic demo. No council connections or messages are sent.'}, {status: 503});
  return async (input, options) => {
    const request = new Request(input instanceof Request ? input : new URL(input, origin), options);
    const url = new URL(request.url);
    if (url.origin !== origin) return unavailable();
    if (url.pathname === '/__demo__/reset') {
      if (request.method !== 'POST') return new Response(null, {status: 405});
      seed = createDemoData(origin);
      await seed;
      return Response.json({reset: true});
    }
    if (routes.has(url.pathname)) {
      seed ??= createDemoData(origin);
      const {env, userId} = await seed;
      const headers = new Headers(request.headers);
      headers.set('origin', origin);
      headers.set('oai-authenticated-user-id', userId);
      const response = await routes.get(url.pathname)(demoRequest(request, {headers}), env);
      if (url.pathname === '/api/session' && response.ok)
        return Response.json({...await response.json(), authAvailable: false, authMode: 'synthetic-demo'});
      return response;
    }
    if (url.pathname.startsWith('/api/') || url.pathname === '/mcp' ||
        url.pathname.startsWith('/auth/') || url.pathname.startsWith('/signin') ||
        !['GET', 'HEAD'].includes(request.method)) return unavailable();
    return nativeFetch(request);
  };
}
if (typeof window !== 'undefined') window.fetch = demoFetch(location.origin, window.fetch.bind(window));
