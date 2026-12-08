import test from 'node:test';
import assert from 'node:assert/strict';
import {freshMoveRecovery,isValidMoveRecovery,validMoveRecoveryUpdate,updateMoveRecovery,reviewMoveRecovery,recordMoveRecoveryEvent,moveRecoveryDraft,moveRecoveryCase,moveRecoveryStage,moveRecoveryCanResolve,moveRecoveryProgress,MOVE_RECOVERY_EVENTS} from '../dist/move-recovery-model.js';
const now='2026-12-04';
const id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
const prepared=(oldCouncil='newham')=>updateMoveRecovery(freshMoveRecovery(oldCouncil),{oldAddress:'1 Synthetic Former Road',oldPostcode:'E1 1AA',moveOutDate:'2026-08-01',tenancyEndDate:'2026-08-31',ownershipEndDate:'',newOccupancyDate:'2026-08-15',priorReport:'not-reported',disputedFrom:'2026-09-01',disputedTo:'2026-11-30',disputedPence:12000,noticeDate:'2026-11-20',deadline:'2026-12-12',referralOrganisation:'oneSource',referralReference:'SYNTHETIC-REF',evidence:['tenancy','bill','referral-notice'],checkDate:'2026-12-08'});
const reviewed=(oldCouncil='newham')=>reviewMoveRecovery(prepared(oldCouncil),undefined,now);
const event=(record,kind='reported',extra={})=>recordMoveRecoveryEvent(record,{id:id(record.events.length+1),kind,date:'2026-12-01',reference:'',note:'',...extra},now);

test('both councils start with genuinely unknown liability, dates and charges; only supported councils allowed',()=>{
 for(const council of ['newham','southwark']){const value=freshMoveRecovery(council);assert(isValidMoveRecovery(value));assert.equal(value.disputedPence,null);assert.equal(value.priorReport,'unknown');assert.equal(value.referralOrganisation,'');assert.equal(value.moveOutDate,'');assert.equal(value.reviewed,false);assert.deepEqual(value.events,[]);}
 assert.throws(()=>freshMoveRecovery('other'));assert.throws(()=>reviewMoveRecovery(freshMoveRecovery('newham'),undefined,now),/old property/);
});

test('move-out, contractual end, later occupancy and dispute dates remain separate without deciding liability',()=>{
 const value=reviewed(),draft=value.draft;
 for(const date of ['2026-08-01','2026-08-31','2026-08-15','2026-09-01','2026-11-30'])assert(draft.includes(date));
 assert.equal(value.tenancyEndDate,'2026-08-31');assert.equal(value.newOccupancyDate,'2026-08-15');assert.equal(value.ownershipEndDate,'');
 assert.match(draft,/rather than assuming liability ended/);assert.match(draft,/later occupancy at the old property/);assert.match(draft,/not providing other occupiers’ personal details/);assert.match(draft,/I did not report the move at the time/);
 assert.equal(value.disputedPence,12000);assert.match(draft,/£120\.00 \(disputed amount, not a confirmed amount due or refund\)/);
});

test('referral text is supplied by the resident and hold request never promises a pause or debt ownership',()=>{
 for(const council of ['newham','southwark']){const value=reviewed(council);assert.match(value.draft,/correspondence refers to oneSource/);assert.match(value.draft,/confirm who instructed the referral, its current stage/);assert.match(value.draft,/not assuming that this organisation owns the debt/);assert.match(value.draft,/whether recovery or collection action can be paused/);assert.match(value.draft,/does not mean a pause has been agreed/);assert.match(value.draft,/No documents are attached/);}
 const unknown=reviewMoveRecovery(updateMoveRecovery(prepared(),{referralOrganisation:'',referralReference:'',disputedFrom:'',disputedTo:'',disputedPence:null}),undefined,now);assert.match(unknown.draft,/No referral organisation or stage has been confirmed/);assert.match(unknown.draft,/not known; please provide an itemised statement/);assert(!unknown.draft.includes('£0'));
});

