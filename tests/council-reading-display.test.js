import test from 'node:test';
import assert from 'node:assert/strict';
import { initCouncilSnapshot } from '../dist/council-snapshot-ui.js';
import { COUNCILS } from '../dist/councils.js';

async function display(changes={}) {
 const previousDocument=globalThis.document,previousFetch=globalThis.fetch;
 const record={council:'newham',accountReference:'612345678',taxYear:'2026/2027',currentYearBalancePence:1000,allYearsBalancePence:1250,arrearsPence:250,nextPayment:{date:'2027-01-01',amountPence:500},lastPayment:{date:'2026-11-12',amountPence:300},instalments:[{date:'2026-11-01',amountPence:500},{date:'2027-01-01',amountPence:500}],retrievedAt:'2026-12-03T12:00:00.000Z',savedAt:'2026-12-03T13:00:00.000Z',source:'newham-portal',...changes};
 try {
  globalThis.document={querySelector:()=>({addEventListener(){}}),addEventListener(){}};
  globalThis.fetch=async()=>new Response(JSON.stringify({record,revision:'revision-1',identityScope:'a'.repeat(64)}),{headers:{'content-type':'application/json'}});
  const reading=initCouncilSnapshot({council:()=>COUNCILS.newham});
  assert.equal(await reading.load(),true);
  return reading.render();
 } finally {globalThis.document=previousDocument;globalThis.fetch=previousFetch;}
}
test('summary distinguishes remaining balance, included arrears, next due date and received payment',async()=>{
 const html=await display();
 for(const text of ['Total remaining balance','£12.50 owed','Already overdue (arrears)','Included in the total remaining balance.','Next scheduled instalment','Due 1 January 2027','Last payment received by Newham','£3.00 received on 12 November 2026.'])assert(html.includes(text),text);
 assert(!html.includes('Next payment shown'));
 assert(!html.includes('2027-01-01'));
 assert(html.includes('Past scheduled dates — reference only')); 
});
test('arrears and upcoming instalments open the verified production payment page without personal data or a prefilled amount',async()=>{
 const html=await display();
 const links=[...html.matchAll(/<a[^>]+href="([^"]+)"[^>]*>Pay council tax/g)];
 assert.equal(links.length,2);
 for(const [tag,encoded] of links){const url=new URL(encoded.replaceAll('&amp;','&'));assert.equal(url.origin,'https://www.civicaepay.co.uk');assert.equal(url.pathname,'/NewhamEstore/estore/default/Catalog/Index');assert.equal(url.searchParams.get('catalogueItemReference'),'F0000007');assert.equal(url.searchParams.size,3);assert(!url.href.includes('612345678'));assert(tag.includes('rel="noopener noreferrer"'));assert(tag.includes('target="_blank"'));}
 assert(!html.includes('for the 1 November 2026 instalment'));
 assert(html.includes('for the 1 January 2027 instalment')); 
});
test('credits and missing payments do not become amounts due or payment instructions',async()=>{
 const html=await display({allYearsBalancePence:-1250,arrearsPence:-250,nextPayment:null,lastPayment:null,instalments:[]});
 assert(html.includes('£12.50 in credit'));assert(html.includes('Council credit'));assert(!html.includes('Already overdue (arrears)'));assert(html.includes('No next payment was captured.'));assert(html.includes('No received payment was captured'));assert(!html.includes('Already received.'));assert(!html.includes('>Pay council tax'));
});

test('past bill dates have no pay actions and received payments do not reduce the saved balance twice',async()=>{
 const html=await display({allYearsBalancePence:1250,arrearsPence:250,lastPayment:{date:'2026-11-12',amountPence:500},instalments:[{date:'2026-11-01',amountPence:500},{date:'2026-12-01',amountPence:250},{date:'2027-01-01',amountPence:500},{date:'2027-02-01',amountPence:500}]});
 const active=html.split('<section aria-label="Arrears and upcoming instalments">')[1].split('</section>')[0];
 assert(!active.includes('1 November'));assert(!active.includes('1 December'));
 assert(active.includes('These amounts total £12.50, matching the remaining balance'));
 assert.equal([...active.matchAll(/>Pay council tax/g)].length,3);
 const history=html.split('<details><summary>Past scheduled dates')[1].split('</details>')[0];
 assert(history.includes('1 November'));assert(history.includes('1 December'));assert(!history.includes('href='));
 assert(html.includes('£5.00 received on 12 November'));assert(html.includes('£12.50 owed'));
});
test('an unmatched breakdown is explicit and zero or credit balances never prompt a payment',async()=>{
 assert((await display()).includes('These entries do not reconcile'));
 for(const total of [0,-500]){
  const html=await display({allYearsBalancePence:total});
  assert(!html.includes('>Pay council tax'));assert(html.includes('Check latest account'));
 }
});
test('schedule grouping stays anchored to the London date of the reading, not the current date or receipt amount',async()=>{
 const html=await display({retrievedAt:'2026-06-01T23:30:00.000Z',instalments:[{date:'2026-06-01',amountPence:300},{date:'2026-06-02',amountPence:300}],lastPayment:{date:'2026-06-02',amountPence:300}});
 const active=html.split('<section aria-label="Arrears and upcoming instalments">')[1].split('</section>')[0];
 assert(active.includes('As recorded on 2 June 2026'));assert(!active.includes('1 June 2026'));assert(active.includes('for the 2 June 2026 instalment'));
});

