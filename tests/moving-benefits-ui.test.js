import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/moving-model.js';
import {COUNCILS} from '../dist/councils.js';
const source=fs.readFileSync(new URL('../dist/moving-ui.js',import.meta.url),'utf8'),id='11111111-1111-4111-8111-111111111111',scopeA='a'.repeat(64);
const fixture=()=>model.reviewMovingDetails(model.createMovingRecord({id,fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'1 Synthetic Road',newAddress:'2 Synthetic Road',moveOutDate:'2026-11-01',moveInDate:'2026-11-03'}}));
function harness(record=fixture()){
 let scope=scopeA,success=true,wait=false,release;const writes=[],renders=[],messages=[];
 const node=(value='')=>({value,checked:false,disabled:false,addEventListener(type,fn){this[type]=fn;}}),form=(values,dataset={})=>({...node(),dataset,elements:Object.fromEntries(Object.entries(values).map(([key,value])=>[key,node(value)])),reportValidity:()=>true});
 const outcome=form({kind:'reported',recordedOn:'2026-12-01',reference:'BENEFITS-SYNTHETIC',note:'Separate report'},{outcome:'benefits'}),check=form({checkDate:'2026-12-10'},{check:'benefits'}),follow=form({emailBilling:'not-requested',refundReview:'not-checked',notes:'Retained follow-up',finalBillReceived:'',firstBillReceived:''});
 const details=form(record.details),add=node(),error={textContent:''},storage=node();const all=[...Object.values(outcome.elements),...Object.values(check.elements),storage];
 const panel={isConnected:true,querySelector:selector=>({'#moving-details':details,'#moving-storage':storage,'#moving-error':error,'#moving-followups':follow,'#moving-benefits-add':add}[selector]||null),querySelectorAll:selector=>selector==='[data-outcome]'?[outcome]:selector==='[data-check]'?[check]:all,replaceChildren(){this.isConnected=false;}};
 const context={identityScope:scope,record,expected:structuredClone(record),busy:false,panel};
 const runtime=vm.createContext({...model,COUNCILS,context,record,structuredClone,crypto:{randomUUID:()=> '22222222-2222-4222-8222-222222222222'},getMoves:()=>[record],getIdentityScope:()=>scope,hasStorageConsent:()=>false,onSave:async(next,metadata)=>{writes.push({next,metadata});return wait?await new Promise(resolve=>release=resolve):success;},render:c=>renders.push(structuredClone(c.record)),toast:message=>messages.push(message),onRefund:null});
 const core=source.slice(codeIndex(source,' let active=null;'),codeIndex(source,' function render(context,records=[]){'));
 const handlers=source.slice(codeIndex(source,"  context.panel.querySelectorAll('[data-outcome]')"),codeIndex(source,"  context.panel.querySelector('#moving-refund')"));
 vm.runInContext(core+'\nactive=context;'+handlers,runtime);
 return {context,writes,renders,error,add:()=>add.click(),report:()=>outcome.submit({preventDefault(){}}),check:()=>check.submit({preventDefault(){}}),follow:()=>follow.submit({preventDefault(){},target:follow}),outcome,checkForm:check,details,scope:value=>scope=value,fail:()=>success=false,pending:()=>wait=true,release:value=>release(value)};
}
test('explicit add opts in only on save; Benefits outcome and check date use separate actual handlers',async()=>{
 const first=harness();await first.add();assert.deepEqual(first.writes[0].next.followUps.benefits,{checkDate:'',entries:[]});assert.equal(first.writes[0].metadata.storageConsent,false);
 const record=model.enableMovingBenefits(fixture()),h=harness(record);await h.report();assert.equal(h.writes[0].next.followUps.benefits.entries[0].reference,'BENEFITS-SYNTHETIC');assert.equal(h.writes[0].next.legs.incoming.entries.length,0);assert.deepEqual(h.writes[0].metadata.expectedRecord,record);
 const date=harness(record);await date.check();assert.equal(date.writes[0].next.followUps.benefits.checkDate,'2026-12-10');assert.equal(date.writes[0].next.legs.outgoing.checkDate,'');
 const other=harness(h.writes[0].next);await other.follow();assert.deepEqual(other.writes[0].next.followUps.benefits,h.writes[0].next.followUps.benefits);
});
test('failed or stale Benefits report retains entered fields and cannot replace another resident context',async()=>{
 const record=model.enableMovingBenefits(fixture()),h=harness(record);h.fail();await h.report();assert.equal(h.context.record.followUps.benefits.entries.length,0);assert.equal(h.outcome.elements.reference.value,'BENEFITS-SYNTHETIC');assert.match(h.error.textContent,/not saved/);h.scope('b'.repeat(64));await h.report();assert.equal(h.writes.length,1);
 const late=harness(record);late.pending();const pending=late.report();late.scope('b'.repeat(64));late.release(true);await pending;assert.equal(late.renders.length,0);assert.equal(late.context.record.followUps.benefits.entries.length,0);
 const dirty=harness(record);dirty.details.elements.moveOutDate.value='2026-11-02';await dirty.report();assert.equal(dirty.writes.length,0);assert.match(dirty.error.textContent,/Save your changed/);
});
