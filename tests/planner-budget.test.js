import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {handlePlanner} from '../worker/planner.js';
import {context,configuredKey,readRecord,writeRecord} from '../worker/vault.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
const scope=user=>createHash('sha256').update(user).digest('hex');
const body=user=>({council:'newham',task:'moving',goal:'Synthetic form review',facts:{fullName:'Synthetic Person'},fields:[{id:'name',label:'Full name',type:'text'}],aiConsent:true,identityScope:scope(user),profileRevision:null});
const provider=()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify({mappings:[{fieldId:'name',factKey:'fullName'}],missing:[],reason:'Confirmed synthetic fact.'})}]}]});
async function call(env,{user='synthetic-a',fetchImpl=async()=>provider(),now=Date.parse('2026-12-04T12:00:00Z'),clock=null,payload=body(user)}={}){const response=await handlePlanner(new Request('https://borough.test/api/agent/plan',{method:'POST',headers:{'content-type':'application/json',origin:'https://borough.test','oai-authenticated-user-id':user},body:JSON.stringify(payload)}),env,fetchImpl,clock||(()=>now));return{status:response.status,data:await response.json(),retryAfter:response.headers.get('retry-after')};}
const budgetContext=(env,user='synthetic-a')=>context(user,env,configuredKey(env),'planner-limit');
const budget=async(env,user)=>readRecord(await budgetContext(env,user),()=>true);

test('planner budget fails closed without readable encrypted storage and does not expose configuration',async()=>{
 let calls=0;const fetchImpl=async()=>{calls++;return provider();};
 for(const env of [{OPENAI_API_KEY:'synthetic-secret'},{...syntheticEnvironment(),VAULT_ENCRYPTION_KEY:'broken'}]){const r=await call(env,{fetchImpl});assert.equal(r.status,503);assert(!JSON.stringify(r).includes('synthetic-secret'));}
 const env=syntheticEnvironment();env.VAULT_BUCKET.get=async()=>{throw new Error('Synthetic storage failure, private provider text');};const r=await call(env,{fetchImpl});assert.equal(r.status,503);assert.equal(r.data.code,'PLANNER_UNAVAILABLE');assert(!JSON.stringify(r).includes('private provider text'));assert.equal(calls,0);
});

test('one active plan per resident does not block another resident; attempts and release persist encrypted',async()=>{
 const env=syntheticEnvironment();let release,started;const ready=new Promise(resolve=>started=resolve);let calls=0;
 const pending=call(env,{fetchImpl:async()=>{calls++;started();return new Promise(resolve=>release=()=>resolve(provider()));}});await ready;
 const duplicate=await call(env);assert.equal(duplicate.status,429);assert.equal(duplicate.data.code,'PLANNER_LIMIT');assert(Number(duplicate.retryAfter)>0);
 assert.equal((await call(env,{user:'synthetic-b'})).status,200);release();assert.equal((await pending).status,200);assert.equal(calls,1);
 const a=await budget(env),b=await budget(env,'synthetic-b');assert.equal(a.record.count,1);assert.equal(a.record.lease,null);assert.equal(b.record.count,1);
 for(const stored of env.VAULT_BUCKET.objects.values()){assert(!stored.value.includes('Synthetic Person'));assert(!stored.value.includes('synthetic-a'));assert(!stored.value.includes(env.OPENAI_API_KEY));}
});

test('concurrent claims admit exactly one provider call',async()=>{
 const env=syntheticEnvironment();let calls=0;const fetchImpl=async()=>{calls++;return provider();};
 const results=await Promise.all([call(env,{fetchImpl}),call(env,{fetchImpl})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,429]);assert.equal(calls,1);assert.equal((await budget(env)).record.count,1);
});

test('five plans per minute and twenty per London day bound attempts with resident isolation',async()=>{
 const env=syntheticEnvironment(),base=Date.parse('2026-12-04T12:00:00Z');let calls=0;const fetchImpl=async()=>{calls++;return provider();};
 for(let i=0;i<5;i++)assert.equal((await call(env,{fetchImpl,now:base})).status,200);
 assert.equal((await call(env,{fetchImpl,now:base})).status,429);assert.equal(calls,5);
 for(let i=5;i<20;i++)assert.equal((await call(env,{fetchImpl,now:base+i*61000})).status,200);
 const denied=await call(env,{fetchImpl,now:base+21*61000});assert.equal(denied.status,429);assert.match(denied.data.error,/20 form plans/);assert.equal(calls,20);
 assert.equal((await call(env,{user:'synthetic-b',fetchImpl,now:base})).status,200);assert.equal(calls,21);
});

