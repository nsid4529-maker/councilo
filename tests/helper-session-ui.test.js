import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {movingHelperSeed,movingHelperCurrent,movingHelperTiming} from '../dist/moving-helper.js';
import {createMovingRecord,reviewMovingDetails} from '../dist/moving-model.js';
import {profileUpdates} from '../dist/profile-shortcuts.js';
const source=fs.readFileSync(new URL('../dist/move-agent-ui.js',import.meta.url),'utf8');
const segment=(start,end)=>source.slice(codeIndex(source,start),codeIndex(source,end));
const scopeA='a'.repeat(64),scopeB='b'.repeat(64);
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
function harness({scope=scopeA,session=()=>({identityScope:scopeA,profileRevision:null}),vault,moving=null,moveCheck,helper={version:'0.2.0',protocolVersion:2}}={}){
 let currentScope=scope,currentMove=moving?.record||null,workspaceRevision=moving?.workspaceRevision||null,panel,form;const nodes=new Map(),calls={requests:[],bridge:[],invalidated:0,closed:0,events:[],toasts:[]};
 const element=()=>({checked:false,disabled:false,textContent:'',value:'',replaceChildren(){this.cleared=true;},scrollIntoView(){}});
 const runtime=vm.createContext({profileUpdates,movingHelperCurrent,movingHelperTiming,structuredClone,getMovingRecord:()=>currentMove,getWorkspaceRevision:()=>workspaceRevision,fieldLabels:{firstName:'First name'},getIdentityScope:()=>currentScope,getProfile:()=>({tenure:'unknown'}),council:()=>({id:'newham',name:'Newham'}),document:{querySelector:selector=>selector==='#move-agent-panel'?panel:selector==='#move-agent-form'?form:nodes.get(selector)},window:{dispatchEvent:event=>calls.events.push(event.type)},Event,modal(){panel=element();form={elements:{firstName:element()},querySelector:selector=>nodes.get(selector)};for(const id of ['#move-agent-consent','#move-agent-start','#move-agent-edit','#move-agent-status','#move-agent-error','#move-ai-consent','#move-load-profile','#move-profile-result'])nodes.set(id,element());},renderGenericForm(){},renderForm(){},updateMissing(){},showError:message=>{nodes.get('#move-agent-error').textContent=message;},close:()=>calls.closed++,toast:message=>calls.toasts.push(message),onSessionInvalid:()=>calls.invalidated++,moveTiming:()=>({wait:false}),fetch:async(path,options)=>{calls.requests.push({path,options});return path==='/api/vault'?await vault():path==='/api/agent/move-context'?moveCheck?await moveCheck(options):json(JSON.parse(options.body)):json(await session());},bridge:async(_context,type,_reply,payload)=>{calls.bridge.push({type,payload});return type==='BOROUGH_EXTENSION_PING'?helper:{status:'opened'};}});
 vm.runInContext('let active=null;'+segment('  const present',"  document.querySelector('#dialog').addEventListener")+segment('  function invalidate(','  function installInstructions(')+segment('  function open(','  function input(')+segment('  async function loadProfile(','  function missingNotice(')+segment('  async function startHelper(','  document.addEventListener'),runtime);
 const context=moving?runtime.open(false,null,scope,{...movingHelperSeed(moving.record,'outgoing',moving.workspaceRevision),record:moving.record}):runtime.open(true);
 return {runtime,context,calls,setMove:value=>currentMove=value,setWorkspaceRevision:value=>workspaceRevision=value,setScope:value=>{currentScope=value;},get form(){return form;},get panel(){return panel;},nodes,start:()=>{nodes.get('#move-agent-consent').checked=true;return runtime.startHelper(context);}};
}

