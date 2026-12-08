import test from 'node:test';
import assert from 'node:assert/strict';
import { handleWorkspace, validWorkspace, validWorkspaceTransition } from '../worker/workspace.js';
import { isValidState, isValidStateTransition } from '../dist/model.js';
import { createWorkspaceStore } from '../dist/workspace-store.js';
import {createMovingRecord,reviewMovingDetails,recordMovingOutcome,movingCaseUpdates,updateMovingDetails} from '../dist/moving-model.js';
import {freshRefund,transitionRefund,refundCase} from '../dist/refund-model.js';

class WorkspaceBucket {
 objects=new Map();serial=0;
 async get(key){const item=this.objects.get(key);return item?{etag:item.etag,size:Buffer.byteLength(item.value),text:async()=>item.value}:null;}
 async put(key,value,{onlyIf}){const old=this.objects.get(key);if((onlyIf.etagDoesNotMatch==='*'&&old)||(onlyIf.etagMatches!==undefined&&old?.etag!==onlyIf.etagMatches))return null;const etag=`r${++this.serial}`;this.objects.set(key,{value,etag});return{etag};}
}
const environment=()=>({VAULT_BUCKET:new WorkspaceBucket(),VAULT_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64')});
const workspace=()=>({version:1,demo:false,council:'newham',accounts:Object.fromEntries(['newham','southwark'].map(council=>[council,{profile:{adults:1,tenure:'tenant',referenceReady:false,paperless:'Not requested'},cases:[],payments:[]}]))});
const issueCase=(id='case-one')=>({id,type:'reminder',title:'Synthetic notice',status:'Needs you',due:'2026-12-10',urgent:true,notes:'Synthetic only',logs:[],deadline:'2026-12-10',checkDate:'2026-12-06',hearingDate:'2026-12-15',dateKind:'notice',issue:{facts:{kind:'urgent-notice',intent:'inquiry',what:'Synthetic notice requires review.',outcome:'Explain the notice.',contactDate:'',deadline:'2026-12-10',checkDate:'2026-12-06',reference:'TEST-ONLY',confirmation:'no',followUp:false,evidence:['notice'],noticeStage:'summons',hearingDate:'2026-12-15'},draft:'Synthetic draft, not sent.'}});
function req(method='GET',body,user='synthetic-a',origin='https://borough.test'){
 const headers={...(user?{'oai-authenticated-user-id':user}:{}),...(method!=='GET'?{origin}:{}),...(body!==undefined?{'content-type':'application/json'}:{})};
 return new Request('https://borough.test/api/workspace',{method,headers,...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{})});
}
async function call(env,method='GET',body,user,origin){const response=await handleWorkspace(req(method,body,user,origin),env);return{status:response.status,...await response.json()};}
const put=(state,loaded)=>({workspace:state,storageConsent:true,identityScope:loaded.identityScope,revision:loaded.revision});

test('workspace fails closed without identity, encryption, consent or same origin',async()=>{
 const env=environment();
 for(const method of ['GET','PUT','DELETE'])assert.equal((await call(env,method,method==='GET'?undefined:{},null)).status,401);
 assert.equal((await call({})).status,503);
 const loaded=await call(env);
 assert.equal(loaded.storageConsent,false);assert.equal(loaded.workspace,null);
 assert.equal((await call(env,'PUT',{...put(workspace(),loaded),storageConsent:false})).status,400);
 assert.equal((await call(env,'PUT',put(workspace(),loaded),'synthetic-a','https://other.test')).status,403);
 assert.equal(env.VAULT_BUCKET.objects.size,0);
});

test('encrypted workspaces isolate residents and preserve urgent issue/household records',async()=>{
 const env=environment(),state=workspace();state.accounts.newham.cases.push(issueCase());
 state.accounts.newham.profile.registrationStatus='waiting-for-bill';
 state.accounts.newham.profile.household={version:1,members:['adult','student'],tenure:'tenant',reviewedSignature:'v1:tenant:adult,student'};
 const loaded=await call(env),saved=await call(env,'PUT',put(state,loaded));
 assert.equal(saved.status,200);assert.deepEqual((await call(env)).workspace,state);
 assert.equal((await call(env,'GET',undefined,'synthetic-b')).workspace,null);
 const entries=[...env.VAULT_BUCKET.objects];assert.equal(entries.length,1);assert.match(entries[0][0],/^workspace\/[a-f0-9]{64}$/);
 for(const secret of ['synthetic-a','Synthetic notice','TEST-ONLY','student'])assert(!entries[0][1].value.includes(secret));
 const switched=await call(env,'PUT',put(state,loaded),'synthetic-b');
 assert.equal(switched.status,409);assert.equal(switched.code,'IDENTITY_CHANGED');assert.equal(env.VAULT_BUCKET.objects.size,1);
});

test('strict workspace schemas reject hidden credentials, unknown fields and bad dates',()=>{
 const mutations=[s=>s.password='secret',s=>s.accounts.newham.profile.pin='0000',s=>s.accounts.other={},s=>s.accounts.newham.cases.push({...issueCase(),due:'2026-02-30'}),s=>s.accounts.newham.cases.push({...issueCase(),logs:[{date:'2026-12-01',text:'note',private:true}]}),s=>s.accounts.newham.cases.push(issueCase(),issueCase()),s=>s.accounts.newham.profile.household={version:1,members:['health-details'],tenure:'tenant',reviewedSignature:''}];
 for(const mutate of mutations){const state=workspace();mutate(state);assert.equal(validWorkspace(state),false);}
 assert(validWorkspace(workspace()));
});

test('concurrent updates and deletion tombstones prevent stale resurrection',async()=>{
 const env=environment(),loaded=await call(env),state=workspace();
 const results=await Promise.all([call(env,'PUT',put(state,loaded)),call(env,'PUT',put(state,loaded))]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const saved=await call(env),deleted=await call(env,'DELETE',{identityScope:saved.identityScope,revision:saved.revision});
 assert.equal(deleted.workspace,null);assert(deleted.revision);
 assert.equal((await call(env,'PUT',put(state,saved))).status,409);
 assert.equal((await call(env)).workspace,null);
});

test('large encrypted workspace round-trips above 64KB; requests above 256KB fail without writes',async()=>{
 const env=environment(),state=workspace();
 state.accounts.newham.cases=Array.from({length:24},(_,i)=>({...issueCase(`case-${i}`),notes:'Synthetic note. '.repeat(220)}));
 assert(Buffer.byteLength(JSON.stringify(state))>65536);
 const loaded=await call(env),saved=await call(env,'PUT',put(state,loaded));assert.equal(saved.status,200);
 assert.deepEqual((await call(env)).workspace,state);
 const before=env.VAULT_BUCKET.serial;
 const huge=' '.repeat(256*1024+1);assert.equal((await call(env,'PUT',huge)).status,413);assert.equal(env.VAULT_BUCKET.serial,before);
});

test('ciphertext moved between user namespaces cannot be decrypted for another resident',async()=>{
 const env=environment(),a=await call(env),b=await call(env,'GET',undefined,'synthetic-b');
 await call(env,'PUT',put(workspace(),a));
 env.VAULT_BUCKET.objects.set(`workspace/${b.identityScope}`,env.VAULT_BUCKET.objects.get(`workspace/${a.identityScope}`));
 assert.equal((await call(env,'GET',undefined,'synthetic-b')).status,500);
});

function clientHarness(){
 const env=environment(),events=[],requests=[];let user='synthetic-a';
 const store=createWorkspaceStore({onIdentityChange:event=>events.push(event),fetchImpl:async(path,options)=>{requests.push({method:options.method,body:options.body});return handleWorkspace(req(options.method,options.body,user),env);}});
 return{store,env,events,requests,setUser:value=>{user=value;}};
}

test('client requires load and consent, serialises snapshots and keeps revisions current',async()=>{
 const {store,requests}=clientHarness();
 await assert.rejects(store.save(workspace(),{storageConsent:true}),e=>e.code==='LOAD_REQUIRED');
 await store.load();await assert.rejects(store.save(workspace()),e=>e.code==='CONSENT_REQUIRED');
 const state=workspace();state.accounts.newham.cases.push(issueCase());
 const first=store.save(state,{storageConsent:true});state.accounts.newham.cases[0].title='Second snapshot';
 const second=store.save(state,{storageConsent:true});await first;await second;
 const writes=requests.filter(r=>r.method==='PUT').map(r=>JSON.parse(r.body));
 assert.equal(writes[0].workspace.accounts.newham.cases[0].title,'Synthetic notice');
 assert.equal(writes[1].workspace.accounts.newham.cases[0].title,'Second snapshot');assert.notEqual(writes[1].revision,writes[0].revision);
 assert.equal((await store.load()).workspace.accounts.newham.cases[0].title,'Second snapshot');
});

test('account change blocks queued old-user writes and clears client binding',async()=>{
 const {store,env,events,setUser,requests}=clientHarness();await store.load();setUser('synthetic-b');
 const results=await Promise.allSettled([store.save(workspace(),{storageConsent:true}),store.save(workspace(),{storageConsent:true})]);
 assert(results.every(result=>result.status==='rejected'&&result.reason.code==='IDENTITY_CHANGED'));
 assert.equal(requests.filter(r=>r.method==='PUT').length,1);assert.equal(env.VAULT_BUCKET.objects.size,0);assert.equal(store.identityScope,null);assert.equal(events[0].reason,'account-changed');
 assert.equal((await store.load()).workspace,null);
});

test('focus/re-auth load detects account change, and sign-out clears resident binding',async()=>{
 const {store,events,setUser}=clientHarness();const a=await store.load();await store.save(workspace(),{storageConsent:true});setUser('synthetic-b');
 await assert.rejects(store.load(),e=>e.code==='IDENTITY_CHANGED');assert.equal(store.ready,false);assert.equal(events[0].previousIdentityScope,a.identityScope);
 const b=await store.load();assert.notEqual(b.identityScope,a.identityScope);assert.equal(b.workspace,null);
 setUser(null);await assert.rejects(store.load(),e=>e.status===401);assert.equal(store.identityScope,null);assert.equal(events.at(-1).reason,'signed-out');
});

test('reset discards late responses and preview failure never invents a persisted identity',async()=>{
 let finish;const pending=new Promise(resolve=>{finish=resolve;});
 const store=createWorkspaceStore({fetchImpl:async()=>pending});const load=store.load();await Promise.resolve();store.reset();
 finish(new Response(JSON.stringify({available:true,workspace:null,revision:null,identityScope:'a'.repeat(64),storageConsent:false}),{status:200}));
 await assert.rejects(load,e=>e.code==='IDENTITY_CHANGED');assert.equal(store.identityScope,null);
 const preview=createWorkspaceStore({fetchImpl:async()=>new Response(JSON.stringify({available:false,error:'Synthetic preview only'}),{status:503})});
 await assert.rejects(preview.load(),e=>e.status===503);assert.equal(preview.ready,false);assert.equal(preview.identityScope,null);
});


test('focus recheck cannot silently adopt another tab revision and overwrite its changes',async()=>{
 const env=environment();
 const fetchImpl=async(path,options)=>handleWorkspace(req(options.method,options.body),env);
 const tabA=createWorkspaceStore({fetchImpl}),tabB=createWorkspaceStore({fetchImpl});
 await tabA.load();await tabA.save(workspace(),{storageConsent:true});await tabB.load();
 const originalRevision=tabA.revision,state=workspace();state.accounts.newham.cases.push(issueCase());
 await tabB.save(state,{storageConsent:true});
 await assert.rejects(tabA.load({recheck:true}),e=>e.status===409&&e.code==='WORKSPACE_CHANGED');
 assert.equal(tabA.revision,originalRevision);assert.equal(tabA.ready,false);
 await assert.rejects(tabA.save(workspace(),{storageConsent:true}),e=>e.code==='LOAD_REQUIRED');
 assert.deepEqual((await tabB.load()).workspace,state);
 assert.deepEqual((await tabA.load()).workspace,state);
});


test('server and browser accept the same supported workspace shapes and bounds',()=>{
 const state=workspace();state.accounts.newham.cases.push(issueCase());
 state.accounts.newham.profile.household={version:1,members:['adult','student'],tenure:'tenant',reviewedSignature:'v1:tenant:adult,student'};
 state.accounts.newham.payments.push({id:'payment-test',date:'2026-12-01',amount:12000,paid:false,year:'2026/27',note:'Synthetic'});
 assert(validWorkspace(state));assert(isValidState(state));
 for(const mutate of [s=>s.accounts.newham.cases[0].title='x'.repeat(121),s=>s.accounts.newham.cases[0].notes='x'.repeat(4001),s=>s.accounts.newham.cases[0].issue.draft='',s=>s.accounts.newham.cases[0].issue.facts.hearingDate=false,s=>s.accounts.newham.cases[0].issue.facts.noticeStage='other',s=>s.accounts.newham.cases[0].id='',s=>s.accounts.newham.payments[0].note='x'.repeat(121),s=>s.accounts.newham.payments[0].amount=1e9+1,s=>s.accounts.newham.payments.push({...s.accounts.newham.payments[0]})]) {
  const changed=structuredClone(state);mutate(changed);assert.equal(validWorkspace(changed),false);assert.equal(isValidState(changed),false);
 }
});

test('temporary read failure preserves identity and signals locked UI without destroying unsaved work',async()=>{
 const env=environment(),identityEvents=[],unavailable=[];let offline=false;
 const store=createWorkspaceStore({onIdentityChange:event=>identityEvents.push(event),onUnavailable:event=>unavailable.push(event),fetchImpl:async(path,options)=>offline?new Response('{}',{status:503}):handleWorkspace(req(options.method,options.body),env)});
 await store.load();const identity=store.identityScope,revision=store.revision;offline=true;
 await assert.rejects(store.load({recheck:true}),e=>e.status===503);
 assert.equal(store.identityScope,identity);assert.equal(store.revision,revision);assert.equal(store.ready,false);assert.equal(identityEvents.length,0);assert.equal(unavailable.length,1);
 await assert.rejects(store.save(workspace(),{storageConsent:true}),e=>e.code==='LOAD_REQUIRED');
 offline=false;await store.load({recheck:true});assert.equal(store.identityScope,identity);assert.equal(store.ready,true);
});

const movingFixture=(toCouncil='southwark')=>createMovingRecord({id:'10000000-0000-4000-8000-000000000001',fromCouncil:'newham',toCouncil,details:{oldAddress:'Synthetic old home',newAddress:'Synthetic new home',moveOutDate:'2026-12-01',moveInDate:'2026-12-02'}});
function placeMove(state,record){
 state.moves=[record];
 for(const update of movingCaseUpdates(record,state.accounts,{newham:{name:'Newham'},southwark:{name:'Southwark'}},'2026-12-04')){
  const list=state.accounts[update.councilId].cases,index=list.findIndex(item=>item.id===update.case.id);
  if(index<0)list.push(update.case);else list[index]=update.case;
 }
 return state;
}
const reportedMove=()=>recordMovingOutcome(reviewMovingDetails(movingFixture()),'outgoing',{id:'20000000-0000-4000-8000-000000000002',kind:'reported',recordedOn:'2026-12-03',reference:'SYNTHETIC-MOVE'},'2026-12-04');
const reviewedRefund=()=>transitionRefund(freshRefund('newham'),'review',{accountReference:'SYNTHETIC-REFUND',taxYear:'2026/2027',creditPence:12500,requestedPence:12500,sourceKind:'resident',sourceReference:'Synthetic credit review',sourceDate:'2026-12-01'},'2026-12-02');
const sentRefund=()=>transitionRefund(reviewedRefund(),'sent',{date:'2026-12-03'},'2026-12-04');
const refundWorkspace=(refund=sentRefund())=>{const state=workspace();state.accounts.newham.cases.push(refundCase(refund,null,'synthetic-refund','2026-12-04'));return state;};
const schemaParity=(state,expected)=>{assert.equal(isValidState(state),expected,'browser schema');assert.equal(validWorkspace(state),expected,'server schema');};
const transitionParity=(before,after,expected)=>{assert.equal(isValidStateTransition(before,after),expected,'browser transition');assert.equal(validWorkspaceTransition(before,after),expected,'server transition');};

test('moving/refund schemas preserve legacy records and linked within/between borough pairs',()=>{
 const legacy=workspace();schemaParity(legacy,true);transitionParity(legacy,{...legacy,moves:[]},true);
 for(const toCouncil of ['newham','southwark'])schemaParity(placeMove(workspace(),movingFixture(toCouncil)),true);
 schemaParity(refundWorkspace(),true);
 const state=placeMove(refundWorkspace(),movingFixture());schemaParity(state,true);assert.deepEqual(state.accounts.newham.payments,[]);
 const mutations=[s=>s.moves.push(structuredClone(s.moves[0])),s=>s.accounts.southwark.cases.splice(0,1),s=>s.accounts.newham.cases.push(s.accounts.southwark.cases.shift()),s=>s.moves[0].details.bankAccount='forbidden',s=>s.moves[0].details.password='forbidden',s=>s.accounts.newham.cases.find(c=>c.refund).refund.bankAccount='forbidden',s=>s.accounts.newham.cases.find(c=>c.refund).refund.councilId='southwark',s=>s.moves[0].legs.outgoing.entries.push(null),s=>s.moves=[null]];
 for(const mutate of mutations){const changed=structuredClone(state);mutate(changed);schemaParity(changed,false);}
 const orphan=workspace();orphan.accounts.newham.cases.push({...issueCase('move:10000000-0000-4000-8000-000000000001:outgoing')});schemaParity(orphan,false);
});

test('moving history cannot be rewritten, removed, or silently rebound to a different council',()=>{
 const before=placeMove(workspace(),reportedMove());
 const corrected=updateMovingDetails(before.moves[0],{...before.moves[0].details,newAddress:'Synthetic corrected home'});
 transitionParity(before,placeMove(structuredClone(before),corrected),true);
 assert.equal(corrected.reviewed,false);assert.equal(corrected.legs.outgoing.entries[0].details.newAddress,'Synthetic new home');
 for(const mutate of [s=>s.moves[0].legs.outgoing.entries[0].reference='REPLACED',s=>s.moves[0].legs.outgoing.entries=[],s=>{delete s.moves;for(const a of Object.values(s.accounts))a.cases=[];},s=>{s.moves[0].details.newAddress='Silent edit';}]){const changed=structuredClone(before);mutate(changed);transitionParity(before,changed,false);}
 const draft=placeMove(workspace(),movingFixture());transitionParity(draft,workspace(),true);
});

test('refund recorded requests and receipts survive ordinary updates; draft removal stays possible',()=>{
 const before=refundWorkspace();
 for(const mutate of [s=>s.accounts.newham.cases=[],s=>delete s.accounts.newham.cases[0].refund,s=>s.accounts.newham.cases[0].refund.sentOn='2026-12-02',s=>s.accounts.newham.cases[0].refund.accountReference='DIFFERENT']){const changed=structuredClone(before);mutate(changed);transitionParity(before,changed,false);}
 const received=transitionRefund(before.accounts.newham.cases[0].refund,'receive',{date:'2026-12-04',amountPence:12500},'2026-12-04');
 const after=refundWorkspace(received);transitionParity(before,after,true);
 const changed=structuredClone(after);changed.accounts.newham.cases[0].refund.receivedPence=12000;transitionParity(after,changed,false);
 transitionParity(refundWorkspace(reviewedRefund()),workspace(),true);
});

test('encrypted moving pair saves atomically, rejects half-pairs and stale or switched-identity writes',async()=>{
 const env=environment(),loaded=await call(env),state=placeMove(workspace(),movingFixture());
 const half=structuredClone(state);half.accounts.southwark.cases=[];
 assert.equal((await call(env,'PUT',put(half,loaded))).status,400);assert.equal(env.VAULT_BUCKET.objects.size,0);
 const saved=await call(env,'PUT',put(state,loaded));assert.equal(saved.status,200);assert.deepEqual(saved.workspace,state);
 assert.equal((await call(env,'PUT',put(state,loaded))).status,409);
 const switched=await call(env,'PUT',put(state,saved),'synthetic-b');assert.equal(switched.code,'IDENTITY_CHANGED');
 assert.equal((await call(env,'GET',undefined,'synthetic-b')).workspace,null);assert.deepEqual((await call(env)).workspace,state);
});

test('server rejects recorded-history rewriting without changing encrypted data, and explicit delete remains possible',async()=>{
 const env=environment(),loaded=await call(env),state=placeMove(refundWorkspace(),reportedMove());
 const draft=placeMove(refundWorkspace(),movingFixture());
 const initial=await call(env,'PUT',put(draft,loaded));assert.equal(initial.status,200);
 const reviewed=placeMove(structuredClone(draft),reviewMovingDetails(draft.moves[0]));
 const reviewSaved=await call(env,'PUT',put(reviewed,initial));assert.equal(reviewSaved.status,200);
 const saved=await call(env,'PUT',put(state,reviewSaved));assert.equal(saved.status,200);
 const serial=env.VAULT_BUCKET.serial;
 for(const mutate of [s=>s.moves[0].legs.outgoing.entries[0].note='Rewritten history',s=>s.accounts.newham.cases=s.accounts.newham.cases.filter(c=>!c.refund)]){const changed=structuredClone(state);mutate(changed);const rejected=await call(env,'PUT',put(changed,saved));assert.equal(rejected.status,409);assert.equal(rejected.code,'HISTORY_CHANGED');}
 assert.equal(env.VAULT_BUCKET.serial,serial);assert.deepEqual((await call(env)).workspace,state);
 const deleted=await call(env,'DELETE',{identityScope:saved.identityScope,revision:saved.revision});assert.equal(deleted.status,200);assert.equal((await call(env)).workspace,null);
});

test('new move cannot inject initial submitted history through ordinary workspace saving',async()=>{
 const env=environment(),loaded=await call(env),state=placeMove(workspace(),reportedMove());
 transitionParity(null,state,false);transitionParity(workspace(),state,false);
 const rejected=await call(env,'PUT',put(state,loaded));assert.equal(rejected.status,409);assert.equal(rejected.code,'HISTORY_CHANGED');assert.equal(env.VAULT_BUCKET.objects.size,0);
});

test('first moving save may be explicitly reviewed without inventing report history',async()=>{
 const env=environment(),loaded=await call(env),state=placeMove(workspace(),reviewMovingDetails(movingFixture()));
 schemaParity(state,true);transitionParity(null,state,true);
 const saved=await call(env,'PUT',put(state,loaded));assert.equal(saved.status,200);assert.equal(saved.workspace.moves[0].reviewed,true);
 assert.equal(saved.workspace.moves[0].legs.outgoing.entries.length,0);assert.equal(saved.workspace.moves[0].legs.incoming.entries.length,0);
 const incomplete=structuredClone(state);incomplete.moves[0].details.oldAddress='';schemaParity(incomplete,false);
});

test('recorded refund event log prefix cannot be removed or silently edited on client or server',async()=>{
 const state=refundWorkspace();state.accounts.newham.cases[0].logs=[{date:'2026-12-03',text:'Synthetic request sent by resident.'}];
 const env=environment(),loaded=await call(env),saved=await call(env,'PUT',put(state,loaded));assert.equal(saved.status,200);
 for(const mutate of [s=>s.accounts.newham.cases[0].logs=[],s=>s.accounts.newham.cases[0].logs[0].date='2026-12-02',s=>s.accounts.newham.cases[0].logs[0].text='Replaced event']){const changed=structuredClone(state);mutate(changed);transitionParity(state,changed,false);const result=await call(env,'PUT',put(changed,saved));assert.equal(result.code,'HISTORY_CHANGED');}
 const appended=structuredClone(state);appended.accounts.newham.cases[0].logs.push({date:'2026-12-04',text:'Synthetic follow-up note.'});transitionParity(state,appended,true);
 assert.equal((await call(env,'PUT',put(appended,saved))).status,200);
});
