import {ASSETS} from 'borough:assets';
import {handleCallImport} from './call-import.js';
import {handleDocumentSuggestions} from './document-suggestions.js';
import {handleDocuments} from './documents.js';
import {handleWorkspace} from './workspace.js';
import {handlePaymentReminders, reminderMcp} from './payment-reminders.js';
import {handlePlanner} from './planner.js';
import {handleVault} from './vault.js';
import {authorizeResidentRequest, handleResidentAuth, residentAuthConfigured} from './resident-auth.js';

async function handleRequest(request, env) {
  const path = new URL(request.url).pathname;
  const authResponse = await handleResidentAuth(request, env);
  if (authResponse) return authResponse;
  if (path.startsWith('/api/') || path === '/mcp') {
    request = await authorizeResidentRequest(request, env);
    const response = (
      (await handleCallImport(request, env)) ||
      (await handleDocumentSuggestions(request, env)) ||
      (await handleDocuments(request, env)) ||
      (await handleWorkspace(request, env)) ||
      (await handlePaymentReminders(request, env)) ||
      (await handlePlanner(request, env)) ||
      (await handleVault(request, env, reminderMcp(request, env))) ||
      new Response('Not found', {status: 404})
    );
    if (path === '/api/session' && response.ok) {
      const authAvailable = residentAuthConfigured(env);
      return new Response(JSON.stringify({...await response.json(), authAvailable,
        authMode: authAvailable ? 'resident-oidc' : 'unconfigured'}), response);
    }
    return response;
  }
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response('Method not allowed', {status: 405});
  }
  const assetPath = path === '/' ? '/free-check.html' : path;
  const asset = Object.hasOwn(ASSETS, assetPath) ? ASSETS[assetPath] : null;
  if (!asset) return new Response('Not found', {status: 404});
  const body =
    request.method === 'HEAD'
      ? null
      : asset.binary
        ? Uint8Array.from(atob(asset.body), character =>
            character.charCodeAt(0)
          )
        : asset.body;
  return new Response(body, {
    headers: {
      'Content-Type': asset.type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self'\
 blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://chatgpt.com"
    }
  });
}

export default {
  async fetch(request, env) {
    try {
      return await handleRequest(request, env);
    } catch {
      const requestId = crypto.randomUUID();
      // Never log the request, resident identity, exception text, or secrets.
      console.log(JSON.stringify({event: 'request_failed', status: 500, requestId}));
      return new Response(JSON.stringify({error: 'Councilo could not complete this request. Please try again.'}), {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store, private',
          'X-Content-Type-Options': 'nosniff',
          'X-Request-Id': requestId,
          'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"
        }
      });
    }
  }
};
