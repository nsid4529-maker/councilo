import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {deflateSync} from 'node:zlib';
import {bundleWorker} from '../scripts/bundle-worker.mjs';
import {configuration, hash, random, save} from '../worker/resident-auth-storage.js';
import {SyntheticBucket} from './helpers/synthetic-bucket.js';

const assets = {'/free-check.html': {body:'<h1>Synthetic public check</h1>',type:'text/html'},
  '/index.html': {body:'<h1>Synthetic account page</h1>',type:'text/html'}};
const source = await bundleWorker({entryPoint:fileURLToPath(new URL('../worker/index.js',import.meta.url)),assets});
const worker = (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default;
const origin = 'https://borough.synthetic.test', issuer = 'https://identity.synthetic.test';
function environment() {
  return {RESIDENT_AUTH_ORIGIN:origin,RESIDENT_OIDC_ISSUER:issuer,
    RESIDENT_OIDC_AUTHORIZATION_ENDPOINT:issuer+'/authorize',RESIDENT_OIDC_TOKEN_ENDPOINT:issuer+'/token',
    RESIDENT_OIDC_JWKS_URI:issuer+'/keys',RESIDENT_OIDC_CLIENT_ID:'synthetic-boundaries',
    RESIDENT_AUTH_KEY:Buffer.alloc(32,42).toString('base64'),VAULT_ENCRYPTION_KEY:Buffer.alloc(32,17).toString('base64'),
    VAULT_BUCKET:new SyntheticBucket()};
}
async function resident(env,subject) {
  const token=random();
  await save(configuration(env),'session',token,{subject,expires:Math.floor(Date.now()/1000)+600});
  const userId=`oidc:${await hash(`${issuer}\0${subject}`)}`;
  const scope=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(userId))).toString('hex');
  return {cookie:`__Host-borough_session=${token}`,userId,scope};
}
async function call(env,path,person,method='GET',body,headers={}) {
  const response=await worker.fetch(new Request(origin+path,{method,headers:{origin,'content-type':'application/json',
    ...(person?{cookie:person.cookie}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
  const text=await response.text();
  return {status:response.status,headers:response.headers,text,data:text.startsWith('{')?JSON.parse(text):null};
}
const profile=(person)=>({identityScope:person.scope,revision:null,accounts:{newham:{fullName:'Synthetic Resident'}},
  consent:{storage:true,agentRead:false,version:'2026-12-03'}});
function pngChunk(type,data) {
  const chunk=Buffer.alloc(data.length+12);chunk.writeUInt32BE(data.length);chunk.write(type,4);data.copy(chunk,8);
  let crc=0xffffffff;for(const byte of chunk.subarray(4,-4)){crc^=byte;for(let bit=0;bit<8;bit++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;}
  chunk.writeUInt32BE((crc^0xffffffff)>>>0,chunk.length-4);return chunk;
}
function document() {
  const header=Buffer.alloc(13);header.writeUInt32BE(1);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;
  const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',header),
    pngChunk('IDAT',deflateSync(Buffer.from([0,0,0,0,255]))),pngChunk('IEND',Buffer.alloc(0))]);
  return {id:crypto.randomUUID(),council:'newham',caseId:'',sourceKind:'image',redactionConfirmed:true,
    metadata:{documentType:'bill',accountReference:'SYNTHETIC-PRIVATE',taxYear:'2026/2027',noticeDate:'2026-12-01',
      deadline:'',hearingDate:'',totalPence:12300},pages:[{png:png.toString('base64'),width:1,height:1,reviewed:true}]};
}

test('integrated API rejects another resident document ID, forged identity headers and cross-resident deletion',async()=>{
  const env=environment(),a=await resident(env,'synthetic-a'),b=await resident(env,'synthetic-b'),doc=document();
  const created=await call(env,'/api/documents',a,'POST',{identityScope:a.scope,revision:null,storageConsent:true,document:doc});
  assert.equal(created.status,201);
  const own=await call(env,`/api/documents?id=${doc.id}`,a);assert.equal(own.status,200);
  assert.equal(own.data.record.metadata.accountReference,'SYNTHETIC-PRIVATE');
  const forged={'oai-authenticated-user-id':a.userId,'oai-authenticated-user-email':'a@synthetic.test'};
  const before=env.VAULT_BUCKET.serial;
  const read=await call(env,`/api/documents?id=${doc.id}`,b,'GET',undefined,forged);
  assert.equal(read.status,404);assert(!read.text.includes('SYNTHETIC-PRIVATE'));
  assert.equal((await call(env,`/api/documents?id=${doc.id}`,null,'GET',undefined,forged)).status,401);
  const removed=await call(env,`/api/documents?id=${doc.id}`,b,'DELETE',{
    identityScope:b.scope,revision:own.data.revision,indexRevision:own.data.indexRevision},forged);
  assert([404,409].includes(removed.status));assert.equal(env.VAULT_BUCKET.serial,before);
  assert.equal((await call(env,`/api/documents?id=${doc.id}`,a)).data.record.metadata.accountReference,'SYNTHETIC-PRIVATE');
});

test('client admin, paid-tier and credit fields cannot be persisted by authenticated direct API requests',async()=>{
  const env=environment(),a=await resident(env,'synthetic-a'),before=env.VAULT_BUCKET.serial;
  for(const field of ['is_admin','role','is_pro','credits']) {
    const value=field==='role'?'admin':field==='credits'?1000000:true;
    for(const body of [{...profile(a),[field]:value},{...profile(a),accounts:{newham:{fullName:'Synthetic Resident',[field]:value}}}]) {
      assert.equal((await call(env,'/api/vault',a,'PUT',body)).status,400,field);
    }
  }
  assert.equal(env.VAULT_BUCKET.serial,before);
  assert.equal((await call(env,'/api/vault',a,'PUT',profile(a))).status,200);
});

test('cross-origin writes and chunked oversized JSON fail before private data changes',async()=>{
  const env=environment(),a=await resident(env,'synthetic-a'),before=env.VAULT_BUCKET.serial;
  for(const headers of [{origin:'https://attacker.synthetic.test'},{origin,'sec-fetch-site':'cross-site'}]) {
    assert.equal((await call(env,'/api/vault',a,'PUT',profile(a),headers)).status,401);
  }
  let cancelled=false;
  const body=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode(' '.repeat(17*1024)));},
    cancel(){cancelled=true;}});
  const response=await worker.fetch(new Request(origin+'/api/vault',{method:'PUT',headers:{origin,
    cookie:a.cookie,'content-type':'application/json'},body,duplex:'half'}),env);
  assert.equal(response.status,413);assert(cancelled);assert.equal(env.VAULT_BUCKET.serial,before);
});

