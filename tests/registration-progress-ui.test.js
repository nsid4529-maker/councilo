import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/registration-progress.js';
import {COUNCILS} from '../dist/councils.js';
import {escapeHTML} from '../dist/model.js';
import {createMovingRecord, reviewMovingDetails, recordMovingOutcome} from '../dist/moving-model.js';
const source=fs.readFileSync(new URL('../dist/registration-progress-ui.js',import.meta.url),'utf8').replace(/^import\s[\s\S]*?;\s*/gm,'').replace('export function initRegistrationProgress','function initRegistrationProgress'),scopeA='a'.repeat(64),scopeB='b'.repeat(64);
const day='2026-12-04';
const decode=value=>String(value||'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
function harness({billAutofill,identity=scopeA,storage=false,onSave=async()=>true,getMoves=()=>[],getSessionEpoch=()=>0}={}){
 let counter=0,panel,scope=identity,councilId='newham';const calls=[],toasts=[],copies=[];
 const node=()=>({value:'',checked:false,disabled:false,textContent:'',events:{},addEventListener(type,callback){this.events[type]=callback;}});
 function makePanel(){return {isConnected:true,nodes:{},replaceChildren(){this.cleared=true;this.nodes={};},querySelector(selector){return this.nodes[selector]||null;},get innerHTML(){return this.html;},set innerHTML(html){this.html=html;this.nodes={};for(const [,id]of html.matchAll(/id="([^"]+)"/g))this.nodes['#'+id]=node();const form=this.nodes['#registration-progress-form']||this.nodes['#registration-progress-event-form'];if(!form)return;form.elements={};for(const [,name,attrs]of html.matchAll(/<input name="([^"]+)"([^>]*)>/g)){const el=node();el.name=name;el.value=decode(attrs.match(/value="([^"]*)"/)?.[1]||'');el.checked=/\bchecked\b/.test(attrs);el.disabled=/\bdisabled\b/.test(attrs);form.elements[name]=el;}for(const [,name,text]of html.matchAll(/<textarea name="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g)){const el=node();el.name=name;el.value=decode(text);form.elements[name]=el;}for(const [,name,options] of html.matchAll(/<select name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){const el=node();el.name=name;const values=[...options.matchAll(/<option value="([^"]*)"([^>]*)>/g)];el.value=(values.find(item=>item[2].includes('selected'))||values[0])[1];form.elements[name]=el;}form.querySelectorAll=()=>Object.values(form.elements);form.reportValidity=()=>true;}};}
 // Imported model functions run outside the VM; pin their default clock too.
 const appendRegistrationEvent=(previous,input,now=day)=>model.appendRegistrationEvent(previous,input,now);
 const runtime=vm.createContext({...model,appendRegistrationEvent,URL,navigator:{clipboard:{writeText:async text=>copies.push(text)}},structuredClone,crypto:{randomUUID:()=> `10000000-0000-4000-8000-${String(++counter).padStart(12,'0')}`},escape:escapeHTML,today:()=>day,document:{querySelector:selector=>selector==='#registration-progress-panel'?panel:null}});vm.runInContext(source,runtime);
 const flow=runtime.initRegistrationProgress({billAutofill,getMoves,getSessionEpoch,modal(_title,html){if(panel)panel.isConnected=false;panel=makePanel();panel.innerHTML=html;},council:()=>COUNCILS[councilId],getIdentityScope:()=>scope,hasStorageConsent:()=>storage,toast:message=>toasts.push(message),onSave:async(...args)=>{calls.push(structuredClone(args));return onSave(...args);}});
 return {flow,calls,toasts,copies,setScope:value=>scope=value,setCouncil:value=>councilId=value,setStorage:value=>storage=value,get panel(){return panel;},get form(){return panel.nodes['#registration-progress-form']||panel.nodes['#registration-progress-event-form'];},click:id=>panel.nodes['#'+id].events.click(),submit:()=>(panel.nodes['#registration-progress-form']||panel.nodes['#registration-progress-event-form']).events.submit({preventDefault(){}}),error:()=>panel.nodes['#registration-progress-error']?.textContent};
}
function fill(h,values){for(const [key,value]of Object.entries(values)){const field=h.form.elements[key];if(typeof value==='boolean')field.checked=value;else field.value=value;}}
const details={address:'1 Synthetic Road',postcode:'E1 1AA',moveDate:'2026-11-01'};
const ready=(h,extra={})=>{fill(h,{...details,reviewed:true,...extra});return h.submit();};
test('no-account preparation works for both councils and saving consent remains optional',async()=>{
 for(const council of ['newham','southwark']){const h=harness({identity:null});h.setCouncil(council);h.flow.open();assert.match(h.panel.innerHTML,/without an account number/);assert.match(h.panel.innerHTML,/Keep checking for your first bill/);assert.doesNotMatch(h.panel.innerHTML,/name="(?:password|PIN|bank|accountReference)"/);await ready(h,{checkDate:'2026-12-10'});assert.equal(h.calls[0][0].registrationProgress.councilId,council);assert.equal(h.calls[0][1].storageConsent,false);assert.equal(h.calls[0][1].identityScope,null);assert.equal(h.calls[0][0].due,'2026-12-10');assert.match(h.toasts[0],/tab only/);}
 const secure=harness({storage:true});secure.flow.open();await ready(secure);assert.equal(secure.calls[0][1].storageConsent,true);
});
test('recorded registration and post check become a reviewed editable chase; copy never records sending',async()=>{
 const h=harness();h.flow.open();await ready(h,{eventKind:'registered',eventDate:'2026-12-01',eventReference:'SYNTHETIC-REG',actualEvent:true});await ready(h,{eventKind:'post-checked',eventDate:'2026-12-02',eventNote:'No first bill in my post',actualEvent:true});h.click('registration-generate');assert.match(h.form.elements.draft.value,/2026-12-01, reference SYNTHETIC-REG/);assert.match(h.form.elements.draft.value,/No first bill in my post/);assert.equal(h.form.elements.reviewed.checked,false);await h.click('registration-copy');assert.equal(h.copies.length,0);fill(h,{reviewed:true});await h.click('registration-copy');assert.equal(h.copies.length,1);assert.equal(h.calls.length,2);
 await ready(h,{eventKind:'chased',eventDate:'2026-12-03',actualEvent:true});assert.equal(h.calls[2][0].registrationProgress.events.at(-1).snapshot.draft,h.copies[0]);assert.equal(h.calls[2][0].status,'Awaiting council');
});
test('generating a new draft requires explicit replacement and does not silently discard custom text',()=>{
 const h=harness();h.flow.open();fill(h,{...details,draft:'My exact edited wording',reviewed:true});h.click('registration-generate');assert.equal(h.form.elements.draft.value,'My exact edited wording');assert.match(h.error(),/Confirm replacement/);fill(h,{replaceDraft:true});h.click('registration-generate');assert.match(h.form.elements.draft.value,/do not have a confirmed registration date/);assert.equal(h.form.elements.reviewed.checked,false);
});
test('reply reference never closes the case; explicit actual received-reference event is required',async()=>{
 const h=harness();h.flow.open();await ready(h,{eventKind:'reply',eventDate:'2026-12-02',eventReference:'ACK-ONLY',actualEvent:true});assert.equal(h.calls[0][0].status,'Needs you');await ready(h,{eventKind:'reference-received',eventDate:'2026-12-03',eventReference:'SYNTHETIC-ACCOUNT'});assert.equal(h.calls.length,1);assert.match(h.error(),/actually happened/);fill(h,{actualEvent:true});await h.submit();assert.equal(h.calls[1][0].status,'Done');assert.match(h.panel.innerHTML,/does not mean the bill is paid/);
});
test('failed save retains exact draft, event fields, original case and retry id',async()=>{
 let success=false;const h=harness({onSave:async()=>success});h.flow.open();await ready(h,{draft:'Exact synthetic draft',eventKind:'chased',eventDate:'2026-12-01',actualEvent:true,eventNote:'Actual chase note'});assert.match(h.error(),/not confirmed/);assert.equal(h.form.elements.draft.value,'Exact synthetic draft');assert.equal(h.form.elements.eventNote.value,'Actual chase note');const first=h.calls[0];success=true;await h.submit();assert.equal(h.calls[1][0].registrationProgress.events[0].id,first[0].registrationProgress.events[0].id);assert.equal(h.calls[1][1].originalCase,null);
});
test('stale identity, changed council and late callbacks cannot overwrite a new resident panel',async()=>{
 for(const mode of ['scope','council']){const h=harness();h.flow.open();fill(h,{...details,reviewed:true});if(mode==='scope')h.setScope(scopeB);else h.setCouncil('southwark');await h.submit();assert.equal(h.calls.length,0);}
 let release;const h=harness({onSave:()=>new Promise(resolve=>release=resolve)});h.flow.open();const pending=ready(h);h.setScope(scopeB);h.flow.open();const panel=h.panel;release(true);await pending;assert.equal(h.panel,panel);assert.equal(h.toasts.length,0);assert.equal(h.form.elements.address.value,'');
});
test('edits invalidate confirmation, future event and unspecific event fields are retained without a write',async()=>{
 const h=harness();h.flow.open();fill(h,{...details,reviewed:true,eventKind:'registered',eventDate:'2026-12-05',actualEvent:true});h.form.events.change({target:{name:'eventDate'}});assert.equal(h.form.elements.reviewed.checked,false);assert.equal(h.form.elements.actualEvent.checked,false);fill(h,{reviewed:true,actualEvent:true});await h.submit();assert.equal(h.calls.length,0);assert.match(h.error(),/no later than today/);fill(h,{eventKind:'',eventDate:'2026-12-01'});await h.submit();assert.equal(h.calls.length,0);assert.match(h.error(),/Choose the actual event/);assert.equal(h.form.elements.eventDate.value,'2026-12-01');h.flow.clear();assert(h.panel.cleared);
});
test('old registration case opens without fabricated provenance and preserves existing urgent facts and evidence',async()=>{
 const item={id:'synthetic-old',type:'registration',title:'Original registration',status:'Awaiting council',due:'2026-12-07',dateKind:'notice',deadline:'2026-12-07',hearingDate:'2026-12-09',urgent:true,notes:'Original receipt evidence link',logs:[{date:'2026-11-01',text:'Original registration note'}]};const h=harness();h.flow.open(item);assert.equal(h.form.elements.checkDate.value,'');h.click('registration-generate');assert.match(h.form.elements.draft.value,/do not have a confirmed registration date/);await ready(h,{checkDate:'2026-12-12'});const next=h.calls[0][0];assert.deepEqual(next.logs,item.logs);assert.equal(next.notes,item.notes);assert.equal(next.deadline,item.deadline);assert.equal(next.due,item.deadline);assert.deepEqual(h.calls[0][1].originalCase,item);
});


test('reviewed bill picker changes only allowed current controls, clears review and never saves or overwrites the request',()=>{
 const bindings=[],h=harness({billAutofill:{bind(options){bindings.push(options);return {clear(){}};}}});h.flow.open();const binding=bindings.at(-1),form=h.form;
 assert(binding);assert.equal(binding.councilId,'newham');assert.deepEqual(Array.from(binding.targets,target=>target.field),Object.keys({"address": "22 Synthetic Property", "postcode": "E1 1AA"}));
 if(form.elements.draft)form.elements.draft.value='Exact synthetic request retained';form.elements.reviewed.checked=true;const original=binding.read();
 assert.equal(binding.apply({"address": "22 Synthetic Property", "postcode": "E1 1AA"}),true);for(const [key,value]of Object.entries({"address": "22 Synthetic Property", "postcode": "E1 1AA"}))assert.equal(form.elements[key].value,value);
 assert.equal(form.elements.reviewed.checked,false);if(form.elements.draft)assert.equal(form.elements.draft.value,'Exact synthetic request retained');assert.equal(h.calls.length,0);
 assert.equal(binding.apply({deadline:'2026-12-09'}),false);assert.notEqual(binding.read().__form,original.__form);
 h.setScope(scopeB);const retained=binding.read();assert.equal(binding.apply({"address": "22 Synthetic Property", "postcode": "E1 1AA"}),false);assert.deepEqual(binding.read(),retained);assert.equal(h.calls.length,0);
});

function incomingMove(councilId='newham') {
 let record=reviewMovingDetails(createMovingRecord({id:'20000000-0000-4000-8000-000000000001',fromCouncil:councilId==='newham'?'southwark':'newham',toCouncil:councilId,details:{oldAddress:'9 Synthetic Old Road',newAddress:'1 Synthetic Road',newPostcode:'E1 1AA',moveInDate:'2026-11-01',moveOutDate:'2026-10-31',otherAdults:'DO NOT INCLUDE OTHER ADULTS'}}));
 record=recordMovingOutcome(record,'incoming',{id:'20000000-0000-4000-8000-000000000002',kind:'reported',recordedOn:'2026-11-02',reference:'SYNTHETIC-REPORT'},day);
 return recordMovingOutcome(record,'incoming',{id:'20000000-0000-4000-8000-000000000003',kind:'acknowledged',recordedOn:'2026-11-03',reference:'SYNTHETIC-ACK',note:'Acknowledged receipt'},day);
}
test('explicit incoming move selection reuses dates and acknowledgement without inventing events or exposing other fields',async()=>{
 for(const council of ['newham','southwark']) {
  const move=incomingMove(council),original=structuredClone(move),h=harness({getMoves:()=>[move]});h.setCouncil(council);h.flow.open();
  assert.equal(h.form.elements.movingSource.value,'');fill(h,{...details,movingSource:move.id});h.click('registration-generate');
  assert.match(h.form.elements.draft.value,/Draft prepared: 2026-12-04/);assert.match(h.form.elements.draft.value,/report was recorded on 2026-11-02, reference SYNTHETIC-REPORT/);assert.match(h.form.elements.draft.value,/acknowledgement on 2026-11-03, reference SYNTHETIC-ACK/);assert.doesNotMatch(h.form.elements.draft.value,/DO NOT INCLUDE OTHER ADULTS|9 Synthetic Old Road/);
  fill(h,{reviewed:true});await h.submit();assert.equal(h.calls[0][0].registrationProgress.events.length,0);assert.equal(h.calls[0][0].status,'Needs you');assert.deepEqual(h.calls[0][1].originalMovingRecord,original);assert.deepEqual(move,original);
 }
});
test('wrong-council, unreported and received-bill moves are not offered; changed source or session blocks writing',async()=>{
 let moves=[incomingMove('southwark')],epoch=0;const h=harness({getMoves:()=>moves,getSessionEpoch:()=>epoch});h.flow.open();assert.doesNotMatch(h.panel.innerHTML,/SYNTHETIC-ACK/);
 moves=[incomingMove()];moves[0].followUps.firstBillReceived=true;h.flow.open();assert.doesNotMatch(h.panel.innerHTML,/SYNTHETIC-ACK/);
 moves=[incomingMove()];h.flow.open();fill(h,{...details,movingSource:moves[0].id});h.click('registration-generate');const draft=h.form.elements.draft.value;
 moves[0].legs.incoming.checkDate='2026-12-09';fill(h,{reviewed:true});await h.submit();assert.equal(h.calls.length,0);assert.match(h.error(),/moving report changed/);assert.equal(h.form.elements.draft.value,draft);
 h.flow.open();fill(h,{...details,reviewed:true});epoch++;await h.submit();assert.equal(h.calls.length,0);
});
test('moving chase rejects malformed, wrong-council and future sources, labels changed historical details and ignores outgoing references',()=>{
 const move=incomingMove(),value={...model.freshRegistrationProgress('newham'),...details},old=structuredClone(move);
 for(const bad of [{}, {...move,toCouncil:'southwark'}])assert.throws(()=>model.registrationChaseDraft(value,{movingRecord:bad,now:day}),/incoming move/);
 assert.equal(model.registrationMovingSource(move,'newham','2026-11-01'),null);
 const changed=structuredClone(move);changed.details.newAddress='3 Changed Synthetic Street';changed.revision++;changed.reviewed=false;
 const draft=model.registrationChaseDraft(value,{movingRecord:changed,now:day});assert.match(draft,/current details differ/);assert.match(draft,/for 1 Synthetic Road/);assert.deepEqual(move,old);
 const received=structuredClone(move);received.followUps.firstBillReceived=true;assert.throws(()=>model.registrationChaseDraft(value,{movingRecord:received,now:day}),/received/);
 const withoutIncoming=structuredClone(move);withoutIncoming.legs.outgoing=withoutIncoming.legs.incoming;withoutIncoming.legs.incoming={checkDate:'',entries:[]};assert.equal(model.registrationMovingSource(withoutIncoming,'newham',day),null);
});

test('confirmed optional secure saving updates consent scope and leaves registration editable',async()=>{
 const h=harness({onSave:async()=>{h.setStorage(true);return true;}});h.flow.open();
 await ready(h,{storageConsent:true});assert.equal(h.calls.length,1);assert.match(h.toasts[0],/saved securely/);
 assert.equal(h.form.elements.storageConsent.checked,true);assert.equal(h.form.elements.address.disabled,false);
 await ready(h,{checkDate:'2026-12-11'});assert.equal(h.calls.length,2);assert.equal(h.calls[1][1].expectedStorageConsent,true);
});
