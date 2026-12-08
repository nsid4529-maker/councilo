import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {freshState} from '../dist/model.js';
import {handleWorkspace} from '../worker/workspace.js';
import {handleDocuments} from '../worker/documents.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {freshArrearsTimeline,appendArrearsEntry,arrearsStatementDraft,arrearsTimelineCase} from '../dist/arrears-timeline.js';
import {freshEvidenceChecklist,evidenceChecklistCase} from '../dist/evidence-checklist.js';
const uuid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
async function call(env,method='GET',body,user='synthetic-a',path='/api/workspace'){
 const request=new Request('https://borough.test'+path,{method,headers:{origin:'https://borough.test','content-type':'application/json',...(user?{'oai-authenticated-user-id':user}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const response=path.startsWith('/api/documents')?await handleDocuments(request,env):await handleWorkspace(request,env);return{status:response.status,...await response.json()};
}
const payload=(loaded,workspace)=>({identityScope:loaded.identityScope,revision:loaded.revision,storageConsent:true,workspace});
function chunk(type,data){const value=Buffer.alloc(data.length+12);value.writeUInt32BE(data.length);value.write(type,4);data.copy(value,8);let crc=0xffffffff;for(const byte of value.subarray(4,-4)){crc^=byte;for(let bit=0;bit<8;bit++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;}value.writeUInt32BE((crc^0xffffffff)>>>0,value.length-4);return value;}
const header=Buffer.alloc(13);header.writeUInt32BE(1);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,0,0,0,255]))),chunk('IEND',Buffer.alloc(0))]).toString('base64');
const document=(id,caseId='synthetic-case',council='newham')=>({id,caseId,council,metadata:{documentType:'confirmation',accountReference:'',taxYear:'',noticeDate:'2026-12-03',deadline:'',hearingDate:'',totalPence:null},sourceKind:'image',redactionConfirmed:true,pages:[{png,width:1,height:1,reviewed:true}]});
async function archive(env,doc,user='synthetic-a'){const index=await call(env,'GET',undefined,user,'/api/documents');const result=await call(env,'POST',{identityScope:index.identityScope,revision:index.revision,storageConsent:true,document:doc},user,'/api/documents');assert.equal(result.status,201);return result;}


