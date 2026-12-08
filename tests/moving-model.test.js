import test from 'node:test';
import assert from 'node:assert/strict';
import {createMovingRecord,updateMovingDetails,reviewMovingDetails,recordMovingOutcome,movingCaseUpdates,movingLegState,isValidMovingRecord,isValidMovingTransition,isValidMovingWorkspace,enableMovingBenefits,movingReportTracks} from '../dist/moving-model.js';
import {freshState,isValidState} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';
const id='b2d223c4-bb24-4783-96d8-212a84204129';
const eid=n=>`c2d223c4-bb24-4783-96d8-212a8420412${n}`;
const details={oldAddress:'1 Synthetic Street',newAddress:'2 Example Road',moveOutDate:'2026-11-20',moveInDate:'2026-11-22',oldTenancyEndDate:'2026-11-30',newTenancyStartDate:'2026-11-18'};
const draft=(fromCouncil='newham',toCouncil='southwark')=>createMovingRecord({id,fromCouncil,toCouncil,details});
const reported=(record=draft(),side='outgoing')=>recordMovingOutcome(reviewMovingDetails(record),side,{id:eid(1),kind:'reported',recordedOn:'2026-12-01',reference:'SYNTHETIC',note:''},'2026-12-04');
function apply(record,state=freshState(false)){state.moves=[record];for(const {councilId,case:item} of movingCaseUpdates(record,state.accounts,COUNCILS,'2026-12-04')){const at=state.accounts[councilId].cases.findIndex(old=>old.id===item.id);if(at<0)state.accounts[councilId].cases.push(item);else state.accounts[councilId].cases[at]=item;}return state;}