test('manual helper facts carry the opening scope and null profile revision only after compatible handshake',async()=>{
 const h=harness();h.context.facts={firstName:'Synthetic'};await h.start();const sent=h.calls.bridge.find(call=>call.type==='BOROUGH_AGENT_START');assert.equal(sent.payload.identityScope,scopeA);assert.equal(sent.payload.profileRevision,null);assert.equal(h.calls.requests.filter(call=>call.path==='/api/session').length,2);
});
test('changed cookie identity is rejected before any helper facts or profile values are copied',async()=>{
 const h=harness({session:()=>({identityScope:scopeB,profileRevision:null})});h.context.facts={firstName:'Synthetic A'};await h.start();assert.equal(h.calls.bridge.length,0);assert.equal(h.calls.invalidated,1);assert.equal(Object.keys(h.context.facts).length,0);
 const p=harness({vault:()=>json({identityScope:scopeB,revision:'rev-b',record:{consent:{storage:true,agentRead:true},accounts:{newham:{firstName:'Synthetic B'}}}})});await p.runtime.loadProfile(p.context,p.form,true);assert.equal(p.form.elements.firstName.value,'');assert.equal(p.calls.invalidated,1);
});
test('an old draft cannot open under a newly rebound workspace scope',()=>{
 const h=harness();h.setScope(scopeB);assert.equal(h.runtime.open(true,{task:'billing',goal:'Synthetic',message:'Old draft'},scopeA),false);assert.equal(h.calls.bridge.length,0);
});
test('missing or incompatible installed-helper version receives no task facts',async()=>{
 for(const helper of [{},{version:'0.1.0'},{version:'0.2.0'},{version:'0.2.0',protocolVersion:1}]){
  const h=harness({helper});h.context.facts={firstName:'Synthetic'};await h.start();assert.equal(h.calls.bridge.length,1);assert.equal(h.calls.bridge[0].type,'BOROUGH_EXTENSION_PING');assert.equal(h.calls.bridge[0].payload,null);assert.match(h.nodes.get('#move-agent-error').textContent,/Update the Councilo browser helper/);
 }
});
test('explicit one-task profile copy retains its source revision even when persistent agent permission is off',async()=>{
 const h=harness({session:()=>({identityScope:scopeA,profileRevision:'rev-a'}),vault:()=>json({identityScope:scopeA,revision:'rev-a',record:{consent:{storage:true,agentRead:false},accounts:{newham:{firstName:'Synthetic saved'}}}})});
 await h.runtime.loadProfile(h.context,h.form,true);assert.equal(h.form.elements.firstName.value,'Synthetic saved');assert.equal(h.context.profileRevision,'rev-a');h.context.facts={firstName:'Resident edited value'};await h.start();assert.equal(h.calls.bridge.at(-1).payload.profileRevision,'rev-a');
});
test('profile revocation or revision change clears copied facts and cannot silently downgrade to manual null',async()=>{
 const h=harness({session:()=>({identityScope:scopeA,profileRevision:'rev-new'})});h.context.profileRevision='rev-old';h.context.facts={firstName:'Synthetic saved'};await h.start();assert.equal(h.calls.bridge.length,0);assert.equal(Object.keys(h.context.facts).length,0);assert.equal(h.calls.closed,1);assert.equal(h.calls.invalidated,0);assert(h.calls.events.includes('borough-workspace-identity-invalidated'));await h.start();assert.equal(h.calls.bridge.length,0);
});
test('delayed profile response cannot copy A values after workspace or panel replacement',async()=>{
 let release,started;const waiting=new Promise(resolve=>{started=resolve;});const h=harness({vault:()=>{started();return new Promise(resolve=>{release=()=>resolve(json({identityScope:scopeA,revision:'rev-a',record:{consent:{storage:true,agentRead:true},accounts:{newham:{firstName:'Synthetic A'}}}}));});}});
 const loading=h.runtime.loadProfile(h.context,h.form,true);await waiting;const oldForm=h.form;h.setScope(scopeB);h.runtime.open(true);release();await loading;assert.equal(h.form.elements.firstName.value,'');assert.equal(oldForm.elements.firstName.value,'');assert.equal(h.calls.invalidated,0);
});
test('identity changing during the helper handshake blocks the subsequent facts payload',async()=>{
 let checks=0;const h=harness({session:()=>({identityScope:++checks===1?scopeA:scopeB,profileRevision:null})});await h.start();assert.deepEqual(h.calls.bridge.map(call=>call.type),['BOROUGH_EXTENSION_PING']);assert.equal(h.calls.invalidated,1);
});

