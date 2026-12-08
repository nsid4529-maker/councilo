import test from 'node:test';
import assert from 'node:assert/strict';
import {freshCorrespondence,isValidCorrespondence,validCorrespondenceUpdate,correspondenceDraftSnapshot,recordCorrespondence,correctCorrespondence,updateCorrespondenceFollowUp,correspondenceCase,CORRESPONDENCE_CHANNELS,CORRESPONDENCE_MAX_ENTRIES} from '../dist/correspondence-model.js';
const now='2026-12-04';
const id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
const input=(n=1)=>({id:id(n),receivedOn:'2026-12-01',channel:'post',text:'Exact synthetic reply.\nNo resolution inferred.',reference:'SYNTHETIC-REPLY',documentId:'',outgoingDraft:'Exact outgoing draft\nnot proof of sending.'});
const received=(record=freshCorrespondence(),n=1)=>recordCorrespondence(record,input(n),now);
const correction=(n=2)=>({id:id(n),receivedOn:'2026-11-30',channel:'email',text:'Corrected exact synthetic reply.',reference:'SYNTHETIC-CORRECTED',documentId:''});
const caseRecord=()=>({id:'synthetic-case',type:'query',title:'Existing synthetic case',status:'Awaiting council',due:'2026-12-10',dateKind:'notice',deadline:'2026-12-10',hearingDate:'2026-12-20',checkDate:'2026-12-08',urgent:true,notes:'Existing resident note.',logs:[{date:'2026-11-20',text:'Existing contact.'}],issue:{draft:'Current saved draft',facts:{what:'Synthetic query'}}});

test('legacy absent correspondence stays valid and a fresh record has no invented reply or plan',()=>{
 assert.deepEqual(freshCorrespondence(),{version:1,nextAction:'',checkDate:'',entries:[]});assert(isValidCorrespondence(freshCorrespondence()));assert(validCorrespondenceUpdate(undefined,undefined));assert(validCorrespondenceUpdate(null,freshCorrespondence()));assert(validCorrespondenceUpdate(freshCorrespondence(),undefined));assert(!isValidCorrespondence(undefined));
});

test('received text, channel, reference and available draft are retained exactly without sending claims',()=>{
 const source=freshCorrespondence(),facts=input(),value=recordCorrespondence(source,facts,now);
 assert.equal(value.entries[0].text,facts.text);assert.equal(value.entries[0].outgoingDraft,facts.outgoingDraft);assert.equal(value.entries[0].receivedOn,'2026-12-01');assert.equal(value.entries[0].recordedOn,now);assert.equal(value.entries[0].kind,'received');assert.equal(value.entries[0].correctsId,'');assert.equal(source.entries.length,0);
 for(const channel of Object.keys(CORRESPONDENCE_CHANNELS))assert(isValidCorrespondence(recordCorrespondence(source,{...facts,channel},now)));
});

test('snapshot selection uses only the relevant known draft, never notes or other private fields',()=>{
 assert.equal(correspondenceDraftSnapshot(caseRecord()),'Current saved draft');assert.equal(correspondenceDraftSnapshot({type:'query',notes:'Private notes',logs:[]}), '');
 assert.equal(correspondenceDraftSnapshot({type:'move-recovery',moveRecovery:{draft:'Recovery text'},issue:{draft:'Older unrelated issue'}}),'Recovery text');
 assert.equal(correspondenceDraftSnapshot({type:'refund',refund:{},issue:{draft:'Older issue'}},'Current generated refund text'),'Current generated refund text');
 assert.equal(correspondenceDraftSnapshot({type:'refund',refund:{}}),'');assert.equal(correspondenceDraftSnapshot({type:'refund',issue:{draft:'Legacy refund enquiry'}}),'Legacy refund enquiry');
 assert.throws(()=>correspondenceDraftSnapshot({issue:{draft:'x'.repeat(5001)}}));
});

test('corrections append full corrected facts and preserve the original outgoing draft snapshot',()=>{
 const first=received(),original=structuredClone(first.entries[0]),corrected=correctCorrespondence(first,id(1),correction(),now);
 assert.deepEqual(corrected.entries[0],original);assert.equal(first.entries.length,1);assert.equal(corrected.entries[1].correctsId,id(1));assert.equal(corrected.entries[1].text,'Corrected exact synthetic reply.');assert.equal(corrected.entries[1].receivedOn,'2026-11-30');assert.equal(corrected.entries[1].outgoingDraft,original.outgoingDraft);
 const twice=correctCorrespondence(corrected,id(1),{...correction(3),text:'Second explicit correction.'},now);assert.equal(twice.entries[2].correctsId,id(1));assert.deepEqual(twice.entries.slice(0,2),corrected.entries);
 assert.throws(()=>correctCorrespondence(corrected,id(2),correction(4),now),/original received/);
 assert.throws(()=>correctCorrespondence(first,id(1),{...correction(),outgoingDraft:'A newer draft'},now));
});

test('original replies and corrections cannot be edited, removed, reordered or rebound to another draft',()=>{
 const first=received(),record=correctCorrespondence(first,id(1),correction(),now);
 for(const mutate of [v=>v.entries.pop(),v=>v.entries.reverse(),v=>v.entries[0].text='Rewritten',v=>v.entries[0].outgoingDraft='Rewritten',v=>v.entries[0].reference='Rewritten',v=>v.entries[0].documentId=id(50),v=>v.entries[1].receivedOn='2026-11-29']){const next=structuredClone(record);mutate(next);assert.equal(validCorrespondenceUpdate(record,next),false);}
 assert(!validCorrespondenceUpdate(record,undefined));assert(!validCorrespondenceUpdate(record,null));
 const wrongDraft=structuredClone(record);wrongDraft.entries[1].outgoingDraft='Newer unrelated draft';assert(!isValidCorrespondence(wrongDraft));
});

