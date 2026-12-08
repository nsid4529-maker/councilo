import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/household-progress.js';
import {COUNCILS} from '../dist/councils.js';
import {guidanceStatus, paymentReviewGuidance} from '../dist/guidance-status.js';
import {escapeHTML} from '../dist/model.js';
const source=fs.readFileSync(new URL('../dist/household-ui.js',import.meta.url),'utf8').replace(/^import\s[\s\S]*?;\s*/gm,'').replace('export function initHousehold','function initHousehold'),scopeA='a'.repeat(64),scopeB='b'.repeat(64);
const decode=value=>String(value||'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
function harness({identity=scopeA,storage=false,onSave=async()=>true}={}){
 let counter=0,panel,scope=identity,councilId='newham';const calls=[],toasts=[];
 const node=()=>({value:'',checked:false,disabled:false,textContent:'',events:{},addEventListener(type,callback){this.events[type]=callback;}});
 function makePanel(){return {isConnected:true,nodes:{},replaceChildren(){this.cleared=true;this.nodes={};},querySelector(selector){return this.nodes[selector]||null;},get innerHTML(){return this.html;},set innerHTML(html){this.html=html;this.nodes={};for(const [,id]of html.matchAll(/id="([^"]+)"/g))this.nodes['#'+id]=node();const form=this.nodes['#household-progress-form']||this.nodes['#household-progress-event-form'];if(!form)return;form.elements={};for(const [,name,attrs]of html.matchAll(/<input name="([^"]+)"([^>]*)>/g)){const el=node();el.name=name;el.value=decode(attrs.match(/value="([^"]*)"/)?.[1]||'');el.checked=/\bchecked\b/.test(attrs);el.disabled=/\bdisabled\b/.test(attrs);form.elements[name]=el;}for(const [,name,text]of html.matchAll(/<textarea name="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g)){const el=node();el.name=name;el.value=decode(text);form.elements[name]=el;}for(const [,name,options] of html.matchAll(/<select name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){const el=node();el.name=name;const values=[...options.matchAll(/<option value="([^"]*)"([^>]*)>/g)];el.value=(values.find(item=>item[2].includes('selected'))||values[0])[1];form.elements[name]=el;}form.querySelectorAll=()=>Object.values(form.elements);form.reportValidity=()=>true;}};}
 const runtime=vm.createContext({...model,guidanceStatus,paymentReviewGuidance,structuredClone,crypto:{randomUUID:()=> `10000000-0000-4000-8000-${String(++counter).padStart(12,'0')}`},escape:escapeHTML,today:()=> '2026-12-04',document:{querySelector:selector=>selector==='#household-progress-panel'?panel:null}});vm.runInContext(source,runtime);
 const flow=runtime.initHouseholdProgress({modal(_title,html){if(panel)panel.isConnected=false;panel=makePanel();panel.innerHTML=html;},council:()=>COUNCILS[councilId],getIdentityScope:()=>scope,hasStorageConsent:()=>storage,toast:message=>toasts.push(message),onSave:async(...args)=>{calls.push(structuredClone(args));return onSave(...args);}});
 return {flow,calls,toasts,setScope:value=>scope=value,setCouncil:value=>councilId=value,get panel(){return panel;},get form(){return panel.nodes['#household-progress-form']||panel.nodes['#household-progress-event-form'];},click:id=>panel.nodes['#'+id].events.click(),submit:()=>(panel.nodes['#household-progress-form']||panel.nodes['#household-progress-event-form']).events.submit({preventDefault(){}}),error:()=>panel.nodes['#household-progress-error']?.textContent};
}
function fill(h,values){for(const [key,value]of Object.entries(values)){const field=h.form.elements[key];if(typeof value==='boolean')field.checked=value;else field.value=value;}}

function saveReview(h,extra={}){fill(h,{reviewed:true,...extra});return h.submit();}
test('CTR saves explicit unknown decision and separate check date with no sensitive evidence fields or automatic action',async()=>{
 const h=harness();h.flow.open();assert.match(h.panel.innerHTML,/not an appeal deadline/);assert(!Object.keys(h.form.elements).some(key=>/income|health|bank|salary/i.test(key)));await saveReview(h,{checkDate:'2026-12-10'});assert.equal(h.calls.length,1);const [item,meta]=h.calls[0];assert.equal(item.householdProgress.decisionDate,'');assert.equal(item.deadline,'');assert.equal(meta.storageConsent,false);assert.match(h.toasts[0],/tab only/);
});
test('a no-reply check cannot be recorded without its actual review request; reply never marks completed',async()=>{
 const h=harness();h.flow.open();await saveReview(h,{eventKind:'no-reply',eventDate:'2026-12-03'});assert.equal(h.calls.length,0);assert.match(h.error(),/actual council review request/);
 await saveReview(h,{eventKind:'review-request',eventDate:'2026-12-02',eventReference:'SYNTHETIC-REQUEST'});assert.equal(h.calls.length,1);const id=h.calls[0][0].householdProgress.events[0].id;
 await saveReview(h,{eventKind:'council-reply',eventDate:'2026-12-03',relatedId:id});assert.equal(h.calls.length,2);assert.equal(h.calls[1][0].status,'Needs you');assert.equal(h.calls[1][0].householdProgress.events.length,2);
});
test('maintenance selects specific review/renewal routes, invalidates review on change and requires actual on-bill award to cancel',async()=>{
 const h=harness();h.setCouncil('southwark');h.flow.open(null,{kind:'discount-maintenance'});fill(h,{discountKind:'single',reviewed:true});h.form.events.change({target:{name:'discountKind'}});assert.equal(h.form.elements.reviewed.checked,false);assert.match(h.panel.nodes['#household-progress-guidance'].innerHTML,/COUNCILTAXSPDREVIEW/);
 await saveReview(h,{action:'cancel'});assert.equal(h.calls.length,0);await saveReview(h,{awardStatus:'on-bill'});assert.equal(h.calls.length,1);assert.equal(h.calls[0][0].householdProgress.action,'cancel');
});
test('failed saves retain exact dates/event note and retry event id; successful actual history locks original context',async()=>{
 let ok=false;const h=harness({onSave:async()=>ok});h.flow.open();await saveReview(h,{eventKind:'review-request',eventDate:'2026-12-02',eventNote:'Exact synthetic note'});assert.match(h.error(),/not confirmed/);assert.equal(h.form.elements.eventNote.value,'Exact synthetic note');const id=h.calls[0][0].householdProgress.events[0].id;ok=true;await h.submit();assert.equal(h.calls[1][0].householdProgress.events[0].id,id);assert.match(h.panel.innerHTML,/Recorded events and their original context are preserved/);
});
test('stale identity and late saved responses cannot write or render a different resident context',async()=>{
 const h=harness();h.flow.open();fill(h,{reviewed:true});h.setScope(scopeB);await h.submit();assert.equal(h.calls.length,0);
 let release;const p=harness({onSave:()=>new Promise(resolve=>{release=resolve;})});p.flow.open();fill(p,{reviewed:true});const pending=p.submit();p.setScope(scopeB);p.flow.open();const panel=p.panel;release(true);await pending;assert.equal(p.panel,panel);assert.equal(p.toasts.length,0);
});
test('future actual decision rejected; cleared panel and mismatched saved council cannot expose a save',async()=>{
 const h=harness();h.flow.open();await saveReview(h,{decisionDate:'2026-12-05'});assert.equal(h.calls.length,0);assert.match(h.error(),/future/);h.flow.clear();assert(h.panel.cleared);
 const v=model.freshHouseholdProgress('southwark'),item=model.householdProgressCase(v,null,'case');assert.equal(h.flow.open(item),false);assert.equal(h.form,undefined);
});
test('completed case explicitly reopens with a new personal check while preserving original completion and bill history',async()=>{
 const uuid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`,event=(kind,n,relatedId='')=>({id:uuid(n),kind,date:'2026-12-02',reference:'SYNTHETIC',note:'Actual synthetic event',relatedId});let value=model.freshHouseholdProgress('newham','discount-maintenance');value=model.appendHouseholdProgressEvent(value,event('bill-checked',101),'2026-12-04');value=model.appendHouseholdProgressEvent(value,event('completed',102,uuid(101)),'2026-12-04');const item=model.householdProgressCase(value,null,'case'),h=harness();h.flow.open(item);await saveReview(h,{checkDate:'2026-12-10'});assert.equal(h.calls.length,0);await saveReview(h,{reopen:true});assert.equal(h.calls.length,1);const next=h.calls[0][0];assert.equal(next.status,'Needs you');assert.equal(next.householdProgress.events.at(-1).kind,'reopened');assert.equal(next.householdProgress.checkDate,'2026-12-10');assert.deepEqual(next.householdProgress.events.slice(0,2),item.householdProgress.events);assert.deepEqual(next.logs.slice(0,item.logs.length),item.logs);
});
test('household-change handoff requires staying resident and known date, then uses four-week rather than moving-home window',async()=>{
 const h=harness();h.setCouncil('southwark');h.flow.open(null,{kind:'discount-maintenance'});fill(h,{action:'household-change',changeDate:'2026-12-14',householdStaying:false});h.form.events.change({target:{name:'action'}});assert.doesNotMatch(h.panel.nodes['#household-progress-guidance'].innerHTML,/COUNCILTAXCHANGEOFHOUSEHOLD/);
 fill(h,{householdStaying:true});h.form.events.change({target:{name:'householdStaying'}});assert.match(h.panel.nodes['#household-progress-guidance'].innerHTML,/COUNCILTAXCHANGEOFHOUSEHOLD/);assert.match(h.panel.nodes['#household-progress-guidance'].innerHTML,/not the moving-home form/);
 fill(h,{changeDate:'2027-01-02'});h.form.events.change({target:{name:'changeDate'}});assert.doesNotMatch(h.panel.nodes['#household-progress-guidance'].innerHTML,/COUNCILTAXCHANGEOFHOUSEHOLD/);await saveReview(h);assert.equal(h.calls.length,1);assert.equal(h.calls[0][0].deadline,'');assert.equal(h.calls[0][0].householdProgress.changeDate,'2027-01-02');
});

test('course recheck explicitly copies future or past course dates into personal reminder dates without changing notice or reporting',async()=>{
 for(const council of ['newham','southwark'])for(const [course,expected] of [['2027-06-30','2027-06-30'],['2026-06-30','2026-12-04']]){
  const h=harness();h.setCouncil(council);h.flow.open(null,{kind:'discount-maintenance'});fill(h,{action:'course-recheck',courseEndDate:course,checkDate:'2026-12-20',noticeDeadline:'2026-12-10',reviewed:true});h.form.events.change({target:{name:'action'}});
  assert.equal(h.form.elements.discountKind.value,'student');assert.equal(h.form.elements.checkDate.value,'2026-12-20','choosing the route does not overwrite a date');assert.equal(h.form.elements.reviewed.checked,false);assert.match(h.panel.nodes['#household-progress-guidance'].innerHTML,council==='newham'?/discounts-reductions-exemptions\/6/:/student-discount/);
  h.click('student-use-course-date');assert.equal(h.form.elements.checkDate.value,expected);assert.equal(h.form.elements.noticeDeadline.value,'2026-12-10');assert.equal(h.form.elements.reviewed.checked,false);await saveReview(h);
  const saved=h.calls[0][0];assert.equal(saved.householdProgress.courseEndDate,course);assert.equal(saved.checkDate,expected);assert.equal(saved.deadline,'2026-12-10');assert.equal(saved.status,'Needs you');assert.deepEqual(saved.householdProgress.events,[]);assert.match(h.panel.innerHTML,/Device reminders require separate consent/);
 }
});
test('unknown course dates remain absent and personal discovery checks do not invent an end date',async()=>{
 const h=harness();h.flow.open(null,{kind:'discount-maintenance'});fill(h,{action:'course-recheck'});h.form.events.change({target:{name:'action'}});assert.equal(h.panel.nodes['#student-use-course-date'].disabled,true);
 await saveReview(h,{checkDate:'2026-12-12'});assert(!Object.hasOwn(h.calls[0][0].householdProgress,'courseEndDate'));assert.equal(h.calls[0][0].checkDate,'2026-12-12');assert.deepEqual(h.calls[0][0].householdProgress.events,[]);
});
test('course edits invalidate review; failed saves retain dates and stale identity cannot save them',async()=>{
 const h=harness({onSave:async()=>false});h.flow.open(null,{kind:'discount-maintenance'});fill(h,{action:'course-recheck',discountKind:'student',courseEndDate:'2027-06-30',reviewed:true});h.form.events.input({target:{name:'courseEndDate'}});assert.equal(h.form.elements.reviewed.checked,false);await h.submit();assert.equal(h.calls.length,0);
 await saveReview(h,{checkDate:'2027-06-30'});assert.match(h.error(),/not confirmed/);assert.equal(h.form.elements.courseEndDate.value,'2027-06-30');assert.equal(h.form.elements.checkDate.value,'2027-06-30');h.setScope(scopeB);await h.submit();assert.equal(h.calls.length,1);
});

test('CTR progress keeps payment guidance prominent for both councils without recording a decision or changing a notice',()=>{
 for(const id of ['newham','southwark']){
  const h=harness();h.setCouncil(id);h.flow.open();
  assert.match(h.panel.innerHTML,/Payments while a decision is reviewed/);assert.match(h.panel.innerHTML,/Keep paying as directed/);assert.match(h.panel.innerHTML,/not a hold/);
  assert.equal(h.form.elements.decisionDate.value,'');assert.equal(h.calls.length,0);
 }
});
