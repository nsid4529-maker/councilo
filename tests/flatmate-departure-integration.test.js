import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {codeIndex} from './helpers/source-code.js';
import {freshState, isValidState, isValidStateTransition} from '../dist/model.js';
import {freshHouseholdProgress, householdProgressCase} from '../dist/household-progress.js';
import {createFlatmateLedger, confirmFlatmateAgreement, addFlatmateContribution,
  reviseFlatmateDeparture, flatmateBalances} from '../dist/flatmate-ledger.js';
import {validWorkspace, validWorkspaceTransition, handleWorkspace} from '../worker/workspace.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';

const id = n => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
function fixture(council = 'newham') {
  const fixtureId = n => id(n + (council === 'southwark' ? 20 : 0));
  const before = freshState(false); before.council = council;
  const change = {...freshHouseholdProgress(council, 'discount-maintenance'), action: 'household-change',
    householdStaying: true, changeDate: '2026-12-05'};
  before.accounts[council].cases = [householdProgressCase(change, null, fixtureId(8))];
  const ledger = addFlatmateContribution(confirmFlatmateAgreement(createFlatmateLedger({id: fixtureId(1),
    label: 'Synthetic December shares', taxYear: '2026/27', sourceKind: 'estimate', totalPence: 10001,
    members: [{alias: 'A', sharePence: 5001}, {alias: 'B', sharePence: 5000}]})),
  {id: fixtureId(2), alias: 'A', date: '2026-12-01', amountPence: 3000}, '2026-12-06');
  before.accounts[council].ledgers = [ledger];
  const departure = {alias: 'B', periodStart: '2026-12-01', leaveDate: '2026-12-05', periodEnd: '2026-12-31',
    beforeMembers: [{alias: 'A', sharePence: 2500}, {alias: 'B', sharePence: 2501}],
    afterMembers: [{alias: 'A', sharePence: 5000}, {alias: 'B', sharePence: 0}], householdCaseId: fixtureId(8)};
  const after = structuredClone(before); after.accounts[council].ledgers[0] = reviseFlatmateDeparture(ledger, departure);
  return {before, after, ledger, change, departure};
}
test('both validation boundaries accept linked private departure without changing original contributions or other council', () => {
  for (const council of ['newham', 'southwark']) {
    const {before, after, ledger} = fixture(council);
    assert(isValidState(after)); assert(validWorkspace(after));
    assert(isValidStateTransition(before, after)); assert(validWorkspaceTransition(before, after));
    const saved = after.accounts[council].ledgers[0];
    assert.deepEqual(saved.entries, ledger.entries); assert.deepEqual(saved.members, ledger.members);
    assert.equal(saved.totalPence, ledger.totalPence);
    assert.equal(flatmateBalances(saved).members[0].remainingPence, 4500);
    assert.equal(flatmateBalances(saved).members[1].remainingPence, 2501);
    const other = council === 'newham' ? 'southwark' : 'newham';
    assert.deepEqual(after.accounts[other], before.accounts[other]);
  }
});
test('new departure cannot link a missing, changed-date or other-council household case, including first-save workspaces', () => {
  for (const council of ['newham', 'southwark']) for (const initial of [true, false]) {
    for (const bad of ['missing', 'date', 'other-council']) {
      const {before, after} = fixture(council), account = after.accounts[council];
      if (bad === 'missing') account.cases = [];
      if (bad === 'date') account.cases[0].householdProgress.changeDate = '2026-12-06';
      if (bad === 'other-council') {
        const other = council === 'newham' ? 'southwark' : 'newham';
        after.accounts[other].cases = [householdProgressCase({...freshHouseholdProgress(other, 'discount-maintenance'),
          action: 'household-change', householdStaying: true, changeDate: '2026-12-05'}, null, id(8))];
        account.cases = [];
      }
      assert.equal(isValidStateTransition(initial ? null : before, after), false, bad);
      assert.equal(validWorkspaceTransition(initial ? null : before, after), false, bad);
    }
  }
});
test('saved split remains immutable while its linked source can evolve; unlinked split makes no report claim', () => {
  const {before, after, departure} = fixture();
  const later = structuredClone(after);
  later.accounts.newham.cases[0].householdProgress.changeDate = '2026-12-06';
  assert(isValidStateTransition(after, later)); assert(validWorkspaceTransition(after, later));
  for (const mutate of [x => {delete x.departure;}, x => {x.departure.householdCaseId = '';},
    x => {x.departure.beforeMembers[0].sharePence++; x.departure.afterMembers[0].sharePence--;}]) {
    const bad = structuredClone(after); mutate(bad.accounts.newham.ledgers[0]);
    assert.equal(isValidStateTransition(after, bad), false);
    assert.equal(validWorkspaceTransition(after, bad), false);
  }
  const personal = structuredClone(before); personal.accounts.newham.cases = [];
  personal.accounts.newham.ledgers[0] = reviseFlatmateDeparture(before.accounts.newham.ledgers[0], {...departure, householdCaseId: ''});
  assert(isValidStateTransition(null, personal)); assert(validWorkspaceTransition(null, personal));
});
test('actual ledger save rejects stale epoch and consent before committing', async () => {
  const source = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
  const start = codeIndex(source, 'async function saveFlatmateLedger(');
  const end = source.indexOf('\n}', start) + 2;
  for (const field of ['sessionEpoch', 'expectedStorageConsent']) {
    const {before, after, ledger} = fixture(); let writes = 0;
    const c = vm.createContext({residentReady: () => true, privateLocked: false, storageLoading: false, storageBusy: false,
      authEpoch: 2, storageConsent: true, workspaceStore: {identityScope: 'synthetic'}, state: before,
      account: () => before.accounts.newham, structuredClone, toast() {}, commitJourneyWorkspace: async () => {writes++; return true;}});
    vm.runInContext(source.slice(start, end), c);
    const metadata = {councilId: 'newham', identityScope: 'synthetic', sessionEpoch: 2,
      expectedStorageConsent: true, storageConsent: true, expectedRecord: ledger};
    metadata[field] = field === 'sessionEpoch' ? 1 : false;
    assert.equal(await c.saveFlatmateLedger(after.accounts.newham.ledgers[0], metadata), false); assert.equal(writes, 0);
  }
});
test('encrypted synthetic storage preserves departure history and rejects cross-resident writes', async () => {
  const env = syntheticEnvironment();
  const request = async (user, method = 'GET', body) => {
    const response = await handleWorkspace(new Request('https://borough.test/api/workspace', {method,
      headers: {origin: 'https://borough.test', 'content-type': 'application/json', 'oai-authenticated-user-id': user},
      ...(body ? {body: JSON.stringify(body)} : {})}), env);
    return {status: response.status, ...await response.json()};
  };
  for (const council of ['newham', 'southwark']) {
    const {after} = fixture(council), current = await request('synthetic-a');
    const workspace = current.workspace ? structuredClone(current.workspace) : after;
    workspace.council = council;
    workspace.accounts[council] = after.accounts[council];
    const body = {workspace, revision: current.revision, identityScope: current.identityScope, storageConsent: true};
    assert.equal((await request('synthetic-b', 'PUT', body)).code, 'IDENTITY_CHANGED');
    assert.equal((await request('synthetic-a', 'PUT', body)).status, 200);
    assert.deepEqual((await request('synthetic-a')).workspace, workspace);
    const other = await request('synthetic-b');
    assert(!other.workspace || !other.workspace.accounts[council].ledgers?.length);
  }
});
