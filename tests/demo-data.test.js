import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemoData} from '../scripts/demo-data.mjs';
import {handleWorkspace, validWorkspace} from '../worker/workspace.js';
import {handleVault} from '../worker/vault.js';
import {handleDocuments} from '../worker/documents.js';
import {isValidState} from '../dist/model.js';
const origin = 'http://127.0.0.1:4173';
async function call(seed, handler, path, method = 'GET', body, userId = seed.userId) {
  const response = await handler(new Request(origin + path, {method,
    headers: {origin, 'content-type': 'application/json', 'oai-authenticated-user-id': userId},
    ...(body === undefined ? {} : {body: JSON.stringify(body)})}), seed.env);
  assert(response.ok, `${method} ${path}: ${response.status}`);
  return response.json();
}

test('demo seeds actual encrypted handlers with editable synthetic examples and reviewed bills', async () => {
  const seed = await createDemoData(origin);
  assert.deepEqual(Object.keys(seed.env).sort(), ['VAULT_BUCKET', 'VAULT_ENCRYPTION_KEY']);
  const session = await call(seed, handleVault, '/api/session');
  assert(session.authenticated && session.storageAvailable);
  const loaded = await call(seed, handleWorkspace, '/api/workspace');
  assert.equal(loaded.storageConsent, true);
  assert.equal(loaded.workspace.demo, false);
  assert(validWorkspace(loaded.workspace));
  assert(isValidState(loaded.workspace));
  const vault = await call(seed, handleVault, '/api/vault');
  assert.equal(vault.record.consent.agentRead, false);
  for (const council of ['newham', 'southwark']) {
    const account = loaded.workspace.accounts[council];
    assert(account.cases.some(item => item.type === 'pending-band'));
    assert(account.cases.some(item => item.type === 'reminder'));
    assert(account.cases.every(item => /synthetic/i.test(item.title) && /synthetic/i.test(item.notes)));
    assert.equal(account.payments.length, 3);
    assert.equal(account.ledgers[0].entries.length, 0);
    assert.match(vault.record.accounts[council].accountReference, /^SYNTHETIC-/);
  }
  assert.equal(loaded.workspace.moves[0].reviewed, true);
  assert.equal(loaded.workspace.moves[0].legs.outgoing.entries.length, 0);
  assert.equal(loaded.workspace.moves[0].legs.incoming.entries.length, 0);
  const index = await call(seed, handleDocuments, '/api/documents');
  assert.equal(index.documents.length, 2);
  for (const summary of index.documents) {
    assert.equal(summary.status, 'ready');
    const document = await call(seed, handleDocuments, '/api/documents?id=' + summary.id);
    assert(document.record.billFactsReviewedAt);
    assert.equal(document.record.billFacts.printedNames[0].name, 'Synthetic Alex');
    assert.equal(document.record.pages[0].width, 800);
  }
  loaded.workspace.accounts.newham.cases[0].notes += '\nSynthetic edit persists.';
  const saved = await call(seed, handleWorkspace, '/api/workspace', 'PUT', {
    workspace: loaded.workspace, storageConsent: true, identityScope: loaded.identityScope, revision: loaded.revision
  });
  assert.notEqual(saved.revision, loaded.revision);
  assert.deepEqual((await call(seed, handleWorkspace, '/api/workspace')).workspace, loaded.workspace);
  for (const value of seed.env.VAULT_BUCKET.objects.values()) assert(!value.value.includes('Synthetic Alex'));
});

test('demo instances have separate ephemeral keys and stores; other identities see no records', async () => {
  const a = await createDemoData(origin), b = await createDemoData(origin);
  assert.notEqual(a.env.VAULT_ENCRYPTION_KEY, b.env.VAULT_ENCRYPTION_KEY);
  assert.notEqual(a.env.VAULT_BUCKET, b.env.VAULT_BUCKET);
  const beforeB = await call(b, handleWorkspace, '/api/workspace');
  const loaded = await call(a, handleWorkspace, '/api/workspace');
  assert.notEqual(loaded.identityScope, beforeB.identityScope);
  const stale = await handleWorkspace(new Request(origin + '/api/workspace', {
    method: 'PUT', headers: {origin, 'content-type': 'application/json', 'oai-authenticated-user-id': b.userId},
    body: JSON.stringify({workspace: loaded.workspace, storageConsent: true,
      identityScope: loaded.identityScope, revision: loaded.revision})
  }), b.env);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).code, 'IDENTITY_CHANGED');
  await call(a, handleWorkspace, '/api/workspace', 'DELETE', {identityScope: loaded.identityScope, revision: loaded.revision});
  assert.equal((await call(a, handleWorkspace, '/api/workspace')).workspace, null);
  assert.deepEqual(await call(b, handleWorkspace, '/api/workspace'), beforeB);
  assert.equal((await call(b, handleWorkspace, '/api/workspace', 'GET', undefined, 'synthetic-other-resident')).workspace, null);
  assert.equal((await call(b, handleVault, '/api/vault', 'GET', undefined, 'synthetic-other-resident')).record, null);
  assert.deepEqual((await call(b, handleDocuments, '/api/documents', 'GET', undefined, 'synthetic-other-resident')).documents, []);
});
