import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState,isValidState} from '../dist/model.js';
import {MOVING_DETAIL_LIMITS,MOVING_DATE_FIELDS,createMovingRecord,reviewMovingDetails,updateMovingDetails,recordMovingOutcome,movingCaseUpdates} from '../dist/moving-model.js';
import {COUNCILS} from '../dist/councils.js';
import {createLegacyMigration,planLegacyImport,LEGACY_WORKSPACE_KEY,MAX_LEGACY_BYTES} from '../dist/legacy-migration.js';

const entry=id=>({id,type:'query',title:'Synthetic bill question',status:'Needs you',due:'',urgent:false,notes:'Synthetic note with exact spacing.  ',logs:[]});
function fixture(){const value=freshState(false);value.accounts.newham.cases.push(entry('legacy-1'));return value;}
function harness(legacy=fixture(),current=freshState(false),onImportPending=()=>{}){
 let raw=typeof legacy==='string'?legacy:JSON.stringify(legacy,null,2),state=structuredClone(current),server=structuredClone(current),revision='v1',scope='resident-a',ready=true;
 const calls={read:0,remove:0,save:0,historySave:0,load:0,import:0};
 const store={get ready(){return ready;},get identityScope(){return scope;},get revision(){return revision;},
  async load(){calls.load++;return {identityScope:scope,revision,workspace:server};},
  async save(value){calls.save++;revision='v2';server=structuredClone(value);return {identityScope:scope,revision,workspace:structuredClone(value),storageConsent:true};},
  async importMoving(value,options){assert.equal(options.expectedRevision,revision);assert.equal(options.historyConsent,true);assert.equal(options.storageConsent,true);calls.historySave++;revision='v2';server=structuredClone(value);return {identityScope:scope,revision,workspace:structuredClone(value),storageConsent:true,importedMoveIds:[...options.reviewedMoveIds]};}};
 const controller=createLegacyMigration({getStorage:()=>({getItem(key){assert.equal(key,LEGACY_WORKSPACE_KEY);calls.read++;return raw;},removeItem(key){assert.equal(key,LEGACY_WORKSPACE_KEY);calls.remove++;raw=null;}}),workspaceStore:store,getWorkspace:()=>state,onImportPending,onImported:value=>{calls.import++;state=value;}});
 return {controller,calls,store,raw:()=>raw,state:()=>state,setState:value=>{state=value;},setServer:value=>{server=value;},setScope:value=>{scope=value;},setRevision:value=>{revision=value;},setRaw:value=>{raw=value;},setReady:value=>{ready=value;}};
}
const read=h=>h.controller.read({ownershipConfirmed:true});
const commit=h=>h.controller.commit({storageConsent:true,recipientConfirmed:true});

test('creating or declining review never reads old storage; signed-in identity is required',async()=>{
 const h=harness();assert.equal(h.calls.read,0);
 await assert.rejects(h.controller.read(),{code:'OWNERSHIP_REQUIRED'});assert.equal(h.calls.read,0);
 h.setReady(false);await assert.rejects(read(h),{code:'IDENTITY_REQUIRED'});assert.equal(h.calls.read,0);
 await assert.rejects(commit(h));assert.equal(h.calls.save,0);
});

test('explicit review/import preserves source bytes and all records, with separate destination and storage consent',async()=>{
 const legacy=fixture();legacy.accounts.newham.profile.tenure='tenant';
 legacy.accounts.southwark.payments.push({id:'pay-1',date:'2026-12-01',amount:10000,paid:false,year:'2026/27',note:'Synthetic entry'});
 const h=harness(legacy),original=h.raw();h.setServer(null);const review=await read(h);
 assert.equal(review.identityScope,'resident-a');assert.equal(review.changes[0].profileImported,true);
 await assert.rejects(h.controller.commit({recipientConfirmed:true}),{code:'CONSENT_REQUIRED'});assert.equal(h.calls.save,0);
 const result=await commit(h);assert.equal(result.imported,true);assert.equal(h.calls.import,1);
 assert.deepEqual(h.state().accounts,legacy.accounts);assert.equal(h.raw(),original);assert.equal(h.controller.original(),original);assert.equal(h.calls.remove,0);
 await read(h);await commit(h);assert.equal(h.state().accounts.newham.cases.length,1,'Repeated import is idempotent');
});

