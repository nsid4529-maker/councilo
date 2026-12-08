import test from 'node:test';
import assert from 'node:assert/strict';
import {initCouncilSnapshot} from '../dist/council-snapshot-ui.js';
import {COUNCILS} from '../dist/councils.js';

test('switching councils during an in-flight reading save loads the new council after the save',async()=>{
 const prior={document:globalThis.document,fetch:globalThis.fetch,FormData:globalThis.FormData};
 let selected=COUNCILS.newham,submit,resolveSave;
 const field={disabled:false,addEventListener(){}};
 const rows={children:[],addEventListener(){}};
 const form={reportValidity:()=>true,querySelectorAll:()=>[],addEventListener:(event,callback)=>{if(event==='submit')submit=callback;}};
 const panel={querySelector:selector=>selector==='#council-reading-form'?form:selector==='#reading-rows'?rows:field};
 const dialogContent={innerHTML:'test dialog'};
 const values=new Map(Object.entries({accountReference:'SYNTHETIC',taxYear:'2026/2027',currentYearBalance:'360',allYearsBalance:'360',arrears:'0',nextDate:'',nextAmount:'',lastDate:'',lastAmount:'',retrievedAt:'2026-12-04T10:00:00',storageConsent:'on'}));
 const response=value=>new Response(JSON.stringify({...value,identityScope:'a'.repeat(64)}),{headers:{'content-type':'application/json'}});
 const loads=[];
 try{
  globalThis.document={querySelector:selector=>selector==='#dialog-content'?dialogContent:selector==='#council-reading-panel'?panel:field,addEventListener(){}};
  globalThis.FormData=class {get(key){return values.get(key);}has(key){return values.has(key);}};
  globalThis.fetch=async(url,options)=>{
   if(options.method==='PUT')return new Promise(resolve=>{resolveSave=()=>resolve(response({record:{...JSON.parse(options.body).snapshot,savedAt:new Date().toISOString()},history:[],revision:'saved'}));});
   loads.push(new URL(url,'https://test.invalid').searchParams.get('council'));return response({record:null,history:[],revision:null});
  };
  const reading=initCouncilSnapshot({council:()=>selected,getIdentityScope:()=> 'a'.repeat(64),modal(){},close(){},toast(){}});
  assert.equal(await reading.openImport(),true);
  const saving=submit({preventDefault(){}});
  selected=COUNCILS.southwark;assert.equal(await reading.load(),false);assert(reading.render().includes('Loading'));
  resolveSave();await saving;
  assert.deepEqual(loads,['newham','southwark']);
  assert(reading.render().includes('No bill details saved yet'));assert(!reading.render().includes('Loading'));
 }finally{Object.assign(globalThis,prior);}
});

test('today’s reviewed bill defaults to midnight and future timestamps are rejected before saving',async()=>{
 const prior={document:globalThis.document,fetch:globalThis.fetch,FormData:globalThis.FormData},originalNow=Date.now;
 let submit,html='',puts=[];
 const field={disabled:false,textContent:'',addEventListener(){}};
 const rows={children:[],addEventListener(){}};
 const form={reportValidity:()=>true,querySelectorAll:()=>[],addEventListener:(event,callback)=>{if(event==='submit')submit=callback;}};
 const panel={querySelector:selector=>selector==='#council-reading-form'?form:selector==='#reading-rows'?rows:field};
 const dialogContent={innerHTML:'synthetic bill'};
 const values=new Map(Object.entries({accountReference:'SYNTHETIC',taxYear:'2026/2027',currentYearBalance:'',allYearsBalance:'',arrears:'',nextDate:'',nextAmount:'',lastDate:'',lastAmount:'',storageConsent:'on'}));
 const sourceDocument={id:'10000000-0000-4000-8000-000000000001',council:'newham',reviewedAt:'2026-12-04T09:00:00.000Z',metadata:{documentType:'bill',accountReference:'SYNTHETIC',taxYear:'2026/2027',noticeDate:'2026-12-04'}};
 const response=value=>new Response(JSON.stringify({...value,identityScope:'a'.repeat(64)}),{headers:{'content-type':'application/json'}});
 try{
  Date.now=()=>Date.parse('2026-12-04T09:00:00.000Z');
  globalThis.document={querySelector:selector=>selector==='#dialog-content'?dialogContent:selector==='#council-reading-panel'?panel:field,addEventListener(){}};
  globalThis.FormData=class {get(key){return values.get(key);}has(key){return values.has(key);}};
  globalThis.fetch=async(_url,options)=>{
   if(options.method==='PUT'){const body=JSON.parse(options.body);puts.push(body);return response({record:{...body.snapshot,savedAt:'2026-12-04T09:00:00.000Z'},history:[],revision:'saved'});}
   return response({record:null,history:[],revision:null});
  };
  const reading=initCouncilSnapshot({council:()=>COUNCILS.newham,getIdentityScope:()=> 'a'.repeat(64),modal(_title,content){html=content;},close(){},toast(){}});
  assert.equal(await reading.openImport({document:sourceDocument}),true);
  const initial=html.match(/name="retrievedAt"[^>]*value="([^"]*)"/)[1];
  assert.equal(initial,'2026-12-04T00:00:00');
  assert(html.includes('Leave both blank if the source does not show this payment.'));
  assert(!html.includes('portal reading does not show this payment'));
  values.set('retrievedAt','2026-12-04T09:05:01');
  await submit({preventDefault(){}});
  assert.equal(puts.length,0);assert.match(field.textContent,/time is in the future/);
  values.set('retrievedAt',initial);
  await submit({preventDefault(){}});
  assert.equal(puts.length,1);assert.equal(puts[0].snapshot.retrievedAt,'2026-12-04T00:00:00.000Z');
  assert.equal(puts[0].snapshot.source,'reviewed-bill');
  // Match the server's five-minute clock-skew allowance exactly.
  values.set('retrievedAt','2026-12-04T09:05:00');
  await reading.openImport({document:sourceDocument});
  await submit({preventDefault(){}});
  assert.equal(puts.length,2);
 }finally{Date.now=originalNow;Object.assign(globalThis,prior);}
});