test('quota resets at London midnight including summer offset, while provider errors consume attempts',async()=>{
 const env=syntheticEnvironment(),ctx=await budgetContext(env),before=Date.parse('2026-06-01T22:59:59Z');
 await writeRecord(ctx,{day:'2026-06-01',count:20,windowStart:before-120000,windowCount:1,lease:null},null);
 assert.equal((await call(env,{now:before})).status,429);
 assert.equal((await call(env,{now:before+1000,fetchImpl:async()=>{throw new Error('Synthetic failure');}})).status,502);
 const stored=await budget(env);assert.equal(stored.record.day,'2026-06-02');assert.equal(stored.record.count,1);assert.equal(stored.record.lease,null);
});

test('failed release leaves only a bounded lease and never refunds a provider attempt',async()=>{
 const env=syntheticEnvironment(),put=env.VAULT_BUCKET.put.bind(env.VAULT_BUCKET),base=Date.parse('2026-12-04T12:00:00Z');let refuse=false;
 env.VAULT_BUCKET.put=async(...args)=>{if(refuse)throw new Error('Synthetic release outage');return put(...args);};
 assert.equal((await call(env,{now:base,fetchImpl:async()=>{refuse=true;return provider();}})).status,200);
 assert.equal((await budget(env)).record.count,1);assert.equal((await call(env,{now:base+1000})).status,429);
 refuse=false;assert.equal((await call(env,{now:base+61000})).status,200);assert.equal((await budget(env)).record.count,2);
});

test('an expired older call cannot release the newer request lease',async()=>{
 const env=syntheticEnvironment(),base=Date.parse('2026-12-04T12:00:00Z');let releaseA,releaseB,startA,startB;
 const aReady=new Promise(r=>startA=r),bReady=new Promise(r=>startB=r);
 const a=call(env,{now:base,fetchImpl:async()=>{startA();return new Promise(r=>releaseA=()=>r(provider()));}});await aReady;
 const b=call(env,{now:base+61000,fetchImpl:async()=>{startB();return new Promise(r=>releaseB=()=>r(provider()));}});await bReady;
 const newLease=(await budget(env)).record.lease.id;releaseA();assert.equal((await a).status,200);assert.equal((await budget(env)).record.lease.id,newLease);
 releaseB();assert.equal((await b).status,200);assert.equal((await budget(env)).record.lease,null);
});

test('delayed post-claim identity check cannot start provider after another request acquires its expired lease',async()=>{
 const env=syntheticEnvironment(),get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET),base=Date.parse('2026-12-04T12:00:00Z');let now=base,profileReads=0,unblock,waiting,releaseB,startB,callsA=0;
 const reached=new Promise(resolve=>waiting=resolve),bReady=new Promise(resolve=>startB=resolve);
 env.VAULT_BUCKET.get=async key=>{if(key.startsWith('vault/')&&++profileReads===1){waiting();await new Promise(resolve=>unblock=resolve);}return get(key);};
 const a=call(env,{clock:()=>now,fetchImpl:async()=>{callsA++;return provider();}});await reached;now=base+61000;
 const b=call(env,{clock:()=>now,fetchImpl:async()=>{startB();return new Promise(resolve=>releaseB=()=>resolve(provider()));}});await bReady;
 const bLease=(await budget(env)).record.lease.id;unblock();assert.equal((await a).status,429);assert.equal(callsA,0);assert.equal((await budget(env)).record.lease.id,bLease);
 releaseB();assert.equal((await b).status,200);assert.equal((await budget(env)).record.count,1,'Only B invoked the provider; expired A was refunded');
});

test('a near-expiry allowance cannot start provider work without time left for its full timeout',async()=>{
 const env=syntheticEnvironment(),get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET),base=Date.parse('2026-12-04T12:00:00Z');let now=base,profileReads=0,calls=0;
 env.VAULT_BUCKET.get=async key=>{if(key.startsWith('vault/')&&++profileReads===1)now=base+40000;return get(key);};
 const result=await call(env,{clock:()=>now,fetchImpl:async()=>{calls++;return provider();}});assert.equal(result.status,429);assert.equal(calls,0);assert.equal((await budget(env)).record.count,0,'No provider invocation means no consumed attempt');
});

