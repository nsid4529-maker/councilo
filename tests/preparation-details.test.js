import test from 'node:test';
import assert from 'node:assert/strict';
import {createBillSources} from '../dist/bill-facts-ui.js';

const scope = 'a'.repeat(64);
const details = {
  fullName: 'Synthetic Resident', address: '10 Example Road\nLondon',
  postcode: 'E1 1AA', accountReference: 'SYNTHETIC-1'
};
function harness(t, councilId = 'newham') {
  let identityScope = scope, epoch = 1, invalidated = 0;
  const body = {identityScope: scope, revision: 'synthetic-rev-1', record: {
    consent: {storage: true}, accounts: {
      [councilId]: {...details, email: 'synthetic@example.invalid', dateOfBirth: '1990-01-01'},
      [councilId === 'newham' ? 'southwark' : 'newham']: {fullName: 'Other council details'}
    }
  }};
  const getter = createBillSources({getIdentityScope: () => identityScope,
    getSessionEpoch: () => epoch, onSessionInvalid: () => { invalidated++; }});
  t.mock.method(globalThis, 'fetch', async () => ({ok: true, status: 200, json: async () => body}));
  return {body, getter, switchIdentity: () => {identityScope = 'b'.repeat(64);},
    switchEpoch: () => {epoch++;}, invalidations: () => invalidated,
    read: () => getter.getSavedApplicationDetails({councilId, identityScope: scope})};
}
for (const councilId of ['newham', 'southwark']) {
  test(`${councilId}: reuse returns only selected council's four approved application fields`, async t => {
    const h = harness(t, councilId), result = await h.read();
    assert.deepEqual(result.fields, details);
    assert.equal(result.identityScope, scope);
    assert.equal(result.councilId, councilId);
    assert.equal(globalThis.fetch.mock.calls[0].arguments[0], '/api/vault');
    assert.deepEqual(globalThis.fetch.mock.calls[0].arguments[1], {
      credentials: 'same-origin', cache: 'no-store', redirect: 'error'
    });
  });
}
test('absent saved details stay empty; consent and revision are mandatory for an existing record', async t => {
  const h = harness(t), saved = structuredClone(h.body.record);
  h.body.record = null;
  assert.deepEqual((await h.read()).fields, {});
  h.body.record = saved;
  h.body.record.consent.storage = false;
  await assert.rejects(h.read(), /verified/);
  h.body.record.consent.storage = true;
  for (const revision of [null, '', 'x'.repeat(129), '<unsafe>']) {
    h.body.revision = revision;
    await assert.rejects(h.read(), /verified/);
  }
});
test('malformed or oversized values fail without returning partial answers', async t => {
  const h = harness(t), profile = h.body.record.accounts.newham;
  for (const [key, value] of [['fullName', 'x'.repeat(121)], ['address', 'x'.repeat(301)],
    ['postcode', 'x'.repeat(13)], ['accountReference', 'x'.repeat(31)],
    ['fullName', 'Name\nInjected'], ['address', '\u0000'], ['accountReference', {}]]) {
    profile[key] = value;
    await assert.rejects(h.read(), /checked/);
    profile[key] = details[key];
  }
  h.body.record.accounts.newham = [];
  await assert.rejects(h.read(), /could not be read/);
});
test('late identity, epoch and mismatched authenticated responses cannot supply details', async t => {
  for (const changed of ['identity', 'epoch', 'response']) {
    const h = harness(t);
    globalThis.fetch.mock.mockImplementation(async () => ({ok: true, status: 200, json: async () => {
      if (changed === 'identity') h.switchIdentity();
      if (changed === 'epoch') h.switchEpoch();
      if (changed === 'response') h.body.identityScope = 'b'.repeat(64);
      return h.body;
    }}));
    await assert.rejects(h.read(), /previous|changed/);
    assert.equal(h.invalidations(), changed === 'response' ? 1 : 0);
    t.mock.restoreAll();
  }
});