test('one resumable questionnaire makes independent linked tasks in either direction and within borough',()=>{
 for(const [from,to] of [['newham','southwark'],['southwark','newham'],['newham','newham']]){const record=draft(from,to),state=apply(record);assert(isValidState(state));assert(isValidMovingWorkspace(JSON.parse(JSON.stringify(state.moves)),state.accounts));assert(state.accounts[from].cases.some(item=>item.id===`move:${id}:outgoing`));assert(state.accounts[to].cases.some(item=>item.id===`move:${id}:incoming`));assert.equal(record.details.oldTenancyEndDate,'2026-11-30');assert.equal(record.details.moveOutDate,'2026-11-20');}
});
test('initial explicit review is accepted only with complete addresses and move dates, never initial reported history',()=>{
 const record=reviewMovingDetails(draft());assert(isValidMovingTransition(null,record));assert(!isValidMovingTransition(null,reported()));record.details.oldAddress='';assert(!isValidMovingRecord(record));assert.throws(()=>reviewMovingDetails(createMovingRecord({id,fromCouncil:'newham',toCouncil:'southwark'})),/both addresses/);
});
test('a recorded report and acknowledgement on one side never complete the other council',()=>{
 const report=reported(),ack=recordMovingOutcome(report,'outgoing',{id:eid(2),kind:'acknowledged',recordedOn:'2026-12-02',reference:'SYNTHETIC ACK',note:''},'2026-12-04');
 const state=apply(ack);assert.equal(state.accounts.newham.cases.find(item=>item.id.endsWith(':outgoing')).status,'Done');assert.equal(state.accounts.southwark.cases.find(item=>item.id.endsWith(':incoming')).status,'Needs you');assert.equal(ack.legs.incoming.entries.length,0);assert.equal(ack.followUps.finalBillReceived,false);
});
test('editing dates after report keeps original history and creates visible correction work',()=>{
 const original=reported(),changed=updateMovingDetails(original,{...original.details,moveOutDate:'2026-11-21'});assert.equal(changed.revision,2);assert.equal(changed.reviewed,false);assert.deepEqual(changed.legs.outgoing.entries,original.legs.outgoing.entries);assert(movingLegState(changed,'outgoing',COUNCILS).correctionRequired);assert(apply(changed).accounts.newham.cases.some(item=>item.id.endsWith(':correction-outgoing')&&item.status==='Needs you'));assert.throws(()=>recordMovingOutcome(changed,'outgoing',{id:eid(2),kind:'correction-reported',recordedOn:'2026-12-03'}),/Review/);
 const reviewed=reviewMovingDetails(changed),corrected=recordMovingOutcome(reviewed,'outgoing',{id:eid(2),kind:'correction-reported',recordedOn:'2026-12-03',note:'Updated move-out date'},'2026-12-04');assert(!movingLegState(corrected,'outgoing',COUNCILS).correctionRequired);assert.equal(corrected.legs.outgoing.entries[0].details.moveOutDate,'2026-11-20');assert.equal(movingLegState(corrected,'outgoing',COUNCILS).acknowledged,false);
});
test('acknowledgement of an earlier report cannot silently clear a newer correction',()=>{
 const changed=updateMovingDetails(reported(),{...draft().details,newAddress:'3 Corrected Synthetic Road'});const ack=recordMovingOutcome(changed,'outgoing',{id:eid(2),kind:'acknowledged',recordedOn:'2026-12-02',note:'Acknowledged the first report'},'2026-12-04');assert(movingLegState(ack,'outgoing',COUNCILS).correctionRequired);assert.equal(ack.legs.outgoing.entries.at(-1).detailsRevision,1);
});
test('history is immutable, cannot be deleted, backdated before preceding outcome, or fabricated by changing revision',()=>{
 const record=reported(),mutated=structuredClone(record);mutated.legs.outgoing.entries[0].reference='changed';assert(!isValidMovingTransition(record,mutated));mutated.legs.outgoing.entries=[];assert(!isValidMovingTransition(record,mutated));assert.throws(()=>recordMovingOutcome(record,'outgoing',{id:eid(2),kind:'acknowledged',recordedOn:'2026-11-30',note:'Impossible earlier acknowledgement'},'2026-12-04'));const changed=structuredClone(record);changed.details.moveOutDate='2026-11-21';assert(!isValidMovingTransition(record,changed));
});
test('malformed moves and entries fail validation without exceptions; main tasks cannot be missing or orphaned',()=>{
 const state=apply(draft());for(const invalid of [null,{},[null]])assert.equal(isValidMovingWorkspace(invalid,state.accounts),false);const record=draft();record.legs.outgoing.entries=[null];assert.equal(isValidMovingRecord(record),false);state.accounts.newham.cases=state.accounts.newham.cases.filter(item=>!item.id.endsWith(':outgoing'));assert(!isValidMovingWorkspace(state.moves,state.accounts));assert(!isValidMovingWorkspace([],apply(draft()).accounts));
});
test('Southwark waiting and published reporting dates are separate from chosen check date',()=>{
 const record=draft('southwark','newham');record.details.moveOutDate='2027-01-10';record.legs.outgoing.checkDate='2027-01-04';const leg=movingLegState(record,'outgoing',COUNCILS,'2026-12-04');assert.equal(leg.available,'2027-01-03');assert.equal(leg.deadline,'2027-01-31');assert.equal(leg.waiting,true);const item=apply(record).accounts.southwark.cases.find(item=>item.id.endsWith(':outgoing'));assert.equal(item.due,'2027-01-04');assert.equal(item.dateKind,'check');assert.equal(item.urgent,false);
});
test('generated updates preserve resident notes, logs, urgency and unknown fields; overflow fails without truncating',()=>{
 const record=draft(),state=apply(record),item=state.accounts.newham.cases.find(item=>item.id.endsWith(':outgoing'));item.notes+='\nResident note retained.';item.logs=[{date:'2026-12-01',text:'Synthetic contact'}];item.urgent=true;item.deadline='2026-12-12';const updated=movingCaseUpdates(record,state.accounts,COUNCILS).find(value=>value.case.id===item.id).case;assert.match(updated.notes,/Resident note retained/);assert.deepEqual(updated.logs,item.logs);assert.equal(updated.urgent,true);assert.equal(updated.deadline,item.deadline);item.notes='x'.repeat(4000);const before=item.notes;assert.throws(()=>movingCaseUpdates(record,state.accounts,COUNCILS),/nothing has been truncated/);assert.equal(item.notes,before);
});
test('follow-ups distinguish received bills, email request and refund review; no amount or refund result is inferred',()=>{
 const record=draft();record.followUps={finalBillReceived:true,firstBillReceived:false,emailBilling:'requested',refundReview:'check-needed',notes:'Synthetic credit review needed'};const state=apply(record);assert.equal(state.accounts.newham.cases.find(item=>item.id.endsWith(':final-bill')).status,'Done');assert.equal(state.accounts.newham.cases.find(item=>item.id.endsWith(':refund-review')).status,'Needs you');assert.equal(state.accounts.southwark.cases.find(item=>item.id.endsWith(':ebilling')).status,'Awaiting council');assert.equal(state.accounts.southwark.payments.length,0);
});

