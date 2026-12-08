import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {createIssuePack,caseFromIssue} from '../dist/issues.js';
import {validWorkspace,validWorkspaceTransition,handleWorkspace} from '../worker/workspace.js';
import {handleDocuments} from '../worker/documents.js';
import {planLegacyImport} from '../dist/legacy-migration.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';

const uuid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function caseRecord(id='synthetic-case'){
 const facts={kind:'no-reply',intent:'inquiry',what:'Synthetic earlier question.',outcome:'Please explain the charge.',contactDate:'2026-12-01',deadline:'',checkDate:'2026-12-10',reference:'SYNTHETIC-REF',confirmation:'unsure',followUp:true,evidence:[],noticeStage:'',hearingDate:''};
 const pack=createIssuePack(facts,{id:'newham',name:'Newham'},'2026-12-04');return caseFromIssue(pack,facts,pack.draft,null,id);
}
const entry=(item,n=1,documentId='')=>({id:uuid(n),kind:'received',correctsId:'',receivedOn:'2026-12-03',recordedOn:'2026-12-04',channel:'post',text:'Synthetic council reply recorded by resident.',reference:'SYNTHETIC-REPLY',documentId,outgoingDraft:item.issue?.draft||''});
function addReply(item,n=1,documentId=''){item.correspondence??={version:1,nextAction:'Check the requested evidence.',checkDate:'2026-12-10',entries:[]};item.correspondence.entries.push(entry(item,n,documentId));return item;}
function state(withReply=false){const value=freshState(false);value.accounts.newham.cases=[caseRecord()];if(withReply)addReply(value.accounts.newham.cases[0]);return value;}
const parity=(value,wanted)=>{assert.equal(isValidState(value),wanted);assert.equal(validWorkspace(value),wanted);};
const transition=(before,after,wanted)=>{assert.equal(isValidStateTransition(before,after),wanted);assert.equal(validWorkspaceTransition(before,after),wanted);};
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

test('optional correspondence validates equally on client/server and retains all older workspaces',()=>{
 parity(freshState(false),true);parity(state(),true);parity(state(true),true);transition(state(),state(true),true);transition(null,state(true),true);
 for(const mutate of [s=>s.accounts.newham.cases[0].correspondence.extra='forbidden',s=>s.accounts.newham.cases[0].correspondence.entries[0].channel='invented',s=>s.accounts.newham.cases[0].correspondence.entries[0].documentId='guess',s=>s.accounts.newham.cases[0].correspondence.entries[0].text='',s=>s.accounts.newham.cases[0].correspondence.entries.push(structuredClone(s.accounts.newham.cases[0].correspondence.entries[0])),s=>s.accounts.southwark.cases=[structuredClone(s.accounts.newham.cases[0])]]){const bad=state(true);mutate(bad);parity(bad,false);}
});

test('reply histories cannot be rewritten, removed or rebound; corrections preserve the original outgoing draft',()=>{
 const before=state(true);before.accounts.newham.cases[0].logs.push({date:'2026-12-03',text:'Synthetic original contact history.'});
 for(const mutate of [s=>s.accounts.newham.cases=[],s=>delete s.accounts.newham.cases[0].correspondence,s=>s.accounts.newham.cases[0].correspondence.entries=[],s=>s.accounts.newham.cases[0].correspondence.entries[0].text='Rewritten',s=>s.accounts.newham.cases[0].id='rebound',s=>s.accounts.newham.cases[0].logs=[],s=>{s.accounts.southwark.cases=s.accounts.newham.cases;s.accounts.newham.cases=[];}]){const after=structuredClone(before);mutate(after);transition(before,after,false);}
 const after=structuredClone(before),original=after.accounts.newham.cases[0].correspondence.entries[0];after.accounts.newham.cases[0].correspondence.entries.push({...original,id:uuid(2),kind:'correction',correctsId:original.id,text:'Corrected resident transcription.'});transition(before,after,true);
 after.accounts.newham.cases[0].correspondence.entries[1].outgoingDraft='Invented previous draft';parity(after,false);
 const action=structuredClone(before);action.accounts.newham.cases[0].correspondence.nextAction='Ask for clarification.';action.accounts.newham.cases[0].correspondence.checkDate='2026-12-12';transition(before,action,true);assert.equal(action.accounts.newham.cases[0].status,before.accounts.newham.cases[0].status);assert.equal(action.accounts.newham.cases[0].due,before.accounts.newham.cases[0].due);
});

test('new replies capture the previous saved case draft, never an invented or simultaneously edited version',()=>{
 const before=state(),after=state(true);after.accounts.newham.cases[0].issue.draft+=' Edited current draft';transition(before,after,true);
 after.accounts.newham.cases[0].correspondence.entries[0].outgoingDraft=after.accounts.newham.cases[0].issue.draft;transition(before,after,false);
 transition(null,after,true,'First-save resident historical snapshots stay supported');
});

