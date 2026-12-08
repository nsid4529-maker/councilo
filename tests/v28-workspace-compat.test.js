import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {isValidState, isValidStateTransition} from '../dist/model.js';
import {handleWorkspace, validWorkspace, validWorkspaceTransition} from '../worker/workspace.js';
import {CASE_EXTENSION_KEYS, validCaseExtensionUpdates} from '../dist/case-extensions.js';
import {affordabilityHistory} from '../dist/affordability-model.js';
import {freshArrangementComparison, arrangementComparisonDraft, arrangementComparisonCase} from '../dist/arrangement-comparison.js';
import {freshLandlordReport, updateLandlordReport, landlordReportDraft, landlordReportCase} from '../dist/landlord-report.js';
import {appendNoticeFact} from '../dist/notice-facts.js';
import {prepareBereavementRequest, bereavementRequestCase} from '../dist/bereavement-request.js';
import {freshOverlapBills, overlapBillsQuery, overlapBillsCase} from '../dist/overlap-bills.js';
import {handleDocuments} from '../worker/documents.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {receiptDocument} from './helpers/payment-receipt-fixtures.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = path.join(root, 'tests/fixtures/v28-workspaces');
const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
const release = 'ba4fc9bf6e2142a7762c0f0cfcb5ea818f20bc5f';
const hash = text => createHash('sha256').update(text).digest('hex');
const fixtures = manifest.fixtures.map(entry => {
  const text = fs.readFileSync(path.join(directory, entry.file), 'utf8');
  return {...entry, text, workspace: JSON.parse(text)};
});
let snapshot, historicalBrowser, historicalWorker;
const sources = new Map();

before(async () => {
  assert.equal(manifest.revision, release);
  assert.equal(manifest.data, 'synthetic-only');
  snapshot = fs.mkdtempSync(path.join(os.tmpdir(), 'borough-v28-compat-'));
  fs.writeFileSync(path.join(snapshot, 'package.json'), '{"type":"module"}');
  // Execute the immutable release validators, not a recreation using today's registry.
  function load(file) {
    if (sources.has(file)) return;
    assert.match(file, /^(dist|worker)\/[\w-]+\.js$/);
    const source = fs.readFileSync(path.join(root, 'tests/fixtures/v28-source', file), 'utf8');
    assert.equal(hash(source), manifest.sources[file], `Pinned source changed: ${file}`);
    sources.set(file, source);
    const output = path.join(snapshot, file);
    fs.mkdirSync(path.dirname(output), {recursive: true});
    fs.writeFileSync(output, source);
    for (const [, imported] of source.matchAll(/(?:from|import)\s*['"]([^'"]+)['"]/g)) {
      if (imported.startsWith('.')) load(path.posix.normalize(path.posix.join(path.posix.dirname(file), imported)));
    }
  }
  load('dist/model.js');
  load('worker/workspace.js');
  historicalBrowser = await import(pathToFileURL(path.join(snapshot, 'dist/model.js')));
  historicalWorker = await import(pathToFileURL(path.join(snapshot, 'worker/workspace.js')));
});
after(() => { if (snapshot) fs.rmSync(snapshot, {recursive: true, force: true}); });

test('fixture coverage derives from both v28 key lists, including empty and legacy records', () => {
  const browser = sources.get('dist/model.js').match(/exactKeys\(c,\[[^\]]*\],\[([^\]]*)\]\)/);
  const server = sources.get('worker/workspace.js').split('function wsCase(value)')[1]
    .match(/wsKeys\(value,\[[^\]]*\],\[([^\]]*)\]\)/);
  assert(browser && server, 'Review coverage if the pinned source key-list syntax changes');
  const core = ['issue', 'deadline', 'checkDate', 'hearingDate', 'dateKind'];
  const extensions = text => [...text.matchAll(/'([^']+)'/g)].map(match => match[1]).filter(key => !core.includes(key)).sort();
  const supported = extensions(browser[1]);
  assert.deepEqual(extensions(server[1]), supported);
  assert.deepEqual(manifest.fixtures.map(entry => entry.extension).filter(Boolean).sort(), supported);
  assert(supported.every(key => CASE_EXTENSION_KEYS.includes(key)));
  assert.equal(supported.length, 10, 'A different historical extension count needs source review');
  assert(fixtures.some(value => value.file === 'empty.json'));
  assert(fixtures.some(value => value.file === 'legacy-case.json'));
  const legacy = fixtures.find(value => value.file === 'legacy-affordability.json');
  for (const council of ['newham', 'southwark']) {
    assert(affordabilityHistory(legacy.workspace.accounts[council].cases[0]).length > 0);
  }
});

