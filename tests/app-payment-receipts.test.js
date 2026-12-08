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
import {validDocumentInput} from '../dist/documents-model.js';
import {
  paymentWithReceipt,
  paymentWithoutReceipt,
  validPaymentReceipt
} from '../dist/payment-receipts.js';
import {
  receiptId,
  receiptPayment,
  reviewedReceipt
} from './helpers/payment-receipt-fixtures.js';

const source = fs.readFileSync(
  new URL('../dist/app.js', import.meta.url),
  'utf8'
);
const scope = 'a'.repeat(64),
  other = 'b'.repeat(64);
const part = (start, end) =>
  source.slice(codeIndex(source, start), codeIndex(source, end));
const response = (value, status = 200) => ({
  status,
  ok: status === 200,
  headers: new Headers({'content-type': 'application/json'}),
  json: async () => value
});
const documentRecord = council => {
  const {status, ...record} = reviewedReceipt();
  return {...record, council};
};
function harness({secure = true, fetcher, save} = {}) {
  const state = freshState(false),
    writes = [],
    requests = [],
    resets = [];
  for (const council of ['newham', 'southwark'])
    state.accounts[council].payments.push(receiptPayment());
  const store = {
    identityScope: scope,
    revision: 'synthetic-r1',
    reset: reason => resets.push(reason),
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
    residentAccess: {phase: 'ready', entered: true},
    privateLocked: false,
    storageLoading: false,
    storageBusy: false,
    storageConsent: secure,
    authEpoch: 1,
    storageWarning: '',
    pendingWorkspaceWrite: null,
    structuredClone,
    validDocumentInput,
    paymentWithoutReceipt,
    validPaymentReceipt,
    isValidState,
    isValidStateTransition,
    workspaceFormSignature: () => 'synthetic-form',
    render() {},
    toast() {},
    $: () => ({disabled: false}),
    fetch: async (...args) => {
      requests.push(args);
      return fetcher
        ? fetcher(...args)
        : response({identityScope: scope, documents: []});
    }
  });
  vm.runInContext(
    'const account = () => state.accounts[state.council];' +
      part('function residentReady()', 'function rememberDocumentSelection(') +
      part(
        'function currentPaymentReceiptContext(',
        'async function saveEvidenceChecklist('
      ) +
      part(
        'async function commitJourneyWorkspace(',
        'async function saveMovingJourney('
      ),
    runtime
  );
  return {runtime, store, writes, requests, resets};
}
const metadata = h => ({
  councilId: h.runtime.state.council,
  identityScope: scope,
  paymentId: 'synthetic-payment',
  originalPayment: structuredClone(
    h.runtime.state.accounts[h.runtime.state.council].payments[0]
  ),
  storageConsent: h.runtime.storageConsent,
  expectedStorageConsent: h.runtime.storageConsent
});
const linked = (h, council = h.runtime.state.council) =>
  paymentWithReceipt(
    h.runtime.state.accounts[council].payments[0],
    documentRecord(council),
    'SYNTHETIC-ACCOUNT',
    '2026-12-05T10:00:00.000Z'
  );

test('receipt archive lists only reviewed confirmation/other records for the current council', async () => {
  for (const council of ['newham', 'southwark']) {
    const good = {...documentRecord(council), status: 'ready'};
    const h = harness({
      fetcher: async () =>
        response({
          identityScope: scope,
          documents: [
            good,
            {...good, council: council === 'newham' ? 'southwark' : 'newham'},
            {...good, status: 'pending'},
            {...good, metadata: {...good.metadata, documentType: 'bill'}}
          ]
        })
    });
    h.runtime.state.council = council;
    const result = await h.runtime.getPaymentDocuments(metadata(h));
    assert.deepEqual(result.documents, [good]);
    assert.equal(h.requests[0][0], '/api/documents');
    assert.equal(h.requests[0][1].credentials, 'same-origin');
    assert.equal(h.writes.length, 0);
  }
});

