import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as policy from '../extension/policy.js';

function harness(){
 const jobs={},messages=[],tabs=new Map([[1,{id:1,url:policy.APP_ORIGIN}],[2,{id:2,url:policy.APP_ORIGIN}]]);let next=10,planReply=null;
 const events={},contexts=new Map([[1,{contextId:'11111111-1111-4111-8111-111111111111',council:'southwark',identityScope:'a'.repeat(64),profileRevision:null}],[2,{contextId:'22222222-2222-4222-8222-222222222222',council:'southwark',identityScope:'a'.repeat(64),profileRevision:null}]]);
 const noopEvent=name=>({addListener(fn){if(name)events[name]=fn;}});
 const chrome={runtime:{id:'synthetic-extension',onMessage:noopEvent()},alarms:{create:async()=>{},clear:async()=>{},onAlarm:noopEvent('alarm')},storage:{session:{setAccessLevel:async()=>{},get:async key=>key===null?structuredClone(jobs):{[key]:jobs[key]?structuredClone(jobs[key]):undefined},set:async values=>Object.assign(jobs,structuredClone(values)),remove:async key=>{delete jobs[key];}}},tabs:{onRemoved:noopEvent('removed'),onUpdated:noopEvent('updated'),create:async value=>{const tab={id:next++,...value};tabs.set(tab.id,tab);return tab;},get:async id=>tabs.get(id),update:async(id,value)=>{Object.assign(tabs.get(id),value);},remove:async id=>tabs.delete(id),sendMessage:async(id,message)=>{messages.push({id,message});if(message.type==='BOROUGH_CONTEXT_CHECK')return structuredClone(contexts.get(id));if(message.type==='BOROUGH_PLAN_REQUEST')return planReply();return{};}}};
 const source=readFileSync(new URL('../extension/background.js',import.meta.url),'utf8').replace(/^import\s[\s\S]*?;\s*/gm,'');
 const context={...policy,chrome,crypto,Map,Date,Promise};vm.createContext(context);vm.runInContext(source+'\nglobalThis.handleTest=handle;',context);
 const sender=(id,url=policy.APP_ORIGIN)=>({id:chrome.runtime.id,frameId:0,tab:{id},url});
 const payload={council:'southwark',direction:'out',facts:{firstName:'Synthetic'},confirmed:true,aiConsent:true,identityScope:'a'.repeat(64),profileRevision:null};
 return{jobs,messages,tabs,contexts,events,chrome,handle:(message,from)=>context.handleTest(['BOROUGH_AGENT_START','BOROUGH_MOVE_START'].includes(message.type)?{contextId:contexts.get(from.tab.id)?.contextId,...message}:message,from),sender,payload,setPlan:fn=>{planReply=fn;}};
}

test('workspace invalidation revokes only jobs belonging to that app tab',async()=>{
 const h=harness();await h.handle({type:'BOROUGH_AGENT_START',payload:h.payload},h.sender(1));await h.handle({type:'BOROUGH_AGENT_START',payload:h.payload},h.sender(2));
 assert.equal(Object.keys(h.jobs).length,2);
 const result=await h.handle({type:'BOROUGH_WORKSPACE_INVALIDATED'},h.sender(1));assert.equal(result.status,'stopped');
 assert.equal(h.jobs['move:10'],undefined);assert(h.jobs['move:11']);assert(h.messages.some(item=>item.id===10&&item.message.type==='BOROUGH_JOB_REVOKED'));
 const denied=await h.handle({type:'BOROUGH_WORKSPACE_INVALIDATED'},h.sender(2,policy.START_URLS.southwark));assert.equal(denied.status,'error');assert(h.jobs['move:11']);
});

test('pending AI plan cannot restore or return mappings after its workspace is invalidated',async()=>{
 const h=harness();await h.handle({type:'BOROUGH_AGENT_START',payload:h.payload},h.sender(1));
 let resolvePlan,started;const start=new Promise(resolve=>{started=resolve;});h.setPlan(()=>{started();return new Promise(resolve=>{resolvePlan=resolve;});});
 const plan=h.handle({type:'BOROUGH_JOB_PLAN',fields:[{id:'f0',label:'First name',type:'text'}]},h.sender(10,policy.START_URLS.southwark));
 await start;await h.handle({type:'BOROUGH_WORKSPACE_INVALIDATED'},h.sender(1));resolvePlan({status:'ready',mappings:[{fieldId:'f0',factKey:'firstName'}]});
 assert.equal((await plan).status,'unavailable');assert.equal(h.jobs['move:10'],undefined);
 const get=await h.handle({type:'BOROUGH_JOB_GET'},h.sender(10,policy.START_URLS.southwark));assert.equal(get.status,'unavailable');
});


