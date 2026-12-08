import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePlanner} from '../worker/planner.js';
import {handleWorkspace} from '../worker/workspace.js';
import {context,configuredKey,readRecord} from '../worker/vault.js';
import {freshState} from '../dist/model.js';
import {createMovingRecord,reviewMovingDetails,movingCaseUpdates} from '../dist/moving-model.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
const provider=()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify({mappings:[{fieldId:'old-address',factKey:'oldAddress'}],missing:[],reason:'A supplied synthetic address.'})}]}]});
const request=(path,method,body,user='synthetic-a')=>new Request('https://borough.test'+path,{method,headers:{origin:'https://borough.test','content-type':'application/json','oai-authenticated-user-id':user},...(body?{body:JSON.stringify(body)}:{})});
async function fixture(){
 const env=syntheticEnvironment(),get=await handleWorkspace(request('/api/workspace','GET'),env),loaded=await get.json(),state=freshState(false);
 const move=reviewMovingDetails(createMovingRecord({id:'10000000-0000-4000-8000-000000000001',fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'Synthetic former home',newAddress:'Synthetic next home',moveOutDate:'2026-12-01',moveInDate:'2026-12-02'}}));state.moves=[move];
 for(const update of movingCaseUpdates(move,state.accounts,{newham:{name:'Newham'},southwark:{name:'Southwark'}},'2026-12-04'))state.accounts[update.councilId].cases.push(update.case);
 const save=async(revision=loaded.revision)=>{const r=await handleWorkspace(request('/api/workspace','PUT',{workspace:state,storageConsent:true,identityScope:loaded.identityScope,revision}),env);assert.equal(r.status,200);return r.json();};
 const saved=await save(),payload={council:'newham',task:'moving',goal:'Review synthetic outgoing move fields',facts:{oldAddress:move.details.oldAddress},fields:[{id:'old-address',label:'Previous address',type:'textarea'}],aiConsent:true,identityScope:saved.identityScope,profileRevision:null,moveContext:{moveId:move.id,revision:1,side:'outgoing',council:'newham',workspaceRevision:saved.revision}};
 const call=async(body=payload,fetchImpl=async()=>provider(),user)=>{const r=await handlePlanner(request('/api/agent/plan','POST',body,user),env,fetchImpl);return{status:r.status,...await r.json()};};
 return {env,state,save,saved,payload,call};
}
test('linked planner validates and echoes saved metadata while provider receives no provenance identifiers',async()=>{
 const f=await fixture();const r=await f.call(f.payload,async(_url,options)=>{assert.equal(options.redirect,'error');const sent=JSON.parse(options.body);assert(!sent.input.includes(f.payload.moveContext.moveId));assert(!sent.input.includes(f.saved.revision));assert(!sent.input.includes(f.payload.identityScope));return provider();});
 assert.equal(r.status,200);assert.deepEqual(r.moveContext,f.payload.moveContext);assert.equal(r.mappings[0].factKey,'oldAddress');
});
test('stale or mismatched saved move cannot consume an AI request before refresh',async()=>{
 const f=await fixture();const workspaceKey='workspace/'+f.saved.identityScope,original=structuredClone(f.env.VAULT_BUCKET.objects.get(workspaceKey));let calls=0;const fetchImpl=async()=>{calls++;return provider();};
 for(const patch of [{moveContext:{...f.payload.moveContext,side:'incoming'}},{moveContext:{...f.payload.moveContext,workspaceRevision:'stale'}},{moveContext:{...f.payload.moveContext,revision:2}}])assert.equal((await f.call({...f.payload,...patch},fetchImpl)).code,'MOVING_CHANGED');
 assert.equal((await f.call({...f.payload,moveContext:{...f.payload.moveContext,council:'southwark'}},fetchImpl)).status,400);
 assert.equal((await f.call({...f.payload,task:'billing'},fetchImpl)).status,400);
 assert.equal((await f.call(f.payload,fetchImpl,'synthetic-b')).code,'IDENTITY_CHANGED');assert.equal(calls,0);assert.deepEqual(f.env.VAULT_BUCKET.objects.get(workspaceKey),original,'The exact encrypted workspace and revision stay unchanged');
 for(const user of ['synthetic-a','synthetic-b']){const stored=await readRecord(await context(user,f.env,configuredKey(f.env),'planner-limit'),()=>true);assert.equal(stored.record.count,0);assert.equal(stored.record.windowCount,0);assert.equal(stored.record.lease,null);assert.deepEqual(stored.record.reservations,[]);}
});
test('saved move change during provider work discards returned mappings rather than rebinding to the latest revision',async()=>{
 const f=await fixture();const r=await f.call(f.payload,async()=>{f.state.moves[0].reviewed=false;await f.save(f.saved.revision);return provider();});
 assert.equal(r.status,409);assert.equal(r.code,'MOVING_CHANGED');assert.equal(r.mappings,undefined);
});
