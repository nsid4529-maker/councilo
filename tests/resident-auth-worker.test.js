import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {bundleWorker} from '../scripts/bundle-worker.mjs';
import {configuration, hash, random, save} from '../worker/resident-auth-storage.js';
import {SyntheticBucket as FakeR2} from './helpers/synthetic-bucket.js';

const source = await bundleWorker({entryPoint: fileURLToPath(new URL('../worker/index.js', import.meta.url)), assets: {}});
const worker = (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default;
const origin = 'https://borough.synthetic.test';
const issuer = 'https://identity.synthetic.test';
function environment() {
  return {RESIDENT_AUTH_ORIGIN: origin, RESIDENT_OIDC_ISSUER: issuer,
    RESIDENT_OIDC_AUTHORIZATION_ENDPOINT: `${issuer}/authorize`, RESIDENT_OIDC_TOKEN_ENDPOINT: `${issuer}/token`,
    RESIDENT_OIDC_JWKS_URI: `${issuer}/keys`, RESIDENT_OIDC_CLIENT_ID: 'synthetic-borough',
    RESIDENT_AUTH_KEY: Buffer.alloc(32, 42).toString('base64'),
    VAULT_ENCRYPTION_KEY: Buffer.alloc(32, 17).toString('base64'), VAULT_BUCKET: new FakeR2()};
}
async function resident(env, subject) {
  const token = random();
  // OIDC signature/nonce exchange is covered separately; this seam writes a real encrypted session, never a request identity header.
  await save(configuration(env), 'session', token, {subject, expires: Math.floor(Date.now() / 1000) + 600});
  return {cookie: `__Host-borough_session=${token}`, userId: `oidc:${await hash(`${issuer}\0${subject}`)}`};
}
async function call(env, path, person, method = 'GET', body, extraHeaders = {}) {
  const request = new Request(origin + path, {method, headers: {origin, 'content-type': 'application/json',
    ...(person ? {cookie: person.cookie} : {}), ...extraHeaders}, ...(body === undefined ? {} : {body: JSON.stringify(body)})});
  const response = await worker.fetch(request, env);
  const text = await response.text();
  return {status: response.status, headers: response.headers, data: text ? JSON.parse(text) : null};
}
const profile = (identityScope, fullName) => ({identityScope, revision: null,
  accounts: {newham: {fullName, accountReference: 'SYNTHETIC-SAME-REFERENCE'}},
  consent: {storage: true, agentRead: false, version: '2026-12-03'}});

test('bundled worker authenticates two encrypted sessions and isolates actual vault records in one bucket', async () => {
  const env = environment(), a = await resident(env, 'synthetic-A'), b = await resident(env, 'synthetic-B');
  const sessions = await Promise.all([call(env, '/api/session', a), call(env, '/api/session', b)]);
  for (const {status, data} of sessions) {
    assert.equal(status, 200); assert.equal(data.authenticated, true);
    assert.equal(data.authAvailable, true); assert.equal(data.authMode, 'resident-oidc');
  }
  const [scopeA, scopeB] = sessions.map(result => result.data.identityScope);
  assert.notEqual(scopeA, scopeB);
  assert.equal((await call(env, '/api/vault', a, 'PUT', profile(scopeA, 'Synthetic Resident A'))).status, 200);
  const unseen = await call(env, '/api/vault', b, 'GET', undefined,
    {'oai-authenticated-user-id': a.userId, 'oai-authenticated-user-email': 'shared@synthetic.test'});
  assert.equal(unseen.status, 200); assert.equal(unseen.data.record, null); assert.equal(unseen.data.identityScope, scopeB);
  assert.equal((await call(env, '/api/vault', b, 'PUT', profile(scopeB, 'Synthetic Resident B'))).status, 200);
  for (const [person, name, scope] of [[a, 'Synthetic Resident A', scopeA], [b, 'Synthetic Resident B', scopeB]]) {
    const read = await call(env, '/api/vault', person);
    assert.equal(read.data.record.accounts.newham.fullName, name); assert.equal(read.data.identityScope, scope);
  }
  const before = env.VAULT_BUCKET.serial;
  const stale = await call(env, '/api/vault', b, 'PUT', profile(scopeA, 'Synthetic stale A draft'),
    {'oai-authenticated-user-id': a.userId});
  assert.equal(stale.status, 409); assert.equal(stale.data.code, 'IDENTITY_CHANGED');
  assert.equal(env.VAULT_BUCKET.serial, before);
  assert.equal((await call(env, '/api/vault', b)).data.record.accounts.newham.fullName, 'Synthetic Resident B');
  assert.equal((await call(env, '/api/vault', a)).data.record.accounts.newham.fullName, 'Synthetic Resident A');
  for (const item of env.VAULT_BUCKET.objects.values()) {
    assert(!item.value.includes('Synthetic Resident')); assert(!item.value.includes('SYNTHETIC-SAME-REFERENCE'));
  }
});

test('worker strips forged host headers before every private API and MCP route without a session', async () => {
  const env = environment(), a = await resident(env, 'synthetic-A');
  const headers = {'oai-authenticated-user-id': a.userId, 'oai-authenticated-user-email': 'shared@synthetic.test'};
  const before = env.VAULT_BUCKET.serial;
  for (const path of ['/api/workspace', '/api/vault', '/api/documents', '/api/council-snapshot?council=newham', '/api/payment-reminders']) {
    assert.equal((await call(env, path, null, 'GET', undefined, headers)).status, 401, path);
  }
  for (const path of ['/api/calls/suggest', '/api/agent/plan', '/api/documents/suggest']) {
    assert.equal((await call(env, path, null, 'POST', {}, headers)).status, 401, path);
  }
  const rpc = {jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: 'read_saved_council_details', arguments: {council: 'newham'}}};
  assert.equal((await call(env, '/mcp', null, 'POST', rpc, headers)).status, 401);
  const session = await call(env, '/api/session', null, 'GET', undefined, headers);
  assert.equal(session.data.authenticated, false); assert.equal(session.data.identityScope, null);
  assert.equal(env.VAULT_BUCKET.serial, before);
});

