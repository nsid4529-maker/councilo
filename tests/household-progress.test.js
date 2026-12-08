import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../dist/household-progress.js';
import {COUNCILS} from '../dist/councils.js';
const day='2026-12-04',uuid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const event=(kind,n,date='2026-12-02',relatedId='',note='Synthetic actual event')=>({id:uuid(n),kind,date,reference:'SYNTHETIC-'+n,note,relatedId});
for(const council of ['newham','southwark']){
 test(`${council}: CTR request, unanswered check, reply and personal date stay distinct without invented deadlines or completion`,()=>{
  let value=m.freshHouseholdProgress(council);assert.equal(value.decisionDate,'');assert(m.isValidHouseholdProgress(value));assert.throws(()=>m.appendHouseholdProgressEvent(value,event('no-reply',1)),/related request/);
  value=m.appendHouseholdProgressEvent(value,event('review-request',1),day);value=m.appendHouseholdProgressEvent(value,event('no-reply',2,'2026-12-03',uuid(1)),day);
  value=m.updateHouseholdProgress(value,{checkDate:'2026-12-10'});let item=m.householdProgressCase(value,null,'case',{guidance:COUNCILS[council].householdProgressGuidance.ctr});assert.equal(item.status,'Needs you');assert.equal(item.deadline,'');assert.equal(item.due,'2026-12-10');assert.match(item.notes,/Unknown/);
  value=m.appendHouseholdProgressEvent(value,event('council-reply',3,'2026-12-04',uuid(1)),day);assert.equal(m.householdProgressCanComplete(value),false);assert.throws(()=>m.appendHouseholdProgressEvent(value,event('no-reply',4,'2026-12-04',uuid(1)),day));
 });
 test(`${council}: maintenance confirmation needs actual bill check and explicit completion, with history immutable`,()=>{
  let value=m.updateHouseholdProgress(m.freshHouseholdProgress(council,'discount-maintenance'),{action:'cancel',discountKind:'student',awardStatus:'on-bill',notes:'Synthetic course ended; no student evidence stored.'});
  value=m.appendHouseholdProgressEvent(value,event('report',1),day);const original=structuredClone(value);
  assert.throws(()=>m.updateHouseholdProgress(value,{discountKind:'single'}));assert.equal(m.validHouseholdProgressUpdate(value,undefined),false);
  value=m.appendHouseholdProgressEvent(value,event('acknowledgement',2,'2026-12-03',uuid(1)),day);assert.equal(m.householdProgressCanComplete(value),false);
  assert.throws(()=>m.appendHouseholdProgressEvent(value,event('completed',3,'2026-12-04',uuid(1)),day));
  value=m.appendHouseholdProgressEvent(value,event('bill-checked',3),day);value=m.appendHouseholdProgressEvent(value,event('completed',4,'2026-12-04',uuid(3),'I checked the actual revised bill and this follow-up is complete.'),day);
  assert(m.householdProgressCanComplete(value));assert.deepEqual(value.events[0],original.events[0]);const tampered=structuredClone(value);tampered.events[0].date='2026-12-01';assert.equal(m.validHouseholdProgressUpdate(value,tampered),false);
 });
}
test('strict schema rejects unknown councils, fields, invalid days, duplicated IDs and mismatched event types',()=>{
 const base=m.freshHouseholdProgress('newham');for(const patch of [{councilId:'lambeth'},{decisionDate:'2026-02-30'},{notes:22},{income:0},{action:'cancel'},{discountKind:'single'},{events:[event('report',1)]}])assert.equal(m.isValidHouseholdProgress({...base,...patch}),false);
 const a=m.appendHouseholdProgressEvent(base,event('review-request',1),day);assert.equal(m.isValidHouseholdProgress({...a,events:[...a.events,...a.events]}),false);assert.throws(()=>m.appendHouseholdProgressEvent(a,event('council-reply',2,'2026-12-01',uuid(1)),day));assert.throws(()=>m.appendHouseholdProgressEvent(a,event('decision',3,'2026-12-05'),day));assert.throws(()=>m.appendHouseholdProgressEvent(base,event('tribunal-submitted',1),day));
 assert.equal(m.validHouseholdProgressUpdate(undefined,undefined),true);assert.equal(m.validHouseholdProgressUpdate(base,undefined),true);assert.equal(m.validHouseholdProgressUpdate(undefined,a),true);
});
test('unknown or absent award cannot become cancellation; distinct preparation actions preserve their meaning',()=>{
 const base=m.freshHouseholdProgress('southwark','discount-maintenance');assert.throws(()=>m.updateHouseholdProgress(base,{action:'cancel'}));assert.throws(()=>m.updateHouseholdProgress(base,{action:'cancel',discountKind:'single',awardStatus:'not-on-bill'}));
 for(const action of ['new','review','renew','missing-award']){const value=m.updateHouseholdProgress(base,{action,discountKind:'foster'}),item=m.householdProgressCase(value,null,action);assert.match(item.title,new RegExp(m.HOUSEHOLD_PROGRESS_ACTIONS[action]));assert.equal(item.status,'Needs you');assert.equal(value.events.length,0);}
});
test('actual deadline and past event dates preserved, previous logs/replies survive, duplicate builder save adds no logs',()=>{
 let value=m.updateHouseholdProgress(m.freshHouseholdProgress('newham'),{noticeDeadline:'2026-12-09',checkDate:'2026-12-07'});value=m.appendHouseholdProgressEvent(value,event('review-request',1,'2026-11-20'),day);
 const item=m.householdProgressCase(value,null,'case');assert.equal(item.due,'2026-12-09');assert.equal(item.logs[0].date,'2026-11-20');item.logs.unshift({date:'2026-11-18',text:'Original unrelated note'});item.correspondence={version:1,nextAction:'Check council reply',checkDate:'2026-12-08',entries:[]};
 const again=m.householdProgressCase(value,item,'case');assert.deepEqual(again.logs,item.logs);assert.deepEqual(again.correspondence,item.correspondence);assert.equal(again.deadline,item.deadline);assert.equal(again.checkDate,'2026-12-07');
});
test('completed progress cannot hide an explicitly reopened correspondence follow-up',()=>{
 let v=m.freshHouseholdProgress('newham','discount-maintenance');v=m.appendHouseholdProgressEvent(v,event('bill-checked',1),day);v=m.appendHouseholdProgressEvent(v,event('completed',2,'2026-12-04',uuid(1),'Actual bill checked, task complete'),day);
 const item=m.householdProgressCase(v,null,'case');assert.equal(item.status,'Done');item.status='Needs you';item.correspondence={nextAction:'Review later reply',checkDate:'2026-12-08',entries:[]};assert.equal(m.householdProgressCase(v,item,'case').status,'Needs you');assert.throws(()=>m.updateHouseholdProgress(v,{checkDate:'2026-12-09'}));
});
test('specialist maintenance sources isolate NFI, foster renewal, care-leaver automatic award and bereavement',()=>{
 const n=COUNCILS.newham.householdProgressGuidance.maintenance,s=COUNCILS.southwark.householdProgressGuidance.maintenance;
 assert.equal(n.specialists.single,undefined);assert.match(s.specialists.single.url,/COUNCILTAXSPDREVIEW/);assert.match(s.renewalNote,/annual reapplication/);assert.match(s.renewalNote,/annual automatic/);assert.match(s.specialistNotes.bereavement,/different reports/);assert.match(s.cancellationNote,/21 days/);assert.match(s.cancellationNote,/does not calculate/);assert.match(COUNCILS.southwark.householdProgressGuidance.ctr.conflicts[0].summary,/Housing Benefit/);
});
test('explicit reopening preserves completion history, accepts new follow-up, and requires a fresh bill check before completing again',()=>{
 let value=m.freshHouseholdProgress('newham','discount-maintenance');value=m.appendHouseholdProgressEvent(value,event('bill-checked',1),day);value=m.appendHouseholdProgressEvent(value,event('completed',2,'2026-12-03',uuid(1)),day);const item=m.householdProgressCase(value,null,'case'),history=structuredClone(value.events);
 value=m.appendHouseholdProgressEvent(value,event('reopened',3,'2026-12-04',uuid(2),'A new reply needs checking'),day);value=m.updateHouseholdProgress(value,{checkDate:'2026-12-10'});assert.equal(m.householdProgressCanComplete(value),false);assert.throws(()=>m.householdProgressCase(value,item,'case'),/Reopen/);const updated=m.householdProgressCase(value,item,'case',{reopen:true});assert.equal(updated.status,'Needs you');assert.deepEqual(updated.householdProgress.events.slice(0,2),history);assert.deepEqual(updated.logs.slice(0,item.logs.length),item.logs);
 value=m.updateHouseholdProgress(value,{checkDate:''});assert.throws(()=>m.appendHouseholdProgressEvent(value,event('completed',4,'2026-12-04',uuid(1)),day));value=m.appendHouseholdProgressEvent(value,event('bill-checked',4,'2026-12-04'),day);value=m.appendHouseholdProgressEvent(value,event('completed',5,'2026-12-04',uuid(4)),day);assert(m.householdProgressCanComplete(value));
});
test('Southwark household readiness uses its 28-day source window independently of 7-day moving rules and never calculates a deadline',()=>{
 const guide=COUNCILS.southwark.householdProgressGuidance.maintenance.householdReporting;
 assert.equal(guide.earliestDaysBefore,28);assert.equal(COUNCILS.southwark.verifiedRules.moveEarliestDaysBefore,7);
 const base={...m.freshHouseholdProgress('southwark','discount-maintenance'),action:'household-change',householdStaying:true};
 for(const date of ['2026-11-20','2026-12-14','2027-01-01'])assert.equal(m.householdReportingReadiness({...base,changeDate:date},guide,day).canOpenForm,true);
 assert.equal(m.householdReportingReadiness({...base,changeDate:'2027-01-02'},guide,day).state,'too-early');assert.equal(m.householdReportingReadiness(base,guide,day).state,'unknown-date');assert.equal(m.householdReportingReadiness({...base,changeDate:day,householdStaying:false},guide,day).state,'confirm-residence');assert.equal(m.householdReportingReadiness({...base,changeDate:day},guide,'2027-01-04').state,'needs-review');assert.equal(m.householdReportingReadiness({...base,councilId:'newham',changeDate:day},undefined,day).state,'manual');
 const item=m.householdProgressCase({...base,changeDate:'2026-12-14'},null,'case');assert.equal(item.deadline,'');assert.equal(item.householdProgress.changeDate,'2026-12-14');assert.equal(item.due,'');
});