test('same-origin app reload and expiry proactively clear stored jobs and notify council panels',async()=>{
 for(const event of ['reload','expiry']){const h=harness();await h.handle({type:'BOROUGH_AGENT_START',payload:h.payload},h.sender(1));
  if(event==='reload')h.events.updated(1,{status:'loading'});else h.events.alarm({name:'move:10'});
  await new Promise(resolve=>setImmediate(resolve));assert.equal(h.jobs['move:10'],undefined);assert(h.messages.some(item=>item.id===10&&item.message.type==='BOROUGH_JOB_REVOKED'));
 }
});

test('facts are refused after a changed bridge page, council, or closed originating tab',async()=>{
 for(const kind of ['page','council','closed']){const h=harness();await h.handle({type:'BOROUGH_AGENT_START',payload:h.payload},h.sender(1));
  if(kind==='page')h.contexts.get(1).contextId='33333333-3333-4333-8333-333333333333';else if(kind==='council')h.contexts.get(1).council='newham';else h.tabs.delete(1);
  const result=await h.handle({type:'BOROUGH_JOB_GET'},h.sender(10,policy.START_URLS.southwark));assert.equal(result.status,'unavailable');assert.equal(result.job,undefined);assert.equal(h.jobs['move:10'],undefined);
 }
});

test('a council change during AI planning prevents the stale mapping returning',async()=>{
 const h=harness();await h.handle({type:'BOROUGH_AGENT_START',payload:h.payload},h.sender(1));let release,started;const waiting=new Promise(resolve=>started=resolve);h.setPlan(()=>{started();return new Promise(resolve=>release=resolve);});
 const planning=h.handle({type:'BOROUGH_JOB_PLAN',fields:[{id:'f0',label:'First name',type:'text'}]},h.sender(10,policy.START_URLS.southwark));await waiting;h.contexts.get(1).council='newham';release({status:'ready',mappings:[{fieldId:'f0',factKey:'firstName'}]});
 const result=await planning;assert.equal(result.status,'unavailable');assert.equal(result.mappings,undefined);
});

test('start rejects an obsolete bridge nonce or mismatched selected council before opening a council tab',async()=>{
 const h=harness();assert.equal((await h.handle({type:'BOROUGH_AGENT_START',contextId:'33333333-3333-4333-8333-333333333333',payload:h.payload},h.sender(1))).status,'unavailable');
 h.contexts.get(1).council='newham';assert.equal((await h.handle({type:'BOROUGH_AGENT_START',payload:h.payload},h.sender(1))).status,'unavailable');assert.equal(Object.keys(h.jobs).length,0);assert.equal(h.tabs.size,2);
});


test('Stop during an asynchronous context handshake cannot return deleted job facts',async()=>{
 const h=harness();await h.handle({type:'BOROUGH_AGENT_START',payload:h.payload},h.sender(1));const send=h.chrome.tabs.sendMessage;let pause=true,release,started;const waiting=new Promise(resolve=>started=resolve);
 h.chrome.tabs.sendMessage=async(id,message)=>{if(pause&&message.type==='BOROUGH_CONTEXT_CHECK'){pause=false;started();await new Promise(resolve=>release=resolve);}return send(id,message);};
 const loading=h.handle({type:'BOROUGH_JOB_GET'},h.sender(10,policy.START_URLS.southwark));await waiting;assert.equal((await h.handle({type:'BOROUGH_JOB_STOP'},h.sender(10,policy.START_URLS.southwark))).status,'stopped');release();
 const result=await loading;assert.equal(result.status,'unavailable');assert.equal(result.job,undefined);
});

