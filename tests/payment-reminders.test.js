import test from 'node:test';
import assert from 'node:assert/strict';
import { handleWorkspace } from '../worker/workspace.js';
import { freshState } from '../dist/model.js';
import { handleVault, context, configuredKey, readRecord, writeRecord } from '../worker/vault.js';
import { handlePaymentReminders, dispatchResidentReminders, dispatchPaymentReminders, reminderMcp, validPushEndpoint, sendEmptyPush } from '../worker/payment-reminders.js';
class R2 {
 objects=new Map();serial=0;
 async get(key){const item=this.objects.get(key);return item?{etag:item.etag,size:Buffer.byteLength(item.value),text:async()=>item.value}:null;}
 async put(key,value,{onlyIf}){const previous=this.objects.get(key);if(onlyIf.etagDoesNotMatch==='*'&&previous||onlyIf.etagMatches!==undefined&&onlyIf.etagMatches!==previous?.etag)return null;const etag=`v${++this.serial}`;this.objects.set(key,{value,etag});return{etag};}
}
async function environment(){const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);return {VAULT_BUCKET:new R2(),VAULT_ENCRYPTION_KEY:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),PUSH_VAPID_PRIVATE_JWK:JSON.stringify(await crypto.subtle.exportKey('jwk',pair.privateKey)),REMINDERS_SCHEDULE_ACTIVE:'true'};}
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const after=offset=>{const date=new Date(`${day()}T12:00:00Z`);date.setUTCDate(date.getUTCDate()+offset);return date.toISOString().slice(0,10);};
const endpoint='https://fcm.googleapis.com/fcm/send/fixture-device';
function req(method='GET',body,path='/api/payment-reminders',user='fixture-user-a',origin='https://borough.test') {const headers={...(user?{'oai-authenticated-user-id':user}:{}),...(method==='GET'?{}:{origin}),...(body===undefined?{}:{'content-type':'application/json'})};return new Request(`https://borough.test${path}`,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});}
async function call(env,method,body,path,user,origin){if(body&&method!=='GET'&&user!==null&&!Object.hasOwn(body,'identityScope')){const response=await handlePaymentReminders(req('GET',undefined,undefined,user),env);const state=await response.json();body={...body,identityScope:state.identityScope};}const response=await handlePaymentReminders(req(method,body,path,user,origin),env);return {status:response.status,data:await response.json(),headers:response.headers};}
async function snapshot(env,changes={},user='fixture-user-a') {const council=changes.council||'newham',path=`/api/council-snapshot?council=${council}`;const current=new Date().getUTCFullYear(),value={council,accountReference:'TEST-ACCOUNT',taxYear:`${current}/${current+1}`,currentYearBalancePence:10000,allYearsBalancePence:10000,arrearsPence:0,nextPayment:{date:after(3),amountPence:5000},lastPayment:{date:after(-10),amountPence:5000},instalments:[{date:after(-30),amountPence:5000},{date:after(3),amountPence:5000},{date:after(30),amountPence:5000}],retrievedAt:new Date().toISOString(),source:`${council}-portal`,...changes};const prior=await(await handleVault(req('GET',undefined,path,user),env)).json();const request=req('PUT',{snapshot:value,storageConsent:true,revision:prior.revision,identityScope:prior.identityScope},path,user);const response=await handleVault(request,env);assert.equal(response.status,200);return(await response.json()).revision;}
async function enroll(env,ep=endpoint){const state=await call(env);return call(env,'PUT',{endpoint:ep,consent:true,revision:state.data.revision});}
async function withFetch(replacement,run){const previous=globalThis.fetch;globalThis.fetch=replacement;try{return await run();}finally{globalThis.fetch=previous;}}

