import test from 'node:test';
import assert from 'node:assert/strict';
import {freshRefund,isValidRefund,validRefundUpdate,transitionRefund,refundStage,refundSuggestion,refundDraft,refundCase} from '../dist/refund-model.js';
const day='2026-12-04';
const details={accountReference:'SYNTHETIC-ACCOUNT',taxYear:'2026/2027',sourceKind:'resident',sourceReference:'Synthetic credit statement',sourceDate:'2026-12-01',creditPence:12500,requestedPence:12500};
const review=(council='newham')=>transitionRefund(freshRefund(council),'review',{...details,...(council==='southwark'?{routeKind:'standard'}:{})},day);
const sent=()=>transitionRefund(review(),'sent',{date:'2026-12-02'},day);

test('both councils start with unknown credit and cannot promise a refund or treat a receipt as a credit',()=>{
 for(const council of ['newham','southwark']){const value=freshRefund(council);assert(isValidRefund(value));assert.equal(refundDraft(value),'');assert.match(refundStage(value),/Check whether/);assert.throws(()=>transitionRefund(value,'review',{},day));assert.throws(()=>transitionRefund(value,'receive',{date:day,amountPence:100},day));}
});
test('review, resident-sent request, acknowledgement, chase and receipt keep all amounts separate',()=>{
 let value=review('southwark');assert.match(refundStage(value),/not sent/);assert.match(refundDraft(value),/if any/);
 value=transitionRefund(value,'sent',{date:'2026-12-02'},day);value=transitionRefund(value,'acknowledge',{date:'2026-12-03',reference:'SYNTHETIC-ACK'},day);value=transitionRefund(value,'chase',{date:day,checkDate:'2026-12-11'},day);
 assert.match(refundDraft(value),/not a duplicate/);value=transitionRefund(value,'receive',{date:day,amountPence:10000},day);
 assert.equal(value.creditPence,12500);assert.equal(value.requestedPence,12500);assert.equal(value.receivedPence,10000);assert.match(refundStage(value),/differs/);assert.equal(refundCase(value,null,'synthetic-case',day).status,'Needs you');
 const equal=transitionRefund(sent(),'receive',{date:day,amountPence:12500},day);assert.equal(refundCase(equal,null,'synthetic-case',day).status,'Done');assert.equal(equal.acknowledgedOn,'');
});
test('Newham automatic route requires confirmation and never invents a request or requested amount',()=>{
 const input={...details,mode:'automatic',requestedPence:null};assert.throws(()=>transitionRefund(freshRefund('newham'),'review',input,day));
 let value=transitionRefund(freshRefund('newham'),'review',{...input,automaticConfirmed:true},day);assert.equal(value.sentOn,'');assert.equal(value.requestedPence,null);assert.match(refundDraft(value),/not requesting a duplicate/);
 assert.throws(()=>transitionRefund(value,'sent',{date:day},day));value=transitionRefund(value,'receive',{date:day,amountPence:12500},day);assert.equal(value.requestedPence,null);assert.equal(value.receivedPence,12500);
 assert.throws(()=>transitionRefund(freshRefund('southwark'),'review',{...input,automaticConfirmed:true},day));
});
test('edited reviewed draft loses review; recorded request and receipt context cannot silently change',()=>{
 const previous=review();const changed=transitionRefund(previous,'save',{creditPence:13000},day);assert.equal(changed.reviewedOn,'');assert(validRefundUpdate(previous,changed));assert.throws(()=>transitionRefund(previous,'review',{creditPence:13000},day));
 const rereview=transitionRefund(changed,'review',{},day);assert.equal(rereview.reviewedOn,day);
 const recorded=sent();assert.throws(()=>transitionRefund(recorded,'save',{taxYear:'2025/2026'},day));assert.equal(validRefundUpdate(recorded,{...recorded,accountReference:'OTHER'}),false);assert.equal(validRefundUpdate(recorded,undefined),false);assert.equal(validRefundUpdate(previous,undefined),true);
 const received=transitionRefund(recorded,'receive',{date:day,amountPence:12500},day);assert.equal(validRefundUpdate(received,{...received,receivedPence:13000}),false);assert.throws(()=>transitionRefund(received,'receive',{date:day,amountPence:13000},day));
});
test('canonical years, unknown keys, unsafe money, chronology and future events fail closed',()=>{
 const value=review();for(const patch of [{bankAccount:'never'},{creditPence:0},{creditPence:-1},{receivedPence:1},{creditPence:1.5},{requestedPence:12501},{taxYear:'2026/27'},{taxYear:'2026/2028'},{sourceDate:'2026-02-30'},{accountReference:'A\nB'},{sourceKind:'unknown'}])assert.equal(isValidRefund({...value,...patch}),false,JSON.stringify(patch));
 assert.throws(()=>transitionRefund(value,'sent',{date:'2026-12-05'},day));assert.throws(()=>transitionRefund(sent(),'acknowledge',{date:'2026-12-01'},day));assert.throws(()=>transitionRefund(sent(),'receive',{date:day,amountPence:0},day));
 assert(isValidRefund({...value,reviewedOn:'2099-01-01'}),'Persistence checks remain time-stable; UI transitions reject future event input.');
});
test('credit suggestions use only matching source-labelled selected-year negative balances',()=>{
 const reading={council:'newham',accountReference:'SYNTHETIC',taxYear:'2026/2027',currentYearBalancePence:-12500,allYearsBalancePence:-50000,lastPayment:{amountPence:99999,date:day},source:'newham-portal',retrievedAt:'2026-12-01T12:00:00Z'};
 const before=JSON.stringify(reading),suggestion=refundSuggestion(reading,'newham');assert.equal(suggestion.creditPence,12500);assert.equal(suggestion.requestedPence,undefined);assert.equal(suggestion.receivedPence,undefined);assert.equal(JSON.stringify(reading),before);
 assert.equal(refundSuggestion(reading,'southwark'),null);for(const balance of [null,0,12500])assert.equal(refundSuggestion({...reading,currentYearBalancePence:balance},'newham'),null);
 assert.equal(refundSuggestion({...reading,source:'unverified'},'newham'),null);
});
test('case updates preserve existing notes, issue, deadline and logs without mutating original or payments',()=>{
 const existing={id:'synthetic-case',type:'refund',title:'My refund',status:'Draft',due:'',urgent:true,notes:'Resident note',logs:[{date:day,text:'Earlier synthetic note'}],deadline:'2026-12-10',issue:{marker:'preserved'}};
 const before=JSON.stringify(existing),next=refundCase(sent(),existing,existing.id,day,'sent');assert.equal(JSON.stringify(existing),before);assert.equal(next.notes,existing.notes);assert.equal(next.deadline,existing.deadline);assert.deepEqual(next.issue,existing.issue);assert.equal(next.logs.length,2);assert.match(next.logs[1].text,/Councilo did not contact/);assert.equal(next.payments,undefined);
});