const timelineCase=()=>{const record={...freshArrearsTimeline('newham'),accountReference:'SYNTHETIC-A'};return arrearsTimelineCase(record,arrearsStatementDraft(record,'Newham'),null,'synthetic-case');};
function withReceipt(item,documentId,taxYear='2025/2026',n=99){const record=appendArrearsEntry(item.arrearsTimeline,{id:uuid(n),kind:'council-receipt',taxYear,date:'2026-12-02',amountPence:25000,reference:'SYNTHETIC-RECEIPT',note:'Council receipt copied from a reviewed source.',documentId,correctsId:''},'2026-12-04');return arrearsTimelineCase(record,item.issue.draft,item,item.id);}
async function setup(){const env=syntheticEnvironment(),loaded=await call(env),state=freshState(false);state.accounts.newham.cases.push(timelineCase(),{id:'other-case',type:'query',title:'Synthetic other case',status:'Draft',due:'',urgent:false,notes:'',logs:[]});state.accounts.southwark.cases.push({id:'synthetic-case',type:'query',title:'Synthetic other council case',status:'Draft',due:'',urgent:false,notes:'',logs:[]});const saved=await call(env,'PUT',payload(loaded,state));assert.equal(saved.status,200);return{env,state,saved};}
test('arrears receipt is encrypted and bound to resident, case, account and source year',async()=>{
 const {env,state,saved}=await setup(),doc=document(uuid(1));Object.assign(doc.metadata,{accountReference:'SYNTHETIC-A',taxYear:'2025/2026'});await archive(env,doc);
 const candidate=structuredClone(state);candidate.accounts.newham.cases[0]=withReceipt(candidate.accounts.newham.cases[0],doc.id);
 assert.equal((await call(env,'PUT',payload(saved,candidate),'synthetic-b')).code,'IDENTITY_CHANGED');assert.equal((await call(env,'PUT',payload(saved,candidate),null)).status,401);
 const result=await call(env,'PUT',payload(saved,candidate));assert.equal(result.status,200);assert.deepEqual((await call(env)).workspace,candidate);assert.equal((await call(env,'GET',undefined,'synthetic-b')).workspace,null);
 for(const value of env.VAULT_BUCKET.objects.values())assert(!value.value.includes('SYNTHETIC-RECEIPT'));assert.equal((await call(env,'PUT',payload(saved,candidate))).status,409);
});
test('foreign and incompatible arrears documents fail without changing the saved timeline',async()=>{
 for(const variation of ['resident','council','case','account','year','type','missing']){
  const {env,state,saved}=await setup(),doc=document(uuid(2));Object.assign(doc.metadata,{accountReference:'SYNTHETIC-A',taxYear:'2025/2026'});
  if(variation==='council')doc.council='southwark';if(variation==='case')doc.caseId='other-case';if(variation==='account')doc.metadata.accountReference='OTHER';if(variation==='year')doc.metadata.taxYear='2024/2025';if(variation==='type')doc.metadata.documentType='bill';
  if(variation==='resident'){const b=await call(env,'GET',undefined,'synthetic-b');assert.equal((await call(env,'PUT',payload(b,state),'synthetic-b')).status,200);}if(variation!=='missing')await archive(env,doc,variation==='resident'?'synthetic-b':'synthetic-a');
  const candidate=structuredClone(state);candidate.accounts.newham.cases[0]=withReceipt(candidate.accounts.newham.cases[0],doc.id);
  assert.equal((await call(env,'PUT',payload(saved,candidate))).code,'DOCUMENT_UNAVAILABLE',variation);assert.deepEqual((await call(env)).workspace,state,variation);
 }
});
test('unknown document account/year and unknown allocation remain separate from verified allocation',async()=>{
 for(const allocation of ['','2025/2026']){const {env,state,saved}=await setup(),doc=document(uuid(3));await archive(env,doc);const next=structuredClone(state);next.accounts.newham.cases[0]=withReceipt(next.accounts.newham.cases[0],doc.id,allocation);assert.equal((await call(env,'PUT',payload(saved,next))).status,200);assert.equal(next.accounts.newham.cases[0].arrearsTimeline.entries[0].taxYear,allocation);assert.equal(doc.metadata.accountReference,'');}
});
test('deleted historical receipts remain referenced but cannot be newly reused',async()=>{
 const {env,state,saved}=await setup(),doc=document(uuid(4));await archive(env,doc);const candidate=structuredClone(state);candidate.accounts.newham.cases[0]=withReceipt(candidate.accounts.newham.cases[0],doc.id);const stored=await call(env,'PUT',payload(saved,candidate));assert.equal(stored.status,200);
 const index=await call(env,'GET',undefined,'synthetic-a','/api/documents?id='+doc.id);assert.equal((await call(env,'DELETE',{identityScope:index.identityScope,revision:index.revision,indexRevision:index.indexRevision},'synthetic-a','/api/documents?id='+doc.id)).status,200);
 const next=structuredClone(candidate);next.accounts.newham.cases[0].arrearsTimeline.checkDate='2026-12-20';const changed=await call(env,'PUT',payload(stored,next));assert.equal(changed.status,200);
 const reuse=structuredClone(next);reuse.accounts.newham.cases[0]=withReceipt(reuse.accounts.newham.cases[0],doc.id,'2025/2026',100);assert.equal((await call(env,'PUT',payload(changed,reuse))).code,'DOCUMENT_UNAVAILABLE');assert.deepEqual((await call(env)).workspace,next);
});
test('new-case and appended future actual events are rejected while future notice and personal dates survive',async()=>{
 const {env,state,saved}=await setup(),future='2099-01-01';
 const ar=structuredClone(state);ar.accounts.newham.cases[0]=withReceipt(ar.accounts.newham.cases[0],'');ar.accounts.newham.cases[0].arrearsTimeline.entries[0].date=future;
 assert.equal((await call(env,'PUT',payload(saved,ar))).code,'HISTORY_CHANGED');
 const record={...freshEvidenceChecklist('newham'),noticeDeadline:future,checkDate:future,items:[{id:uuid(20),label:'Requested administrative item',studentAlias:''}]};
 const item=evidenceChecklistCase(record,null,'evidence');const next=structuredClone(state);next.accounts.newham.cases.push(item);const stored=await call(env,'PUT',payload(saved,next));assert.equal(stored.status,200);
 const forged=structuredClone(next);forged.accounts.newham.cases[2].evidenceChecklist.events.push({id:uuid(21),itemId:uuid(20),kind:'received',date:future,reference:'',relatedId:'',note:''});assert.equal((await call(env,'PUT',payload(stored,forged))).code,'HISTORY_CHANGED');
 forged.accounts.newham.cases[2].id='new-evidence';assert.equal((await call(env,'PUT',payload(stored,forged))).code,'HISTORY_CHANGED');assert.deepEqual((await call(env)).workspace,next);
});
