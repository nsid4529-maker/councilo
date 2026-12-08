import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {handlePlanner} from '../worker/planner.js';
import {handleWorkspace} from '../worker/workspace.js';
import {handlePaymentReminders, dispatchPaymentReminders} from '../worker/payment-reminders.js';
import {freshState} from '../dist/model.js';
import {createMovingRecord, reviewMovingDetails, movingCaseUpdates} from '../dist/moving-model.js';
import {COUNCILS} from '../dist/councils.js';
import {context, configuredKey, readRecord} from '../worker/vault.js';

const user = 'synthetic-storage-resident';
const identityScope = createHash('sha256').update(user).digest('hex');
const request = (path, body) => new Request('https://borough.test' + path, {
  method: body === undefined ? 'GET' : 'PUT',
  headers: {'oai-authenticated-user-id':user, origin:'https://borough.test', 'content-type':'application/json'},
  ...(body === undefined ? {} : {body:JSON.stringify(body)})
});
function measure(bucket) {
  const events = [];
  for (const operation of ['get','put']) {
    const original = bucket[operation].bind(bucket);
    bucket[operation] = async (key, ...args) => { events.push({operation,namespace:key.split('/')[0]}); return original(key,...args); };
  }
  return events;
}

test('planner performs exactly two genuine profile gates and five total storage reads without changing successful quota writes', async () => {
  const env = syntheticEnvironment(), events = measure(env.VAULT_BUCKET);
  const payload = {council:'newham', task:'moving', goal:'Synthetic review', facts:{fullName:'Synthetic'}, fields:[{id:'name',label:'Full name',type:'text'}], aiConsent:true, identityScope, profileRevision:null};
  const req = new Request(request('/api/agent/plan', payload), {method:'POST'});
  const response = await handlePlanner(req, env, async () => {
    assert.equal(events.filter(event=>event.namespace==='vault'&&event.operation==='get').length,1,'The source check must follow all quota I/O and precede provider access.');
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify({mappings:[{fieldId:'name',factKey:'fullName'}],missing:[],reason:'Synthetic exact field.'})}]}]});
  });
  assert.equal(response.status,200);
  assert.equal(events.filter(event=>event.namespace==='vault'&&event.operation==='get').length,2);
  assert.equal(events.filter(event=>event.operation==='get').length,5,'Two profile reads plus claim, lease check and release reads.');
  assert.equal(events.filter(event=>event.operation==='put').length,2);
});

test('already-stale profile consent releases its transient reservation without consumed quota or provider calls', async () => {
  const env=syntheticEnvironment(), events=measure(env.VAULT_BUCKET);
  const payload={council:'newham',task:'moving',goal:'Synthetic review',facts:{fullName:'Synthetic'},fields:[{id:'name',label:'Full name',type:'text'}],aiConsent:true,identityScope,profileRevision:'deleted-profile'};
  const response=await handlePlanner(new Request(request('/api/agent/plan',payload),{method:'POST'}),env,async()=>{throw new Error('Provider must not run');});
  assert.equal(response.status,409);
  assert.equal((await response.json()).code,'PROFILE_CHANGED');
  assert.equal(events.filter(event=>event.operation==='put').length,2,'Reservation and token-fenced cancellation replace the old zero-write optimization.');
  const stored = await readRecord(await context(user,env,configuredKey(env),'planner-limit'),()=>true);
  assert.equal(stored.record.count,0);
  assert.equal(stored.record.windowCount,0);
  assert.equal(stored.record.lease,null);
  assert.deepEqual(stored.record.reservations,[]);
});

