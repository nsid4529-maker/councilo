import test from 'node:test';
import assert from 'node:assert/strict';
import {caseProofCandidates, caseProofReferences, caseProofMatches} from '../dist/case-proof.js';
import {receiptDocument} from './helpers/payment-receipt-fixtures.js';
import {documentSummary} from '../dist/documents-model.js';
const record = () => ({...receiptDocument(), reviewedAt: '2026-12-05T10:00:00.000Z', createdAt: '2026-12-05T10:00:00.000Z'});
const listed = value => ({...documentSummary(value), status: 'ready'});
const item = () => ({id: 'synthetic-case', notes: 'Reviewed document: '+receiptDocument().id, logs: []});
test('references and case-bound copies retrieve only ready evidence in the chosen council', () => {
  const original = item(), doc = record(), summary = listed(doc);
  assert.equal(caseProofCandidates([summary], original, 'newham').length, 1);
  assert.equal(caseProofReferences({...original, noticeFacts: [{documentId: doc.id}]}).length, 1);
  for (const change of [{status:'pending'}, {council:'southwark'}, {caseId:'other-case'}, {id:'bad'}])
    assert.equal(caseProofCandidates([{...summary,...change}], original, 'newham').length, 0);
  assert.equal(caseProofCandidates([summary], {...original,notes:''}, 'newham').length, 0);
  assert.equal(caseProofCandidates([{...summary,caseId:original.id}], {...original,notes:''}, 'newham').length, 1);
  assert.equal(caseProofCandidates([summary], original, 'lambeth').length, 0);
});
test('reviewed record must match selected source exactly and be a validated redacted PNG', () => {
  const doc = record(), summary = listed(doc), original=item();
  assert.equal(caseProofMatches(doc,summary,original,'newham'),true);
  for (const change of [v=>v.caseId='different',v=>v.reviewedAt='2026-12-04T10:00:00.000Z',v=>v.metadata.taxYear='2025/2026',
    v=>v.pages[0].png='javascript:bad',v=>v.redactionConfirmed=false,v=>v.council='southwark']) {
    const changed=structuredClone(doc);change(changed);
    assert.equal(caseProofMatches(changed,summary,original,'newham'),false);
  }
});