test('conflicting cases, payments or known household details block import without choosing a version',async()=>{
 for(const kind of ['case','payment','household']){
  const legacy=fixture(),current=freshState(false);
  if(kind==='case')current.accounts.newham.cases.push({...entry('legacy-1'),notes:'Newer evidence'});
  if(kind==='payment'){
   const payment={id:'payment-1',date:'2026-12-01',amount:100,paid:false,year:'2026/27',note:''};legacy.accounts.newham.payments.push(payment);current.accounts.newham.payments.push({...payment,paid:true});
  }
  if(kind==='household'){legacy.accounts.newham.profile.tenure='tenant';current.accounts.newham.profile.tenure='owner';}
  const h=harness(legacy,current),before=JSON.stringify(current),raw=h.raw();const review=await read(h);assert(review.conflicts.length>0);
  await assert.rejects(commit(h),{code:'CONFLICT'});assert.equal(JSON.stringify(h.state()),before);assert.equal(h.raw(),raw);assert.equal(h.calls.save,0);
 }
});

test('account, revision, local edits and older-source changes after review require a fresh review',async()=>{
 for(const change of ['identity','revision','local','source']){
  const h=harness();await read(h);
  if(change==='identity')h.setScope('resident-b');if(change==='revision')h.setRevision('v9');
  if(change==='local'){const value=freshState(false);value.accounts.newham.cases.push(entry('newer'));h.setState(value);}
  if(change==='source')h.setRaw(JSON.stringify(freshState(false)));
  await assert.rejects(commit(h));assert.equal(h.calls.save,0);assert.equal(h.calls.remove,0);
 }
});

test('a new revision or identity during commit recheck cannot write a stale merged preview',async()=>{
 for(const change of ['scope','revision']){
  const h=harness();await read(h);
  h.store.load=async()=>{if(change==='scope')h.setScope('resident-b');else h.setRevision('v9');};
  await assert.rejects(commit(h),{code:'CHANGED'});assert.equal(h.calls.save,0);
 }
});

test('a failed or uncertain secure save never removes the original or claims local success',async()=>{
 const h=harness(),raw=h.raw();await read(h);h.store.save=async()=>{throw new Error('synthetic offline');};
 await assert.rejects(commit(h),/synthetic offline/);assert.equal(h.raw(),raw);assert.equal(h.calls.import,0);assert.equal(h.calls.remove,0);
});

test('demo, invalid and oversize legacy records cannot be imported but their original can be downloaded after consent',async()=>{
 for(const source of [freshState(),'{ broken',JSON.stringify({...fixture(),password:'synthetic'}),'x'.repeat(MAX_LEGACY_BYTES+1)]){
  const h=harness(source),raw=h.raw();await assert.rejects(read(h));assert.equal(h.controller.original(),raw);await assert.rejects(commit(h));assert.equal(h.calls.save,0);assert.equal(h.raw(),raw);
 }
});

test('clear requires separate confirmation and matching unchanged bytes; reset or account change blocks download',async()=>{
 const h=harness();await read(h);assert.throws(()=>h.controller.clear(),{code:'CLEAR_REQUIRED'});assert.equal(h.calls.remove,0);
 h.setRaw('changed');assert.throws(()=>h.controller.clear({confirmed:true}),{code:'SOURCE_CHANGED'});assert.equal(h.calls.remove,0);
 const second=harness();await read(second);second.setScope('resident-b');assert.throws(()=>second.controller.original(),{code:'IDENTITY_REQUIRED'});assert.throws(()=>second.controller.clear({confirmed:true}));assert.equal(second.calls.remove,0);
 const third=harness();await read(third);third.controller.clear({confirmed:true});assert.equal(third.raw(),null);assert.equal(third.calls.remove,1);
 const fourth=harness();await read(fourth);fourth.controller.reset();assert.throws(()=>fourth.controller.original());
});