const linkedRecord=()=>reviewMovingDetails(createMovingRecord({id:'11111111-1111-4111-8111-111111111111',fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'1 Synthetic Road',newAddress:'2 Example Road',moveOutDate:'2026-11-20',moveInDate:'2026-11-21'}}));
test('linked handoff requires new helper before facts and carries the captured saved-plan provenance',async()=>{
 for(const helper of [{version:'0.2.0',protocolVersion:2},{version:'0.3.0',protocolVersion:3}]){const h=harness({moving:{record:linkedRecord(),workspaceRevision:'rev-a'},helper});await h.start();const sent=h.calls.bridge.find(call=>call.type==='BOROUGH_AGENT_START');if(helper.protocolVersion===2){assert.equal(sent,undefined);assert.match(h.nodes.get('#move-agent-error').textContent,/Update/);}else{assert.equal(sent.payload.moveContext.moveId,h.context.moveSource.id);assert.equal(sent.payload.moveContext.workspaceRevision,'rev-a');assert.equal(h.calls.requests.filter(call=>call.path==='/api/agent/move-context').length,2);}}
});
test('changed local or remotely saved plan prevents linked facts leaving the app and cannot become manual',async()=>{
 for(const mode of ['local','revision','remote']){const h=harness({moving:{record:linkedRecord(),workspaceRevision:'rev-a'},helper:{version:'0.3.0',protocolVersion:3},moveCheck:()=>json({code:'MOVING_CHANGED'},409)});if(mode==='local'){const changed=linkedRecord();changed.details.oldAddress='Changed';h.setMove(changed);}if(mode==='revision')h.setWorkspaceRevision('rev-b');await h.start();assert.equal(h.calls.bridge.length,0);assert.equal(Object.keys(h.context.facts).length,0);assert.equal(h.calls.closed,1);await h.start();assert.equal(h.calls.bridge.length,0);}
});
test('an unrelated workspace change during linked handshake rejects the queued facts payload',async()=>{
 let count=0;const h=harness({moving:{record:linkedRecord(),workspaceRevision:'rev-a'},helper:{version:'0.3.0',protocolVersion:3},moveCheck:options=>++count===1?json(JSON.parse(options.body)):json({code:'MOVING_CHANGED'},409)});await h.start();assert.deepEqual(h.calls.bridge.map(call=>call.type),['BOROUGH_EXTENSION_PING']);assert.equal(h.calls.closed,1);
});