for (const fixture of fixtures) {
  test(`v28 ${fixture.file}: historical acceptance, current load and unchanged re-save in both councils`, () => {
    assert.equal(hash(fixture.text), fixture.sha256, 'Review fixture provenance before replacing any stored shape');
    assert(historicalBrowser.isValidState(fixture.workspace), 'Fixture must first be accepted by actual v28 browser');
    assert(historicalWorker.validWorkspace(fixture.workspace), 'Fixture must first be accepted by actual v28 worker');
    for (const council of ['newham', 'southwark']) {
      const stored = structuredClone(fixture.workspace);
      stored.council = council;
      const before = JSON.stringify(stored), next = JSON.parse(before);
      assert(historicalBrowser.isValidStateTransition(stored, next), 'Unchanged v28 browser save');
      assert(historicalWorker.validWorkspaceTransition(stored, next), 'Unchanged v28 server save');
      assert(isValidState(stored), `RELEASE BLOCKER: current browser rejects ${fixture.file}/${council}`);
      // validWorkspace checks wsCase for every record and binds each extension to its council.
      assert(validWorkspace(stored), `RELEASE BLOCKER: current worker rejects ${fixture.file}/${council}`);
      assert(isValidStateTransition(stored, next), `RELEASE BLOCKER: current browser re-save ${fixture.file}/${council}`);
      assert(validWorkspaceTransition(stored, next), `RELEASE BLOCKER: current server re-save ${fixture.file}/${council}`);
      for (const id of ['newham', 'southwark']) for (const item of stored.accounts[id].cases) {
        assert(validCaseExtensionUpdates(item, structuredClone(item)), `RELEASE BLOCKER: extension re-save ${fixture.file}/${id}`);
        if (fixture.extension) assert(Object.hasOwn(item, fixture.extension));
      }
      assert.equal(JSON.stringify(stored), before, 'Validation must not migrate or rewrite stored values');
      assert.equal(JSON.stringify(next), before, 'Unchanged save must preserve historical fields and logs');
    }
  });
}

test('populated history and malformed controls make this more than an empty-record smoke test', () => {
  for (const council of ['newham', 'southwark']) {
    const stored = file => fixtures.find(value => value.file === file).workspace.accounts[council].cases[0];
    const reply = stored('correspondence.json');
    assert(reply.correspondence.entries.length > 0);
    assert(reply.correspondence.complaint.events.length > 0);
    for (const [file, key, list] of [
      ['move-recovery.json', 'moveRecovery', 'events'], ['household-progress.json', 'householdProgress', 'events'],
      ['registration-progress.json', 'registrationProgress', 'events'], ['affordability-advice.json', 'affordabilityAdvice', 'events'],
      ['bill-history.json', 'billHistory', 'entries'], ['arrears-timeline.json', 'arrearsTimeline', 'entries'],
      ['evidence-checklist.json', 'evidenceChecklist', 'events']
    ]) {
      const item = stored(file);
      assert(item[key][list].length > 0, `Expected populated ${file}/${council}`);
      const removed = structuredClone(item); removed[key][list] = [];
      assert.equal(validCaseExtensionUpdates(item, removed), false, `Historical records may not silently disappear: ${file}`);
    }
    assert(stored('refund.json').refund.sentOn);
    const malformed = structuredClone(fixtures.find(value => value.file === 'legacy-case.json').workspace);
    malformed.accounts[council].cases[0].logs[0].date = '2026-02-30';
    assert.equal(historicalBrowser.isValidState(malformed), false);
    assert.equal(historicalWorker.validWorkspace(malformed), false);
    assert.equal(isValidState(malformed), false);
    assert.equal(validWorkspace(malformed), false);
    const foreign = structuredClone(fixtures.find(value => value.file === 'refund.json').workspace);
    foreign.accounts[council].cases[0].refund.councilId = council === 'newham' ? 'southwark' : 'newham';
    assert.equal(historicalBrowser.isValidState(foreign), false);
    assert.equal(historicalWorker.validWorkspace(foreign), false);
    assert.equal(isValidState(foreign), false);
    assert.equal(validWorkspace(foreign), false);
  }
});

