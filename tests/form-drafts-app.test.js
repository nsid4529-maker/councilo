import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {isValidFormDraft,formDraftBaseSignature} from '../dist/form-drafts.js';
import {MOVING_DETAIL_LIMITS,MOVING_DATE_FIELDS} from '../dist/moving-model.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8'),scope='a'.repeat(64);
const start=codeIndex(source,'function getFormDraft('),end=codeIndex(source,'const formAgent=',start);
const draft=()=>({version:1,kind:'moving',councilId:'newham',recordId:'',baseSignature:'new',updatedAt:'2026-12-04T12:00:00.000Z',fields:{...Object.fromEntries([...Object.keys(MOVING_DETAIL_LIMITS),...MOVING_DATE_FIELDS].map(k=>[k,''])),fromCouncil:'newham',toCouncil:'southwark',tenure:'tenant',oldAddress:'Synthetic unfinished flat',email:'unfinished@'}});
function harness(save){
 const calls=[],store={identityScope:scope,revision:'r1',async save(candidate){calls.push(structuredClone(candidate));return save?save(candidate):{identityScope:scope,workspace:structuredClone(candidate)};}};
 const c=vm.createContext({state:freshState(false),residentReady:()=>true,privateLocked:false,storageLoading:false,storageBusy:false,storageConsent:true,pendingWorkspaceWrite:null,storageWarning:'',unsavedForm:true,workspaceStore:store,workspaceFormSignature:()=> 'typing',structuredClone,isValidState,isValidStateTransition,isValidFormDraft,formDraftBaseSignature,crypto:webcrypto,initFormDrafts:x=>x,window:{addEventListener(){}}});
 vm.runInContext('const account=()=>state.accounts[state.council];'+source.slice(start,end)+';globalThis.callbacks={saveFormDraft,deleteFormDraft};',c);
 return {c,calls,store};
}
const meta=()=>({identityScope:scope,councilId:'newham',expectedDraft:null,expectedRecord:null,storageConsent:true});
test('unfinished values save separately from reviewed facts and explicit discard uses the actual callback contract',async()=>{
 const h=harness(),value=draft(),before=structuredClone(h.c.state);
 assert.deepEqual(await h.c.callbacks.saveFormDraft(value,meta()),value);
 assert.equal(h.c.state.accounts.newham.formDrafts[0].fields.email,'unfinished@');
 assert.deepEqual(h.c.state.moves,before.moves);assert.deepEqual(h.c.state.accounts.newham.cases,before.accounts.newham.cases);
 assert.equal(h.c.unsavedForm,true);assert.equal(h.c.pendingWorkspaceWrite,null);
 assert.equal(await h.c.callbacks.deleteFormDraft(value,{...meta(),expectedDraft:value}),true);
 assert.equal(h.c.state.accounts.newham.formDrafts.length,0);assert.equal(h.calls.length,2);
});
test('draft autosave rejects storage refusal, wrong identity/council, stale draft and canonical record mismatch before writing',async()=>{
 for(const change of [h=>h.c.storageConsent=false,h=>h.store.identityScope='b'.repeat(64),h=>h.c.state.council='southwark',h=>h.c.state.accounts.newham.formDrafts=[draft()]]){const h=harness();change(h);assert.equal(await h.c.callbacks.saveFormDraft(draft(),meta()),false);assert.equal(h.calls.length,0);}
 const h=harness(),value=draft();value.recordId='missing';value.baseSignature='c'.repeat(64);assert.equal(await h.c.callbacks.saveFormDraft(value,meta()),false);assert.equal(h.calls.length,0);
});
test('late draft response cannot overwrite another resident or more recent workspace changes',async()=>{
 for(const identityChange of [true,false]){let resolve,started;const began=new Promise(r=>started=r),h=harness(candidate=>{started();return new Promise(r=>resolve=()=>r({identityScope:scope,workspace:candidate}));});const pending=h.c.callbacks.saveFormDraft(draft(),meta());await began;
 if(identityChange){h.store.identityScope='b'.repeat(64);h.c.state=freshState(false);}else h.c.state.accounts.newham.profile.reference='synthetic-newer';
 const before=structuredClone(h.c.state);resolve();assert.equal(await pending,false);assert.deepEqual(h.c.state,before);
 }
});
test('failed or uncertain response preserves a recoverable pending candidate and original workspace',async()=>{
 for(const save of [async()=>{throw new Error('Synthetic interruption');},async candidate=>({identityScope:scope,workspace:{...candidate,unexpected:true}})]){const h=harness(save),before=structuredClone(h.c.state);assert.equal(await h.c.callbacks.saveFormDraft(draft(),meta()),false);assert.deepEqual(h.c.state,before);assert.equal(h.c.pendingWorkspaceWrite.formDraft,true);assert.deepEqual(h.c.pendingWorkspaceWrite.workspace.accounts.newham.formDrafts[0],draft());assert.equal(h.c.storageBusy,false);}
});
test('completing a form clears only its exact current draft in the same atomic candidate',()=>{
 const h=harness(),value=draft();h.c.state.accounts.newham.formDrafts=[value];const candidate=structuredClone(h.c.state);
 assert.equal(h.c.removeCompletedFormDraft(candidate,{kind:'moving',councilId:'newham',expectedDraft:{...value,updatedAt:'2026-12-03T12:00:00.000Z'}},'moving',''),false);
 assert.equal(h.c.removeCompletedFormDraft(candidate,{kind:'moving',councilId:'newham',expectedDraft:value},'moving',''),true);
 assert.equal(candidate.accounts.newham.formDrafts.length,0);assert.equal(h.c.state.accounts.newham.formDrafts.length,1);
});
test('closing a form waits for draft confirmation and keeps failed or unrelated pending writes open',async()=>{
 const code=source.slice(codeIndex(source,'async function closeResidentDialog('),codeIndex(source,"$('#dialog-close').addEventListener",codeIndex(source,'async function closeResidentDialog(')));
 for(const [busy,draftPending,confirmed,expected] of [[false,false,true,1],[false,false,false,0],[true,false,true,0],[true,true,true,1]]){
  let closed=0,flushed=0;const c=vm.createContext({storageBusy:busy,privateLocked:false,pendingWorkspaceWrite:draftPending?{formDraft:true}:null,formDrafts:{async flushCurrent(){flushed++;c.storageBusy=false;return confirmed;}},discardDialogEdits:()=>true,close:()=>closed++});vm.runInContext(code,c);await c.closeResidentDialog();assert.equal(closed,expected);assert.equal(flushed,busy&&!draftPending?0:1);
 }
});
