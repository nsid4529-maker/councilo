import {codeIncludes,codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {createMovingRecord,movingCaseUpdates,movingReportTracks,reviewMovingDetails,recordMovingOutcome,updateMovingDetails} from '../dist/moving-model.js';
import {freshRefund,refundCase} from '../dist/refund-model.js';
import {createFlatmateLedger,confirmFlatmateAgreement,addFlatmateContribution} from '../dist/flatmate-ledger.js';
import {COUNCILS} from '../dist/councils.js';

const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const functions=source.slice(codeIndex(source,'async function commitJourneyWorkspace('),codeIndex(source,'refundFlow=initRefund('));
const owner='a'.repeat(64),other='b'.repeat(64);
const move=()=>createMovingRecord({id:'11111111-1111-4111-8111-111111111111',fromCouncil:'newham',toCouncil:'southwark'});
function harness({encrypted=false,save}={}){
 const calls=[],state=freshState(false),control={disabled:false};
 const store={identityScope:owner,async save(candidate,options){calls.push({candidate:structuredClone(candidate),options});return save?save(candidate,store):{workspace:structuredClone(candidate),identityScope:store.identityScope};}};
 const runtime=vm.createContext({state,residentReady:()=>true,authEpoch:1,storageConsent:encrypted,privateLocked:false,storageLoading:false,storageBusy:false,storageWarning:'',pendingWorkspaceWrite:null,ctrPreparationFlow:null,registrationFlow:null,billHistory:null,household:null,flatmateLedger:null,moveRecovery:null,correspondence:null,feeReview:null,affordability:null,workspaceFormSignature:()=> 'synthetic-form',workspaceStore:store,structuredClone,isValidState,isValidStateTransition,movingCaseUpdates,movingReportTracks,COUNCILS,uid:()=> 'synthetic-household-case',today:()=> '2026-12-04',toast(){},render(){},$:()=>control});
 vm.runInContext('const account=()=>state.accounts[state.council];'+source.slice(codeIndex(source,'function getFormDraft('),codeIndex(source,'async function writeFormDraft('))+source.slice(codeIndex(source,'function removeCompletedFormDraft('),codeIndex(source,'const formAgent='))+functions+source.slice(codeIndex(source,'async function saveHouseholdProfile('),codeIndex(source,'household=initHousehold(')),runtime);
 return {runtime,store,calls,control};
}
test('a linked move reaches storage in one complete candidate and failed saving leaves local state intact',async()=>{
 const h=harness({save:async()=>{throw new Error('Synthetic storage failure');}}),before=structuredClone(h.runtime.state);
 assert.equal(await h.runtime.saveMovingJourney(move(),{identityScope:owner,storageConsent:true,expectedRecord:null}),false);
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].candidate.moves.length,1);
 assert(h.calls[0].candidate.accounts.newham.cases.some(item=>item.id.endsWith(':outgoing')));
 assert(h.calls[0].candidate.accounts.southwark.cases.some(item=>item.id.endsWith(':incoming')));
 assert.deepEqual(h.runtime.state,before);assert.equal(h.control.disabled,false);
});
test('a late save response cannot adopt resident A data after resident B replaces the workspace',async()=>{
 let release,started;const waiting=new Promise(resolve=>{started=resolve;});
 const h=harness({save:candidate=>{started();return new Promise(resolve=>{release=()=>resolve({workspace:candidate,identityScope:owner});});}});
 const saving=h.runtime.saveMovingJourney(move(),{identityScope:owner,storageConsent:true,expectedRecord:null});await waiting;
 const residentB=freshState(false);residentB.council='southwark';h.runtime.state=residentB;h.store.identityScope=other;release();
 assert.equal(await saving,false);assert.strictEqual(h.runtime.state,residentB);assert.equal(h.runtime.state.moves,undefined);
});
test('unchanged move retries replace linked cases and stale revisions cannot overwrite a newer local move',async()=>{
 const h=harness(),record=move(),metadata={identityScope:owner,storageConsent:true,expectedRecord:null};
 assert.equal(await h.runtime.saveMovingJourney(record,metadata),true);
 const counts=Object.values(h.runtime.state.accounts).map(account=>account.cases.length);
 assert.equal(await h.runtime.saveMovingJourney(record,{...metadata,expectedRecord:record}),true);
 assert.deepEqual(Object.values(h.runtime.state.accounts).map(account=>account.cases.length),counts);
 assert.equal(await h.runtime.saveMovingJourney(record,metadata),false);assert.equal(h.calls.length,2);
});
test('tab-only journeys do not write storage and cannot be mixed into an already encrypted workspace without consent',async()=>{
 const h=harness();assert.equal(await h.runtime.saveMovingJourney(move(),{identityScope:owner,storageConsent:false,expectedRecord:null}),true);assert.equal(h.calls.length,0);assert.equal(h.runtime.storageConsent,false);
 const secure=harness({encrypted:true});assert.equal(await secure.runtime.saveMovingJourney(move(),{identityScope:owner,storageConsent:false,expectedRecord:null}),false);assert.equal(secure.calls.length,0);assert.equal(secure.runtime.state.moves,undefined);
});
test('refund saves reject stale case content and another council without overwriting existing notes',async()=>{
 const h=harness(),item=refundCase(freshRefund('newham'),null,'synthetic-refund','2026-12-04');
 const metadata={councilId:'newham',identityScope:owner,originalCase:null,storageConsent:false};
 assert(await h.runtime.saveRefundJourney(item,metadata));h.runtime.state.accounts.newham.cases[0].notes='Newer resident note';
 assert.equal(await h.runtime.saveRefundJourney(item,{...metadata,originalCase:item}),false);
 assert.equal(await h.runtime.saveRefundJourney(item,{...metadata,councilId:'southwark'}),false);
 assert.equal(h.runtime.state.accounts.newham.cases[0].notes,'Newer resident note');assert.equal(h.calls.length,0);
});