test('identity clearing removes the previous reading and discards its pending load',async()=>{
 const previousDocument=globalThis.document,previousFetch=globalThis.fetch;
 let resolve;
 try {
  globalThis.document={querySelector:()=>({addEventListener(){}}),addEventListener(){}};
  globalThis.fetch=()=>new Promise(done=>{resolve=done;});
  const reading=initCouncilSnapshot({council:()=>COUNCILS.newham});
  const pending=reading.load();
  reading.clear();
  assert(reading.render().includes('No saved council reading has been loaded'));
  resolve(new Response(JSON.stringify({record:null,revision:null,identityScope:'a'.repeat(64)}),{headers:{'content-type':'application/json'}}));
  assert.equal(await pending,false);
  assert(reading.render().includes('No saved council reading has been loaded'));
 } finally {globalThis.document=previousDocument;globalThis.fetch=previousFetch;}
});

test('expired or changed sessions clear readings and notify the workspace; revision conflicts do not',async()=>{
 const previousDocument=globalThis.document,previousFetch=globalThis.fetch;
 try {
  globalThis.document={querySelector:()=>({addEventListener(){}}),addEventListener(){}};
  for(const [status,code,expected] of [[401,'',1],[409,'IDENTITY_CHANGED',1],[409,'REVISION_CONFLICT',0]]){
   let invalidations=0;
   globalThis.fetch=async()=>new Response(JSON.stringify({code}),{status,headers:{'content-type':'application/json'}});
   const reading=initCouncilSnapshot({council:()=>COUNCILS.newham,onSessionInvalid:()=>invalidations++});
   assert.equal(await reading.load(),false);
   assert.equal(invalidations,expected);
   assert.equal(reading.render().includes('No saved council reading has been loaded'),expected===1);
  }
 } finally {globalThis.document=previousDocument;globalThis.fetch=previousFetch;}
});

test('an old session failure cannot clear a newer reading session',async()=>{
 const previousDocument=globalThis.document,previousFetch=globalThis.fetch;
 let resolve,invalidations=0;
 try {
  globalThis.document={querySelector:()=>({addEventListener(){}}),addEventListener(){}};
  globalThis.fetch=()=>new Promise(done=>{resolve=done;});
  const reading=initCouncilSnapshot({council:()=>COUNCILS.newham,onSessionInvalid:()=>invalidations++});
  const pending=reading.load();reading.clear();
  resolve(new Response(JSON.stringify({code:'IDENTITY_CHANGED'}),{status:409}));
  assert.equal(await pending,false);assert.equal(invalidations,0);
 } finally {globalThis.document=previousDocument;globalThis.fetch=previousFetch;}
});

test('reading reload and first-load workspace binding reject a different resident',async()=>{
 const previousDocument=globalThis.document,previousFetch=globalThis.fetch;
 try {
  globalThis.document={querySelector:()=>({addEventListener(){}}),addEventListener(){}};
  for(const bindWorkspace of [false,true]){
   let scope='a'.repeat(64),invalidations=0;
   globalThis.fetch=async()=>new Response(JSON.stringify({record:null,revision:null,identityScope:scope}),{headers:{'content-type':'application/json'}});
   const reading=initCouncilSnapshot({council:()=>COUNCILS.newham,onSessionInvalid:()=>invalidations++,getIdentityScope:bindWorkspace?()=>'a'.repeat(64):undefined});
   if(!bindWorkspace)assert.equal(await reading.load(),true);
   scope='b'.repeat(64);
   assert.equal(await reading.load(),false);assert.equal(invalidations,1);
   assert(reading.render().includes('No saved council reading has been loaded'));
  }
 } finally {globalThis.document=previousDocument;globalThis.fetch=previousFetch;}
});

test('unknown bill balances do not become zero, credit, reconciled totals or pay prompts',async()=>{
 const html=await display({currentYearBalancePence:null,allYearsBalancePence:null,arrearsPence:null});
 assert(html.includes('Arrears not recorded'));assert(html.includes('Not recorded'));
 assert(!html.includes('£0.00'));assert(!html.includes('matching the remaining balance'));assert(!html.includes('>Pay council tax'));
 assert(html.includes('Selected tax year 2026/2027 balance: Not recorded'));
});

test('a known tax-year balance is visible without claiming an unknown all-years total; bill source can be reopened',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const html=await display({currentYearBalancePence:36000,allYearsBalancePence:null,arrearsPence:null,source:'reviewed-bill',provenance:{documentId:id,reviewedAt:'2026-12-03T13:00:00.000Z',method:'reviewed-bill'}});
 const summary=html.split('<div class="stats-grid">')[1].split('<section aria-label="Arrears and upcoming instalments">')[0];
 assert(summary.includes('Tax year 2026/2027 balance'));assert(summary.includes('£360.00 owed'));
 assert(summary.includes('All-years balance not recorded'));assert(!summary.includes('Total remaining balance'));
 assert(html.includes(`data-action="view-document" data-id="${id}">View source bill`));
 assert(!html.includes('>Pay council tax'));
});
