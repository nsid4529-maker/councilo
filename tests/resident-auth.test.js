import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizeResidentRequest, handleResidentAuth} from '../worker/resident-auth.js';
import {configuration, bytes, encode, hash, load, save} from '../worker/resident-auth-storage.js';
import {SyntheticAuthBucket} from './helpers/resident-auth-bucket.js';
const origin = 'https://borough.synthetic.test';
const issuer = 'https://identity.synthetic.test';
const time = 1800000000000;
const pair = await crypto.subtle.generateKey({name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'}, true, ['sign', 'verify']);
const jwk = {...await crypto.subtle.exportKey('jwk', pair.publicKey), kid: 'synthetic-key', alg: 'RS256', use: 'sig'};
function environment() {
  return {RESIDENT_AUTH_ORIGIN: origin, RESIDENT_OIDC_ISSUER: issuer,
    RESIDENT_OIDC_AUTHORIZATION_ENDPOINT: `${issuer}/authorize`, RESIDENT_OIDC_TOKEN_ENDPOINT: `${issuer}/token`,
    RESIDENT_OIDC_JWKS_URI: `${issuer}/keys`, RESIDENT_OIDC_CLIENT_ID: 'synthetic-borough',
    RESIDENT_AUTH_KEY: Buffer.alloc(32, 42).toString('base64'), VAULT_BUCKET: new SyntheticAuthBucket()};
}
const json = value => new Response(JSON.stringify(value), {headers: {'content-type': 'application/json'}});
const req = (path, options = {}) => new Request(`${origin}${path}`, options);
const cookieValue = (response, name) => response.headers.get('set-cookie').match(new RegExp(`${name}=([^;]*)`))[1];
async function fixture(overrides = {}, env = environment()) {
   const calls = []; let challenge; let nonce; let tick = time;
  const options = {now: () => tick, fetcher: async (url, init) => {
    calls.push(String(url));
    if (String(url) === `${issuer}/keys`) return json({keys: [jwk]});
    assert.equal(String(url), `${issuer}/token`); assert.equal(init.redirect, 'error');
    assert.equal(init.body.get('redirect_uri'), `${origin}/auth/callback`);
    assert.equal(await hash(init.body.get('code_verifier')), challenge);
    const claims = {iss: issuer, sub: 'synthetic-resident-a', aud: env.RESIDENT_OIDC_CLIENT_ID,
      nonce, iat: time / 1000, exp: time / 1000 + 7200, ...overrides};
    const unsigned = `${encode(bytes(JSON.stringify({alg: 'RS256', kid: 'synthetic-key'})))}.${encode(bytes(JSON.stringify(claims)))}`;
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, bytes(unsigned));
    return json({id_token: `${unsigned}.${encode(signature)}`});
  }};
  const start = await handleResidentAuth(req('/auth/start'), env, options);
  assert.equal(start.status, 302); const redirect = new URL(start.headers.get('location'));
  challenge = redirect.searchParams.get('code_challenge'); nonce = redirect.searchParams.get('nonce');
  const state = redirect.searchParams.get('state'); const loginCookie = `__Host-borough_login=${state}`;
  const callback = () => handleResidentAuth(req(`/auth/callback?code=synthetic-code&state=${state}`, {headers: {cookie: loginCookie}}), env, options);
  return {env, options, calls, state, start, callback, loginCookie, setTime: value => {tick = value;}};
}
async function signedIn(subject) {
  const f = await fixture(subject ? {sub: subject} : {}); const result = await f.callback(); assert.equal(result.status, 303);
  return {...f, result, cookie: `__Host-borough_session=${cookieValue(result, '__Host-borough_session')}`};
}
const identity = request => request.headers.get('oai-authenticated-user-id');
test('unconfigured auth never trusts supplied OpenAI identity or exposes credentials', async () => {
  const input = req('/api/session', {headers: {'oai-authenticated-user-id': 'forged', 'oai-authenticated-user-email': 'private@synthetic.test'}});
  const safe = await authorizeResidentRequest(input, {}); assert.equal(identity(safe), null);
  assert.equal(safe.headers.get('oai-authenticated-user-email'), null);
  assert.deepEqual(await (await handleResidentAuth(req('/auth/status'), {})).json(), {configured: false, authenticated: false});
  assert.equal((await handleResidentAuth(req('/auth/start'), {})).status, 503);
  assert.equal(await handleResidentAuth(req('/api/session'), {}), null);
});
test('OIDC PKCE login creates encrypted session and stable issuer/subject identity', async () => {
  const f = await signedIn(); const safe = await authorizeResidentRequest(req('/api/session', {headers: {cookie: f.cookie}}), f.env, f.options);
  assert.equal(identity(safe), `oidc:${await hash(`${issuer}\0synthetic-resident-a`)}`);
  assert.match(f.result.headers.get('set-cookie'), /Secure; HttpOnly; SameSite=Lax; Max-Age=3600/);
  assert.equal(f.result.headers.get('location'), `${origin}/index.html`);
  assert.equal(new URL(f.start.headers.get('location')).searchParams.get('scope'), 'openid');
  assert.equal(new URL(f.start.headers.get('location')).searchParams.get('code_challenge_method'), 'S256');
  assert.equal(new URL(f.start.headers.get('location')).searchParams.get('prompt'), 'select_account');
  assert.equal(JSON.stringify([...f.env.VAULT_BUCKET.objects]).includes('synthetic-resident-a'), false);
  assert.equal((await f.callback()).status, 400); assert.equal(f.calls.filter(url => url.endsWith('/token')).length, 1);
});
test('state binding, duplicate state and expired transaction fail before token exchange', async () => {
  const f = await fixture();
  for (const [query, cookie] of [[`state=${f.state}`, ''], ['state=wrong', f.loginCookie], [`state=${f.state}&state=${f.state}`, f.loginCookie]]) {
    assert.equal((await handleResidentAuth(req(`/auth/callback?code=x&${query}`, {headers: {cookie}}), f.env, f.options)).status, 400);
  }
  assert.equal(f.calls.length, 0); f.setTime(time + 601000); assert.equal((await f.callback()).status, 400); assert.equal(f.calls.length, 0);
});
test('concurrent callback replay admits exactly one session', async () => {
  const f = await fixture(); assert.deepEqual((await Promise.all([f.callback(), f.callback()])).map(value => value.status).sort(), [303, 400]);
});
for (const [name, claim] of Object.entries({nonce: {nonce: 'wrong'}, issuer: {iss: `${issuer}/wrong`}, audience: {aud: 'wrong'},
  multipleAudience: {aud: ['synthetic-borough', 'other']}, authorizedParty: {azp: 'wrong'}, expiry: {exp: time / 1000},
  futureIssued: {iat: time / 1000 + 61}, futureNotBefore: {nbf: time / 1000 + 61}, noSubject: {sub: ''}})) {
  test(`rejects identity token with invalid ${name}`, async () => { const f = await fixture(claim); assert.equal((await f.callback()).status, 400); });
}
test('session expiry, storage tampering and host mismatch fail closed', async () => {
  const f = await signedIn(); const request = req('/api/session', {headers: {cookie: f.cookie, 'oai-authenticated-user-id': 'forged'}});
  f.setTime(time + 3601000); assert.equal(identity(await authorizeResidentRequest(request, f.env, f.options)), null);
  f.setTime(time); const foreign = new Request('https://other.synthetic.test/api/session', {headers: request.headers});
  assert.equal(identity(await authorizeResidentRequest(foreign, f.env, f.options)), null);
  const key = [...f.env.VAULT_BUCKET.objects.keys()].find(key => key.includes('/session/'));
  f.env.VAULT_BUCKET.objects.get(key).value = '{"data":"tampered","iv":"tampered"}';
  assert.equal(identity(await authorizeResidentRequest(request, f.env, f.options)), null);
});
test('mutations need same-origin and logout revokes replay of the session cookie', async () => {
  const f = await signedIn();
  for (const external of [undefined, 'https://evil.synthetic.test']) {
    const headers = {cookie: f.cookie}; if (external) headers.origin = external;
    assert.equal(identity(await authorizeResidentRequest(req('/api/workspace', {method: 'POST', headers}), f.env, f.options)), null);
    assert.equal((await handleResidentAuth(req('/auth/logout', {method: 'POST', headers}), f.env, f.options)).status, 403);
  }
  const headers = {cookie: f.cookie, origin};
  assert.ok(identity(await authorizeResidentRequest(req('/api/workspace', {method: 'POST', headers}), f.env, f.options)));
  assert.equal((await handleResidentAuth(req('/auth/logout', {headers}), f.env, f.options)).status, 405);
  assert.equal((await handleResidentAuth(req('/auth/logout', {method: 'POST', headers}), f.env, f.options)).status, 303);
  assert.equal(identity(await authorizeResidentRequest(req('/api/session', {headers}), f.env, f.options)), null);
});
test('two subjects sharing email stay isolated in one store despite forged caller headers', async () => {
  const env = environment(); const results = [];
  for (const sub of ['synthetic-a', 'synthetic-b']) {
    const f = await fixture({sub, email: 'same@synthetic.test'}, env); const result = await f.callback();
    const cookie = `__Host-borough_session=${cookieValue(result, '__Host-borough_session')}`;
    const request = req('/api/session', {headers: {cookie, 'oai-authenticated-user-id': 'forged',
      'oai-authenticated-user-email': 'same@synthetic.test'}});
    const authorized = await authorizeResidentRequest(request, env, f.options);
    assert.equal(identity(authorized), `oidc:${await hash(`${issuer}\0${sub}`)}`);
    assert.equal(authorized.headers.get('oai-authenticated-user-email'), null); results.push(identity(authorized));
  }
  assert.notEqual(results[0], results[1]);
});
test('invalid endpoint configurations stay disabled and cannot become open redirects', async () => {
  const env = environment(); assert.ok(configuration(env));
  for (const changes of [{RESIDENT_AUTH_ORIGIN: 'http://localhost'}, {RESIDENT_AUTH_ORIGIN: `${origin}/`},
    {RESIDENT_OIDC_TOKEN_ENDPOINT: 'https://attacker.synthetic.test/token'}, {RESIDENT_OIDC_JWKS_URI: `${issuer}/keys?x=y`},
    {RESIDENT_AUTH_KEY: 'bad'}, {RESIDENT_OIDC_CLIENT_ID: ''}]) assert.equal(configuration({...env, ...changes}), null);
  const f = await fixture(); const result = await handleResidentAuth(req('/auth/start?return_to=https://evil.synthetic.test'), f.env, f.options);
  assert.equal(new URL(result.headers.get('location')).searchParams.get('redirect_uri'), `${origin}/auth/callback`);
});
test('stored PKCE verifier tampering fails issuer exchange and leaves login consumed', async () => {
  const f = await fixture(); const config = configuration(f.env); const old = await load(config, 'login', f.state);
  await save(config, 'login', f.state, {...old.value, verifier: 'wrong'}, old);
  assert.equal((await f.callback()).status, 400); assert.equal((await f.callback()).status, 400);
});

test('duplicate signing keys, signature tampering and oversized provider responses are rejected', async () => {
  for (const mode of ['duplicate', 'signature', 'oversize', 'algorithm']) {
    const f = await fixture(); const original = f.options.fetcher;
    f.options.fetcher = async (url, init) => {
      const reply = await original(url, init); const body = await reply.json();
      if (String(url).endsWith('/keys') && mode === 'duplicate') body.keys.push(body.keys[0]);
      if (body.id_token && mode === 'signature') {
        const parts = body.id_token.split('.'); parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1); body.id_token = parts.join('.');
      }
      if (body.id_token && mode === 'algorithm') {
        const parts = body.id_token.split('.'); parts[0] = encode(bytes(JSON.stringify({alg: 'none', kid: 'synthetic-key'}))); body.id_token = parts.join('.');
      }
      if (body.id_token && mode === 'oversize') body.padding = 'x'.repeat(70000);
      return json(body);
    };
    assert.equal((await f.callback()).status, 400, mode);
  }
});
test('encrypted session cannot be relocated, duplicated cookie is rejected and config changes invalidate it', async () => {
  const f = await signedIn(); const config = configuration(f.env); const token = f.cookie.split('=')[1];
  const originalKey = `resident-auth/v1/session/${await hash(token)}`;
  const replacement = 'A'.repeat(43); const changedKey = `resident-auth/v1/session/${await hash(replacement)}`;
  f.env.VAULT_BUCKET.objects.set(changedKey, f.env.VAULT_BUCKET.objects.get(originalKey));
  const cookies = [`__Host-borough_session=${replacement}`, `${f.cookie}; ${f.cookie}`];
  for (const cookie of cookies) assert.equal(identity(await authorizeResidentRequest(req('/api/session', {headers: {cookie}}), f.env, f.options)), null);
  for (const env of [{...f.env, RESIDENT_OIDC_ISSUER: `${issuer}/other`}, {...f.env, RESIDENT_OIDC_CLIENT_ID: 'changed-client'}]) {
    assert.equal(identity(await authorizeResidentRequest(req('/api/session', {headers: {cookie: f.cookie}}), env, f.options)), null);
  }
  assert.ok((await load(config, 'session', token)).value.subject);
});
test('identity provider network failure returns no sensitive exception and consumes the transaction', async () => {
  const f = await fixture(); f.options.fetcher = async () => {throw new Error('synthetic secret must not leak');};
  const result = await f.callback(); assert.equal(result.status, 400);
  assert.equal((await result.text()).includes('synthetic secret'), false);
  assert.equal((await f.callback()).status, 400);
});