test('the home moving card opens the linked moving journey rather than a single-council helper',()=>{
 assert(codeIncludes(source,"['move','Moving'"));
 assert(!codeIncludes(source,"['move-agent','Moving home'"));
 assert(codeIncludes(source,'function move(){movingFlow.open();}'));
});

test('household saves reject stale profile or another identity and do not adopt failed writes',async()=>{
 const h=harness({encrypted:true,save:async()=>{throw new Error('Synthetic failure');}}),before=structuredClone(h.runtime.state),profile=structuredClone(before.accounts.newham.profile),next={...profile,adults:2};
 const meta={identityScope:owner,councilId:'newham',expectedProfile:profile};
 assert.equal(await h.runtime.saveHouseholdProfile(next,{...meta,identityScope:other}),false);
 assert.equal(await h.runtime.saveHouseholdProfile(next,{...meta,expectedProfile:{...profile,adults:3}}),false);assert.equal(h.calls.length,0);
 assert.equal(await h.runtime.saveHouseholdProfile(next,meta),false);assert.deepEqual(h.runtime.state,before);
});
test('saved move handoff requires exact reviewed record, encrypted workspace and matching identity',async()=>{
 const h=harness({encrypted:true}),record=move();record.details.oldAddress='Synthetic old';record.details.newAddress='Synthetic new';record.details.moveOutDate='2026-12-01';record.details.moveInDate='2026-12-02';record.reviewed=true;h.runtime.state.moves=[record];h.store.ready=true;h.store.revision='r1';
 const calls=[];h.runtime.snapshot={clear(){},load(){}};h.runtime.formAgent={openMoving:(value,options)=>{calls.push({value,options,council:h.runtime.state.council});return true;}};
 vm.runInContext(source.slice(codeIndex(source,'async function openSavedMovingHelper('),codeIndex(source,'function openCasePack(')),h.runtime);
 const meta={moveId:record.id,revision:1,side:'incoming',identityScope:owner,expectedRecord:record};
 assert.equal(await h.runtime.openSavedMovingHelper({...meta,identityScope:other}),false);
 assert.equal(await h.runtime.openSavedMovingHelper({...meta,expectedRecord:{...record,revision:2}}),false);
 h.runtime.storageConsent=false;assert.equal(await h.runtime.openSavedMovingHelper(meta),false);h.runtime.storageConsent=true;
 assert.equal(calls.length,0);assert.equal(await h.runtime.openSavedMovingHelper(meta),true);assert.equal(calls[0].council,'southwark');assert.equal(calls[0].options.side,'incoming');assert.deepEqual(calls[0].value,record);
});