test('merge does not mutate input or discard newer household extension fields when base facts match',()=>{
 const legacy=fixture(),current=structuredClone(legacy);current.accounts.newham.profile.registrationStatus='waiting-for-bill';
 const before=JSON.stringify([current,legacy]);const plan=planLegacyImport(current,legacy);
 assert.equal(plan.conflicts.length,0);assert.equal(plan.workspace.accounts.newham.profile.registrationStatus,'waiting-for-bill');assert.equal(JSON.stringify([current,legacy]),before);
});

test('closing a pending review cancels before any older browser bytes are read',async()=>{
 const h=harness();let finish;h.store.load=()=>new Promise(resolve=>{finish=resolve;});
 const pending=read(h);h.controller.reset();finish();await assert.rejects(pending,{code:'CANCELLED'});assert.equal(h.calls.read,0);
});
test('older browser changes during the account recheck cannot be imported',async()=>{
 const h=harness();await read(h);h.store.load=async()=>{h.setRaw('newer browser bytes');};
 await assert.rejects(commit(h),{code:'SOURCE_CHANGED'});assert.equal(h.calls.save,0);assert.equal(h.calls.remove,0);
});

const moveId='10000000-0000-4000-8000-000000000001';
function movingFixture({id=moveId,history=false,edited=false}={}){
 const workspace=freshState(false);
 let move=createMovingRecord({id,fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'Synthetic old address',newAddress:'Synthetic new address',moveOutDate:'2026-11-01',moveInDate:'2026-11-02'}});
 if(history){move=reviewMovingDetails(move);move=recordMovingOutcome(move,'outgoing',{id:'20000000-0000-4000-8000-000000000001',kind:'reported',recordedOn:'2026-11-02',reference:'SYNTHETIC-REPORT'},'2026-12-04');}
 if(edited){move=updateMovingDetails(move,{...move.details,moveOutDate:'2026-11-03'});if(history){move=reviewMovingDetails(move);move=recordMovingOutcome(move,'outgoing',{id:'20000000-0000-4000-8000-000000000002',kind:'correction-reported',recordedOn:'2026-11-04',reference:'SYNTHETIC-CORRECTION'},'2026-12-04');}}
 workspace.moves=[move];for(const update of movingCaseUpdates(move,workspace.accounts,COUNCILS,'2026-12-04'))workspace.accounts[update.councilId].cases.push(update.case);
 workspace.accounts.newham.cases[0].logs.push({date:'2026-11-04',text:'Synthetic retained contact'});
 assert(isValidState(workspace));return workspace;
}
const historyCommit=h=>h.controller.commit({storageConsent:true,recipientConfirmed:true,historyConsent:true});

