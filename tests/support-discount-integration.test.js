import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState, isValidState, isValidStateTransition} from '../dist/model.js';
import {createCasePreparationSaves} from '../dist/case-preparation-saves.js';
import {freshSupportOverpayment, supportOverpaymentDraft} from '../dist/support-overpayment.js';
import {freshDiscountRemoval, discountRemovalDraft} from '../dist/discount-removal.js';
import {handleWorkspace, validWorkspace} from '../worker/workspace.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {createCasePack} from '../dist/case-pack.js';

const day = '2026-12-06';
const makeCase = () => ({id: 'synthetic-review', type: 'summons', title: 'Synthetic bill query',
  status: 'Awaiting council', urgent: true, due: '2026-12-10', deadline: '2026-12-10',
  notes: 'Keep this original', logs: [{date: '2026-12-01', text: 'Original synthetic contact'}]});
const flows = [
  {save: 'saveSupportOverpayment', make: freshSupportOverpayment, draft: supportOverpaymentDraft, marker: /Support change checked/},
  {save: 'saveDiscountRemoval', make: freshDiscountRemoval, draft: discountRemovalDraft, marker: /Discount removal review prepared/}
];
function harness(councilId, commit) {
  const state = freshState(false); state.council = councilId;
  state.accounts[councilId].cases = [makeCase()];
  const messages = []; let writes = 0;
  const context = {state, residentReady: () => true, privateLocked: false, storageLoading: false,
    storageBusy: false, storageConsent: true, authEpoch: 1, workspaceStore: {identityScope: 'synthetic-a'},
    account: () => state.accounts[state.council], toast: message => messages.push(message),
    commitJourneyWorkspace: async (next, metadata) => {
      assert.equal(metadata.protectPendingSave, true);
      assert(isValidState(next)); assert(validWorkspace(next)); assert(isValidStateTransition(state, next));
      writes++; if (commit) return commit(next);
      Object.assign(state, next); return true;
    }};
  return {state, context, messages, writes: () => writes,
    saves: createCasePreparationSaves(() => context, {arrangementDay: () => day}),
    metadata: {identityScope: 'synthetic-a', councilId, sessionEpoch: 1, preparedOn: day,
      storageConsent: true, expectedStorageConsent: true, originalCase: structuredClone(makeCase())}};
}

test('both review flows preserve case facts and other council data and appear in private case exports', async () => {
  for (const council of ['newham', 'southwark']) for (const flow of flows) {
    const h = harness(council), value = flow.make(council), previous = structuredClone(h.state);
    const saved = await h.saves[flow.save](value, flow.draft(value, day), h.metadata);
    assert(saved); assert.equal(h.writes(), 1);
    for (const key of ['id', 'type', 'title', 'status', 'urgent', 'due', 'deadline', 'notes'])
      assert.equal(saved[key], makeCase()[key]);
    assert.deepEqual(saved.logs.slice(0, 1), makeCase().logs);
    const other = council === 'newham' ? 'southwark' : 'newham';
    assert.deepEqual(h.state.accounts[other], previous.accounts[other]);
    assert.match(createCasePack({councilId: council, item: saved, exportedOn: day}), flow.marker);
    assert.match(saved.logs.at(-1).text, /not sent|not attached/);
  }
});

test('review save entry points reject stale or forged context without writing', async () => {
  for (const council of ['newham', 'southwark']) for (const flow of flows) {
    for (const mutate of [
      h => {h.metadata.identityScope = 'synthetic-b';},
      h => {h.metadata.councilId = council === 'newham' ? 'southwark' : 'newham';},
      h => {h.metadata.sessionEpoch++;},
      h => {h.metadata.originalCase.notes = 'stale';},
      h => {h.context.storageConsent = false;},
      h => {h.context.storageBusy = true;},
      h => {h.context.privateLocked = true;},
      h => {h.metadata.preparedOn = '2026-02-30';},
      h => {h.metadata.preparedOn = '2026-12-07';}
    ]) {
      const h = harness(council), value = flow.make(council); mutate(h);
      assert.equal(await h.saves[flow.save](value, flow.draft(value, day), h.metadata), false);
      assert.equal(h.writes(), 0); assert(h.messages.length);
    }
    const h = harness(council), wrongCouncil = council === 'newham' ? 'southwark' : 'newham';
    const value = flow.make(wrongCouncil);
    assert.equal(await h.saves[flow.save](value, flow.draft(value, day), h.metadata), false);
    assert.equal(h.writes(), 0);
  }
});

test('full case histories and interrupted saves retain original records with feedback', async () => {
  for (const flow of flows) {
    const h = harness('newham'), value = flow.make('newham');
    h.state.accounts.newham.cases[0].logs = Array.from({length: 200}, () => ({date: day, text: 'Synthetic history'}));
    h.metadata.originalCase = structuredClone(h.state.accounts.newham.cases[0]);
    assert.equal(await h.saves[flow.save](value, flow.draft(value, day), h.metadata), false);
    assert.equal(h.writes(), 0); assert.match(h.messages.at(-1), /history is full/);
    const failed = harness('newham', () => false);
    assert.equal(await failed.saves[flow.save](value, flow.draft(value, day), failed.metadata), false);
    assert.deepEqual(failed.state.accounts.newham.cases[0], makeCase());
    assert.match(failed.messages.at(-1), /could not be confirmed/);
  }
});

test('saved support and discount notes survive encrypted roundtrip and stay resident-scoped', async () => {
  const env = syntheticEnvironment();
  const request = async (user, method = 'GET', body) => {
    const response = await handleWorkspace(new Request('https://borough.test/api/workspace', {method,
      headers: {origin: 'https://borough.test', 'content-type': 'application/json', 'oai-authenticated-user-id': user},
      ...(body ? {body: JSON.stringify(body)} : {})}), env);
    return {status: response.status, ...await response.json()};
  };
  for (const council of ['newham', 'southwark']) {
    const h = harness(council);
    for (const flow of flows) {
      h.metadata.originalCase = structuredClone(h.state.accounts[council].cases[0]);
      const value = flow.make(council);
      assert(await h.saves[flow.save](value, flow.draft(value, day), h.metadata));
    }
    const before = await request('synthetic-a');
    const body = {workspace: h.state, revision: before.revision, identityScope: before.identityScope, storageConsent: true};
    assert.equal((await request('synthetic-b', 'PUT', body)).code, 'IDENTITY_CHANGED');
    assert.equal((await request('synthetic-a', 'PUT', body)).status, 200);
    assert.deepEqual((await request('synthetic-a')).workspace, h.state);
    assert.notDeepEqual((await request('synthetic-b')).workspace, h.state);
  }
  for (const stored of env.VAULT_BUCKET.objects.values()) assert(!stored.value.includes('Support change checked'));
});
