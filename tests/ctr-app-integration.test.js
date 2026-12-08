import {installCasePreparationSaves} from './helpers/preparation-saves.js';
import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {freshCtrPreparation,updateCtrPreparation,ctrPreparationCase} from '../dist/ctr-preparation.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8'),owner='a'.repeat(64),other='b'.repeat(64);
const slice=(start,end)=>source.slice(codeIndex(source,start),codeIndex(source,end));
function harness({save,secure=true}={}){
 const calls=[],state=freshState(false),store={identityScope:owner,revision:'r1',async save(candidate){calls.push(structuredClone(candidate));return save?save(candidate):{workspace:structuredClone(candidate),identityScope:this.identityScope};}};
 const runtime=vm.createContext({state,storageConsent:secure,privateLocked:false,storageLoading:false,storageBusy:false,pendingWorkspaceWrite:null,storageWarning:'',workspaceStore:store,workspaceFormSignature:()=> 'synthetic-form',structuredClone,isValidState,isValidStateTransition,ctrPreparationCase,toast(){},render(){},$:()=>({disabled:false})});
 installCasePreparationSaves(runtime);
 vm.runInContext('const account=()=>state.accounts[state.council];'+slice('async function saveCtrPreparation(','async function saveRegistrationProgress(')+slice('async function commitJourneyWorkspace(','async function saveMovingJourney('),runtime);
 return {runtime,store,calls};
}
const item=councilId=>ctrPreparationCase(updateCtrPreparation(freshCtrPreparation(councilId),{stage:'new',accountReady:'no',topics:['income'],checkDate:'2026-12-12'}),null,'synthetic-ctr');
const meta=(councilId,originalCase=null)=>({identityScope:owner,councilId,originalCase,storageConsent:true});
test('both boroughs persist reviewed CTR preparation atomically without creating claim or award facts',async()=>{
 for(const councilId of ['newham','southwark']){const h=harness();h.runtime.state.council=councilId;const next=item(councilId);assert.equal(await h.runtime.saveCtrPreparation(next,meta(councilId)),true);assert.equal(h.calls.length,1);assert.deepEqual(h.runtime.state.accounts[councilId].cases[0],next);assert.equal(next.status,'Needs you');assert.equal(h.runtime.state.accounts[councilId].profile.referenceReady,false);assert.equal(h.runtime.pendingWorkspaceWrite,null);assert.equal(isValidState(h.runtime.state),true);}
});
test('CTR callback rejects stale identity, council, original case and unrelated case mutations before any write',async()=>{
 for(const metadata of [null,{...meta('newham'),identityScope:null},{...meta('newham'),identityScope:other},meta('southwark'),{...meta('newham'),originalCase:{id:'stale'}}]){const h=harness();assert.equal(await h.runtime.saveCtrPreparation(item('newham'),metadata),false);assert.equal(h.calls.length,0);}
 const h=harness(),old={...item('newham'),notes:'Resident notes',deadline:'2026-12-07',due:'2026-12-07',logs:[{date:'2026-12-01',text:'Existing contact'}]};h.runtime.state.accounts.newham.cases.push(old);const next=ctrPreparationCase(updateCtrPreparation(old.ctrPreparation,{topics:['household']}),old,old.id);const bad=structuredClone(next);bad.logs=[];assert.equal(await h.runtime.saveCtrPreparation(bad,meta('newham',old)),false);assert.equal(h.calls.length,0);assert.equal(await h.runtime.saveCtrPreparation(next,meta('newham',old)),true);assert.equal(h.runtime.state.accounts.newham.cases[0].due,old.due);assert.deepEqual(h.runtime.state.accounts.newham.cases[0].logs,old.logs);
});
test('interrupted CTR save retains pending candidate without replacing current resident records',async()=>{
 const h=harness({save:async()=>{throw new Error('Synthetic interrupted connection');}}),next=item('newham'),before=structuredClone(h.runtime.state);assert.equal(await h.runtime.saveCtrPreparation(next,meta('newham')),false);assert.deepEqual(h.runtime.state,before);assert.deepEqual(h.runtime.pendingWorkspaceWrite.workspace.accounts.newham.cases[0],next);assert.match(h.runtime.storageWarning,/interrupted/);
});
test('late successful CTR save cannot adopt its response into another resident workspace',async()=>{
 let release,started;const begun=new Promise(resolve=>started=resolve),h=harness({save:candidate=>{started();return new Promise(resolve=>release=()=>resolve({workspace:candidate,identityScope:owner}));}});const pending=h.runtime.saveCtrPreparation(item('newham'),meta('newham'));await begun;const replacement=freshState(false);replacement.council='southwark';h.runtime.state=replacement;h.store.identityScope=other;release();assert.equal(await pending,false);assert.strictEqual(h.runtime.state,replacement);assert.equal(h.runtime.state.accounts.newham.cases.length,0);
});
test('authenticated storage refusal keeps preparation in the tab and sends no encrypted write',async()=>{
 const h=harness({secure:false});assert.equal(await h.runtime.saveCtrPreparation(item('newham'),{...meta('newham'),storageConsent:false}),true);assert.equal(h.calls.length,0);assert.equal(h.runtime.state.accounts.newham.cases.length,1);assert.match(h.runtime.storageWarning,/only in this tab/);
});
