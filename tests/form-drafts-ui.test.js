import test from 'node:test';
import assert from 'node:assert/strict';
import {initFormDrafts} from '../dist/form-drafts-ui.js';
import {formDraftBaseSignature} from '../dist/form-drafts.js';
const owner='a'.repeat(64),other='b'.repeat(64);
const fields=()=>({kind:'',intent:'',what:'',outcome:'',contactDate:'',deadline:'',checkDate:'',reference:'',confirmation:'unsure',noticeStage:'',hearingDate:'',followUp:false,evidence:[],draft:'',contactNote:'',mode:'facts'});
function element(){return {isConnected:true,checked:false,textContent:'',listeners:{},nodes:{},addEventListener(type,fn){this.listeners[type]=fn;},querySelector(selector){return this.nodes[selector]||null;},replaceChildren(){this.nodes={};},set innerHTML(value){this.html=value;this.nodes={};for(const[name]of value.matchAll(/data-form-draft-[a-z]+/g))this.nodes['['+name+']']=element();},get innerHTML(){return this.html||'';}};}
function harness(t,{stored=null,base=null,secure=true,save,remove,delay=100000}={}){
 let scope=owner,currentFields=fields(),saved=stored?structuredClone(stored):null;const host=element(),writes=[],deletes=[];
 const controller=initFormDrafts({getDraft:()=>saved?structuredClone(saved):null,getIdentityScope:()=>scope,hasStorageConsent:()=>secure,delay,onSave:async(candidate,metadata)=>{writes.push(structuredClone({candidate,metadata}));if(save)return save(candidate,metadata);saved=structuredClone(candidate);return structuredClone(candidate);},onDelete:async(candidate,metadata)=>{deletes.push(structuredClone({candidate,metadata}));if(remove)return remove(candidate,metadata);saved=null;return true;}});
 const bind=()=>controller.bind({kind:'issue',councilId:'newham',recordId:base?.id||'',baseRecord:base,host,read:()=>structuredClone(currentFields),restore:next=>{currentFields=structuredClone(next);return true;}});
 const binding=bind();t.after(()=>controller.clear());
 return {binding,controller,host,writes,deletes,get fields(){return currentFields;},get saved(){return saved;},get status(){return host.querySelector('[data-form-draft-status]').textContent;},setStored:value=>saved=structuredClone(value),scope:value=>scope=value,click:selector=>host.querySelector('[data-form-draft-recovery]').querySelector(selector).listeners.click(),recovery:()=>host.querySelector('[data-form-draft-recovery]')};
}
const savedDraft=async(base=null,patch={})=>({version:1,kind:'issue',councilId:'newham',recordId:base?.id||'',baseSignature:await formDraftBaseSignature(base),updatedAt:'2026-12-04T12:00:00.000Z',fields:{...fields(),what:'Unfinished synthetic typing',...patch}});
test('unfinished and invalid partial facts save without review or canonical submission, then explicitly restore after reopening',async t=>{
 const h=harness(t);await h.binding.ready;h.fields.what='A partly typed enquiry';h.fields.deadline='2026-1';h.binding.changed();assert(await h.binding.flush());assert.equal(h.writes.length,1);assert.equal(h.saved.fields.deadline,'2026-1');assert.equal(h.saved.fields.kind,'');assert.equal(Object.hasOwn(h.saved.fields,'reviewed'),false);assert.match(h.status,/saved securely/);
 const reopened=harness(t,{stored:h.saved});await reopened.binding.ready;assert.equal(reopened.fields.what,'');reopened.click('[data-form-draft-restore]');assert.equal(reopened.fields.what,'A partly typed enquiry');assert.equal(reopened.fields.deadline,'2026-1');assert.equal(reopened.writes.length,0);
});
test('debounced typing saves latest text once; refusal and changed identity send no write',async t=>{
 const h=harness(t,{delay:10});await h.binding.ready;h.fields.what='First';h.binding.changed();h.fields.what='Latest';h.binding.changed();await new Promise(resolve=>setTimeout(resolve,30));assert.equal(h.writes.length,1);assert.equal(h.saved.fields.what,'Latest');
 const refused=harness(t,{secure:false});await refused.binding.ready;refused.fields.what='Tab only';refused.binding.changed();assert(await refused.binding.flush());assert.equal(refused.writes.length,0);assert.match(refused.status,/only in this tab/);
 const stale=harness(t);await stale.binding.ready;stale.fields.what='Old resident';stale.binding.changed();stale.scope(other);assert.equal(await stale.binding.flush(),false);assert.equal(stale.writes.length,0);
});
test('typing during an in-flight save is captured by a second exact-expected-draft save before flush returns',async t=>{
 let release;const h=harness(t,{save:async candidate=>{if(!release)return new Promise(resolve=>{release=()=>{h.setStored(candidate);resolve(structuredClone(candidate));};});h.setStored(candidate);return structuredClone(candidate);}});await h.binding.ready;h.fields.what='First text';h.binding.changed();const pending=h.binding.flush();while(!release)await new Promise(resolve=>setTimeout(resolve,0));h.fields.what='Later text';h.binding.changed();release();assert(await pending);assert.equal(h.writes.length,2);assert.equal(h.writes[1].metadata.expectedDraft.fields.what,'First text');assert.equal(h.saved.fields.what,'Later text');
});
test('confirmed readback of an uncertain save advances its expected draft without overwriting newer typing',async t=>{
 let failed=true;const h=harness(t,{save:async candidate=>{if(failed)return false;h.setStored(candidate);return structuredClone(candidate);}});await h.binding.ready;h.fields.what='Attempted first';h.binding.changed();assert.equal(await h.binding.flush(),false);const attempted=h.writes[0].candidate;h.fields.what='Newer unsaved text';h.binding.changed();h.setStored(attempted);failed=false;assert(await h.binding.flush());assert.deepEqual(h.writes[1].metadata.expectedDraft,attempted);assert.equal(h.saved.fields.what,'Newer unsaved text');
});
test('changed case base and unknown remote draft prevent automatic overwrite; manual recovery retains exact text',async t=>{
 const base={id:'case-one',notes:'Original'},stored=await savedDraft(base);const h=harness(t,{stored,base:{...base,notes:'Changed elsewhere'}});await h.binding.ready;assert.equal(h.recovery().querySelector('[data-form-draft-restore]'),null);assert.match(h.recovery().innerHTML,/Unfinished synthetic typing/);h.fields.what='Current screen';h.binding.changed();assert.equal(await h.binding.flush(),false);assert.equal(h.writes.length,0);
 const remote=harness(t);await remote.binding.ready;remote.fields.what='Local text';remote.binding.changed();remote.setStored(await savedDraft());assert.equal(await remote.binding.flush(),false);assert.equal(remote.writes.length,0);assert.equal(remote.fields.what,'Local text');remote.click('[data-form-draft-restore]');assert.equal(remote.fields.what,'Local text');assert.match(remote.status,/Confirm replacement/);
});
test('failed discard preserves saved draft and current text; confirmed discard does not clear typed fields',async t=>{
 let removeOK=false;const h=harness(t,{stored:await savedDraft(),remove:async()=>{if(!removeOK)return false;h.setStored(null);return true;}});await h.binding.ready;h.fields.what='Keep this local typing';assert.equal(await h.binding.discard(),false);assert.equal(h.fields.what,'Keep this local typing');assert.match(h.status,/not confirmed discarded/);assert(h.recovery().querySelector('[data-form-draft-restore]'));removeOK=true;assert(await h.binding.discard());assert.equal(h.fields.what,'Keep this local typing');assert.equal(h.saved,null);assert.equal(h.deletes.length,2);
});
test('detaching during save prevents late callbacks and removes later scheduled writes',async t=>{
 let release;const h=harness(t,{save:()=>new Promise(resolve=>release=resolve)});await h.binding.ready;h.fields.what='Before detach';h.binding.changed();const pending=h.binding.flush();while(!release)await new Promise(resolve=>setTimeout(resolve,0));h.binding.detach();release(h.writes[0].candidate);assert.equal(await pending,false);h.binding.changed();assert.equal(h.writes.length,1);
});
test('user-close flush saves latest typing before debounce and keeps failed typing open; unopened recovery needs no discard',async t=>{
 const h=harness(t);await h.binding.ready;h.fields.what='Typed then immediately closed';h.binding.changed();assert(await h.controller.flushCurrent());assert.equal(h.saved.fields.what,'Typed then immediately closed');assert.equal(h.writes.length,1);
 const fail=harness(t,{save:async()=>false});await fail.binding.ready;fail.fields.what='Must remain open';fail.binding.changed();assert.equal(await fail.controller.flushCurrent(),false);assert.equal(fail.fields.what,'Must remain open');
 const recovery=harness(t,{stored:await savedDraft()});await recovery.binding.ready;assert(await recovery.controller.flushCurrent());assert.equal(recovery.deletes.length,0);assert.equal(recovery.writes.length,0);
});
test('remote deletion keeps typing and offers explicit new draft creation instead of permanently blocking saves',async t=>{
 const h=harness(t);await h.binding.ready;h.fields.what='Saved first';h.binding.changed();assert(await h.binding.flush());h.fields.what='Local after deletion';h.binding.changed();h.setStored(null);assert.equal(await h.binding.flush(),false);assert.equal(h.writes.length,1);h.click('[data-form-draft-restart]');assert(await h.binding.flush());assert.equal(h.writes.length,2);assert.equal(h.writes[1].metadata.expectedDraft,null);assert.equal(h.saved.fields.what,'Local after deletion');
});
test('refusing encrypted storage still warns on refresh for unfinished typing without making a write',async t=>{
 const priorAdd=globalThis.addEventListener,priorRemove=globalThis.removeEventListener;let handler;
 globalThis.addEventListener=(type,fn)=>{if(type==='beforeunload')handler=fn;};globalThis.removeEventListener=()=>{};
 t.after(()=>{globalThis.addEventListener=priorAdd;globalThis.removeEventListener=priorRemove;});
 const h=harness(t,{secure:false});await h.binding.ready;let warnings=0;handler({preventDefault(){warnings++;}});assert.equal(warnings,0);h.fields.what='Unsaved without consent';h.binding.changed();const event={preventDefault(){warnings++;}};handler(event);assert.equal(warnings,1);assert.equal(event.returnValue,'');assert.equal(h.writes.length,0);h.scope(other);handler({preventDefault(){warnings++;}});assert.equal(warnings,1);
});
