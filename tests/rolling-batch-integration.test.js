import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {codeIndex} from './helpers/source-code.js';
import {freshState, isValidState, isValidStateTransition} from '../dist/model.js';
import {createCasePreparationSaves} from '../dist/case-preparation-saves.js';
import {freshBillRequest, billRequestDraft} from '../dist/bill-request.js';
import {freshPendingBand, pendingBandDraft} from '../dist/cost-estimate.js';
import {freshPreviousOccupier, previousOccupierDraft} from '../dist/move-recovery-model.js';
import {freshRegistrationProgress, registrationChaseDraft, registrationProgressCase} from '../dist/registration-progress.js';
import {createMovingRecord, reviewMovingDetails, recordMovingOutcome, movingCaseUpdates, updateMovingDetails} from '../dist/moving-model.js';
import {COUNCILS} from '../dist/councils.js';
import {handleWorkspace, validWorkspace, validWorkspaceTransition} from '../worker/workspace.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';

const day = '2026-12-06', scope = 'a'.repeat(64), uuid = n => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
function harness(councilId = 'newham') {
  const state = freshState(false); state.council = councilId; let writes = 0;
  const c = {state, residentReady: () => true, privateLocked: false, storageLoading: false, storageBusy: false,
    authEpoch: 1, storageConsent: true, workspaceStore: {identityScope: scope}, account: () => state.accounts[state.council], toast() {}};
  c.commitJourneyWorkspace = async next => {
    assert(isValidState(next)); assert(validWorkspace(next));
    assert(isValidStateTransition(state, next)); assert(validWorkspaceTransition(state, next));
    writes++; Object.assign(state, next); return true;
  };
  return {state, c, saves: createCasePreparationSaves(() => c, {arrangementDay: () => day}), writes: () => writes,
    meta: {councilId, identityScope: scope, sessionEpoch: 1, expectedStorageConsent: true, storageConsent: true,
      originalCase: null, preparedOn: day, caseId: 'synthetic-request'}};
}
function incoming(h) {
  const other = h.meta.councilId === 'newham' ? 'southwark' : 'newham';
  let move = reviewMovingDetails(createMovingRecord({id: uuid(1), fromCouncil: other, toCouncil: h.meta.councilId,
    details: {oldAddress: '1 Synthetic Road', newAddress: '2 Synthetic Road', moveOutDate: '2026-11-01', moveInDate: '2026-11-02'}}));
  move = recordMovingOutcome(move, 'incoming', {id: uuid(2), kind: 'reported', recordedOn: '2026-12-01', reference: 'SYNTHETIC-REPORT'}, day);
  move = recordMovingOutcome(move, 'incoming', {id: uuid(3), kind: 'acknowledged', recordedOn: '2026-12-02', reference: 'SYNTHETIC-ACK'}, day);
  h.state.moves = [move];
  for (const entry of movingCaseUpdates(move, h.state.accounts, COUNCILS, day)) h.state.accounts[entry.councilId].cases.push(entry.case);
  return move;
}
test('first-bill chase saves reviewed incoming report without modifying moving history or the other council', async () => {
  for (const council of ['newham', 'southwark']) {
    const h = harness(council), move = incoming(h), before = structuredClone(h.state);
    const value = freshRegistrationProgress(council); value.draft = registrationChaseDraft(value, {movingRecord: move, now: day});
    assert.match(value.draft, /SYNTHETIC-REPORT/); assert.match(value.draft, /SYNTHETIC-ACK/);
    const next = registrationProgressCase(value, null, 'synthetic-registration');
    const result = await h.saves.saveRegistrationProgress(next, {...h.meta, originalMovingRecord: structuredClone(move)});
    assert(result); assert.equal(h.writes(), 1); assert.deepEqual(h.state.moves, before.moves);
    const other = council === 'newham' ? 'southwark' : 'newham'; assert.deepEqual(h.state.accounts[other], before.accounts[other]);
  }
});
test('first-bill chase rejects deleted, stale or wrong-council moving sources before writing', async () => {
  for (const change of ['deleted', 'changed', 'wrong-council', 'epoch', 'consent']) {
    const h = harness(), move = incoming(h), metadata = {...h.meta, originalMovingRecord: structuredClone(move)};
    const value = freshRegistrationProgress('newham'); value.draft = registrationChaseDraft(value, {movingRecord: move, now: day});
    if (change === 'deleted') h.state.moves = [];
    if (change === 'changed') h.state.moves[0] = updateMovingDetails(move, {...move.details, newAddress: '3 Changed Synthetic Road'});
    if (change === 'wrong-council') metadata.originalMovingRecord.toCouncil = 'southwark';
    if (change === 'epoch') h.c.authEpoch++;
    if (change === 'consent') h.c.storageConsent = false;
    assert.equal(await h.saves.saveRegistrationProgress(registrationProgressCase(value, null, 'synthetic-registration'), metadata), false);
    assert.equal(h.writes(), 0, change);
  }
});
test('twelve-instalment request creates a private draft and appends to an existing case without replacing notices', async () => {
  for (const council of ['newham', 'southwark']) {
    const h = harness(council), value = {...freshBillRequest(council, day), checkDate: '2027-03-01'};
    const first = await h.saves.saveBillRequest(value, billRequestDraft(value), h.meta);
    assert(first); assert.equal(first.status, 'Draft'); assert.equal(first.checkDate, value.checkDate);
    Object.assign(h.state.accounts[council].cases[0], {deadline: '2026-12-12', due: '2026-12-10', hearingDate: '2026-12-15'});
    h.meta.originalCase = structuredClone(h.state.accounts[council].cases[0]);
    const next = await h.saves.saveBillRequest({...value, preferredDay: '15'}, billRequestDraft({...value, preferredDay: '15'}), h.meta);
    for (const key of ['deadline', 'due', 'hearingDate', 'status', 'checkDate', 'notes']) assert.equal(next[key], h.meta.originalCase[key]);
    assert.deepEqual(next.logs.slice(0, 1), h.meta.originalCase.logs); assert.equal(next.logs.length, 2);
  }
});
test('request saving rejects cross-council, stale session, consent, history and malformed dates', async () => {
  for (const change of ['council', 'scope', 'epoch', 'consent', 'locked', 'busy', 'history', 'date']) {
    const h = harness(), value = freshBillRequest('newham', day);
    if (change === 'council') value.councilId = 'southwark';
    if (change === 'scope') h.meta.identityScope = 'b'.repeat(64);
    if (change === 'epoch') h.meta.sessionEpoch++;
    if (change === 'consent') h.c.storageConsent = false;
    if (change === 'locked') h.c.privateLocked = true;
    if (change === 'busy') h.c.storageBusy = true;
    if (change === 'history') h.meta.originalCase = {id: 'missing', logs: []};
    if (change === 'date') h.meta.preparedOn = '2026-02-30';
    assert.equal(await h.saves.saveBillRequest(value, billRequestDraft(value), h.meta), false, change); assert.equal(h.writes(), 0);
  }
});
test('a twelve-instalment draft can stay in this tab without granting encrypted storage consent', async () => {
  for (const council of ['newham', 'southwark']) {
    const h = harness(council), value = freshBillRequest(council, day);
    h.c.storageConsent = false; h.meta.storageConsent = false; h.meta.expectedStorageConsent = false;
    const commit = h.c.commitJourneyWorkspace; let received;
    h.c.commitJourneyWorkspace = (next, metadata) => {received = metadata; return commit(next, metadata);};
    assert(await h.saves.saveBillRequest(value, billRequestDraft(value), h.meta));
    assert.equal(received.storageConsent, false); assert.equal(received.expectedStorageConsent, false);
    assert.equal(h.c.storageConsent, false); assert.equal(h.writes(), 1);
  }
});
test('new requests survive encrypted synthetic storage without crossing resident identities', async () => {
  const env = syntheticEnvironment(), request = async (user, method = 'GET', body) => {
    const response = await handleWorkspace(new Request('https://borough.test/api/workspace', {method,
      headers: {origin: 'https://borough.test', 'content-type': 'application/json', 'oai-authenticated-user-id': user},
      ...(body ? {body: JSON.stringify(body)} : {})}), env);
    return {status: response.status, ...await response.json()};
  };
  const h = harness(), value = freshBillRequest('newham', day); assert(await h.saves.saveBillRequest(value, billRequestDraft(value), h.meta));
  const first = await request('synthetic-a'), payload = {workspace: h.state, revision: first.revision,
    identityScope: first.identityScope, storageConsent: true};
  assert.equal((await request('synthetic-b', 'PUT', payload)).code, 'IDENTITY_CHANGED');
  assert.equal((await request('synthetic-a', 'PUT', payload)).status, 200);
  assert.equal((await request('synthetic-a')).workspace.accounts.newham.cases.length, 1);
  assert.equal((await request('synthetic-b')).workspace, null);
});
test('actual app exposes both new flows and clears them with the resident session', () => {
  const source = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8'), calls = [];
  const part = (a, b) => source.slice(codeIndex(source, a), codeIndex(source, b));
  const item = {id: 'synthetic-case'}, opened = [], el = {dataset: {}};
  const c = vm.createContext({el, account: () => ({cases: [item]}),
    messageCheckFlow: {open: () => calls.push('message')}, billRequestFlow: {open: () => calls.push('request')},
    previousOccupierFlow: {open: value => opened.push(value)}, costEstimate: {openPending: value => opened.push(value)}});
  vm.runInContext('globalThis.actions = ({' + part("    'message-check':", "    'form-preparation':") + '});', c);
  c.actions['message-check'](); c.actions['bill-request'](); assert.deepEqual(calls, ['message', 'request']);
  for (const action of ['previous-occupier', 'pending-band']) {
    c.actions[action](); el.dataset.id = item.id; c.actions[action](); el.dataset.id = 'missing'; c.actions[action]();
    delete el.dataset.id;
  }
  assert.deepEqual(opened, [null, item, null, item]);
  const start = codeIndex(source, 'function guideView()');
  assert.match(source.slice(start, source.indexOf('\nfunction ', start + 1)), /message-check/);
  for (const name of ['messageCheckFlow', 'billRequestFlow']) assert(source.includes(name + '?.clear();'));
});
test('pending-band and previous-occupier preparations keep original records and work with either storage choice', async () => {
  const packets = [
    ['savePendingBand', freshPendingBand, value => pendingBandDraft(value, day)],
    ['savePreviousOccupier', freshPreviousOccupier, value => previousOccupierDraft(value, day)]
  ];
  for (const council of ['newham', 'southwark']) for (const consent of [false, true]) for (const [save, fresh, draft] of packets) {
    const h = harness(council); h.c.storageConsent = consent; h.meta.storageConsent = h.meta.expectedStorageConsent = consent;
    const value = fresh(council), prior = structuredClone(h.state);
    let next = await h.saves[save](value, draft(value), h.meta); assert(next, save);
    assert.deepEqual(h.state.accounts[council].payments, prior.accounts[council].payments);
    assert.deepEqual(h.state.moves, prior.moves);
    const other = council === 'newham' ? 'southwark' : 'newham'; assert.deepEqual(h.state.accounts[other], prior.accounts[other]);
    Object.assign(h.state.accounts[council].cases[0], {deadline: '2026-12-10', due: '2026-12-09', checkDate: '2026-12-08'});
    h.meta.originalCase = structuredClone(h.state.accounts[council].cases[0]);
    next = await h.saves[save](value, draft(value) + '\nPlease clarify the next step.', h.meta); assert(next);
    for (const key of ['status', 'deadline', 'due', 'checkDate', 'notes']) assert.equal(next[key], h.meta.originalCase[key]);
    assert.deepEqual(next.logs.slice(0, 1), h.meta.originalCase.logs);
  }
});
test('pending-band and letter clarifications reject changed scope, consent, case and future recorded dates', async () => {
  for (const name of ['band', 'letter']) for (const change of ['council', 'scope', 'epoch', 'consent', 'case', 'future', 'malformed']) {
    const h = harness(), value = name === 'band' ? freshPendingBand('newham') : freshPreviousOccupier('newham');
    const draft = name === 'band' ? pendingBandDraft(value, day) : previousOccupierDraft(value, day);
    if (change === 'council') value.councilId = 'southwark';
    if (change === 'scope') h.meta.identityScope = 'b'.repeat(64);
    if (change === 'epoch') h.meta.sessionEpoch++;
    if (change === 'consent') h.c.storageConsent = false;
    if (change === 'case') h.meta.originalCase = {id: h.meta.caseId, logs: []};
    if (change === 'future') value[name === 'band' ? 'reportedOn' : 'moveInDate'] = '2027-01-01';
    if (change === 'malformed') value[name === 'band' ? 'reportedOn' : 'moveInDate'] = '2026-02-30';
    const save = name === 'band' ? 'savePendingBand' : 'savePreviousOccupier';
    assert.equal(await h.saves[save](value, draft, h.meta), false, name + '/' + change); assert.equal(h.writes(), 0);
  }
});
