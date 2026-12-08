import {boundedJSON} from './shared.js';
import {bytes, decode, now} from './resident-auth-storage.js';

async function fetchJSON(url, init, options) {
  const response = await (options.fetcher || fetch)(url, {...init, redirect: 'error', signal: AbortSignal.timeout(10000)});
  if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') || '')) throw new Error('Identity provider unavailable');
  return boundedJSON(response, 65536);
}
function jsonPart(value) {
  return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(decode(value)));
}
export async function exchangeIdentity(config, code, transaction, options) {
  const body = new URLSearchParams({grant_type: 'authorization_code', code,
    redirect_uri: `${config.origin}/auth/callback`, client_id: config.client, code_verifier: transaction.verifier});
  if (config.secret) body.set('client_secret', config.secret);
  const tokens = await fetchJSON(config.endpoints[1], {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'}, body}, options);
  if (typeof tokens.id_token !== 'string' || tokens.id_token.length > 16384) throw new Error('Missing identity token');
  const parts = tokens.id_token.split('.');
  if (parts.length !== 3) throw new Error('Invalid identity token');
  const header = jsonPart(parts[0]);
  const claims = jsonPart(parts[1]);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid ||
      header.crit || header.jku || header.jwk || header.x5u) throw new Error('Unsupported signing key');
  const jwks = await fetchJSON(config.endpoints[2], {headers: {accept: 'application/json'}}, options);
  if (!Array.isArray(jwks.keys) || jwks.keys.length > 16) throw new Error('Invalid signing keys');
  const keys = jwks.keys.filter(key => key.kid === header.kid);
  const jwk = keys[0];
  if (keys.length !== 1 || jwk.kty !== 'RSA' || (jwk.alg && jwk.alg !== 'RS256') ||
      (jwk.use && jwk.use !== 'sig') || jwk.d || decode(jwk.n).length < 256) throw new Error('Invalid signing key');
  const key = await crypto.subtle.importKey('jwk', jwk, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['verify']);
  if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(parts[2]), bytes(`${parts[0]}.${parts[1]}`))) throw new Error('Invalid identity signature');
  const time = now(options);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== config.issuer || !audience.includes(config.client) ||
      (audience.length > 1 && claims.azp !== config.client) ||
      (claims.azp && claims.azp !== config.client)) throw new Error('Invalid identity audience');
  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255 ||
      /[\x00-\x1f]/.test(claims.sub) || claims.nonce !== transaction.nonce) throw new Error('Invalid resident identity');
  if (!Number.isFinite(claims.exp) || claims.exp <= time || !Number.isFinite(claims.iat) ||
      claims.iat > time + 60 || claims.iat > claims.exp ||
      (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > time + 60))) throw new Error('Expired identity token');
  return {subject: claims.sub, expires: Math.min(claims.exp, time + 3600)};
}
