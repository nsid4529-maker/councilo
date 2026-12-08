import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {validWorkspace,validWorkspaceTransition,handleWorkspace} from '../worker/workspace.js';
import {handleDocuments} from '../worker/documents.js';
import {context,configuredKey,readRecord,writeRecord} from '../worker/vault.js';
import {noticeFactFromDocument} from '../dist/notice-facts.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {receiptDocument} from './helpers/payment-receipt-fixtures.js';
async function call(env,method='GET',body,user='synthetic-a',path='/api/workspace') {
 const request=new Request('https://borough.test'+path,{method,headers:{origin:'https://borough.test',
  'content-type':'application/json',...(user?{'oai-authenticated-user-id':user}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const r=path.startsWith('/api/documents')?await handleDocuments(request,env):await handleWorkspace(request,env);
 return {status:r.status,...await r.json()};
}
const payload=(loaded,workspace)=>({identityScope:loaded.identityScope,revision:loaded.revision,storageConsent:true,workspace});
const item=id=>({id,type:'final-notice',title:'Synthetic reviewed notice',status:'Needs you',urgent:true,due:'2026-12-10',
 deadline:'2026-12-10',hearingDate:'',checkDate:'',notes:'Original resident notes',logs:[{date:'2026-12-01',text:'Original contact'}]});
async function setup(council='newham'){
 const env=syntheticEnvironment(),state=freshState(false);state.council=council;state.accounts[council].cases=[item('notice'),item('other')];
 const saved=await call(env,'PUT',payload(await call(env),state));assert.equal(saved.status,200);
 return {env,state,saved,council};
}
async function archive(f,change={},user='synthetic-a'){
 const input={...receiptDocument(),council:f.council,...change};
 input.metadata={...receiptDocument().metadata,documentType:'final-notice',deadline:'2026-12-10',...change.metadata};
 const index=await call(f.env,'GET',undefined,user,'/api/documents');
 const saved=await call(f.env,'POST',{identityScope:index.identityScope,revision:index.revision,storageConsent:true,document:input},user,'/api/documents');
 assert.equal(saved.status,201);return saved.document;
}
function withFact(f,document){const state=structuredClone(f.state);state.accounts[f.council].cases[0].noticeFacts=[noticeFactFromDocument(document)];return state;}
test('reviewed notice facts persist encrypted for both councils with exact amounts, source and dates; stale sessions cannot write',async()=>{
 for(const council of ['newham','southwark']){
  const f=await setup(council),doc=await archive(f,{metadata:{documentType:'summons',totalPence:12345,printedCostsPence:6500,hearingDate:'2026-12-20'}});
  const next=withFact(f,doc);assert(isValidState(next));assert(validWorkspace(next));
  assert.equal((await call(f.env,'PUT',payload(f.saved,next),'synthetic-b')).code,'IDENTITY_CHANGED');
  assert.equal((await call(f.env,'PUT',payload(f.saved,next),null)).status,401);
  const saved=await call(f.env,'PUT',payload(f.saved,next));assert.equal(saved.status,200);
  assert.deepEqual((await call(f.env)).workspace,next);assert.equal((await call(f.env,'GET',undefined,'synthetic-b')).workspace,null);
  assert.equal((await call(f.env,'PUT',payload(f.saved,next))).status,409);
  for(const value of f.env.VAULT_BUCKET.objects.values())assert(!value.value.includes('SYNTHETIC-ACCOUNT'));
 }
});
test('wrong resident, council, case, stale reviewed source and forged metadata fail without changing existing records',async()=>{
 for(const variant of ['resident','council','case','timestamp','account','year','date','amount','costs','missing','unreviewed']){
  const f=await setup();let doc;
  if(variant==='missing'||variant==='unreviewed'){
   doc={...receiptDocument(),reviewedAt:'2026-12-04T12:00:00.000Z'};doc.metadata.documentType='final-notice';
   if(variant==='unreviewed'){
    const index=await call(f.env,'GET',undefined,'synthetic-a','/api/documents');
    const {reviewedAt,...input}=doc;input.redactionConfirmed=false;
    assert.equal((await call(f.env,'POST',{identityScope:index.identityScope,revision:index.revision,storageConsent:true,document:input},
     'synthetic-a','/api/documents')).status,400);
   }
  }else doc=await archive(f,{...(variant==='council'?{council:'southwark'}:{}),...(variant==='case'?{caseId:'other'}:{})},
    variant==='resident'?'synthetic-b':'synthetic-a');
  const next=withFact(f,doc),fact=next.accounts.newham.cases[0].noticeFacts[0];
  if(variant==='council')fact.council='newham';
  if(variant==='timestamp')fact.documentReviewedAt='2026-12-04T11:00:00.000Z';
  if(variant==='account')fact.accountReference='OTHER';if(variant==='year')fact.taxYear='2025/2026';
  if(variant==='date')fact.deadline='2026-12-11';if(variant==='amount')fact.demandPence=999;
  if(variant==='costs'){fact.documentType='summons';fact.printedCostsPence=500;}
  const rejected=await call(f.env,'PUT',payload(f.saved,next));assert.equal(rejected.code,'DOCUMENT_UNAVAILABLE',variant);
  assert.deepEqual((await call(f.env)).workspace,f.state,variant);
 }
});
test('deleted archived evidence remains in immutable historical summaries; it cannot support a new association',async()=>{
 const f=await setup(),doc=await archive(f),next=withFact(f,doc),saved=await call(f.env,'PUT',payload(f.saved,next));assert.equal(saved.status,200);
 const loaded=await call(f.env,'GET',undefined,'synthetic-a','/api/documents?id='+doc.id);
 assert.equal((await call(f.env,'DELETE',{identityScope:loaded.identityScope,revision:loaded.revision,indexRevision:loaded.indexRevision},
  'synthetic-a','/api/documents?id='+doc.id)).status,200);
 const changed=structuredClone(next);changed.accounts.newham.cases[0].notes+='\nLater resident note';
 const written=await call(f.env,'PUT',payload(saved,changed));assert.equal(written.status,200);
 const reuse=structuredClone(changed);reuse.accounts.newham.cases[1].noticeFacts=structuredClone(changed.accounts.newham.cases[0].noticeFacts);
 assert.equal((await call(f.env,'PUT',payload(written,reuse))).code,'DOCUMENT_UNAVAILABLE');
 assert.deepEqual((await call(f.env)).workspace,changed);
});
test('client and server preserve original notice and contact history and reject deletion or cross-council rebinding',async()=>{
 const f=await setup(),doc=await archive(f),next=withFact(f,doc);
 assert(isValidStateTransition(f.state,next));assert(validWorkspaceTransition(f.state,next));
 for(const mutate of [s=>delete s.accounts.newham.cases[0].noticeFacts,
  s=>{s.accounts.newham.cases[0].noticeFacts[0].demandPence++;},
  s=>{s.accounts.newham.cases[0].noticeFacts.reverse();s.accounts.newham.cases[0].noticeFacts=[];},
  s=>{s.accounts.newham.cases[0].logs=[];},s=>{s.accounts.southwark.cases.push(s.accounts.newham.cases.shift());}]){
  const changed=structuredClone(next);mutate(changed);assert(!isValidStateTransition(next,changed));assert(!validWorkspaceTransition(next,changed));
 }
 const firstAppend=structuredClone(next);firstAppend.accounts.newham.cases[0].logs=[];
 assert(!isValidStateTransition(f.state,firstAppend));assert(!validWorkspaceTransition(f.state,firstAppend));
 for(const value of [NaN,0.25,1e9+1,'123']){const bad=structuredClone(next);bad.accounts.newham.cases[0].noticeFacts[0].demandPence=value;
  assert.equal(isValidState(bad),false);assert.equal(validWorkspace(bad),false);}
});

test('a pending archive index cannot support a new notice association even when reviewed page storage already exists',async()=>{
 const f=await setup(),doc=await archive(f),ctx=await context('synthetic-a',f.env,configuredKey(f.env),'document-index');
 const stored=await readRecord(ctx,()=>true);stored.record.documents[0].status='pending';
 await writeRecord(ctx,stored.record,stored.revision);
 assert.equal((await call(f.env,'PUT',payload(f.saved,withFact(f,doc)))).code,'DOCUMENT_UNAVAILABLE');
 assert.deepEqual((await call(f.env)).workspace,f.state);
});
