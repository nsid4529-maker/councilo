import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as household from '../dist/household.js';
const raw=fs.readFileSync(new URL('../dist/household-ui.js',import.meta.url),'utf8');
const source=raw.slice(0,codeIndex(raw,'\nfunction renderResult')).replace(/^import\s[\s\S]*?;\s*/gm,'').replace('export function initHousehold','function initHousehold');
const scopeA='a'.repeat(64),scopeB='b'.repeat(64);
const profile=()=>({adults:1,tenure:'tenant',referenceReady:false,paperless:'Not requested',household:{version:1,members:['adult'],tenure:'tenant',reviewedSignature:'v1:tenant:adult'}});
function harness({save=async()=>true, priorCheck=null}={}){
 let panel,scope=scopeA,resident=profile();const calls=[],tasks=[],toasts=[];
 const element=()=>({value:'',checked:false,disabled:false,textContent:'',dataset:{},events:{},dispatchEvent(event){this.dispatched=event;},addEventListener(type,fn){this.events[type]=fn;},replaceChildren(){this.cleared=true;}});
 const runtime=vm.createContext({...household,Event,structuredClone,escape:value=>String(value),document:{querySelector:selector=>selector==='#household-panel'?panel:null},renderResult(){},wireTasks(){}});
 vm.runInContext(source,runtime);
 const flow=runtime.initHousehold({council:()=>({id:'newham',name:'Newham'}),getIdentityScope:()=>scope,getFreeCheckHousehold:()=>priorCheck,getProfile:()=>resident,toast:message=>toasts.push(message),modal(){
   if(panel)panel.isConnected=false;
   panel={isConnected:true,nodes:{},members:[],querySelector:selector=>panel.nodes[selector],querySelectorAll:selector=>selector.startsWith('[name^=')?panel.members:[],replaceChildren(){this.cleared=true;}};
   for(const key of ['#household-form','#household-members','#household-error','#household-result','#household-review-status','#household-task-status','#household-use-check','#household-check-summary'])panel.nodes[key]=element();
   const form=panel.nodes['#household-form'],els={adults:element(),tenure:element(),reviewed:element()};els.adults.value='1';els.tenure.value='tenant';els.reviewed.checked=true;form.elements=Object.assign(Object.values(els),els);form.reportValidity=()=>els.reviewed.checked;
   Object.defineProperty(panel.nodes['#household-members'],'innerHTML',{set:html=>{panel.members=[...html.matchAll(/<select name="member-\d+">([\s\S]*?)<\/select>/g)].map(([,options])=>{const member=element(),choices=[...options.matchAll(/<option value="([^"]+)"([^>]*)>/g)];member.value=(choices.find(item=>item[2].includes('selected'))||choices[0])[1];return member;});}});
  },saveProfile:async(next,meta)=>{calls.push(structuredClone({next,meta}));const result=await save(next,meta);if(result&&scope===meta.identityScope)resident=structuredClone(next);return result;},onSaveTask:async(task,meta)=>{tasks.push(structuredClone({task,meta}));return 'synthetic-task';}});
 return {flow,calls,tasks,toasts,setScope:value=>{scope=value;},get panel(){return panel;},get form(){return panel.nodes['#household-form'];},submit:()=>panel.nodes['#household-form'].events.submit({preventDefault(){}}),change(){const form=panel.nodes['#household-form'];form.elements.adults.value='2';form.elements.adults.events.input();panel.members[1].value='adult';form.elements.reviewed.checked=true;}};
}
test('household save and automatic change task retain captured identity and anonymous prior answers',async()=>{
 const h=harness();h.flow.open();h.change();await h.submit();assert.equal(h.calls[0].meta.identityScope,scopeA);assert.equal(h.calls[0].meta.councilId,'newham');assert.equal(h.calls[0].meta.expectedProfile.adults,1);assert.equal(h.tasks[0].meta.identityScope,scopeA);assert.match(h.tasks[0].task.notes,/Previous answers: 1 non-student adult/);assert.match(h.tasks[0].task.notes,/Current answers: 2 non-student adult/);
});
test('stale account blocks household save and pending response cannot update new panel',async()=>{
 let release,started;const waiting=new Promise(resolve=>{started=resolve;});const h=harness({save:()=>{started();return new Promise(resolve=>{release=resolve;});}});h.flow.open();h.change();const pending=h.submit();await waiting;h.setScope(scopeB);h.flow.open();const newer=h.panel;release(true);await pending;assert.equal(h.panel,newer);assert.equal(h.tasks.length,0);assert.equal(h.toasts.length,0);
 h.setScope(scopeA);await h.submit();assert.equal(h.calls.length,1);
});
test('failed household save retains expected profile; duplicate pending save and clear cannot write again',async()=>{
 let release,started;const waiting=new Promise(resolve=>{started=resolve;});const h=harness({save:()=>{started();return new Promise(resolve=>{release=resolve;});}});h.flow.open();h.change();const pending=h.submit();await waiting;await h.submit();assert.equal(h.calls.length,1);release(false);await pending;assert.match(h.panel.nodes['#household-error'].textContent,/not saved/);h.flow.clear();assert.equal(h.panel.cleared,true);await h.submit();assert.equal(h.calls.length,1);
});

test('change form previews the actual cancellation checklist and correct source before review',async()=>{
 const current=profile();current.adults=2;current.household.members=['adult','adult'];current.household.reviewedSignature='v1:tenant:adult,adult';
 const target={innerHTML:'',textContent:''},status={textContent:''},events={},fields=Object.fromEntries(Object.entries({existingDiscount:'single',changeAction:'cancel',changeReason:'adult-joined',changeDate:'2026-12-01',checkDate:''}).map(([name,value])=>[name,{name,value}]));fields.reviewed={name:'reviewed',checked:true};
 const form={dataset:{householdTask:'change'},elements:fields,addEventListener:(type,fn)=>{events[type]=fn;},querySelector:selector=>selector==='[data-change-preview]'?target:status,reportValidity:()=>fields.reviewed.checked};const panel={querySelectorAll:selector=>selector==='[data-household-task]'?[form]:[]};let writes=0;
 class SyntheticFormData{constructor(form){this.fields=form.elements;}get(name){return this.fields[name]?.value;}has(name){return this.fields[name]?.checked===true;}}
 const runtime=vm.createContext({...household,escape:value=>String(value),officialLink:(url,label)=>`<a href="${url}">${label}</a>`,FormData:SyntheticFormData});vm.runInContext(raw.slice(codeIndex(raw,'function wireTasks(')),runtime);
 runtime.wireTasks(panel,{},'newham',()=>current,async()=>{writes++;return 'synthetic-case';},()=>true,{previousProfile:profile(),identityScope:scopeA,taskBusy:false},()=>{});
 assert.match(target.innerHTML,/Prepare a discount cancellation request/);assert.match(target.innerHTML,/discounts-reductions-exemptions\/2/);assert.match(target.innerHTML,/Previous answers: 1 non-student/);
 fields.existingDiscount.value='unknown';events.change({target:fields.existingDiscount});assert.equal(fields.reviewed.checked,false);assert.match(target.textContent,/discount actually on your bill/);fields.reviewed.checked=true;await events.submit({preventDefault(){}});assert.equal(writes,0);assert.match(status.textContent,/discount actually on your bill/);
});


test('free-check import is explicit, reuses known facts and does not guess the number of adults',()=>{
 const h=harness({priorCheck:{council:'newham',household:'students',helper:false}});h.flow.open();
 assert.equal(h.form.elements.adults.value,'1');assert.equal(h.calls.length,0);
 h.panel.nodes['#household-use-check'].events.click();
 assert.equal(h.form.elements.adults.value,'');assert.equal(h.form.dispatched.type,'input');assert.equal(h.form.dispatched.bubbles,true);assert.equal(h.panel.members.length,0);assert.equal(h.calls.length,0);
 h.form.elements.adults.value='3';h.form.elements.adults.events.input();
 assert.deepEqual(h.panel.members.map(x=>x.value),['student','student','student']);
 assert.equal(h.form.elements.reviewed.checked,false);assert.equal(h.form.elements.tenure.value,'tenant');
});
test('single-adult handoff fills one adult, while wrong council, helper and stale identity cannot import',()=>{
 const h=harness({priorCheck:{council:'newham',household:'one-adult',helper:false}});h.flow.open();
 h.panel.nodes['#household-use-check'].events.click();assert.equal(h.form.elements.adults.value,'1');
 assert.equal(h.panel.members[0].value,'adult');h.form.elements.adults.value='2';h.form.elements.adults.events.input();assert.equal(h.panel.members[1].value,'unknown');h.setScope(scopeB);h.form.elements.adults.value='7';
 h.panel.nodes['#household-use-check'].events.click();assert.equal(h.form.elements.adults.value,'7');
 for(const priorCheck of [{council:'southwark',household:'one-adult',helper:false},{council:'newham',household:'one-adult',helper:true}]){
  const other=harness({priorCheck});other.flow.open();assert.equal(other.panel.nodes['#household-use-check'].events.click,undefined);
 }
});
