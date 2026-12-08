import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState, isValidState} from '../dist/model.js';
import {validWorkspace} from '../worker/workspace.js';
import {
  validPaymentReceipt,
  paymentReceiptTaxYear,
  paymentReceiptMatchesDocument,
  paymentWithReceipt,
  paymentWithoutReceipt,
  paymentReceiptNeedsVerification
} from '../dist/payment-receipts.js';
import {
  receiptPayment,
  reviewedReceipt
} from './helpers/payment-receipt-fixtures.js';
const now = '2026-12-05T12:00:00.000Z';
test('receipt links preserve all manual figures, notes and paid assertions without allocating partial receipts', () => {
  for (const paid of [false, true]) {
    const original = {...receiptPayment(), paid},
      doc = reviewedReceipt(),
      linked = paymentWithReceipt(
        original,
        doc,
        doc.metadata.accountReference,
        now
      );
    assert.deepEqual(paymentWithoutReceipt(linked), original);
    assert.equal(linked.amount, 12000);
    assert.equal(doc.metadata.totalPence, 5000);
    assert.equal(linked.paid, paid);
    assert.equal(original.receipt, undefined);
    assert(validPaymentReceipt(linked.receipt));
  }
});
test('known council, account, tax-year and receipt type must match; missing metadata remains explicitly unverified', () => {
  const payment = receiptPayment(),
    doc = reviewedReceipt(),
    receipt = paymentWithReceipt(
      payment,
      doc,
      doc.metadata.accountReference,
      now
    ).receipt;
  assert.equal(paymentReceiptTaxYear('2026/27'), '2026/2027');
  assert.equal(paymentReceiptTaxYear('2026/2027'), '2026/2027');
  for (const invalid of ['2026/28', '2026/2026', 'unknown', 2026, null])
    assert.equal(paymentReceiptTaxYear(invalid), null);
  for (const changed of [
    {...doc, council: 'southwark'},
    {...doc, status: 'pending'},
    {...doc, redactionConfirmed: false},
    {...doc, reviewedAt: now},
    {...doc, metadata: {...doc.metadata, accountReference: 'OTHER'}},
    {...doc, metadata: {...doc.metadata, taxYear: '2025/2026'}},
    {...doc, metadata: {...doc.metadata, documentType: 'bill'}}
  ])
    assert.equal(
      paymentReceiptMatchesDocument(payment, receipt, changed, 'newham'),
      false
    );
  const unknown = {
    ...doc,
    metadata: {...doc.metadata, accountReference: '', taxYear: ''}
  };
  assert(paymentReceiptMatchesDocument(payment, receipt, unknown, 'newham'));
});
test('client/server preserve legacy records and reject malformed or ambiguous optional receipt data identically', () => {
  const state = freshState(false);
  state.accounts.newham.payments.push(receiptPayment());
  assert(isValidState(state));
  assert(validWorkspace(state));
  const linked = paymentWithReceipt(
    receiptPayment(),
    reviewedReceipt(),
    'SYNTHETIC-ACCOUNT',
    now
  );
  for (const patch of [
    {},
    {documentId: 'guessed'},
    {accountReference: ''},
    {accountReference: 'x'.repeat(31)},
    {accountReference: 'test\nsecret'},
    {linkedAt: '2026-02-30T12:00:00.000Z'},
    {version: '1'},
    {extra: true}
  ]) {
    const candidate = structuredClone(state);
    candidate.accounts.newham.payments[0] = {
      ...linked,
      receipt: {...linked.receipt, ...patch}
    };
    const expected = Object.keys(patch).length === 0;
    assert.equal(isValidState(candidate), expected);
    assert.equal(validWorkspace(candidate), expected);
  }
  const unrecognised = structuredClone(state);
  unrecognised.accounts.newham.payments[0].year = 'old-year';
  assert(isValidState(unrecognised));
  unrecognised.accounts.newham.payments[0].receipt = linked.receipt;
  assert.equal(isValidState(unrecognised), false);
  assert.equal(validWorkspace(unrecognised), false);
});
test('only new or rebound receipt associations require fresh evidence; ordinary paid/note edits preserve historical links', () => {
  const linked = paymentWithReceipt(
    receiptPayment(),
    reviewedReceipt(),
    'SYNTHETIC-ACCOUNT',
    now
  );
  assert(paymentReceiptNeedsVerification(null, linked));
  assert.equal(
    paymentReceiptNeedsVerification(linked, {
      ...linked,
      paid: true,
      note: 'Changed resident note'
    }),
    false
  );
  for (const patch of [
    {year: '2025/26'},
    {date: '2026-12-02'},
    {amount: 12100}
  ])
    assert(paymentReceiptNeedsVerification(linked, {...linked, ...patch}));
  assert.equal(
    paymentReceiptNeedsVerification(linked, paymentWithoutReceipt(linked)),
    false
  );
});
