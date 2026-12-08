import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {handleWorkspace,validWorkspace,validWorkspaceTransition,validMovingHistoryImport} from '../worker/workspace.js';
import {createMovingRecord,reviewMovingDetails,recordMovingOutcome,movingCaseUpdates} from '../dist/moving-model.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';

const ledgerId='10000000-0000-4000-8000-000000000001',entryId='20000000-0000-4000-8000-000000000002',reversalId='30000000-0000-4000-8000-000000000003';
const ledger=()=>({version:1,id:ledgerId,label:'Synthetic private split',taxYear:'2026/27',sourceKind:'estimate',sourceLabel:'',sourceDate:'',totalPence:10001,agreementConfirmed:true,members:[{alias:'A',sharePence:5001},{alias:'B',sharePence:5000}],entries:[{id:entryId,kind:'contribution',alias:'A',date:'2026-12-01',amountPence:2000,reversesId:''}]});
const state=()=>{const s=freshState(false);s.accounts.newham.ledgers=[ledger()];return s;};
const parity=(s,expected)=>{assert.equal(isValidState(s),expected);assert.equal(validWorkspace(s),expected);};
const transition=(before,after,expected)=>{assert.equal(isValidStateTransition(before,after),expected);assert.equal(validWorkspaceTransition(before,after),expected);};
async function call(env,method='GET',body,user='synthetic-a'){
 const response=await handleWorkspace(new Request('https://borough.test/api/workspace',{method,headers:{origin:'https://borough.test','content-type':'application/json',...(user?{'oai-authenticated-user-id':user}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);
 return {status:response.status,...await response.json()};
}
const body=(loaded,workspace)=>({identityScope:loaded.identityScope,revision:loaded.revision,storageConsent:true,workspace});

test('legacy workspaces remain valid; ledgers share strict client/server schema and ownership',()=>{
 parity(freshState(false),true);const baseline=state();parity(baseline,true);transition(null,baseline,true);
 const empty=freshState(false);empty.accounts.newham.ledgers=[];parity(empty,true);transition(freshState(false),empty,true);transition(empty,freshState(false),true);
 for(const mutate of [s=>s.accounts.newham.ledgers=null,s=>s.accounts.newham.ledgers[0].bankAccount='forbidden',s=>s.accounts.newham.ledgers[0].members[0].sharePence++,s=>s.accounts.newham.ledgers[0].agreementConfirmed=false,s=>s.accounts.newham.ledgers[0].entries[0].amountPence=1.5,s=>s.accounts.newham.ledgers.push(structuredClone(s.accounts.newham.ledgers[0])),s=>s.accounts.southwark.ledgers=structuredClone(s.accounts.newham.ledgers),s=>s.accounts.newham.ledgers=Array.from({length:11},(_,i)=>({...ledger(),id:`10000000-0000-4000-8000-${String(i).padStart(12,'0')}`}))]){
  const changed=structuredClone(baseline);mutate(changed);parity(changed,false);
 }
});

test('ordinary saves append contributions/reversals but cannot erase or rewrite progressed agreements',()=>{
 const before=state();
 for(const mutate of [s=>delete s.accounts.newham.ledgers,s=>s.accounts.newham.ledgers=[],s=>s.accounts.newham.ledgers[0].entries=[],s=>s.accounts.newham.ledgers[0].entries[0].date='2026-12-02',s=>s.accounts.newham.ledgers[0].label='Rewritten agreement',s=>{s.accounts.newham.ledgers[0].members[0].sharePence=6001;s.accounts.newham.ledgers[0].members[1].sharePence=4000;},s=>{s.accounts.southwark.ledgers=s.accounts.newham.ledgers;delete s.accounts.newham.ledgers;}]){
  const after=structuredClone(before);mutate(after);transition(before,after,false);
 }
 const after=structuredClone(before);after.accounts.newham.ledgers[0].entries.push({id:reversalId,kind:'reversal',alias:'A',date:'2026-12-02',amountPence:2000,reversesId:entryId});transition(before,after,true);
 for(const mutate of [s=>s.accounts.newham.ledgers[0].entries[1].amountPence=1000,s=>s.accounts.newham.ledgers[0].entries[1].alias='B',s=>s.accounts.newham.ledgers[0].entries.push({...s.accounts.newham.ledgers[0].entries[1],id:'40000000-0000-4000-8000-000000000004'})]){const invalid=structuredClone(after);mutate(invalid);parity(invalid,false);}
 const draft=state();draft.accounts.newham.ledgers[0].entries=[];transition(draft,freshState(false),true);
});

test('encrypted contribution history is scoped to the resident, CAS protected and explicitly deletable',async()=>{
 const env=syntheticEnvironment(),a=await call(env),b=await call(env,'GET',undefined,'synthetic-b'),workspace=state();
 assert.equal((await call(env,'PUT',body(a,workspace),null)).status,401);
 assert.equal((await call(env,'PUT',body(a,workspace),'synthetic-b')).code,'IDENTITY_CHANGED');
 const saved=await call(env,'PUT',body(a,workspace));assert.equal(saved.status,200);assert.deepEqual(saved.workspace,workspace);assert.equal((await call(env,'GET',undefined,'synthetic-b')).workspace,null);
 assert.equal((await call(env,'PUT',body(a,workspace))).status,409);
 assert.equal((await call(env,'PUT',body(saved,freshState(false)))).code,'HISTORY_CHANGED');
 assert.deepEqual((await call(env)).workspace,workspace);
 const one=structuredClone(workspace),two=structuredClone(workspace);one.accounts.newham.ledgers[0].entries.push({id:reversalId,kind:'reversal',alias:'A',date:'2026-12-02',amountPence:2000,reversesId:entryId});two.accounts.newham.ledgers[0].entries.push({id:reversalId,kind:'contribution',alias:'B',date:'2026-12-02',amountPence:1000,reversesId:''});
 const results=await Promise.all([call(env,'PUT',body(saved,one)),call(env,'PUT',body(saved,two))]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.equal((await call(env,'PUT',body(b,workspace),'synthetic-b')).status,200);
 for(const record of env.VAULT_BUCKET.objects.values())assert(!record.value.includes('Synthetic private split'));
 const loaded=await call(env);assert.equal((await call(env,'DELETE',{identityScope:loaded.identityScope,revision:loaded.revision})).status,200);assert.equal((await call(env)).workspace,null);assert.deepEqual((await call(env,'GET',undefined,'synthetic-b')).workspace,workspace);
});

test('moving history imports preserve every existing private ledger exactly',()=>{
 const before=state(),next=structuredClone(before),moveId='50000000-0000-4000-8000-000000000005';
 const move=recordMovingOutcome(reviewMovingDetails(createMovingRecord({id:moveId,fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'Synthetic old',newAddress:'Synthetic new',moveOutDate:'2026-12-01',moveInDate:'2026-12-02'}})),'outgoing',{id:'60000000-0000-4000-8000-000000000006',kind:'reported',recordedOn:'2026-12-03'},'2026-12-04');
 next.moves=[move];for(const update of movingCaseUpdates(move,next.accounts,{newham:{name:'Newham'},southwark:{name:'Southwark'}},'2026-12-04'))next.accounts[update.councilId].cases.push(update.case);
 assert.equal(validMovingHistoryImport(before,next,[moveId]),true);
 for(const mutate of [s=>delete s.accounts.newham.ledgers,s=>s.accounts.newham.ledgers[0].entries.push({id:reversalId,kind:'reversal',alias:'A',date:'2026-12-02',amountPence:2000,reversesId:entryId})]){const changed=structuredClone(next);mutate(changed);assert.equal(validMovingHistoryImport(before,changed,[moveId]),false);}
});