test('editable reviewed draft is exact; fact or draft edits invalidate review while personal check date does not',()=>{
 const source=prepared(),custom='Resident-reviewed exact text\nRequest a correction and written response.',value=reviewMoveRecovery(source,custom,now);
 assert.equal(value.draft,custom);assert.equal(source.draft,'');
 const edited=updateMoveRecovery(value,{tenancyEndDate:'2026-09-01'});assert.equal(edited.reviewed,false);assert.equal(edited.draft,custom);assert.throws(()=>event(edited),/Review/);
 assert.equal(updateMoveRecovery(value,{draft:'Different text'}).reviewed,false);assert.equal(updateMoveRecovery(value,{checkDate:'2026-12-09'}).reviewed,true);assert.equal(value.tenancyEndDate,'2026-08-31');
 const rereviewed=reviewMoveRecovery(edited,moveRecoveryDraft(edited),now);assert(validMoveRecoveryUpdate(value,rereviewed));assert.match(rereviewed.draft,/2026-09-01/);
});

test('an exact immutable facts-and-draft snapshot is kept for each resident-recorded event',()=>{
 const value=reviewed(),sent=event(value),old=structuredClone(sent.events[0]),changed=updateMoveRecovery(sent,{disputedPence:10000,newOccupancyDate:'2026-08-16'}),rereviewed=reviewMoveRecovery(changed,undefined,now),followed=event(rereviewed,'reported',{date:'2026-12-02'});
 assert.equal(value.events.length,0);assert.deepEqual(followed.events[0],old);assert.equal(old.snapshot.disputedPence,12000);assert.equal(followed.events[1].snapshot.disputedPence,10000);assert.equal(old.snapshot.draft,value.draft);assert(!Object.hasOwn(old.snapshot,'events'));assert(!Object.hasOwn(old.snapshot,'checkDate'));
 for(const mutate of [v=>v.events.pop(),v=>v.events.reverse(),v=>v.events[0].date='2026-11-30',v=>v.events[0].note='Changed',v=>v.events[0].snapshot.disputedPence=1]){const bad=structuredClone(followed);mutate(bad);assert.equal(validMoveRecoveryUpdate(followed,bad),false);}
 assert.equal(validMoveRecoveryUpdate(sent,undefined),false);assert(validMoveRecoveryUpdate(value,undefined));assert.equal(validMoveRecoveryUpdate(sent,{...sent,oldCouncil:'southwark'}),false);
});

test('persisted appended events require the current reviewed facts and exact draft; first tab history remains valid',()=>{
 const before=reviewed(),sent=event(before),changed=reviewMoveRecovery(updateMoveRecovery(sent,{disputedPence:10000}),undefined,now),after=event(changed,'reported',{date:'2026-12-02'});
 assert(validMoveRecoveryUpdate(null,after));assert(validMoveRecoveryUpdate(sent,after));
 const unreviewed=structuredClone(sent);unreviewed.reviewed=false;assert(!validMoveRecoveryUpdate(before,unreviewed));
 const otherSnapshot=structuredClone(sent);otherSnapshot.events[0].snapshot.disputedPence=123;assert(isValidMoveRecovery(otherSnapshot));assert(!validMoveRecoveryUpdate(before,otherSnapshot));
 assert(validMoveRecoveryUpdate(sent,updateMoveRecovery(sent,{disputedPence:10000})));
});

test('acknowledgement, referral contact and final-bill review cannot automatically resolve a case',()=>{
 for(const kind of ['reported','council-reply','referral-contact','final-bill-review']){
  const value=event(reviewed(),kind,{note:'Synthetic record of what actually happened.'});assert(isValidMoveRecovery(value));assert(!moveRecoveryCanResolve(value));assert.notEqual(moveRecoveryCase(value,null,'synthetic-recovery',now).status,'Done');assert.notEqual(moveRecoveryStage(value),'Resolution recorded by you');
 }
 const absent=reviewMoveRecovery(updateMoveRecovery(prepared(),{referralOrganisation:''}),undefined,now);assert.throws(()=>event(absent,'referral-contact',{note:'Who was contacted is unknown.'}));
 assert.throws(()=>event(reviewed(),'council-reply'));assert.throws(()=>event(reviewed(),'final-bill-review'));assert.throws(()=>event(reviewed(),'resolution'));
});

