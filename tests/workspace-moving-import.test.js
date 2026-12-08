import test from 'node:test';
import assert from 'node:assert/strict';
import {handleWorkspace,validMovingHistoryImport,validWorkspaceTransition} from '../worker/workspace.js';
import {freshState} from '../dist/model.js';
import {createMovingRecord,reviewMovingDetails,recordMovingOutcome,updateMovingDetails,movingCaseUpdates,enableMovingBenefits} from '../dist/moving-model.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
const id='10000000-0000-4000-8000-000000000001',otherId='20000000-0000-4000-8000-000000000002';
const freshMove=(moveId=id)=>createMovingRecord({id:moveId,fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'Synthetic former home',newAddress:'Synthetic next home',moveOutDate:'2026-12-01',moveInDate:'2026-12-02'}});
const reportedMove=(moveId=id)=>recordMovingOutcome(reviewMovingDetails(freshMove(moveId)),'outgoing',{id:moveId===id?'30000000-0000-4000-8000-000000000003':'40000000-0000-4000-8000-000000000004',kind:'reported',recordedOn:'2026-12-02',reference:'SYNTHETIC-REPORTED'},'2026-12-04');
function addMove(state,move){state.moves||=[];const index=state.moves.findIndex(item=>item.id===move.id);if(index<0)state.moves.push(move);else state.moves[index]=move;for(const update of movingCaseUpdates(move,state.accounts,{newham:{name:'Newham'},southwark:{name:'Southwark'}},'2026-12-04')){const cases=state.accounts[update.councilId].cases,at=cases.findIndex(item=>item.id===update.case.id);if(at<0)cases.push(update.case);else cases[at]=update.case;}return state;}
const request=(path,method,body,user='synthetic-a',origin='https://borough.test')=>new Request('https://borough.test'+path,{method,headers:{'content-type':'application/json',origin,...(user?{'oai-authenticated-user-id':user}:{})},...(body?{body:JSON.stringify(body)}:{})});
async function call(env,path='/api/workspace',method='GET',body,user,origin){const r=await handleWorkspace(request(path,method,body,user,origin),env);return{status:r.status,...await r.json()};}
const importBody=(loaded,workspace,reviewedMoveIds=[id])=>({workspace,reviewedMoveIds,historyConsent:true,storageConsent:true,identityScope:loaded.identityScope,revision:loaded.revision});
const post=(env,body,user,origin)=>call(env,'/api/workspace/moving-import','POST',body,user,origin);
const ordinary=(env,loaded,workspace)=>call(env,'/api/workspace','PUT',{workspace,storageConsent:true,identityScope:loaded.identityScope,revision:loaded.revision});

test('explicit reviewed import saves both councils and resident-recorded history atomically; ordinary PUT remains protected',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env),state=addMove(freshState(false),reportedMove());
 assert.equal(validWorkspaceTransition(null,state),false);assert.equal((await ordinary(env,loaded,state)).code,'HISTORY_CHANGED');assert.equal(env.VAULT_BUCKET.objects.size,0);
 const imported=await post(env,importBody(loaded,state));assert.equal(imported.status,200);assert.deepEqual(imported.importedMoveIds,[id]);assert.deepEqual(imported.workspace,state);assert.deepEqual((await call(env)).workspace,state);
 assert.equal(env.VAULT_BUCKET.objects.size,1);for(const stored of env.VAULT_BUCKET.objects.values())assert(!stored.value.includes('Synthetic former home'));
 const rewritten=structuredClone(state);rewritten.moves[0].legs.outgoing.entries[0].reference='REWRITTEN';assert.equal((await ordinary(env,imported,rewritten)).code,'HISTORY_CHANGED');
});

test('import requires current identity, same origin and both explicit consents',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env),state=addMove(freshState(false),reportedMove()),body=importBody(loaded,state);
 assert.equal((await post(env,body,null)).status,401);assert.equal((await post(env,body,'synthetic-b')).code,'IDENTITY_CHANGED');assert.equal((await post(env,body,undefined,'https://other.test')).status,403);
 for(const key of ['historyConsent','storageConsent']){assert.equal((await post(env,{...body,[key]:false})).status,400);const missing={...body};delete missing[key];assert.equal((await post(env,missing)).status,400);}
 assert.equal((await call(env,'/api/workspace/moving-import','GET')).status,405);assert.equal((await post(env,{...body,targetUser:'synthetic-b'})).status,400);assert.equal(env.VAULT_BUCKET.objects.size,0);
});