test('legacy merge retains complete moves, corrections and linked case history without mutating inputs',()=>{
 const legacy=movingFixture({history:true,edited:true}),target=fixture(),before=JSON.stringify([legacy,target]);const plan=planLegacyImport(target,legacy);
 assert.equal(plan.conflicts.length,0);assert.equal(plan.movingChanges.added,1);assert.deepEqual(plan.workspace.moves,legacy.moves);assert.equal(plan.workspace.accounts.newham.cases.find(item=>item.id.startsWith('move:')).logs[0].text,'Synthetic retained contact');assert(plan.workspace.accounts.newham.cases.some(item=>item.id==='legacy-1'));assert(isValidState(plan.workspace));assert.equal(JSON.stringify([legacy,target]),before);
});
test('same-ID differing moving facts cannot be silently dropped even when linked cases are identical',()=>{
 const target=movingFixture(),legacy=structuredClone(target);legacy.moves[0].details.newAddress='Different synthetic address';assert(isValidState(legacy));const before=JSON.stringify(target),plan=planLegacyImport(target,legacy);
 assert(plan.conflicts.some(item=>item.kind==='moving'));assert.equal(plan.workspace,null);assert.equal(JSON.stringify(target),before);
 const same=planLegacyImport(target,structuredClone(target));assert.equal(same.movingChanges.duplicates,1);assert.equal(same.conflicts.length,0);
});
test('edited drafts and reported histories require explicit history consent and exact special-save metadata',async()=>{
 for(const options of [{edited:true},{history:true,edited:true}]){
  const legacy=movingFixture(options),h=harness(legacy),raw=h.raw(),review=await read(h);assert.equal(review.historyMoves.length,1);assert.deepEqual(review.historyMoves[0],legacy.moves[0]);
  await assert.rejects(commit(h),{code:'HISTORY_CONSENT_REQUIRED'});assert.equal(h.calls.save,0);assert.equal(h.calls.historySave,0);
  await historyCommit(h);assert.equal(h.calls.historySave,1);assert.equal(h.calls.save,0);assert.deepEqual(h.state().moves,legacy.moves);assert.equal(h.raw(),raw);
  const retry=await read(h);assert.equal(retry.historyMoves.length,0);await commit(h);assert.equal(h.calls.historySave,1);assert.equal(h.state().moves.length,1);
 }
});
test('fresh unreported revision-one plans stay on ordinary PUT with paired cases preserved',async()=>{
 const legacy=movingFixture(),h=harness(legacy),review=await read(h);assert.equal(review.historyMoves.length,0);await commit(h);assert.equal(h.calls.save,1);assert.equal(h.calls.historySave,0);assert.deepEqual(h.state().moves,legacy.moves);
});
test('review includes advanced current-tab plans absent server as well as newly imported legacy history',async()=>{
 const current=movingFixture({edited:true}),legacy=movingFixture({id:'10000000-0000-4000-8000-000000000002',history:true}),h=harness(legacy,current);h.setServer(freshState(false));const review=await read(h);assert.equal(review.historyMoves.length,2);
 await historyCommit(h);assert.equal(h.state().moves.length,2);assert.equal(h.calls.historySave,1);
});
test('history import preflight blocks changing stored profiles or unrelated saved records',async()=>{
 const legacy=movingFixture({history:true});legacy.accounts.newham.profile.tenure='tenant';const h=harness(legacy),review=await read(h);assert(review.conflicts.some(item=>item.kind==='history-target'));await assert.rejects(historyCommit(h),{code:'CONFLICT'});assert.equal(h.calls.historySave,0);
 const current=fixture(),source=movingFixture({history:true}),second=harness(source,current);second.setServer({...structuredClone(current),accounts:{...structuredClone(current.accounts),newham:{...structuredClone(current.accounts.newham),cases:[{...entry('legacy-1'),notes:'Different saved note'}]}}});const changed=await read(second);assert(changed.conflicts.some(item=>item.kind==='history-target'));await assert.rejects(historyCommit(second),{code:'CONFLICT'});
});
test('linked case collisions preserve target notes and block the entire moving import',async()=>{
 const current=movingFixture({history:true}),legacy=structuredClone(current);legacy.accounts.newham.cases[0].logs.push({date:'2026-11-05',text:'Different older log'});const h=harness(legacy,current),before=JSON.stringify(h.state());const review=await read(h);assert(review.conflicts.some(item=>item.kind==='cases'));await assert.rejects(historyCommit(h),{code:'CONFLICT'});assert.equal(JSON.stringify(h.state()),before);assert.equal(h.calls.save,0);
});
test('unconfirmed history acknowledgement and reset during save never adopt local records or remove original',async()=>{
 const h=harness(movingFixture({history:true}));await read(h);h.store.importMoving=async value=>({identityScope:h.store.identityScope,workspace:value,importedMoveIds:[]});await assert.rejects(historyCommit(h),{code:'UNCONFIRMED'});assert.equal(h.calls.import,0);assert.equal(h.calls.remove,0);
 const delayed=harness(movingFixture({history:true}));await read(delayed);let finish,started;const waiting=new Promise(resolve=>started=resolve);delayed.store.importMoving=(value,options)=>{started();return new Promise(resolve=>{finish=()=>resolve({identityScope:delayed.store.identityScope,workspace:value,importedMoveIds:options.reviewedMoveIds});});};const pending=historyCommit(delayed);await waiting;delayed.controller.reset();finish();await assert.rejects(pending,{code:'SAVED_RELOAD_REQUIRED'});assert.equal(delayed.calls.import,0);assert.equal(delayed.calls.remove,0);
});