test('profile consent changed during quota verification stops facts before the provider',async()=>{
 const env=syntheticEnvironment(),get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET);let revision='profile-one',budgetReads=0,calls=0;
 env.VAULT_BUCKET.get=async key=>{if(key.startsWith('vault/'))return{etag:revision,text:()=>{throw new Error('No saved facts read');}};if(key.startsWith('planner-limit/')&&++budgetReads===2)revision='profile-revoked';return get(key);};
 const result=await call(env,{payload:{...body('synthetic-a'),profileRevision:'profile-one'},fetchImpl:async()=>{calls++;return provider();}});assert.equal(result.status,409);assert.equal(result.data.code,'PROFILE_CHANGED');assert.equal(calls,0);
});

test('the final source-consent read cannot overrun the checked allowance and still start a provider call',async()=>{
 const env=syntheticEnvironment(),get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET),base=Date.parse('2026-12-04T12:00:00Z');let now=base,budgetReads=0,calls=0;
 // Trigger at the source read after lease verification, not an incidental read ordinal.
 env.VAULT_BUCKET.get=async key=>{if(key.startsWith('planner-limit/'))budgetReads++;if(key.startsWith('vault/')&&budgetReads===2)now=base+40000;return get(key);};
 const result=await call(env,{clock:()=>now,fetchImpl:async()=>{calls++;return provider();}});assert.equal(result.status,429);assert.equal(calls,0);
});

test('repeated already-stale source checks consume no quota; valid provider attempts still exhaust the same limit', async () => {
 const env=syntheticEnvironment();let calls=0;
 for(let i=0;i<7;i++){
  const stale=await call(env,{payload:{...body('synthetic-a'),profileRevision:'gone'},fetchImpl:async()=>{calls++;return provider();}});
  assert.equal(stale.status,409);assert.equal(stale.data.code,'PROFILE_CHANGED');
  const record=(await budget(env)).record;
  assert.equal(record.count,0);assert.equal(record.windowCount,0);assert.equal(record.lease,null);assert.deepEqual(record.reservations,[]);
 }
 assert.equal(calls,0);
 for(let i=0;i<5;i++)assert.equal((await call(env,{fetchImpl:async()=>{calls++;return provider();}})).status,200);
 assert.equal((await call(env)).status,429);assert.equal(calls,5);
});

for(const base of [Date.parse('2026-12-04T12:00:00Z'),Date.parse('2026-12-04T23:59:30Z')])
 test(`stale reservation cancellation retries CAS without refunding a newer valid request across rollover ${base}`,async()=>{
  const env=syntheticEnvironment(),get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET),put=env.VAULT_BUCKET.put.bind(env.VAULT_BUCKET);
  let refundReady,releaseRefund,startB,finishB,holdRefund=false,held=false,now=base,callsA=0;
  const refundWaiting=new Promise(resolve=>refundReady=resolve),bReady=new Promise(resolve=>startB=resolve);
  env.VAULT_BUCKET.get=async key=>{if(key.startsWith('vault/')&&!held)holdRefund=true;return get(key);};
  env.VAULT_BUCKET.put=async(...args)=>{
   if(args[0].startsWith('planner-limit/')&&holdRefund&&!held){held=true;refundReady();await new Promise(resolve=>releaseRefund=resolve);}
   return put(...args);
  };
  const a=call(env,{clock:()=>now,payload:{...body('synthetic-a'),profileRevision:'gone'},fetchImpl:async()=>{callsA++;return provider();}});
  await refundWaiting;now=base+61000;
  const b=call(env,{clock:()=>now,fetchImpl:async()=>{startB();return new Promise(resolve=>finishB=()=>resolve(provider()));}});
  await bReady;const before=(await budget(env)).record,bToken=before.lease.id;
  assert.equal(before.count,base===Date.parse('2026-12-04T12:00:00Z')?2:1);
  releaseRefund();assert.equal((await a).status,409);assert.equal(callsA,0);
  const after=(await budget(env)).record;
  assert.equal(after.count,1);assert.equal(after.windowCount,1);assert.equal(after.lease.id,bToken);
  assert.deepEqual(after.reservations.map(item=>item.id),[bToken]);
  finishB();assert.equal((await b).status,200);
  const complete=(await budget(env)).record;assert.equal(complete.count,1);assert.equal(complete.windowCount,1);assert.equal(complete.lease,null);assert.deepEqual(complete.reservations,[]);
 });