test('cross-borough reference corrections belong to their own side; within-borough checks retain both',()=>{
 for(const [from,to] of [['newham','southwark'],['southwark','newham'],['newham','newham'],['southwark','southwark']]){
  let source=draft(from,to);source.details.oldAccountReference='SYNTHETIC-OLD';source.details.newAccountReference='';source=reported(source);source=recordMovingOutcome(source,'incoming',{id:eid(2),kind:'reported',recordedOn:'2026-12-02',note:'Synthetic incoming report'},'2026-12-04');const history=structuredClone(source.legs);
  const newReference=updateMovingDetails(source,{...source.details,newAccountReference:'SYNTHETIC-NEW'});assert.equal(movingLegState(newReference,'outgoing',COUNCILS).correctionRequired,from===to);assert.equal(movingLegState(newReference,'incoming',COUNCILS).correctionRequired,true);
  const oldReference=updateMovingDetails(source,{...source.details,oldAccountReference:'SYNTHETIC-CORRECTED-OLD'});assert.equal(movingLegState(oldReference,'outgoing',COUNCILS).correctionRequired,true);assert.equal(movingLegState(oldReference,'incoming',COUNCILS).correctionRequired,from===to);
  assert.equal(movingLegState(newReference,'outgoing',COUNCILS).councilId,from);assert.equal(movingLegState(newReference,'incoming',COUNCILS).councilId,to);assert.equal(newReference.revision,source.revision+1);assert.equal(newReference.reviewed,false);assert.deepEqual(newReference.legs,history);
  const changedDate=updateMovingDetails(source,{...source.details,moveInDate:'2026-11-23'});assert.equal(movingLegState(changedDate,'outgoing',COUNCILS).correctionRequired,true);assert.equal(movingLegState(changedDate,'incoming',COUNCILS).correctionRequired,true);
 }
});
test('legacy absent and empty own references mean unknown without rewriting historical details',()=>{
 let source=draft();delete source.details.oldAccountReference;delete source.details.newAccountReference;source=reported(source);source=recordMovingOutcome(source,'incoming',{id:eid(2),kind:'reported',recordedOn:'2026-12-02',note:'Synthetic incoming report'},'2026-12-04');const history=structuredClone(source.legs);
 const empty=updateMovingDetails(source,{...source.details,oldAccountReference:'',newAccountReference:''});assert.equal(movingLegState(empty,'outgoing',COUNCILS).correctionRequired,false);assert.equal(movingLegState(empty,'incoming',COUNCILS).correctionRequired,false);assert.deepEqual(empty.legs,history);assert.equal(Object.hasOwn(empty.legs.outgoing.entries[0].details,'oldAccountReference'),false);
 const own=updateMovingDetails(source,{...source.details,oldAccountReference:'SYNTHETIC-OLD'});assert.equal(movingLegState(own,'outgoing',COUNCILS).correctionRequired,true);assert.equal(movingLegState(own,'incoming',COUNCILS).correctionRequired,false);
});

test('a repeated cross-borough report after only the other account reference changed is not forced into a correction',()=>{
 const source=reported(),changed=reviewMovingDetails(updateMovingDetails(source,{...source.details,newAccountReference:'SYNTHETIC-NEW'}));const repeated=recordMovingOutcome(changed,'outgoing',{id:eid(2),kind:'reported',recordedOn:'2026-12-03',note:'Resident recorded another report'},'2026-12-04');assert(isValidMovingTransition(changed,repeated));assert.equal(repeated.legs.outgoing.entries[0].details.newAccountReference,'');assert.equal(repeated.legs.outgoing.entries[1].details.newAccountReference,'SYNTHETIC-NEW');
 const own=reviewMovingDetails(updateMovingDetails(source,{...source.details,oldAccountReference:'SYNTHETIC-OLD'}));assert.throws(()=>recordMovingOutcome(own,'outgoing',{id:eid(2),kind:'reported',recordedOn:'2026-12-03'},'2026-12-04'));const within=reported(draft('newham','newham')),withinChanged=reviewMovingDetails(updateMovingDetails(within,{...within.details,newAccountReference:'SYNTHETIC-NEW'}));assert.throws(()=>recordMovingOutcome(withinChanged,'outgoing',{id:eid(2),kind:'reported',recordedOn:'2026-12-03'},'2026-12-04'));
});

