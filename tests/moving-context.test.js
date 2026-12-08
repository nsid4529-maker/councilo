import test from 'node:test';
import assert from 'node:assert/strict';
import {handleWorkspace,checkMovingContext} from '../worker/workspace.js';
import {freshState} from '../dist/model.js';
import {createMovingRecord,reviewMovingDetails,movingCaseUpdates} from '../dist/moving-model.js';
import {COUNCILS} from '../dist/councils.js';

async function fixture(){
 const objects=new Map();let serial=0;
 const env={VAULT_ENCRYPTION_KEY:Buffer.alloc(32,17).toString('base64'),VAULT_BUCKET:{async get(key){const r=objects.get(key);return r?{etag:r.etag,size:r.text.length,text:async()=>r.text}:null;},async put(key,text,{onlyIf}){const r=objects.get(key);if(onlyIf.etagDoesNotMatch==='*'&&r||onlyIf.etagMatches!==undefined&&onlyIf.etagMatches!==r?.etag)return null;const etag='test-'+(++serial);objects.set(key,{etag,text});return {etag};}}};
 const request=(path,method,body,user='synthetic-a',origin='https://borough.test')=>new Request('https://borough.test'+path,{method,headers:{...(user?{'oai-authenticated-user-id':user}:{}),origin,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const call=async(path,method,body,user,origin)=>{const r=await handleWorkspace(request(path,method,body,user,origin),env);return{status:r.status,...await r.json()};};
 const loaded=await call('/api/workspace','GET'),state=freshState(false);
 const move=reviewMovingDetails(createMovingRecord({id:'11111111-1111-4111-8111-111111111111',fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'Synthetic old address',newAddress:'Synthetic new address',moveOutDate:'2026-12-01',moveInDate:'2026-12-02'}}));state.moves=[move];
 for(const update of movingCaseUpdates(move,state.accounts,COUNCILS,'2026-12-04'))state.accounts[update.councilId].cases.push(update.case);
 const saved=await call('/api/workspace','PUT',{workspace:state,storageConsent:true,revision:loaded.revision,identityScope:loaded.identityScope});assert.equal(saved.status,200);
 const body={identityScope:saved.identityScope,moveContext:{moveId:move.id,revision:move.revision,side:'outgoing',council:'newham',workspaceRevision:saved.revision}};
 return {env,state,call,body,saved};
}
test('saved moving context returns only metadata and matches each council side',async()=>{
 const f=await fixture();const r=await f.call('/api/agent/move-context','POST',f.body);assert.equal(r.status,200);assert.deepEqual(r,{status:200,...f.body});assert(!JSON.stringify(r).includes('Synthetic old address'));
 const incoming={...f.body,moveContext:{...f.body.moveContext,side:'incoming',council:'southwark'}};
 assert.equal((await f.call('/api/agent/move-context','POST',incoming)).status,200);
 assert.equal((await f.call('/api/agent/move-context','POST',{...f.body,moveContext:{...f.body.moveContext,side:'incoming'}})).code,'MOVING_CHANGED');
});
test('identity, origin, malformed metadata and unencrypted environments fail closed',async()=>{
 const f=await fixture();assert.equal((await f.call('/api/agent/move-context','POST',f.body,'synthetic-b')).code,'IDENTITY_CHANGED');
 assert.equal((await f.call('/api/agent/move-context','POST',f.body,null)).status,401);assert.equal((await f.call('/api/agent/move-context','POST',f.body,undefined,'https://other.test')).status,403);
 assert.equal((await f.call('/api/agent/move-context','POST',{...f.body,facts:{fullName:'not allowed'}})).status,400);
 assert.equal((await f.call('/api/agent/move-context','GET')).status,405);
 await assert.rejects(checkMovingContext('synthetic-a',{},f.body.identityScope,f.body.moveContext),error=>error.status===503);
});
test('a workspace change or removed review invalidates a running moving handoff',async()=>{
 const f=await fixture();f.state.moves[0].reviewed=false;
 const saved=await f.call('/api/workspace','PUT',{workspace:f.state,storageConsent:true,revision:f.saved.revision,identityScope:f.saved.identityScope});assert.equal(saved.status,200);
 assert.equal((await f.call('/api/agent/move-context','POST',f.body)).code,'MOVING_CHANGED');
 assert.equal((await f.call('/api/agent/move-context','POST',{...f.body,moveContext:{...f.body.moveContext,workspaceRevision:saved.revision}})).code,'MOVING_CHANGED');
});
test('delete and recreation of the same move ID and revision cannot revive old handoffs',async()=>{
 const f=await fixture();const deleted=await f.call('/api/workspace','DELETE',{identityScope:f.saved.identityScope,revision:f.saved.revision});assert.equal(deleted.status,200);
 f.state.moves[0].details.oldAddress='Replacement synthetic address';
 const recreated=await f.call('/api/workspace','PUT',{workspace:f.state,storageConsent:true,identityScope:deleted.identityScope,revision:deleted.revision});assert.equal(recreated.status,200);
 assert.equal((await f.call('/api/agent/move-context','POST',f.body)).code,'MOVING_CHANGED');
});
