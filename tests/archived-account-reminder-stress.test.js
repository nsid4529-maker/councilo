import test from 'node:test';
import assert from 'node:assert/strict';
import { handleWorkspace } from '../worker/workspace.js';
import { initCouncilSnapshot } from '../dist/council-snapshot-ui.js';
import { COUNCILS } from '../dist/councils.js';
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

test('same-borough account replacement exposes masked archived coverage without scheduling old payments',async()=>{
 const env=await environment();await snapshot(env,{accountReference:'SYNTHETIC-OLD-4821',instalments:[{date:after(3),amountPence:7500}]});await enroll(env);
 await snapshot(env,{accountReference:'SYNTHETIC-NEW-9137',instalments:[{date:after(20),amountPence:6000}]});
 const status=await call(env);assert.equal(status.status,200);const coverage=status.data.coverage;assert.equal(coverage.mode,'current-reading-only');assert.equal(coverage.archivedAccounts.length,1);
 const archived=coverage.archivedAccounts[0];assert.equal(archived.accountSuffix,'4821');assert.equal(archived.council,'newham');assert.deepEqual(archived.scheduledDates,[after(3)]);assert.equal(archived.hasFutureDates,true);
 assert(!JSON.stringify(status.data).includes('SYNTHETIC-OLD'));assert.deepEqual(status.data.instalments.map(row=>row.date),[after(20)]);assert.deepEqual(status.data.futureDates,[after(20)]);
 const previous=globalThis.fetch;let sends=0;globalThis.fetch=async()=>{sends++;return new Response(null,{status:201});};
 try{await dispatchPaymentReminders('fixture-user-a',env,'https://borough.test');assert.equal(sends,0,'Archived due-window dates must not create notifications.');}finally{globalThis.fetch=previous;}
});
test('past unknown archived schedules stay review-only while explicit zero balances and same-account history do not produce other-account warnings',async()=>{
 const env=await environment();await snapshot(env,{accountReference:'SYNTHETIC-UNKNOWN',allYearsBalancePence:null,instalments:[{date:after(-40),amountPence:7500}]});
 await snapshot(env,{accountReference:'SYNTHETIC-ZERO',allYearsBalancePence:0,instalments:[{date:after(3),amountPence:7500}]});
 const year=new Date().getUTCFullYear();await snapshot(env,{accountReference:'SYNTHETIC-CURRENT',taxYear:`${year-1}/${year}`});await snapshot(env,{accountReference:'SYNTHETIC-CURRENT'});
 const status=(await call(env)).data;assert.equal(status.coverage.archivedAccounts.length,1);assert.equal(status.coverage.archivedAccounts[0].hasFutureDates,false);assert.deepEqual(status.coverage.archivedAccounts[0].scheduledDates,[after(-40)]);
});
test('archived coverage is resident scoped and independently identifies both councils without revealing full references',async()=>{
 const env=await environment();for(const council of ['newham','southwark']){await snapshot(env,{council,accountReference:'SYNTHETIC-OLD-4821'});await snapshot(env,{council,accountReference:'SYNTHETIC-NEW-9137'});}
 const a=await call(env),b=await call(env,'GET',undefined,undefined,'fixture-user-b'),anon=await call(env,'GET',undefined,undefined,null);
 assert.deepEqual(a.data.coverage.archivedAccounts.map(item=>item.council),['newham','southwark']);assert.equal(new Set(a.data.coverage.archivedAccounts.map(item=>item.key)).size,2);assert.deepEqual(b.data.coverage.archivedAccounts,[]);assert.equal(anon.status,401);
});

test('archive review exposes historic schedule without payment actions and opens only a current identity-bound follow-up form',async()=>{
 const env=await environment();await snapshot(env,{accountReference:'SYNTHETIC-OLD-4821',instalments:[{date:after(3),amountPence:7500}]});await snapshot(env,{accountReference:'SYNTHETIC-NEW-9137'});
 const saved=await(await handleVault(req('GET',undefined,'/api/council-snapshot?council=newham'),env)).json();
 const previousDocument=globalThis.document,previousFetch=globalThis.fetch;let scope=saved.identityScope,selected='newham',click;const planned=[],archive={open:false,focus(){this.focused=true;},scrollIntoView(){}};
 try{
 globalThis.document={querySelector:selector=>selector==='#dialog'?{addEventListener(){}}:selector==='#council-reading-archive'?archive:null,addEventListener(type,handler){if(type==='click')click=handler;}};
 globalThis.fetch=async()=>new Response(JSON.stringify(saved),{headers:{'content-type':'application/json'}});
 const reading=initCouncilSnapshot({council:()=>COUNCILS[selected],getIdentityScope:()=>scope,onPlanArchivedCheck:value=>planned.push(value),toast(){}});
 assert.equal(await reading.load(),true);assert.equal(await reading.openArchive(),true);assert.equal(archive.open,true);assert.equal(archive.focused,true);
 const html=reading.render(),section=html.split('<details id="council-reading-archive"')[1].split('</details>')[0];assert.match(section,/Account •••• 4821/);assert(!section.includes('SYNTHETIC-OLD'));assert.match(section,/£75.00/);assert.match(section,/not confirmed outstanding/);assert(!section.includes('Pay council tax'));assert.match(section,/not monitored/);
 const target={dataset:{action:'plan-archived-account-check',index:'0',scope,revision:saved.revision}},event={target:{closest:()=>target}};click(event);
 assert.equal(planned.length,1);assert.deepEqual(planned[0],{council:'newham',identityScope:scope,accountSuffix:'4821',taxYear:saved.history[0].taxYear,retrievedAt:saved.history[0].retrievedAt,scheduledDates:[after(3)]});
 scope='b'.repeat(64);click(event);assert.equal(planned.length,1);assert.equal(await reading.openArchive(),false);
 scope=saved.identityScope;selected='southwark';click(event);assert.equal(planned.length,1);selected='newham';target.dataset.revision='stale';click(event);assert.equal(planned.length,1);
 }finally{globalThis.document=previousDocument;globalThis.fetch=previousFetch;}
});
