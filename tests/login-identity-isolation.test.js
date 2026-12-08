import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { handleDocuments } from '../worker/documents.js';
import { handleWorkspace } from '../worker/workspace.js';
import { handleVault } from '../worker/vault.js';
import { handlePaymentReminders, reminderMcp } from '../worker/payment-reminders.js';

// Synthetic handler tests: the deployment host must authenticate and overwrite
// its reserved identity header. These fixtures do not verify that host boundary.
class Bucket {
  objects=new Map(); serial=0;
  async get(key){const item=this.objects.get(key);return item?{etag:item.etag,size:Buffer.byteLength(item.value),text:async()=>item.value}:null;}
  async put(key,value,{onlyIf}){const prior=this.objects.get(key);if(onlyIf.etagDoesNotMatch==='*'&&prior||onlyIf.etagMatches!==undefined&&prior?.etag!==onlyIf.etagMatches)return null;const etag=`login-fixture-${++this.serial}`;this.objects.set(key,{value,etag});return{etag};}
}
const scope=user=>createHash('sha256').update(user).digest('hex');
const env=()=>({VAULT_BUCKET:new Bucket(),VAULT_ENCRYPTION_KEY:Buffer.alloc(32,17).toString('base64')});
const origin='https://synthetic-borough.test';
const A='synthetic-login-a', B='synthetic-login-b';
function request(path,user,method='GET',body,extra={}){return new Request(origin+path,{method,headers:{origin,'content-type':'application/json',...(user?{'oai-authenticated-user-id':user}:{}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});}
async function call(environment,path,user,method='GET',body,extra){const req=request(path,user,method,body,extra);const response=await handleDocuments(req,environment)||await handleWorkspace(req,environment)||await handlePaymentReminders(req,environment)||await handleVault(req,environment,reminderMcp(req,environment));return{status:response.status,data:await response.json(),headers:response.headers};}
const rpc=(name,args={})=>({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}});
function pngChunk(type,data){const buffer=Buffer.alloc(data.length+12);buffer.writeUInt32BE(data.length);buffer.write(type,4);data.copy(buffer,8);let crc=0xffffffff;for(const byte of buffer.subarray(4,-4)){crc^=byte;for(let i=0;i<8;i++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;}buffer.writeUInt32BE((crc^0xffffffff)>>>0,buffer.length-4);return buffer;}
function image(){const header=Buffer.alloc(13);header.writeUInt32BE(1);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',header),pngChunk('IDAT',deflateSync(Buffer.from([0,0,0,0,255]))),pngChunk('IEND',Buffer.alloc(0))]).toString('base64');}
const document=(id,totalPence)=>({id,council:'newham',caseId:'',metadata:{documentType:'bill',accountReference:'SYNTHETIC-SAME-REFERENCE',taxYear:'2026/2027',noticeDate:'2026-12-01',deadline:'',hearingDate:'',totalPence},sourceKind:'image',redactionConfirmed:true,pages:[{png:image(),width:1,height:1,reviewed:true}]});

test('council references, email and caller-supplied scope cannot unlock private routes without host identity',async()=>{
 const environment=env(),headers={'oai-authenticated-user-email':'same@example.test','x-identity-scope':scope(A),'x-council':'newham','x-account-reference':'SYNTHETIC-SAME-REFERENCE'};
 for(const path of ['/api/workspace','/api/vault','/api/council-snapshot?council=newham','/api/documents','/api/payment-reminders'])assert.equal((await call(environment,path,null,'GET',undefined,headers)).status,401,path);
 assert.equal((await call(environment,'/mcp',null,'POST',rpc('reminder_caller_scope'),headers)).status,401);
 const session=await call(environment,'/api/session',null,'GET',undefined,headers);assert.equal(session.data.authenticated,false);assert.equal(session.data.identityScope,null);assert.equal(environment.VAULT_BUCKET.objects.size,0);
});

test('identical document UUID and account reference remain separate across residents, including stale-tab deletion',async()=>{
 const environment=env(),id=crypto.randomUUID(),path=`/api/documents?id=${id}`;
 for(const [user,totalPence] of [[A,12300],[B,98700]]){
  const saved=await call(environment,'/api/documents',user,'POST',{identityScope:scope(user),revision:null,storageConsent:true,document:document(id,totalPence)});assert.equal(saved.status,201);
 }
 const a=await call(environment,path,A),b=await call(environment,path,B);assert.equal(a.data.record.metadata.totalPence,12300);assert.equal(b.data.record.metadata.totalPence,98700);assert.notEqual(a.data.identityScope,b.data.identityScope);
 const before=environment.VAULT_BUCKET.serial;
 const stale=await call(environment,path,B,'DELETE',{identityScope:a.data.identityScope,revision:b.data.revision,indexRevision:b.data.indexRevision});assert.equal(stale.status,409);assert.equal(environment.VAULT_BUCKET.serial,before);
 assert.equal((await call(environment,path,A,'DELETE',{identityScope:a.data.identityScope,revision:a.data.revision,indexRevision:a.data.indexRevision})).status,200);
 assert.equal((await call(environment,path,A)).status,404);assert.equal((await call(environment,path,B)).data.record.metadata.totalPence,98700);
 for(const {value} of environment.VAULT_BUCKET.objects.values())assert(!value.includes('SYNTHETIC-SAME-REFERENCE'));
});

test('same browser endpoint has resident-scoped consent and revocation; reminder MCP cannot target another resident',async()=>{
 const environment=env(),pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);environment.PUSH_VAPID_PRIVATE_JWK=JSON.stringify(await crypto.subtle.exportKey('jwk',pair.privateKey));environment.REMINDERS_SCHEDULE_ACTIVE='true';
 const endpoint='https://fcm.googleapis.com/fcm/send/synthetic-shared-browser';
 const enrolled={};for(const user of [A,B]){const result=await call(environment,'/api/payment-reminders',user,'PUT',{identityScope:scope(user),revision:null,consent:true,endpoint,label:user,councils:['newham'],categories:['payments']});assert.equal(result.status,200);enrolled[user]=result.data;assert(!JSON.stringify(result.data).includes(endpoint));}
 assert.deepEqual(enrolled[A].deviceIds,enrolled[B].deviceIds);
 const before=environment.VAULT_BUCKET.serial;
 assert.equal((await call(environment,'/api/payment-reminders',B,'DELETE',{all:true,identityScope:scope(A),revision:enrolled[B].revision})).status,409);assert.equal(environment.VAULT_BUCKET.serial,before);
 assert.equal((await call(environment,'/api/payment-reminders',A,'DELETE',{all:true,identityScope:scope(A),revision:enrolled[A].revision})).status,200);
 assert.deepEqual((await call(environment,'/api/payment-reminders',A)).data.deviceIds,[]);assert.deepEqual((await call(environment,'/api/payment-reminders',B)).data.deviceIds,enrolled[B].deviceIds);
 for(const user of [A,B]){const own=await call(environment,'/mcp',user,'POST',rpc('reminder_caller_scope'));const result=JSON.parse(own.data.result.content[0].text);assert.equal(result.identityScope,scope(user));assert(!JSON.stringify(result).includes(user));}
 const targeted=await call(environment,'/mcp',A,'POST',rpc('reminder_caller_scope',{identityScope:scope(B)}));assert(targeted.data.error||targeted.data.result?.isError);
 const operator=await call(environment,'/mcp',A,'POST',rpc('dispatch_consented_resident_reminders'));assert(operator.data.error||operator.data.result?.isError);
});

test('shared email and council reference do not share saved details or agent consent',async()=>{
 const environment=env(),headers={'oai-authenticated-user-email':'shared@example.test'};
 for(const user of [A,B]){const result=await call(environment,'/api/vault',user,'PUT',{identityScope:scope(user),revision:null,accounts:{newham:{fullName:user,accountReference:'SYNTHETIC-SAME-REFERENCE'}},consent:{storage:true,agentRead:user===B,version:'2026-12-03'}},headers);assert.equal(result.status,200);}
 const a=await call(environment,'/mcp',A,'POST',rpc('read_saved_council_details',{council:'newham'}),headers),b=await call(environment,'/mcp',B,'POST',rpc('read_saved_council_details',{council:'newham'}),headers);
 assert.equal(a.data.result.isError,true);assert(!JSON.stringify(a.data).includes(B));assert(JSON.stringify(b.data).includes(B));assert(!JSON.stringify(b.data).includes(A));
 const profile=await call(environment,'/api/vault',A,'GET',undefined,headers);assert.equal(profile.data.record.accounts.newham.fullName,A);assert.equal(profile.data.identityScope,scope(A));
});