function bridgeHarness(){
 const windowEvents={},documentEvents={},messages=[],posted=[],select={value:'southwark'},session={authenticated:true,identityScope:'a'.repeat(64),profileRevision:null};let listener,serial=0;
 const chrome={runtime:{id:'synthetic-extension',onMessage:{addListener(fn){listener=fn;}},sendMessage:async message=>{messages.push(message);return {status:'opened'};}}};
 const window={addEventListener(type,fn){windowEvents[type]=fn;},postMessage(message){posted.push(message);}};window.top=window;
 const document={addEventListener(type,fn){documentEvents[type]=fn;},querySelector:()=>select};
 const runtime=vm.createContext({window,document,location:{origin:policy.APP_ORIGIN},chrome,crypto:{randomUUID:()=>`${String(++serial).padStart(8,'0')}-1111-4111-8111-111111111111`},AbortController,setTimeout,clearTimeout,fetch:async path=>{if(path==='/api/session')return {ok:true,json:async()=>({...session})};throw new Error('Unexpected planner request');}});
 vm.runInContext(readFileSync(new URL('../extension/bridge.js',import.meta.url),'utf8'),runtime);
 const check=(profileRevision=null)=>new Promise(resolve=>listener({type:'BOROUGH_CONTEXT_CHECK',identityScope:'a'.repeat(64),profileRevision},{id:chrome.runtime.id},resolve));
 return {windowEvents,documentEvents,messages,posted,select,session,runtime,chrome,listener:()=>listener,check,window};
}

test('bridge renews its context and revokes helper facts for council, consent and secure-detail intents',async()=>{
 const h=bridgeHarness();const triggers=[()=>h.documentEvents.change({target:{id:'council-select'}}),()=>h.documentEvents.change({target:{matches:()=>true}}),()=>h.documentEvents.click({target:{closest:()=>({id:'vault-revoke'})}}),()=>h.documentEvents.submit({target:{id:'vault-form'}}),()=>h.windowEvents['borough-workspace-identity-invalidated'](),()=>h.windowEvents.pagehide()];
 for(const trigger of triggers){const before=(await h.check()).contextId;trigger();assert.notEqual((await h.check()).contextId,before);assert.equal(h.messages.at(-1).type,'BOROUGH_WORKSPACE_INVALIDATED');}
 assert.equal((await h.check()).council,'southwark');
});

test('bridge rejects old planner contexts without sending facts and aborts pending AI on revocation',async()=>{
 const h=bridgeHarness();let response;h.listener()({type:'BOROUGH_PLAN_REQUEST',contextId:'old',body:{council:'southwark',identityScope:'a'.repeat(64),profileRevision:null}},{id:h.chrome.runtime.id},value=>response=value);assert.equal(response.status,'unavailable');
 let signal,release,started;const waiting=new Promise(resolve=>started=resolve);h.runtime.fetch=async(_path,options)=>{if(_path==='/api/session')return {ok:true,json:async()=>({...h.session})};signal=options.signal;started();return new Promise(resolve=>release=()=>resolve({ok:true,json:async()=>({mappings:[{fieldId:'f0',factKey:'firstName'}]})}));};
 const contextId=(await h.check()).contextId;const completed=new Promise(resolve=>h.listener()({type:'BOROUGH_PLAN_REQUEST',contextId,body:{council:'southwark',identityScope:'a'.repeat(64),profileRevision:null}},{id:h.chrome.runtime.id},resolve));await waiting;h.windowEvents['borough-workspace-identity-invalidated']();assert.equal(signal.aborted,true);release();assert.equal((await completed).status,'unavailable');
});

test('bridge does not announce an old opened run after its context changed',async()=>{
 const h=bridgeHarness();let release,started;const waiting=new Promise(resolve=>started=resolve);h.chrome.runtime.sendMessage=async message=>{if(message.type==='BOROUGH_AGENT_START'){started();return new Promise(resolve=>release=()=>resolve({status:'opened'}));}return{};};
 const opening=h.windowEvents.message({source:h.window,origin:policy.APP_ORIGIN,data:{type:'BOROUGH_AGENT_START',requestId:'synthetic-start',payload:{}}});await waiting;h.documentEvents.submit({target:{id:'vault-form'}});release();await opening;assert.equal(h.posted.at(-1).status,'stopped');
});