test('reminders authenticate, enforce consent and origin, require a ready schedule, and reject arbitrary push URLs',async()=>{
 const env=await environment();await snapshot(env);
 assert.equal((await call(env,'GET',undefined,undefined,null)).status,401);
 assert.equal((await call(env,'PUT',{endpoint,consent:true,revision:null},undefined,undefined,'https://attacker.test')).status,403);
 assert.equal((await call(env,'PUT',{endpoint,consent:false,revision:null})).status,400);
 for(const url of ['http://fcm.googleapis.com/fcm/send/x','https://localhost/x','https://fcm.googleapis.com.attacker.test/fcm/send/x','https://user@fcm.googleapis.com/fcm/send/x','https://fcm.googleapis.com:444/fcm/send/x','https://fcm.googleapis.com/other','https://web.push.apple.com/#secret','https://example.notify.windows.com.attacker.test/x'])assert.equal(validPushEndpoint(url),false,url);
 env.REMINDERS_SCHEDULE_ACTIVE='false';assert.equal((await enroll(env)).status,503);
 env.REMINDERS_SCHEDULE_ACTIVE='true';env.PUSH_VAPID_PRIVATE_JWK='';assert.equal((await call(env)).data.available,false);assert.equal((await enroll(env)).status,503);
});
test('subscriptions are encrypted per user, endpoints never return, and only positive future schedule dates are exposed',async()=>{
 const env=await environment();await snapshot(env,{instalments:[{date:after(-1),amountPence:5000},{date:after(3),amountPence:5000},{date:after(30),amountPence:0}]});
 const result=await enroll(env);assert.equal(result.status,200);assert.deepEqual(result.data.futureDates,[after(3)]);assert.equal(result.data.deviceIds.length,1);assert(!JSON.stringify(result.data).includes(endpoint));
 const [path,item]=[...env.VAULT_BUCKET.objects].find(([key])=>key.startsWith('payment-reminders/'));assert(!item.value.includes(endpoint));assert(!item.value.includes('fixture-user-a'));assert.equal(result.headers.get('cache-control'),'no-store, private');
 const other=await call(env,'GET',undefined,undefined,'fixture-user-b');assert.deepEqual(other.data.deviceIds,[]);
 await snapshot(env,{},'fixture-user-b');await call(env,'PUT',{endpoint:endpoint+'-b',consent:true,revision:null},undefined,'fixture-user-b');
 const otherKey=[...env.VAULT_BUCKET.objects.keys()].find(key=>key.startsWith('payment-reminders/')&&key!==path);env.VAULT_BUCKET.objects.set(otherKey,item);assert.equal((await call(env,'GET',undefined,undefined,'fixture-user-b')).status,500);
});
test('VAPID is signed for the exact approved provider, sends no payload, and disables redirects',async()=>{
 const env=await environment();
 await withFetch(async(url,options)=>{
  assert.equal(url,endpoint);assert.equal(options.method,'POST');assert.equal(options.redirect,'error');assert.equal(options.body,undefined);assert.equal(options.headers['Content-Length'],'0');
  const match=options.headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/);assert(match);
  const [head,claims,signature]=match[1].split('.');assert.equal(JSON.parse(Buffer.from(head,'base64url')).alg,'ES256');const decoded=JSON.parse(Buffer.from(claims,'base64url'));assert.equal(decoded.aud,'https://fcm.googleapis.com');assert.equal(decoded.sub,'https://borough.test');assert(decoded.exp<=Date.now()/1000+3601);
  const jwk=JSON.parse(env.PUSH_VAPID_PRIVATE_JWK);delete jwk.d;jwk.key_ops=['verify'];const key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);assert(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,Buffer.from(signature,'base64url'),new TextEncoder().encode(`${head}.${claims}`)));
  return new Response(null,{status:201});
 },async()=>assert.equal(await sendEmptyPush(endpoint,env,'https://borough.test'),201));
});
test('due windows send once per device, retain no amounts in push, and are safe under concurrent dispatch',async()=>{
 const env=await environment();await snapshot(env);await enroll(env);let sends=0;
 await withFetch(async()=>{sends++;return new Response(null,{status:201});},async()=>{
  const results=await Promise.all([dispatchPaymentReminders('fixture-user-a',env,'https://borough.test'),dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')]);assert.equal(results.reduce((sum,item)=>sum+item.sent,0),1);assert.equal(sends,1);
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,0);assert.equal(sends,1);
  assert.equal((await dispatchPaymentReminders('fixture-user-b',env,'https://borough.test')).sent,0);assert.equal(sends,1);
 });
});
test('failure retries, expired devices are removed, and device revocation prevents future sends',async()=>{
 const env=await environment();await snapshot(env);const enrolled=await enroll(env),id=enrolled.data.deviceIds[0];let status=503,sends=0;
 await withFetch(async()=>{sends++;return new Response(null,{status});},async()=>{
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).retryable,1);status=429;assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).retryable,1);status=201;assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,1);assert.equal(sends,3);
  const state=await call(env);assert.equal((await call(env,'DELETE',{deviceId:id,revision:state.data.revision})).status,200);assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,0);
  await enroll(env);status=410;assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).expired,1);assert.deepEqual((await call(env)).data.deviceIds,[]);
 });
});
test('test alerts are limited to enrolled own devices and rate limited without consuming a due window',async()=>{
 const env=await environment();await snapshot(env);const enrolled=await enroll(env),id=enrolled.data.deviceIds[0];
 await withFetch(async()=>new Response(null,{status:201}),async()=>{
  assert.equal((await call(env,'POST',{deviceId:id},'/api/payment-reminders/test','fixture-user-b')).status,404);
  assert.equal((await call(env,'POST',{deviceId:id},'/api/payment-reminders/test')).status,200);
  assert.equal((await call(env,'POST',{deviceId:id},'/api/payment-reminders/test')).status,429);
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,1);
 });
});
test('no reminder is sent for deleted or credit snapshots, past dates, zero amounts, or other days',async()=>{
 for(const changes of [{allYearsBalancePence:0},{allYearsBalancePence:-500},{instalments:[{date:after(-5),amountPence:5000}]},{instalments:[{date:after(3),amountPence:0}]},{instalments:[{date:after(6),amountPence:5000}]}]){
  const env=await environment();await snapshot(env);await enroll(env);await snapshot(env,changes);
  let attempted=0;await withFetch(()=>{attempted++;throw new Error('Unexpected push');},async()=>{assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,0);});assert.equal(attempted,0,'Ineligible schedule must not contact a notification provider');
 }
 const env=await environment();await snapshot(env);await enroll(env);const saved=await(await handleVault(req('GET',undefined,'/api/council-snapshot?council=newham'),env)).json();const removed=await handleVault(req('DELETE',{revision:saved.revision,identityScope:saved.identityScope},'/api/council-snapshot?council=newham'),env);assert.equal(removed.status,200);assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,0);
});
test('MCP dispatcher rejects target users and works independently of profile agent-read consent',async()=>{
 const env=await environment();await snapshot(env);await enroll(env);
 const request=req('POST',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'send_due_payment_reminders',arguments:{userId:'fixture-user-b'}}},'/mcp');
 assert.equal((await(await handleVault(request,env,reminderMcp(request,env))).json()).result.isError,true);
 await withFetch(async()=>new Response(null,{status:201}),async()=>{
  const valid=req('POST',{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'send_due_payment_reminders',arguments:{}}},'/mcp');const result=await(await handleVault(valid,env,reminderMcp(valid,env))).json();assert.equal(JSON.parse(result.result.content[0].text).sent,1);
 });
});

