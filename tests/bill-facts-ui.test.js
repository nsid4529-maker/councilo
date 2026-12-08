import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createBillSources,initBillFactsReview} from '../dist/bill-facts-ui.js';
const scope='a'.repeat(64),id='11111111-1111-4111-8111-111111111111';
const facts=()=>({version:1,reviewed:true,printedNames:[{name:'Synthetic Alex',kind:'individual'},{name:'Synthetic Morgan and Riley',kind:'joint-or-unclear'}],propertyAddress:'Flat 2\nSynthetic House',propertyPostcode:'E1 1AA',correspondenceAddress:'Synthetic postal office',correspondencePostcode:'SE1 1AA'});
const source=()=>({identityScope:scope,revision:'r1',indexRevision:'i1',record:{id,council:'newham',metadata:{documentType:'bill',accountReference:'SYNTHETIC',taxYear:'2026/2027',noticeDate:'2026-12-01',deadline:'',hearingDate:'',totalPence:12300},reviewedAt:'2026-12-04T12:00:00.000Z',pages:[{png:'synthetic-test-page'}]}});
function harness({request,reload}={}){
 const nodes=new Map(),calls=[],saved=[];let live=true;
 const node=key=>{if(!nodes.has(key))nodes.set(key,{value:key.includes('data-facts-kind')?'joint-or-unclear':'',checked:false,disabled:false,textContent:'',innerHTML:'',handlers:{},addEventListener(k,fn){this.handlers[k]=fn;},removeEventListener(){},matches(){return false;}});return nodes.get(key);};
 const host={isConnected:true,innerHTML:'',handlers:{},querySelector:node,querySelectorAll:()=>[...nodes.values()],addEventListener(k,fn){this.handlers[k]=fn;},removeEventListener(){}};
 const initial=source();const editor=initBillFactsReview({host,source:initial,current:()=>live,reload:async()=>reload?reload():initial,request:async(path,options)=>{calls.push({path,body:JSON.parse(options.body)});return request?request(path,options):{...initial,revision:'r2',record:{...initial.record,billFacts:JSON.parse(options.body).billFacts,billFactsReviewedAt:'2026-12-04T13:00:00.000Z'}};},onSaved:value=>saved.push(value)});
 return {host,node,calls,saved,editor,setLive:value=>live=value,async click(key){await node(key).handlers.click();}};
}
test('actual bill facts review requires independent accuracy/storage choices and changes neither original evidence nor form',async()=>{
 const h=harness();h.node('[data-facts-name="0"]').value='Synthetic Alex';h.node('[data-facts-kind="0"]').value='individual';h.node('[data-facts-field="propertyAddress"]').value='Flat 2\nSynthetic House';
 await h.click('[data-facts-save]');assert.equal(h.calls.length,0);h.node('[data-facts-reviewed]').checked=true;await h.click('[data-facts-save]');assert.equal(h.calls.length,0);
 h.node('[data-facts-storage]').checked=true;await h.click('[data-facts-save]');assert.equal(h.saved.length,1);assert.equal(h.calls[0].body.billFacts.propertyAddress,'Flat 2\nSynthetic House');assert.deepEqual(Object.keys(h.calls[0].body).sort(),['billFacts','identityScope','indexRevision','revision','storageConsent']);assert.match(h.node('[data-facts-status]').textContent,/nothing has been submitted/);
 h.host.handlers.input({target:{matches:()=>false}});assert.equal(h.node('[data-facts-reviewed]').checked,false);
});
test('AI field copying is separately consented, blank-only and retains ambiguous names with missing fields unknown',async()=>{
 const {version,reviewed,...billFacts}=facts();const response={identityScope:scope,reviewRequired:true,proposals:source().record.metadata,billFacts,billFactsConfidence:{printedNames:'uncertain',propertyAddress:'clear',propertyPostcode:'clear',correspondenceAddress:'uncertain',correspondencePostcode:'clear'}};
 const h=harness({request:async()=>response});h.node('[data-facts-field="propertyAddress"]').value='Existing synthetic property';h.node('[data-facts-reviewed]').checked=true;
 await h.click('[data-facts-extract]');assert.equal(h.calls.length,0);h.node('[data-facts-ai-consent]').checked=true;await h.click('[data-facts-extract]');assert.equal(h.calls[0].body.billFactsConsent,true);assert.equal(h.node('[data-facts-field="propertyAddress"]').value,'Existing synthetic property');assert.equal(h.node('[data-facts-kind="1"]').value,'joint-or-unclear');assert.equal(h.node('[data-facts-reviewed]').checked,false);assert.equal(h.saved.length,0);assert.match(h.node('[data-facts-confidence]').innerHTML,/uncertain/);
});
test('changed source, wrong account/year and closed identity prevent extraction handoff or late saving UI',async()=>{
 const changed=harness({reload:async()=>({...source(),revision:'r2'})});changed.node('[data-facts-ai-consent]').checked=true;await changed.click('[data-facts-extract]');assert.equal(changed.calls.length,0);assert.match(changed.node('[data-facts-status]').textContent,/changed/);
 const wrong=harness({request:async()=>({reviewRequired:true,proposals:{...source().record.metadata,accountReference:'OTHER'}})});wrong.node('[data-facts-ai-consent]').checked=true;await wrong.click('[data-facts-extract]');assert.match(wrong.node('[data-facts-status]').textContent,/does not match/);
 let release;const late=harness({request:()=>new Promise(resolve=>release=resolve)});late.node('[data-facts-reviewed]').checked=true;late.node('[data-facts-storage]').checked=true;const waiting=late.click('[data-facts-save]');late.setLive(false);release({...source(),record:{...source().record,billFacts:facts()}});await waiting;assert.equal(late.saved.length,0);
});
test('bill source service filters the active council and ready bills and never uses email as identity',async()=>{
 const original=globalThis.fetch;let invalidated=0;
 try{globalThis.fetch=async()=>Response.json({identityScope:scope,revision:'i1',documents:[{id,council:'newham',status:'ready',metadata:source().record.metadata},{id,council:'southwark',status:'ready',metadata:source().record.metadata},{id,council:'newham',status:'pending',metadata:source().record.metadata}]});const service=createBillSources({getIdentityScope:()=>scope,onSessionInvalid:()=>invalidated++});assert.equal((await service.listReviewedBills({councilId:'newham',identityScope:scope})).documents.length,1);await assert.rejects(service.listReviewedBills({councilId:'newham',identityScope:'resident@example.test'}));assert.equal(invalidated,0);}finally{globalThis.fetch=original;}
});
test('a delayed old identity response never clears the new resident; current identity mismatch does invalidate',async()=>{
 const original=globalThis.fetch;let current=scope,release,invalidated=0;const service=createBillSources({getIdentityScope:()=>current,onSessionInvalid:()=>invalidated++});
 try{globalThis.fetch=()=>new Promise(resolve=>release=resolve);const pending=service.listReviewedBills({councilId:'newham',identityScope:scope});current='b'.repeat(64);release(Response.json({identityScope:scope,documents:[]}));await assert.rejects(pending,/previous/);assert.equal(invalidated,0);
 globalThis.fetch=async()=>Response.json({identityScope:scope,documents:[]});await assert.rejects(service.listReviewedBills({councilId:'newham',identityScope:current}),/changed/);assert.equal(invalidated,1);
 }finally{globalThis.fetch=original;}
});
test('saved profile reuse is an explicit per-council read with a contact-only projection',async()=>{
 const original=globalThis.fetch;try{globalThis.fetch=async()=>Response.json({identityScope:scope,revision:'v1',record:{consent:{storage:true,agentRead:false},accounts:{newham:{fullName:'Synthetic Alex',email:'alex@example.test',mobilePhone:'02000000000',dateOfBirth:'1990-01-01',accountReference:'SYNTHETIC'},southwark:{fullName:'Other synthetic person'}}}});const service=createBillSources({getIdentityScope:()=>scope}),value=await service.getSavedContactDetails({councilId:'newham',identityScope:scope});assert.deepEqual(value.fields,{fullName:'Synthetic Alex',email:'alex@example.test',mobilePhone:'02000000000'});assert.equal(value.fields.dateOfBirth,undefined);}finally{globalThis.fetch=original;}
});
test('bill save acknowledgement must preserve every original evidence field and provide a new reviewed timestamp',async()=>{
 for(const change of [record=>({...record,metadata:{...record.metadata,taxYear:'2025/2026'}}),record=>({...record,pages:[]}),record=>({...record,billFactsReviewedAt:'invalid'}),record=>({...record,caseId:'other-case'})]){
  const h=harness({request:async(_path,options)=>{const body=JSON.parse(options.body);return {...source(),revision:'r2',record:change({...source().record,billFacts:body.billFacts,billFactsReviewedAt:'2026-12-04T13:00:00.000Z'})};}});h.node('[data-facts-reviewed]').checked=true;h.node('[data-facts-storage]').checked=true;await h.click('[data-facts-save]');assert.equal(h.saved.length,0);assert.match(h.node('[data-facts-status]').textContent,/not confirmed/);
 }
});
test('logout and sign-in to the same account invalidates old successes and old 401 responses without clearing the new session',async()=>{
 const original=globalThis.fetch;let epoch=1,release,invalidated=0;const service=createBillSources({getIdentityScope:()=>scope,getSessionEpoch:()=>epoch,onSessionInvalid:()=>invalidated++});
 try{for(const status of [200,401]){globalThis.fetch=()=>new Promise(resolve=>release=resolve);const pending=service.listReviewedBills({councilId:'newham',identityScope:scope});epoch++;release(Response.json({identityScope:scope,documents:[]},{status}));await assert.rejects(pending,/previous/);assert.equal(invalidated,0);}}finally{globalThis.fetch=original;}
});
test('opening an already active archived-bill details editor keeps unsaved corrections',async()=>{
 const {readFileSync}=await import('node:fs'),vm=await import('node:vm');const sourceText=readFileSync(new URL('../dist/documents-ui.js',import.meta.url),'utf8');let listener,opens=0,clears=0,message='';const editorHost={},context={council:{id:'newham'},identityScope:scope,panel:{querySelector:selector=>selector==='[data-document-content]'?{insertAdjacentHTML(){}}:selector==='[data-document-bill-facts]'?{addEventListener(_event,fn){listener=fn;}}:editorHost}};const runtime=vm.createContext({current:()=>true,error:(_ctx,text)=>message=text,reviewBillFacts:()=>{opens++;return {active:true,clear(){clears++;}};}});vm.runInContext(sourceText.slice(codeIndex(sourceText,' function wireBillFacts('),codeIndex(sourceText,' function scheduleRecordSignature(')),runtime);runtime.wireBillFacts(context,source().record);listener();listener();assert.equal(opens,1);assert.equal(clears,0);assert.match(message,/entries have been kept/);
});
