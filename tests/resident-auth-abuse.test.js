import test from 'node:test';
import assert from 'node:assert/strict';
import {handleResidentAuth, authorizeResidentRequest} from '../worker/resident-auth.js';
import {configuration, hash, load, loadAuthObject, save} from '../worker/resident-auth-storage.js';
import {AUTH_STARTS_PER_MINUTE, AUTH_STARTS_PER_DAY} from '../worker/resident-auth-limits.js';
import {SyntheticAuthBucket} from './helpers/resident-auth-bucket.js';
const origin = 'https://borough.synthetic.test', issuer = 'https://identity.synthetic.test', time = 1800000000000;
function fixture() {
  const bucket = new SyntheticAuthBucket();
  const env = {RESIDENT_AUTH_ORIGIN:origin, RESIDENT_OIDC_ISSUER:issuer,
    RESIDENT_OIDC_AUTHORIZATION_ENDPOINT:`${issuer}/authorize`, RESIDENT_OIDC_TOKEN_ENDPOINT:`${issuer}/token`,
    RESIDENT_OIDC_JWKS_URI:`${issuer}/keys`, RESIDENT_OIDC_CLIENT_ID:'synthetic-borough',
    RESIDENT_AUTH_KEY:Buffer.alloc(32, 42).toString('base64'), VAULT_BUCKET:bucket};
  const config = configuration(env);
  const start = (tick = time, headers = {}) => handleResidentAuth(new Request(`${origin}/auth/start`, {headers}), env, {now:() => tick});
  return {bucket, env, config, start};
}
const loginKeys = bucket => [...bucket.objects.keys()].filter(key => key.includes('/login/'));
const token = index => String(index).padStart(43, 'a');

test('concurrent anonymous starts cannot exceed shared quota by spoofing client headers', async () => {
  const f = fixture();
  const replies = await Promise.all(Array.from({length:80}, (_, i) => f.start(time, {
    'cf-connecting-ip':`192.0.2.${i}`, 'x-forwarded-for':`198.51.100.${i}`, cookie:`fake=${i}`
  })));
  const admitted = replies.filter(reply => reply.status === 302).length;
  assert.ok(admitted > 0 && admitted <= AUTH_STARTS_PER_MINUTE);
  assert.ok(replies.every(reply => [302, 429, 503].includes(reply.status)));
  assert.equal(loginKeys(f.bucket).length, admitted);
  assert.equal(f.bucket.objects.size, admitted + 1);
  assert.ok((await load(f.config, 'limits', 'login-start')).value.minuteCount <= AUTH_STARTS_PER_MINUTE);
});

test('minute and daily budgets survive fresh requests; rollback of the clock cannot reset them', async () => {
  const f = fixture();
  for (let i = 0; i < AUTH_STARTS_PER_MINUTE; i++) assert.equal((await f.start()).status, 302);
  const denied = await f.start(); assert.equal(denied.status, 429);
  assert.equal(denied.headers.get('retry-after'), '60');
  assert.equal((await f.start(time - 60000)).status, 429);
  assert.equal((await f.start(time + 60000)).status, 302);
  for (let i = AUTH_STARTS_PER_MINUTE + 1; i < AUTH_STARTS_PER_DAY; i++)
    assert.equal((await f.start(time + Math.floor(i / AUTH_STARTS_PER_MINUTE) * 60000)).status, 302);
  assert.equal((await f.start(time + 3600000)).status, 429);
  assert.equal((await f.start(time + 86400000)).status, 302);
});

test('abandoned and cancelled sign-ins expire and are removed; old callbacks stay unusable', async () => {
  const f = fixture(); let exchanges = 0;
  const first = await f.start(); const state = new URL(first.headers.get('location')).searchParams.get('state');
  const cookie = `__Host-borough_login=${state}`;
  const cancelled = await handleResidentAuth(new Request(`${origin}/auth/callback?state=${state}&error=access_denied`, {headers:{cookie}}), f.env,
    {now:() => time, fetcher:async () => {exchanges++; throw new Error('must not exchange');}});
  assert.equal(cancelled.status, 400);
  assert.ok(await load(f.config, 'login', state));
  assert.equal((await f.start(time + 601000)).status, 302);
  assert.equal(await load(f.config, 'login', state), null);
  const late = await handleResidentAuth(new Request(`${origin}/auth/callback?state=${state}&code=synthetic`, {headers:{cookie}}), f.env,
    {now:() => time + 601000, fetcher:async () => {exchanges++; throw new Error('must not exchange');}});
  assert.equal(late.status, 400); assert.equal(exchanges, 0);
});

