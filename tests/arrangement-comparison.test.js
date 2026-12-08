import test from 'node:test';
import assert from 'node:assert/strict';
import {
  freshArrangementComparison,
  validArrangementComparison,
  compareArrangement,
  arrangementComparisonDraft,
  arrangementComparisonCase,
  arrangementComparisonSourcesMatch,
  arrangementPaymentSuggestion,
  arrangementParseMoney,
  arrangementSources
} from '../dist/arrangement-comparison.js';
const today = '2026-12-05';
const fixture = () => ({
  ...freshArrangementComparison('newham'),
  accountReference: 'SYNTHETIC',
  taxYear: '2026/27',
  arrangementReference: 'Synthetic letter',
  obligations: [
    {id: 'due1', dueDate: '2026-11-01', amountPence: 10000},
    {id: 'due2', dueDate: '2026-12-01', amountPence: 10000}
  ],
  payments: [
    {
      id: 'p1',
      sourceId: 'saved1',
      date: '2026-10-30',
      amountPence: 15000,
      reference: 'SYN-PAY',
      proofReference: 'Synthetic receipt',
      allocations: [
        {obligationId: 'due1', amountPence: 10000},
        {obligationId: 'due2', amountPence: 5000}
      ]
    }
  ]
});
test('one payment splits across instalments without repeated money, partial late and excess remain resident figures', () => {
  const v = fixture(),
    before = structuredClone(v),
    result = compareArrangement(v, today);
  assert.deepEqual(
    result.obligations.map(o => o.differencePence),
    [0, -5000]
  );
  assert.equal(result.payments[0].unallocatedPence, 0);
  assert.deepEqual(v, before);
  v.payments[0].date = '2026-11-03';
  assert.equal(compareArrangement(v, today).obligations[0].latePence, 10000);
  v.payments[0].amountPence = 25000;
  v.payments[0].allocations[0].amountPence = 12000;
  const extra = compareArrangement(v, today);
  assert.equal(extra.obligations[0].differencePence, 2000);
  assert.equal(extra.payments[0].unallocatedPence, 8000);
  const draft = arrangementComparisonDraft(v, today);
  assert.match(draft, /not confirmed council allocations/);
  assert.match(draft, /not council debt or credit/);
  assert.match(draft, /do not assume a pause or cancellation/);
  assert(!draft.includes('You complied'));
});
test('unknown amount/date remain unknown, zero distinct, no allocation from an unknown payment', () => {
  const v = fixture();
  v.obligations[0].amountPence = null;
  v.obligations[0].dueDate = '';
  v.payments[0].date = '';
  const r = compareArrangement(v, today);
  assert.equal(r.obligations[0].differencePence, null);
  assert.equal(r.obligations[0].latePence, null);
  assert.equal(r.obligations[1].timingUnknown, true);
  v.payments[0].amountPence = null;
  assert(!validArrangementComparison(v, today));
  v.payments[0].allocations = [];
  assert(validArrangementComparison(v, today));
  assert.equal(compareArrangement(v, today).payments[0].unallocatedPence, null);
  v.payments[0].amountPence = 0;
  assert.equal(compareArrangement(v, today).payments[0].unallocatedPence, 0);
});
test('strict validation rejects double use, unsafe money, wrong years, future payments and malformed rows', () => {
  const mutations = [
    v => {
      v.payments[0].allocations[0].amountPence = 10001;
    },
    v => v.payments.push({...v.payments[0], id: 'p2', reference: 'another'}),
    v => v.payments.push({...v.payments[0], id: 'p2', sourceId: ''}),
    v => v.payments[0].allocations.push({...v.payments[0].allocations[0]}),
    v => {
      v.payments[0].allocations[0].obligationId = 'absent';
    },
    v => {
      v.payments[0].amountPence = '15000';
    },
    v => {
      v.payments[0].amountPence = NaN;
    },
    v => {
      v.payments[0].amountPence = 1.1;
    },
    v => {
      v.payments[0].amountPence = -1;
    },
    v => {
      v.payments[0].date = '2026-12-06';
    },
    v => {
      v.taxYear = '2026/28';
    },
    v => {
      v.councilId = ['newham'];
    },
    v => {
      v.obligations[0].dueDate = '2026-02-30';
    },
    v => {
      v.extra = true;
    }
  ];
  for (const mutate of mutations) {
    const v = fixture();
    mutate(v);
    assert(!validArrangementComparison(v, today));
  }
  for (const raw of ['-1', '1.001', '1e2', 'NaN', '10000001'])
    assert.throws(() => arrangementParseMoney(raw));
  assert.equal(arrangementParseMoney('0'), 0);
  assert.equal(arrangementParseMoney(''), null);
});
test('saved payment copy requires same year/account; due date never becomes actual payment date', () => {
  const v = fixture(),
    payment = {
      id: 'saved',
      paid: true,
      amount: 150,
      date: '2026-11-01',
      year: '2026/27',
      receipt: {accountReference: 'SYNTHETIC', documentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'}
    };
  const suggestion = arrangementPaymentSuggestion(payment, v);
  assert.equal(suggestion.date, '');
  assert.equal(suggestion.proofDocumentId, payment.receipt.documentId);
  assert.equal(suggestion.amountPence, 15000);
  assert.deepEqual(suggestion.allocations, []);
  for (const patch of [
    {year: '2025/26'},
    {paid: false},
    {receipt: {...payment.receipt, accountReference: 'OTHER'}},
    {receipt: {...payment.receipt, documentId: 'synthetic-invalid-id'}},
    {amount: 1.001}
  ])
    assert.throws(() =>
      arrangementPaymentSuggestion({...payment, ...patch}, v)
    );
  assert.equal(
    arrangementSources(
      {logs: []},
      [payment, {...payment, paid: false}],
      'newham'
    ).payments.length,
    1
  );
  assert.deepEqual(arrangementSources({logs: []}, [payment], 'other'), {
    arrangements: [],
    payments: []
  });
});
test('bounded preparation appends once and preserves all original facts/status/history without claims of sending', () => {
  const v = fixture(),
    item = {
      id: 'case',
      status: 'Done',
      deadline: '2026-12-12',
      hearingDate: '2026-12-20',
      notes: 'Original',
      issue: {draft: 'Original draft'},
      logs: [{date: '2026-11-01', text: 'Original contact'}]
    },
    before = structuredClone(item);
  const draft = arrangementComparisonDraft(v, today),
    next = arrangementComparisonCase(item, v, draft, today);
  assert.deepEqual(item, before);
  const {arrangementComparison, ...preserved} = next;
  assert.deepEqual({...preserved, logs: item.logs}, item);
  assert.deepEqual(arrangementComparison.entries[0].value, v);
  assert.equal(arrangementComparison.entries[0].text, next.logs[1].text);
  assert.equal(next.logs.length, 2);
  assert.equal(next.logs[1].date, today);
  assert.match(next.logs[1].text, /prepared — not sent/);
  assert.deepEqual(arrangementComparisonCase(next, v, draft, today), next);
  assert.throws(
    () => arrangementComparisonCase(item, v, 'x'.repeat(2000), today),
    /too long/
  );
  assert.deepEqual(item, before);
});

test('copied payment source guards bind council, year, known account, exact amount and historical proof reference', () => {
  const v = fixture(),
    payments = [{id: 'saved1', paid: true, amount: 150, year: '2026/27'}];
  v.payments[0].proofReference = '';
  assert(arrangementComparisonSourcesMatch(v, payments, 'newham'));
  assert(!arrangementComparisonSourcesMatch(v, payments, 'southwark'));
  for (const patch of [
    {amount: 149},
    {paid: false},
    {year: '2025/26'},
    {receipt: {accountReference: 'OTHER', documentId: 'doc'}}
  ])
    assert(
      !arrangementComparisonSourcesMatch(
        v,
        [{...payments[0], ...patch}],
        'newham'
      )
    );
  v.payments[0].amountPence = 20000;
  assert(!arrangementComparisonSourcesMatch(v, payments, 'newham'));
});