test('full receipt is returned only when reviewed, readable and in the selected council', async () => {
  for (const council of ['newham', 'southwark']) {
    const record = documentRecord(council),
      h = harness({
        fetcher: async () => response({identityScope: scope, record})
      });
    h.runtime.state.council = council;
    assert.deepEqual(
      (await h.runtime.getPaymentDocuments(metadata(h), receiptId)).document,
      record
    );
    assert.equal(h.requests[0][0], '/api/documents?id=' + receiptId);
    record.council = council === 'newham' ? 'southwark' : 'newham';
    await assert.rejects(
      h.runtime.getPaymentDocuments(metadata(h), receiptId),
      /this council/
    );
  }
});

test('stale identity, council, record or locked state rejects before archive fetch', async () => {
  for (const change of [
    h => (h.store.identityScope = other),
    h => (h.runtime.state.council = 'southwark'),
    h => h.runtime.state.accounts.newham.payments[0].amount++,
    h => (h.runtime.privateLocked = true),
    h => (h.runtime.storageLoading = true),
    h => (h.runtime.storageBusy = true)
  ]) {
    const h = harness(),
      m = metadata(h);
    change(h);
    await assert.rejects(h.runtime.getPaymentDocuments(m), /changed/);
    assert.equal(h.requests.length, 0);
  }
});

test('both network and JSON waits reject changed context, including same-identity new session', async () => {
  for (const phase of ['response', 'json'])
    for (const change of [
      h => h.runtime.authEpoch++,
      h => (h.store.identityScope = other),
      h => (h.runtime.state.council = 'southwark'),
      h =>
        (h.runtime.state.accounts.newham.payments[0].note =
          'Newer synthetic edit')
    ]) {
      let release, signal;
      const started = new Promise(resolve => (signal = resolve));
      const delayed = () => {
        signal();
        return new Promise(resolve => (release = resolve));
      };
      const h = harness({
        fetcher: async () =>
          phase === 'response' ? delayed() : {...response({}), json: delayed}
      });
      const pending = h.runtime.getPaymentDocuments(metadata(h));
      await started;
      change(h);
      release(
        phase === 'response'
          ? response({identityScope: scope, documents: []})
          : {identityScope: scope, documents: []}
      );
      await assert.rejects(pending, /changed/);
      assert.deepEqual(h.resets, []);
    }
});

test('current unauthorized or wrong-scope archive responses invalidate the session', async () => {
  const unauthorized = harness({fetcher: async () => response({}, 401)});
  await assert.rejects(
    unauthorized.runtime.getPaymentDocuments(metadata(unauthorized)),
    /Sign in again/
  );
  assert.deepEqual(unauthorized.resets, ['signed-out']);
  const wrong = harness({
    fetcher: async () => response({identityScope: other, documents: []})
  });
  await assert.rejects(
    wrong.runtime.getPaymentDocuments(metadata(wrong)),
    /account changed/
  );
  assert.deepEqual(wrong.resets, ['account-changed']);
});

test('saving and unlinking modify only the receipt and keep payment amount/date/status and other council intact', async () => {
  for (const council of ['newham', 'southwark'])
    for (const secure of [true, false]) {
      const h = harness({secure});
      h.runtime.state.council = council;
      const before = structuredClone(h.runtime.state),
        next = linked(h);
      assert.deepEqual(
        await h.runtime.savePaymentReceipt(next, metadata(h)),
        next
      );
      assert.deepEqual(
        paymentWithoutReceipt(h.runtime.state.accounts[council].payments[0]),
        receiptPayment()
      );
      const expected = structuredClone(before);
      expected.accounts[council].payments[0] = next;
      assert.deepEqual(h.runtime.state, expected);
      assert.equal(h.writes.length, secure ? 1 : 0);
      assert.deepEqual(
        await h.runtime.savePaymentReceipt(
          paymentWithoutReceipt(next),
          metadata(h)
        ),
        receiptPayment()
      );
      assert.deepEqual(h.runtime.state, before);
    }
});