test('bundled logout requires POST and same origin, then replayed session cannot read saved data', async () => {
  const env = environment(), a = await resident(env, 'synthetic-A');
  assert.equal((await call(env, '/auth/logout', a)).status, 405);
  assert.equal((await call(env, '/auth/logout', a, 'POST', undefined, {origin: 'https://other.synthetic.test'})).status, 403);
  assert.equal((await call(env, '/api/session', a)).data.authenticated, true);
  const result = await call(env, '/auth/logout', a, 'POST');
  assert.equal(result.status, 303); assert.match(result.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await call(env, '/api/session', a)).data.authenticated, false);
  assert.equal((await call(env, '/api/vault', a, 'GET', undefined, {'oai-authenticated-user-id': a.userId})).status, 401);
});

test('unconfigured worker exposes the free-check fallback and never accepts legacy identity headers', async () => {
  const env = {VAULT_BUCKET: new FakeR2(), VAULT_ENCRYPTION_KEY: Buffer.alloc(32, 17).toString('base64')};
  const headers = {'oai-authenticated-user-id': 'legacy-synthetic-resident'};
  const session = await call(env, '/api/session', null, 'GET', undefined, headers);
  assert.equal(session.status, 200); assert.equal(session.data.authAvailable, false);
  assert.equal(session.data.authMode, 'unconfigured'); assert.equal(session.data.authenticated, false);
  assert.equal((await call(env, '/api/vault', null, 'GET', undefined, headers)).status, 401);
  const start = await call(env, '/auth/start');
  assert.equal(start.status, 503); assert.match(start.data.error, /free check without an account/);
  assert.equal(env.VAULT_BUCKET.objects.size, 0);
});
