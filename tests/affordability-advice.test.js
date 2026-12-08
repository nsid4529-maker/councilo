import test from 'node:test';
import assert from 'node:assert/strict';
import {freshAffordability,affordabilityDraft,affordabilityCase,freshAffordabilityAdvice,validAffordabilityAdvice,validAffordabilityAdviceUpdate,appendAffordabilityAdviceEvent,affordabilityAdviceCase,affordabilityAdviceDocumentRefs} from '../dist/affordability-model.js';
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`,now='2026-12-04',account='SYNTHETIC-ACCOUNT';
const review=(patch={})=>({id:id(1),kind:'budget-reviewed',date:'2026-12-01',accountReference:account,organisation:'Synthetic independent adviser',reference:'SYNTHETIC-REVIEW',note:'Budget was discussed privately; no figures stored here.',outcome:'more-work',proposalPence:null,proposalFrequency:'unknown',documentIds:[],relatedReviewId:'',...patch});
const append=(old,event)=>appendAffordabilityAdviceEvent(old,event,account,now);
const base=()=>{const value={...freshAffordability('newham'),accountReference:account,deadline:'2026-12-07'};return affordabilityCase(value,affordabilityDraft(value,'Newham'),null,'synthetic-case');};
test('preparation labels and actual adviser outcome preserve draft, offer, dates and council status',()=>{
 const preparation={...freshAffordabilityAdvice(),preparation:['offer','income-spending']};const next=append(preparation,review());assert.equal(validAffordabilityAdvice(next),true);const item=base(),saved=affordabilityAdviceCase(next,item);assert.deepEqual(saved.issue,item.issue);assert.equal(saved.deadline,item.deadline);assert.equal(saved.status,item.status);assert.equal(saved.notes,item.notes);assert.match(saved.logs.at(-1).text,/not an accepted arrangement/);assert.equal(saved.affordabilityAdvice.events[0].proposalPence,null);
});
test('discussed proposal is explicit with zero supported, unknown outcomes cannot contain a hidden proposal',()=>{
 for(const amount of [0,3000,1000000000])assert.equal(append(freshAffordabilityAdvice(),review({outcome:'proposal-discussed',proposalPence:amount,proposalFrequency:'monthly'})).events[0].proposalPence,amount);
 for(const patch of [{outcome:'more-work',proposalPence:2000},{outcome:'proposal-discussed'}, {outcome:'proposal-discussed',proposalPence:-1,proposalFrequency:'monthly'},{outcome:'proposal-discussed',proposalPence:1000000001,proposalFrequency:'monthly'},{outcome:['more-work']},{proposalFrequency:['unknown']},{date:'2026-12-05'},{note:'Full budget\nnot allowed as structured input'},{accountReference:'OTHER'}])assert.throws(()=>append(freshAffordabilityAdvice(),review(patch)));
});
test('summary links stay unsent until a separate actual sending event matching the exact review',()=>{
 const first=review({documentIds:[id(10)]}),record=append(freshAffordabilityAdvice(),first),sent={...first,id:id(2),kind:'evidence-sent',date:'2026-12-02',organisation:'Synthetic council recipient',relatedReviewId:first.id};
 assert.equal(record.events.length,1);assert.deepEqual(affordabilityAdviceDocumentRefs(undefined,record),[id(10)]);const next=append(record,sent);assert.deepEqual(affordabilityAdviceDocumentRefs(record,next),[id(10)]);assert.equal(next.events[1].kind,'evidence-sent');
 for(const patch of [{relatedReviewId:id(99)},{documentIds:[id(11)]},{date:'2026-11-30'},{outcome:'no-proposal'},{accountReference:'OTHER'}])assert.throws(()=>append(record,{...sent,...patch}));
 assert.throws(()=>append(append(freshAffordabilityAdvice(),review()),{...sent,documentIds:[]}));
});
test('history cannot be rewritten, deleted or rebound; preparation may change independently',()=>{
 const record=append(freshAffordabilityAdvice(),review()),next={...structuredClone(record),preparation:['bill']};assert.equal(validAffordabilityAdviceUpdate(record,next,account),true);assert.equal(validAffordabilityAdviceUpdate(record,undefined,account),false);
 const altered=structuredClone(record);altered.events[0].note='Changed';assert.equal(validAffordabilityAdviceUpdate(record,altered,account),false);
 const other=review({id:id(2),accountReference:'OTHER'});assert.equal(validAffordabilityAdviceUpdate(record,{...record,events:[...record.events,other]},account),false);assert.equal(validAffordabilityAdviceUpdate(record,record,'NEW-ACCOUNT'),true);
});
test('summary IDs and history limits reject without truncation; initial tab history can be saved',()=>{
 for(const ids of [[id(1),id(1)],['guess'],[id(1),id(2),id(3),id(4)]])assert.throws(()=>append(freshAffordabilityAdvice(),review({documentIds:ids})));
 let value=freshAffordabilityAdvice();for(let n=1;n<=20;n++)value=append(value,review({id:id(n)}));assert.throws(()=>append(value,review({id:id(21)})));assert.equal(affordabilityAdviceCase(value,base()).affordabilityAdvice.events.length,20);assert.equal(validAffordabilityAdviceUpdate(undefined,undefined),true);
});
