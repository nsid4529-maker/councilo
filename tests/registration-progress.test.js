import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../dist/registration-progress.js';
const day='2026-12-04',id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
const prepared=(council='newham')=>m.updateRegistrationProgress(m.freshRegistrationProgress(council),{address:'1 Synthetic Road',postcode:'E1 1AA',moveDate:'2026-11-01'});
const add=(record,kind,n,extra={})=>m.appendRegistrationEvent(record,{id:id(n),kind,date:'2026-12-01',reference:'',note:'',...extra},day);
test('both councils allow unknown account and dates with no invented registration or response deadline',()=>{
 for(const council of ['newham','southwark']){const v=m.freshRegistrationProgress(council);assert(m.isValidRegistrationProgress(v));assert.equal(v.moveDate,'');assert.equal(v.checkDate,'');assert.deepEqual(v.events,[]);assert.match(m.registrationChaseDraft(v),/do not have a confirmed registration date/);assert.match(m.registrationChaseDraft(v),/not assuming an account has been created/);assert.equal(m.registrationProgressCase(v,null,id(1)).status,'Needs you');}
});
test('chase reuses actual registration provenance and post check without inferring council acceptance',()=>{
 let value=add(prepared(),'registered',1,{reference:'SYNTHETIC-REG',note:'Saved my registration receipt'});value=add(value,'post-checked',2,{date:'2026-12-02',note:'No bill in post'});const draft=m.registrationChaseDraft(value);assert.match(draft,/registration was on 2026-12-01, reference SYNTHETIC-REG/);assert.match(draft,/checked for my bill or bill notification on 2026-12-02/);assert.match(draft,/No bill in post/);assert.match(draft,/No documents are attached/);
 value=m.updateRegistrationProgress(value,{draft});const chased=add(value,'chased',3,{date:'2026-12-03'});assert.equal(chased.events.at(-1).snapshot.draft,draft);assert.equal(m.registrationProgressCase(chased,null,id(8)).status,'Awaiting council');
 const reply=add(chased,'reply',4,{date:day,reference:'SYNTHETIC-ACK'});assert.equal(m.registrationProgressCanFinish(reply),false);assert.equal(m.registrationProgressCase(reply,null,id(8)).status,'Needs you');
});
test('only explicit received reference completes tracking; changing property facts or a follow-up keeps it open',()=>{
 const ref=add(prepared(),'reference-received',1,{reference:'SYNTHETIC-ACCOUNT'});assert(m.registrationProgressCanFinish(ref));assert.equal(m.registrationProgressCase(ref,null,id(9)).status,'Done');
 const changed=m.updateRegistrationProgress(ref,{address:'2 Synthetic Road'});assert.equal(m.registrationProgressCanFinish(changed),false);assert.equal(m.registrationProgressCase(changed,null,id(9)).status,'Needs you');assert.equal(changed.events[0].snapshot.address,'1 Synthetic Road');
 assert.equal(m.registrationProgressCase({...ref,checkDate:'2026-12-10'},null,id(9)).status,'Needs you');const urgent={id:id(9),type:'registration',title:'Urgent case',status:'Needs you',urgent:true,deadline:'2026-12-07',notes:'Keep notice',logs:[]};assert.equal(m.registrationProgressCase(ref,urgent,id(9)).status,'Needs you');assert.throws(()=>add(prepared(),'reference-received',1));
});
test('changed property is labelled as different from prior registration, without rewriting original snapshots',()=>{
 const original=add(prepared(),'registered',1,{reference:'EARLIER-REG'}),updated=m.updateRegistrationProgress(original,{address:'Different synthetic property',moveDate:'2026-11-15'}),draft=m.registrationChaseDraft(updated);assert.match(draft,/earlier details differ/);assert.match(draft,/1 Synthetic Road/);assert.match(draft,/Different synthetic property/);assert.deepEqual(updated.events,original.events);assert.equal(m.registrationProgressCase(updated,null,id(9)).status,'Needs you');
});
test('case builder preserves original notes, deadlines, hearing, draft and prior logs; actual history is appended once',()=>{
 const old={id:id(9),type:'registration',title:'Keep this title',status:'Awaiting council',urgent:true,due:'2026-12-07',dateKind:'notice',deadline:'2026-12-07',hearingDate:'2026-12-09',notes:'n'.repeat(4000),logs:[{date:'2026-11-01',text:'Original note'}],issue:{draft:'Original other draft'}},value=add(prepared(),'registered',1),next=m.registrationProgressCase(value,old,old.id);assert.equal(next.notes,old.notes);assert.deepEqual(next.issue,old.issue);assert.equal(next.due,old.deadline);assert.equal(next.hearingDate,old.hearingDate);assert.deepEqual(next.logs[0],old.logs[0]);assert.equal(next.logs.length,2);assert.equal(m.registrationProgressCase(value,next,next.id).logs.length,2);
});
test('history cannot be deleted, rewritten, moved to another council or appended with false current snapshots',()=>{
 const original=add(prepared(),'registered',1);for(const mutate of [n=>n.events.pop(),n=>n.events[0].reference='Changed',n=>n.councilId='southwark']){const next=structuredClone(original);mutate(next);assert.equal(m.validRegistrationProgressUpdate(original,next),false);}assert.equal(m.validRegistrationProgressUpdate(original,undefined),false);
 const next=add(original,'post-checked',2);next.events[1].snapshot.address='Wrong';assert.equal(m.validRegistrationProgressUpdate(original,next),false);const restored=JSON.parse(JSON.stringify(original));assert(m.validRegistrationProgressUpdate(original,restored));
});
test('strict fields, enum coercion, real dates, unknown references and credential extras fail closed',()=>{
 for(const patch of [{councilId:'other'},{moveDate:'2026-02-30'},{postcode:'A\nB'},{password:'secret'},{events:[null]}])assert.equal(m.isValidRegistrationProgress({...prepared(),...patch}),false);
 for(const input of [{kind:['registered']},{date:'2026-02-30'},{date:'2026-12-05'},{reference:'A\nB'},{kind:'reply'},{kind:'chased'}])assert.throws(()=>add(prepared(),input.kind||'registered',1,input));
 const reported=add(prepared(),'registered',1);assert.throws(()=>add(reported,'post-checked',1));assert.throws(()=>m.updateRegistrationProgress(prepared(),{PIN:'never'}));
});