test('optional course dates preserve legacy records, validate strictly and project only a personal recheck for both councils',()=>{
 for(const council of ['newham','southwark']){
  const old=m.freshHouseholdProgress(council,'discount-maintenance');assert(!Object.hasOwn(old,'courseEndDate'));assert(m.isValidHouseholdProgress(old));
  const value=m.updateHouseholdProgress(old,{action:'course-recheck',discountKind:'student',courseEndDate:'2027-06-30',checkDate:'2027-06-30',noticeDeadline:'2027-06-10'}),item=m.householdProgressCase(value,null,'course-case');
  assert.equal(item.checkDate,'2027-06-30');assert.equal(item.deadline,'2027-06-10');assert.equal(item.due,'2027-06-10');assert.equal(item.status,'Needs you');assert.equal(item.householdProgress.events.length,0);assert.match(item.notes,/does not decide liability/);
  assert.equal(m.studentCourseRecheckDate('2027-06-30',day),'2027-06-30');assert.equal(m.studentCourseRecheckDate('2026-06-30',day),day);assert.equal(m.studentCourseRecheckDate('',day),'');
  for(const bad of [null,42,'2027-02-30','tomorrow'])assert.equal(m.isValidHouseholdProgress({...value,courseEndDate:bad}),false);
  assert.equal(m.isValidHouseholdProgress({...value,discountKind:'single'}),false);assert.equal(m.isValidHouseholdProgress({...m.freshHouseholdProgress(council),courseEndDate:'2027-06-30'}),false);
 }
});
test('course date may be corrected before any event but actual history keeps the original date immutable',()=>{
 let value=m.updateHouseholdProgress(m.freshHouseholdProgress('newham','discount-maintenance'),{action:'course-recheck',discountKind:'student',courseEndDate:'2026-06-30'});
 value=m.updateHouseholdProgress(value,{courseEndDate:'2026-07-01'});value=m.appendHouseholdProgressEvent(value,event('report',901),day);const original=structuredClone(value);
 assert.throws(()=>m.updateHouseholdProgress(value,{courseEndDate:'2026-08-01'}));const removed=structuredClone(value);delete removed.courseEndDate;assert.equal(m.validHouseholdProgressUpdate(value,removed),false);assert.deepEqual(value,original);
 assert(m.validHouseholdProgressUpdate(value,{...value,checkDate:'2026-12-10'}));
});

test('coercible enum values cannot bypass student-only course checks or poison stored progress',()=>{
 const old=m.freshHouseholdProgress('newham','discount-maintenance');
 for(const [field,valid] of [['kind','discount-maintenance'],['action','course-recheck'],['discountKind','student']]){
  for(const invalid of [[valid],{toString:()=>valid},null,1])assert.equal(m.isValidHouseholdProgress({...old,[field]:invalid}),false);
 }
 assert.throws(()=>m.freshHouseholdProgress('newham',['discount-maintenance']));
 const course=m.updateHouseholdProgress(old,{action:'course-recheck',discountKind:'student',courseEndDate:'2027-06-30'});
 assert.equal(m.isValidHouseholdProgress({...course,action:['course-recheck'],discountKind:'single'}),false);
 assert.equal(m.isValidHouseholdProgress({...course,events:[event(['report'],992)]}),false);
});
