import {codeIncludes,codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshState} from '../dist/model.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8'),scope='a'.repeat(64),other='b'.repeat(64);
const chunk=source.slice(codeIndex(source,'function residentReady()'),codeIndex(source,'function workspaceFormSignature()'));
function harness({session={authenticated:true,identityScope:scope,authAvailable:true,authMode:'resident-oidc'},load,save}={}){
 const calls=[],listeners={},nodes=new Map(),node=key=>{if(!nodes.has(key))nodes.set(key,{open:false,hidden:false,inert:false,innerHTML:'',classList:{toggle(){}},getAttribute(){return '';}});return nodes.get(key);};
 const store={identityScope:null,reset(){const previous=this.identityScope;this.identityScope=null;if(previous)runtime.clearResidentSession();},async save(candidate,options){calls.push('save');return save?save(candidate,options):{identityScope:scope,storageConsent:true};}};
 const runtime=vm.createContext({residentAccess:{phase:'checking',identityScope:null,entered:false},authEpoch:0,authBusy:false,initialSavingChosen:false,storageBusy:false,storageLoading:true,privateLocked:false,initialised:true,quarantinedDialog:false,storageConsent:false,storageWarning:'',state:freshState(false),workspaceStore:store,structuredClone,AbortSignal,freshState,unsavedForm:false,pendingWorkspaceWrite:null,window:{addEventListener:(kind,fn)=>listeners[kind]=fn},$:node,document:{addEventListener:(kind,fn)=>listeners[kind]=fn},invalidateHelper:()=>calls.push('invalidate'),close(){node('#dialog').open=false;},render(){runtime.renderResidentGate();},clearFreeCheckSession:()=>calls.push('clear-free-check'),snapshot:{load:()=>calls.push('snapshot')},esc:x=>String(x),btn:(action,label)=>`<button data-action="${action}">${label}</button>`,fetch:async()=>{calls.push('session');return typeof session==='function'?session():{ok:true,status:200,json:async()=>session};},clearResidentSession(options={}){runtime.lastClearOptions=options;runtime.initialSavingChosen=false;runtime.residentAccess={phase:'signed-out',identityScope:null,entered:false};runtime.state=freshState(false);runtime.storageConsent=false;runtime.privateLocked=false;},async loadWorkspace(recheck,expected){calls.push('workspace');if(load)return load(runtime,expected);store.identityScope=expected;runtime.privateLocked=false;runtime.storageLoading=false;return true;}});
 vm.runInContext(chunk,runtime);return {runtime,calls,nodes,node,store,listeners};
}
test('anonymous session exposes only sign-in, never workspace or readings',async()=>{const h=harness({session:{authenticated:false,authAvailable:true,authMode:'resident-oidc'}});await h.runtime.checkResidentAccess();assert.equal(h.runtime.residentAccess.phase,'signed-out');assert.deepEqual(h.calls.filter(x=>x!=='invalidate'),['session']);assert.match(h.node('#main-content').innerHTML,/href="\/auth\/start"/);assert.equal(h.node('.sidebar').hidden,true);});
test('authenticated visitor must open workspace and explicitly choose storage, focus cannot skip choice',async()=>{const h=harness();await h.runtime.checkResidentAccess({open:false});assert.equal(h.runtime.residentAccess.phase,'welcome');assert(!h.calls.includes('workspace'));await h.runtime.checkResidentAccess({open:true});assert.equal(h.runtime.residentAccess.phase,'choice');assert(!h.calls.includes('snapshot'));await h.runtime.checkResidentAccess({recheck:true});assert.equal(h.runtime.residentAccess.phase,'choice');await h.runtime.chooseInitialSaving(false);assert.equal(h.runtime.residentAccess.phase,'ready');assert.equal(h.runtime.storageConsent,false);assert(!h.calls.includes('save'));});
test('explicit agreement saves once; existing consent does not ask again',async()=>{const h=harness();await h.runtime.checkResidentAccess({open:true});await h.runtime.chooseInitialSaving(true);assert.equal(h.runtime.storageConsent,true);assert.equal(h.runtime.residentAccess.phase,'ready');await h.runtime.checkResidentAccess({recheck:true});assert.equal(h.runtime.residentAccess.phase,'ready');assert.equal(h.calls.filter(x=>x==='save').length,1);});
test('failed sign-in check hides existing RAM without discarding it or loading private APIs',async()=>{const h=harness({session:async()=>{throw Error('offline');}});const state=h.runtime.state;state.accounts.newham.profile.tenure='tenant';h.runtime.residentAccess={phase:'ready',identityScope:scope,entered:true};await h.runtime.checkResidentAccess();assert.equal(h.runtime.residentAccess.phase,'error');assert.strictEqual(h.runtime.state,state);assert(!h.calls.includes('workspace'));assert.equal(h.node('.topbar').hidden,true);});
test('changed resident clears old state and requires fresh explicit Open',async()=>{const h=harness({session:{authenticated:true,identityScope:other}});h.runtime.residentAccess={phase:'ready',identityScope:scope,entered:true};h.store.identityScope=scope;const previous=h.runtime.state;await h.runtime.checkResidentAccess();assert.equal(h.runtime.residentAccess.phase,'welcome');assert.notStrictEqual(h.runtime.state,previous);assert.equal(h.runtime.residentAccess.identityScope,other);assert(!h.calls.includes('workspace'));});
test('late session response cannot reopen after explicit signout',async()=>{let release;const h=harness({session:()=>new Promise(r=>release=r)});const pending=h.runtime.checkResidentAccess({open:true});h.runtime.signOutLocally();release({ok:true,json:async()=>({authenticated:true,identityScope:scope})});await pending;assert.equal(h.runtime.residentAccess.phase,'signed-out');assert(!h.calls.includes('workspace'));});
test('capture handler stops feature actions while gated and keeps provider link native',()=>{const h=harness();let prevented=0,stopped=0;h.listeners.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action:'documents'}}:null},preventDefault(){prevented++;},stopImmediatePropagation(){stopped++;}});assert.equal(prevented,1);assert.equal(stopped,1);h.listeners.click({target:{closest:selector=>selector==='a[data-borough-auth]'?{getAttribute:()=>'/auth/start'}:null},preventDefault(){throw Error('native signin must not be intercepted');}});});
test('initial HTML hides private shell before JavaScript and signs out by native same-origin POST',()=>{const html=fs.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');assert.match(html,/<aside hidden inert class="sidebar"/);assert.match(html,/<header hidden inert class="topbar"/);assert.match(html,/<form id="borough-logout" action="\/auth\/logout" method="post" target="_top" hidden><\/form>/);assert.match(html,/<button type="submit" form="borough-logout"/);assert(!codeIncludes(source,'loadWorkspace().then(()=>snapshot.load())'));});

test('refresh warns for unfinished form or tab-only entries, never claims autosave',()=>{const h=harness();let warned=0;const event={preventDefault(){warned++;}};h.runtime.warnUnsavedWork(event);assert.equal(warned,0);h.runtime.unsavedForm=true;h.node('#dialog').open=true;h.runtime.warnUnsavedWork(event);assert.equal(warned,1);h.runtime.unsavedForm=false;h.node('#dialog').open=false;h.runtime.state.accounts.newham.profile.tenure='tenant';h.runtime.warnUnsavedWork(event);assert.equal(warned,2);h.runtime.storageConsent=true;h.runtime.warnUnsavedWork(event);assert.equal(warned,2);});
test('workspace readback from a different identity is rejected before adopting its contents',async()=>{const h=harness();h.runtime.isValidState=()=>true;h.runtime.initialised=false;const original=h.runtime.state;h.store.load=async()=>({identityScope:other,workspace:{private:'other resident'}});vm.runInContext(source.slice(codeIndex(source,'async function loadWorkspace('),codeIndex(source,'function badge(')),h.runtime);assert.equal(await h.runtime.loadWorkspace(false,scope),false);assert.equal(h.runtime.state.private,undefined);assert.notStrictEqual(h.runtime.state,original);});
test('actual session invalidation cancels an outstanding successful authentication probe',async()=>{let release,receiptClears=0,propertyClears=0,complaintClears=0,ombudsmanClears=0,preparationClears=[];const h=harness({session:()=>new Promise(r=>release=r)});Object.assign(h.runtime,{...Object.fromEntries(['bereavementFlow', 'overlapBillsFlow', 'arrangementFlow', 'supportOverpaymentFlow', 'discountRemovalFlow', 'caseProofFlow', 'formPreparationFlow', 'hardshipRequestFlow', 'disputeRouteFlow', 'careLeaverFlow', 'annexeDiscountFlow', 'messageCheckFlow', 'billRequestFlow', 'previousOccupierFlow'].map(name=>[name,{clear(){preparationClears.push(name);}}])),callImport:null,premiumFlow:null,paymentChange:null,paymentReceipts:{clear(){receiptClears++;}},costEstimate:null,arrearsTimeline:null,evidenceChecklist:null,ctrPreparationFlow:null,registrationFlow:null,complaintDraftFlow:{clear(){complaintClears++;}},ombudsmanFlow:{clear(){ombudsmanClears++;}},landlordReportFlow:null,propertyDiscountFlow:{clear(){propertyClears++;}},billHistory:null,newhamAccount:null,correspondence:null,feeReview:null,affordability:null,moveRecovery:null,flatmateLedger:null,caseExport:null,household:null,movingFlow:null,refundFlow:null,legacyMigration:null,documentArchive:null,initialised:false});vm.runInContext(source.slice(codeIndex(source,'function clearResidentSession('),codeIndex(source,'const workspaceStore=')),h.runtime);const pending=h.runtime.checkResidentAccess({open:true});h.runtime.clearResidentSession();release({ok:true,json:async()=>({authenticated:true,identityScope:scope})});await pending;assert.equal(h.runtime.residentAccess.phase,'signed-out');assert(!h.calls.includes('workspace'));assert.equal(h.runtime.authBusy,false);assert.equal(receiptClears,1);assert.equal(propertyClears,1);assert.equal(complaintClears,1);assert.equal(ombudsmanClears,1);assert.deepEqual(preparationClears,['bereavementFlow', 'overlapBillsFlow', 'arrangementFlow', 'supportOverpaymentFlow', 'discountRemovalFlow', 'caseProofFlow', 'formPreparationFlow', 'hardshipRequestFlow', 'disputeRouteFlow', 'careLeaverFlow', 'annexeDiscountFlow', 'messageCheckFlow', 'billRequestFlow', 'previousOccupierFlow']);});

 test('signed-out skip link can focus public main content without allowing other links or private actions',()=>{const h=harness();let prevented=0,stopped=0;const event=href=>({target:{closest:selector=>selector==='a.skip-link'?{getAttribute:()=>href}:null},preventDefault(){prevented++;},stopImmediatePropagation(){stopped++;}});h.listeners.click(event('#main-content'));assert.equal(prevented,0);assert.equal(stopped,0);h.listeners.click(event('/private'));assert.equal(prevented,1);assert.equal(stopped,1);assert(!h.calls.includes('workspace'));});

test('unconfigured sign-in offers the free check without a broken provider button', async () => {
  const h = harness({session: {authenticated: false, authAvailable: false, authMode: 'unconfigured'}});
  await h.runtime.checkResidentAccess();
  const html = h.node('#main-content').innerHTML;
  assert.match(html, /Account sign-in is not available yet/);
  assert.match(html, /href="\/free-check.html"/);
  assert.doesNotMatch(html, /href="\/auth\/start"/);
  assert(!h.calls.includes('workspace'));
});
test('configured sign-in needs no ChatGPT account and keeps council credentials separate', async () => {
  const h = harness({session: {authenticated: false, authAvailable: true, authMode: 'resident-oidc'}});
  await h.runtime.checkResidentAccess();
  const html = h.node('#main-content').innerHTML;
  assert.match(html, /Sign in to Councilo/);
  assert.match(html, /No ChatGPT account is needed/);
  assert.match(html, /never asks for your council password/);
  assert.doesNotMatch(source, /sign(?:in|out)-with-chatgpt/);
});
test('synthetic demo has an explicit demo workspace entry', async () => {
  const h = harness({session: {authenticated: true, identityScope: scope, authAvailable: false, authMode: 'synthetic-demo'}});
  await h.runtime.checkResidentAccess();
  assert.match(h.node('#main-content').innerHTML, /Open demo workspace/);
  assert(!h.calls.includes('workspace'));
});
test('native logout POST immediately clears private state without blocking submission', () => {
  const h = harness();
  h.runtime.residentAccess = {phase: 'ready', identityScope: scope, entered: true};
  h.runtime.state.accounts.newham.profile.tenure = 'tenant';
  const previous = h.runtime.state;
  let stopped = 0;
  h.listeners.submit({target: {id: 'borough-logout'}, stopImmediatePropagation() {stopped++;},
    preventDefault() {throw Error('logout must stay native');}});
  assert.equal(stopped, 1);
  assert.equal(h.runtime.residentAccess.phase, 'signed-out');
  assert.notStrictEqual(h.runtime.state, previous);
  assert.equal(h.node('.sidebar').hidden, true);
});

test('initial anonymous gate preserves free-check handoff but actual sign-out does not',async()=>{
 const h=harness({session:{authenticated:false,authAvailable:true}});await h.runtime.checkResidentAccess();
 assert.equal(h.runtime.lastClearOptions.initialGate,true);
 h.runtime.residentAccess.entered=true;h.runtime.residentAccess.identityScope=scope;h.store.identityScope=scope;
 await h.runtime.checkResidentAccess();assert.equal(h.runtime.lastClearOptions.initialGate,false);
 h.runtime.signOutLocally();assert.equal(h.runtime.lastClearOptions.initialGate,false);
});
