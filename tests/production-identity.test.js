import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {configuration, hash, random, save} from '../worker/resident-auth-storage.js';

// Build the actual deployment handler, not a test-only router. Only generated,
// ignored files change; build does not deploy, read runtime secrets or use network.
execFileSync(process.execPath,['scripts/build-worker.mjs'],{cwd:new URL('../',import.meta.url),stdio:'pipe'});
const {default:production}=await import('../dist/server/index.js');

class IdentityBucket {
  objects=new Map();serial=0;
  async get(key){const item=this.objects.get(key);return item?{etag:item.etag,size:Buffer.byteLength(item.value),text:async()=>item.value}:null;}
  async put(key,value,{onlyIf}){const previous=this.objects.get(key);if((onlyIf.etagDoesNotMatch==='*'&&previous)||(onlyIf.etagMatches!==undefined&&onlyIf.etagMatches!==previous?.etag))return null;const etag=`identity-fixture-${++this.serial}`;this.objects.set(key,{value,etag});return{etag};}
}
const origin='https://synthetic-borough.test';
const issuer='https://identity.synthetic.test';
const environment=()=>({VAULT_BUCKET:new IdentityBucket(),VAULT_ENCRYPTION_KEY:Buffer.alloc(32,11).toString('base64'),
 RESIDENT_AUTH_ORIGIN:origin,RESIDENT_OIDC_ISSUER:issuer,RESIDENT_OIDC_CLIENT_ID:'synthetic-production-check',
 RESIDENT_OIDC_AUTHORIZATION_ENDPOINT:issuer+'/authorize',RESIDENT_OIDC_TOKEN_ENDPOINT:issuer+'/token',
 RESIDENT_OIDC_JWKS_URI:issuer+'/keys',RESIDENT_AUTH_KEY:Buffer.alloc(32,23).toString('base64')});
