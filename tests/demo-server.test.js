import test from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createDemoServer} from '../scripts/demo.mjs';
import {ASSET_TYPES} from '../scripts/assets.mjs';

async function demo(t) {
  const server = createDemoServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {server.close(resolve); server.closeAllConnections();}));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = (path, method = 'GET', body, headers = {}) => fetch(origin + path, {
    method, headers: {origin, 'content-type': 'application/json', ...headers},
    ...(body === undefined ? {} : {body: JSON.stringify(body)})
  });
  return {origin, call};
}
test('demo opens the real app, saves edits, rejects stale writes and resets only ephemeral examples', async t => {
  const {call} = await demo(t);
  const page = await call('/'); const html = await page.text();
  assert(html.indexOf('/__demo__/client.js') < html.indexOf('./resident-entry.js'));
  assert((await (await call('/index.html')).text()).includes('./app.js'));
  assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/);
  const loaded = await (await call('/api/workspace')).json();
  loaded.workspace.accounts.newham.cases[0].notes += '\nSynthetic browser edit.';
  const body = {workspace: loaded.workspace, revision: loaded.revision, identityScope: loaded.identityScope, storageConsent: true};
  assert.equal((await call('/api/workspace', 'PUT', body)).status, 200);
  assert.equal((await call('/api/workspace', 'PUT', body)).status, 409);
  assert.deepEqual((await (await call('/api/workspace')).json()).workspace, loaded.workspace);
  assert.equal((await (await call('/api/documents')).json()).documents.length, 2);
  assert.equal((await call('/__demo__/reset', 'POST')).status, 200);
  const reset = await (await call('/api/workspace')).json();
  assert(!reset.workspace.accounts.newham.cases[0].notes.includes('browser edit'));
  assert.notEqual(reset.identityScope, loaded.identityScope);
  assert.equal((await call('/api/workspace', 'PUT', body)).status, 409);
});
test('demo denies cross-origin writes, spoofed host, external handlers and private files', async t => {
  const {call, origin} = await demo(t);
  for (const path of ['/api/agent/plan', '/api/agent/move-context', '/api/calls/suggest', '/api/documents/suggest', '/api/payment-reminders', '/api/payment-reminders/test', '/mcp', '/signin-with-chatgpt']) {
    assert.equal((await call(path, 'POST', {})).status, 503, path);
  }
  for (const path of ['/scripts/demo.mjs', '/worker/vault.js', '/production/STATE.json', '/package.json', '/.env', '/payment-reminders-sw.js']) assert.equal((await call(path)).status, 404);
  assert.equal((await call('/__demo__/reset', 'POST', {}, {origin: 'https://evil.example'})).status, 403);
  assert.equal((await fetch(origin + '/__demo__/reset', {method: 'POST'})).status, 403);
  assert.equal((await call('/api/session', 'GET', undefined, {'sec-fetch-site': 'cross-site'})).status, 403);
  assert.equal(await new Promise(resolve => {
    request(origin + '/api/session', {headers: {host: 'attacker.example'}}, res => {res.resume(); resolve(res.statusCode);}).end();
  }), 403);
  const normal = await (await call('/api/session')).json();
  assert.equal(normal.authMode, 'synthetic-demo');
  assert.equal(normal.authAvailable, false);
  for (const path of ['/auth/start', '/auth/callback', '/auth/logout']) assert.equal((await call(path, 'POST')).status, 503);
  const spoof = await (await call('/api/session', 'GET', undefined, {'oai-authenticated-user-id': 'real-user', cookie: 'session=secret'})).json();
  assert.deepEqual(spoof, normal);
  assert(!Object.keys(ASSET_TYPES).some(path => path.includes('demo')));
  const client = await (await call('/__demo__/client.js')).text();
  assert.match(client, /window\.open =/);
  assert.match(client, /startsWith\('BOROUGH_'\)/);
  assert.match(client, /removeAttribute\('href'\)/);
  assert.match(client, /legacy-migration/);
  const preview = await readFile(new URL('../scripts/preview.mjs', import.meta.url), 'utf8');
  assert(!preview.includes('createDemoData'));
});

test('oversized writes and concurrent stale saves cannot replace the synthetic workspace', async t => {
  const {call, origin} = await demo(t);
  const loaded = await (await call('/api/workspace')).json();
  const tooLarge = await fetch(origin + '/api/workspace', {method: 'PUT', headers: {origin}, body: 'x'.repeat(10 * 1024 * 1024 + 1)});
  assert.equal(tooLarge.status, 413);
  assert.deepEqual(await (await call('/api/workspace')).json(), loaded);
  const writes = ['first', 'second'].map(label => {
    const workspace = structuredClone(loaded.workspace);
    workspace.accounts.newham.cases[0].notes += '\nSynthetic concurrent ' + label;
    return call('/api/workspace', 'PUT', {workspace, revision: loaded.revision, identityScope: loaded.identityScope, storageConsent: true});
  });
  assert.deepEqual((await Promise.all(writes)).map(result => result.status).sort(), [200, 409]);
});

test('a browser link may open a public demo entry but cannot navigate to private APIs or write cross-site', async t => {
  const {origin} = await demo(t);
  const status = (path, options = {}) => new Promise((resolve, reject) => {
    request(origin + path, options, res => {res.resume(); resolve(res.statusCode);}).on('error', reject).end();
  });
  const headers = {'sec-fetch-site':'cross-site', 'sec-fetch-mode':'navigate', 'sec-fetch-dest':'document'};
  for (const path of ['/', '/index.html', '/free-check.html?council=newham', '/about.html']) {
    assert.equal(await status(path, {headers}), 200, path);
  }
  for (const path of ['/api/session', '/api/workspace', '/api/documents', '/__demo__/reset', '/.env']) {
    assert.equal(await status(path, {headers}), 403, path);
  }
  assert.equal(await status('/free-check.html', {headers:{...headers, 'sec-fetch-dest':'iframe'}}), 403);
  assert.equal(await status('/free-check.html', {headers:{...headers, 'sec-fetch-mode':'cors'}}), 403);
  assert.equal(await status('/free-check.html', {method:'POST', headers}), 403);
  assert.equal(await status('/free-check.html', {headers:{...headers, origin:'https://evil.example'}}), 403);
});