test('due-day window works and permanent provider failures are not marked retryable or sent',async()=>{
 const env=await environment();await snapshot(env,{instalments:[{date:day(),amountPence:5000}]});await enroll(env);
 await withFetch(async()=>new Response(null,{status:401}),async()=>{const result=await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test');assert.equal(result.failed,1);assert.equal(result.retryable,0);assert.equal(result.sent,0);});
 await withFetch(async()=>new Response(null,{status:201}),async()=>assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,1));
});
test('enrolment caps devices, rejects stale mutations and preserving one device never revokes another',async()=>{
 const env=await environment();await snapshot(env);const first=await enroll(env);
 assert.equal((await call(env,'DELETE',{deviceId:first.data.deviceIds[0],revision:null})).status,409);
 for(let i=1;i<5;i++)assert.equal((await enroll(env,endpoint+i)).status,200);
 assert.equal((await enroll(env,endpoint+'sixth')).status,409);
 const latest=await call(env);await call(env,'DELETE',{deviceId:first.data.deviceIds[0],revision:latest.data.revision});assert.equal((await call(env)).data.deviceIds.length,4);
});

test('service worker shows a generic notification without inspecting payload or caching authenticated pages',async()=>{
 const {readFile}=await import('node:fs/promises'),{runInNewContext}=await import('node:vm');
 const events={},shown=[];let pending;
 const self={location:{origin:'https://borough.test'},registration:{showNotification:async(title,options)=>shown.push({title,options})},addEventListener:(name,handler)=>events[name]=handler};
 runInNewContext(await readFile(new URL('../dist/payment-reminders-sw.js',import.meta.url),'utf8'),{self,URL});
 assert.equal(events.fetch,undefined);
 events.push({get data(){throw new Error('Payload must not be read');},waitUntil:promise=>pending=promise});await pending;
 assert.equal(shown.length,1);assert.equal(shown[0].title,'Councilo council tax reminder');assert(!JSON.stringify(shown).includes('TEST-ACCOUNT'));assert.equal(shown[0].options.tag,'borough-payment-reminder');assert.equal(shown[0].options.renotify,false);
});


async function setRow(env,row,status){const state=await call(env);return call(env,'POST',{key:row.key,status,readingRevision:row.readingRevision,confirmed:true,revision:state.data.revision},'/api/payment-reminders/instalment');}

test('explicit paid assertion stops one exact reading row; revised reading needs fresh review',async()=>{
 const env=await environment();await snapshot(env);await enroll(env);
 const state=await call(env),row=state.data.instalments.find(item=>item.date===after(3));
 assert.equal(row.status,'check');assert.equal((await setRow(env,row,'paid')).status,200);
 let attempts=0;await withFetch(async()=>{attempts++;return new Response(null,{status:201});},async()=>{
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,0);assert.equal(attempts,0);
  const status=await call(env);assert.equal(status.data.instalments.find(item=>item.key===row.key).status,'paid');assert(status.data.futureDates.includes(after(30)));
  await snapshot(env);const refreshed=await call(env),newRow=refreshed.data.instalments.find(item=>item.date===after(3));assert.notEqual(newRow.key,row.key);assert.equal(newRow.status,'check');
  assert.equal((await setRow(env,row,'paid')).status,409,'Obsolete reading cannot change new row settings');
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,1);
 });
});