// Populated post-v28 shapes use current production builders; no unknown-key facsimile.
const preparedOn = '2026-12-05';
const currentExtensions = {
  arrangementComparison(item, council) {
    const value = {...freshArrangementComparison(council), accountReference: 'SYNTHETIC',
      taxYear: '2026/27', arrangementReference: 'Synthetic arrangement',
      obligations: [{id: 'synthetic-due', dueDate: '2026-12-01', amountPence: 10000}],
      payments: [{id: 'synthetic-paid', sourceId: '', date: '2026-12-01', amountPence: 10000,
        reference: 'SYNTHETIC-PAYMENT', proofReference: 'Synthetic receipt',
        allocations: [{obligationId: 'synthetic-due', amountPence: 10000}]}]};
    return arrangementComparisonCase(item, value, arrangementComparisonDraft(value, preparedOn), preparedOn);
  },
  landlordReport(item, council) {
    const value = updateLandlordReport(freshLandlordReport(council), {
      address: '12 Synthetic Road', tenancyStart: '2026-10-01', moveInDate: '2026-10-05',
      reportDate: '2026-10-02', reportReference: 'SYNTHETIC-REPORT',
      reportSummary: 'Synthetic tenancy report awaiting a reply.', confirmation: 'landlord-said-reported'
    }, preparedOn);
    value.draft = landlordReportDraft(value);
    return landlordReportCase(value, {...item, type: 'landlord-report'}, item.id, {now: preparedOn});
  },
  noticeFacts(item, council, document) {
    assert.equal(document.council, council);
    return appendNoticeFact(item, document);
  },
  ombudsmanPreparation(item) {
    // This two-field record is the exact shape saved by the production preparation UI.
    return {...item, ombudsmanPreparation: {version: 1, awarenessDate: '2026-01-15'}};
  },
  bereavementRequest(item, council) {
    return bereavementRequestCase(prepareBereavementRequest(item, council, {mentionBereavement: true}), item);
  },
  overlapBills(item, council) {
    const value = freshOverlapBills(council);
    value.bills.forEach((bill, index) => Object.assign(bill, {
      address: `${index + 1} Synthetic Road`, accountReference: `SYNTHETIC-${index}`,
      taxYear: '2026/2027', periodFrom: '2026-11-01', periodTo: '2026-11-30', reviewed: true
    }));
    value.dates.moveOutDate = '2026-11-01';
    value.dates.oldTenancyEndDate = '2026-11-30';
    value.draft = overlapBillsQuery(value, council);
    value.reviewed = true;
    return overlapBillsCase(value, item);
  }
};

function syntheticRequest(method = 'GET', body, pathname = '/api/workspace') {
  return new Request(`https://borough.test${pathname}`, {
    method, headers: {origin: 'https://borough.test', 'content-type': 'application/json',
      'oai-authenticated-user-id': 'synthetic-rollback'},
    ...(body ? {body: JSON.stringify(body)} : {})
  });
}
async function currentCall(env, method = 'GET', body, pathname = '/api/workspace') {
  const handler = pathname === '/api/documents' ? handleDocuments : handleWorkspace;
  const response = await handler(syntheticRequest(method, body, pathname), env);
  return {status: response.status, ...await response.json()};
}
const savePayload = (loaded, workspace) => ({workspace, storageConsent: true,
  identityScope: loaded.identityScope, revision: loaded.revision});