test('bounded cleanup traverses expired records, preserves active sessions and unrelated data', async () => {
  const f = fixture();
  for (let i = 0; i < 75; i++) await save(f.config, i % 2 ? 'login' : 'session', token(i), {expires:time / 1000 - 1});
  await save(f.config, 'session', token(100), {expires:time / 1000 + 3600, subject:'synthetic-active'});
  await save(f.config, 'session', token(101), {revoked:true}); // Old revocation records have no expiry.
  f.bucket.objects.set('vault/v1/private-synthetic', {value:'synthetic only', etag:'foreign'});
  for (let i = 0; i < 5; i++) assert.equal((await f.start()).status, 302);
  assert.equal(f.bucket.deleted.length, 76);
  assert.equal((await load(f.config, 'session', token(100))).value.subject, 'synthetic-active');
  assert.ok(f.bucket.objects.has('vault/v1/private-synthetic'));
  assert.ok(f.bucket.lists.every(page => page.limit === 32 && page.prefix === 'resident-auth/v1/'));
  assert.ok(f.bucket.lists.some(page => page.cursor));
  const authorized = await authorizeResidentRequest(new Request(`${origin}/api/workspace`, {headers:{cookie:`__Host-borough_session=${token(100)}`}}), f.env, {now:() => time});
  assert.ok(authorized.headers.get('oai-authenticated-user-id'));
});

test('cleanup cannot decrypt relocated ciphertext or delete outside the auth namespace', async () => {
  const f = fixture(); await save(f.config, 'login', token(1), {expires:time / 1000 - 1});
  const original = `resident-auth/v1/login/${await hash(token(1))}`;
  const relocated = `resident-auth/v1/session/${await hash(token(2))}`;
  f.bucket.objects.set(relocated, f.bucket.objects.get(original));
  await assert.rejects(() => loadAuthObject(f.config, 'vault/v1/private'));
  await assert.rejects(() => loadAuthObject(f.config, relocated));
  assert.equal((await f.start()).status, 302);
  assert.equal(f.bucket.objects.has(original), false);
  assert.equal(f.bucket.objects.has(relocated), true);
});

test('missing cleanup capability and storage failures fail closed without exposing details', async () => {
  for (const mode of ['list-missing', 'delete-missing', 'list-failure', 'list-invalid', 'delete-failure', 'quota-tampered']) {
    const f = fixture();
    if (mode === 'list-missing') f.bucket.list = undefined;
    if (mode === 'delete-missing') f.bucket.delete = undefined;
    if (mode === 'list-failure') f.bucket.list = async () => {throw new Error('synthetic-secret');};
    if (mode === 'list-invalid') f.bucket.list = async () => ({objects:[], truncated:true});
    if (mode === 'delete-failure') {
      await save(f.config, 'session', token(1), {revoked:true});
      f.bucket.delete = async () => {throw new Error('synthetic-secret');};
    }
    if (mode === 'quota-tampered') await save(f.config, 'limits', 'login-start', {minuteCount:-100});
    const reply = await f.start(); assert.equal(reply.status, 503, mode);
    assert.equal(loginKeys(f.bucket).length, 0, mode);
    assert.equal((await reply.text()).includes('synthetic-secret'), false);
  }
});

test('cleanup deletion prevents stale CAS from recreating an expired record', async () => {
  const f = fixture(); await save(f.config, 'login', token(1), {expires:time / 1000 - 1});
  const previous = await load(f.config, 'login', token(1));
  await f.start();
  await assert.rejects(() => save(f.config, 'login', token(1), {revoked:true}, previous));
  assert.equal(await load(f.config, 'login', token(1)), null);
});

test('limiter or cleanup outage never prevents an existing resident from signing out', async () => {
  const f = fixture(); await save(f.config, 'session', token(1), {subject:'synthetic-resident', expires:time / 1000 + 3600});
  f.bucket.list = undefined;
  const headers = {cookie:`__Host-borough_session=${token(1)}`, origin};
  const options = {now:() => time};
  const status = () => handleResidentAuth(new Request(`${origin}/auth/status`, {headers}), f.env, options);
  assert.equal((await (await status()).json()).authenticated, true);
  assert.equal((await f.start()).status, 503);
  const logout = await handleResidentAuth(new Request(`${origin}/auth/logout`, {method:'POST', headers}), f.env, options);
  assert.equal(logout.status, 303);
  assert.equal((await (await status()).json()).authenticated, false);
});