test('valid linked case issue correspondence survives moving-history import exactly',async()=>{
 const legacy=movingFixture({history:true}),item=legacy.accounts.newham.cases[0];item.issue={facts:{kind:'no-reply',intent:'inquiry',what:'Synthetic unanswered moving question',outcome:'Please confirm the report',contactDate:'2026-11-03',deadline:'',checkDate:'',reference:'SYNTHETIC',confirmation:'no',followUp:true,evidence:[]},draft:'Exact synthetic draft kept with the moving case.'};assert(isValidState(legacy));
 const h=harness(legacy),review=await read(h);assert.equal(review.conflicts.length,0);await historyCommit(h);assert.deepEqual(h.state().accounts.newham.cases.find(value=>value.id===item.id).issue,item.issue);
});
test('new history preview is labelled, preserves old and corrected facts, and escapes resident content',async()=>{
 const {renderLegacyMovingHistory}=await import('../dist/legacy-migration-ui.js');const legacy=movingFixture({history:true,edited:true});legacy.moves[0].details.newAddress='<img src=x onerror=alert(1)>';
 const html=renderLegacyMovingHistory(legacy.moves);assert.match(html,/Current saved answers/);assert.match(html,/Actual move-out date/);assert.match(html,/Corrected details reported by you/);assert.match(html,/SYNTHETIC-REPORT/);assert.match(html,/SYNTHETIC-CORRECTION/);assert.match(html,/2026-11-01/);assert.match(html,/2026-11-03/);assert(!html.includes('<img'));assert(html.includes('&lt;img'));assert(!html.includes(moveId));assert(!html.includes('detailsRevision'));
});

test('advanced import exposes a cloned pending candidate before an uncertain write, never before review consent',async()=>{
 const seen=[],legacy=movingFixture({history:true}),h=harness(legacy,freshState(false),pending=>seen.push(pending));await read(h);await assert.rejects(commit(h),{code:'HISTORY_CONSENT_REQUIRED'});assert.equal(seen.length,0);
 h.store.importMoving=async()=>{assert.equal(seen.length,1);throw new Error('Synthetic uncertain write');};await assert.rejects(historyCommit(h),/uncertain/);assert.equal(seen[0].identityScope,'resident-a');assert.deepEqual(seen[0].workspace.moves,legacy.moves);assert.equal(h.calls.import,0);assert.equal(h.calls.remove,0);seen[0].workspace.moves[0].details.newAddress='Mutation of callback clone';assert.equal(h.state().moves,undefined);
});

test('reviewed legacy moving history round-trips through real store and encrypted endpoint without replacing unrelated data',async()=>{
 const {createWorkspaceStore}=await import('../dist/workspace-store.js'),{handleWorkspace}=await import('../worker/workspace.js'),{syntheticEnvironment}=await import('./helpers/synthetic-bucket.js');
 const env=syntheticEnvironment(),routes=[],store=createWorkspaceStore({fetchImpl:async(path,options={})=>{routes.push([options.method||'GET',path]);return handleWorkspace(new Request('https://synthetic.test'+path,{...options,headers:{...options.headers,origin:'https://synthetic.test','oai-authenticated-user-id':'synthetic-legacy-owner'}}),env);}});
 await store.load();let current=fixture();current.accounts.newham.cases[0].logs.push({date:'2026-11-01',text:'Existing encrypted contact note'});const payment={id:'saved-payment',date:'2026-11-01',amount:12500,paid:true,year:'2026/27',note:'Existing manual payment'};current.accounts.southwark.payments.push(payment);await store.save(current,{storageConsent:true});const unrelated=structuredClone(current.accounts.newham.cases[0]);
 const legacy=movingFixture({history:true,edited:true}),raw=JSON.stringify(legacy),controller=createLegacyMigration({getStorage:()=>({getItem:()=>raw,removeItem(){throw new Error('Never remove source during import');}}),workspaceStore:store,getWorkspace:()=>current,onImported:value=>{current=value;}});
 const review=await controller.read({ownershipConfirmed:true});assert.equal(review.historyMoves.length,1);await controller.commit({storageConsent:true,recipientConfirmed:true,historyConsent:true});assert(routes.some(([method,path])=>method==='POST'&&path==='/api/workspace/moving-import'));assert.deepEqual(current.moves,legacy.moves);assert.deepEqual(current.accounts.newham.cases.find(item=>item.id===unrelated.id),unrelated);assert.equal(controller.original(),raw);assert.deepEqual(current.accounts.southwark.payments,[payment]);
 const readback=await store.load({recheck:true});assert.deepEqual(readback.workspace,current);for(const object of env.VAULT_BUCKET.objects.values())assert(!object.value.includes('Synthetic old address'));
 await controller.read({ownershipConfirmed:true});await controller.commit({storageConsent:true,recipientConfirmed:true});assert.equal(current.moves.length,1);assert.deepEqual(routes.at(-1),['PUT','/api/workspace']);
});