function reportedMove(){
 const record=move();Object.assign(record.details,{oldAddress:'Synthetic old address',newAddress:'Synthetic new address',moveOutDate:'2026-11-01',moveInDate:'2026-11-02'});
 return recordMovingOutcome(reviewMovingDetails(record),'outgoing',{id:'22222222-2222-4222-8222-222222222222',kind:'reported',recordedOn:'2026-11-03',reference:'SYNTHETIC'},'2026-12-04');
}
function installMove(h,record){h.runtime.state.moves=[structuredClone(record)];for(const update of movingCaseUpdates(record,h.runtime.state.accounts,COUNCILS,'2026-12-04'))h.runtime.state.accounts[update.councilId].cases.push(update.case);}
test('reported tab-only plans require explicit history review and import all linked tasks atomically',async()=>{
 const h=harness(),record=reportedMove();installMove(h,record);h.store.revision=null;
 const meta={identityScope:owner,storageConsent:true,expectedRecord:record};
 assert.equal(await h.runtime.saveMovingJourney(record,meta),false);assert.equal(h.calls.length,0);
 let imported;h.store.importMoving=async(candidate,options)=>{imported={candidate,options};return {workspace:structuredClone(candidate),identityScope:owner};};
 assert.equal(await h.runtime.saveMovingJourney(record,{...meta,historyConsent:true,reviewedMoveIds:[record.id],reviewedMovingRecords:[record],expectedWorkspaceRevision:null}),true);
 assert.equal(imported.options.historyConsent,true);assert.equal(imported.options.expectedRevision,null);assert.equal(imported.candidate.moves[0].legs.outgoing.entries.length,1);assert.equal(h.runtime.storageConsent,true);assert.equal(h.runtime.pendingWorkspaceWrite,null);
 assert.equal(imported.candidate.accounts.southwark.cases.filter(item=>item.id.endsWith(':incoming')).length,1);
});
test('edited tab-only drafts require migration too, and incomplete or stale review never writes',async()=>{
 const h=harness(),record=updateMovingDetails(move(),{...move().details,oldAddress:'Synthetic changed'});installMove(h,record);h.store.revision='r2';
 const meta={identityScope:owner,storageConsent:true,expectedRecord:record,historyConsent:true,reviewedMoveIds:[record.id],reviewedMovingRecords:[record],expectedWorkspaceRevision:'r1'};
 assert.equal(await h.runtime.saveMovingJourney(record,meta),false);
 assert.equal(await h.runtime.saveMovingJourney(record,{...meta,expectedWorkspaceRevision:'r2',reviewedMoveIds:[]}),false);assert.equal(h.calls.length,0);
});
test('uncertain imports retain tab history for authenticated readback, while known conflicts do not replace it',async()=>{
 const h=harness(),record=reportedMove();installMove(h,record);h.store.revision=null;const before=structuredClone(h.runtime.state);
 h.store.importMoving=async()=>{throw Object.assign(new Error('Interrupted synthetic reply'),{status:0});};
 const meta={identityScope:owner,storageConsent:true,expectedRecord:record,historyConsent:true,reviewedMoveIds:[record.id],reviewedMovingRecords:[record],expectedWorkspaceRevision:null};
 assert.equal(await h.runtime.saveMovingJourney(record,meta),false);assert.deepEqual(h.runtime.state,before);assert.equal(h.runtime.pendingWorkspaceWrite.identityScope,owner);
 h.store.importMoving=async()=>{throw Object.assign(new Error('Synthetic conflict'),{status:409});};
 assert.equal(await h.runtime.saveMovingJourney(record,meta),false);assert.deepEqual(h.runtime.state,before);assert.equal(h.runtime.pendingWorkspaceWrite.identityScope,owner);
});
test('uncertain import reconnect confirms exact saved history or preserves the local draft',async()=>{
 for(const saved of [true,false]){
  const h=harness(),record=reportedMove();installMove(h,record);const local=h.runtime.state;
  const candidate=structuredClone(local);candidate.moves[0].followUps.notes='Synthetic submitted candidate';
  h.runtime.pendingWorkspaceWrite={identityScope:owner,workspace:candidate,sourceState:JSON.stringify(local),formSignature:'synthetic-form'};h.runtime.privateLocked=true;
  h.runtime.initialised=false;h.runtime.quarantinedDialog=true;h.runtime.movingFlow={clear(){}};h.runtime.close=()=>{};
  h.store.load=async options=>{assert.equal(options.recheck,false);return {identityScope:owner,workspace:saved?structuredClone(candidate):null,storageConsent:saved};};
  vm.runInContext(source.slice(codeIndex(source,'async function loadWorkspace('),codeIndex(source,'function badge(')),h.runtime);
  await h.runtime.loadWorkspace(true);assert.equal(h.runtime.privateLocked,false);
  if(saved){assert.equal(h.runtime.pendingWorkspaceWrite,null);assert.equal(h.runtime.storageConsent,true);assert.equal(h.runtime.state.moves[0].followUps.notes,'Synthetic submitted candidate');}
  else{assert.strictEqual(h.runtime.state,local);assert.equal(h.runtime.storageConsent,false);assert.match(h.runtime.storageWarning,/still here/);await h.runtime.loadWorkspace(true);assert.strictEqual(h.runtime.state,local);assert.notEqual(h.runtime.pendingWorkspaceWrite,null);}
 }
});