test('linked form locks copied answers while review/edit preserves editable manual additions and separate dates',()=>{
 let form;const button={addEventListener(){}};
 const panel={set innerHTML(html){this.html=html;const elements={};for(const match of html.matchAll(/<(input|select|textarea)\b[^>]*\bname="([^"]+)"/g))elements[match[2]]={tagName:match[1].toUpperCase(),value:'',readOnly:false,disabled:false,addEventListener(){}};form={elements,handlers:{},reportValidity:()=>true,addEventListener(type,fn){this.handlers[type]=fn;}};},querySelector:selector=>selector==='#move-agent-form'?form:button};
 const seed=movingHelperSeed(linkedRecord(),'outgoing','rev-a');seed.facts.fullName='Synthetic Whole Name';
 const context={...seed,council:{id:'newham',name:'Newham'},generic:false,edited:new Set(Object.keys(seed.facts)),lockedFacts:new Set(Object.keys(seed.facts))};
 const runtime=vm.createContext({context,billAutofill:null,document:{querySelector:()=>panel},escape:value=>String(value),today:()=> '2026-12-04',validDate:value=>/^\d{4}-\d{2}-\d{2}$/.test(value),updateMissing(){},loadProfile(){},installInstructions:()=>'',showError:message=>{throw new Error(message);},renderReview(){},FormData:class{constructor(value){this.form=value;}get(name){return this.form.elements[name]?.value||'';}}});
 vm.runInContext(segment('const fieldLabels','export function initMoveAgent')+segment('  function input(','  function complaintNotice(')+segment('  function movingReference(','  function renderGenericForm('),runtime);
 runtime.renderForm(context);assert.equal(form.elements.fullName.value,'Synthetic Whole Name');assert.equal(form.elements.fullName.readOnly,true);assert.equal(form.elements.direction.disabled,true);assert.equal(form.elements.firstName.readOnly,false);
 form.elements.firstName.value='Synthetic supplied given name';form.handlers.submit({preventDefault(){}});runtime.renderForm(context);assert.equal(form.elements.firstName.value,'Synthetic supplied given name');assert.equal(form.elements.firstName.readOnly,false);assert.equal(form.elements.fullName.readOnly,true);
 const within={...context,...movingHelperSeed({...linkedRecord(),toCouncil:'newham'},'outgoing','rev-a')};runtime.renderForm(within);assert.equal(form.elements.moveDate,undefined);assert.match(panel.html,/Actual move-out date/);assert.match(panel.html,/Actual move-in date/);
});

test('moving reference facts require helper0.4 while old compatible helpers receive no reference payload',async()=>{
 for(const linked of [false,true])for(const helper of [{version:'0.2.0',protocolVersion:2},{version:'0.3.0',protocolVersion:3},{version:'0.4.0',protocolVersion:4},{version:'0.5.0',protocolVersion:4}]){
  const h=harness({...(linked?{moving:{record:linkedRecord(),workspaceRevision:'rev-a'}}:{}),helper});h.context.task='moving';h.context.direction='out';h.context.facts.accountReference='SYNTHETIC-OLD';
  await h.start();const sent=h.calls.bridge.find(call=>call.type==='BOROUGH_AGENT_START');
  if(helper.protocolVersion<4){assert.equal(sent,undefined);assert.match(h.nodes.get('#move-agent-error').textContent,/Update/);}else assert.equal(sent.payload.facts.accountReference,'SYNTHETIC-OLD');
 }
});
test('saved-profile shortcut cannot insert an unconfirmed property account reference into a moving run',async()=>{
 const h=harness({vault:()=>json({identityScope:scopeA,revision:'rev-a',record:{consent:{storage:true,agentRead:false},accounts:{newham:{accountReference:'SYNTHETIC-WRONG-PROPERTY',firstName:'Synthetic'}}}})});
 h.runtime.fieldLabels.accountReference='Account';h.form.elements.accountReference={value:''};h.context.task='moving';
 await h.runtime.loadProfile(h.context,h.form,true);assert.equal(h.form.elements.accountReference.value,'');assert.equal(h.form.elements.firstName.value,'Synthetic');assert.match(h.nodes.get('#move-profile-result').textContent,/not copied here/);
 h.context.task='billing';await h.runtime.loadProfile(h.context,h.form,true);assert.equal(h.form.elements.accountReference.value,'SYNTHETIC-WRONG-PROPERTY');
});


test('a bill copied into helper is checked again before handoff and changed sources clear the task',async()=>{
 const h=harness();h.context.facts={firstName:'Synthetic'};h.context.billSourceChecks=[async()=>false];await h.start();assert.equal(h.calls.bridge.length,0);assert.equal(Object.keys(h.context.facts).length,0);assert.equal(h.calls.closed,1);assert.match(h.calls.toasts.at(-1),/source details/);
 const ready=harness();let checks=0;ready.context.billSourceChecks=[async()=>{checks++;return true;}];await ready.start();assert.equal(checks,2);assert(ready.calls.bridge.some(call=>call.type==='BOROUGH_AGENT_START'));
});
