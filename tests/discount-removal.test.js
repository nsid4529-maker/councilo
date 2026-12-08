import test from 'node:test';
import assert from 'node:assert/strict';
import {COUNCILS} from '../dist/councils.js';
import {
  freshDiscountRemoval,
  validDiscountRemoval,
  compareDiscountRemoval,
  discountRemovalDraft,
  discountRemovalCase,
  validDiscountRemovalPreparedOn,
} from '../dist/discount-removal.js';
const day = '2026-12-06';
const fixture = (council) => ({
  ...freshDiscountRemoval(council),
  decisionDate: '2026-12-01',
  removedFrom: '2026-04-01',
  removedTo: '2026-06-30',
  evidenceFrom: '2026-04-01',
  evidenceTo: '2026-06-30',
  evidenceLabel: 'SYNTHETIC household dates',
  reason: 'Please check the recorded household dates.',
  evidence: ['oldBill', 'newBill', 'datedFacts'],
});

test('both council drafts compare exact periods and preserve uncertainty about entitlement', () => {
  for (const council of ['newham', 'southwark']) {
    const value = fixture(council),
      comparison = compareDiscountRemoval(value, day),
      draft = discountRemovalDraft(value, day);
    assert.equal(comparison.relation, 'covers');
    assert.equal(comparison.overlapDays, 91);
    assert.match(draft, /does not establish entitlement/);
    assert.match(draft, /not attached/);
    assert.match(draft, /No discount, changed bill/);
    assert.ok(COUNCILS[council].issueRoutes.challenge.startsWith('https:'));
  }
});
test('unknown dates never invent coverage; nonoverlap and partial coverage are explained', () => {
  const value = fixture('newham');
  value.removedTo = '';
  assert.deepEqual(compareDiscountRemoval(value, day).overlapDays, null);
  assert.match(discountRemovalDraft(value, day), /end unknown/);
  value.removedTo = '2026-06-30';
  value.evidenceFrom = '2026-07-01';
  value.evidenceTo = '2026-07-20';
  assert.equal(compareDiscountRemoval(value, day).relation, 'none');
  value.evidenceFrom = '2026-06-30';
  assert.equal(compareDiscountRemoval(value, day).relation, 'partial');
  assert.equal(compareDiscountRemoval(value, day).overlapDays, 1);
});
test('inclusive leap-day and London DST-crossing calculations use calendar dates', () => {
  const value = fixture('southwark');
  Object.assign(value, {
    removedFrom: '2024-02-28',
    removedTo: '2024-03-01',
    evidenceFrom: '2024-02-28',
    evidenceTo: '2024-03-01',
  });
  assert.equal(compareDiscountRemoval(value, day).overlapDays, 3);
  Object.assign(value, {
    removedFrom: '2026-03-28',
    removedTo: '2026-03-30',
    evidenceFrom: '2026-03-28',
    evidenceTo: '2026-03-30',
  });
  assert.equal(compareDiscountRemoval(value, day).overlapDays, 3);
});
test('malformed, extra, reversed, future decision, unsupported council and prototype values fail', () => {
  const cases = [
    null,
    [],
    {},
    {...fixture('newham'), ignored: true},
    {...fixture('newham'), councilId: 'lambeth'},
    {...fixture('newham'), decisionDate: '2026-12-07'},
    {...fixture('newham'), removedFrom: '2026-02-30'},
    {...fixture('newham'), removedFrom: '2026-07-01'},
    {...fixture('newham'), evidenceTo: '2026-03-01'},
    {...fixture('newham'), discountType: '__proto__'},
    {...fixture('newham'), evidence: ['__proto__']},
    {...fixture('newham'), evidence: ['award', 'award']},
    {...fixture('newham'), evidenceLabel: 'label\nforged'},
    Object.create(fixture('newham')),
  ];
  for (const value of cases) assert.equal(validDiscountRemoval(value, day), false);
  assert.throws(() => freshDiscountRemoval('lambeth'), /Newham or Southwark/);
});
test('saving appends exact reviewed preparation without changing deadlines, facts or payments', () => {
  const item = {
    id: 'synthetic',
    title: 'Synthetic removal',
    status: 'Waiting',
    deadline: '2026-12-20',
    logs: [{date: '2026-11-30', text: 'Original evidence'}],
    issue: {draft: 'Original query'},
  };
  const value = fixture('newham'),
    draft = discountRemovalDraft(value, day),
    next = discountRemovalCase(item, value, draft, day);
  assert.equal(next.logs.length, 2);
  assert.equal(item.logs.length, 1);
  assert.deepEqual({...next, logs: item.logs}, item);
  assert.equal(next.logs[1].date, day);
  assert.deepEqual(discountRemovalCase(next, value, draft, day), next);
  const edited = discountRemovalCase(item, value, 'My edited question', day);
  assert.match(edited.logs[1].text, /Resident-edited query:\nMy edited question/);
});
test('full history and overlong notes fail intact; original day stays valid after midnight', () => {
  const value = fixture('newham'),
    draft = discountRemovalDraft(value, day);
  assert.throws(
    () =>
      discountRemovalCase(
        {logs: Array.from({length: 200}, () => ({text: 'Existing'}))},
        value,
        draft,
        day,
      ),
    /history is full/,
  );
  assert.throws(() => discountRemovalCase({logs: []}, value, 'x'.repeat(2000), day), /too long/);
  assert.equal(validDiscountRemovalPreparedOn(day, '2026-12-07'), true);
  assert.equal(validDiscountRemovalPreparedOn('2026-12-07', day), false);
  assert.equal(validDiscountRemovalPreparedOn('2026-02-30', day), false);
  assert.throws(
    () => discountRemovalCase({logs: []}, value, draft, '2026-12-07', day),
    /preparation date/,
  );
  assert.throws(
    () => discountRemovalCase({logs: []}, value, 'forged\u0000note', day, day),
    /review your query/,
  );
});