test('malformed, duplicate or inconsistent refund tokens fail closed; legacy budgets remain usable',async()=>{
 const base=Date.parse('2026-12-04T12:00:00Z'),token={id:'11111111-1111-4111-8111-111111111111',day:'2026-12-04',windowStart:base};
 for(const reservations of [[token,token],[{...token,extra:true}],[{...token,id:[]}],Array.from({length:26},()=>({...token})),[{...token,windowStart:'now'}]]){
  const env=syntheticEnvironment();await writeRecord(await budgetContext(env),{day:'2026-12-04',count:2,windowStart:base,windowCount:2,lease:null,reservations},null);
  let calls=0;const result=await call(env,{fetchImpl:async()=>{calls++;return provider();}});assert.equal(result.status,503);assert.equal(calls,0);
 }
 const env=syntheticEnvironment();await writeRecord(await budgetContext(env),{day:'2026-12-04',count:0,windowStart:base,windowCount:0,lease:null,reservations:[token]},null);
 assert.equal((await call(env)).status,503,'Token count must not exceed the charge it could refund');
 const legacy=syntheticEnvironment();await writeRecord(await budgetContext(legacy),{day:'2026-12-04',count:2,windowStart:base,windowCount:2,lease:null},null);
 assert.equal((await call(legacy)).status,200);assert.equal((await budget(legacy)).record.count,3);
});

test('refund storage outage retains conservative charge and bounded lease without provider disclosure',async()=>{
 const env=syntheticEnvironment(),get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET),put=env.VAULT_BUCKET.put.bind(env.VAULT_BUCKET);let fail=false,calls=0;
 env.VAULT_BUCKET.get=async key=>{if(key.startsWith('vault/'))fail=true;return get(key);};
 env.VAULT_BUCKET.put=async(...args)=>{if(fail)throw new Error('Synthetic private storage failure');return put(...args);};
 const stale=await call(env,{payload:{...body('synthetic-a'),profileRevision:'gone'},fetchImpl:async()=>{calls++;return provider();}});
 assert.equal(stale.status,409);assert.equal(calls,0);assert(!JSON.stringify(stale).includes('private storage'));
 const retained=(await budget(env)).record;assert.equal(retained.count,1);assert.equal(retained.windowCount,1);assert(retained.lease);assert.equal(retained.reservations.length,1);
 assert.equal((await call(env)).status,429,'Unavailable cancellation must not bypass the existing lease');
});

test('a revoked provider response is withheld but its actual provider charge is never refunded',async()=>{
 const env=syntheticEnvironment(),get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET);let revision='saved',calls=0;
 env.VAULT_BUCKET.get=async key=>key.startsWith('vault/')?{etag:revision}:get(key);
 const result=await call(env,{payload:{...body('synthetic-a'),profileRevision:'saved'},fetchImpl:async()=>{calls++;revision='revoked';return provider();}});
 assert.equal(result.status,409);assert.equal(result.data.code,'PROFILE_CHANGED');assert.equal(calls,1);
 const charged=(await budget(env)).record;assert.equal(charged.count,1);assert.equal(charged.windowCount,1);assert.equal(charged.lease,null);assert.deepEqual(charged.reservations,[]);
});

test('an already-stale request delayed in quota verification is refunded before any source or provider disclosure',async()=>{
 const env=syntheticEnvironment(),get=env.VAULT_BUCKET.get.bind(env.VAULT_BUCKET),base=Date.parse('2026-12-04T12:00:00Z');let now=base,quotaReads=0,sourceReads=0,calls=0;
 env.VAULT_BUCKET.get=async key=>{
  if(key.startsWith('vault/'))sourceReads++;
  if(key.startsWith('planner-limit/')&&++quotaReads===2)now=base+61000;
  return get(key);
 };
 const response=await call(env,{clock:()=>now,payload:{...body('synthetic-a'),profileRevision:'already-stale'},fetchImpl:()=>{calls++;throw new Error('Must not invoke');}});
 assert.equal(response.status,429);assert.equal(sourceReads,0);assert.equal(calls,0);
 const record=(await budget(env)).record;assert.equal(record.count,0);assert.equal(record.windowCount,0);assert.equal(record.lease,null);assert.deepEqual(record.reservations,[]);
});

test('a synchronous provider invocation failure consumes its attempt and cannot be refunded',async()=>{
 const env=syntheticEnvironment();let calls=0;
 const response=await call(env,{fetchImpl:()=>{calls++;throw new Error('Synthetic provider invocation failure');}});
 assert.equal(response.status,502);assert.equal(calls,1);
 const record=(await budget(env)).record;assert.equal(record.count,1);assert.equal(record.windowCount,1);assert.equal(record.lease,null);assert.deepEqual(record.reservations,[]);
});