test('legacy moving import uses the same preservation guard and clears it only after confirmed adoption',()=>{
 const h=harness(),record=reportedMove();installMove(h,record);const candidate=structuredClone(h.runtime.state);
 h.runtime.modal=()=>{};h.runtime.initLegacyMigration=options=>options;
 vm.runInContext(source.slice(codeIndex(source,'legacyMigration=initLegacyMigration('),codeIndex(source,'documentArchive=initDocuments(')),h.runtime);
 const options=h.runtime.legacyMigration;
 assert.throws(()=>options.onImportPending({identityScope:other,workspace:candidate}),/signed-in/);assert.equal(h.runtime.pendingWorkspaceWrite,null);
 options.onImportPending({identityScope:owner,workspace:candidate});assert.equal(h.runtime.pendingWorkspaceWrite.sourceState,JSON.stringify(h.runtime.state));
 candidate.moves[0].details.oldAddress='Changed callback input';assert.notEqual(h.runtime.pendingWorkspaceWrite.workspace.moves[0].details.oldAddress,candidate.moves[0].details.oldAddress);
 options.onImported(h.runtime.pendingWorkspaceWrite.workspace);assert.equal(h.runtime.pendingWorkspaceWrite,null);assert.equal(h.runtime.storageConsent,true);
});

test('matching import readback never discards newer edits still in the open form',async()=>{
 const h=harness(),record=reportedMove();installMove(h,record);const local=h.runtime.state,candidate=structuredClone(local);let form='reviewed-inputs';
 h.runtime.workspaceFormSignature=()=>form;h.runtime.pendingWorkspaceWrite={identityScope:owner,workspace:candidate,sourceState:JSON.stringify(local),formSignature:form};
 h.runtime.initialised=false;h.runtime.quarantinedDialog=true;let cleared=false;h.runtime.movingFlow={clear(){cleared=true;}};h.runtime.close=()=>{cleared=true;};
 h.store.load=async()=>({identityScope:owner,workspace:structuredClone(candidate),storageConsent:true});
 vm.runInContext(source.slice(codeIndex(source,'async function loadWorkspace('),codeIndex(source,'function badge(')),h.runtime);
 form='newer-unsaved-inputs';await h.runtime.loadWorkspace(true);await h.runtime.loadWorkspace(true);
 assert.strictEqual(h.runtime.state,local);assert.equal(cleared,false);assert.equal(h.runtime.storageConsent,false);assert.notEqual(h.runtime.pendingWorkspaceWrite,null);
});
test('open-form recovery signature tracks field edits and consent but ignores temporary disabling',()=>{
 const field={name:'oldAddress',value:'Synthetic reviewed address',checked:false,disabled:false},consent={id:'moving-import-confirm',value:'on',checked:true,disabled:false};
 const context=vm.createContext({$:()=>({querySelectorAll:()=>[field,consent]})});
 vm.runInContext(source.slice(codeIndex(source,'function workspaceFormSignature('),codeIndex(source,'async function loadWorkspace(')),context);
 const initial=context.workspaceFormSignature();field.disabled=true;assert.equal(context.workspaceFormSignature(),initial);
 field.value='Newer unsaved address';assert.notEqual(context.workspaceFormSignature(),initial);field.value='Synthetic reviewed address';consent.checked=false;assert.notEqual(context.workspaceFormSignature(),initial);
});

test('unreconciled import prevents ordinary saves with a fresh revision and stale local workspace',async()=>{
 const h=harness({encrypted:true});h.store.revision='new-server-revision';h.runtime.pendingWorkspaceWrite={identityScope:owner,workspace:structuredClone(h.runtime.state)};
 vm.runInContext(source.slice(codeIndex(source,'async function save('),codeIndex(source,'function modal(')),h.runtime);
 assert.equal(await h.runtime.save(),false);assert.equal(h.calls.length,0);assert.match(h.runtime.storageWarning,/pending workspace save/);
 assert.equal(await h.runtime.commitJourneyWorkspace(structuredClone(h.runtime.state),{identityScope:owner,storageConsent:true}),false);assert.equal(h.calls.length,0);
 h.runtime.storageConsent=false;assert.equal(await h.runtime.commitJourneyWorkspace(structuredClone(h.runtime.state),{identityScope:owner,storageConsent:true}),false);assert.equal(h.calls.length,0);
});

