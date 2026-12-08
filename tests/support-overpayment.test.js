import test from 'node:test';
import assert from 'node:assert/strict';
import {
  freshSupportOverpayment,
  validSupportOverpayment,
  compareSupportOverpayment,
  supportOverpaymentDraft,
  supportOverpaymentCase,
} from '../dist/support-overpayment.js';

const fixture = (council = 'newham') => ({
  ...freshSupportOverpayment(council),
  accountReference: 'SYNTHETIC-70',
  letterDate: '2026-11-20',
  previous: {amountPence: 80000, period: {start: '2026-04-01', end: '2026-10-31'}},
  revised: {amountPence: 50000, period: {start: '2026-04-01', end: '2026-10-31'}},
  liability: {start: '2026-04-01', end: '2027-03-31'},
  printedIncreasePence: 32500,
});
test('both councils explain a copied support reduction and residual bill adjustment without deciding liability', () => {
  for (const council of ['newham', 'southwark']) {
    const value = fixture(council),
      result = compareSupportOverpayment(value),
      draft = supportOverpaymentDraft(value);
    assert.deepEqual(result, {
      samePeriod: true,
      reductionPence: 30000,
      unexplainedPence: 2500,
      outsideLiability: false,
    });
    assert.match(draft, /£300.00/);
    assert.match(draft, /£25.00/);
    assert.match(draft, /not a benefit calculation/);
    assert.match(draft, /Nothing here confirms a collection hold/);
  }
});
test('unknowns, zero, increased support and mismatched periods never masquerade as a demand', () => {
  const unknown = freshSupportOverpayment('newham');
  assert.equal(compareSupportOverpayment(unknown).reductionPence, null);
  assert.match(supportOverpaymentDraft(unknown), /period-by-period breakdown/);
  const value = fixture();
  value.previous.amountPence = 0;
  value.revised.amountPence = 10000;
  assert.equal(compareSupportOverpayment(value).reductionPence, -10000);
  assert.match(supportOverpaymentDraft(value), /negative difference means more support/);
  value.revised.period.start = '2026-05-01';
  assert.equal(compareSupportOverpayment(value).reductionPence, null);
  value.liability.start = '2026-06-01';
  assert.equal(compareSupportOverpayment(value).outsideLiability, true);
});
test('exact arithmetic matches remain qualified, including maximum bounds', () => {
  const value = fixture();
  value.printedIncreasePence = 30000;
  assert.match(
    supportOverpaymentDraft(value),
    /arithmetic matches; entitlement and council allocation remain unverified/,
  );
  value.previous.amountPence = 1e9;
  value.revised.amountPence = 0;
  value.printedIncreasePence = 0;
  assert.equal(compareSupportOverpayment(value).unexplainedPence, -1e9);
});
test('malformed data, extra keys, unsupported council, fractions, negatives and invalid dates reject', () => {
  for (const value of [
    null,
    [],
    'x',
    {...fixture(), constructor: {}},
    {...fixture(), councilId: 'lambeth'},
    {...fixture(), accountReference: 'a\nsecret'},
    {...fixture(), letterDate: '2026-02-30'},
  ])
    assert.equal(validSupportOverpayment(value), false);
  for (const amount of [-1, 0.1, NaN, Infinity, 1e9 + 1, '0', undefined]) {
    const value = fixture();
    value.revised.amountPence = amount;
    assert.equal(validSupportOverpayment(value), false);
  }
  const value = fixture();
  value.previous.period.start = '2026-12-01';
  assert.equal(validSupportOverpayment(value), false);
  assert.throws(() => compareSupportOverpayment(value), /copied amounts/);
});
test('preparation preserves immutable case facts and history, deduplicates and survives midnight', () => {
  const value = fixture(),
    draft = supportOverpaymentDraft(value),
    item = {
      id: 'case70',
      status: 'Waiting',
      deadline: '2026-12-20',
      logs: [{date: '2026-11-01', text: 'Original letter received'}],
      noticeFacts: [{documentId: 'synthetic-doc'}],
    };
  const saved = supportOverpaymentCase(item, value, draft, '2026-11-30');
  assert.equal(item.logs.length, 1);
  assert.equal(saved.logs.length, 2);
  assert.equal(saved.logs[1].date, '2026-11-30');
  assert.equal(saved.deadline, item.deadline);
  assert.deepEqual(saved.noticeFacts, item.noticeFacts);
  assert.deepEqual(supportOverpaymentCase(saved, value, draft, '2026-12-01'), saved);
  assert.throws(() => supportOverpaymentCase(item, value, draft, '2999-01-01'), /comparison date/);
  assert.throws(() => supportOverpaymentCase(item, value, draft, '2026-11-19'), /decision date/);
});
test('full history, oversized edited notes and control characters fail intact', () => {
  const value = fixture(),
    draft = supportOverpaymentDraft(value),
    item = {logs: Array.from({length: 200}, () => ({date: '2026-11-01', text: 'Original'}))};
  assert.throws(() => supportOverpaymentCase(item, value, draft), /history is full/);
  assert.throws(() => supportOverpaymentCase({logs: []}, value, 'x'.repeat(2000)), /too long/);
  assert.throws(() => supportOverpaymentCase({logs: []}, value, 'query\u0000'), /review the query/);
  assert.equal(item.logs.length, 200);
});
