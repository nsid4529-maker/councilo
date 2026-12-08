import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {validWorkspace,validWorkspaceTransition,handleWorkspace} from '../worker/workspace.js';
import {freshCtrPreparation,updateCtrPreparation,ctrPreparationCase} from '../dist/ctr-preparation.js';
import {createCasePack} from '../dist/case-pack.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
const origin='https://synthetic-ctr.test';
const request=(user,method='GET',body)=>new Request(origin+'/api/workspace',{method,headers:{'oai-authenticated-user-id':user,origin,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
const item=council=>ctrPreparationCase(updateCtrPreparation(freshCtrPreparation(council),{stage:'saved',topics:['income','evidence'],ready:['household'],checkDate:'2026-12-20'}),null,'synthetic-ctr');
const both=(state,expected)=>{assert.equal(isValidState(state),expected);assert.equal(validWorkspace(state),expected);};
for(const council of ['newham','southwark'])test(`${council}: CTR preparation encrypted roundtrip, wrong identity rejection and authoritative export`,async()=>{
 const env=syntheticEnvironment(),state=freshState(false);state.accounts[council].cases.push(item(council));both(state,true);
 const before=await(await handleWorkspace(request('synthetic-a'),env)).json();const body={workspace:state,storageConsent:true,revision:before.revision,identityScope:before.identityScope};assert.equal((await handleWorkspace(request('synthetic-a','PUT',body),env)).status,200);
 const saved=await(await handleWorkspace(request('synthetic-a'),env)).json();assert.deepEqual(saved.workspace,state);assert.equal((await(await handleWorkspace(request('synthetic-b'),env)).json()).workspace,null);assert.equal((await handleWorkspace(request('synthetic-b','PUT',body),env)).status,409);
 const pack=createCasePack({councilId:council,item:state.accounts[council].cases[0],exportedOn:'2026-12-04'});assert.match(pack,/NOT AN APPLICATION/);assert.match(pack,/2026-12-20/);assert.match(pack,/Supporting documents/);assert.match(pack,/no files are attached/i);
});
test('CTR client/server reject coercion, unexpected sensitive fields and other council ownership',()=>{
 const state=freshState(false);state.accounts.newham.cases.push(item('newham'));
 for(const change of [c=>c.type='query',c=>c.ctrPreparation.councilId='southwark',c=>c.ctrPreparation.stage=['new'],c=>c.ctrPreparation.income=100,c=>c.ctrPreparation.checkDate='2026-02-30']){const bad=structuredClone(state);change(bad.accounts.newham.cases[0]);both(bad,false);}
 for(const change of [s=>s.accounts.newham.cases.pop(),s=>delete s.accounts.newham.cases[0].ctrPreparation,s=>s.accounts.southwark.cases.push(s.accounts.newham.cases.pop())]){const bad=structuredClone(state);change(bad);assert.equal(isValidStateTransition(state,bad),false);assert.equal(validWorkspaceTransition(state,bad),false);}
 const next=structuredClone(state);next.accounts.newham.cases[0].ctrPreparation.ready.push('evidence');assert.equal(isValidStateTransition(state,next),true);assert.equal(validWorkspaceTransition(state,next),true);
});