test('paid row does not suppress another eligible instalment or a separately consented council',async()=>{
 const env=await environment();await snapshot(env,{instalments:[{date:day(),amountPence:5000},{date:after(3),amountPence:5000}]});
 await snapshot(env,{council:'southwark',instalments:[{date:after(3),amountPence:7000}]});
 const initial=await call(env);await call(env,'PUT',{endpoint,consent:true,revision:initial.data.revision,councils:['newham','southwark'],categories:['payments'],label:'Synthetic laptop'});
 const status=await call(env);assert(status.data.instalments.some(row=>row.council==='southwark'));
 await setRow(env,status.data.instalments.find(row=>row.council==='newham'&&row.date===day()),'paid');
 let attempts=0;await withFetch(async()=>{attempts++;return new Response(null,{status:201});},async()=>assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,1));assert.equal(attempts,1);
});

test('three-day catch-up is deduplicated across London calendar days, including DST',async()=>{
 const env=await environment();await snapshot(env,{instalments:[{date:after(2),amountPence:5000}]});await enroll(env);let attempts=0;
 await withFetch(async()=>{attempts++;return new Response(null,{status:201});},async()=>{
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test',new Date(day()+'T12:00:00Z'))).sent,1,'Missed before-date window catches up');
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test',new Date(after(1)+'T12:00:00Z'))).sent,0,'Same window must not repeat next day');
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test',new Date(after(2)+'T12:00:00Z'))).sent,1,'Due-day is a distinct window');
 });assert.equal(attempts,2);
 const dst=await environment();await snapshot(dst,{instalments:[{date:'2027-03-28',amountPence:5000}]});await enroll(dst);
 await withFetch(async()=>new Response(null,{status:201}),async()=>{
  assert.equal((await dispatchPaymentReminders('fixture-user-a',dst,'https://borough.test',new Date('2027-03-28T00:30:00Z'))).sent,1);
  assert.equal((await dispatchPaymentReminders('fixture-user-a',dst,'https://borough.test',new Date('2027-03-28T23:30:00Z'))).sent,0);
 });
});

test('case and monthly post reminders require separate per-device category consent',async()=>{
 const env=await environment(),state=freshState(false);state.accounts.southwark.cases.push({id:'synthetic-notice',type:'summons',title:'Synthetic notice',status:'Needs you',due:after(3),urgent:true,notes:'Synthetic only',logs:[]});
 const loaded=await(await handleWorkspace(req('GET',undefined,'/api/workspace'),env)).json();
 assert.equal((await handleWorkspace(req('PUT',{workspace:state,storageConsent:true,revision:loaded.revision,identityScope:loaded.identityScope},'/api/workspace'),env)).status,200);
 const status=await call(env);await call(env,'PUT',{endpoint,consent:true,revision:status.data.revision,councils:['southwark'],categories:['payments']});
 let attempts=0;await withFetch(async()=>{attempts++;return new Response(null,{status:201});},async()=>{
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,0);assert.equal(attempts,0);
  const next=await call(env);await call(env,'PUT',{endpoint,consent:true,revision:next.data.revision,councils:['southwark'],categories:['cases','post']});
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,1);
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test',new Date(after(30)+'T12:00:00Z'))).sent,1);
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test',new Date(after(31)+'T12:00:00Z'))).sent,0);
 });assert.equal(attempts,2);
});

test('stale readings are explicitly review-only and devices can all be revoked with bound identity',async()=>{
 const env=await environment();await snapshot(env,{retrievedAt:new Date(Date.now()-40*86400000).toISOString()});await enroll(env);
 const status=await call(env);assert(status.data.instalments.every(row=>row.stale));assert(status.data.devices[0].categories.includes('payments'));
 const wrong=await call(env,'DELETE',{all:true,revision:status.data.revision,identityScope:'f'.repeat(64)});assert.equal(wrong.status,409);
 const deleted=await call(env,'DELETE',{all:true,revision:status.data.revision});assert.equal(deleted.status,200);assert.deepEqual(deleted.data.deviceIds,[]);
 let attempts=0;await withFetch(()=>{attempts++;throw new Error('Unexpected provider access');},async()=>assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,0));assert.equal(attempts,0);
});

test('unknown total remains a generic review and does not silently become a zero balance',async()=>{
 const env=await environment();await snapshot(env,{currentYearBalancePence:null,allYearsBalancePence:null,arrearsPence:null});await enroll(env);
 const status=await call(env);assert(status.data.instalments.length>0);assert(status.data.instalments.every(row=>row.balanceUnknown&&row.status==='check'));
 await withFetch(async(_url,options)=>{assert.equal(options.body,undefined);return new Response(null,{status:201});},async()=>assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,1));
});

