import test from 'node:test';
import assert from 'node:assert/strict';
import {refundReadingAssessment,refundSuggestion,refundAllocationDraft,freshRefund,transitionRefund,refundCase} from '../dist/refund-model.js';
const reading=(council,extra={})=>({council,source:`${council}-portal`,accountReference:'SYNTHETIC',taxYear:'2026/2027',retrievedAt:'2026-12-01T10:00:00Z',currentYearBalancePence:-10000,allYearsBalancePence:50000,arrearsPence:60000,...extra});
test('year credit with account debt or arrears uses allocation enquiry for either council, never nets the figures',()=>{
 for(const council of ['newham','southwark']){
  const source=reading(council),before=structuredClone(source),assessment=refundReadingAssessment(source,council);
  assert.equal(assessment.kind,'allocation-first');assert.equal(refundSuggestion(source,council),null);
  const draft=refundAllocationDraft(assessment);assert.match(draft,/Selected tax year: £100.00 credit/);assert.match(draft,/All tax years: £500.00 debit/);assert.match(draft,/Arrears recorded separately: £600.00 debit/);assert.match(draft,/current refundable credit, if any/);assert.match(draft,/not added or subtracted/);assert.doesNotMatch(draft,/refund of £100|£1100|£400/);assert.deepEqual(source,before);
 }
});
test('zero total, smaller total credit and positive arrears require allocation review; unknown total remains explicitly unknown',()=>{
 for(const [extra,kind]of [[{allYearsBalancePence:0,arrearsPence:0},'allocation-first'],[{allYearsBalancePence:-5000,arrearsPence:0},'allocation-first'],[{allYearsBalancePence:-20000,arrearsPence:1},'allocation-first'],[{allYearsBalancePence:null,arrearsPence:0},'total-unknown'],[{allYearsBalancePence:undefined,arrearsPence:null},'total-unknown'],[{allYearsBalancePence:'-10000',arrearsPence:null},'total-unknown']]){
  const source=reading('newham',extra),assessment=refundReadingAssessment(source,'newham');assert.equal(assessment.kind,kind);assert.equal(refundSuggestion(source,'newham'),null);if(kind==='total-unknown')assert.match(refundAllocationDraft(assessment),/All tax years: Not recorded/);
 }
});
test('source-labelled credit copying requires known compatible total; wrong council, unknown year balance and invalid source cannot suggest credit',()=>{
 for(const council of ['newham','southwark']){
  const source=reading(council,{allYearsBalancePence:-10000,arrearsPence:0});assert.equal(refundSuggestion(source,council).creditPence,10000);
  assert.equal(refundSuggestion({...source,source:'reviewed-bill'},council).sourceKind,'bill');
  for(const extra of [{council:'other'},{currentYearBalancePence:null},{source:'estimate'},{retrievedAt:''},{taxYear:'2026/2028'}])assert.equal(refundReadingAssessment({...source,...extra},council),null);
 }
});
test('assessing conflicting current reading leaves earlier refund history and explicit reply follow-up intact',()=>{
 let value=transitionRefund(freshRefund('newham'),'review',{accountReference:'SYNTHETIC',taxYear:'2026/2027',sourceKind:'resident',sourceReference:'Synthetic council confirmation',sourceDate:'2026-12-01',creditPence:10000,requestedPence:10000},'2026-12-01');
 value=transitionRefund(value,'sent',{date:'2026-12-02'},'2026-12-02');value=transitionRefund(value,'receive',{date:'2026-12-03',amountPence:10000},'2026-12-03');
 const original=refundCase(value,null,'synthetic-refund','2026-12-03','receive');original.status='Needs you';original.correspondence={nextAction:'Check another charge',checkDate:'2026-12-08'};const before=structuredClone(original);
 assert.equal(refundReadingAssessment(reading('newham'),'newham').kind,'allocation-first');const saved=refundCase(value,original,original.id,'2026-12-04');assert.equal(saved.status,'Needs you');assert.deepEqual(saved.refund,original.refund);assert.deepEqual(saved.logs,original.logs);assert.deepEqual(original,before);
});
