import {installCasePreparationSaves} from './helpers/preparation-saves.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {codeIndex} from './helpers/source-code.js';
import {freshState, isValidState} from '../dist/model.js';
import {isOmbudsmanPreparation} from '../dist/ombudsman-preparation.js';
const source = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const part = (from, to) => source.slice(codeIndex(source, from), codeIndex(source, to));
function harness() {
  const state = freshState(false);
  state.accounts.newham.cases.push({id: 'same-case', type: 'query', title: 'Synthetic', status: 'Awaiting council', urgent: false,
    due: '2026-12-10', notes: 'Keep this note', logs: [{date: '2026-12-01', text: 'Synthetic contact'}]});
  let writes = 0;
  const c = vm.createContext({state, privateLocked: false, storageLoading: false, storageBusy: false, authEpoch: 1,
    residentReady: () => true, workspaceStore: {identityScope: 'synthetic-a'},
    account: () => state.accounts[state.council], isOmbudsmanPreparation, ombudsmanToday: () => '2026-12-05', structuredClone,
    commitJourneyWorkspace: async next => {assert.equal(isValidState(next), true); writes++; Object.assign(state, next); return true;}});
  installCasePreparationSaves(c);
 vm.runInContext(part('async function saveOmbudsmanPreparation(', 'async function saveHouseholdProfile('), c);
  const meta = {councilId: 'newham', identityScope: 'synthetic-a', sessionEpoch: 1, storageConsent: true,
    originalCase: structuredClone(state.accounts.newham.cases[0])};
  return {c, state, meta, writes: () => writes};
}
test('app timing save changes only selected existing case preparation; never creates or sends a complaint', async () => {
  const h = harness(), prior = structuredClone(h.meta.originalCase), value = {version: 1, awarenessDate: '2025-12-01'};
  const result = await h.c.saveOmbudsmanPreparation(value, h.meta);
  assert.deepEqual(structuredClone(result), {...prior, ombudsmanPreparation: value});
  assert.equal(h.writes(), 1);
});
test('app timing save rejects stale identity, council, epoch, case, consent and future/invalid date', async () => {
  for (const change of [h => h.c.privateLocked = true, h => h.c.storageLoading = true, h => h.c.storageBusy = true,
    h => h.meta.identityScope = 'synthetic-b', h => h.meta.councilId = 'southwark', h => h.meta.sessionEpoch = 2,
    h => h.meta.storageConsent = false, h => h.meta.originalCase.title = 'Outdated',
    h => h.state.accounts.newham.cases = []]) {
    const h = harness(); change(h);
    assert.equal(await h.c.saveOmbudsmanPreparation({version: 1, awarenessDate: '2025-12-01'}, h.meta), false);
    assert.equal(h.writes(), 0);
  }
  for (const awarenessDate of ['2026-12-06', '2026-02-30', '']) {
    const h = harness();
    assert.equal(await h.c.saveOmbudsmanPreparation({version: 1, awarenessDate}, h.meta), false);
    assert.equal(h.writes(), 0);
  }
});
test('optional Ombudsman personal check date preserves notice dates and case history', async () => {
  const h = harness(), item = h.state.accounts.newham.cases[0];
  Object.assign(item, {deadline: '2026-12-09', hearingDate: '2026-12-11', checkDate: '2026-12-20'});
  h.meta.originalCase = structuredClone(item);
  h.meta.personalCheckDate = '2026-12-06';
  const result = await h.c.saveOmbudsmanPreparation({version: 1, awarenessDate: '2025-12-01'}, h.meta);
  assert.deepEqual(structuredClone(result), {...h.meta.originalCase, checkDate: '2026-12-06',
    ombudsmanPreparation: {version: 1, awarenessDate: '2025-12-01'}});
  assert.equal(h.writes(), 1);
});
test('invalid personal check dates or completed cases cannot create an Ombudsman reminder', async () => {
  for (const day of ['', null, '2026-12-04', '2026-02-30', '2101-01-01', '<script>']) {
    const h = harness(); h.meta.personalCheckDate = day;
    assert.equal(await h.c.saveOmbudsmanPreparation({version: 1, awarenessDate: '2025-12-01'}, h.meta), false);
    assert.equal(h.writes(), 0);
  }
  const h = harness(); h.state.accounts.newham.cases[0].status = 'Done';
  h.meta.originalCase = structuredClone(h.state.accounts.newham.cases[0]); h.meta.personalCheckDate = '2026-12-06';
  assert.equal(await h.c.saveOmbudsmanPreparation({version: 1, awarenessDate: '2025-12-01'}, h.meta), false);
  assert.equal(h.writes(), 0);
});
