import test from 'node:test';
import assert from 'node:assert/strict';
import {
  freshOverlapBills,
  isOverlapBills,
  compareOverlapBills,
  overlapBillsQuery,
  overlapBillsCase
} from '../dist/overlap-bills.js';
export function sampleOverlap() {
  const r = freshOverlapBills('newham');
  Object.assign(r.bills[0], {
    address: '1 Synthetic Old Road',
    accountReference: 'SYNTHETIC-A',
    taxYear: '2023/2024',
    periodFrom: '2024-02-28',
    periodTo: '2024-03-31',
    reviewed: true
  });
  Object.assign(r.bills[1], {
    councilId: 'southwark',
    address: '2 Synthetic New Road',
    accountReference: 'SYNTHETIC-B',
    taxYear: '2023/2024',
    periodFrom: '2024-02-29',
    periodTo: '2024-03-02',
    reviewed: true
  });
  return r;
}
test('inclusive leap-year and DST calendar days without liability decisions', () => {
  const r = sampleOverlap();
  assert.equal(compareOverlapBills(r).days, 3);
  r.bills[1].periodFrom = '2024-03-30';
  r.bills[1].periodTo = '2024-03-31';
  assert.equal(compareOverlapBills(r).days, 2);
  r.bills[1].periodFrom = '2024-03-31';
  assert.equal(compareOverlapBills(r).days, 1);
  assert.match(overlapBillsQuery(r, 'newham'), /does not record a submission/);
});
test('unknown, asymmetrical dates, unreviewed and non-overlap never become zero debt or assumed full year', () => {
  const r = sampleOverlap();
  r.bills[1].periodTo = '';
  assert.equal(compareOverlapBills(r).state, 'unknown');
  assert.match(overlapBillsQuery(r, 'newham'), /end unknown/);
  r.bills[1].reviewed = false;
  assert.equal(compareOverlapBills(r).state, 'needs-review');
  assert.throws(() => overlapBillsQuery(r, 'newham'));
  r.bills[1].reviewed = true;
  r.bills[1].periodFrom = '2023-12-01';
  r.bills[1].periodTo = '2023-12-31';
  assert.equal(compareOverlapBills(r).state, 'no-overlap');
});
test('invalid, reversed, coerced, wrong council and taxyear conflicts fail closed', () => {
  for (const value of ['2024-02-30', 'not-a-date', ['2024-02-29']]) {
    const r = sampleOverlap();
    r.bills[0].periodFrom = value;
    assert.equal(isOverlapBills(r), false);
  }
  const r = sampleOverlap();
  r.bills[0].periodTo = '2024-01-01';
  assert.equal(isOverlapBills(r), false);
  r.bills[0].periodTo = '2024-04-02';
  assert.equal(compareOverlapBills(r).state, 'date-conflict');
  assert.equal(isOverlapBills(r, 'other'), false);
  r.bills[1].councilId = 'newham';
  assert.equal(isOverlapBills(r, 'southwark'), false);
  r.bills[0].taxYear = '2024/2024';
  assert.equal(isOverlapBills(r), false);
});
test('same property and same account are explicit association concerns; unknown year remains unknown', () => {
  const r = sampleOverlap();
  r.bills[1].address = '  1 synthetic old road ';
  assert.equal(compareOverlapBills(r).state, 'same-property');
  r.bills[1].address = 'Different';
  r.bills[1].councilId = 'newham';
  r.bills[1].accountReference = r.bills[0].accountReference;
  assert.match(
    compareOverlapBills(r).warnings.join(' '),
    /same council account/
  );
  r.bills[1].taxYear = '';
  assert.match(overlapBillsQuery(r, 'newham'), /tax year: not recorded/);
});
test('query retains distinct moving facts and hostile text as text; case builder preserves every existing field', () => {
  const r = sampleOverlap();
  r.dates.moveOutDate = '2024-02-28';
  r.dates.oldTenancyEndDate = '2024-03-31';
  r.bills[0].sourceLabel = '<img onerror=synthetic()>';
  const draft = overlapBillsQuery(r, 'newham');
  assert.match(draft, /Actual departure.*2024-02-28/);
  assert.match(draft, /Old tenancy end.*2024-03-31/);
  const original = {
    id: 'synthetic',
    status: 'Done',
    deadline: '2024-03-01',
    notes: 'Retain',
    logs: [{date: '2024-02-01', text: 'Prior'}],
    issue: {draft: 'Keep'}
  };
  const next = overlapBillsCase({...r, draft, reviewed: true}, original);
  const {overlapBills, ...rest} = next;
  assert.deepEqual(rest, original);
  assert.equal(original.overlapBills, undefined);
  assert.equal(isOverlapBills(overlapBills), true);
});