test('completed cases and historical reading schedules cannot trigger reminders',async()=>{
 const env=await environment(),state=freshState(false);state.accounts.newham.cases.push({id:'completed-synthetic',type:'summons',title:'Completed synthetic case',status:'Done',due:after(3),urgent:true,notes:'Synthetic',logs:[]});
 const loaded=await(await handleWorkspace(req('GET',undefined,'/api/workspace'),env)).json();
 assert.equal((await handleWorkspace(req('PUT',{workspace:state,storageConsent:true,revision:loaded.revision,identityScope:loaded.identityScope},'/api/workspace'),env)).status,200);
 await snapshot(env);await snapshot(env,{taxYear:'2050/2051',instalments:[{date:after(20),amountPence:5000}]});
 const initial=await call(env);await call(env,'PUT',{endpoint,consent:true,revision:initial.data.revision,councils:['newham'],categories:['payments','cases']});
 let attempts=0;await withFetch(()=>{attempts++;throw new Error('No eligible dates');},async()=>assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,0));assert.equal(attempts,0);
});


test('saved registration post-check dates use post consent rather than unrelated case consent',async()=>{
 const env=await environment(),state=freshState(false);state.accounts.newham.cases.push({id:'post-check-fixture',type:'registration',title:'Check first bill in post',status:'Needs you',due:after(3),urgent:false,notes:'Synthetic',logs:[]});
 const loaded=await(await handleWorkspace(req('GET',undefined,'/api/workspace'),env)).json();
 await handleWorkspace(req('PUT',{workspace:state,storageConsent:true,revision:loaded.revision,identityScope:loaded.identityScope},'/api/workspace'),env);
 const status=await call(env);await call(env,'PUT',{endpoint,consent:true,revision:status.data.revision,councils:['newham'],categories:['cases']});
 let attempts=0;await withFetch(async()=>{attempts++;return new Response(null,{status:201});},async()=>{
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,0);assert.equal(attempts,0);
  const current=await call(env);await call(env,'PUT',{endpoint,consent:true,revision:current.data.revision,councils:['newham'],categories:['post']});
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,1);
 });assert.equal(attempts,1);
});


test('explicit post-check cases use post-only consent and their exact saved date',async()=>{
 for(const [offset,categories,unrelatedCase,expected] of [[3,['cases'],false,0],[3,['post'],false,1],[4,['post'],true,0]]){
  const env=await environment(),state=freshState(false);
  state.accounts.newham.cases.push({id:'post-check-synthetic',type:'post-check',title:'Check my post',status:'Needs you',due:after(offset),checkDate:after(offset),dateKind:'check',urgent:false,notes:'Synthetic post task',logs:[]});
  if(unrelatedCase)state.accounts.newham.cases.push({id:'query-synthetic',type:'query',title:'Unrelated case date',status:'Needs you',due:after(3),urgent:false,notes:'Synthetic case task',logs:[]});
  const loaded=await(await handleWorkspace(req('GET',undefined,'/api/workspace'),env)).json();
  assert.equal((await handleWorkspace(req('PUT',{workspace:state,storageConsent:true,revision:loaded.revision,identityScope:loaded.identityScope},'/api/workspace'),env)).status,200);
  const status=await call(env);assert.equal((await call(env,'PUT',{endpoint,consent:true,revision:status.data.revision,councils:['newham'],categories})).status,200);
  let attempts=0;await withFetch(async()=>{attempts++;return new Response(null,{status:201});},async()=>{
   assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,expected);
  });assert.equal(attempts,expected);
 }
});


const pilotVersion='2026-12-04-pilot1';
const hashScope=async user=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(user))).toString('hex');
async function pilotEnvironment(){const env=await environment();env.REMINDERS_OPERATOR_ACTIVE='true';env.REMINDER_OPERATOR_SCOPES=await hashScope('synthetic-operator');return env;}
async function pilotEnroll(env,user='fixture-user-a',ep=endpoint){const state=await call(env,'GET',undefined,undefined,user);return call(env,'PUT',{endpoint:ep,consent:true,revision:state.data.revision,backgroundConsent:true,backgroundConsentVersion:pilotVersion},undefined,user);}
async function directory(env){const ctx=await context('background-reminder-pilot-v1',env,configuredKey(env),'reminder-directory');return {ctx,...await readRecord(ctx,()=>true,64*1024)};}