test('reviewed IDs must exactly cover every exceptional new move, including revised drafts with no reports',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env),revised=updateMovingDetails(freshMove(otherId),{...freshMove(otherId).details,newAddress:'Synthetic edited draft'}),state=addMove(addMove(freshState(false),reportedMove()),revised);
 for(const ids of [[],[id],[otherId],[id,id],[id,otherId,'50000000-0000-4000-8000-000000000005'],[null]])assert.equal((await post(env,importBody(loaded,state,ids))).status,409);
 const imported=await post(env,importBody(loaded,state,[otherId,id]));assert.equal(imported.status,200);assert.deepEqual(imported.importedMoveIds,[otherId,id]);assert.equal(imported.workspace.moves[1].legs.outgoing.entries.length,0);
 const normal=addMove(freshState(false),freshMove());assert.equal(validMovingHistoryImport(null,normal,[id]),false,'A fresh ordinary draft does not need exceptional import.');
});

test('existing server records cannot be removed, edited or replaced by the import exception',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env),baseline=addMove(freshState(false),freshMove(otherId));baseline.accounts.newham.cases.push({id:'existing-case',type:'query',title:'Existing synthetic case',status:'Draft',due:'',urgent:false,notes:'Keep this note.',logs:[]});baseline.accounts.newham.payments.push({id:'existing-payment',date:'2026-12-01',amount:12000,paid:false,year:'2026/27',note:'Synthetic'});
 const saved=await ordinary(env,loaded,baseline);assert.equal(saved.status,200);const candidate=addMove(structuredClone(baseline),reportedMove());
 const mutations=[s=>s.accounts.newham.profile.adults=2,s=>s.accounts.newham.cases.find(c=>c.id==='existing-case').notes='Changed',s=>s.accounts.newham.cases=s.accounts.newham.cases.filter(c=>c.id!=='existing-case'),s=>s.accounts.newham.payments[0].paid=true,s=>s.moves.find(m=>m.id===otherId).followUps.notes='Changed',s=>s.demo=true];
 for(const mutate of mutations){const changed=structuredClone(candidate);mutate(changed);assert.equal((await post(env,importBody(saved,changed))).status,409);}
 assert.deepEqual((await call(env)).workspace,baseline);assert.equal((await post(env,importBody(saved,candidate))).status,200);
});

test('existing move ID collision and unrelated moving-history bypass cannot be authorised by the ID list',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env),baseline=addMove(freshState(false),reviewMovingDetails(freshMove())),saved=await ordinary(env,loaded,baseline);
 const collision=addMove(structuredClone(baseline),reportedMove());assert.equal((await post(env,importBody(saved,collision))).status,409);
 const more=addMove(addMove(freshState(false),reportedMove()),reportedMove(otherId));assert.equal(validMovingHistoryImport(null,more,[id]),false);
 assert.deepEqual((await call(env)).workspace,baseline);
});

test('imported histories require complete answers, consistent revision snapshots and correction semantics',async()=>{
 const base=addMove(freshState(false),reportedMove());
 for(const mutate of [s=>s.moves[0].legs.outgoing.entries[0].details.oldAddress='',s=>s.moves[0].legs.outgoing.entries[0].details.newAddress='Different same revision',s=>{const move=s.moves[0];move.legs.incoming.entries=[{...structuredClone(move.legs.outgoing.entries[0]),id:move.legs.outgoing.entries[0].id}];},s=>s.accounts.newham.cases.find(c=>c.id.endsWith(':outgoing')).type='query']){const changed=structuredClone(base);mutate(changed);assert.equal(validMovingHistoryImport(null,changed,[id]),false);}
 const old=reportedMove(),edited=reviewMovingDetails(updateMovingDetails(old,{...old.details,newAddress:'Synthetic correction'}));
 const corrected=recordMovingOutcome(edited,'outgoing',{id:'60000000-0000-4000-8000-000000000006',kind:'correction-reported',recordedOn:'2026-12-03'},'2026-12-04');assert.equal(validMovingHistoryImport(null,addMove(freshState(false),corrected),[id]),true);
 const mislabeled=structuredClone(corrected);mislabeled.legs.outgoing.entries[1].kind='reported';assert.equal(validMovingHistoryImport(null,addMove(freshState(false),mislabeled),[id]),false);
});

test('incomplete pair, concurrent imports and stale retry cannot create partial or duplicate records',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env),state=addMove(freshState(false),reportedMove()),half=structuredClone(state);half.accounts.southwark.cases=[];
 assert.equal((await post(env,importBody(loaded,half))).status,400);assert.equal(env.VAULT_BUCKET.objects.size,0);
 const body=importBody(loaded,state),results=await Promise.all([post(env,body),post(env,body)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal((await call(env)).workspace.moves.length,1);
 assert.equal((await post(env,body)).status,409);assert.deepEqual((await call(env)).workspace,state);
});

