import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {codeIndex} from './helpers/source-code.js';
import {freshState, isValidState, isValidStateTransition} from '../dist/model.js';
import {createCasePreparationSaves} from '../dist/case-preparation-saves.js';
import {freshHardshipRequest, hardshipRequestDraft, hardshipRequestCase} from '../dist/hardship-request.js';
import {handleWorkspace, validWorkspace} from '../worker/workspace.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {createCasePack} from '../dist/case-pack.js';

const source = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const part = (a, b) => source.slice(codeIndex(source, a), codeIndex(source, b));
const scope = 'a'.repeat(64), day = '2026-12-06';
const original = () => ({id: 'synthetic-hardship', type: 'summons', title: 'Synthetic bill query',
  status: 'Awaiting council', urgent: true, due: '2026-12-10', deadline: '2026-12-10',
  notes: 'Original private note', logs: [{date: '2026-12-01', text: 'Original contact'}]});
function harness(councilId) {
  const state = freshState(false), configs = {}, messages = [];
  state.council = councilId; state.accounts[councilId].cases = [original()];
  let writes = 0;
  const c = vm.createContext({state, residentReady: () => true, privateLocked: false,
    storageLoading: false, storageBusy: false, storageConsent: true, authEpoch: 1,
    workspaceStore: {identityScope: scope}, account: () => state.accounts[state.council],
    modal() {}, council: () => ({id: state.council}), toast: message => messages.push(message),
    currentPreparationCase: id => state.accounts[state.council].cases.find(x => x.id === id),
    billSources: {getSavedApplicationDetails: async () => ({fields: {fullName: 'Synthetic Resident'}})},
    hardshipRequestCase,
    ...Object.fromEntries(['FormPreparation', 'HardshipRequest', 'DisputeRoute', 'CareLeaver', 'AnnexeDiscount'].map(name =>
      ['init' + name, config => { configs[name] = config; return {}; }]))});
  c.commitJourneyWorkspace = async (next, metadata) => {
    assert.equal(metadata.protectPendingSave, true);
    assert(isValidState(next)); assert(validWorkspace(next)); assert(isValidStateTransition(state, next));
    writes++; Object.assign(state, next); return true;
  };
  c.casePreparationSaves = createCasePreparationSaves(() => c);
  vm.runInContext(part('async function getPreparationDetails(', 'evidenceChecklist = initEvidenceChecklist('), c);
  return {state, c, configs, messages, writes: () => writes,
    metadata: {councilId, identityScope: scope, sessionEpoch: 1, storageConsent: true,
      expectedStorageConsent: true, preparedOn: day, originalCase: original()}};
}
test('actual hardship entry point preserves case history, notice dates and the other council', async () => {
  for (const councilId of ['newham', 'southwark']) {
    const h = harness(councilId), value = freshHardshipRequest(councilId), before = structuredClone(h.state);
    const saved = await h.configs.HardshipRequest.onSave(value, hardshipRequestDraft(value), h.metadata);
    assert(saved); assert.equal(h.writes(), 1);
    for (const key of ['id', 'type', 'status', 'urgent', 'due', 'deadline', 'notes']) assert.equal(saved[key], original()[key]);
    assert.deepEqual(saved.logs.slice(0, 1), original().logs);
    const other = councilId === 'newham' ? 'southwark' : 'newham';
    assert.deepEqual(h.state.accounts[other], before.accounts[other]);
    assert.match(createCasePack({councilId, item: saved, exportedOn: day}), /reviewed, not sent/);
  }
});
test('actual hardship save rejects cross-council, stale identity/epoch/consent/history and invalid dates without writes', async () => {
  for (const council of ['newham', 'southwark']) for (const mutate of [
    (h, v) => {v.councilId = council === 'newham' ? 'southwark' : 'newham';},
    h => {h.metadata.identityScope = 'b'.repeat(64);},
    h => {h.metadata.sessionEpoch++;}, h => {h.metadata.originalCase.notes = 'stale';},
    h => {h.c.storageConsent = false;}, h => {h.c.privateLocked = true;},
    h => {h.c.storageBusy = true;}, h => {h.c.storageLoading = true;},
    h => {h.metadata.preparedOn = '2026-02-30';}, h => {h.metadata.preparedOn = '9999-12-31';}
  ]) {
    const h = harness(council), value = freshHardshipRequest(council); mutate(h, value);
    assert.equal(await h.configs.HardshipRequest.onSave(value, hardshipRequestDraft(value), h.metadata), false);
    assert.equal(h.writes(), 0);
    assert.deepEqual(h.state.accounts[council].cases[0], original());
  }
});
test('actual reusable-details adapter blocks private reads and late council/session/lock responses', async () => {
  for (const change of ['council', 'epoch', 'scope', 'locked']) {
    const h = harness('newham'); let release, calls = 0;
    h.c.billSources.getSavedApplicationDetails = () => { calls++; return new Promise(r => {release = r;}); };
    h.c.privateLocked = true;
    await assert.rejects(h.configs.FormPreparation.getSavedDetails(h.metadata), /Reopen/);
    assert.equal(calls, 0); h.c.privateLocked = false;
    const pending = h.configs.FormPreparation.getSavedDetails(h.metadata);
    if (change === 'council') h.state.council = 'southwark';
    if (change === 'epoch') h.c.authEpoch++;
    if (change === 'scope') h.c.workspaceStore.identityScope = 'b'.repeat(64);
    if (change === 'locked') h.c.privateLocked = true;
    release({fields: {fullName: 'Synthetic private name'}});
    await assert.rejects(pending, /workspace changed/);
    assert.equal(h.configs.FormPreparation.getSavedDetails, h.configs.HardshipRequest.loadProfile);
  }
});
test('hardship generic logs survive encrypted storage and remain isolated between synthetic residents', async () => {
  const env = syntheticEnvironment();
  const request = async (user, method = 'GET', body) => {
    const response = await handleWorkspace(new Request('https://borough.test/api/workspace', {method,
      headers: {origin: 'https://borough.test', 'content-type': 'application/json', 'oai-authenticated-user-id': user},
      ...(body ? {body: JSON.stringify(body)} : {})}), env);
    return {status: response.status, ...await response.json()};
  };
  for (const council of ['newham', 'southwark']) {
    const h = harness(council), value = freshHardshipRequest(council);
    assert(await h.configs.HardshipRequest.onSave(value, hardshipRequestDraft(value), h.metadata));
    const before = await request('synthetic-a');
    const body = {workspace: h.state, revision: before.revision, identityScope: before.identityScope, storageConsent: true};
    assert.equal((await request('synthetic-b', 'PUT', body)).code, 'IDENTITY_CHANGED');
    assert.equal((await request('synthetic-a', 'PUT', body)).status, 200);
    assert.deepEqual((await request('synthetic-a')).workspace, h.state);
    const other = await request('synthetic-b');
    assert(!other.workspace || other.workspace.accounts[council].cases.length === 0);
  }
});
