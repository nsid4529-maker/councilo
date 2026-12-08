import test from 'node:test';
import assert from 'node:assert/strict';
import {freshRefund,refundCase} from '../dist/refund-model.js';
import {freshMoveRecovery,updateMoveRecovery,reviewMoveRecovery,recordMoveRecoveryEvent,moveRecoveryCase} from '../dist/move-recovery-model.js';
import {createMovingRecord,reviewMovingDetails,recordMovingOutcome,movingCaseUpdates} from '../dist/moving-model.js';
import {freshCorrespondence,recordCorrespondence,updateCorrespondenceFollowUp,correspondenceCase} from '../dist/correspondence-model.js';
import {freshState} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';
const day='2026-12-04',id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
function fixtures(council){
 const refund={...freshRefund(council),...(council==='southwark'?{routeKind:'standard'}:{}),accountReference:'SYNTHETIC',taxYear:'2026/2027',creditPence:1000,sourceKind:'bill',sourceReference:'Synthetic bill',sourceDate:'2026-11-01',requestedPence:1000,reviewedOn:'2026-11-02',sentOn:'2026-11-03',receivedOn:'2026-11-10',receivedPence:1000};
 let recovery=reviewMoveRecovery(updateMoveRecovery(freshMoveRecovery(council),{oldAddress:'Synthetic former property',moveOutDate:'2026-11-01'}),undefined,day);
 recovery=recordMoveRecoveryEvent(recovery,{id:id(1),kind:'resolution',details:{billReviewed:true,referralChecked:true},date:'2026-12-01',reference:'SYNTHETIC',note:'Resident checked actual outcome.'},day);
 let move=reviewMovingDetails(createMovingRecord({id:id(2),fromCouncil:council,toCouncil:council==='newham'?'southwark':'newham',details:{oldAddress:'Synthetic former',newAddress:'Synthetic next',moveOutDate:'2026-11-01',moveInDate:'2026-11-02'}}));
 move=recordMovingOutcome(move,'outgoing',{id:id(3),kind:'reported',recordedOn:'2026-11-01'},day);move=recordMovingOutcome(move,'outgoing',{id:id(4),kind:'acknowledged',recordedOn:'2026-11-02',reference:'SYNTHETIC'},day);
 const buildMove=existing=>{const state=freshState(false);if(existing)state.accounts[council].cases.push(existing);return movingCaseUpdates(move,state.accounts,COUNCILS,day).find(item=>item.case.id.endsWith(':outgoing')).case;};
 return [{name:'refund',original:refundCase(refund,null,'synthetic-refund',day),rebuild:item=>refundCase(refund,item,item.id,day)},{name:'recovery',original:moveRecoveryCase(recovery,null,'synthetic-recovery',day),rebuild:item=>moveRecoveryCase(recovery,item,item.id,day)},{name:'moving',original:buildMove(),rebuild:buildMove}];
}
function reopen(item,plan){
 const reply=recordCorrespondence(freshCorrespondence(),{id:id(9),receivedOn:'2026-12-02',channel:'post',text:'A later synthetic reply needs checking.',reference:'SYNTHETIC-REPLY',documentId:'',outgoingDraft:''},day);
 return correspondenceCase(updateCorrespondenceFollowUp(reply,plan),item,{reopen:true});
}

test('both councils preserve explicit reply follow-up when completed moving, refund or recovery workflow is saved again',()=>{
 for(const council of ['newham','southwark'])for(const fixture of fixtures(council))for(const plan of [{nextAction:'Check a discrepancy',checkDate:'2026-12-10'},{nextAction:'Check a discrepancy',checkDate:''},{nextAction:'',checkDate:'2026-12-10'}]){
  assert.equal(fixture.original.status,'Done',fixture.name);
  const opened=reopen(fixture.original,plan),before=structuredClone(opened),resaved=fixture.rebuild(opened);
  assert.equal(resaved.status,'Needs you',`${council}/${fixture.name}`);assert.deepEqual(resaved.correspondence,opened.correspondence);assert.deepEqual(resaved.logs,opened.logs);assert.deepEqual(opened,before);
  for(const key of ['refund','moveRecovery'])if(opened[key])assert.deepEqual(resaved[key],opened[key]);
 }
});

test('clearing the reply plan explicitly allows completed workflow to close; earlier reply history stays intact',()=>{
 for(const fixture of fixtures('newham')){
  const opened=reopen(fixture.original,{nextAction:'Check a discrepancy',checkDate:'2026-12-10'}),cleared=correspondenceCase(updateCorrespondenceFollowUp(opened.correspondence,{nextAction:'',checkDate:''}),opened);
  assert.equal(cleared.status,'Needs you','Clearing a note is not automatic completion.');
  const resaved=fixture.rebuild(cleared);assert.equal(resaved.status,'Done',fixture.name);assert.deepEqual(resaved.correspondence.entries,opened.correspondence.entries);assert.deepEqual(resaved.logs,opened.logs);
 }
});

test('explicit generic completion remains respected and unrelated workflow completion is unchanged',()=>{
 for(const fixture of fixtures('southwark')){
  const opened=reopen(fixture.original,{nextAction:'Retained historical note',checkDate:'2026-12-10'}),explicitlyDone={...opened,status:'Done'};
  assert.equal(fixture.rebuild(explicitlyDone).status,'Done',fixture.name);
  const noReply={...fixture.original,status:'Needs you'};assert.equal(fixture.rebuild(noReply).status,'Done',fixture.name);
  const whitespace=reopen(fixture.original,{nextAction:'   ',checkDate:''});assert.equal(fixture.rebuild(whitespace).status,'Done',fixture.name);
 }
});