test('optional Benefits reporting stays separate from both Council Tax legs and requires its Newham linked case',()=>{
 for(const [from,to] of [['newham','southwark'],['southwark','newham'],['newham','newham']]){let value=enableMovingBenefits(reviewMovingDetails(draft(from,to)));assert(isValidMovingTransition(reviewMovingDetails(draft(from,to)),value));assert.equal(value.followUps.benefits.entries.length,0);
 value=recordMovingOutcome(value,'incoming',{id:eid(1),kind:'reported',recordedOn:'2026-12-01'},'2026-12-04');value=recordMovingOutcome(value,'incoming',{id:eid(2),kind:'acknowledged',recordedOn:'2026-12-02',reference:'COUNCIL-TAX'},'2026-12-04');let state=apply(value);assert.equal(state.accounts.newham.cases.find(c=>c.id.endsWith(':benefits')).status,'Needs you');assert(isValidMovingWorkspace(state.moves,state.accounts));
 value=recordMovingOutcome(value,'benefits',{id:eid(3),kind:'reported',recordedOn:'2026-12-02',reference:''},'2026-12-04');value=recordMovingOutcome(value,'benefits',{id:eid(4),kind:'acknowledged',recordedOn:'2026-12-03',note:'Separate Benefits acknowledgement'},'2026-12-04');state=apply(value,state);const item=state.accounts.newham.cases.find(c=>c.id.endsWith(':benefits'));assert.equal(item.status,'Done');assert.match(item.notes,/not a benefit award/);assert.equal(value.legs.outgoing.entries.length,0);assert.equal(movingReportTracks(value).benefits.entries.length,2);state.accounts.newham.cases=state.accounts.newham.cases.filter(c=>c!==item);assert.equal(isValidMovingWorkspace(state.moves,state.accounts),false);
 }
 assert.throws(()=>enableMovingBenefits(draft('southwark','southwark')),/Newham/);
});
test('Benefits changes preserve snapshots, require correction and never erase recorded history',()=>{
 const before=enableMovingBenefits(reviewMovingDetails(draft())),report=recordMovingOutcome(before,'benefits',{id:eid(1),kind:'reported',recordedOn:'2026-12-01'},'2026-12-04');assert.equal(isValidMovingTransition(null,report),false);const edited=updateMovingDetails(report,{...report.details,oldTenancyEndDate:'2026-12-01'});assert.equal(edited.followUps.benefits.entries[0].details.oldTenancyEndDate,'2026-11-30');assert.equal(apply(edited).accounts.newham.cases.find(c=>c.id.endsWith(':benefits')).status,'Needs you');assert.throws(()=>recordMovingOutcome(reviewMovingDetails(edited),'benefits',{id:eid(2),kind:'reported',recordedOn:'2026-12-02'},'2026-12-04'));
 const corrected=recordMovingOutcome(reviewMovingDetails(edited),'benefits',{id:eid(2),kind:'correction-reported',recordedOn:'2026-12-02'},'2026-12-04');assert.equal(corrected.followUps.benefits.entries.length,2);const deleted=structuredClone(report);delete deleted.followUps.benefits;assert.equal(isValidMovingTransition(report,deleted),false);const rewritten=structuredClone(report);rewritten.followUps.benefits.entries[0].note='Changed';assert.equal(isValidMovingTransition(report,rewritten),false);assert.throws(()=>recordMovingOutcome(before,'benefits',{id:eid(2),kind:'acknowledged',recordedOn:'2026-12-02',reference:'Not a report'},'2026-12-04'));
});