test('server verifies new document references against actual reviewed same-resident council and case records',async()=>{
 const env=syntheticEnvironment(),initial=state();initial.accounts.newham.cases.push(caseRecord('other-case'));initial.accounts.southwark.cases.push(caseRecord('other-council-case'));
 const saved=await call(env,'PUT',payload(await call(env),initial));assert.equal(saved.status,200);
 const b=await call(env,'PUT',payload(await call(env,'GET',undefined,'synthetic-b'),state()),'synthetic-b');assert.equal(b.status,200);
 await archive(env,document(uuid(20)));await archive(env,document(uuid(21),'other-case'));await archive(env,document(uuid(22),'other-council-case','southwark'));await archive(env,document(uuid(23)),'synthetic-b');
 for(const docId of [uuid(21),uuid(22),uuid(23),uuid(24)]){const candidate=structuredClone(initial);addReply(candidate.accounts.newham.cases[0],1,docId);const result=await call(env,'PUT',payload(saved,candidate));assert.equal(result.status,409);assert.equal(result.code,'DOCUMENT_UNAVAILABLE');assert.deepEqual((await call(env)).workspace,initial);}
 const candidate=structuredClone(initial);addReply(candidate.accounts.newham.cases[0],1,uuid(20));const result=await call(env,'PUT',payload(saved,candidate));assert.equal(result.status,200);assert.deepEqual(result.workspace,candidate);
 const forged=await call(env,'PUT',payload(result,candidate),'synthetic-b');assert.equal(forged.code,'IDENTITY_CHANGED');assert.equal((await call(env,'PUT',payload(result,candidate),null)).status,401);
});

test('deleting linked evidence retains historical replies but prevents new links; repeated IDs are read once',async()=>{
 const env=syntheticEnvironment(),initial=state(),saved=await call(env,'PUT',payload(await call(env),initial));await archive(env,document(uuid(30)));
 const candidate=structuredClone(initial);addReply(candidate.accounts.newham.cases[0],1,uuid(30));addReply(candidate.accounts.newham.cases[0],2,uuid(30));
 let documentReads=0;const get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET);env.VAULT_BUCKET.get=async key=>{if(key.startsWith('documents/'))documentReads++;return get(key);};
 const linked=await call(env,'PUT',payload(saved,candidate));assert.equal(linked.status,200);assert.equal(documentReads,1);
 const doc=await call(env,'GET',undefined,'synthetic-a','/api/documents?id='+uuid(30));assert.equal((await call(env,'DELETE',{identityScope:doc.identityScope,revision:doc.revision,indexRevision:doc.indexRevision},'synthetic-a','/api/documents?id='+uuid(30))).status,200);
 const changed=structuredClone(candidate);changed.accounts.newham.cases[0].correspondence.nextAction='Evidence was removed; retain the original history.';documentReads=0;
 const retained=await call(env,'PUT',payload(linked,changed));assert.equal(retained.status,200);assert.equal(documentReads,0);
 addReply(changed.accounts.newham.cases[0],3,uuid(30));assert.equal((await call(env,'PUT',payload(retained,changed))).code,'DOCUMENT_UNAVAILABLE');assert.equal((await call(env)).workspace.accounts.newham.cases[0].correspondence.entries.length,2);
 const correction=structuredClone(retained.workspace),original=correction.accounts.newham.cases[0].correspondence.entries[0];correction.accounts.newham.cases[0].correspondence.entries.push({...original,id:uuid(4),kind:'correction',correctsId:original.id,text:'Corrected text; removed file is not linked again.',documentId:''});
 const corrected=await call(env,'PUT',payload(retained,correction));assert.equal(corrected.status,200);assert.equal(corrected.workspace.accounts.newham.cases[0].correspondence.entries[0].documentId,uuid(30));assert.equal(corrected.workspace.accounts.newham.cases[0].correspondence.entries[2].documentId,'');
});

test('new-document cap fails before document reads and initial imports cannot bypass ownership checks',async()=>{
 const env=syntheticEnvironment(),loaded=await call(env),candidate=state();for(let i=1;i<=11;i++)addReply(candidate.accounts.newham.cases[0],i,uuid(100+i));
 let lookups=0;const get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET);env.VAULT_BUCKET.get=async key=>{if(key.startsWith('documents/')||key.startsWith('document-index/'))lookups++;return get(key);};
 const result=await call(env,'PUT',payload(loaded,candidate));assert.equal(result.status,400);assert.match(result.error,/ten new linked documents/);assert.equal(lookups,0);assert.equal(env.VAULT_BUCKET.objects.size,0);
 candidate.accounts.newham.cases[0].correspondence.entries=candidate.accounts.newham.cases[0].correspondence.entries.slice(0,1);assert.equal((await call(env,'PUT',payload(loaded,candidate))).code,'DOCUMENT_UNAVAILABLE');assert.equal(env.VAULT_BUCKET.objects.size,0);
});

test('competing reply saves use CAS and legacy import retains exact reply history or blocks collisions',async()=>{
 const env=syntheticEnvironment(),saved=await call(env,'PUT',payload(await call(env),state())),one=state(true),two=state(true);two.accounts.newham.cases[0].correspondence.entries[0].text='Different concurrent reply.';
 const result=await Promise.all([call(env,'PUT',payload(saved,one)),call(env,'PUT',payload(saved,two))]);assert.deepEqual(result.map(item=>item.status).sort(),[200,409]);
 const imported=planLegacyImport(freshState(false),one);assert.deepEqual(imported.workspace,one);assert.equal(planLegacyImport(one,one).changes[0].duplicates,1);assert.equal(planLegacyImport(one,two).workspace,null);
});

test('ten reviewed document links fit the explicit per-save cap without silently skipping any evidence check',async()=>{
 const env=syntheticEnvironment(),initial=state(),saved=await call(env,'PUT',payload(await call(env),initial));
 for(let n=0;n<10;n++)await archive(env,document(uuid(200+n)));
 const candidate=structuredClone(initial);for(let n=0;n<10;n++)addReply(candidate.accounts.newham.cases[0],n+1,uuid(200+n));
 let documentReads=0;const get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET);env.VAULT_BUCKET.get=async key=>{if(key.startsWith('documents/'))documentReads++;return get(key);};
 const result=await call(env,'PUT',payload(saved,candidate));assert.equal(result.status,200);assert.equal(documentReads,10);assert.deepEqual(result.workspace,candidate);
});