for(const mode of ['pending-plan-stop','stop-cleanup-error','deterministic-fill-revoked'])test(`council session guard: ${mode}`,async()=>{
 const nodes=new Map();const node=()=>({hidden:false,textContent:'',addEventListener(name,handler){this[name]=handler;},replaceChildren(){this.children=[];},append(child){(this.children||=[]).push(child);}});
 for(const id of ['status','report','start','plan','fill','stop'])nodes.set(id,node());
 const field={tagName:'INPUT',type:'text',labels:[{textContent:'First name'}],value:'',autocomplete:'',disabled:false,readOnly:false,required:false,isConnected:true,getClientRects:()=>[{}],getAttribute:()=>null,matches:()=>false,checkValidity:()=>true};
 const host={style:{},setAttribute(){},attachShadow:()=>({set innerHTML(_value){},getElementById:id=>nodes.get(id)})};
 const document={createElement:tag=>tag==='div'?host:node(),documentElement:{append(){}},querySelectorAll:selector=>selector==='input:not([type="hidden"]),textarea,select'?[field]:[]};
 const job={payload:{council:'southwark',direction:'out',facts:{firstName:'Synthetic'},confirmed:true,aiConsent:true,identityScope:'a'.repeat(64),profileRevision:null},expiresAt:Date.now()+60000,steps:0};
 let release,started,stops=0,denied=false,gets=0;const waiting=new Promise(resolve=>started=resolve);
 const chrome={runtime:{id:'synthetic-extension',onMessage:{addListener(){}},sendMessage:async message=>{if(message.type==='BOROUGH_JOB_GET'){gets++;return denied?{status:'unavailable',code:'PROFILE_CHANGED',message:'Saved profile changed. Review again.'}:{status:'ready',job};}if(message.type==='BOROUGH_JOB_PLAN'){started();return new Promise(resolve=>release=resolve);}if(message.type==='BOROUGH_JOB_STOP'){stops++;return{status:mode==='stop-cleanup-error'?'error':'stopped'};}}}};
 const window={};window.top=window;
 const source=readFileSync(new URL('../extension/council.js',import.meta.url),'utf8').replace("await import(chrome.runtime.getURL('policy.js'))",'testPolicy');
 const runtime=vm.createContext({window,chrome,document,location:{href:policy.START_URLS.southwark,hostname:'coa.myforms.southwark.gov.uk'},testPolicy:policy,getComputedStyle:()=>({visibility:'visible',display:'block'}),setTimeout:()=>0,Map,Date});
 await vm.runInContext(source,runtime);await nodes.get('start').click({isTrusted:true});
 if(mode==='deterministic-fill-revoked'){denied=true;await nodes.get('fill').click({isTrusted:true});assert.equal(gets,3);assert.equal(nodes.get('fill').hidden,true);assert.equal(field.value,'');assert.match(nodes.get('status').textContent,/profile changed/);return;}
 const planning=nodes.get('plan').click({isTrusted:true});await waiting;await nodes.get('stop').click({isTrusted:true});assert.equal(stops,1);assert.equal(nodes.get('fill').hidden,true);assert.equal(nodes.get('plan').hidden,true);
 release({status:'ready',mappings:[{fieldId:'f0',factKey:'firstName'}]});await planning;assert.equal(nodes.get('fill').hidden,true);assert.match(nodes.get('status').textContent,/^Stopped/);if(mode==='stop-cleanup-error')assert.match(nodes.get('status').textContent,/cleanup could not be confirmed/);assert.equal(field.value,'');
});


test('bridge catches a genuine cross-tab identity or saved-profile revision change without sending resident facts',async()=>{
 const h=bridgeHarness();assert((await h.check()).contextId);h.session.identityScope='b'.repeat(64);const changed=await h.check();assert.equal(changed.status,'unavailable');assert.equal(changed.code,'IDENTITY_CHANGED');
 const p=bridgeHarness();p.session.profileRevision='profile-v1';assert((await p.check('profile-v1')).contextId);p.session.profileRevision='profile-v2';const revoked=await p.check('profile-v1');assert.equal(revoked.status,'unavailable');assert.equal(revoked.code,'PROFILE_CHANGED');
 const manual=bridgeHarness();manual.session.profileRevision='existing-unused-profile';assert((await manual.check(null)).contextId);
});

test('bridge rechecks current authenticated identity after a pending AI response before releasing mappings',async()=>{
 const h=bridgeHarness(),contextId=(await h.check()).contextId;let release,started;const waiting=new Promise(resolve=>started=resolve);
 h.runtime.fetch=async path=>{if(path==='/api/session')return {ok:true,json:async()=>({...h.session})};started();return new Promise(resolve=>release=()=>resolve({ok:true,json:async()=>({mappings:[{fieldId:'f0',factKey:'firstName'}],identityScope:'a'.repeat(64),profileRevision:null})}));};
 const completed=new Promise(resolve=>h.listener()({type:'BOROUGH_PLAN_REQUEST',contextId,body:{council:'southwark',identityScope:'a'.repeat(64),profileRevision:null}},{id:h.chrome.runtime.id},resolve));await waiting;h.session.identityScope='b'.repeat(64);release();const answer=await completed;assert.equal(answer.status,'unavailable');assert.equal(answer.mappings,undefined);
});

