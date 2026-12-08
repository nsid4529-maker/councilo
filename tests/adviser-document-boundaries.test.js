import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {freshState} from '../dist/model.js';
import {handleWorkspace} from '../worker/workspace.js';
import {handleDocuments} from '../worker/documents.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {freshAffordability,affordabilityDraft,affordabilityCase,freshAffordabilityAdvice,appendAffordabilityAdviceEvent,affordabilityAdviceCase} from '../dist/affordability-model.js';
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


const adviceCase=(accountReference='SYNTHETIC-A')=>{const value={...freshAffordability('newham'),accountReference};return affordabilityCase(value,affordabilityDraft(value,'Newham'),null,'synthetic-case');};
const withAdvice=(item,documentId,accountReference='SYNTHETIC-A')=>{const value=appendAffordabilityAdviceEvent(freshAffordabilityAdvice(),{id:uuid(99),kind:'budget-reviewed',date:'2026-12-02',accountReference,organisation:'Synthetic adviser',reference:'SYNTHETIC-REVIEW',note:'Reviewed administrative summary; full budget remains elsewhere.',outcome:'more-work',proposalPence:null,proposalFrequency:'unknown',documentIds:documentId?[documentId]:[],relatedReviewId:''},accountReference,'2026-12-04');return affordabilityAdviceCase(value,item);};
async function setup(){const env=syntheticEnvironment(),loaded=await call(env),state=freshState(false);state.accounts.newham.cases.push(adviceCase(),{id:'other-case',type:'query',title:'Synthetic other case',status:'Draft',due:'',urgent:false,notes:'',logs:[]});state.accounts.southwark.cases.push({id:'synthetic-case',type:'query',title:'Synthetic other council case',status:'Draft',due:'',urgent:false,notes:'',logs:[]});const saved=await call(env,'PUT',payload(loaded,state));assert.equal(saved.status,200);return{env,state,saved};}
test('new adviser summary is encrypted, exact-case/account bound and no uploaded file or council send occurs',async()=>{
 const {env,state,saved}=await setup(),doc={...document(uuid(1)),metadata:{...document(uuid(1)).metadata,accountReference:'SYNTHETIC-A'}};await archive(env,doc);
 const candidate=structuredClone(state);candidate.accounts.newham.cases[0]=withAdvice(candidate.accounts.newham.cases[0],doc.id);assert.equal((await call(env,'PUT',payload(saved,candidate),'synthetic-b')).code,'IDENTITY_CHANGED');assert.equal((await call(env,'PUT',payload(saved,candidate),null)).status,401);const result=await call(env,'PUT',payload(saved,candidate));assert.equal(result.status,200);assert.deepEqual((await call(env)).workspace,candidate);assert.deepEqual((await call(env,'GET',undefined,'synthetic-b')).workspace,null);for(const value of env.VAULT_BUCKET.objects.values())assert(!value.value.includes('Synthetic adviser'));
 assert.equal((await call(env,'PUT',payload(saved,candidate))).status,409);
});
test('foreign resident, council, case, account and unsupported document purpose all fail before a workspace mutation',async()=>{
 for(const variation of ['resident','council','case','account','type','missing']){
 const {env,state,saved}=await setup();const doc=document(uuid(2));doc.metadata.accountReference='SYNTHETIC-A';if(variation==='council')doc.council='southwark';if(variation==='case')doc.caseId='other-case';if(variation==='account')doc.metadata.accountReference='OTHER';if(variation==='type')doc.metadata.documentType='bill';if(variation==='resident'){const b=await call(env,'GET',undefined,'synthetic-b');assert.equal((await call(env,'PUT',payload(b,state),'synthetic-b')).status,200);}if(variation!=='missing')await archive(env,doc,variation==='resident'?'synthetic-b':'synthetic-a');
 const candidate=structuredClone(state);candidate.accounts.newham.cases[0]=withAdvice(candidate.accounts.newham.cases[0],doc.id);const response=await call(env,'PUT',payload(saved,candidate));assert.equal(response.code,'DOCUMENT_UNAVAILABLE',variation);assert.deepEqual((await call(env)).workspace,state,variation);
 }
});
test('deleted historic summary references are retained while newly linked deleted references are rejected',async()=>{
 const {env,state,saved}=await setup(),doc=document(uuid(3));doc.metadata.accountReference='SYNTHETIC-A';await archive(env,doc);const candidate=structuredClone(state);candidate.accounts.newham.cases[0]=withAdvice(candidate.accounts.newham.cases[0],doc.id);const stored=await call(env,'PUT',payload(saved,candidate));assert.equal(stored.status,200);
 const index=await call(env,'GET',undefined,'synthetic-a','/api/documents?id='+doc.id);const deleted=await call(env,'DELETE',{identityScope:index.identityScope,revision:index.revision,indexRevision:index.indexRevision},'synthetic-a','/api/documents?id='+doc.id);assert.equal(deleted.status,200);
 const updated=structuredClone(candidate);updated.accounts.newham.cases[0].affordabilityAdvice.preparation=['bill'];const changed=await call(env,'PUT',payload(stored,updated));assert.equal(changed.status,200);const newClaim=structuredClone(updated);newClaim.accounts.newham.cases[0].affordabilityAdvice.events.push({...newClaim.accounts.newham.cases[0].affordabilityAdvice.events[0],id:uuid(100)});assert.equal((await call(env,'PUT',payload(changed,newClaim))).code,'DOCUMENT_UNAVAILABLE');assert.deepEqual((await call(env)).workspace,updated);assert.equal(updated.accounts.newham.cases[0].affordabilityAdvice.events[0].documentIds[0],doc.id);
});
test('initial resident history keeps old-account review while later new events must use the current account',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env),state=freshState(false),old=withAdvice(adviceCase('OLD-ACCOUNT'),'', 'OLD-ACCOUNT'),current=adviceCase('NEW-ACCOUNT');state.accounts.newham.cases.push({...current,logs:old.logs,affordabilityAdvice:old.affordabilityAdvice});const saved=await call(env,'PUT',payload(loaded,state));assert.equal(saved.status,200);assert.equal(saved.workspace.accounts.newham.cases[0].affordabilityAdvice.events[0].accountReference,'OLD-ACCOUNT');
 const tampered=structuredClone(state),event=structuredClone(old.affordabilityAdvice.events[0]);event.id=uuid(100);tampered.accounts.newham.cases[0].affordabilityAdvice.events.push(event);assert.equal((await call(env,'PUT',payload(saved,tampered))).code,'HISTORY_CHANGED');assert.deepEqual((await call(env)).workspace,state);
});
test('bulk adviser evidence imports hit the shared ten-document verification cap before any data is changed',async()=>{
 const {env,state,saved}=await setup(),candidate=structuredClone(state);let advice=freshAffordabilityAdvice();for(let n=0;n<11;n++)advice=appendAffordabilityAdviceEvent(advice,{id:uuid(100+n),kind:'budget-reviewed',date:'2026-12-02',accountReference:'SYNTHETIC-A',organisation:'Synthetic adviser',reference:'',note:'Separate administrative summary reviewed',outcome:'more-work',proposalPence:null,proposalFrequency:'unknown',documentIds:[uuid(200+n)],relatedReviewId:''},'SYNTHETIC-A','2026-12-04');candidate.accounts.newham.cases[0]=affordabilityAdviceCase(advice,candidate.accounts.newham.cases[0]);const response=await call(env,'PUT',payload(saved,candidate));assert.equal(response.status,400);assert.match(response.error,/ten new linked documents/);assert.deepEqual((await call(env)).workspace,state);
});
