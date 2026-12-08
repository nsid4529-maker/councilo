import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspaceStore} from '../dist/workspace-store.js';
import {createMovingRecord,reviewMovingDetails,recordMovingOutcome} from '../dist/moving-model.js';
const scope='a'.repeat(64),id='11111111-1111-4111-8111-111111111111';
const record=()=>recordMovingOutcome(reviewMovingDetails(createMovingRecord({id,fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'1 Synthetic Road',newAddress:'2 Example Road',moveOutDate:'2026-12-01',moveInDate:'2026-12-02'}})),'outgoing',{id:'22222222-2222-4222-8222-222222222222',kind:'reported',recordedOn:'2026-12-03',note:'Synthetic resident report'},'2026-12-04');
const state=()=>({version:1,moves:[record()]});
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const result=(workspace=null,revision=null,identityScope=scope)=>({available:true,workspace,revision,identityScope,storageConsent:workspace!==null});
function harness(handler){const calls=[],events=[];let serial=0;const store=createWorkspaceStore({onIdentityChange:event=>events.push(event),onUnavailable:event=>events.push(event),fetchImpl:async(path,options)=>{const body=options.body?JSON.parse(options.body):null;calls.push({path,method:options.method,body});if(handler)return handler(path,options,body);return json(options.method==='GET'?result():{...result(body.workspace,'rev-'+(++serial)),...(path.endsWith('moving-import')?{importedMoveIds:body.reviewedMoveIds}:{})});}});return{store,calls,events};}
const options=revision=>({storageConsent:true,historyConsent:true,reviewedMoveIds:[id],expectedRevision:revision});
test('explicit moving history import snapshots candidate and uses a separate consented endpoint',async()=>{
 const h=harness();await h.store.load();const source=state(),saving=h.store.importMoving(source,options(null));source.moves[0].details.oldAddress='Later unsaved edit';await saving;const call=h.calls[1];assert.equal(call.path,'/api/workspace/moving-import');assert.equal(call.method,'POST');assert.deepEqual(Object.keys(call.body).sort(),['historyConsent','identityScope','reviewedMoveIds','revision','storageConsent','workspace']);assert.equal(call.body.workspace.moves[0].details.oldAddress,'1 Synthetic Road');assert.equal(h.store.revision,'rev-1');assert.equal(h.store.storageConsent,true);
});
test('missing review/storage permission, bad IDs or stale reviewed revision send no import',async()=>{
 const h=harness();await h.store.load();for(const override of [{historyConsent:false},{storageConsent:false},{reviewedMoveIds:[]},{reviewedMoveIds:[id,id]},{reviewedMoveIds:['bad']},{expectedRevision:'old'}])await assert.rejects(h.store.importMoving(state(),{...options(null),...override}));assert.equal(h.calls.length,1);const noRevision=options(null);delete noRevision.expectedRevision;await assert.rejects(h.store.importMoving(state(),noRevision));
});
test('a queued ordinary write cannot silently advance the history import destination revision',async()=>{
 const h=harness();await h.store.load();const saved=h.store.save({version:1},{storageConsent:true}),imported=h.store.importMoving(state(),options(null));await saved;await assert.rejects(imported,error=>error.code==='IMPORT_REVIEW_REQUIRED');assert.equal(h.calls.filter(call=>call.path.endsWith('moving-import')).length,0);
});
test('different response histories or IDs leave the import unconfirmed and never adopt the returned workspace',async()=>{
 for(const mode of ['ids','workspace']){const h=harness((_path,request,body)=>json(request.method==='GET'?result():{...result(mode==='workspace'?{version:1}:body.workspace,'rev-1'),importedMoveIds:mode==='ids'?[]:[id]}));await h.store.load();await assert.rejects(h.store.importMoving(state(),options(null)),error=>error.code==='IMPORT_UNCONFIRMED');assert.equal(h.store.ready,false);assert.equal(h.store.revision,null);assert(h.events.some(event=>event.reason==='unavailable'));}
});
test('identity reset or server conflict cannot adopt a pending imported history or retry it automatically',async()=>{
 let release,started;const waiting=new Promise(resolve=>started=resolve);const h=harness((_path,request,body)=>{if(request.method==='GET')return json(result());started();return new Promise(resolve=>release=()=>resolve(json({...result(body.workspace,'rev-1'),importedMoveIds:[id]})));});await h.store.load();const saving=h.store.importMoving(state(),options(null));await waiting;h.store.reset();release();await assert.rejects(saving,error=>error.code==='IDENTITY_CHANGED');assert.equal(h.store.identityScope,null);assert.equal(h.store.ready,false);
 const conflict=harness((_path,request)=>request.method==='GET'?json(result()):json({error:'Synthetic conflict',code:'WORKSPACE_CHANGED'},409));await conflict.store.load();await assert.rejects(conflict.store.importMoving(state(),options(null)));assert.equal(conflict.store.ready,false);assert.equal(conflict.calls.length,2);
});
