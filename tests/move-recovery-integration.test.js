import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {freshMoveRecovery,updateMoveRecovery,reviewMoveRecovery,recordMoveRecoveryEvent,moveRecoveryCase} from '../dist/move-recovery-model.js';
import {createCasePack} from '../dist/case-pack.js';
const now='2026-12-04',owner='a'.repeat(64),other='b'.repeat(64),source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
function record(){return reviewMoveRecovery(updateMoveRecovery(freshMoveRecovery('newham'),{oldAddress:'Synthetic old flat',accountReference:'SYNTHETIC-OLD',moveOutDate:'2026-11-01',tenancyEndDate:'2026-11-10',disputedFrom:'2026-11-11',disputedTo:'2026-11-30',referralOrganisation:'Synthetic collection organisation',referralReference:'SYNTHETIC-REF',evidence:['tenancy','referral-notice']}),undefined,now);}
const item=()=>moveRecoveryCase(record(),null,'synthetic-recovery',now);
function harness(save){
 const calls=[],store={identityScope:owner,revision:'r1',async save(candidate,options){calls.push({candidate,options});return save?save(candidate,store):{workspace:structuredClone(candidate),identityScope:owner};}};
 const runtime=vm.createContext({state:freshState(false),storageConsent:true,privateLocked:false,storageLoading:false,storageBusy:false,storageWarning:'',pendingWorkspaceWrite:null,workspaceFormSignature:()=> 'synthetic-form',workspaceStore:store,structuredClone,isValidState,isValidStateTransition,toast(){},render(){},$:()=>({disabled:false})});
 vm.runInContext('const account=()=>state.accounts[state.council];'+source.slice(codeIndex(source,'async function commitJourneyWorkspace('),codeIndex(source,'refundFlow=initRefund(')),runtime);return {runtime,store,calls};
}
const meta={identityScope:owner,councilId:'newham',originalCase:null,storageConsent:true};
test('recovery save binds old council, resident and original case without altering payments or other council',async()=>{
 const h=harness(),value=item(),before=structuredClone(h.runtime.state);
 assert.equal(await h.runtime.saveMoveRecoveryCase(value,{...meta,identityScope:other}),false);
 assert.equal(await h.runtime.saveMoveRecoveryCase(value,{...meta,councilId:'southwark'}),false);assert.equal(h.calls.length,0);
 assert(await h.runtime.saveMoveRecoveryCase(value,meta));assert.deepEqual(h.runtime.state.accounts.southwark,before.accounts.southwark);assert.deepEqual(h.runtime.state.accounts.newham.payments,before.accounts.newham.payments);
 assert.equal(await h.runtime.saveMoveRecoveryCase(value,meta),false);assert.equal(h.calls.length,1);
});
test('interrupted recovery save preserves original draft and installs exact-candidate readback guard',async()=>{
 const h=harness(async()=>{throw new Error('Synthetic interrupted save');}),before=structuredClone(h.runtime.state),value=item();
 assert.equal(await h.runtime.saveMoveRecoveryCase(value,meta),false);assert.deepEqual(h.runtime.state,before);assert.deepEqual(h.runtime.pendingWorkspaceWrite.workspace.accounts.newham.cases[0],value);assert.equal(h.runtime.pendingWorkspaceWrite.expectedRevision,'r1');
 assert.equal(await h.runtime.saveMoveRecoveryCase(value,meta),false);assert.equal(h.calls.length,1);
});
test('late response cannot restore previous resident recovery facts',async()=>{
 let release,started;const waiting=new Promise(resolve=>{started=resolve;});const h=harness(candidate=>{started();return new Promise(resolve=>{release=()=>resolve({workspace:candidate,identityScope:owner});});});
 const saving=h.runtime.saveMoveRecoveryCase(item(),meta);await waiting;const next=freshState(false);h.runtime.state=next;h.store.identityScope=other;release();assert.equal(await saving,false);assert.strictEqual(h.runtime.state,next);
});
test('selected recovery export retains original event facts and draft without unrelated council records',()=>{
 let value=record();const original=value.draft;value=recordMoveRecoveryEvent(value,{id:'11111111-1111-4111-8111-111111111111',kind:'reported',date:'2026-12-02',reference:'SYNTHETIC-SENT',note:'Synthetic resident report'},now);
 value=updateMoveRecovery(value,{draft:'Updated draft requiring review',disputedPence:5000});const c=moveRecoveryCase(value,null,'synthetic-recovery',now);const text=createCasePack({councilId:'newham',item:c,exportedOn:now});
 assert(text.includes(original));assert(text.includes('Updated draft requiring review'));assert(text.includes('SYNTHETIC-SENT'));assert(text.includes('£50.00'));assert(text.includes('No liability, debt ownership or recovery hold is inferred.'));assert.equal(c.status,'Draft');
 assert.throws(()=>createCasePack({councilId:'southwark',item:c,exportedOn:now}),/selected council/);
});
