import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {COUNCILS} from '../dist/councils.js';
import {createMovingRecord,reviewMovingDetails,recordMovingOutcome,updateMovingDetails,movingReportTracks,enableMovingBenefits} from '../dist/moving-model.js';
const source=fs.readFileSync(new URL('../dist/moving-ui.js',import.meta.url),'utf8');
const id='11111111-1111-4111-8111-111111111111',secondId='33333333-3333-4333-8333-333333333333';
function fixtures(){const details={oldAddress:'1 Synthetic Road',newAddress:'2 Example Road',moveOutDate:'2026-12-01',moveInDate:'2026-12-02'};const first=recordMovingOutcome(reviewMovingDetails(createMovingRecord({id,fromCouncil:'newham',toCouncil:'southwark',details})),'outgoing',{id:'22222222-2222-4222-8222-222222222222',kind:'reported',recordedOn:'2026-12-03',reference:'SYNTHETIC',note:'Resident recorded report'},'2026-12-04');const second=createMovingRecord({id:secondId,fromCouncil:'southwark',toCouncil:'newham',details});return [first,updateMovingDetails(second,{...second.details,newAddress:'3 Revised Example Road'})];}
function harness(){
 let records=fixtures(),scope='a'.repeat(64),revision=null,secure=false,fail=false;const writes=[],renders=[];
 const node=(id,name='')=>({id,name,value:'',checked:false,disabled:false,textContent:'',addEventListener(type,fn){this[type]=fn;},replaceChildren(){this.innerHTML='';},scrollIntoView(){}});
 const storage=node('moving-storage'),field=node('','oldAddress'),confirm=node('moving-import-confirm'),saveButton=node('moving-import-save'),cancel=node('moving-import-cancel'),error=node('moving-error'),host=node('moving-import-review');storage.checked=true;field.value=records[0].details.oldAddress;
 host.querySelector=selector=>({'#moving-import-confirm':confirm,'#moving-import-save':saveButton,'#moving-import-cancel':cancel}[selector]);
 const panel={isConnected:true,querySelector:selector=>({'#moving-storage':storage,'#moving-error':error,'#moving-import-review':host}[selector]),querySelectorAll:selector=>selector.includes('button')?[storage,field,confirm,saveButton,cancel]:[storage,field,confirm],replaceChildren(){this.cleared=true;}};
 const context={identityScope:scope,record:structuredClone(records[0]),expected:structuredClone(records[0]),panel,busy:false};
 const runtime=vm.createContext({movingReportTracks,context,COUNCILS,escape:value=>String(value),movingLabels:{oldAddress:'Address leaving'},structuredClone,getMoves:()=>structuredClone(records),getIdentityScope:()=>scope,getWorkspaceRevision:()=>revision,hasStorageConsent:()=>secure,onSave:async(next,options)=>{writes.push({next,options});return !fail;},toast(){},render:ctx=>renders.push(structuredClone(ctx.record))});
 vm.runInContext(source.slice(codeIndex(source,' let active=null;'),codeIndex(source,' function render(context,records=[]){'))+'\nactive=context;globalThis.api={save,clear};',runtime);
 return {context,writes,renders,host,field,storage,confirm,error,records,save:next=>runtime.api.save(context,next||structuredClone(records[0])),confirmSave:()=>saveButton.click(),cancel:()=>cancel.click(),scope:value=>scope=value,revision:value=>revision=value,secure:value=>secure=value,fail:value=>fail=value,clear:()=>runtime.api.clear()};
}
test('review covers all local plans including edited draft and reported history; no import before explicit acknowledgement',async()=>{
 const h=harness();assert.equal(await h.save(),false);assert.equal(h.writes.length,0);for(const text of ['Resident recorded report','SYNTHETIC','3 Revised Example Road',secondId,'not independently verified'])assert(h.host.innerHTML.includes(text));assert(h.host.innerHTML.includes('<dd style="white-space:pre-wrap">No</dd>'));
 await h.confirmSave();assert.equal(h.writes.length,0);assert.match(h.error.textContent,/Confirm/);h.confirm.checked=true;await h.confirmSave();assert.equal(h.writes.length,1);assert.deepEqual(Array.from(h.writes[0].options.reviewedMoveIds),[id,secondId]);assert.equal(h.writes[0].options.reviewedMovingRecords.length,2);assert.equal(h.writes[0].options.expectedWorkspaceRevision,null);assert.equal(h.writes[0].options.historyConsent,true);
});
test('review includes pending changed answers, while cancelling or failed storage preserves unsaved form and original history',async()=>{
 const h=harness(),next=updateMovingDetails(h.records[0],{...h.records[0].details,newAddress:'Pending changed address'}),original=structuredClone(h.context.record);await h.save(next);assert(h.host.innerHTML.includes('Pending changed address'));h.cancel();assert.equal(h.storage.checked,false);assert.equal(h.writes.length,0);assert.deepEqual(h.context.record,original);h.storage.checked=true;await h.save(next);h.confirm.checked=true;h.fail(true);await h.confirmSave();assert.equal(h.renders.length,0);assert.deepEqual(h.context.record,original);assert.equal(h.context.importReview.next.details.newAddress,'Pending changed address');assert.equal(h.field.value,'1 Synthetic Road');assert.match(h.error.textContent,/not saved/);
});
test('form edits, destination revisions and identity changes invalidate confirmation without sending histories',async()=>{
 for(const mode of ['form','revision','identity','clear']){const h=harness();await h.save();h.confirm.checked=true;if(mode==='form')h.field.value='New unsaved address';if(mode==='revision')h.revision('new-revision');if(mode==='identity')h.scope('b'.repeat(64));if(mode==='clear')h.clear();await h.confirmSave();assert.equal(h.writes.length,0);assert.equal(h.context.record.legs.outgoing.entries.length,1);if(mode==='form')assert.equal(h.field.value,'New unsaved address');}
});
test('existing encrypted consent and refused storage do not invoke historical import acknowledgement',async()=>{
 const secure=harness();secure.secure(true);await secure.save();assert.equal(secure.writes.length,1);assert.equal(secure.writes[0].options.historyConsent,undefined);const local=harness();local.storage.checked=false;await local.save();assert.equal(local.writes.length,1);assert.equal(local.writes[0].options.storageConsent,false);assert.equal(local.writes[0].options.historyConsent,undefined);
});

test('Benefits-only history requires explicit secure import review with its original snapshot',async()=>{
 const h=harness(),record=enableMovingBenefits(reviewMovingDetails(createMovingRecord({id,fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'1 Synthetic Road',newAddress:'2 Example Road',moveOutDate:'2026-12-01',moveInDate:'2026-12-02'}})));
 const reported=recordMovingOutcome(record,'benefits',{id:'22222222-2222-4222-8222-222222222222',kind:'reported',recordedOn:'2026-12-03',reference:'BENEFITS-ONLY',note:'Separate Benefits history'},'2026-12-04');h.records.splice(0,h.records.length,reported);await h.save(reported);assert.equal(h.writes.length,0);assert.match(h.host.innerHTML,/Separate Newham Benefits/);assert.match(h.host.innerHTML,/BENEFITS-ONLY/);assert.doesNotMatch(h.host.innerHTML,/\[object Object\]/);h.confirm.checked=true;await h.confirmSave();assert.deepEqual(Array.from(h.writes[0].options.reviewedMoveIds),[id]);
});