const moveBinding=()=>({moveId:'11111111-1111-4111-8111-111111111111',revision:1,side:'outgoing',council:'southwark',workspaceRevision:'synthetic-revision'});
test('linked helper requires matching provenance before opening and stops when saved workspace changes',async()=>{
 const h=harness();h.payload.moveContext=moveBinding();
 assert.equal((await h.handle({type:'BOROUGH_AGENT_START',payload:h.payload},h.sender(1))).status,'unavailable');assert.equal(h.tabs.size,2);
 h.contexts.get(1).moveContext=moveBinding();assert.equal((await h.handle({type:'BOROUGH_AGENT_START',payload:h.payload},h.sender(1))).status,'opened');
 h.contexts.get(1).moveContext.workspaceRevision='new-revision';const result=await h.handle({type:'BOROUGH_JOB_GET'},h.sender(10,policy.START_URLS.southwark));assert.equal(result.status,'unavailable');assert.equal(result.job,undefined);assert.equal(h.jobs['move:10'],undefined);
});
test('linked provenance reaches AI requests and changes during planning discard the pending result',async()=>{
 const h=harness();h.payload.moveContext=moveBinding();h.contexts.get(1).moveContext=moveBinding();await h.handle({type:'BOROUGH_AGENT_START',payload:h.payload},h.sender(1));let release,started;const waiting=new Promise(resolve=>started=resolve);h.setPlan(()=>{started();return new Promise(resolve=>release=resolve);});
 const planning=h.handle({type:'BOROUGH_JOB_PLAN',fields:[{id:'f0',label:'First name',type:'text'}]},h.sender(10,policy.START_URLS.southwark));await waiting;assert.deepEqual(h.messages.find(item=>item.message.type==='BOROUGH_PLAN_REQUEST').message.body.moveContext,moveBinding());h.contexts.get(1).moveContext.revision=2;release({status:'ready',mappings:[{fieldId:'f0',factKey:'firstName'}]});assert.equal((await planning).status,'unavailable');assert.equal(h.jobs['move:10'],undefined);
});
test('bridge checks saved move using a no-facts POST and refuses changed or unavailable results',async()=>{
 for(const mode of ['valid','changed','unavailable']){const h=bridgeHarness(),requests=[];h.runtime.fetch=async(path,options)=>{requests.push({path,options});if(path==='/api/session')return {ok:true,json:async()=>({...h.session})};assert.equal(path,'/api/agent/move-context');const value=JSON.parse(options.body);return mode==='valid'?{ok:true,json:async()=>value}:{ok:false,status:mode==='changed'?409:503,json:async()=>({code:mode==='changed'?'MOVING_CHANGED':undefined})};};
 const result=await new Promise(resolve=>h.listener()({type:'BOROUGH_CONTEXT_CHECK',identityScope:'a'.repeat(64),profileRevision:null,moveContext:moveBinding()},{id:h.chrome.runtime.id},resolve));const post=requests.find(item=>item.path==='/api/agent/move-context');assert.equal(post.options.method,'POST');assert.deepEqual(Object.keys(JSON.parse(post.options.body)).sort(),['identityScope','moveContext']);assert(!post.options.body.includes('facts'));
 if(mode==='valid')assert.deepEqual(JSON.parse(JSON.stringify(result.moveContext)),moveBinding());else{assert.equal(result.status,'unavailable');assert.equal(result.code,mode==='changed'?'MOVING_CHANGED':'SESSION_UNAVAILABLE');assert.equal(h.messages.at(-1).type,'BOROUGH_WORKSPACE_INVALIDATED');}
 }
});
test('editing an unsaved moving questionnaire revokes an earlier helper run immediately',async()=>{
 const h=bridgeHarness(),before=(await h.check()).contextId;h.documentEvents.input({target:{closest:selector=>selector==='#moving-details'?{}:null}});assert.notEqual((await h.check()).contextId,before);assert.equal(h.messages.at(-1).type,'BOROUGH_WORKSPACE_INVALIDATED');
});
