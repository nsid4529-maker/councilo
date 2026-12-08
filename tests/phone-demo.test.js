import test from 'node:test';
import assert from 'node:assert/strict';
import {demoFetch} from '../scripts/phone-demo-client.mjs';

test('phone demo keeps synthetic saves in one instance and never calls a server API', async () => {
  let network = 0;
  const origin = 'https://demo.example.test';
  const a = demoFetch(origin, () => {network++; throw new Error('Unexpected network');});
  const b = demoFetch(origin, () => {network++; throw new Error('Unexpected network');});
  const initial = await (await a('/api/workspace')).json();
  initial.workspace.accounts.newham.cases[0].notes = 'Synthetic phone-only edit';
  const saved = await a('/api/workspace', {method: 'PUT', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({workspace: initial.workspace, identityScope: initial.identityScope,
      revision: initial.revision, storageConsent: true})});
  assert.equal(saved.status, 200, await saved.text());
  assert.equal((await (await a('/api/workspace')).json()).workspace.accounts.newham.cases[0].notes, 'Synthetic phone-only edit');
  const other = await (await b('/api/workspace')).json();
  assert.notEqual(other.identityScope, initial.identityScope);
  assert.notEqual(other.workspace.accounts.newham.cases[0].notes, 'Synthetic phone-only edit');
  assert.equal((await a('/__demo__/reset', {method: 'GET'})).status, 405);
  assert.equal((await a('/__demo__/reset', {method: 'POST'})).status, 200);
  assert.notEqual((await (await a('/api/workspace')).json()).identityScope, initial.identityScope);
  assert.equal(network, 0);
});

test('phone demo blocks external requests and unavailable service endpoints', async () => {
  const requests = [];
  const run = demoFetch('https://demo.example.test', request => {
    requests.push(request.url); return new Response('asset');
  });
  for (const url of ['https://www.newham.gov.uk/', '/api/reminders', '/api/ai', '/mcp', '/auth/logout', '/signin-with-chatgpt'])
    assert.equal((await run(url)).status, 503, url);
  assert.equal((await run('/some-form', {method: 'POST', body: 'synthetic'})).status, 503);
  assert.equal(await (await run('/model.js')).text(), 'asset');
  assert.deepEqual(requests, ['https://demo.example.test/model.js']);
});
