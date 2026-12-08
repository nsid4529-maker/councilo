import test from 'node:test';
import assert from 'node:assert/strict';
import {initCouncilSnapshot} from '../dist/council-snapshot-ui.js';
import {COUNCILS} from '../dist/councils.js';

async function fixture(run) {
 const oldDocument=globalThis.document,oldFetch=globalThis.fetch;
 const scope='a'.repeat(64),calls=[],listeners={},nodes=new Map();let modalHtml='',toast='',currentScope=scope;
 const node=id=>{if(!nodes.has(id))nodes.set(id,{addEventListener:(event,fn)=>listeners[id+event]=fn,querySelector:node,textContent:''});return nodes.get(id);};
 const record={council:'newham',accountReference:'SYNTHETIC-001',taxYear:'2026/2027',currentYearBalancePence:1000,allYearsBalancePence:1000,arrearsPence:0,nextPayment:null,lastPayment:null,instalments:[],retrievedAt:'2026-12-03T12:00:00.000Z',savedAt:'2026-12-03T12:00:00.000Z',source:'newham-portal'};
 const prior={...record,taxYear:'2025/2026'},other={...record,taxYear:'2024/2025'};
 let response={record,history:[prior,other],revision:'r1',identityScope:scope};
 try {
  globalThis.document={querySelector:node,addEventListener:(event,fn)=>listeners[event]=fn};
  globalThis.fetch=async(url,options)=>{calls.push({url,...options});return new Response(JSON.stringify(response),{headers:{'content-type':'application/json'}});};
  const ui=initCouncilSnapshot({council:()=>COUNCILS.newham,getIdentityScope:()=>currentScope,modal:(title,html)=>{modalHtml=html;},close:()=>{},toast:text=>{toast=text;}});
  assert(await ui.load());
  const click=(overrides={})=>listeners.click({target:{closest:()=>({dataset:{action:'remove-archived-reading',index:'0',scope,revision:'r1',...overrides}})}});
  await run({ui,calls,record,prior,other,click,confirm:()=>listeners['#reading-delete-confirmclick'](),html:()=>modalHtml,toast:()=>toast,error:()=>node('#reading-error').textContent,setResponse:r=>{response=r;},setScope:s=>{currentScope=s;},scope});
 } finally {globalThis.document=oldDocument;globalThis.fetch=oldFetch;}
}

test('archive removal requires confirmation, targets one reading and keeps the current figures',async()=>fixture(async f=>{
 assert.equal((f.ui.render().match(/data-action="remove-archived-reading"/g)||[]).length,2);
 f.click();assert.equal(f.calls.length,1);assert(f.html().includes('Your current reading and other years will stay'));
 f.setResponse({record:f.record,history:[f.other],revision:'r2',identityScope:f.scope,removedArchive:true});
 await f.confirm();assert.equal(f.calls.length,2);assert.equal(f.calls[1].method,'DELETE');
 assert.deepEqual(JSON.parse(f.calls[1].body),{revision:'r1',identityScope:f.scope,archivedReading:{accountReference:f.prior.accountReference,taxYear:f.prior.taxYear}});
 assert(f.toast().includes('current reading is unchanged'));assert(!f.ui.render().includes('2025/2026'));assert(f.ui.render().includes('2024/2025'));
}));

test('stale archive buttons and a resident change before confirmation send no deletion',async()=>fixture(async f=>{
 for(const bad of [{index:'-1'},{index:'0x0'},{scope:'b'.repeat(64)},{revision:'old'}]){f.click(bad);assert.equal(f.html(),'');}
 f.click();f.setScope('b'.repeat(64));await f.confirm();assert.equal(f.calls.length,1);
}));

test('a response losing an unrelated reading is not reported as successful',async()=>fixture(async f=>{
 f.click();f.setResponse({record:f.record,history:[],revision:'r2',identityScope:f.scope,removedArchive:true});
 await f.confirm();assert.equal(f.toast(),'');assert(f.error().includes('Deletion was not confirmed'));assert(f.ui.render().includes('2025/2026'));
}));
