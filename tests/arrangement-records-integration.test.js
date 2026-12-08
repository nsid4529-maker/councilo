import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState, isValidState} from '../dist/model.js';
import {freshArrangementComparison, arrangementComparisonCase, arrangementComparisonDraft} from '../dist/arrangement-comparison.js';
import {handleWorkspace, validWorkspace} from '../worker/workspace.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {createCasePack} from '../dist/case-pack.js';

const day = '2026-12-06';
const caseRecord = () => ({id: 'synthetic-arrangement', type: 'summons', title: 'Synthetic arrangement review',
  status: 'Awaiting council', due: '2026-12-10', deadline: '2026-12-10', urgent: true,
  notes: 'Original synthetic case', logs: [{date: '2026-12-01', text: 'Original synthetic contact'}]});
function comparison(councilId) {
  return {...freshArrangementComparison(councilId), accountReference: 'SYNTHETIC-ACCOUNT', taxYear: '2026/2027',
    arrangementReference: 'SYNTHETIC-TERMS', obligations: [{id: 'synthetic-obligation', dueDate: '2026-12-01', amountPence: 12000}]};
}
const api = env => async (user, method = 'GET', body) => {
  const response = await handleWorkspace(new Request('https://borough.test/api/workspace', {method,
    headers: {origin: 'https://borough.test', 'content-type': 'application/json', 'oai-authenticated-user-id': user},
    ...(body ? {body: JSON.stringify(body)} : {})}), env);
  return {status: response.status, ...await response.json()};
};
const payload = (loaded, workspace) => ({workspace, revision: loaded.revision,
  identityScope: loaded.identityScope, storageConsent: true});

test('structured comparison saves preserve legacy cases and survive encrypted resident-scoped reload', async () => {
  for (const councilId of ['newham', 'southwark']) {
    const env = syntheticEnvironment(), call = api(env), state = freshState(false);
    state.council = councilId; state.accounts[councilId].cases = [caseRecord()];
    const empty = await call('synthetic-a');
    assert.equal((await call('synthetic-a', 'PUT', payload(empty, state))).status, 200);
    const legacy = await call('synthetic-a'), value = comparison(councilId);
    const saved = arrangementComparisonCase(state.accounts[councilId].cases[0], value, arrangementComparisonDraft(value, day), day);
    assert(saved.arrangementComparison, 'New saves require a structured record');
    assert.deepEqual(saved.logs.slice(0, 1), caseRecord().logs);
    state.accounts[councilId].cases[0] = saved;
    assert(isValidState(state)); assert(validWorkspace(state));
    assert.equal((await call('synthetic-b', 'PUT', payload(legacy, state))).code, 'IDENTITY_CHANGED');
    assert.equal((await call('synthetic-a', 'PUT', payload(legacy, state))).status, 200);
    const reloaded = await call('synthetic-a');
    assert.deepEqual(reloaded.workspace, state);
    assert.notDeepEqual((await call('synthetic-b')).workspace, state);
    assert.equal((await call('synthetic-a', 'PUT', payload(reloaded, structuredClone(state)))).status, 200);
    assert.match(createCasePack({councilId, item: saved, exportedOn: day}), /SYNTHETIC-TERMS/);
    for (const object of env.VAULT_BUCKET.objects.values()) assert(!object.value.includes('SYNTHETIC-TERMS'));
  }
});

test('server rejects structured history removal, rewritten facts or text, and council rebinding without altering storage', async () => {
  for (const councilId of ['newham', 'southwark']) {
    const env = syntheticEnvironment(), call = api(env), state = freshState(false), value = comparison(councilId);
    state.council = councilId;
    state.accounts[councilId].cases = [arrangementComparisonCase(caseRecord(), value, arrangementComparisonDraft(value, day), day)];
    const empty = await call('synthetic-a');
    assert.equal((await call('synthetic-a', 'PUT', payload(empty, state))).status, 200);
    for (const change of [
      item => { delete item.arrangementComparison; },
      item => { item.arrangementComparison.entries = []; },
      item => { item.arrangementComparison.entries[0].value.accountReference = 'SYNTHETIC-OTHER'; },
      item => { const entry = item.arrangementComparison.entries[0]; entry.text = 'Changed wording'; item.logs[entry.logIndex].text = entry.text; },
      item => { item.arrangementComparison.councilId = councilId === 'newham' ? 'southwark' : 'newham'; }
    ]) {
      const current = await call('synthetic-a'), modified = structuredClone(state);
      change(modified.accounts[councilId].cases[0]);
      const result = await call('synthetic-a', 'PUT', payload(current, modified));
      assert.notEqual(result.status, 200);
      assert.deepEqual((await call('synthetic-a')).workspace, state);
    }
  }
});
