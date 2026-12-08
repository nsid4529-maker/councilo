const encoder = new TextEncoder();
export const bytes = value => encoder.encode(value);
export const encode = value => btoa(String.fromCharCode(...new Uint8Array(value))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
export function decode(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid encoding');
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), character => character.charCodeAt(0));
}
export const hash = async value => encode(await crypto.subtle.digest('SHA-256', bytes(value)));
export const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export const now = options => Math.floor((options.now?.() ?? Date.now()) / 1000);
export const cookie = (name, value, age) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
export function readCookie(request, name) {
  const matches = (request.headers.get('cookie') || '').split(';').map(part => part.trim()).filter(part => part.startsWith(`${name}=`));
  const value = matches.length === 1 ? matches[0].slice(name.length + 1) : '';
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
export function configuration(env) {
  try {
    const origin = new URL(env.RESIDENT_AUTH_ORIGIN);
    const issuer = new URL(env.RESIDENT_OIDC_ISSUER);
    if (origin.protocol !== 'https:' || origin.origin !== env.RESIDENT_AUTH_ORIGIN ||
        issuer.protocol !== 'https:' || issuer.username || issuer.password || issuer.hash || issuer.search) return null;
    const endpoints = ['AUTHORIZATION_ENDPOINT', 'TOKEN_ENDPOINT', 'JWKS_URI'].map(name => new URL(env[`RESIDENT_OIDC_${name}`]));
    if (endpoints.some(url => url.origin !== issuer.origin || url.username || url.password || url.search || url.hash)) return null;
    const client = env.RESIDENT_OIDC_CLIENT_ID;
    if (typeof client !== 'string' || !client.length || client.length > 256 || /[\x00-\x1f]/.test(client)) return null;
    const rawKey = Uint8Array.from(atob(env.RESIDENT_AUTH_KEY), character => character.charCodeAt(0));
    if (rawKey.length !== 32 || btoa(String.fromCharCode(...rawKey)) !== env.RESIDENT_AUTH_KEY ||
        !env.VAULT_BUCKET?.get || !env.VAULT_BUCKET?.put) return null;
    return {origin: origin.origin, issuer: env.RESIDENT_OIDC_ISSUER, client, endpoints, rawKey,
      bucket: env.VAULT_BUCKET, secret: env.RESIDENT_OIDC_CLIENT_SECRET};
  } catch { return null; }
}
async function storage(config, kind, token) {
  const name = `resident-auth/v1/${kind}/${await hash(token)}`;
  return storageAt(config, name);
}
async function storageAt(config, name) {
  const key = await crypto.subtle.importKey('raw', config.rawKey, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return {name, key, additionalData: bytes(`${config.origin}\0${config.issuer}\0${config.client}\0${name}`)};
}
export async function load(config, kind, token) {
  if (!token) return null;
  const context = await storage(config, kind, token);
  return readAt(config, context);
}
export async function loadAuthObject(config, name) {
  if (!/^resident-auth\/v1\/(login|session)\/[A-Za-z0-9_-]{43}$/.test(name)) throw new Error('Invalid authentication key');
  return readAt(config, await storageAt(config, name));
}
async function readAt(config, context) {
  const object = await config.bucket.get(context.name);
  if (!object || object.size > 16384) return null;
  const envelope = JSON.parse(await object.text());
  const plain = await crypto.subtle.decrypt(
    {name: 'AES-GCM', iv: decode(envelope.iv), additionalData: context.additionalData}, context.key, decode(envelope.data));
  return {value: JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(plain)), etag: object.etag};
}
export async function save(config, kind, token, value, previous) {
  const context = await storage(config, kind, token);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: context.additionalData}, context.key, bytes(JSON.stringify(value)));
  const result = await config.bucket.put(context.name, JSON.stringify({iv: encode(iv), data: encode(data)}), {
    onlyIf: previous ? {etagMatches: previous.etag} : {etagDoesNotMatch: '*'}
  });
  if (!result) throw new Error('Authentication transaction already used');
}
export function response(value, status = 200, headers = {}) {
  return new Response(typeof value === 'string' ? value : JSON.stringify(value), {status, headers: {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, private',
    'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'", ...headers
  }});
}