test('one due reminder uses four reminder-record reads and retains a fresh revocation gate after source planning', async () => {
  const env = syntheticEnvironment();
  const keys = await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  env.PUSH_VAPID_PRIVATE_JWK=JSON.stringify(await crypto.subtle.exportKey('jwk',keys.privateKey));
  env.REMINDERS_SCHEDULE_ACTIVE='true';
  const workspace=freshState(false), today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  workspace.accounts.newham.cases.push({id:'synthetic-case',type:'query',title:'Synthetic check',status:'Needs you',due:today,urgent:false,notes:'',logs:[]});
  const saved=await handleWorkspace(request('/api/workspace',{workspace,storageConsent:true,revision:null,identityScope}),env);
  assert.equal(saved.status,200);
  const enrolled=await handlePaymentReminders(request('/api/payment-reminders',{endpoint:'https://fcm.googleapis.com/fcm/send/synthetic-measurement',consent:true,revision:null,identityScope,councils:['newham'],categories:['cases']}),env);
  assert.equal(enrolled.status,200);
  const events=measure(env.VAULT_BUCKET), previousFetch=globalThis.fetch;let sends=0;
  globalThis.fetch=async()=>{
    sends++;
    assert.deepEqual(events.at(-1),{operation:'get',namespace:'payment-reminders'},'Fresh consent read must be the last storage operation before send.');
    return new Response(null,{status:201});
  };
  try {assert.equal((await dispatchPaymentReminders(user,env,'https://borough.test')).sent,1);} finally {globalThis.fetch=previousFetch;}
  assert.equal(sends,1);
  assert.equal(events.filter(event=>event.operation==='get'&&event.namespace==='payment-reminders').length,4,'Previous path read this record six times.');
  assert.equal(events.filter(event=>event.operation==='get').length,10);
  assert.equal(events.filter(event=>event.operation==='put').length,3);
});

test('linked moving plans validate their encrypted workspace twice and reject revocation both before disclosure and before reply',async()=>{
 for(const revokeAt of ['never','budget','provider']){
  const env=syntheticEnvironment(),workspace=freshState(false);
  const move=reviewMovingDetails(createMovingRecord({id:'11111111-1111-4111-8111-111111111111',fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'Synthetic old property',newAddress:'Synthetic new property',moveOutDate:'2026-12-01',moveInDate:'2026-12-02'}}));
  workspace.moves=[move];
  for(const update of movingCaseUpdates(move,workspace.accounts,COUNCILS,'2026-12-04'))workspace.accounts[update.councilId].cases.push(update.case);
  const saved=await handleWorkspace(request('/api/workspace',{workspace,storageConsent:true,revision:null,identityScope}),env);
  assert.equal(saved.status,200);const savedBody=await saved.json(),workspaceKey='workspace/'+identityScope;
  const events=measure(env.VAULT_BUCKET),originalGet=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET);let quotaReads=0,calls=0;
  env.VAULT_BUCKET.get=async(...args)=>{
   if(revokeAt==='budget'&&args[0].startsWith('planner-limit/')&&++quotaReads===2)env.VAULT_BUCKET.objects.delete(workspaceKey);
   return originalGet(...args);
  };
  const payload={council:'newham',task:'moving',goal:'Synthetic reviewed move',facts:{fullName:'Synthetic'},fields:[{id:'name',label:'Full name',type:'text'}],aiConsent:true,identityScope,profileRevision:null,moveContext:{moveId:move.id,revision:move.revision,side:'outgoing',council:'newham',workspaceRevision:savedBody.revision}};
  const response=await handlePlanner(new Request(request('/api/agent/plan',payload),{method:'POST'}),env,async()=>{
   calls++;assert.equal(events.filter(event=>event.namespace==='workspace'&&event.operation==='get').length,1);
   if(revokeAt==='provider')env.VAULT_BUCKET.objects.delete(workspaceKey);
   return Response.json({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify({mappings:[{fieldId:'name',factKey:'fullName'}],missing:[],reason:'Synthetic exact field.'})}]}]});
  });
  assert.equal(response.status,revokeAt==='never'?200:409);
  const result=await response.json();if(revokeAt!=='never'){assert.equal(result.code,'MOVING_CHANGED');assert.equal(result.mappings,undefined);}
  assert.equal(calls,revokeAt==='budget'?0:1);
  assert.equal(events.filter(event=>event.namespace==='workspace'&&event.operation==='get').length,revokeAt==='budget'?1:2);
  assert.equal(events.filter(event=>event.namespace==='vault'&&event.operation==='get').length,revokeAt==='budget'?1:2);
  if(revokeAt==='never')assert.equal(events.filter(event=>event.operation==='get').length,7);
  const stored=await readRecord(await context(user,env,configuredKey(env),'planner-limit'),()=>true);
  assert.equal(stored.record.count,revokeAt==='budget'?0:1);
 }
});
