import {installCasePreparationSaves} from './helpers/preparation-saves.js';
import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {freshCorrespondence,recordCorrespondence,correspondenceCase} from '../dist/correspondence-model.js';
import {createCasePack} from '../dist/case-pack.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8'),owner='a'.repeat(64),other='b'.repeat(64),now='2026-12-04';
const original=()=>({id:'synthetic-case',type:'query',title:'Synthetic disputed charge',status:'Awaiting council',due:'2026-12-10',deadline:'2026-12-10',dateKind:'notice',urgent:false,notes:'Synthetic evidence only',logs:[]});
const reply=()=>recordCorrespondence(freshCorrespondence(),{id:'11111111-1111-4111-8111-111111111111',receivedOn:'2026-12-02',channel:'email',text:'Synthetic acknowledgement; decision not made.',reference:'SYNTHETIC-ACK',documentId:'',outgoingDraft:''},now);
function harness(save){
 const state=freshState(false);state.accounts.newham.cases.push(original());const calls=[],store={identityScope:owner,revision:'r1',reset(){},async save(candidate){calls.push(candidate);return save?save(candidate):{workspace:structuredClone(candidate),identityScope:owner};}};
 const runtime=vm.createContext({state,storageConsent:true,privateLocked:false,storageLoading:false,storageBusy:false,storageWarning:'',pendingWorkspaceWrite:null,workspaceFormSignature:()=> 'synthetic-form',workspaceStore:store,structuredClone,isValidState,isValidStateTransition,correspondenceCase,toast(){},render(){},$:()=>({disabled:false})});
 installCasePreparationSaves(runtime);
 vm.runInContext('const account=()=>state.accounts[state.council];'+source.slice(codeIndex(source,'async function commitJourneyWorkspace('),codeIndex(source,'refundFlow=initRefund(')),runtime);
 vm.runInContext(source.slice(codeIndex(source,'async function getCorrespondenceDocuments('),codeIndex(source,'async function getSavedMovingReference(')),runtime);return {runtime,store,calls};
}
const metadata={identityScope:owner,councilId:'newham',originalCase:original(),storageConsent:true};
test('reply save preserves notice deadlines and other council data, rejecting stale case and identity',async()=>{
 const h=harness(),next=correspondenceCase(reply(),original()),otherCouncil=structuredClone(h.runtime.state.accounts.southwark);
 assert.equal(await h.runtime.saveCorrespondenceCase(next,{...metadata,identityScope:other}),false);assert.equal(await h.runtime.saveCorrespondenceCase(next,{...metadata,councilId:'southwark'}),false);assert.equal(h.calls.length,0);
 assert(await h.runtime.saveCorrespondenceCase(next,metadata));assert.equal(h.runtime.state.accounts.newham.cases[0].deadline,'2026-12-10');assert.equal(h.runtime.state.accounts.newham.cases[0].status,'Awaiting council');assert.deepEqual(h.runtime.state.accounts.southwark,otherCouncil);
 assert.equal(await h.runtime.saveCorrespondenceCase(next,metadata),false);assert.equal(h.calls.length,1);
});
test('failed reply save preserves original state and protects exact readback candidate',async()=>{
 const h=harness(async()=>{throw new Error('Synthetic interrupted reply save');}),before=structuredClone(h.runtime.state),next=correspondenceCase(reply(),original());
 assert.equal(await h.runtime.saveCorrespondenceCase(next,metadata),false);assert.deepEqual(h.runtime.state,before);assert.equal(h.runtime.pendingWorkspaceWrite.workspace.accounts.newham.cases[0].correspondence.entries.length,1);assert.equal(h.runtime.pendingWorkspaceWrite.expectedRevision,'r1');
});
test('late reply response cannot restore a previous resident case',async()=>{
 let release,started;const waiting=new Promise(resolve=>{started=resolve;});const h=harness(candidate=>{started();return new Promise(resolve=>{release=()=>resolve({workspace:candidate,identityScope:owner});});});
 const pending=h.runtime.saveCorrespondenceCase(correspondenceCase(reply(),original()),metadata);await waiting;const next=freshState(false);h.runtime.state=next;h.store.identityScope=other;release();assert.equal(await pending,false);assert.strictEqual(h.runtime.state,next);
});
test('archive picker reveals only ready documents already attached to this resident council and case',async()=>{
 const h=harness(),doc={id:'22222222-2222-4222-8222-222222222222',status:'ready',council:'newham',caseId:'synthetic-case',metadata:{documentType:'confirmation'}};
 h.runtime.fetch=async()=>({ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>({identityScope:owner,documents:[doc,{...doc,id:'33333333-3333-4333-8333-333333333333',council:'southwark'},{...doc,id:'44444444-4444-4444-8444-444444444444',caseId:'another-case'},{...doc,id:'55555555-5555-4555-8555-555555555555',status:'pending'}]})});
 const result=await h.runtime.getCorrespondenceDocuments({identityScope:owner,councilId:'newham',caseId:'synthetic-case'});assert.deepEqual(result.documents,[doc]);
 h.runtime.fetch=async()=>({ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>({identityScope:other,documents:[doc]})});await assert.rejects(h.runtime.getCorrespondenceDocuments({identityScope:owner,councilId:'newham',caseId:'synthetic-case'}),/workspace changed/);
});
test('reply export includes exact received text, personal plan and original outgoing snapshot without claiming sending',()=>{
 const r=reply();r.nextAction='Check the synthetic decision';r.checkDate='2026-12-06';r.entries[0].outgoingDraft='Earlier synthetic request, not proof of sending';const pack=createCasePack({councilId:'newham',item:correspondenceCase(r,original()),exportedOn:now});
 assert(pack.includes('Synthetic acknowledgement; decision not made.'));assert(pack.includes('Earlier synthetic request, not proof of sending'));assert(pack.includes('2026-12-06'));assert(pack.includes('2026-12-10'));assert(pack.includes('No outgoing draft')===false);
});
