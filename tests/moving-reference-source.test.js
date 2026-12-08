import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const fn=source.slice(codeIndex(source,'async function getSavedMovingReference('),codeIndex(source,'movingFlow=initMoving('));
const scope='a'.repeat(64),other='b'.repeat(64);
const record=()=>({identityScope:scope,revision:'synthetic-profile-1',record:{consent:{storage:true,agentRead:false},accounts:{newham:{address:'1 Synthetic Old Road',postcode:'E1 1AA',accountReference:'SYNTHETIC-OLD',email:'excluded@example.test'},southwark:{address:'2 Synthetic New Road',accountReference:'SYNTHETIC-NEW'}}}});
function harness(response=()=>record()){
 const calls=[],store={identityScope:scope,reset(reason){calls.push({reset:reason});store.identityScope=null;}};
 const context=vm.createContext({privateLocked:false,storageLoading:false,storageBusy:false,workspaceStore:store,fetch:async(path,options)=>{calls.push({path,options});const value=await response();return value instanceof Response?value:new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});}});
 vm.runInContext(fn,context);return {calls,store,context,get:councilId=>context.getSavedMovingReference({councilId,identityScope:scope})};
}
test('explicit moving reference read returns only the selected council address/reference and binds source revision',async()=>{
 const h=harness();const old=await h.get('newham'),incoming=await h.get('southwark');
 assert.equal(old.accountReference,'SYNTHETIC-OLD');assert.equal(incoming.accountReference,'SYNTHETIC-NEW');assert.equal(old.revision,'synthetic-profile-1');assert.equal(old.identityScope,scope);assert.equal(old.email,undefined);assert.equal(Object.keys(old).length,6);
 assert(h.calls.every(call=>call.path==='/api/vault'&&call.options.credentials==='same-origin'&&call.options.cache==='no-store'));
});
test('no profile, no reference and refused storage remain optional without invented account facts',async()=>{
 for(const change of [value=>value.record=null,value=>value.record.consent.storage=false,value=>delete value.record.accounts.newham,value=>value.record.accounts.newham.accountReference='']){
  const value=record();change(value);assert.equal(await harness(()=>value).get('newham'),null);
 }
});
test('foreign council, mismatched identity, changed session and invalid source all stop reuse',async()=>{
 const h=harness();await assert.rejects(h.get('other'),/Reopen/);assert.equal(h.calls.length,0);
 const wrong=harness(()=>({...record(),identityScope:other}));await assert.rejects(wrong.get('newham'),/changed/);assert.equal(wrong.store.identityScope,null);
 let resume;const delayed=harness(()=>new Promise(resolve=>resume=resolve));const pending=delayed.get('newham');delayed.store.identityScope=other;resume(record());await assert.rejects(pending,/changed/);assert.equal(delayed.store.identityScope,other);
 for(const change of [value=>value.revision=null,value=>value.record.accounts.newham.accountReference='x'.repeat(31),value=>value.record.accounts.newham.accountReference='bad\nreference',value=>value.record.accounts.newham.postcode={bad:true}]){const value=record();change(value);await assert.rejects(harness(()=>value).get('newham'),/verified/);}
});
test('unavailable reference read preserves local work; sign-out invalidates the bound session',async()=>{
 const unavailable=harness(()=>new Response('Unavailable',{status:503}));await assert.rejects(unavailable.get('newham'),/unavailable/);assert.equal(unavailable.store.identityScope,scope);
 const signedOut=harness(()=>new Response('',{status:401}));await assert.rejects(signedOut.get('newham'),/Sign in/);assert.equal(signedOut.store.identityScope,null);
});