test('production assets restrict framing and expose no test, admin, environment or source routes',async()=>{
  for(const path of ['/','/index.html']) {
    const response=await call({},path);
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'self' https:\/\/chatgpt\.com(?:;|$)/);
    assert(!response.headers.get('content-security-policy').includes('*.chatgpt.site'));
  }
  for(const path of ['/.env','/.git/config','/worker/index.js','/api/test-admin','/__demo__/reset','/admin','/webhook','/constructor']) {
    const response=await call({},path);assert.equal(response.status,404,path);
    assert(!response.text.includes('VAULT_ENCRYPTION_KEY'));
  }
});

test('unexpected worker failures log only a safe event correlated with the generic response',async t=>{
  const log=t.mock.method(console,'log',()=>{});
  const request=new Request(origin+'/api/vault');
  Object.defineProperty(request,'headers',{get(){throw new Error('SYNTHETIC_INTERNAL_SECRET at internal-file:123');}});
  const response=await worker.fetch(request,environment());
  assert.equal(response.status,500);assert.match(response.headers.get('cache-control'),/no-store/);
  assert.match(response.headers.get('content-type'),/application\/json/);
  const body=await response.json();assert.equal(body.error,'Councilo could not complete this request. Please try again.');
  assert(!JSON.stringify(body).includes('SYNTHETIC_INTERNAL_SECRET'));
  const requestId=response.headers.get('x-request-id');
  assert.match(requestId,/^[0-9a-f-]{36}$/);
  assert.equal(log.mock.callCount(),1);
  assert.deepEqual(log.mock.calls[0].arguments,[JSON.stringify({event:'request_failed',status:500,requestId})]);
});