const ledger=()=>confirmFlatmateAgreement(createFlatmateLedger({id:'33333333-3333-4333-8333-333333333333',label:'Synthetic shared home',taxYear:'2026/27',sourceKind:'estimate',totalPence:10000,members:[{alias:'A',sharePence:5000},{alias:'B',sharePence:5000}]}));
const ledgerMeta={identityScope:owner,councilId:'newham',storageConsent:true,expectedStorageConsent:true,sessionEpoch:1,expectedRecord:null};
test('private ledger saves bind identity, council and expected record without altering council payments',async()=>{
 const h=harness({encrypted:true}),record=ledger(),before=structuredClone(h.runtime.state.accounts);
 assert.equal(await h.runtime.saveFlatmateLedger(record,{...ledgerMeta,identityScope:other}),false);
 assert.equal(await h.runtime.saveFlatmateLedger(record,{...ledgerMeta,councilId:'southwark'}),false);
 assert.equal(h.calls.length,0);assert.equal(await h.runtime.saveFlatmateLedger(record,ledgerMeta),true);
 assert.deepEqual(h.runtime.state.accounts.southwark,before.southwark);
 assert.deepEqual(h.runtime.state.accounts.newham.payments,before.newham.payments);
 assert.equal(await h.runtime.saveFlatmateLedger(record,ledgerMeta),false);assert.equal(h.calls.length,1);
});
test('uncertain ledger contribution readback adopts exactly once, permits unchanged-revision retry, or holds conflicts',async()=>{
 for(const outcome of ['saved','unchanged','conflict']){
  const h=harness({encrypted:true,save:async()=>{throw new Error('Synthetic interrupted response');}}),record=ledger();
  h.runtime.state.accounts.newham.ledgers=[record];h.store.revision='original';
  const candidate=addFlatmateContribution(record,{id:'44444444-4444-4444-8444-444444444444',alias:'A',date:'2026-12-03',amountPence:1000},'2026-12-04');
  const original=h.runtime.state;
  assert.equal(await h.runtime.saveFlatmateLedger(candidate,{...ledgerMeta,expectedRecord:record}),false);
  assert.strictEqual(h.runtime.state,original);assert.equal(original.accounts.newham.ledgers[0].entries.length,0);
  const pending=h.runtime.pendingWorkspaceWrite;assert.equal(pending.expectedRevision,'original');
  h.runtime.initialised=false;h.runtime.quarantinedDialog=true;h.runtime.movingFlow=null;h.runtime.close=()=>{};
  h.store.load=async()=>({identityScope:owner,workspace:structuredClone(outcome==='saved'?pending.workspace:original),storageConsent:true,revision:outcome==='unchanged'?'original':'new-revision'});
  vm.runInContext(source.slice(codeIndex(source,'async function loadWorkspace('),codeIndex(source,'function badge(')),h.runtime);
  await h.runtime.loadWorkspace(true);
  if(outcome==='saved'){assert.equal(h.runtime.state.accounts.newham.ledgers[0].entries.length,1);assert.equal(h.runtime.pendingWorkspaceWrite,null);}
  else if(outcome==='unchanged'){assert.strictEqual(h.runtime.state,original);assert.equal(h.runtime.pendingWorkspaceWrite,null);assert.match(h.runtime.storageWarning,/try saving again/);}
  else{assert.strictEqual(h.runtime.state,original);assert.notEqual(h.runtime.pendingWorkspaceWrite,null);assert.equal(await h.runtime.saveFlatmateLedger(candidate,{...ledgerMeta,expectedRecord:record}),false);assert.equal(h.calls.length,1);}
 }
});
test('late ledger response cannot adopt the previous resident contribution',async()=>{
 let release,started;const waiting=new Promise(resolve=>{started=resolve;});
 const h=harness({encrypted:true,save:candidate=>{started();return new Promise(resolve=>{release=()=>resolve({workspace:candidate,identityScope:owner});});}});
 const saving=h.runtime.saveFlatmateLedger(ledger(),ledgerMeta);await waiting;
 const residentB=freshState(false);residentB.council='southwark';h.runtime.state=residentB;h.store.identityScope=other;release();
 assert.equal(await saving,false);assert.strictEqual(h.runtime.state,residentB);assert.equal(residentB.accounts.newham.ledgers,undefined);
});