test('only explicit current resolution closes the case; changed facts reopen it without erasing the outcome',()=>{
 const sent=event(reviewed()),resolved=event(sent,'resolution',{date:'2026-12-03',note:'Resident checked the council response and corrected final bill.',details:{billReviewed:true,referralChecked:true}});
 assert(moveRecoveryCanResolve(resolved));assert.equal(moveRecoveryCase(resolved,null,'synthetic-recovery',now).status,'Done');
 const changed=updateMoveRecovery(resolved,{disputedTo:'2026-12-01'});assert(!moveRecoveryCanResolve(changed));assert.notEqual(moveRecoveryCase(changed,moveRecoveryCase(resolved,null,'synthetic-recovery',now),'synthetic-recovery',now).status,'Done');assert.deepEqual(changed.events,resolved.events);
 const again=reviewMoveRecovery(changed,undefined,now);assert(!moveRecoveryCanResolve(again));assert.match(moveRecoveryStage(again),/Changed facts/);
 assert.throws(()=>event(sent,'resolution',{date:'2026-11-30',note:'Older outcome cannot close newer contact.'}));
});

test('case deadlines and personal checks stay separate, original notes/logs survive and event dates are actual dates',()=>{
 const existing={id:'synthetic-recovery',type:'move-recovery',title:'Original title',status:'Draft',due:'',urgent:true,notes:'Keep the resident note.',logs:[{date:'2026-11-20',text:'Earlier contact retained.'}]},sent=event(reviewed()),built=moveRecoveryCase(sent,existing,existing.id,now);
 assert.equal(built.deadline,'2026-12-12');assert.equal(built.checkDate,'2026-12-08');assert.equal(built.due,'2026-12-08');assert.equal(built.dateKind,'check');assert.equal(built.title,existing.title);assert.equal(built.notes,existing.notes);assert.equal(built.urgent,true);assert.deepEqual(built.logs[0],existing.logs[0]);assert.equal(built.logs[1].date,'2026-12-01');assert.match(built.logs[1].text,/Councilo did not send/);assert.equal(existing.logs.length,1);
 const repeat=moveRecoveryCase(sent,built,built.id,now);assert.deepEqual(repeat.logs,built.logs);
 const later=updateMoveRecovery(sent,{checkDate:'2026-12-20'});const latest=moveRecoveryCase(later,built,built.id,now);assert.equal(latest.due,'2026-12-12');assert.equal(latest.dateKind,'notice');assert(!Object.hasOwn(latest,'payments'));
});

test('strict schema rejects credentials, other-person fields, malformed dates, disputed ranges and unsafe amounts',()=>{
 for(const value of [null,{},[],{...prepared(),password:'no'},{...prepared(),newTenantName:'not-collected'},{...prepared(),bankAccount:'not-collected'},{...prepared(),events:[null]}])assert.equal(isValidMoveRecovery(value),false);
 for(const patch of [{disputedPence:0},{disputedPence:-1},{disputedPence:1.5},{disputedPence:1e9+1},{moveOutDate:'2026-02-30'},{disputedFrom:'2026-12-01',disputedTo:'2026-11-30'},{priorReportDate:'2026-01-01'},{evidence:['unsupported']},{evidence:['bill','bill']},{referralOrganisation:'x'.repeat(121)},{accountReference:'x'.repeat(31)}])assert.throws(()=>updateMoveRecovery(prepared(),patch));
 assert.throws(()=>updateMoveRecovery(prepared(),{oldCouncil:'southwark'}));assert.throws(()=>reviewMoveRecovery(prepared(),'x'.repeat(5001),now));
});