test('ordinary legacy import without exceptional moves cannot remove a newly read server case or overwrite its payment',async()=>{
 for(const kind of ['case','payment']){
  const local=fixture(),legacy=fixture();legacy.accounts.southwark.cases.push(entry('legacy-extra'));
  const remote=structuredClone(local);if(kind==='case')remote.accounts.newham.cases.push(entry('saved-only-extra'));
  else{const payment={id:'manual-payment',date:'2026-11-01',amount:12000,paid:false,year:'2026/27',note:'Synthetic'};local.accounts.newham.payments.push(payment);remote.accounts.newham.payments.push({...payment,paid:true});}
  const h=harness(legacy,local);h.setServer(remote);const before=JSON.stringify(h.state()),raw=h.raw(),review=await read(h);
  assert.equal(review.historyMoves.length,0);assert(review.conflicts.some(item=>item.kind==='history-target'));await assert.rejects(commit(h),{code:'CONFLICT'});assert.equal(h.calls.save,0);assert.equal(h.calls.historySave,0);assert.equal(JSON.stringify(h.state()),before);assert.equal(h.raw(),raw);
 }
});
test('ordinary import preserves even a saved blank profile; a truly new server workspace can import it',async()=>{
 const legacy=fixture();legacy.accounts.newham.profile.tenure='tenant';const existing=harness(legacy),review=await read(existing);assert.equal(review.historyMoves.length,0);assert(review.conflicts.some(item=>/saved profile/.test(item.message)));await assert.rejects(commit(existing),{code:'CONFLICT'});assert.equal(existing.calls.save,0);
 const first=harness(legacy);first.setServer(null);const firstReview=await read(first);assert.equal(firstReview.conflicts.length,0);await commit(first);assert.equal(first.state().accounts.newham.profile.tenure,'tenant');assert.equal(first.calls.save,1);
});

test('Benefits-only moving history requires explicit consent and previews its separate report and acknowledgement',async()=>{
 const {enableMovingBenefits}=await import('../dist/moving-model.js'),{renderLegacyMovingHistory}=await import('../dist/legacy-migration-ui.js');
 const legacy=movingFixture();let move=reviewMovingDetails(enableMovingBenefits(legacy.moves[0]));
 move=recordMovingOutcome(move,'benefits',{id:'30000000-0000-4000-8000-000000000001',kind:'reported',recordedOn:'2026-11-02',reference:'BENEFITS-ONLY'},'2026-12-04');
 move=recordMovingOutcome(move,'benefits',{id:'30000000-0000-4000-8000-000000000002',kind:'acknowledged',recordedOn:'2026-11-03',reference:'BENEFITS-ACK',note:'<script>synthetic</script>'},'2026-12-04');legacy.moves=[move];for(const update of movingCaseUpdates(move,legacy.accounts,COUNCILS,'2026-12-04')){const cases=legacy.accounts[update.councilId].cases,index=cases.findIndex(item=>item.id===update.case.id);if(index<0)cases.push(update.case);else cases[index]=update.case;}
 assert.equal(move.legs.outgoing.entries.length,0);assert.equal(move.legs.incoming.entries.length,0);const h=harness(legacy),raw=h.raw(),review=await read(h);
 assert.equal(review.historyMoves.length,1);await assert.rejects(commit(h),{code:'HISTORY_CONSENT_REQUIRED'});assert.equal(h.calls.save,0);
 const html=renderLegacyMovingHistory(review.historyMoves);assert.match(html,/Separate Newham Benefits report/);assert.match(html,/BENEFITS-ONLY/);assert.match(html,/BENEFITS-ACK/);assert(!html.includes('<script>'));assert.match(html,/&lt;script&gt;/);
 await historyCommit(h);assert.equal(h.calls.historySave,1);assert.deepEqual(h.state().moves[0].followUps.benefits,move.followUps.benefits);assert.equal(h.raw(),raw);
});

