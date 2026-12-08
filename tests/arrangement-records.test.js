import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState, isValidState, isValidStateTransition} from '../dist/model.js';
import {validWorkspace, validWorkspaceTransition} from '../worker/workspace.js';
import {freshArrangementComparison, arrangementComparisonDraft, arrangementComparisonCase,
  arrangementComparisonRecords, arrangementComparisonRecordText, validArrangementComparisonHistory,
  validArrangementComparisonUpdate, arrangementPaymentSuggestion, arrangementComparisonSourcesMatch,
  validArrangementComparison} from '../dist/arrangement-comparison.js';

const today = '2026-12-06';
const doc = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const item = () => ({id: 'synthetic-arrangement', type: 'query', title: 'Synthetic recovery query',
  status: 'Awaiting council', due: '2026-12-10', urgent: true, notes: 'Keep original',
  logs: [{date: '2026-12-01', text: 'Original synthetic contact'}]});
const value = councilId => ({...freshArrangementComparison(councilId), accountReference: 'SYNTHETIC',
  taxYear: '2026/27', arrangementReference: 'Synthetic terms',
  obligations: [{id: 'due1', dueDate: '2026-12-01', amountPence: 10000}]});
const saved = council => {
  const v = value(council);
  return arrangementComparisonCase(item(), v, arrangementComparisonDraft(v, today), today);
};
const workspace = (council, record) => {
  const state = freshState(false); state.council = council; state.accounts[council].cases = [record]; return state;
};

test('new comparison records preserve facts and reviewed text independently of generated English', () => {
  for (const council of ['newham', 'southwark']) {
    const record = saved(council), state = workspace(council, record);
    assert(isValidState(state)); assert(validWorkspace(state));
    assert(isValidStateTransition(state, structuredClone(state)));
    assert(validWorkspaceTransition(state, structuredClone(state)));
    const [entry] = arrangementComparisonRecords(record, council);
    assert.equal(entry.logIndex, 1); assert.deepEqual(entry.value, value(council));
    assert.equal(arrangementComparisonRecordText(entry), record.logs[1].text);
    entry.value.accountReference = 'MUTATED COPY';
    assert.equal(record.arrangementComparison.entries[0].value.accountReference, 'SYNTHETIC');
    // Simulate a different past renderer: shape validation depends on preserved text, not today's prose.
    const differentWording = structuredClone(record);
    differentWording.arrangementComparison.entries[0].text = 'A differently worded reviewed query.';
    differentWording.logs[1].text = 'A differently worded reviewed query.';
    assert(validArrangementComparisonHistory(differentWording.arrangementComparison, differentWording, council));
    assert(isValidState(workspace(council, differentWording)));
    assert(validWorkspace(workspace(council, differentWording)));
    assert.equal(validArrangementComparisonUpdate(record, differentWording), false, 'Existing saved history stays immutable');
  }
});

test('registry rejects record tampering, dropping history, backfill and cross-council binding', () => {
  for (const council of ['newham', 'southwark']) {
    const record = saved(council), state = workspace(council, record);
    for (const mutate of [
      next => {delete next.arrangementComparison;},
      next => {next.arrangementComparison.entries = [];},
      next => {next.arrangementComparison.entries[0].draft += ' altered';},
      next => {next.arrangementComparison.entries[0].value.accountReference = 'OTHER';},
      next => {next.arrangementComparison.entries[0].value.obligations[0].amountPence++;},
      next => {next.logs[0].text = 'Rewritten original';}
    ]) {
      const next = structuredClone(record); mutate(next);
      assert.equal(validArrangementComparisonUpdate(record, next), false);
      assert.equal(isValidStateTransition(state, workspace(council, next)), false);
      assert.equal(validWorkspaceTransition(state, workspace(council, next)), false);
    }
    for (const mutate of [
      next => {next.arrangementComparison.extra = true;},
      next => {next.arrangementComparison.entries[0].preparedOn = '2026-02-30';},
      next => {next.arrangementComparison.entries[0].logIndex = 0;},
      next => {next.arrangementComparison.entries[0].value.councilId = 'other';},
      next => {next.arrangementComparison.entries[0].text = 'not its saved log';}
    ]) {
      const next = structuredClone(record); mutate(next);
      assert.equal(isValidState(workspace(council, next)), false);
      assert.equal(validWorkspace(workspace(council, next)), false);
      assert.throws(() => arrangementComparisonRecords(next, council), /could not be checked/);
    }
    const legacy = structuredClone(record); delete legacy.arrangementComparison;
    assert.deepEqual(arrangementComparisonRecords(legacy, council), []);
    assert.equal(validArrangementComparisonUpdate(legacy, record), false, 'Do not attach inferred structure to a past note');
    const other = council === 'newham' ? 'southwark' : 'newham';
    assert.equal(isValidState(workspace(other, record)), false);
    assert.equal(validWorkspace(workspace(other, record)), false);
    assert.equal(validArrangementComparisonUpdate(record, undefined), false);
  }
});

test('typed archive references come from a copied source, never an edited proof description', () => {
  const v = value('newham'), source = {id: 'synthetic-paid', paid: true, amount: 100, year: '2026/27',
    receipt: {documentId: doc, accountReference: 'SYNTHETIC'}};
  const payment = arrangementPaymentSuggestion(source, v);
  assert.equal(payment.proofDocumentId, doc);
  v.payments.push(payment);
  assert(validArrangementComparison(v, today));
  assert(arrangementComparisonSourcesMatch(v, [source], 'newham'));
  delete payment.proofDocumentId;
  assert.equal(arrangementComparisonSourcesMatch(v, [source], 'newham'), false);
  payment.sourceId = ''; payment.proofReference = `Archived copy ${doc}`;
  assert(validArrangementComparison(v, today));
  const record = arrangementComparisonCase(item(), v, arrangementComparisonDraft(v, today), today);
  assert.equal(record.arrangementComparison.entries[0].value.payments[0].proofDocumentId, undefined);
  payment.proofDocumentId = doc;
  assert.equal(validArrangementComparison(v, today), false, 'Manual text cannot create a copied receipt claim');
  payment.sourceId = source.id; payment.proofDocumentId = 'not-a-document-id';
  assert.equal(validArrangementComparison(v, today), false);
});

test('reviewed record append preserves legacy notes, rejects future dates and stops at the history limit', () => {
  const v = value('newham'), draft = arrangementComparisonDraft(v, today), original = item();
  original.logs.push({date: today, text: `Arrangement comparison prepared — not sent\n${draft}`});
  const next = arrangementComparisonCase(original, v, draft, today);
  assert.deepEqual(next.logs.slice(0, 2), original.logs);
  assert.equal(next.arrangementComparison.entries[0].logIndex, 2);
  assert(validArrangementComparisonUpdate(original, next));
  assert.deepEqual(arrangementComparisonCase(next, v, draft, today), next);
  assert.throws(() => arrangementComparisonCase(original, v, draft, '2099-01-01'), /preparation date/);
  assert.throws(() => arrangementComparisonCase(original, v, 'bad\u0000query', today), /draft/);
  original.logs = Array.from({length: 200}, () => ({date: today, text: 'Synthetic history'}));
  assert.throws(() => arrangementComparisonCase(original, v, draft, today), /history is full/);
});
