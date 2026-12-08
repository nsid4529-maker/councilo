import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState} from '../dist/model.js';
import {handleWorkspace} from '../worker/workspace.js';
import {handleDocuments} from '../worker/documents.js';
import {
  paymentWithReceipt,
  paymentWithoutReceipt
} from '../dist/payment-receipts.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {
  receiptPayment,
  receiptDocument
} from './helpers/payment-receipt-fixtures.js';
async function call(
  env,
  method = 'GET',
  body,
  user = 'synthetic-a',
  path = '/api/workspace'
) {
  const request = new Request('https://borough.test' + path, {
    method,
    headers: {
      origin: 'https://borough.test',
      'content-type': 'application/json',
      ...(user ? {'oai-authenticated-user-id': user} : {})
    },
    ...(body ? {body: JSON.stringify(body)} : {})
  });
  const response = path.startsWith('/api/documents')
    ? await handleDocuments(request, env)
    : await handleWorkspace(request, env);
  return {status: response.status, ...(await response.json())};
}
const payload = (loaded, workspace) => ({
  identityScope: loaded.identityScope,
  revision: loaded.revision,
  storageConsent: true,
  workspace
});
async function archive(env, document, user = 'synthetic-a') {
  const index = await call(env, 'GET', undefined, user, '/api/documents');
  const saved = await call(
    env,
    'POST',
    {
      identityScope: index.identityScope,
      revision: index.revision,
      storageConsent: true,
      document
    },
    user,
    '/api/documents'
  );
  assert.equal(saved.status, 201);
  return saved.document;
}
async function setup() {
  const env = syntheticEnvironment(),
    state = freshState(false);
  state.accounts.newham.payments.push(receiptPayment());
  const loaded = await call(env),
    saved = await call(env, 'PUT', payload(loaded, state));
  assert.equal(saved.status, 200);
  return {env, state, saved};
}
test('encrypted manual receipt link roundtrips without changing payment status or any other records', async () => {
  const {env, state, saved} = await setup(),
    doc = await archive(env, receiptDocument()),
    next = structuredClone(state);
  next.accounts.newham.payments[0] = paymentWithReceipt(
    next.accounts.newham.payments[0],
    doc,
    'SYNTHETIC-ACCOUNT'
  );
  const result = await call(env, 'PUT', payload(saved, next));
  assert.equal(result.status, 200);
  assert.deepEqual((await call(env)).workspace, next);
  assert.equal(result.workspace.accounts.newham.payments[0].paid, false);
  assert.deepEqual(
    paymentWithoutReceipt(next.accounts.newham.payments[0]),
    receiptPayment()
  );
  for (const stored of env.VAULT_BUCKET.objects.values())
    assert(!stored.value.includes('SYNTHETIC-ACCOUNT'));
  assert.equal(
    (await call(env, 'GET', undefined, 'synthetic-b')).workspace,
    null
  );
  assert.equal((await call(env, 'PUT', payload(saved, next))).status, 409);
});
test('wrong resident, council, account, year, type, review timestamp and missing document cannot create links', async () => {
  for (const variation of [
    'resident',
    'council',
    'account',
    'year',
    'type',
    'timestamp',
    'missing'
  ]) {
    const {env, state, saved} = await setup(),
      document = receiptDocument();
    if (variation === 'council') document.council = 'southwark';
    if (variation === 'account') document.metadata.accountReference = 'OTHER';
    if (variation === 'year') document.metadata.taxYear = '2025/2026';
    if (variation === 'type') document.metadata.documentType = 'bill';
    const doc =
      variation === 'missing'
        ? {...document, reviewedAt: new Date().toISOString()}
        : await archive(
            env,
            document,
            variation === 'resident' ? 'synthetic-b' : 'synthetic-a'
          );
    const next = structuredClone(state);
    next.accounts.newham.payments[0].receipt = {
      version: 1,
      documentId: doc.id,
      accountReference: 'SYNTHETIC-ACCOUNT',
      documentReviewedAt:
        variation === 'timestamp' ? '2026-12-01T00:00:00.000Z' : doc.reviewedAt,
      linkedAt: new Date().toISOString()
    };
    const failed = await call(env, 'PUT', payload(saved, next));
    assert.equal(failed.code, 'DOCUMENT_UNAVAILABLE', variation);
    assert.deepEqual((await call(env)).workspace, state, variation);
  }
});
test('stale identity rejects before writing and an initial imported link must verify its own archive', async () => {
  const {env, state, saved} = await setup(),
    doc = await archive(env, receiptDocument()),
    next = structuredClone(state);
  next.accounts.newham.payments[0] = paymentWithReceipt(
    next.accounts.newham.payments[0],
    doc,
    'SYNTHETIC-ACCOUNT'
  );
  assert.equal(
    (await call(env, 'PUT', payload(saved, next), 'synthetic-b')).code,
    'IDENTITY_CHANGED'
  );
  assert.equal(
    (await call(env, 'PUT', payload(saved, next), null)).status,
    401
  );
  const b = await call(env, 'GET', undefined, 'synthetic-b');
  assert.equal(
    (await call(env, 'PUT', payload(b, next), 'synthetic-b')).code,
    'DOCUMENT_UNAVAILABLE'
  );
  assert.equal(
    (await call(env, 'GET', undefined, 'synthetic-b')).workspace,
    null
  );
});
test('deleted receipts retain historical references but cannot be rebound or newly reused; unlink keeps payment', async () => {
  const {env, state, saved} = await setup(),
    doc = await archive(env, receiptDocument()),
    next = structuredClone(state);
  next.accounts.newham.payments[0] = paymentWithReceipt(
    next.accounts.newham.payments[0],
    doc,
    'SYNTHETIC-ACCOUNT'
  );
  const linked = await call(env, 'PUT', payload(saved, next));
  assert.equal(linked.status, 200);
  const item = await call(
    env,
    'GET',
    undefined,
    'synthetic-a',
    '/api/documents?id=' + doc.id
  );
  assert.equal(
    (
      await call(
        env,
        'DELETE',
        {
          identityScope: item.identityScope,
          revision: item.revision,
          indexRevision: item.indexRevision
        },
        'synthetic-a',
        '/api/documents?id=' + doc.id
      )
    ).status,
    200
  );
  next.accounts.newham.payments[0].paid = true;
  const paid = await call(env, 'PUT', payload(linked, next));
  assert.equal(paid.status, 200);
  assert.deepEqual(
    paid.workspace.accounts.newham.payments[0].receipt,
    linked.workspace.accounts.newham.payments[0].receipt
  );
  for (const change of ['amount', 'year', 'date', 'copy']) {
    const candidate = structuredClone(next);
    if (change === 'copy')
      candidate.accounts.newham.payments.push({
        ...candidate.accounts.newham.payments[0],
        id: 'another-payment'
      });
    else
      candidate.accounts.newham.payments[0][change] =
        change === 'amount'
          ? 12100
          : change === 'year'
            ? '2025/26'
            : '2026-12-02';
    assert.equal(
      (await call(env, 'PUT', payload(paid, candidate))).code,
      'DOCUMENT_UNAVAILABLE'
    );
  }
  const unlinked = structuredClone(next);
  unlinked.accounts.newham.payments[0] = paymentWithoutReceipt(
    unlinked.accounts.newham.payments[0]
  );
  assert.equal((await call(env, 'PUT', payload(paid, unlinked))).status, 200);
  assert.equal(unlinked.accounts.newham.payments[0].paid, true);
});
test('unknown archive account/year stays resident-confirmed, while own case-linked receipt can be reused without rebinding the document', async () => {
  const {env, state, saved} = await setup(),
    document = receiptDocument();
  document.metadata.accountReference = '';
  document.metadata.taxYear = '';
  document.caseId = 'synthetic-receipt-case';
  state.accounts.newham.cases.push({
    id: document.caseId,
    type: 'query',
    title: 'Original evidence case',
    status: 'Draft',
    due: '',
    urgent: false,
    notes: 'Preserve evidence context',
    logs: []
  });
  const caseSaved = await call(env, 'PUT', payload(saved, state));
  assert.equal(caseSaved.status, 200);
  const doc = await archive(env, document),
    next = structuredClone(state);
  next.accounts.newham.payments[0] = paymentWithReceipt(
    next.accounts.newham.payments[0],
    doc,
    'RESIDENT-CHECKED'
  );
  const result = await call(env, 'PUT', payload(caseSaved, next));
  assert.equal(result.status, 200);
  assert.deepEqual(
    result.workspace.accounts.newham.cases,
    state.accounts.newham.cases
  );
  const actual = await call(
    env,
    'GET',
    undefined,
    'synthetic-a',
    '/api/documents?id=' + doc.id
  );
  assert.equal(actual.record.caseId, document.caseId);
  assert.equal(actual.record.metadata.accountReference, '');
});
