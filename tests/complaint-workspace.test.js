import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {freshCorrespondence,appendComplaintEvent,correspondenceCase} from '../dist/correspondence-model.js';
import {handleWorkspace,validWorkspace,validWorkspaceTransition} from '../worker/workspace.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
const event={id:'10000000-1111-4111-8111-111111111111',kind:'sent',stage:'stage-1',date:'2026-12-01',reference:'SYNTHETIC',note:'Synthetic complaint sent by resident',relatedId:'',promisedDate:''};
const record=()=>appendComplaintEvent(freshCorrespondence(),{track:'service',recipient:'Synthetic recipient',event},'2026-12-04');
const item=()=>correspondenceCase(record(),{id:'synthetic-case',title:'Synthetic complaint',type:'query',status:'Needs you',due:'',urgent:false,notes:'Keep exact',logs:[]});
const state=()=>{const value=freshState(false);value.accounts.newham.cases.push(item());return value;};
const request=(method,body,user='synthetic-a')=>new Request('https://borough.test/api/workspace',{method,headers:{'content-type':'application/json',origin:'https://borough.test','oai-authenticated-user-id':user},...(body?{body:JSON.stringify(body)}:{})});
const call=async(env,method,body,user)=>{const response=await handleWorkspace(request(method,body,user),env);return{status:response.status,...await response.json()};};
test('complaint-only history protects case namespace, logs and global event identities in client/server',()=>{
 const original=state();assert.equal(validWorkspace(original),true);assert.equal(isValidState(original),true);
 for(const change of [value=>value.accounts.newham.cases=[],value=>value.accounts.newham.cases[0].logs=[],value=>{const entry=value.accounts.newham.cases.pop();value.accounts.southwark.cases.push(entry);},value=>delete value.accounts.newham.cases[0].correspondence]){const next=structuredClone(original);change(next);assert.equal(validWorkspaceTransition(original,next),false);assert.equal(isValidStateTransition(original,next),false);}
 const duplicated=structuredClone(original);duplicated.accounts.southwark.cases.push({...item(),id:'other-case'});assert.equal(validWorkspace(duplicated),false);assert.equal(isValidState(duplicated),false);
});
test('encrypted complaint-only history requires the matching resident scope and revision',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env,'GET'),candidate=state(),body={workspace:candidate,storageConsent:true,identityScope:loaded.identityScope,revision:loaded.revision};
 assert.equal((await call(env,'PUT',body,'synthetic-b')).code,'IDENTITY_CHANGED');
 const saved=await call(env,'PUT',body);assert.equal(saved.status,200);assert.deepEqual(saved.workspace,candidate);assert.equal((await call(env,'PUT',body)).status,409);
 const edited=structuredClone(candidate);edited.accounts.newham.cases[0].correspondence.complaint.events[0].date='2026-11-30';assert.equal((await call(env,'PUT',{...body,workspace:edited,revision:saved.revision})).code,'HISTORY_CHANGED');
 assert.deepEqual((await call(env,'GET')).workspace,candidate);for(const stored of env.VAULT_BUCKET.objects.values())assert(!stored.value.includes('Synthetic recipient'));
});