test('operator tools require a genuine configured caller scope, take no target IDs, and scope inspection reads no records',async()=>{
 const env=await pilotEnvironment(),mcp=reminderMcp(req('POST',undefined,'/mcp','synthetic-operator'),env);
 const get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET);env.VAULT_BUCKET.get=()=>{throw new Error('No record access expected');};
 const inspected=JSON.parse((await mcp.call('reminder_caller_scope',{})).content[0].text);assert.deepEqual(inspected,{identityScope:await hashScope('synthetic-operator'),operatorAuthorized:true});env.VAULT_BUCKET.get=get;
 for(const user of [null,'fixture-user-a'])await assert.rejects(reminderMcp(req('POST',undefined,'/mcp',user),env).call('dispatch_consented_resident_reminders',{}),e=>e.status===(user?403:401));
 await assert.rejects(mcp.call('dispatch_consented_resident_reminders',{userId:'fixture-user-a'}),e=>e.status===400);
 env.REMINDERS_OPERATOR_ACTIVE='false';assert.equal((await dispatchResidentReminders('synthetic-operator',env,'https://borough.test')).active,false);
 assert.equal((await pilotEnroll(env)).status,503);assert.equal((await directory(env)).record,null);
});

test('encrypted pilot index activates only explicitly consenting devices and leaves caller-only dispatch unchanged',async()=>{
 const env=await pilotEnvironment();await snapshot(env);await snapshot(env,{},'fixture-user-b');await enroll(env);
 let enrolled=await pilotEnroll(env,'fixture-user-a',endpoint+'-background');assert.equal(enrolled.status,200);assert.equal(enrolled.data.background.registered,true);assert.deepEqual(enrolled.data.devices.map(d=>d.backgroundConsent),[false,true]);
 assert.equal((await pilotEnroll(env,'fixture-user-b',endpoint+'-b')).status,200);
 const stored=[...env.VAULT_BUCKET.objects].find(([path])=>path.startsWith('reminder-directory/'))[1].value;assert(!stored.includes('fixture-user'));assert(!stored.includes(endpoint));
 const targets=[];await withFetch(async url=>{targets.push(url);return new Response(null,{status:201});},async()=>{
  const result=await dispatchResidentReminders('synthetic-operator',env,'https://borough.test');assert.equal(result.sent,2);assert.equal(result.complete,true);assert(!JSON.stringify(result).includes('fixture-user'));assert(!JSON.stringify(result).includes(endpoint));
  assert.deepEqual(new Set(targets),new Set([endpoint+'-background',endpoint+'-b']));
  assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,1);assert(targets.includes(endpoint));
 });
});

test('pilot membership is CAS-bounded, concurrent registrations survive, and a full directory rejects before device save',async()=>{
 const env=await pilotEnvironment();const results=await Promise.all([pilotEnroll(env,'pilot-a',endpoint+'-a'),pilotEnroll(env,'pilot-b',endpoint+'-b')]);assert(results.every(r=>r.status===200));
 for(let n=2;n<20;n++)assert.equal((await pilotEnroll(env,'pilot-'+n,endpoint+'-'+n)).status,200);
 assert.equal((await directory(env)).record.members.length,20);assert.equal((await pilotEnroll(env,'pilot-overflow',endpoint+'-overflow')).status,409);assert.deepEqual((await call(env,'GET',undefined,undefined,'pilot-overflow')).data.devices,[]);
});

test('a failed resident write leaves only a reservation and cannot dispatch; expired empty reservation is fenced and pruned',async()=>{
 const env=await pilotEnvironment(),put=env.VAULT_BUCKET.put.bind(env.VAULT_BUCKET);
 env.VAULT_BUCKET.put=async(key,...args)=>key.startsWith('payment-reminders/')?null:put(key,...args);assert.equal((await pilotEnroll(env)).status,409);env.VAULT_BUCKET.put=put;
 let index=await directory(env);assert.equal(index.record.members.length,1);index.record.members[0].pendingUntil=0;await writeRecord(index.ctx,index.record,index.revision);
 let attempts=0;await withFetch(async()=>{attempts++;return new Response(null,{status:201});},async()=>{assert.equal((await dispatchResidentReminders('synthetic-operator',env,'https://borough.test')).sent,0);});assert.equal(attempts,0);assert.equal((await directory(env)).record.members.length,0);
});

test('directory read failure does not block viewing or revoking own devices',async()=>{
 const env=await pilotEnvironment();await snapshot(env);const enrolled=await pilotEnroll(env),get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET);
 env.VAULT_BUCKET.get=async key=>{if(key.startsWith('reminder-directory/'))throw new Error('Synthetic directory outage');return get(key);};
 const seen=await call(env);assert.equal(seen.status,200);assert.equal(seen.data.background.available,false);assert.equal(seen.data.devices.length,1);
 const removed=await call(env,'DELETE',{all:true,revision:seen.data.revision});assert.equal(removed.status,200);assert.deepEqual(removed.data.devices,[]);
 env.VAULT_BUCKET.get=get;let sends=0;await withFetch(async()=>{sends++;return new Response(null,{status:201});},async()=>{assert.equal((await dispatchResidentReminders('synthetic-operator',env,'https://borough.test')).sent,0);});assert.equal(sends,0);assert.equal((await directory(env)).record.members.length,0);
});