test('storage failure preserves the candidate for a later atomic retry and writes no partial pair',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env),state=addMove(freshState(false),reportedMove()),body=importBody(loaded,state),put=env.VAULT_BUCKET.put.bind(env.VAULT_BUCKET);
 env.VAULT_BUCKET.put=async()=>{throw new Error('Synthetic storage unavailable');};assert.equal((await post(env,body)).status,500);assert.equal(env.VAULT_BUCKET.objects.size,0);
 env.VAULT_BUCKET.put=put;assert.equal((await post(env,body)).status,200);assert.deepEqual((await call(env)).workspace,state);
});

test('valid issue metadata on newly imported moving cases is preserved exactly, never stripped',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env),state=addMove(freshState(false),reportedMove());
 const issue={facts:{kind:'no-reply',intent:'inquiry',what:'Synthetic moving enquiry',outcome:'Confirm the recorded move',contactDate:'2026-12-02',deadline:'',checkDate:'',reference:'SYNTHETIC-ISSUE',confirmation:'no',followUp:true,evidence:['application'],noticeStage:'',hearingDate:''},draft:'Synthetic exact draft, not sent.'};
 state.accounts.newham.cases.find(item=>item.id.endsWith(':outgoing')).issue=structuredClone(issue);
 const result=await post(env,importBody(loaded,state));assert.equal(result.status,200);assert.deepEqual(result.workspace.accounts.newham.cases.find(item=>item.id.endsWith(':outgoing')).issue,issue);assert.deepEqual((await call(env)).workspace,state);
});

test('import uses the same council-side reference comparison while keeping original snapshots exact',async()=>{
 for(const side of ['outgoing','incoming']){
  const original=recordMovingOutcome(reviewMovingDetails(freshMove()),side,{id:'70000000-0000-4000-8000-000000000007',kind:'reported',recordedOn:'2026-12-02'},'2026-12-04');
  const opposite=side==='outgoing'?'newAccountReference':'oldAccountReference',own=side==='outgoing'?'oldAccountReference':'newAccountReference';
  const edited=reviewMovingDetails(updateMovingDetails(original,{...original.details,[opposite]:'SYNTHETIC-OTHER-PROPERTY'}));
  const repeated=recordMovingOutcome(edited,side,{id:'80000000-0000-4000-8000-000000000008',kind:'reported',recordedOn:'2026-12-03'},'2026-12-04');
  const state=addMove(freshState(false),repeated),env=syntheticEnvironment(),loaded=await call(env);
  assert.equal(validMovingHistoryImport(null,state,[id]),true);
  assert.equal((await post(env,importBody(loaded,state))).status,200);
  assert.deepEqual((await call(env)).workspace.moves[0].legs[side].entries[0],original.legs[side].entries[0]);
  // The comparison cannot excuse a changed reference belonging to this council,
  // either reference within one council, or inconsistent facts at one revision.
  const ownChanged=structuredClone(repeated);ownChanged.details[own]='SYNTHETIC-OWN-CHANGE';ownChanged.legs[side].entries[1].details[own]='SYNTHETIC-OWN-CHANGE';
  assert.equal(validMovingHistoryImport(null,addMove(freshState(false),ownChanged),[id]),false);
  const within=structuredClone(repeated);within.toCouncil=within.fromCouncil;
  assert.equal(validMovingHistoryImport(null,addMove(freshState(false),within),[id]),false);
  const inconsistent=structuredClone(repeated);inconsistent.legs[side].entries[1].details[opposite]='SYNTHETIC-DIFFERENT-SNAPSHOT';
  assert.equal(validMovingHistoryImport(null,addMove(freshState(false),inconsistent),[id]),false);
 }
});

test('Benefits-only reported history requires explicit import, remains coherent and cannot be deleted',async()=>{
 const draft=enableMovingBenefits(reviewMovingDetails(freshMove()));
 const report=recordMovingOutcome(draft,'benefits',{id:'70000000-0000-4000-8000-000000000007',kind:'reported',recordedOn:'2026-12-03',reference:'SYNTHETIC-BENEFITS'},'2026-12-04');
 const env=syntheticEnvironment(),loaded=await call(env),state=addMove(freshState(false),report);
 assert.equal((await ordinary(env,loaded,state)).code,'HISTORY_CHANGED');
 const tampered=structuredClone(state);tampered.moves[0].followUps.benefits.entries[0].details.oldAddress='Wrong same revision';assert.equal(validMovingHistoryImport(null,tampered,[id]),false);
 const imported=await post(env,importBody(loaded,state));assert.equal(imported.status,200);assert.deepEqual(imported.workspace,state);
 const removed=structuredClone(state);removed.moves=[];for(const account of Object.values(removed.accounts))account.cases=account.cases.filter(item=>!item.id.startsWith('move:'));
 assert.equal((await ordinary(env,imported,removed)).code,'HISTORY_CHANGED');
});
