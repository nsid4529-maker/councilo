import {installCasePreparationSaves} from './helpers/preparation-saves.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {codeIndex} from './helpers/source-code.js';
import {
  freshState,
  isValidState,
  isValidStateTransition
} from '../dist/model.js';
import {
  freshLandlordReport,
  landlordReportDraft,
  landlordReportCase
} from '../dist/landlord-report.js';
import {
  correspondenceDraftSnapshot,
  recordCorrespondence,
  freshCorrespondence
} from '../dist/correspondence-model.js';
import {
  validWorkspace,
  validWorkspaceTransition,
  handleWorkspace
} from '../worker/workspace.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {createCasePack} from '../dist/case-pack.js';
const raw = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8'),
  scope = 'a'.repeat(64),
  other = 'b'.repeat(64),
  day = '2026-12-05';
const part = (start, end) =>
  raw.slice(codeIndex(raw, start), codeIndex(raw, end));
function item(council = 'newham') {
  const record = {
    ...freshLandlordReport(council),
    address: '18 Synthetic Lane',
    reportDate: '2026-11-01',
    reportReference: 'SYNTHETIC-REPORT',
    confirmation: 'landlord-said-reported'
  };
  record.draft = landlordReportDraft(record);
  return landlordReportCase(record, null, 'synthetic-landlord', {now: day});
}
function harness({save, secure = true} = {}) {
  const writes = [],
    state = freshState(false),
    store = {
      identityScope: scope,
      revision: 'synthetic-1',
      async save(candidate) {
        writes.push(structuredClone(candidate));
        return save
          ? save(candidate)
          : {workspace: structuredClone(candidate), identityScope: scope};
      }
    };
  const runtime = vm.createContext({
    state,
    workspaceStore: store,
    storageConsent: secure,
    privateLocked: false,
    storageBusy: false,
    storageLoading: false,
    storageWarning: '',
    pendingWorkspaceWrite: null,
    residentAccess: {phase: 'ready', entered: true},
    structuredClone,
    landlordReportCase,
    isValidState,
    isValidStateTransition,
    workspaceFormSignature: () => 'synthetic-form',
    render() {},
    toast() {},
    $: () => ({disabled: false})
  });
  installCasePreparationSaves(runtime);
 vm.runInContext(
    'const account=()=>state.accounts[state.council];' +
      part('function residentReady()', 'function rememberDocumentSelection(') +
      part(
        'function getLandlordSources(',
        'async function saveRegistrationProgress('
      ) +
      part(
        'async function commitJourneyWorkspace(',
        'async function saveMovingJourney('
      ),
    runtime
  );
  return {runtime, store, writes};
}
const meta = (h, originalCase = null) => ({
  councilId: h.runtime.state.council,
  identityScope: scope,
  originalCase,
  storageConsent: h.runtime.storageConsent,
  expectedStorageConsent: h.runtime.storageConsent,
  chase: null,
  reopen: false
});
test('actual save callbacks preserve both councils, append a recorded chase and retain notices/correspondence exactly', async () => {
  for (const council of ['newham', 'southwark']) {
    const h = harness();
    h.runtime.state.council = council;
    const first = item(council);
    assert.deepEqual(await h.runtime.saveLandlordReport(first, meta(h)), first);
    const old = h.runtime.state.accounts[council].cases[0];
    Object.assign(old, {
      deadline: '2026-12-12',
      hearingDate: '2026-12-08',
      due: '2026-12-08',
      dateKind: 'notice',
      urgent: true,
      notes: 'Exact resident evidence',
      logs: [{date: '2026-11-01', text: 'Original log'}],
      correspondence: freshCorrespondence()
    });
    const original = structuredClone(old),
      chase = {
        date: '2026-12-01',
        reference: 'SYNTHETIC-CHASE',
        note: 'Asked for progress'
      },
      next = landlordReportCase(old.landlordReport, old, old.id, {
        chase,
        now: day
      });
    assert.deepEqual(
      await h.runtime.saveLandlordReport(next, {...meta(h, original), chase}),
      next
    );
    assert.deepEqual(next.correspondence, original.correspondence);
    assert.equal(next.due, '2026-12-08');
    assert.equal(next.logs.length, 2);
    assert.deepEqual(next.logs[0], original.logs[0]);
    assert.equal(next.notes, original.notes);
  }
});
test('stale original, wrong identity/council/consent, locked UI and unrelated canonical edits reject without storage writes', async () => {
  for (const change of [
    (h, m) => (m.identityScope = other),
    (h, m) => (m.councilId = 'southwark'),
    (h, m) => (m.expectedStorageConsent = false),
    (h, m) => (m.originalCase = {id: 'stale'}),
    h => (h.runtime.privateLocked = true),
    h => (h.runtime.storageBusy = true)
  ]) {
    const h = harness(),
      m = meta(h);
    change(h, m);
    assert.equal(await h.runtime.saveLandlordReport(item(), m), false);
    assert.equal(h.writes.length, 0);
  }
  const h = harness(),
    next = item();
  next.status = 'Done';
  assert.equal(await h.runtime.saveLandlordReport(next, meta(h)), false);
  assert.equal(h.writes.length, 0);
});
test('failed save keeps pending candidate and original state; old resident response never adopts into another account', async () => {
  const failed = harness({
      save: async () => {
        throw new Error('Synthetic interrupted write');
      }
    }),
    before = structuredClone(failed.runtime.state);
  assert.equal(
    await failed.runtime.saveLandlordReport(item(), meta(failed)),
    false
  );
  assert.deepEqual(failed.runtime.state, before);
  assert.deepEqual(
    failed.runtime.pendingWorkspaceWrite.workspace.accounts.newham.cases[0],
    item()
  );
  let release;
  const h = harness({
    save: workspace =>
      new Promise(
        resolve => (release = () => resolve({workspace, identityScope: scope}))
      )
  });
  const pending = h.runtime.saveLandlordReport(item(), meta(h));
  const replacement = freshState(false);
  h.runtime.state = replacement;
  h.store.identityScope = other;
  release();
  assert.equal(await pending, false);
  assert.equal(h.runtime.state, replacement);
});
test('tab-only saving stays local and explicit secure opt-in uses the existing workspace path', async () => {
  const h = harness({secure: false});
  assert.deepEqual(await h.runtime.saveLandlordReport(item(), meta(h)), item());
  assert.equal(h.writes.length, 0);
  const original = structuredClone(h.runtime.state.accounts.newham.cases[0]);
  assert.deepEqual(
    await h.runtime.saveLandlordReport(original, {
      ...meta(h, original),
      storageConsent: true
    }),
    original
  );
  assert.equal(h.writes.length, 1);
  assert.equal(h.runtime.storageConsent, true);
});
test('source picker uses matching reviewed property sides only, never report confirmation or tenant identity', () => {
  const h = harness();
  h.runtime.state.accounts.newham.cases.push({
    id: 'registration',
    registrationProgress: {
      address: 'Saved registration',
      postcode: 'E1 1AA',
      moveDate: '2027-01-01'
    }
  });
  const details = {
    oldAddress: 'Old synthetic address',
    oldPostcode: 'E1 1AA',
    oldAccountReference: 'OLD-SYNTHETIC',
    oldTenancyEndDate: '2026-11-02',
    moveOutDate: '2026-11-01',
    newAddress: 'New synthetic address',
    newPostcode: 'SE1 1AA',
    newAccountReference: 'NEW-SYNTHETIC',
    newTenancyStartDate: '2026-11-03',
    moveInDate: '2026-11-04',
    fullName: 'Do not copy',
    email: 'synthetic@example.test'
  };
  h.runtime.state.moves = [
    {
      id: 'synthetic-move',
      reviewed: true,
      fromCouncil: 'newham',
      toCouncil: 'southwark',
      details
    },
    {
      id: 'unreviewed',
      reviewed: false,
      fromCouncil: 'newham',
      toCouncil: 'newham',
      details
    }
  ];
  const rows = h.runtime.getLandlordSources({
    councilId: 'newham',
    identityScope: scope
  });
  assert.equal(rows.length, 2);
  assert.deepEqual(Object.keys(rows[0].fields), ['address', 'postcode']);
  assert.equal(rows[1].fields.accountReference, 'OLD-SYNTHETIC');
  assert.equal(rows[1].fields.moveOutDate, '2026-11-01');
  assert(!JSON.stringify(rows).includes('Do not copy'));
  rows[1].fields.address = 'changed copy';
  assert.equal(details.oldAddress, 'Old synthetic address');
  h.runtime.state.council = 'southwark';
  const south = h.runtime.getLandlordSources({
    councilId: 'southwark',
    identityScope: scope
  });
  assert.equal(south.length, 1);
  assert.equal(south[0].fields.accountReference, 'NEW-SYNTHETIC');
  assert.throws(
    () =>
      h.runtime.getLandlordSources({councilId: 'newham', identityScope: scope}),
    /changed/
  );
});
test('client/server reject wrong type/council, future report and erased history with matching legacy compatibility', () => {
  const original = freshState(false);
  assert(isValidState(original));
  assert(validWorkspace(original));
  const next = structuredClone(original);
  next.accounts.newham.cases.push(item());
  assert(isValidState(next));
  assert(validWorkspace(next));
  assert(isValidStateTransition(original, next));
  assert(validWorkspaceTransition(original, next));
  for (const mutate of [
    x => (x.accounts.newham.cases[0].type = 'query'),
    x => (x.accounts.newham.cases[0].landlordReport.councilId = 'southwark'),
    x => (x.accounts.newham.cases[0].landlordReport.role = ['landlord'])
  ]) {
    const bad = structuredClone(next);
    mutate(bad);
    assert.equal(isValidState(bad), false);
    assert.equal(validWorkspace(bad), false);
  }
  const future = structuredClone(next);
  future.accounts.newham.cases[0].landlordReport.reportDate = '2099-01-01';
  assert.equal(isValidStateTransition(original, future), false);
  assert.equal(validWorkspaceTransition(original, future), false);
  next.accounts.newham.cases[0].logs.push({
    date: '2026-11-02',
    text: 'Original chase evidence'
  });
  const erased = structuredClone(next);
  erased.accounts.newham.cases[0].logs = [];
  assert.equal(isValidStateTransition(next, erased), false);
  assert.equal(validWorkspaceTransition(next, erased), false);
  const malformed = structuredClone(next);
  malformed.accounts.newham.cases[0].landlordReport.draftStage = 'review';
  malformed.accounts.newham.cases[0].correspondence = {
    complaint: {track: 'service', events: null}
  };
  assert.equal(isValidState(malformed), false);
  assert.equal(validWorkspace(malformed), false);
});
test('encrypted workspace roundtrip and export preserve original draft and receipt-only acknowledgement distinction', async () => {
  const env = syntheticEnvironment();
  const call = async (method, body, user = 'synthetic-a') => {
    const request = new Request('https://borough.test/api/workspace', {
        method,
        headers: {
          origin: 'https://borough.test',
          'content-type': 'application/json',
          'oai-authenticated-user-id': user
        },
        ...(body ? {body: JSON.stringify(body)} : {})
      }),
      result = await handleWorkspace(request, env);
    return {status: result.status, ...(await result.json())};
  };
  const loaded = await call('GET'),
    state = freshState(false),
    saved = item();
  saved.correspondence = recordCorrespondence(
    freshCorrespondence(),
    {
      id: '10000000-0000-4000-8000-000000000077',
      receivedOn: '2026-12-01',
      channel: 'email',
      text: 'We have received your enquiry; no decision yet.',
      reference: 'SYNTHETIC-ACK',
      documentId: '',
      outgoingDraft: correspondenceDraftSnapshot(saved)
    },
    day
  );
  state.accounts.newham.cases.push(saved);
  const result = await call('PUT', {
    identityScope: loaded.identityScope,
    revision: loaded.revision,
    storageConsent: true,
    workspace: state
  });
  assert.equal(result.status, 200);
  assert.deepEqual((await call('GET')).workspace, state);
  assert.equal((await call('GET', null, 'synthetic-b')).workspace, null);
  assert.equal(
    saved.correspondence.entries[0].outgoingDraft,
    saved.landlordReport.draft
  );
  const exported = createCasePack({
    councilId: 'newham',
    item: saved,
    exportedOn: day
  });
  assert.match(exported, /TENANCY REPORT FOLLOW-UP/);
  assert.match(exported, /SYNTHETIC-REPORT/);
  assert.match(exported, /not liability decision/);
  assert.match(exported, /no decision yet/);
  for (const value of env.VAULT_BUCKET.objects.values())
    assert(!value.value.includes('SYNTHETIC-REPORT'));
});