test('complaint-only case history receives explicit review and consent but stays on ordinary PUT',async()=>{
 const {freshCorrespondence,appendComplaintEvent,correspondenceCase}=await import('../dist/correspondence-model.js'),{renderLegacyCaseHistory}=await import('../dist/legacy-migration-ui.js');
 const legacy=fixture(),event={id:'40000000-0000-4000-8000-000000000001',kind:'sent',stage:'stage-1',date:'2026-12-01',reference:'COMPLAINT-ONLY',note:'<script>synthetic</script>',relatedId:'',promisedDate:''};
 const record=appendComplaintEvent(freshCorrespondence(),{track:'service',recipient:'Synthetic complaint team',event},'2026-12-04');legacy.accounts.newham.cases[0]=correspondenceCase(record,legacy.accounts.newham.cases[0]);
 const h=harness(legacy),raw=h.raw(),review=await read(h);assert.equal(review.historyMoves.length,0);assert.equal(review.historyCases.length,1);assert.equal(review.historyCases[0].case.correspondence.entries.length,0);
 await assert.rejects(commit(h),{code:'HISTORY_CONSENT_REQUIRED'});assert.equal(h.calls.save,0);const html=renderLegacyCaseHistory(review.historyCases);assert.match(html,/Synthetic complaint team/);assert.match(html,/COMPLAINT-ONLY/);assert.match(html,/2026-12-01/);assert(!html.includes('<script>'));assert.match(html,/&lt;script&gt;/);
 await historyCommit(h);assert.equal(h.calls.save,1);assert.equal(h.calls.historySave,0);assert.deepEqual(h.state().accounts.newham.cases,legacy.accounts.newham.cases);assert.equal(h.raw(),raw);
 const retry=await read(h);assert.equal(retry.historyCases.length,0);await commit(h);assert.equal(h.state().accounts.newham.cases.length,1);
});

test('Benefits-only and complaint-only histories survive actual encrypted moving import and readback together',async()=>{
 const {createWorkspaceStore}=await import('../dist/workspace-store.js'),{handleWorkspace}=await import('../worker/workspace.js'),{syntheticEnvironment}=await import('./helpers/synthetic-bucket.js'),{enableMovingBenefits}=await import('../dist/moving-model.js'),{freshCorrespondence,appendComplaintEvent,correspondenceCase}=await import('../dist/correspondence-model.js');
 const env=syntheticEnvironment(),paths=[],store=createWorkspaceStore({fetchImpl:async(path,options={})=>{paths.push([options.method||'GET',path]);return handleWorkspace(new Request('https://synthetic.test'+path,{...options,headers:{...options.headers,origin:'https://synthetic.test','oai-authenticated-user-id':'synthetic-benefits-complaint-owner'}}),env);}});
 await store.load();let current=fixture();await store.save(current,{storageConsent:true});const retained=structuredClone(current.accounts.newham.cases[0]),legacy=movingFixture();
 let move=reviewMovingDetails(enableMovingBenefits(legacy.moves[0]));move=recordMovingOutcome(move,'benefits',{id:'50000000-0000-4000-8000-000000000001',kind:'reported',recordedOn:'2026-11-02',reference:'BENEFITS-ROUNDTRIP'},'2026-12-04');legacy.moves=[move];
 for(const update of movingCaseUpdates(move,legacy.accounts,COUNCILS,'2026-12-04')){const cases=legacy.accounts[update.councilId].cases,index=cases.findIndex(item=>item.id===update.case.id);if(index<0)cases.push(update.case);else cases[index]=update.case;}
 const correspondence=appendComplaintEvent(freshCorrespondence(),{track:'service',recipient:'Synthetic Southwark complaints',event:{id:'50000000-0000-4000-8000-000000000002',kind:'sent',stage:'stage-1',date:'2026-12-01',reference:'COMPLAINT-ROUNDTRIP',note:'Actual resident record in synthetic fixture',relatedId:'',promisedDate:''}},'2026-12-04');legacy.accounts.southwark.cases.push(correspondenceCase(correspondence,entry('complaint-history')));
 const raw=JSON.stringify(legacy),controller=createLegacyMigration({getStorage:()=>({getItem:()=>raw}),workspaceStore:store,getWorkspace:()=>current,onImported:value=>{current=value;}}),review=await controller.read({ownershipConfirmed:true});assert.equal(review.historyMoves.length,1);assert.equal(review.historyCases.length,1);
 await assert.rejects(controller.commit({storageConsent:true,recipientConfirmed:true}),{code:'HISTORY_CONSENT_REQUIRED'});await controller.commit({storageConsent:true,recipientConfirmed:true,historyConsent:true});assert(paths.some(([method,path])=>method==='POST'&&path.endsWith('/moving-import')));
 const readback=await store.load({recheck:true});assert.deepEqual(readback.workspace,current);assert.deepEqual(current.moves[0].followUps.benefits,move.followUps.benefits);assert.deepEqual(current.accounts.southwark.cases.find(item=>item.id==='complaint-history').correspondence,correspondence);assert.deepEqual(current.accounts.newham.cases.find(item=>item.id===retained.id),retained);assert.equal(controller.original(),raw);
});

