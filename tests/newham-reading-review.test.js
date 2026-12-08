import test from 'node:test';
import assert from 'node:assert/strict';
import {initCouncilSnapshot} from '../dist/council-snapshot-ui.js';
import {COUNCILS} from '../dist/councils.js';

test('captured figures require the same resident and council, review and explicit storage consent; edits lose capture provenance',async()=>{
 const prior={document:globalThis.document,fetch:globalThis.fetch,FormData:globalThis.FormData};
 const scope='a'.repeat(64),time='2026-12-03T10:00:00.123Z';
 const captured={council:'newham',accountReference:'SYNTHETIC',taxYear:'2026/2027',currentYearBalancePence:1200,allYearsBalancePence:1500,arrearsPence:null,nextPayment:null,lastPayment:null,instalments:[],retrievedAt:time,source:'newham-portal',capture:{method:'resident-reviewed-capture',capturedAt:time}};
 let submit,html='',puts=[];
 const field={disabled:false,textContent:'',addEventListener(){}},rows={children:[],addEventListener(){}};
 const form={reportValidity:()=>true,querySelectorAll:()=>[],addEventListener:(event,callback)=>{if(event==='submit')submit=callback;}};
 const panel={querySelector:selector=>selector==='#council-reading-form'?form:selector==='#reading-rows'?rows:field},dialogContent={innerHTML:'synthetic capture'};
 const values=new Map(Object.entries({accountReference:'SYNTHETIC',taxYear:'2026/2027',currentYearBalance:'12',allYearsBalance:'15',arrears:'',nextDate:'',nextAmount:'',lastDate:'',lastAmount:'',retrievedAt:'2026-12-03T10:00:00'}));
 const response=value=>new Response(JSON.stringify({...value,identityScope:scope}),{headers:{'content-type':'application/json'}});
 try{
  globalThis.document={querySelector:selector=>selector==='#dialog-content'?dialogContent:selector==='#council-reading-panel'?panel:field,addEventListener(){}};
  globalThis.FormData=class {get(key){return values.get(key);}has(key){return values.has(key);}};
  globalThis.fetch=async(_url,options)=>{
   if(options.method==='PUT'){const body=JSON.parse(options.body);puts.push(body);return response({record:{...body.snapshot,savedAt:time},history:[],revision:'saved'});}
   return response({record:null,history:[],revision:null});
  };
  const reading=initCouncilSnapshot({council:()=>COUNCILS.newham,getIdentityScope:()=>scope,modal(_title,content){html=content;},close(){},toast(){}});
  assert.equal(await reading.openImport({capturedReading:captured,capturedScope:'other'}),false);
  assert.equal(await reading.openImport({capturedReading:{...captured,council:'southwark'},capturedScope:scope}),false);
  assert.equal(await reading.openImport({capturedReading:captured,capturedScope:scope}),true);
  assert(html.includes('value="12.00"'));assert(html.includes('Check the account, tax year and amounts before saving'));assert.equal(puts.length,0);
  await submit({preventDefault(){}});assert.equal(puts.length,0);assert.match(field.textContent,/storage consent/);
  values.set('storageConsent','on');await submit({preventDefault(){}});
  assert.equal(puts.length,1);assert.deepEqual(puts[0].snapshot.capture,{method:'resident-reviewed-capture',capturedAt:'2026-12-03T10:00:00.000Z'});
  assert(reading.render().includes('Browser-helper reading, reviewed by you'));
  await reading.openImport({capturedReading:captured,capturedScope:scope});values.set('allYearsBalance','16');await submit({preventDefault(){}});
  assert.equal(puts.length,2);assert.equal(puts[1].snapshot.capture,undefined);assert.equal(puts[1].snapshot.allYearsBalancePence,1600);
 }finally{Object.assign(globalThis,prior);}
});
