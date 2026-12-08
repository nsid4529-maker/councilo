import {configuration, cookie, hash, load, now, random, readCookie, response, save} from './resident-auth-storage.js';
import {exchangeIdentity} from './resident-auth-oidc.js';
import {AuthStartError, reserveAuthStart} from './resident-auth-limits.js';
export const residentAuthConfigured = env => Boolean(configuration(env));
const SESSION = '__Host-borough_session';
const LOGIN = '__Host-borough_login';
const mutation = request => !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
const sameOrigin = (request, config) => request.headers.get('origin') === config.origin && request.headers.get('sec-fetch-site') !== 'cross-site';
async function session(request, config, options) {
  if (!config || new URL(request.url).origin !== config.origin) return null;
  const token = readCookie(request, SESSION);
  const record = await load(config, 'session', token);
  if (!record || record.value.expires <= now(options) || record.value.revoked || typeof record.value.subject !== 'string') return null;
  return {token, record};
}
export async function authorizeResidentRequest(request, env, options = {}) {
  const headers = new Headers(request.headers);
  for (const name of [...headers.keys()]) if (name.startsWith('oai-authenticated-')) headers.delete(name);
  try {
    const config = configuration(env);
    const active = await session(request, config, options);
    if (active && (!mutation(request) || sameOrigin(request, config))) {
      headers.set('oai-authenticated-user-id', `oidc:${await hash(`${config.issuer}\0${active.record.value.subject}`)}`);
    }
  } catch { /* Invalid, unavailable or tampered sessions never inherit a caller's identity. */ }
  return new Request(request, {headers});
}
async function start(config, options) {
  await reserveAuthStart(config, options);
  const state = random();
  const transaction = {verifier: random(), nonce: random(), expires: now(options) + 600};
  await save(config, 'login', state, transaction);
  const target = new URL(config.endpoints[0]);
  target.search = new URLSearchParams({response_type: 'code', scope: 'openid', prompt: 'select_account', client_id: config.client,
    redirect_uri: `${config.origin}/auth/callback`, state, nonce: transaction.nonce,
    code_challenge: await hash(transaction.verifier), code_challenge_method: 'S256'}).toString();
  return response('', 302, {location: target.href, 'set-cookie': cookie(LOGIN, state, 600)});
}
async function callback(request, config, options) {
  const query = new URL(request.url).searchParams;
  const state = query.get('state');
  const code = query.get('code');
  if (!state || state !== readCookie(request, LOGIN) || query.getAll('state').length !== 1 ||
      query.getAll('code').length !== 1 || !code || code.length > 4096 || query.has('error') ||
      (query.has('iss') && (query.getAll('iss').length !== 1 || query.get('iss') !== config.issuer))) throw new Error('Invalid login callback');
  const pending = await load(config, 'login', state);
  if (!pending || pending.value.revoked || pending.value.expires <= now(options)) throw new Error('Login expired');
  // Consume before exchange so concurrent callbacks cannot replay one authorization code.
  await save(config, 'login', state, {revoked: true, expires: pending.value.expires}, pending);
  const identity = await exchangeIdentity(config, code, pending.value, options);
  const token = random();
  await save(config, 'session', token, identity);
  const result = response('', 303, {location: `${config.origin}/index.html`, 'set-cookie': cookie(SESSION, token, identity.expires - now(options))});
  result.headers.append('set-cookie', cookie(LOGIN, '', 0));
  return result;
}
export async function handleResidentAuth(request, env, options = {}) {
  const path = new URL(request.url).pathname;
  if (!path.startsWith('/auth/')) return null;
  const methods = {'/auth/status': 'GET', '/auth/start': 'GET', '/auth/callback': 'GET', '/auth/logout': 'POST'};
  if (!methods[path]) return response({error: 'Not found.'}, 404);
  if (request.method !== methods[path]) return response({error: 'Method not allowed.'}, 405, {allow: methods[path]});
  const config = configuration(env);
  if (path === '/auth/status') {
    try { return response({configured: Boolean(config), authenticated: Boolean(await session(request, config, options))}); }
    catch { return response({configured: Boolean(config), authenticated: false}); }
  }
  if (!config) return response({error: 'Resident sign-in is not configured yet. You can still use the free check without an account.'}, 503);
  if (new URL(request.url).origin !== config.origin ||
      (request.headers.has('origin') && request.headers.get('origin') !== config.origin)) {
    return response({error: 'Open Councilo on its configured address.'}, 403);
  }
  try {
    if (path === '/auth/start') return await start(config, options);
    if (path === '/auth/callback') return await callback(request, config, options);
    if (!sameOrigin(request, config)) return response({error: 'Open Councilo before signing out.'}, 403);
    const active = await session(request, config, options);
    if (active) await save(config, 'session', active.token, {revoked: true, expires: active.record.value.expires}, active.record);
    return response('', 303, {location: `${config.origin}/index.html`, 'set-cookie': cookie(SESSION, '', 0)});
  } catch (error) {
    if (error instanceof AuthStartError) return response({error:error.message}, error.status, {'retry-after':String(error.retryAfter)});
    return response({error: 'Sign-in could not be completed. Please start again.'}, 400, {'set-cookie': cookie(LOGIN, '', 0)});
  }
}