test('personal action and check date can change while all received records stay exact',()=>{
 const first=received(),updated=updateCorrespondenceFollowUp(first,{nextAction:'Compare the reply with my bill.\nAsk for clarification.',checkDate:'2026-12-09'});
 assert.deepEqual(updated.entries,first.entries);assert.equal(first.checkDate,'');assert.equal(updated.checkDate,'2026-12-09');assert(validCorrespondenceUpdate(first,updated));
 assert.throws(()=>updateCorrespondenceFollowUp(first,{nextAction:'Check',checkDate:'2026-02-30'}));assert.throws(()=>updateCorrespondenceFollowUp(first,{nextAction:'x'.repeat(501),checkDate:''}));assert.throws(()=>updateCorrespondenceFollowUp(first,{nextAction:'Check',checkDate:'',deadline:'2026-12-01'}));
});

test('case projection preserves status, legal dates, specialised records, notes and prior logs',()=>{
 const original=caseRecord();original.refund={synthetic:'preserve exactly'};original.moveRecovery={synthetic:'preserve exactly'};
 const record=updateCorrespondenceFollowUp(received(),{nextAction:'Check the actual outcome',checkDate:'2026-12-09'}),built=correspondenceCase(record,original);
 for(const key of ['status','due','dateKind','deadline','hearingDate','checkDate','urgent','notes','issue','refund','moveRecovery'])assert.deepEqual(built[key],original[key],key);
 assert.deepEqual(built.logs[0],original.logs[0]);assert.equal(built.logs[1].date,'2026-12-01');assert.match(built.logs[1].text,/not proof of sending, a confirmed hold or a resolution/);assert.equal(original.logs.length,1);assert.deepEqual(correspondenceCase(record,built).logs,built.logs);
 const corrected=correctCorrespondence(record,id(1),correction(),now),next=correspondenceCase(corrected,built);assert.equal(next.logs.at(-1).date,now);assert.deepEqual(next.logs.slice(0,-1),built.logs);
});

test('completed case remains completed unless resident explicitly reopens it; check dates cannot silently do nothing',()=>{
 const original={...caseRecord(),status:'Done'};assert.equal(correspondenceCase(received(),original).status,'Done');
 const follow=updateCorrespondenceFollowUp(received(),{nextAction:'Ask about a discrepancy',checkDate:'2026-12-09'});assert.throws(()=>correspondenceCase(follow,original),/Reopen this case/);
 const reopened=correspondenceCase(follow,original,{reopen:true});assert.equal(reopened.status,'Needs you');assert.equal(reopened.deadline,original.deadline);assert.equal(original.status,'Done');
 assert.throws(()=>correspondenceCase(follow,original,{reopen:'yes'}));
});

test('new secure saves can retain valid resident history without inventing council verification',()=>{
 const history=correctCorrespondence(received(),id(1),correction(),now);assert(validCorrespondenceUpdate(undefined,history));assert(validCorrespondenceUpdate(null,history));
 const extra={...history,verifiedByCouncil:true};assert(!isValidCorrespondence(extra));
});

test('action dates reject future receipts and history distinguishes receipt from later recording',()=>{
 assert.throws(()=>recordCorrespondence(freshCorrespondence(),{...input(),receivedOn:'2026-12-05'},now),/future/);assert.throws(()=>correctCorrespondence(received(),id(1),{...correction(),receivedOn:'2026-12-05'},now));
 const early=recordCorrespondence(freshCorrespondence(),{...input(),receivedOn:'2026-11-01'},'2026-11-02'),late=recordCorrespondence(early,{...input(2),receivedOn:'2026-10-01'},now);assert.equal(late.entries[1].receivedOn,'2026-10-01');assert.equal(late.entries[1].recordedOn,now);
 assert.throws(()=>recordCorrespondence(received(),input(3),'2026-12-03'));
 const futureStored=structuredClone(received());futureStored.entries[0].receivedOn='2027-01-01';futureStored.entries[0].recordedOn='2027-01-02';assert(isValidCorrespondence(futureStored),'Persistence validation has no changing wall-clock dependency.');
});

test('strict schema rejects malformed identifiers, dates, channels and private field extensions',()=>{
 for(const bad of [null,{},[],{...freshCorrespondence(),entries:[null]}])assert(!isValidCorrespondence(bad));
 for(const patch of [{id:'bad'},{channel:'gmail-login'},{text:''},{text:'x'.repeat(4001)},{reference:'x'.repeat(81)},{documentId:'unverified-url'},{receivedOn:'2026-02-30'},{outgoingDraft:'x'.repeat(5001)},{password:'not-collected'},{text:'\u0000bad'}])assert.throws(()=>recordCorrespondence(freshCorrespondence(),{...input(),...patch},now));
 assert.throws(()=>recordCorrespondence(received(),input(),now));
 const linked=recordCorrespondence(freshCorrespondence(),{...input(),documentId:id(99)},now);assert(isValidCorrespondence(linked),'Ownership is separately checked by the authenticated server, not claimed by UUID shape.');
});

test('entry and log limits reject without truncating original text or history',()=>{
 let record=freshCorrespondence();for(let n=1;n<=CORRESPONDENCE_MAX_ENTRIES;n++)record=received(record,n);const before=structuredClone(record);assert.throws(()=>received(record,40),/nothing has been truncated/);assert.deepEqual(record,before);
 const full={...caseRecord(),logs:Array.from({length:200},()=>({date:'2026-11-01',text:'Retained contact'}))};assert.throws(()=>correspondenceCase(received(),full),/nothing has been truncated/);assert.equal(full.logs.length,200);
});