test('directory finalisation failure is not reported as successful enrolment and remains safely recoverable',async()=>{
 const env=await pilotEnvironment(),put=env.VAULT_BUCKET.put.bind(env.VAULT_BUCKET);let indexWrites=0;
 env.VAULT_BUCKET.put=async(key,...args)=>{if(key.startsWith('reminder-directory/')&&++indexWrites>1)throw new Error('Synthetic index write outage');return put(key,...args);};
 const result=await pilotEnroll(env);assert.equal(result.status,500);env.VAULT_BUCKET.put=put;
 const status=await call(env);assert.equal(status.data.devices.length,1);assert.equal(status.data.devices[0].backgroundConsent,true);assert.equal(status.data.background.registered,true);
 // Lost acknowledgement is recoverable by readback because both consent and discovery were persisted.
 assert.equal((await pilotEnroll(env)).status,200);
});

test('operator batches resume through all residents, release leases and preserve daily delivery limits',async()=>{
 const env=await pilotEnvironment();for(let n=0;n<6;n++){const user='batch-'+n;await snapshot(env,{},user);assert.equal((await pilotEnroll(env,user,endpoint+'-'+n)).status,200);}
 let attempts=0;await withFetch(async()=>{attempts++;return new Response(null,{status:201});},async()=>{
  const first=await dispatchResidentReminders('synthetic-operator',env,'https://borough.test');assert.equal(first.processed,4);assert.equal(first.complete,false);
  const second=await dispatchResidentReminders('synthetic-operator',env,'https://borough.test');assert.equal(second.processed,2);assert.equal(second.complete,true);assert.equal(attempts,6);
  assert.equal((await dispatchResidentReminders('synthetic-operator',env,'https://borough.test')).sent,0);
 });const index=await directory(env);assert.equal(index.record.lease,'');assert.equal(index.record.attempts,6);assert(index.record.lastRunAt);
});

test('operator fail-closed daily budget and active lease prevent provider calls',async()=>{
 const env=await pilotEnvironment();await snapshot(env);await pilotEnroll(env);let index=await directory(env);index.record.day=day();index.record.attempts=150;await writeRecord(index.ctx,index.record,index.revision);
 let attempts=0;await withFetch(async()=>{attempts++;return new Response(null,{status:201});},async()=>{
  assert.equal((await dispatchResidentReminders('synthetic-operator',env,'https://borough.test')).limited,true);
  index=await directory(env);index.record.attempts=0;index.record.lease='other-run';index.record.leaseUntil=Date.now()+60000;await writeRecord(index.ctx,index.record,index.revision);
  assert.equal((await dispatchResidentReminders('synthetic-operator',env,'https://borough.test')).busy,true);
 });assert.equal(attempts,0);
});


test('a legacy update cannot silently broaden a pilot-consented device selection',async()=>{
 const env=await pilotEnvironment(),enrolled=await pilotEnroll(env);
 const result=await call(env,'PUT',{endpoint,consent:true,revision:enrolled.data.revision,councils:['southwark'],categories:['cases']});assert.equal(result.status,400);
 const status=await call(env);assert.deepEqual(status.data.devices[0].councils,['newham']);assert.deepEqual(status.data.devices[0].categories,['payments']);
});

test('revocation pruning cannot remove a concurrently renewed resident reservation',async()=>{
 const env=await pilotEnvironment();await snapshot(env);const enrolled=await pilotEnroll(env),put=env.VAULT_BUCKET.put.bind(env.VAULT_BUCKET);let replace=true;
 env.VAULT_BUCKET.put=async(key,...args)=>{const result=await put(key,...args);if(replace&&key.startsWith('payment-reminders/')){replace=false;assert.equal((await pilotEnroll(env,'fixture-user-a',endpoint+'-renewed')).status,200);}return result;};
 const removed=await call(env,'DELETE',{all:true,revision:enrolled.data.revision});env.VAULT_BUCKET.put=put;assert.equal(removed.status,200);
 assert.equal(removed.data.devices.length,1);assert.equal(removed.data.background.registered,true);assert.equal((await directory(env)).record.members.length,1);
 const targets=[];await withFetch(async url=>{targets.push(url);return new Response(null,{status:201});},async()=>{assert.equal((await dispatchResidentReminders('synthetic-operator',env,'https://borough.test')).sent,1);});assert.deepEqual(targets,[endpoint+'-renewed']);
});

test('orphan pruning fences a delayed enrolment before removing its directory reservation',async()=>{
 const env=await pilotEnvironment(),put=env.VAULT_BUCKET.put.bind(env.VAULT_BUCKET);let pause=true,release,started;const waiting=new Promise(resolve=>started=resolve);
 env.VAULT_BUCKET.put=async(key,...args)=>{if(pause&&key.startsWith('payment-reminders/')){pause=false;started();await new Promise(resolve=>release=resolve);}return put(key,...args);};
 const enrolling=pilotEnroll(env);await waiting;const index=await directory(env);index.record.members[0].pendingUntil=0;await writeRecord(index.ctx,index.record,index.revision);
 assert.equal((await dispatchResidentReminders('synthetic-operator',env,'https://borough.test')).sent,0);release();assert.equal((await enrolling).status,409);env.VAULT_BUCKET.put=put;
 assert.equal((await directory(env)).record.members.length,0);assert.deepEqual((await call(env)).data.devices,[]);
});

