import test from 'node:test';
import assert from 'node:assert/strict';
import {freshCorrespondence,isValidCorrespondence,validCorrespondenceUpdate,appendComplaintEvent,correspondenceCase} from '../dist/correspondence-model.js';
const uuid=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`,now='2026-12-04';
const event=(n,kind,patch={})=>({id:uuid(n),kind,stage:'stage-1',date:'2026-12-01',reference:'SYNTHETIC',note:'Resident recorded event, not a legal outcome',relatedId:'',promisedDate:'',...patch});
const add=(record,value,track='service')=>appendComplaintEvent(record,{track,recipient:'Synthetic council complaint team',event:value},now);
test('sent, actual acknowledgement and changed response dates stay separate and never calculate a deadline',()=>{
 const sent=add(freshCorrespondence(),event(1,'sent'));
 const ack=add(sent,event(2,'acknowledged',{relatedId:uuid(1),date:'2026-12-02',promisedDate:'2026-12-15'}));
 const extended=add(ack,event(3,'extension',{relatedId:uuid(1),date:'2026-12-03',promisedDate:'2026-12-22'}));
 assert.deepEqual(extended.complaint.events.map(e=>e.promisedDate),['','2026-12-15','2026-12-22']);
 assert.equal(extended.checkDate,'');assert.equal(extended.nextAction,'');
 const item={id:'synthetic-case',status:'Awaiting council',deadline:'2026-12-07',due:'2026-12-07',logs:[],notes:'Keep exact note',issue:{draft:'Keep exact draft'}};
 const next=correspondenceCase(extended,item);assert.equal(next.status,item.status);assert.equal(next.deadline,item.deadline);assert.equal(next.issue.draft,item.issue.draft);assert.deepEqual(next.logs.map(e=>e.date),['2026-12-01','2026-12-02','2026-12-03']);
});
test('replies and extensions bind the exact earlier request and stage, not an unrelated recipient or stage',()=>{
 const sent=add(freshCorrespondence(),event(1,'sent'));
 for(const value of [event(2,'acknowledged'),event(2,'response',{relatedId:uuid(1),stage:'stage-2'}),event(2,'extension',{relatedId:uuid(1)}),event(2,'acknowledged',{relatedId:uuid(1),date:'2026-11-30'})])assert.throws(()=>add(sent,value));
 const second=add(sent,event(2,'escalated',{stage:'stage-2',date:'2026-12-02'}));
 assert.equal(add(second,event(3,'response',{stage:'stage-2',relatedId:uuid(2),date:'2026-12-03'})).complaint.events.length,3);
 assert.throws(()=>add(sent,event(2,'sent'),'agent-conduct'));
 assert.throws(()=>appendComplaintEvent(sent,{track:'service',recipient:'Other recipient',event:event(2,'sent')},now));
});
test('complaint-only histories cannot be rewritten, deleted, rebound or silently replace old replies',()=>{
 const old=add(freshCorrespondence(),event(1,'sent'));
 assert.equal(validCorrespondenceUpdate(old,undefined),false);
 for(const next of [{...old,complaint:undefined},{...old,complaint:{...old.complaint,events:[]}},{...old,complaint:{...old.complaint,recipient:'Other'}},{...old,complaint:{...old.complaint,events:[{...old.complaint.events[0],note:'Changed'}]}}])assert.equal(validCorrespondenceUpdate(old,next),false);
 assert.equal(validCorrespondenceUpdate(old,{...old,nextAction:'Check correspondence',checkDate:'2026-12-09'}),true);
 assert.equal(isValidCorrespondence(freshCorrespondence()),true);assert.equal(validCorrespondenceUpdate(undefined,undefined),true);
});
test('all tracks remain resident records with bounded exact fields and no future event assertion',()=>{
 for(const track of ['service','agent-conduct','statutory-challenge'])assert.equal(add(freshCorrespondence(),event(1,'sent'),track).complaint.track,track);
 assert.throws(()=>add(freshCorrespondence(),event(1,'sent',{date:'2026-12-05'})));
 assert.throws(()=>add(freshCorrespondence(),event(1,'sent',{promisedDate:'2026-12-15'})));
 let record=freshCorrespondence();for(let n=1;n<=30;n++)record=add(record,event(n,'sent'));assert.throws(()=>add(record,event(31,'sent')));assert.equal(record.complaint.events.length,30);
});

test('complaint enums reject coercible arrays and objects instead of creating uneditable histories',()=>{
 const valid=add(freshCorrespondence(),event(1,'sent'));
 for(const field of ['track','kind','stage']){const invalid=structuredClone(valid);const target=field==='track'?invalid.complaint:invalid.complaint.events[0];target[field]=[target[field]];assert.equal(isValidCorrespondence(invalid),false);}
});