test('actual future event dates are rejected, contractual end dates may be future, stored validation is time-stable',()=>{
 assert.throws(()=>event(reviewed(),'reported',{date:'2026-12-05'}),/future/);
 for(const key of ['moveOutDate','newOccupancyDate','noticeDate'])assert.throws(()=>reviewMoveRecovery(updateMoveRecovery(prepared(),{[key]:'2026-12-05'}),undefined,now));
 assert(isValidMoveRecovery(reviewMoveRecovery(updateMoveRecovery(prepared(),{tenancyEndDate:'2027-01-01'}),undefined,now)));
 const stored=event(reviewed());stored.events[0].date='2027-01-01';assert(isValidMoveRecovery(stored));
});

test('bounded event and case log histories fail without truncating original records',()=>{
 let value=reviewed();for(let index=0;index<30;index++)value=event(value,'reported');const before=structuredClone(value);assert.throws(()=>event(value,'reported'));assert.deepEqual(value,before);
 const prior={id:'synthetic-recovery',logs:Array.from({length:200},()=>({date:'2026-11-01',text:'Retained contact'}))};assert.throws(()=>moveRecoveryCase(event(reviewed()),prior,prior.id,now),/nothing has been truncated/);assert.equal(prior.logs.length,200);
 assert.deepEqual(Object.keys(MOVE_RECOVERY_EVENTS),['reported','council-reply','referral-contact','final-bill-review','resolution','liability-confirmed','conduct-request','conduct-reply','hold-request','hold-confirmed','hold-ended']);
});

