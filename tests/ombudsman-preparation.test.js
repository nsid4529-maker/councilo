import test from 'node:test';
import assert from 'node:assert/strict';
import {isOmbudsmanPreparation, isOmbudsmanCheckDate, ombudsmanTiming, validOmbudsmanPreparationUpdate} from '../dist/ombudsman-preparation.js';
import {COUNCILS} from '../dist/councils.js';
const input = awarenessDate => ({version: 1, awarenessDate});
test('first awareness is exact, optional on old cases, and never inferred', () => {
  assert.equal(isOmbudsmanPreparation(input('2026-11-30')), true);
  for (const value of [null, {}, {...input('2026-11-30'), extra: 1}, input(''), input('2026-02-29'), input('0999-01-01'), input('9999-01-01')])
    assert.equal(isOmbudsmanPreparation(value), false);
  for (const council of ['newham', 'southwark']) {
    assert.equal(ombudsmanTiming(council, '', {asOf: '2026-12-05'}).milestone, null);
    assert.equal(ombudsmanTiming(council, '2026-12-06', {asOf: '2026-12-05'}).state, 'invalid');
    const result = ombudsmanTiming(council, '2025-12-05', {asOf: '2026-12-05'});
    assert.equal(result.milestone, '2026-12-05');
    assert.equal(result.state, 'at-or-beyond');
    assert.match(result.message, /late complaints may be considered/);
    assert.match(result.guidance, /does not pause recovery/);
  }
});
test('freshness and council scope fail closed; twelve months is a planning marker', () => {
  const options = {asOf: '2026-12-05'};
  assert.equal(ombudsmanTiming('lambeth', '2025-12-01', options).milestone, null);
  assert.equal(ombudsmanTiming('newham', '2025-12-01', {asOf: '2027-03-05'}).state, 'needs-review');
  assert.equal(ombudsmanTiming('newham', '2026-12-01', options).milestone, '2027-12-01');
  assert.match(ombudsmanTiming('newham', '2026-12-01', options).message, /not a guaranteed last day/);
  const original = COUNCILS.newham.ombudsmanTiming;
  try {
    COUNCILS.newham.ombudsmanTiming = {...original, checked: '2024-01-01', reviewAfter: '2025-03-01'};
    assert.equal(ombudsmanTiming('newham', '2024-02-29', {asOf: '2024-12-05'}).milestone, '2025-02-28');
  } finally { COUNCILS.newham.ombudsmanTiming = original; }
});

test('encrypted timing persistence rejects forged identities and malformed state, preserving other case records', async () => {
  const {freshState, isValidState} = await import('../dist/model.js');
  const {handleWorkspace, validWorkspace} = await import('../worker/workspace.js');
  const {syntheticEnvironment} = await import('./helpers/synthetic-bucket.js');
  const env = syntheticEnvironment();
  const call = async (user, method = 'GET', body) => {
    const response = await handleWorkspace(new Request('https://borough.test/api/workspace', {method,
      headers: {'content-type': 'application/json', origin: 'https://borough.test', 'oai-authenticated-user-id': user},
      ...(body ? {body: JSON.stringify(body)} : {})}), env);
    return {status: response.status, ...await response.json()};
  };
  const original = freshState(false);
  original.accounts.southwark.cases.push({id: 'synthetic-99', type: 'query', title: 'Synthetic service problem', status: 'Needs you',
    urgent: false, due: '2026-12-10', notes: 'Original evidence stays', logs: [{date: '2026-12-01', text: 'Synthetic original note'}]});
  const loaded = await call('synthetic-a');
  const candidate = structuredClone(original);
  candidate.accounts.southwark.cases[0].ombudsmanPreparation = input('2025-12-04');
  assert.equal(isValidState(original), true);
  assert.equal(isValidState(candidate), true);
  assert.equal(validWorkspace(candidate), true);
  const body = {workspace: candidate, storageConsent: true, identityScope: loaded.identityScope, revision: loaded.revision};
  assert.equal((await call('synthetic-b', 'PUT', body)).code, 'IDENTITY_CHANGED');
  const future = structuredClone(candidate);
  future.accounts.southwark.cases[0].ombudsmanPreparation.awarenessDate = '9998-12-31';
  assert.equal((await call('synthetic-a', 'PUT', {...body, workspace: future})).code, 'HISTORY_CHANGED');
  const saved = await call('synthetic-a', 'PUT', body);
  assert.equal(saved.status, 200);
  assert.deepEqual((await call('synthetic-a')).workspace, candidate);
  assert.notDeepEqual((await call('synthetic-b')).workspace, candidate);
  assert.equal((await call('synthetic-a', 'PUT', body)).status, 409);
  const invalid = structuredClone(candidate);
  invalid.accounts.southwark.cases[0].ombudsmanPreparation.awarenessDate = '2026-02-30';
  assert.equal(validWorkspace(invalid), false);
  assert.equal(isValidState(invalid), false);
  for (const stored of env.VAULT_BUCKET.objects.values()) assert(!stored.value.includes('Synthetic service problem'));
});


test('new or changed awareness dates cannot be future-dated at the shared write boundary', () => {
  const options = {asOf: '2026-12-05'};
  assert.equal(validOmbudsmanPreparationUpdate(undefined, input('2026-12-06'), options), false);
  assert.equal(validOmbudsmanPreparationUpdate(input('2026-11-01'), input('2026-12-06'), options), false);
  assert.equal(validOmbudsmanPreparationUpdate(undefined, input('2026-12-05'), options), true);
  assert.equal(validOmbudsmanPreparationUpdate(input('2026-12-06'), input('2026-12-06'), options), true);
});

test('personal check dates use real calendar days and do not backdate reminders', () => {
  for (const date of ['2026-12-05', '2028-02-29', '2100-12-31'])
    assert.equal(isOmbudsmanCheckDate(date, {asOf: '2026-12-05'}), true);
  for (const date of ['', null, '2026-12-04', '2027-02-29', '2028-02-30', '2101-01-01'])
    assert.equal(isOmbudsmanCheckDate(date, {asOf: '2026-12-05'}), false);
  assert.equal(isOmbudsmanCheckDate('2026-12-05', {asOf: '2026-02-30'}), false);
});
