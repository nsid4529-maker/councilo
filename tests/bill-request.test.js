import test from 'node:test';
import assert from 'node:assert/strict';
import {freshBillRequest,validBillRequest,billRequestDraft,billRequestCase,billRequestPrompt,nextBillTaxYear} from '../dist/bill-request.js';
import {freshState,isValidState} from '../dist/model.js';
const now='2026-12-06';
test('both councils get a targeted unsubmitted twelve-instalment request and optional unknown details',()=>{
 for(const council of ['newham','southwark']){
  const value=freshBillRequest(council,now),draft=billRequestDraft(value);assert(validBillRequest(value));assert.equal(value.taxYear,'2027/28');
  assert.match(draft,/twelve monthly instalments/);assert.match(draft,/not confirmed/);assert.match(draft,/not sent from Councilo/);assert.match(draft,/not treating this request as an agreed plan/);
  const state=freshState(false),item=billRequestCase(null,value,draft,now,'synthetic-request');state.accounts[council].cases.push(item);assert(isValidState(state));assert.equal(item.status,'Draft');assert.equal(item.logs.length,1);
 }
});
test('tax-year rollover and planning dates do not invent an official cutoff',()=>{
 assert.equal(nextBillTaxYear('2027-03-31'),'2027/28');assert.equal(nextBillTaxYear('2027-04-01'),'2028/29');
 assert.equal(billRequestPrompt('2027/28',now).suggestedCheckDate,'2027-03-01');assert.equal(billRequestPrompt('2027/28','2027-03-15').suggestedCheckDate,'2027-03-15');
 assert.equal(billRequestPrompt('2026/27',now).suggestedCheckDate,'2027-03-01');assert.match(billRequestPrompt('2026/27',now).text,/already started/);assert.match(billRequestPrompt('2027/28',now).text,/not a council deadline/);
 for(const year of ['2027/29','2027/2028','2099/99','2027/2','2027-28'])assert.throws(()=>billRequestPrompt(year,now));
});
test('strict input boundaries reject hidden fields, coercion, impossible dates and unsupported councils',()=>{
 const v=freshBillRequest('newham',now);
 for(const patch of [{councilId:'elsewhere'},{preferredDay:2},{preferredDay:'32'},{preferredDay:'02'},{paymentMethod:'automatic'},{paymentStatus:[]},{checkDate:'2027-02-30'},{accountReference:'bad\nref'},{fullName:'x'.repeat(121)},{bankAccount:'not allowed'}])assert.equal(validBillRequest({...v,...patch}),false,JSON.stringify(patch));
 assert.throws(()=>freshBillRequest('elsewhere',now));assert.throws(()=>nextBillTaxYear('2027-02-30'));
 const explicit={...v,preferredDay:'31',paymentMethod:'direct-debit',paymentStatus:'behind'};assert(validBillRequest(explicit));assert.match(billRequestDraft(explicit),/31 of the month, if available/);assert.match(billRequestDraft(explicit),/behind with payments/);
});
test('case save preserves existing status, evidence, dates and logs, deduplicates retry and refuses truncation',()=>{
 const value={...freshBillRequest('newham',now),checkDate:'2027-03-01'},original={id:'synthetic-old',type:'payment',title:'Original',status:'Needs you',due:'2026-12-07',deadline:'2026-12-07',urgent:true,notes:'Keep evidence',logs:[{date:'2026-12-01',text:'Original history'}]};
 const draft=billRequestDraft(value),next=billRequestCase(original,value,draft,now);assert.deepEqual({...next,logs:original.logs},original);assert.equal(next.logs.length,2);assert.equal(original.logs.length,1);assert.deepEqual(billRequestCase(next,value,draft,now),next);assert.match(next.logs[1].text,/Personal planning check: 2027-03-01/);
 const fresh=billRequestCase(null,value,draft,now,'synthetic-new');assert.equal(fresh.due,'2027-03-01');assert.equal(fresh.dateKind,'check');
 assert.throws(()=>billRequestCase({...original,logs:Array.from({length:200},()=>original.logs[0])},value,draft,now),/history is full/);
 assert.throws(()=>billRequestCase(original,value,'x'.repeat(2000),now),/too long/);assert.throws(()=>billRequestCase(original,value,draft,'2099-12-31'),/review/);
 const max={...value,fullName:'N'.repeat(120),address:'A'.repeat(300),postcode:'P'.repeat(12),accountReference:'R'.repeat(30),preferredDay:'31',paymentMethod:'direct-debit',paymentStatus:'up-to-date'};
 assert.doesNotThrow(()=>billRequestCase(null,max,billRequestDraft(max),now,'synthetic-max'));
});
