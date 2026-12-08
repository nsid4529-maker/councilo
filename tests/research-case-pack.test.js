import test from 'node:test';
import assert from 'node:assert/strict';
import {createCasePack} from '../dist/case-pack.js';
import {createMovingRecord,reviewMovingDetails,enableMovingBenefits,recordMovingOutcome,movingCaseUpdates} from '../dist/moving-model.js';
import {freshState} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';
import {freshCorrespondence,appendComplaintEvent} from '../dist/correspondence-model.js';
import {freshMoveRecovery,updateMoveRecovery,reviewMoveRecovery,recordMoveRecoveryEvent,moveRecoveryCase} from '../dist/move-recovery-model.js';
const day='2026-12-04',id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
const pack=(item,move=null,councilId='newham')=>createCasePack({councilId,item,move,exportedOn:day});
const base=()=>({id:'synthetic-case',type:'query',title:'Synthetic question',status:'Needs you',due:'',urgent:false,notes:'',logs:[]});
test('Benefits pack exports its own history and appropriate Newham account, never the other report references',()=>{
 for(const [from,to] of [['newham','southwark'],['southwark','newham'],['newham','newham']]){let move=enableMovingBenefits(reviewMovingDetails(createMovingRecord({id:id(1),fromCouncil:from,toCouncil:to,details:{oldAddress:'Old synthetic',newAddress:'New synthetic',oldAccountReference:'OLD-ACCOUNT',newAccountReference:'NEW-ACCOUNT',moveOutDate:'2026-11-01',moveInDate:'2026-11-03'}})));
 for(const [side,n,reference] of [['outgoing',2,'OUTGOING-REPORT'],['incoming',3,'INCOMING-REPORT'],['benefits',4,'BENEFITS-REPORT']])move=recordMovingOutcome(move,side,{id:id(n),kind:'reported',recordedOn:'2026-12-01',reference},day);
 const item=movingCaseUpdates(move,freshState(false).accounts,COUNCILS,day).find(value=>value.case.id.endsWith(':benefits')).case,text=pack(item,move);assert.match(text,/SEPARATE NEWHAM BENEFITS REPORT HISTORY/);assert.match(text,/BENEFITS-REPORT/);assert.doesNotMatch(text,/OUTGOING-REPORT|INCOMING-REPORT/);assert(text.includes(from==='newham'?'OLD-ACCOUNT':'NEW-ACCOUNT'));assert(!text.includes(from==='newham'?'NEW-ACCOUNT':'OLD-ACCOUNT'));assert.throws(()=>pack(item,move,'southwark'));
 }
});
test('complaint export retains request, linked acknowledgement and promised response date without a hold claim',()=>{
 let correspondence=freshCorrespondence();const input={track:'service',recipient:'Newham Council Tax',event:{id:id(1),kind:'sent',stage:'stage-1',date:'2026-12-01',reference:'SYNTHETIC-SENT',note:'Exact resident request note',relatedId:'',promisedDate:''}};
 correspondence=appendComplaintEvent(correspondence,input,day);correspondence=appendComplaintEvent(correspondence,{...input,event:{...input.event,id:id(2),kind:'acknowledged',date:'2026-12-02',reference:'SYNTHETIC-ACK',note:'Exact acknowledgement note',relatedId:id(1),promisedDate:'2026-12-12'}},day);
 const text=pack({...base(),correspondence});for(const phrase of ['COMPLAINT / CHALLENGE HISTORY','Exact resident request note','Exact acknowledgement note',`Related earlier event: ${id(1)}`,'Promised response date recorded by resident: 2026-12-12','does not establish a statutory deadline or a recovery hold'])assert(text.includes(phrase));
});
test('recovery export labels requested and confirmed hold scopes separately and preserves both snapshots',()=>{
 let record=reviewMoveRecovery(updateMoveRecovery(freshMoveRecovery('newham'),{oldAddress:'Old synthetic property',moveOutDate:'2026-10-01'}),undefined,day);
 const details={recipient:'Newham Council Tax',scope:'Only synthetic disputed period',endDate:'2026-12-12',liabilityEndDate:'',relatedEventId:''};record=recordMoveRecoveryEvent(record,{id:id(1),kind:'hold-request',date:'2026-12-01',reference:'SYNTHETIC-REQUEST',note:'Asked for a pause',details},day);const requested=pack(moveRecoveryCase(record,null,'synthetic-case',day));assert.match(requested,/Recorded\/requested scope: Only synthetic disputed period/);assert.doesNotMatch(requested,/Confirmed hold scope/);
 record=recordMoveRecoveryEvent(record,{id:id(2),kind:'hold-confirmed',date:'2026-12-02',reference:'SYNTHETIC-WRITTEN',note:'Resident checked the written response',details},day);const confirmed=pack(moveRecoveryCase(record,null,'synthetic-case',day));assert.match(confirmed,/Confirmed hold scope: Only synthetic disputed period/);assert.match(confirmed,/Recorded\/requested scope: Only synthetic disputed period/);assert.match(confirmed,/SYNTHETIC-REQUEST/);assert.match(confirmed,/SYNTHETIC-WRITTEN/);
});