const trackDetails=(recipient,extra={})=>({recipient,scope:'',endDate:'',liabilityEndDate:'',relatedEventId:'',...extra});
test('both councils keep actual departure, tenancy end and council-stated liability end separate from later occupancy',()=>{
 for(const oldCouncil of ['newham','southwark']){const source=reviewed(oldCouncil),record=event(source,'liability-confirmed',{note:'Resident copied the written council decision; not inferred from the later tenant bill.',reference:'SYNTHETIC-DECISION',details:trackDetails((oldCouncil==='newham'?'Newham':'Southwark')+' Council Tax',{liabilityEndDate:'2026-08-31'})});const progress=moveRecoveryProgress(record,now);assert.equal(progress.liability.liabilityEndDate,'2026-08-31');assert.equal(record.moveOutDate,'2026-08-01');assert.equal(record.newOccupancyDate,'2026-08-15');assert.equal(progress.finalBill,null);assert.equal(progress.resolved,false);assert.notEqual(moveRecoveryCase(record,null,'synthetic-recovery',now).status,'Done');assert.throws(()=>event(source,'liability-confirmed',{note:'Agent said so',details:trackDetails('oneSource',{liabilityEndDate:'2026-08-01'})}));}
});
test('conduct request, acknowledgement and hold request never become a written hold or an old-account resolution',()=>{
 let record=reviewed();for(const kind of ['reported','council-reply','conduct-request','conduct-reply','hold-request']){record=event(record,kind,{note:'Resident recorded the actual request or acknowledgement, not a pause.',...(kind.startsWith('conduct-')||kind==='hold-request'?{details:trackDetails('oneSource')}:{} )});assert.equal(moveRecoveryProgress(record,now).holds.length,0);assert.equal(moveRecoveryProgress(record,now).resolved,false);assert.notEqual(moveRecoveryCase(record,null,'synthetic-case',now).status,'Done');}assert.equal(moveRecoveryProgress(record,now).conduct.kind,'conduct-reply');assert.equal(moveRecoveryProgress(record,now).holdRequested,true);
});
test('written holds retain unknown scope/end dates, keep notice deadlines and can only end the selected prior hold',()=>{
 let record=event(reviewed(),'hold-confirmed',{note:'Resident checked a written council response; its end date was not stated.',details:trackDetails('Newham Council Tax')});const first=record.events.at(-1);record=event(record,'hold-confirmed',{note:'Resident checked a separate agent confirmation.',details:trackDetails('oneSource',{scope:'Specified disputed collection only',endDate:'2026-12-20'})});const before=structuredClone(record);record=event(record,'hold-ended',{date:'2026-12-02',note:'Council confirmed that its named hold ended.',details:{...first.details,relatedEventId:first.id}});const progress=moveRecoveryProgress(record,now);assert.equal(progress.holds[0].status,'Ending confirmed by you');assert.equal(progress.holds[1].status,'Written confirmation recorded — check current position');assert.equal(progress.holds[0].scope,'');assert.equal(progress.holds[0].endDate,'');assert.equal(moveRecoveryCase(record,null,'synthetic-case',now).deadline,'2026-12-12');assert.deepEqual(record.events.slice(0,2),before.events);assert.throws(()=>event(record,'hold-ended',{note:'Cannot end twice',details:{...first.details,relatedEventId:first.id}}));assert.throws(()=>event(before,'hold-ended',{note:'Wrong recipient',details:{...first.details,recipient:'oneSource',relatedEventId:first.id}}));assert.throws(()=>event(before,'hold-ended',{note:'Missing source',details:trackDetails('Newham Council Tax',{relatedEventId:id(99)})}));
 const expired=event(reviewed(),'hold-confirmed',{note:'Read a written decision whose stated end date has passed.',details:trackDetails('Newham Council Tax',{scope:'The disputed charge',endDate:'2026-12-02'})});assert.equal(moveRecoveryProgress(expired,now).holds[0].status,'Recorded end date passed');assert.equal(moveRecoveryProgress(expired,now).resolved,false);
});
test('new resolution requires recorded bill and collection checks; legacy resolutions remain readable without silent rewriting',()=>{
 const original=reviewed();assert.throws(()=>event(original,'resolution',{note:'Acknowledgement alone is insufficient'}),/final bill or written statement/);assert.throws(()=>event(original,'resolution',{note:'Only bill checked',details:{billReviewed:true,referralChecked:false}}));const resolved=event(original,'resolution',{note:'Actual corrected old-account statement and referral outcome checked.',details:{billReviewed:true,referralChecked:true}});assert.equal(moveRecoveryCanResolve(resolved),true);const legacy=structuredClone(resolved);delete legacy.events[0].details;const bytes=JSON.stringify(legacy);assert.equal(isValidMoveRecovery(legacy),true);assert.equal(moveRecoveryCanResolve(legacy),true);assert.equal(validMoveRecoveryUpdate(original,legacy),false);assert.equal(validMoveRecoveryUpdate(legacy,structuredClone(legacy)),true);assert.equal(JSON.stringify(legacy),bytes);
});
test('reloaded track history preserves recipients, written decisions and every original snapshot after changed dates',()=>{
 let record=event(reviewed(),'conduct-request',{note:'Complaint about actual handling, not a liability appeal.',details:trackDetails('oneSource')});record=event(record,'hold-confirmed',{note:'Written confirmation copied by resident.',details:trackDetails('Newham Council Tax',{scope:'Specified disputed balance',endDate:'2026-12-20'})});const restored=JSON.parse(JSON.stringify(record)),edited=reviewMoveRecovery(updateMoveRecovery(restored,{tenancyEndDate:'2026-09-05'}),undefined,now);assert.deepEqual(edited.events,record.events);assert.equal(moveRecoveryProgress(edited,now).holds[0].currentFacts,false);assert.equal(moveRecoveryProgress(edited,now).conduct.currentFacts,false);assert.equal(moveRecoveryCanResolve(edited),false);const mutated=structuredClone(edited);mutated.events[0].details.recipient='Another organisation';assert.equal(validMoveRecoveryUpdate(edited,mutated),false);
});
test('maximum bounded track notes still fit case-log storage without truncation',()=>{
 const record=event(reviewed(),'hold-confirmed',{note:'n'.repeat(1000),reference:'r'.repeat(80),details:trackDetails('a'.repeat(120),{scope:'s'.repeat(500),endDate:'2026-12-20'})}),item=moveRecoveryCase(record,null,'synthetic-case',now);assert.ok(item.logs[0].text.length<=2000);assert.ok(item.logs[0].text.includes('n'.repeat(1000)));assert.ok(item.logs[0].text.includes('s'.repeat(500)));
});