test('revocation and category changes during awaited planning stop the operator before provider invocation',async()=>{
 for(const action of ['remove','category']){
  const env=await pilotEnvironment();await snapshot(env);await pilotEnroll(env);const get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET);let reads=0,changed=false;
  env.VAULT_BUCKET.get=async key=>{if(key.startsWith('council-snapshot/newham/')&&++reads===2){changed=true;const state=await call(env);const result=action==='remove'?await call(env,'DELETE',{all:true,revision:state.data.revision}):await call(env,'PUT',{endpoint,consent:true,revision:state.data.revision,councils:['newham'],categories:['post'],backgroundConsent:true,backgroundConsentVersion:pilotVersion});assert.equal(result.status,200);}return get(key);};
  let attempts=0;await withFetch(async()=>{attempts++;return new Response(null,{status:201});},async()=>{assert.equal((await dispatchResidentReminders('synthetic-operator',env,'https://borough.test')).sent,0);});assert.equal(changed,true);assert.equal(attempts,0);
 }
});

test('a payment marked paid during the final source recheck stops sending from the earlier claimed snapshot',async()=>{
 const env=await environment();await snapshot(env,{instalments:[{date:day(),amountPence:5000}]});await enroll(env);
 const state=await call(env),row=state.data.instalments.find(item=>item.date===day()),get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET);let reads=0,changed=false;
 env.VAULT_BUCKET.get=async key=>{
  if(key.startsWith('council-snapshot/newham/')&&++reads===2){changed=true;assert.equal((await setRow(env,row,'paid')).status,200);}
  return get(key);
 };
 let sends=0;await withFetch(async()=>{sends++;return new Response(null,{status:201});},async()=>{assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,0);});
 assert.equal(changed,true);assert.equal(sends,0);
});

test('a failed participant does not block other residents or leak its identity in operator results',async()=>{
 const env=await pilotEnvironment();for(const user of ['bad-synthetic','healthy-synthetic']){await snapshot(env,{},user);await pilotEnroll(env,user,endpoint+user);}
 const ctx=await context('bad-synthetic',env,configuredKey(env),'payment-reminders'),entry=env.VAULT_BUCKET.objects.get(ctx.path);entry.value='invalid encrypted record';
 await withFetch(async()=>new Response(null,{status:201}),async()=>{const result=await dispatchResidentReminders('synthetic-operator',env,'https://borough.test');assert.equal(result.sent,1);assert.equal(result.failed,1);assert.equal(result.complete,true);assert(!JSON.stringify(result).includes('synthetic'));});
});

test('a London-day budget reset preserves unfinished cursor progress',async()=>{
 const env=await pilotEnvironment();for(let n=0;n<6;n++)await pilotEnroll(env,'cursor-'+n,endpoint+'-'+n);
 const first=await dispatchResidentReminders('synthetic-operator',env,'https://borough.test');assert.equal(first.processed,4);assert.equal(first.complete,false);
 const index=await directory(env);assert(index.record.cursor);index.record.day=after(-1);await writeRecord(index.ctx,index.record,index.revision);
 const next=await dispatchResidentReminders('synthetic-operator',env,'https://borough.test');assert.equal(next.processed,2);assert.equal(next.complete,true);
});

test('personal reply follow-up and a separate notice date each reach consented case reminders',async()=>{
 const env=await environment(),state=freshState(false);state.accounts.newham.cases.push({id:'synthetic-reply-followup',type:'query',title:'Synthetic reply',status:'Needs you',due:after(8),deadline:after(8),dateKind:'notice',urgent:false,notes:'',logs:[],correspondence:{version:1,nextAction:'Check synthetic response',checkDate:after(3),entries:[]}});
 const loaded=await(await handleWorkspace(req('GET',undefined,'/api/workspace'),env)).json();assert.equal((await handleWorkspace(req('PUT',{workspace:state,storageConsent:true,revision:loaded.revision,identityScope:loaded.identityScope},'/api/workspace'),env)).status,200);
 const settings=await call(env);await call(env,'PUT',{endpoint,consent:true,revision:settings.data.revision,councils:['newham'],categories:['cases']});
 let attempts=0;await withFetch(async()=>{attempts++;return new Response(null,{status:201});},async()=>{assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test')).sent,1);assert.equal((await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test',new Date(after(5)+'T12:00:00Z'))).sent,1);});assert.equal(attempts,2);assert.equal(state.accounts.newham.cases[0].deadline,after(8));
});