const unfinishedMovingDraft=councilId=>({version:1,kind:'moving',councilId,recordId:'',baseSignature:'new',updatedAt:'2026-12-04T10:00:00.000Z',fields:{...Object.fromEntries([...Object.keys(MOVING_DETAIL_LIMITS),...MOVING_DATE_FIELDS].map(key=>[key,''])),fromCouncil:councilId,toCouncil:councilId==='newham'?'southwark':'newham',tenure:'unknown',oldAddress:'Unfinished synthetic address'}});
test('older unfinished forms are refused explicitly while original bytes remain downloadable and nothing is written',async()=>{
 for(const councilId of ['newham','southwark']){const legacy=fixture();legacy.accounts[councilId].formDrafts=[unfinishedMovingDraft(councilId)];assert(isValidState(legacy));const h=harness(legacy),raw=h.raw();await assert.rejects(read(h),error=>error.code==='UNFINISHED_FORMS'&&/unfinished forms/.test(error.message)&&/nothing has been imported or discarded/.test(error.message));assert.equal(h.controller.original(),raw);assert.equal(h.raw(),raw);assert.equal(h.calls.save,0);assert.equal(h.calls.remove,0);}
});
test('ordinary import keeps current saved unfinished forms exactly in their original council',async()=>{
 const current=freshState(false);for(const councilId of ['newham','southwark'])current.accounts[councilId].formDrafts=[unfinishedMovingDraft(councilId)];assert(isValidState(current));const before=structuredClone(current),h=harness(fixture(),current);const review=await read(h);assert.deepEqual(review.conflicts,[]);await commit(h);for(const councilId of ['newham','southwark'])assert.deepEqual(h.state().accounts[councilId].formDrafts,before.accounts[councilId].formDrafts);
});
test('remote unfinished forms absent or different in the local tab block ordinary legacy import without loss',async()=>{
 for(const mode of ['missing','changed']){const local=freshState(false),remote=freshState(false);remote.accounts.newham.formDrafts=[unfinishedMovingDraft('newham')];if(mode==='changed'){local.accounts.newham.formDrafts=[unfinishedMovingDraft('newham')];local.accounts.newham.formDrafts[0].fields.oldAddress='Different unfinished synthetic address';}const h=harness(fixture(),local);h.setServer(remote);const raw=h.raw(),before=JSON.stringify(local),review=await read(h);assert(review.conflicts.some(item=>/unfinished form/.test(item.message)));await assert.rejects(commit(h),{code:'CONFLICT'});assert.equal(JSON.stringify(h.state()),before);assert.equal(h.raw(),raw);assert.equal(h.calls.save,0);assert.equal(h.calls.remove,0);}
});