test('tampered money/status/date/note, malformed receipt and changed consent cannot use the receipt callback', async () => {
  for (const mutate of [
    p => (p.paid = true),
    p => p.amount++,
    p => (p.date = '2026-12-02'),
    p => (p.note = 'Changed'),
    p => (p.year = '2025/26'),
    p => (p.receipt.accountReference = '')
  ]) {
    const h = harness(),
      before = structuredClone(h.runtime.state),
      next = linked(h);
    mutate(next);
    assert.equal(await h.runtime.savePaymentReceipt(next, metadata(h)), false);
    assert.deepEqual(h.runtime.state, before);
    assert.equal(h.writes.length, 0);
  }
  const h = harness();
  assert.equal(
    await h.runtime.savePaymentReceipt(linked(h), {
      ...metadata(h),
      storageConsent: false
    }),
    false
  );
  assert.equal(h.writes.length, 0);
  assert.equal(
    await h.runtime.savePaymentReceipt(linked(h), {
      ...metadata(h),
      expectedStorageConsent: false
    }),
    false
  );
  assert.equal(h.writes.length, 0);
});

test('explicit receipt opt-in can enable encrypted saving, but a changed opening setting cannot', async () => {
  const h = harness({secure: false}),
    next = linked(h);
  assert.deepEqual(
    await h.runtime.savePaymentReceipt(next, {
      ...metadata(h),
      storageConsent: true
    }),
    next
  );
  assert.equal(h.writes.length, 1);
  assert.equal(h.runtime.storageConsent, true);
  assert.deepEqual(h.runtime.state.accounts.newham.payments[0], next);

  const stale = harness({secure: false}),
    original = metadata(stale);
  stale.runtime.storageConsent = true;
  assert.equal(
    await stale.runtime.savePaymentReceipt(linked(stale), {
      ...original,
      storageConsent: true
    }),
    false
  );
  assert.equal(stale.writes.length, 0);
});

test('interrupted save preserves canonical payment and holds exact candidate for recovery', async () => {
  const h = harness({
    save: async () => {
      throw new Error('Synthetic interrupted receipt write');
    }
  });
  const before = structuredClone(h.runtime.state),
    next = linked(h);
  assert.equal(await h.runtime.savePaymentReceipt(next, metadata(h)), false);
  assert.deepEqual(h.runtime.state, before);
  assert.deepEqual(
    h.runtime.pendingWorkspaceWrite.workspace.accounts.newham.payments[0],
    next
  );
  assert.equal(h.runtime.storageBusy, false);
});

test('empty-archive shortcut opens the existing document flow only for the unchanged payment and saving context', () => {
  const bind = h => {
    let opened = 0;
    Object.assign(h.runtime, {
      initPaymentReceipts: options => options,
      modal() {},
      close() {},
      council: () => ({id: h.runtime.state.council}),
      documentArchive: {open: () => opened++}
    });
    vm.runInContext(
      part(
        'paymentReceipts = initPaymentReceipts(',
        'landlordReportFlow = initLandlordReport('
      ),
      h.runtime
    );
    return {open: h.runtime.paymentReceipts.onAddDocument, count: () => opened};
  };
  const valid = harness(),
    route = bind(valid),
    before = structuredClone(valid.runtime.state);
  route.open(metadata(valid));
  assert.equal(route.count(), 1);
  assert.deepEqual(valid.runtime.state, before);
  assert.equal(valid.writes.length, 0);
  for (const change of [
    h => (h.store.identityScope = other),
    h => (h.runtime.state.council = 'southwark'),
    h => (h.runtime.storageConsent = false),
    h => (h.runtime.privateLocked = true),
    h => (h.runtime.state.accounts.newham.payments[0].note = 'Newer edit')
  ]) {
    const h = harness(),
      route = bind(h),
      original = metadata(h);
    change(h);
    assert.throws(() => route.open(original), /changed/);
    assert.equal(route.count(), 0);
    assert.equal(h.writes.length, 0);
  }
});
