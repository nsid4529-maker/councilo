import test from 'node:test';
import assert from 'node:assert/strict';
import {freshFeeReview,validFeeReview,feeReviewParseMoney,feeReviewTotals,feeReviewNotes,feeReviewFromCase,feeReviewDraft,feeReviewCase} from '../dist/fee-review-model.js';
import {freshState,isValidState} from '../dist/model.js';
import {validWorkspace} from '../worker/workspace.js';
import {createCasePack} from '../dist/case-pack.js';
const record=(patch={})=>({...freshFeeReview('newham'),accountReference:'SYNTHETIC',sourceLabel:'Synthetic recovery notice',sourceDate:'2026-12-01',principalPence:4000,statedTotalPence:10000,paymentsPence:2000,fees:[{label:'Added cost on notice',amountPence:6000,disputed:true,reason:'The stated amount differs from the earlier notice.'}],...patch});
test('copied principal and fees reconcile without deducting partial payments a second time',()=>{const value=record(),totals=feeReviewTotals(value);assert.equal(totals.listedTotalPence,10000);assert.equal(totals.matchesCopiedTotal,true);assert.equal(totals.feesExceedPrincipal,true);assert.equal(value.paymentsPence,2000);const draft=feeReviewDraft(value,'Newham');assert.match(draft,/Recorded payments.*£20.00/);assert.match(draft,/not deducted them again/);assert.match(draft,/does not assume any charge is unlawful/);assert(!draft.includes('£80.00'));});
test('unknown amounts remain unknown, zero is explicit and mismatched totals do not imply illegal charges',()=>{
 const unknown=record({principalPence:null,statedTotalPence:null,fees:[{label:'Unknown added charge',amountPence:null,disputed:false,reason:''}]});assert.equal(feeReviewTotals(unknown).listedTotalPence,null);assert.equal(feeReviewTotals(unknown).feeTotalPence,null);assert.equal(feeReviewTotals(unknown).unknownFeeCount,1);assert.match(feeReviewDraft(unknown,'Newham'),/incomplete/);
 assert.equal(feeReviewTotals(record({statedTotalPence:9000})).matchesCopiedTotal,false);assert.match(feeReviewDraft(record({statedTotalPence:9000}),'Newham'),/allocation or error/);assert.equal(feeReviewTotals(record({principalPence:0,fees:[]})).feeTotalPence,null);assert.equal(feeReviewParseMoney('0'),0);assert.equal(feeReviewParseMoney(''),null);
});
test('invalid negative imprecise huge and control-containing values fail without coercion',()=>{
 for(const value of ['-1','1.001','NaN','1e8','£2','1,000','10000000.01'])assert.throws(()=>feeReviewParseMoney(value),value);
 assert.equal(feeReviewParseMoney('10000000.00'),1000000000);
 for(const patch of [{principalPence:-1},{principalPence:Number.MAX_SAFE_INTEGER},{sourceDate:'2026-02-30'},{context:'bad\nline'},{fees:[{label:'Cost',amountPence:1,disputed:true,reason:''}]},{fees:Array.from({length:7},()=>({label:'Cost',amountPence:1,disputed:false,reason:''}))}])assert.equal(validFeeReview(record(patch)),false);
 const max=record({principalPence:1000000000,fees:Array.from({length:6},()=>({label:'Large copied charge',amountPence:1000000000,disputed:false,reason:''}))});assert.equal(feeReviewTotals(max).listedTotalPence,7000000000);assert.equal(feeReviewTotals(max).matchesCopiedTotal,false);
});
test('readable notes resume exactly and generic edits cannot silently overwrite an unparseable record',()=>{
 const value=record(),draft=feeReviewDraft(value,'Newham'),item=feeReviewCase(value,draft,null,'fee-synthetic');assert.deepEqual(feeReviewFromCase(item),value);assert(!item.notes.includes('{"'));
 for(const notes of [item.notes+'\nMy other note',item.notes.replace('Principal copied','Different field'),item.notes.replace('Disputed by me: Yes','Disputed by me: Maybe')]){const changed={...item,notes};assert.equal(feeReviewFromCase(changed),null);assert.throws(()=>feeReviewCase(value,draft,changed,changed.id));}
});
test('fee record and exact draft fit existing client/server schema and case export for either council',()=>{
 for(const councilId of ['newham','southwark']){const value=record({councilId}),draft=feeReviewDraft(value,councilId),item=feeReviewCase(value,draft,null,'fee-'+councilId),state=freshState(false);state.accounts[councilId].cases.push(item);assert.equal(isValidState(state),true);assert.equal(validWorkspace(state),true);const pack=createCasePack({councilId,item,exportedOn:'2026-12-04'});assert(pack.includes(item.notes));assert(pack.includes(draft));assert.match(pack,/not a council statement or proof of submission/);}
});
test('existing history and outcomes remain intact; completed case follow-up needs explicit reopening',()=>{
 const value=record({deadline:'2026-11-30',hearingDate:'2026-12-08',checkDate:'2026-12-10'}),draft=feeReviewDraft(value,'Newham'),item={...feeReviewCase(value,draft,null,'fee-synthetic'),status:'Done',logs:[{date:'2026-12-01',text:'Synthetic contact'}]},before=structuredClone(item);
 assert.throws(()=>feeReviewCase(value,draft,item,item.id),/Reopen/);const next=feeReviewCase(value,draft,item,item.id,{reopen:true});assert.equal(next.status,'Needs you');assert.equal(next.due,'2026-11-30');assert.equal(next.dateKind,'notice');assert.deepEqual(next.logs,item.logs);assert.deepEqual(item,before);assert.throws(()=>feeReviewCase({...value,councilId:'southwark'},draft,item,item.id),/original fee record/);
});
