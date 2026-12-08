import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {handleWorkspace,validWorkspace,validWorkspaceTransition} from '../worker/workspace.js';
import {freshMoveRecovery,updateMoveRecovery,reviewMoveRecovery,recordMoveRecoveryEvent,moveRecoveryCase} from '../dist/move-recovery-model.js';
import {planLegacyImport} from '../dist/legacy-migration.js';
import {COUNCILS} from '../dist/councils.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';

const id='10000000-0000-4000-8000-000000000001',eventId='20000000-0000-4000-8000-000000000002',nextId='30000000-0000-4000-8000-000000000003';
const reviewed=()=>reviewMoveRecovery(updateMoveRecovery(freshMoveRecovery('newham'),{oldAddress:'Synthetic former home',moveOutDate:'2026-10-01',tenancyEndDate:'2026-10-31',newOccupancyDate:'2026-10-02',disputedFrom:'2026-11-01',disputedTo:'2026-11-30',referralOrganisation:'oneSource',evidence:['tenancy','referral-notice']}));
const progressed=()=>recordMoveRecoveryEvent(reviewed(),{id:eventId,kind:'reported',date:'2026-12-01',reference:'SYNTHETIC-REPORT',note:'Resident recorded report, not a verified receipt.'},'2026-12-04');
function workspace(record=progressed()) {const state=freshState(false);state.accounts.newham.cases=[moveRecoveryCase(record,null,id,'2026-12-04')];return state;}
const parity=(state,expected)=>{assert.equal(isValidState(state),expected);assert.equal(validWorkspace(state),expected);};
const transition=(before,after,expected)=>{assert.equal(isValidStateTransition(before,after),expected);assert.equal(validWorkspaceTransition(before,after),expected);};
async function call(env,method='GET',body,user='synthetic-a'){
 const response=await handleWorkspace(new Request('https://borough.test/api/workspace',{method,headers:{origin:'https://borough.test','content-type':'application/json',...(user?{'oai-authenticated-user-id':user}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);
 return{status:response.status,...await response.json()};
}
const body=(loaded,state)=>({identityScope:loaded.identityScope,revision:loaded.revision,storageConsent:true,workspace:state});

test('move-recovery schema is optional, owner-bound, strict and compatible with older workspaces',()=>{
 parity(freshState(false),true);const state=workspace();parity(state,true);transition(null,state,true);
 assert.equal(state.accounts.newham.cases[0].moveRecovery.disputedPence,null);
 for(const mutate of [s=>s.accounts.newham.cases[0].type='query',s=>s.accounts.newham.cases[0].moveRecovery.oldCouncil='southwark',s=>s.accounts.newham.cases[0].moveRecovery.password='forbidden',s=>s.accounts.newham.cases[0].moveRecovery.disputedPence=-1,s=>s.accounts.newham.cases[0].moveRecovery.events[0].snapshot.moveOutDate='not-a-date',s=>s.accounts.newham.cases[0].moveRecovery.evidence.push('invented-proof')]){const changed=structuredClone(state);mutate(changed);parity(changed,false);}
});

test('reported recovery facts and contact-log history survive edits and cannot be deleted or rebound',()=>{
 const before=workspace();
 for(const mutate of [s=>s.accounts.newham.cases=[],s=>delete s.accounts.newham.cases[0].moveRecovery,s=>s.accounts.newham.cases[0].moveRecovery.events=[],s=>s.accounts.newham.cases[0].moveRecovery.events[0].note='Rewritten old event',s=>s.accounts.newham.cases[0].moveRecovery.events[0].snapshot.oldAddress='Rewritten old address',s=>s.accounts.newham.cases[0].logs=[],s=>s.accounts.newham.cases[0].logs[0].date='2026-12-02',s=>{s.accounts.southwark.cases=s.accounts.newham.cases;s.accounts.newham.cases=[];}]){const changed=structuredClone(before);mutate(changed);transition(before,changed,false);}
 const record=updateMoveRecovery(before.accounts.newham.cases[0].moveRecovery,{moveOutDate:'2026-10-03'}),after=structuredClone(before);after.accounts.newham.cases[0]=moveRecoveryCase(record,before.accounts.newham.cases[0],id,'2026-12-04');
 assert.equal(record.reviewed,false);assert.equal(record.events[0].snapshot.moveOutDate,'2026-10-01');transition(before,after,true);
 const draft=workspace(reviewed());transition(draft,freshState(false),true);
});

test('generic Done status requires an explicit current resolution; replies and bill review never auto-resolve',()=>{
 for(const kind of ['reported','council-reply','referral-contact','final-bill-review']){
  const record=recordMoveRecoveryEvent(reviewed(),{id:eventId,kind,date:'2026-12-01',reference:'SYNTHETIC',note:'Resident recorded contact.'},'2026-12-04'),state=workspace(record);
  state.accounts.newham.cases[0].status='Done';parity(state,false);
 }
 const resolved=recordMoveRecoveryEvent(reviewed(),{id:eventId,kind:'resolution',details:{billReviewed:true,referralChecked:true},date:'2026-12-01',reference:'SYNTHETIC',note:'Resident checked and recorded the specific outcome.'},'2026-12-04'),state=workspace(resolved);state.accounts.newham.cases[0].status='Done';parity(state,true);
 const changed=structuredClone(state);changed.accounts.newham.cases[0].moveRecovery=updateMoveRecovery(resolved,{disputedTo:'2026-12-01'});parity(changed,false);
});

test('ordinary event appends require the current reviewed snapshot while first-save resident histories stay supported',()=>{
 const before=workspace(),next=structuredClone(before),prior=before.accounts.newham.cases[0];
 const record=recordMoveRecoveryEvent(prior.moveRecovery,{id:nextId,kind:'council-reply',date:'2026-12-02',reference:'SYNTHETIC-REPLY',note:'Actual reply recorded by resident.'},'2026-12-04');
 next.accounts.newham.cases[0]=moveRecoveryCase(record,prior,id,'2026-12-04');transition(before,next,true);
 const unrelated=structuredClone(next);unrelated.accounts.newham.cases[0].moveRecovery.events[1].snapshot.oldAddress='Different historical facts';parity(unrelated,true);transition(before,unrelated,false);
 const unreviewed=structuredClone(next);unreviewed.accounts.newham.cases[0].moveRecovery.reviewed=false;parity(unreviewed,true);transition(before,unreviewed,false);
 // A resident can explicitly save an already prepared tab-only record for the
 // first time, including original snapshots that differ from later draft edits.
 transition(null,unrelated,true);
});

test('encrypted recovery history uses caller identity and CAS, without changing financial records',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env),state=workspace();
 assert.equal((await call(env,'PUT',body(loaded,state),null)).status,401);assert.equal((await call(env,'PUT',body(loaded,state),'synthetic-b')).code,'IDENTITY_CHANGED');
 const saved=await call(env,'PUT',body(loaded,state));assert.equal(saved.status,200);assert.deepEqual(saved.workspace,state);assert.equal((await call(env,'GET',undefined,'synthetic-b')).workspace,null);
 assert.equal((await call(env,'PUT',body(loaded,state))).status,409);assert.equal((await call(env,'PUT',body(saved,freshState(false)))).code,'HISTORY_CHANGED');
 const next=structuredClone(state),record=recordMoveRecoveryEvent(state.accounts.newham.cases[0].moveRecovery,{id:nextId,kind:'referral-contact',date:'2026-12-02',reference:'SYNTHETIC-FOLLOWUP',note:'Asked whether a hold was agreed; no hold inferred.'},'2026-12-04');next.accounts.newham.cases[0]=moveRecoveryCase(record,state.accounts.newham.cases[0],id,'2026-12-04');
 const results=await Promise.all([call(env,'PUT',body(saved,next)),call(env,'PUT',body(saved,state))]);assert.deepEqual(results.map(item=>item.status).sort(),[200,409]);
 const actual=await call(env);assert.deepEqual(actual.workspace.accounts.newham.payments,[]);for(const stored of env.VAULT_BUCKET.objects.values())assert(!stored.value.includes('Synthetic former home'));
 assert.equal((await call(env,'DELETE',{identityScope:actual.identityScope,revision:actual.revision})).status,200);assert.equal((await call(env)).workspace,null);
});

test('legacy imports preserve complete recovery snapshots or report conflicts without choosing a version',()=>{
 const state=workspace(),before=JSON.stringify(state),plan=planLegacyImport(freshState(false),state);assert.deepEqual(plan.workspace,state);assert.equal(JSON.stringify(state),before);
 const repeated=planLegacyImport(state,state);assert.equal(repeated.changes[0].duplicates,1);assert.deepEqual(repeated.workspace,state);
 const changed=structuredClone(state);changed.accounts.newham.cases[0].moveRecovery.events[0].note='Different resident record';const conflict=planLegacyImport(state,changed);assert.equal(conflict.workspace,null);assert(conflict.conflicts.some(item=>item.kind==='cases'));
});

test('public recovery routes carry checked sources and never advertise a guaranteed hold or liability result',()=>{
 for(const council of Object.values(COUNCILS)){
  const guide=council.moveRecoveryGuidance;assert.equal(guide.checked,'2026-12-04');assert.equal(guide.reviewAfter,'2027-01-04');
  assert.match(guide.liabilityNote,/does not by itself/);assert.match(guide.recoveryNote,/not a confirmed hold/);assert.match(guide.oneSourceNote,/only if your own notice names it/);
  assert.equal(guide.routes.oneSource.url,'https://enforcement.onesource.co.uk/contact/');assert.equal(guide.routes.challenge.url,council.issueRoutes.challenge);
  for(const source of guide.sources){assert(source.url.startsWith('https://'));assert.equal(source.checked,guide.checked);assert.equal(source.reviewAfter,guide.reviewAfter);}
 }
});