test('rollback coverage includes every case extension introduced after the pinned v28 release', () => {
  const oldKeys = manifest.fixtures.map(fixture => fixture.extension).filter(Boolean);
  assert.deepEqual(Object.keys(currentExtensions).sort(), CASE_EXTENSION_KEYS.filter(key => !oldKeys.includes(key)).sort(),
    'New stored extensions require an explicit rollback fixture and policy review');
});

for (const [extension, build] of Object.entries(currentExtensions)) {
  test(`rollback blocked for ${extension}: actual v28 rejects; current encrypted round trip preserves both councils`, async () => {
    for (const council of ['newham', 'southwark']) {
      const env = syntheticEnvironment();
      const baseline = structuredClone(fixtures.find(fixture => fixture.file === 'legacy-case.json').workspace);
      baseline.council = council;
      const first = await currentCall(env, 'PUT', savePayload(await currentCall(env), baseline));
      assert.equal(first.status, 200);
      const oldBaseline = await historicalWorker.handleWorkspace(syntheticRequest(), env);
      assert.equal(oldBaseline.status, 200, 'Actual v28 can decrypt and load the baseline in this same store');
      assert.deepEqual((await oldBaseline.json()).workspace, baseline);
      let document;
      if (extension === 'noticeFacts') {
        const input = receiptDocument();
        input.council = council;
        Object.assign(input.metadata, {documentType: 'summons', deadline: '2026-12-12',
          hearingDate: '2026-12-15', printedCostsPence: 6500});
        const index = await currentCall(env, 'GET', undefined, '/api/documents');
        const archived = await currentCall(env, 'POST', {identityScope: index.identityScope,
          revision: index.revision, storageConsent: true, document: input}, '/api/documents');
        assert.equal(archived.status, 201);
        document = archived.document;
      }
      const state = structuredClone(baseline);
      state.accounts[council].cases[0] = build(state.accounts[council].cases[0], council, document);
      const item = state.accounts[council].cases[0];
      assert(Object.hasOwn(item, extension));
      const before = JSON.stringify(state), next = JSON.parse(before);
      assert(isValidState(state));
      assert(validWorkspace(state));
      assert(isValidStateTransition(baseline, state));
      assert(validWorkspaceTransition(baseline, state));
      assert(isValidStateTransition(state, next));
      assert(validWorkspaceTransition(state, next));
      assert.equal(historicalBrowser.isValidState(state), false);
      assert.equal(historicalWorker.validWorkspace(state), false);
      assert.equal(historicalBrowser.isValidStateTransition(state, next), false);
      assert.equal(historicalWorker.validWorkspaceTransition(state, next), false);
      // Isolate the rejected field in a test-only control, never a rollback migration.
      const control = structuredClone(state);
      delete control.accounts[council].cases[0][extension];
      assert(historicalBrowser.isValidState(control), `${extension}: otherwise v28-compatible case`);
      assert(historicalWorker.validWorkspace(control), `${extension}: otherwise v28-compatible workspace`);
      const saved = await currentCall(env, 'PUT', savePayload(first, state));
      assert.equal(saved.status, 200);
      const loaded = await currentCall(env);
      assert.equal(loaded.status, 200);
      assert.deepEqual(loaded.workspace, state);
      const storedBytes = [...env.VAULT_BUCKET.objects.entries()].map(([key, value]) => [key, {...value}]);
      const oldRead = await historicalWorker.handleWorkspace(syntheticRequest(), env);
      assert.equal(oldRead.status, 500, 'Actual v28 cannot load the current encrypted record');
      assert.deepEqual([...env.VAULT_BUCKET.objects.entries()], storedBytes, 'Failed v28 read must not rewrite storage');
      const resaved = await currentCall(env, 'PUT', savePayload(loaded, next));
      assert.equal(resaved.status, 200);
      assert.deepEqual((await currentCall(env)).workspace, state, 'No fields, facts or original logs may be discarded');
      assert.equal(JSON.stringify(state), before, 'Readers and writers must not mutate the fixture');
    }
  });
}