const sessions=new WeakMap();
async function sessionCookie(env,subject){
 if(!sessions.has(env))sessions.set(env,new Map());
 const residents=sessions.get(env);
 if(!residents.has(subject)){
  const token=random();
  // The OIDC exchange is tested separately. Each fixture enters the actual worker using a real encrypted session cookie.
  await save(configuration(env),'session',token,{subject,expires:Math.floor(Date.now()/1000)+600});
  residents.set(subject,`__Host-borough_session=${token}`);
 }
 return residents.get(subject);
}
const profileMarker='Synthetic Resident A Private Fixture';
const state=()=>({version:1,demo:false,council:'newham',accounts:Object.fromEntries(['newham','southwark'].map(council=>[council,{profile:{adults:1,tenure:'tenant',referenceReady:false,paperless:'Not requested'},cases:council==='newham'?[{id:'private-fixture-case',type:'query',title:'Synthetic case',status:'Draft',due:'',urgent:false,notes:profileMarker,logs:[]}]:[],payments:[]}]))});
function request(path,{method='GET',body,cookie=null,headers={}}={}){
  return new Request(origin+path,{method,headers:{...(cookie?{cookie}:{}),...(method!=='GET'?{origin}:{}),...(body===undefined?{}:{'content-type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
}
async function call(env,path,options={}){const cookie=options.user?await sessionCookie(env,options.user):null;const response=await production.fetch(request(path,{...options,cookie}),env);let data;try{data=await response.json();}catch{}return {status:response.status,headers:response.headers,data};}
const rpc=council=>({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'read_saved_council_details',arguments:{council}}});

// The actual worker must discard caller identity headers, including the legacy Sites header.
test('production handler rejects missing visitor identity and unrelated or service-only headers',async()=>{
  const env=environment();
  const routes=[['/api/workspace','GET'],['/api/vault','GET'],['/api/council-snapshot?council=newham','GET'],['/api/payment-reminders','GET'],['/api/agent/plan','POST'],['/mcp','POST']];
  for(const headers of [{},{'oai-authenticated-user-id':'synthetic-a'},{'x-openai-user-id':'synthetic-a'},{'x-openai-authenticated-user-id':'synthetic-a'},{'x-forwarded-user':'synthetic-a'},{'oai-authenticated-user-email':'synthetic-a@example.test'},{'OAI-Sites-Authorization':'Bearer synthetic-noncredential'}]){
    for(const [path,method] of routes){const result=await call(env,path,{method,headers,...(method==='POST'?{body:{}}:{})});assert.equal(result.status,401,`${path}: ${Object.keys(headers)}`);}
  }
  const session=await call(env,'/api/session',{headers:{'OAI-Sites-Authorization':'Bearer synthetic-noncredential'}});
  assert.equal(session.data.authenticated,false);assert.equal(env.VAULT_BUCKET.objects.size,0);
});

test('actual bundle isolates workspace, profile, snapshot and agent reads between encrypted resident sessions',async()=>{
  const env=environment(),user='synthetic-a',other='synthetic-b';
  const loaded=await call(env,'/api/workspace',{user});
  const saved=await call(env,'/api/workspace',{user,method:'PUT',body:{workspace:state(),storageConsent:true,revision:loaded.data.revision,identityScope:loaded.data.identityScope}});assert.equal(saved.status,200);
  const profile=await call(env,'/api/vault',{user});
  const profileBody={accounts:{newham:{fullName:profileMarker,accountReference:'SYNTHETIC-ACCOUNT-A'}},consent:{storage:true,agentRead:true,version:'2026-12-03'},revision:profile.data.revision,identityScope:profile.data.identityScope};
  assert.equal((await call(env,'/api/vault',{user,method:'PUT',body:profileBody})).status,200);
  const path='/api/council-snapshot?council=newham',reading=await call(env,path,{user});
  const snapshot={council:'newham',accountReference:'SYNTHETIC-ACCOUNT-A',taxYear:'2060/2061',currentYearBalancePence:12000,allYearsBalancePence:12000,arrearsPence:0,nextPayment:{date:'2060-05-01',amountPence:12000},lastPayment:null,instalments:[{date:'2060-05-01',amountPence:12000}],retrievedAt:new Date().toISOString(),source:'newham-portal'};
  const snapshotBody={snapshot,storageConsent:true,revision:reading.data.revision,identityScope:reading.data.identityScope};
  assert.equal((await call(env,path,{user,method:'PUT',body:snapshotBody})).status,200);
  const forged={'oai-authenticated-user-id':`oidc:${await hash(`${issuer}\0${user}`)}`,'oai-authenticated-user-email':'shared@example.test'};
  for(const route of ['/api/workspace','/api/vault',path]){
    const result=await call(env,route,{user:other,headers:forged});assert.equal(result.status,200);assert.equal(result.data.workspace??result.data.record??null,null);assert(!JSON.stringify(result.data).includes(profileMarker));assert.notEqual(result.data.identityScope,loaded.data.identityScope);
    assert.equal((await call(env,route,{user:other,method:'DELETE',body:{revision:saved.data.revision,identityScope:loaded.data.identityScope}})).status,409);
  }
  assert.equal((await call(env,'/api/vault',{user:other,method:'PUT',body:profileBody})).status,409);
  assert.equal((await call(env,path,{user:other,method:'PUT',body:snapshotBody})).status,409);
  assert.equal((await call(env,'/api/workspace',{user:other,method:'PUT',body:{workspace:state(),storageConsent:true,revision:null,identityScope:loaded.data.identityScope}})).status,409);
  const agentA=await call(env,'/mcp',{user,method:'POST',body:rpc('newham')});assert(JSON.stringify(agentA.data).includes(profileMarker));
  const agentB=await call(env,'/mcp',{user:other,method:'POST',body:rpc('newham'),headers:forged});assert.equal(agentB.data.result.isError,true);assert(!JSON.stringify(agentB.data).includes(profileMarker));
  for(const item of env.VAULT_BUCKET.objects.values()){assert(!item.value.includes(profileMarker));assert(!item.value.includes('SYNTHETIC-ACCOUNT-A'));}
});

test('bundle denies cross-origin mutations and retains revision protection across routes',async()=>{
  const env=environment(),user='synthetic-a';
  const a=await call(env,'/api/workspace',{user});
  const body={workspace:state(),storageConsent:true,identityScope:a.data.identityScope,revision:null};
  const before=env.VAULT_BUCKET.serial;
  // Resident authentication rejects cross-origin mutations before workspace routing, so no identity reaches that handler.
  for(const suppliedOrigin of ['https://attacker.test','null',''])assert.equal((await call(env,'/api/workspace',{user,method:'PUT',body,headers:{origin:suppliedOrigin}})).status,401);
  assert.equal(env.VAULT_BUCKET.serial,before);
  const first=await call(env,'/api/workspace',{user,method:'PUT',body});assert.equal(first.status,200);
  assert.equal((await call(env,'/api/workspace',{user,method:'PUT',body})).status,409);
  assert.equal((await call(env,'/api/workspace',{user,method:'DELETE',body:{identityScope:first.data.identityScope,revision:first.data.revision}})).status,200);
  assert.equal((await call(env,'/api/workspace',{user,method:'PUT',body:{...body,revision:first.data.revision}})).status,409);
  assert.equal((await call(env,'/api/workspace',{user})).data.workspace,null);
});

test('production session state uses verified issuer/subject ownership and remains uncached',async()=>{
  const env=environment(),user='synthetic-a';
  const a=await call(env,'/api/workspace',{user}),emailChanged=await call(env,'/api/workspace',{user,headers:{'oai-authenticated-user-email':'different@example.test'}});
  assert.equal(a.data.identityScope,emailChanged.data.identityScope);
  assert.equal(a.headers.get('cache-control'),'no-store, private');
  const session=await call(env,'/api/session',{user});assert.equal(session.data.authenticated,true);assert.equal(session.headers.get('cache-control'),'no-store, private');
  for(const path of ['/.env','/.openai/hosting.json','/worker/vault.js','/server/index.js'])assert.equal((await production.fetch(request(path),env)).status,404,path);
  assert.equal((await call(env,'/api/workspace?user=synthetic-b',{user})).status,400);
  assert.equal(a.status,200,'The actual deployment bundle mounts the authenticated workspace handler');
  assert.equal(a.data.workspace,null);
  assert.match(a.data.identityScope,/^[a-f0-9]{64}$/);
});


test('built planner rejects stale identity/profile bindings before provider and preserves manual-only use',async()=>{
 const env=environment(),user='synthetic-helper-a';env.OPENAI_API_KEY='synthetic-never-real';
 const session=await call(env,'/api/session',{user});assert.equal(session.status,200);assert.equal(session.data.email,undefined);
 const body={council:'newham',task:'billing',goal:'Synthetic question',facts:{firstName:'Synthetic'},fields:[{id:'f1',label:'First name',type:'text'}],aiConsent:true,identityScope:session.data.identityScope,profileRevision:null};
 const previous=globalThis.fetch;let calls=0;globalThis.fetch=async(_url,options)=>{calls++;assert(!options.body.includes(session.data.identityScope));return Response.json({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify({mappings:[{fieldId:'f1',factKey:'firstName'}],missing:[],reason:'Synthetic mapping'})}]}]});};
 try{
  const other=await call(env,'/api/agent/plan',{method:'POST',body,user:'synthetic-helper-b'});assert.equal(other.status,409);assert.equal(other.data.code,'IDENTITY_CHANGED');assert.equal(calls,0);
  env.VAULT_BUCKET.objects.set('vault/'+session.data.identityScope,{etag:'synthetic-profile-v2',value:'Synthetic opaque metadata-only fixture'});
  const stale=await call(env,'/api/agent/plan',{method:'POST',body:{...body,profileRevision:'synthetic-profile-v1'},user});assert.equal(stale.status,409);assert.equal(stale.data.code,'PROFILE_CHANGED');assert.equal(calls,0);
  const manual=await call(env,'/api/agent/plan',{method:'POST',body,user});assert.equal(manual.status,200);assert.equal(manual.data.identityScope,session.data.identityScope);assert.equal(calls,1);
 }finally{globalThis.fetch=previous;}
});
