import test from 'node:test';
import assert from 'node:assert/strict';
import {freshPendingBand,validPendingBand,pendingBandDraft,pendingBandCase,estimateCouncilTax} from '../dist/cost-estimate.js';
import {freshState,isValidState} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';
const now='2026-12-06';
test('both council pending cases keep official band, bill and payment facts unknown',()=>{
 for(const council of ['newham','southwark']){
  const value=freshPendingBand(council),draft=pendingBandDraft(value,now),item=pendingBandCase(null,value,draft,now,'synthetic-pending');
  assert.match(draft,/not confirmed whether/);assert.match(draft,/not assumed an official band, amount, liability start date, due date or a tax-free period/);assert.match(draft,/Money I keep aside is not a council payment/);
  assert.equal(item.status,'Needs you');assert.equal(item.due,'');assert.equal(item.dateKind,'unknown');assert.equal(item.type,'pending-band');
  const state=freshState(false),payments=structuredClone(state.accounts[council].payments);state.accounts[council].cases.push(item);assert(isValidState(state));assert.deepEqual(state.accounts[council].payments,payments);
  assert.throws(()=>estimateCouncilTax({councilId:council,taxYear:'2026/27',band:'',from:'2026-12-01',to:'2026-12-31'},COUNCILS[council],now),/unknown band/);
 }
});
test('resident observations stay qualified and references never imply actual registration',()=>{
 const base=freshPendingBand('newham');
 assert.match(pendingBandDraft({...base,bandState:'not-listed'},now),/may need checking/);assert.match(pendingBandDraft({...base,bandState:'council-pending'},now),/My records say/);assert.match(pendingBandDraft({...base,bandState:'provisional'},now),/have not confirmed an official band/);
 assert.match(pendingBandDraft({...base,reference:'SYNTHETIC-ACK'},now),/no contact date recorded/);assert.match(pendingBandDraft({...base,reportedOn:'2026-12-01',reference:'SYNTHETIC-ACK'},now),/not independent proof of receipt/);
});
test('dates, enums, controls, extra fields and future reports fail closed',()=>{
 const base=freshPendingBand('southwark');
 for(const patch of [{bandState:'D'},{bandState:['unknown']},{reportedOn:'2026-12-07'},{reportedOn:'2026-02-30'},{checkDate:'2027-02-30'},{reference:'bad\nreference'},{address:'x'.repeat(301)},{councilId:'other'},{amount:100},{paid:true}])assert.equal(validPendingBand({...base,...patch},now),false,JSON.stringify(patch));
 assert.throws(()=>pendingBandDraft({...base,reportedOn:'2026-12-07'},now));assert.throws(()=>freshPendingBand('other'));assert.equal(validPendingBand(base,'2026-02-30'),false);
 assert.throws(()=>pendingBandCase(null,base,'Review','2099-12-31','synthetic-future'),/Review/);
});
test('new personal check date never becomes payment deadline; existing history and urgent dates remain unchanged',()=>{
 const value={...freshPendingBand('newham'),checkDate:'2027-01-10'},draft=pendingBandDraft(value,now),item=pendingBandCase(null,value,draft,now,'synthetic-new');assert.equal(item.due,value.checkDate);assert.equal(item.dateKind,'check');assert.equal(item.deadline,undefined);
 const original={id:'synthetic-existing',type:'registration',title:'Original',status:'Needs you',due:'2026-12-08',deadline:'2026-12-08',hearingDate:'2026-12-09',urgent:true,notes:'Evidence retained',logs:[{date:'2026-12-01',text:'Original history'}]},next=pendingBandCase(original,value,draft,now);
 assert.deepEqual({...next,logs:original.logs},original);assert.equal(next.logs.length,2);assert.equal(original.logs.length,1);assert.deepEqual(pendingBandCase(next,value,draft,now),next);
 assert.throws(()=>pendingBandCase({...original,logs:Array.from({length:200},()=>original.logs[0])},value,draft,now),/history is full/);assert.throws(()=>pendingBandCase(original,value,'x'.repeat(2000),now),/too long/);
 const max={...value,address:'A'.repeat(300),postcode:'P'.repeat(12),reference:'R'.repeat(80),reportedOn:now,bandState:'provisional'};assert(pendingBandDraft(max,now).length<=1800);assert.doesNotThrow(()=>pendingBandCase(null,max,pendingBandDraft(max,now),now,'synthetic-max'));
});
