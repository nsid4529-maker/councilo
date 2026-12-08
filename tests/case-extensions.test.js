import test from 'node:test';
import assert from 'node:assert/strict';
import {CASE_EXTENSIONS, CASE_EXTENSION_KEYS, caseExtensionDocumentLinks} from '../dist/case-extensions.js';
import {freshState, isValidState, isValidStateTransition} from '../dist/model.js';
import {validWorkspace, validWorkspaceTransition} from '../worker/workspace.js';
import {freshRefund} from '../dist/refund-model.js';
import {freshMoveRecovery} from '../dist/move-recovery-model.js';
import {freshCorrespondence} from '../dist/correspondence-model.js';
import {freshBillHistory} from '../dist/bill-history-model.js';
import {freshHouseholdProgress} from '../dist/household-progress.js';
import {freshRegistrationProgress} from '../dist/registration-progress.js';
import {freshLandlordReport} from '../dist/landlord-report.js';
import {freshAffordability, freshAffordabilityAdvice, affordabilityCase, affordabilityDraft} from '../dist/affordability-model.js';
import {freshCtrPreparation} from '../dist/ctr-preparation.js';
import {freshArrearsTimeline} from '../dist/arrears-timeline.js';
import {freshEvidenceChecklist} from '../dist/evidence-checklist.js';
import {freshArrangementComparison, arrangementComparisonDraft, arrangementComparisonCase} from '../dist/arrangement-comparison.js';
import {freshOverlapBills} from '../dist/overlap-bills.js';

const base = (type = 'query') => ({id: 'synthetic-case', type, title: 'Synthetic case', status: 'Draft', due: '', urgent: false, notes: '', logs: []});
const factories = {
  arrangementComparison: council => {
    const value = {...freshArrangementComparison(council), accountReference: 'SYNTHETIC', taxYear: '2026/27',
      arrangementReference: 'Synthetic terms', obligations: [{id: 'due1', dueDate: '', amountPence: null}]};
    return arrangementComparisonCase(base(), value, arrangementComparisonDraft(value, '2026-12-06'), '2026-12-06');
  },
  refund: council => ({...base('refund'), refund: freshRefund(council)}),
  moveRecovery: council => ({...base('move-recovery'), moveRecovery: freshMoveRecovery(council)}),
  correspondence: () => ({...base(), correspondence: freshCorrespondence()}),
  billHistory: council => ({...base('bill-history'), billHistory: freshBillHistory(council)}),
  householdProgress: council => ({...base('household-progress'), householdProgress: freshHouseholdProgress(council)}),
  registrationProgress: council => ({...base('registration'), registrationProgress: freshRegistrationProgress(council)}),
  landlordReport: council => ({...base('landlord-report'), landlordReport: freshLandlordReport(council)}),
  affordabilityAdvice: council => {
    const record = freshAffordability(council);
    return {...affordabilityCase(record, affordabilityDraft(record, council), null, 'synthetic-case'), affordabilityAdvice: freshAffordabilityAdvice()};
  },
  ctrPreparation: council => ({...base('ctr-preparation'), ctrPreparation: freshCtrPreparation(council)}),
  arrearsTimeline: council => ({...base('arrears-timeline'), arrearsTimeline: freshArrearsTimeline(council)}),
  evidenceChecklist: council => ({...base('evidence-checklist'), evidenceChecklist: freshEvidenceChecklist(council)}),
  noticeFacts: () => ({...base(), noticeFacts: []}),
  ombudsmanPreparation: () => ({...base(), ombudsmanPreparation: {version: 1, awarenessDate: '2026-01-01'}}),
  bereavementRequest: () => ({...base(), bereavementRequest: {version: 1, mentionBereavement: false, draft: 'Synthetic request; not sent.'}}),
  overlapBills: council => ({...base(), overlapBills: freshOverlapBills(council)})
};
const stateWith = (council, item) => {
  const state = freshState(false);
  state.accounts[council].cases.push(item);
  return state;
};
const shape = (state, expected, context) => {
  assert.equal(isValidState(state), expected, `client ${context}`);
  assert.equal(validWorkspace(state), expected, `server ${context}`);
};
const transition = (before, next, expected, context) => {
  assert.equal(isValidStateTransition(before, next), expected, `client ${context}`);
  assert.equal(validWorkspaceTransition(before, next), expected, `server ${context}`);
};

test('every registered extension has client/server shape, creation and unchanged-save coverage for both councils', () => {
  assert.deepEqual([...CASE_EXTENSION_KEYS].sort(), Object.keys(factories).sort());
  assert.equal(new Set(CASE_EXTENSION_KEYS).size, CASE_EXTENSION_KEYS.length);
  for (const descriptor of CASE_EXTENSIONS) {
    assert(Object.isFrozen(descriptor));
    for (const method of ['validate', 'validateUpdate', 'documentLinks']) assert.equal(typeof descriptor[method], 'function');
    for (const council of ['newham', 'southwark']) {
      const item = factories[descriptor.key](council), state = stateWith(council, item);
      shape(state, true, `${council} ${descriptor.key}`);
      transition(null, state, true, `initial ${descriptor.key}`);
      transition(state, structuredClone(state), true, `unchanged ${descriptor.key}`);
      assert.deepEqual(caseExtensionDocumentLinks(item, item, council), []);
    }
  }
});

test('registered fields reject malformed and prototype-shaped records equally on client and server', () => {
  for (const [key, factory] of Object.entries(factories)) {
    const item = factory('newham');
    for (const bad of [null, false, 1, 'forged', {secretPIN: 'synthetic'}, Object.create(item[key])]) {
      const next = {...item, [key]: bad};
      shape(stateWith('newham', next), false, `${key}: ${String(bad)}`);
    }
    // An own __proto__ property is ordinary untrusted JSON, never a new extension.
    const extra = {...item, ...JSON.parse('{"__proto__":{"private":"synthetic"}}')};
    shape(stateWith('newham', extra), false, `${key} unknown root key`);
  }
});

test('all council-bound extension records reject transfer to the other council', () => {
  for (const key of ['arrangementComparison', 'refund', 'moveRecovery', 'billHistory', 'householdProgress', 'registrationProgress', 'landlordReport', 'affordabilityAdvice', 'ctrPreparation', 'arrearsTimeline', 'evidenceChecklist', 'overlapBills']) {
    for (const council of ['newham', 'southwark']) {
      const item = factories[key](council), other = council === 'newham' ? 'southwark' : 'newham';
      shape(stateWith(other, item), false, `${key} rebound from ${council}`);
    }
  }
});

test('future Ombudsman awareness fails initial and changed saves while unchanged legacy history stays readable', () => {
  const item = factories.ombudsmanPreparation('newham');
  item.ombudsmanPreparation.awarenessDate = '2099-01-01';
  const state = stateWith('newham', item);
  shape(state, true, 'future shape');
  transition(null, state, false, 'future creation');
  transition(state, structuredClone(state), true, 'unchanged legacy future');
  const before = stateWith('newham', factories.ombudsmanPreparation('newham'));
  transition(before, state, false, 'future update');
});