test('two past-dated chases preserve each actual contact date rather than the entry date',()=>{
 const first=transitionRefund(sent(),'chase',{date:'2026-12-02'},day),firstCase=refundCase(first,null,'synthetic-case',day,'chase');
 const second=transitionRefund(first,'chase',{date:'2026-12-03'},day),secondCase=refundCase(second,firstCase,'synthetic-case',day,'chase');
 assert.deepEqual(secondCase.logs.map(log=>log.date),['2026-12-02','2026-12-03']);assert.match(secondCase.logs[0].text,/2026-12-02/);assert.equal(secondCase.refund.chasedOn,'2026-12-03');
});

test('Southwark optional routes preserve legacy records and require deliberate selection for new review',()=>{
 const fresh=freshRefund('southwark');assert.equal(fresh.routeKind,'unknown');assert.throws(()=>transitionRefund(fresh,'review',details,day),/route/);
 for(const routeKind of ['standard','overpaid','deceased','company','no-uk-bank']){const next=transitionRefund(fresh,'review',{...details,routeKind},day);assert.equal(next.routeKind,routeKind);assert(isValidRefund(next));assert.match(refundDraft(next),/Route I checked/);}
 const legacy=review('southwark');delete legacy.routeKind;assert(isValidRefund(legacy));const saved=transitionRefund(legacy,'save',{checkDate:'2026-12-10'},day);assert.equal(Object.hasOwn(saved,'routeKind'),false);assert.equal(saved.reviewedOn,legacy.reviewedOn);
 for(const routeKind of [null,['standard'],'invented'])assert.equal(isValidRefund({...fresh,routeKind}),false);
 assert.equal(isValidRefund({...freshRefund('newham'),routeKind:'standard'}),false);
});
test('changing refund route requires renewed review and cannot rewrite a recorded request',()=>{
 const reviewed=review('southwark'),changed=transitionRefund(reviewed,'save',{routeKind:'deceased'},day);assert.equal(changed.reviewedOn,'');assert(validRefundUpdate(reviewed,changed));
 const renewed=transitionRefund(changed,'review',{},day);assert.equal(renewed.routeKind,'deceased');
 const sentRecord=transitionRefund(reviewed,'sent',{date:day},day);assert.throws(()=>transitionRefund(sentRecord,'save',{routeKind:'overpaid'},day),/unchanged/);assert.equal(validRefundUpdate(sentRecord,{...sentRecord,routeKind:'overpaid'}),false);
 const legacy={...sentRecord};delete legacy.routeKind;assert(isValidRefund(legacy));assert.equal(validRefundUpdate(legacy,{...legacy,routeKind:'standard'}),false);
});
