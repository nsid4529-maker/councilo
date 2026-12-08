import test from 'node:test';
import assert from 'node:assert/strict';
import {initCouncilSnapshot} from '../dist/council-snapshot-ui.js';
import {COUNCILS} from '../dist/councils.js';
const scope='a'.repeat(64),id='11111111-1111-4111-8111-111111111111',time='2026-12-03T00:00:00.000Z';
const bill={id,council:'newham',metadata:{documentType:'bill',accountReference:'SYNTHETIC',taxYear:'2026/2027',noticeDate:'2026-12-03',deadline:'',hearingDate:'',totalPence:24000},reviewedAt:time};
const schedule={version:1,documentId:id,council:'newham',accountReference:'SYNTHETIC',taxYear:'2026/2027',reviewedAt:time,identityScope:scope,instalments:[{date:'2027-01-01',amountPence:12000}]};
test('copied schedule imports after review/storage consent without inferring any balance or payment status',async()=>{
 const prior={document:globalThis.document,fetch:globalThis.fetch,FormData:globalThis.FormData};let identity=scope,submit,html='',puts=[],fetches=0;
 const controls=new Map();const field=key=>{if(!controls.has(key))controls.set(key,{disabled:false,textContent:'',checked:false,handlers:{},addEventListener(kind,fn){this.handlers[kind]=fn;}});return controls.get(key);};
 const row={querySelector:key=>({value:key==='[data-reading-date]'?'2027-01-01':'120.00'})},rows={children:[row],handlers:{},addEventListener(kind,fn){this.handlers[kind]=fn;},insertAdjacentHTML(){this.children.push(row);}};
 const inputHandlers=[];const form={reportValidity:()=>true,elements:{scheduleReviewed:field('confirm')},querySelectorAll:()=>[],addEventListener:(kind,fn)=>{if(kind==='submit')submit=fn;if(kind==='input')inputHandlers.push(fn);}};
 const panel={querySelector:key=>key==='#council-reading-form'?form:key==='#reading-rows'?rows:field(key)},dialogContent={innerHTML:'synthetic bill'};
 const values=new Map(Object.entries({accountReference:'SYNTHETIC',taxYear:'2026/2027',currentYearBalance:'',allYearsBalance:'',arrears:'',nextDate:'',nextAmount:'',lastDate:'',lastAmount:'',retrievedAt:'2026-12-03T00:00:00'}));
 const response=data=>new Response(JSON.stringify({...data,identityScope:scope}),{headers:{'content-type':'application/json'}});
 try{
  globalThis.document={querySelector:key=>key==='#dialog-content'?dialogContent:key==='#council-reading-panel'?panel:field(key),addEventListener(){}};
  globalThis.FormData=class{get(key){return values.get(key);}has(key){return key==='scheduleReviewed'?field('confirm').checked:values.has(key);}};
  globalThis.fetch=async(_url,options)=>{fetches++;if(options.method==='PUT'){const body=JSON.parse(options.body);puts.push(body);return response({record:{...body.snapshot,savedAt:time},history:[],revision:'saved'});}return response({record:null,history:[],revision:null});};
  const reading=initCouncilSnapshot({council:()=>COUNCILS.newham,getIdentityScope:()=>identity,modal(_title,content){html=content;},close(){},toast(){}});
  assert.equal(await reading.openImport({document:bill,reviewedSchedule:{...schedule,identityScope:'b'.repeat(64)}}),false);assert.equal(fetches,0);
  assert.equal(await reading.openImport({document:bill,reviewedSchedule:schedule}),true);assert.match(html,/value="120.00"/);assert.match(html,/name="currentYearBalance"[^>]*value=""/);assert.equal(puts.length,0);
  await submit({preventDefault(){}});assert.match(field('#reading-error').textContent,/checked the copied schedule/);
  field('confirm').checked=true;await submit({preventDefault(){}});assert.match(field('#reading-error').textContent,/storage consent/);values.set('storageConsent','on');
  inputHandlers.forEach(fn=>fn({target:{name:'changeReviewed'}}));assert.equal(field('confirm').checked,true,'Separate change review must not clear the copied schedule review');
  field('#reading-add-row').handlers.click();assert.equal(field('confirm').checked,false);rows.children=[row];field('confirm').checked=true;
  rows.handlers.click({target:{closest:()=>({closest:()=>({remove(){rows.children=[];}})})}});assert.equal(field('confirm').checked,false);field('confirm').checked=true;
  await submit({preventDefault(){}});assert.match(field('#reading-error').textContent,/at least one/);assert.equal(puts.length,0);
  rows.children=[row];values.set('accountReference','OTHER');await submit({preventDefault(){}});assert.match(field('#reading-error').textContent,/bound to the reviewed bill/);values.set('accountReference','SYNTHETIC');
  identity='b'.repeat(64);await submit({preventDefault(){}});assert.equal(puts.length,0);identity=scope;
  await submit({preventDefault(){}});assert.equal(puts.length,1);const saved=puts[0].snapshot;assert.deepEqual(saved.instalments,schedule.instalments);for(const key of ['currentYearBalancePence','allYearsBalancePence','arrearsPence','nextPayment','lastPayment'])assert.equal(saved[key],null);assert.equal(saved.provenance.documentId,id);assert.match(html,/Review payment reminders/);assert.equal(fetches,2,'No automatic reminder enrollment request');
 }finally{Object.assign(globalThis,prior);}
});
