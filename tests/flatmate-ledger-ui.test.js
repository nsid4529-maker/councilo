import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {initFlatmateLedger} from '../dist/flatmate-ledger-ui.js';
import {createFlatmateLedger,confirmFlatmateAgreement,addFlatmateContribution,reverseFlatmateContribution} from '../dist/flatmate-ledger.js';
const source=fs.readFileSync(new URL('../dist/flatmate-ledger-ui.js',import.meta.url),'utf8');
const id='11111111-1111-4111-8111-111111111111',entryId='22222222-2222-4222-8222-222222222222';
const base=()=>confirmFlatmateAgreement(createFlatmateLedger({id,label:'Synthetic household',taxYear:'2026/27',sourceKind:'estimate',totalPence:12000,members:[{alias:'A',sharePence:6000},{alias:'B',sharePence:6000}]}));
function saveHarness(){
 let scope='a'.repeat(64),councilId='newham',secure=false,resolve,pending=false;const calls=[],renders=[],messages=[],storage={checked:false},error={textContent:''},controls=[{disabled:false},{disabled:true}];
 const context={sessionEpoch:0,expectedStorageConsent:false,identityScope:scope,councilId,record:base(),expected:base(),panel:{isConnected:true,querySelector:selector=>selector==='#ledger-storage'?storage:error,querySelectorAll:()=>controls,replaceChildren(){this.cleared=true;}},busy:false,dirty:true};
 const sandbox=vm.createContext({structuredClone,context,getIdentityScope:()=>scope,getSessionEpoch:()=>0,council:()=>({id:councilId}),hasStorageConsent:()=>secure,onSave:async(record,metadata)=>{calls.push({record,metadata});return pending?await new Promise(done=>resolve=done):true;},render:ctx=>renders.push(ctx.record),toast:value=>messages.push(value)});
 vm.runInContext(source.slice(codeIndex(source,' let active=null;'),codeIndex(source,' function open('))+'\nactive=context;globalThis.api={save,clear};',sandbox);
 return {context,calls,renders,messages,storage,error,controls,save:next=>sandbox.api.save(context,next),clear:()=>sandbox.api.clear(),scope:value=>scope=value,council:value=>councilId=value,secure:value=>{secure=value;context.expectedStorageConsent=value;},pending:()=>pending=true,finish:value=>resolve(value)};
}
test('ledger saving binds original record, council and identity, and respects optional storage',async()=>{
 const h=saveHarness(),next={...base(),label:'Revised synthetic label'};assert.equal(await h.save(next),true);assert.equal(h.calls[0].metadata.storageConsent,false);assert.equal(h.calls[0].metadata.councilId,'newham');assert.equal(h.calls[0].metadata.identityScope,'a'.repeat(64));assert.deepEqual(h.calls[0].metadata.expectedRecord,base());assert.match(h.messages[0],/tab only/);
 for(const mode of ['checked','existing']){const secure=saveHarness();if(mode==='checked')secure.storage.checked=true;else secure.secure(true);await secure.save(base());assert.equal(secure.calls[0].metadata.storageConsent,true);assert.match(secure.messages[0],/securely/);}
});
test('failed ledger save preserves record and draft; duplicate clicks do not write twice',async()=>{
 const h=saveHarness();h.pending();const request=h.save({...base(),label:'Entered draft'});assert.equal(await h.save(base()),false);h.finish(false);assert.equal(await request,false);assert.deepEqual(h.context.record,base());assert.deepEqual(h.context.expected,base());assert.equal(h.context.dirty,true);assert.equal(h.renders.length,0);assert.match(h.error.textContent,/Not saved/);assert.deepEqual(h.controls.map(item=>item.disabled),[false,true]);assert.equal(h.calls.length,1);
});
test('late save cannot restore private UI after clear, account or council switch',async()=>{
 for(const action of ['clear','account','council']){const h=saveHarness();h.pending();const request=h.save({...base(),label:'Private entered label'});if(action==='clear')h.clear();else if(action==='account')h.scope('b'.repeat(64));else h.council('southwark');h.finish(true);assert.equal(await request,false);assert.equal(h.renders.length,0);assert.equal(h.messages.length,0);assert.equal(h.context.record.label,'Synthetic household');if(action==='clear')assert.equal(h.context.panel.cleared,true);}
});
test('save transmits full correction history without altering the original contribution',async()=>{
 const h=saveHarness(),original=addFlatmateContribution(base(),{id:entryId,alias:'A',date:'2026-01-02',amountPence:1200},'2026-01-03'),next=reverseFlatmateContribution(original,{id:'33333333-3333-4333-8333-333333333333',entryId,date:'2026-01-03'},'2026-01-03');h.context.record=structuredClone(original);h.context.expected=structuredClone(original);await h.save(next);assert.deepEqual(h.calls[0].record.entries[0],original.entries[0]);assert.equal(h.calls[0].record.entries[1].reversesId,entryId);assert.equal(h.calls[0].record.entries[1].amountPence,1200);
});

// Minimal synthetic dialog executes the production render and event handlers. It
// is not a browser/keyboard accessibility test and makes no native UI claim.
const attr=(html,name)=>new RegExp(`\\b${name}="([^"]*)"`).exec(html)?.[1]||'';
class Control{
 constructor(html='',tag='input'){this.name=attr(html,'name');this.id=attr(html,'id');this.value=attr(html,'value');this.checked=/\bchecked(?:\s|>|$)/.test(html);this.disabled=/\bdisabled(?:\s|>|$)/.test(html);this.dataset={alias:attr(html,'data-alias'),ledgerOpen:attr(html,'data-ledger-open'),ledgerReverse:attr(html,'data-ledger-reverse')};this.listeners={};this.tag=tag;this.textContent='';this.href=attr(html,'href');}
 addEventListener(name,fn){(this.listeners[name]??=[]).push(fn);}
 async fire(name,target=this){for(const fn of this.listeners[name]||[])await fn({target,currentTarget:this,preventDefault(){}});}
 focus(){this.focused=true;}
}
class Container extends Control{
 constructor(){super();this.isConnected=true;this.nodes=[];this.elements={};this.html='';}
 set innerHTML(html){this.html=html;this.nodes=[];this.elements={};
  // Form children are parsed independently, while named share rows live in a div.
  for(const match of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)){const node=new Container();node.id=attr(match[1],'id');node.innerHTML=match[2];this.nodes.push(node);}
  const outside=html.replace(/<form\b[^>]*>[\s\S]*?<\/form>/g,'');
  for(const match of outside.matchAll(/<(input|select|button|a)\b([^>]*)(?:>([\s\S]*?)<\/\1>|>)/g)){const node=new Control(match[2],match[1]);if(match[1]==='select'){const options=[...(match[3]||'').matchAll(/<option\b([^>]*)>/g)];const option=options.find(item=>/\bselected\b/.test(item[1]))||options[0];node.value=attr(option?.[1]||'','value');}this.nodes.push(node);if(node.name)this.elements[node.name]=node;}
  for(const match of outside.matchAll(/<(?:div|p)\b[^>]*id="([^"]*)"[^>]*>/g)){const node=new Container();node.id=match[1];this.nodes.push(node);}
 }
 get innerHTML(){return this.html;}
 all(){return this.nodes.flatMap(node=>[node,...(node instanceof Container?node.all():[])]);}
 querySelector(selector){if(selector==='form')return this.nodes.find(node=>node instanceof Container&&node.id.includes('form'));if(selector==='input')return this.all().find(node=>node.tag==='input');return this.all().find(node=>node.id===selector.slice(1));}
 querySelectorAll(selector){if(selector==='a')return this.all().filter(node=>node.tag==='a');if(selector==='input')return this.all().filter(node=>node.tag==='input');if(selector==='button,input,select')return this.all().filter(node=>['button','input','select'].includes(node.tag));if(selector==='[data-ledger-open]')return this.all().filter(node=>node.dataset.ledgerOpen);if(selector==='[data-ledger-reverse]')return this.all().filter(node=>node.dataset.ledgerReverse);return[];}
 reportValidity(){return true;}
 replaceChildren(){this.nodes=[];this.html='';}
}
function uiHarness(records=[],cases=[]){
 const panel=new Container(),calls=[],messages=[];let epoch=0,scope='a'.repeat(64),selected={id:'newham',name:'Newham'},answer=true;
 const previous=globalThis.document;globalThis.document={querySelector:()=>panel};
 const api=initFlatmateLedger({modal(){},council:()=>selected,getLedgers:()=>structuredClone(records),getCases:()=>cases,getIdentityScope:()=>scope,getSessionEpoch:()=>epoch,onSave:async(record,metadata)=>{calls.push({record,metadata});if(answer){const index=records.findIndex(item=>item.id===record.id);if(index<0)records.push(structuredClone(record));else records[index]=structuredClone(record);}return answer;},toast:message=>messages.push(message)});
 const restore=()=>{globalThis.document=previous;};
 return {api,panel,calls,messages,records,restore,reload:()=>epoch++,cases,fail:()=>answer=false,scope:value=>scope=value,council:value=>selected=value,details:()=>panel.querySelector('#ledger-details'),shares:()=>panel.querySelector('#ledger-shares').querySelectorAll('input')};
}
test('new agreement starts without invented bill amounts or shares; equal split is explicit and penny exact',async()=>{
 const h=uiHarness();try{h.api.open();const form=h.details();assert.equal(form.elements.sourceKind.value,'');assert.equal(form.elements.totalPence.value,'');assert.ok(h.shares().every(input=>input.value===''));form.elements.totalPence.value='120.01';form.elements.agreementConfirmed.checked=true;await h.panel.querySelector('#ledger-equal').fire('click');assert.deepEqual(h.shares().map(input=>input.value),['60.01','60.00']);assert.equal(form.elements.agreementConfirmed.checked,false);assert.equal(h.calls.length,0);assert.match(h.panel.innerHTML,/Student status never sets/);}finally{h.restore();}
});
test('actual form requires a copied bill label/date, distinguishes estimate, and saves reviewed shares',async()=>{
 const h=uiHarness();try{h.api.open();const form=h.details();form.elements.label.value='Synthetic share';form.elements.taxYear.value='2026/27';form.elements.totalPence.value='120.00';form.elements.sourceKind.value='copied-bill';await h.panel.querySelector('#ledger-equal').fire('click');form.elements.agreementConfirmed.checked=true;await form.fire('submit');assert.equal(h.calls.length,0);assert.match(h.panel.querySelector('#ledger-error').textContent,/copied bill needs/);form.elements.sourceLabel.value='Synthetic bill';form.elements.sourceDate.value='2026-01-01';await form.fire('submit');assert.equal(h.calls.length,1);assert.equal(h.calls[0].record.sourceKind,'copied-bill');assert.equal(h.calls[0].record.agreementConfirmed,true);assert.match(h.panel.innerHTML,/not verified with the council/);assert.equal(h.calls[0].metadata.expectedRecord,null);}finally{h.restore();}
});
test('edited agreement cannot record contribution until explicitly saved and reviewed again',async()=>{
 const h=uiHarness([base()]);try{h.api.open(id);const form=h.details(),contribution=h.panel.querySelector('#ledger-contribution');form.elements.label.value='Edited synthetic agreement';await form.fire('input',form.elements.label);contribution.elements.alias.value='A';contribution.elements.amount.value='12.00';contribution.elements.date.value='2026-01-02';await contribution.fire('submit');assert.equal(h.calls.length,0);assert.match(h.panel.querySelector('#ledger-error').textContent,/Save and confirm/);form.elements.agreementConfirmed.checked=true;await form.fire('submit');assert.equal(h.calls.length,1);assert.equal(h.calls[0].record.label,'Edited synthetic agreement');assert.equal(h.calls[0].record.agreementConfirmed,true);}finally{h.restore();}
});
test('full correction asks for explicit confirmation, retains original and shows private over-contribution honestly',async()=>{
 const original=addFlatmateContribution(base(),{id:entryId,alias:'A',date:'2026-01-02',amountPence:7000},'2026-01-03');const h=uiHarness([original]);try{h.api.open(id);assert.match(h.panel.innerHTML,/over-contributed to this private agreement/);assert.match(h.panel.innerHTML,/not a council credit/);await h.panel.querySelectorAll('[data-ledger-reverse]')[0].fire('click');const correction=h.panel.querySelector('#ledger-correction').querySelector('form');assert.match(h.panel.querySelector('#ledger-correction').innerHTML,/does not refund money/);correction.elements.date.value='2026-01-03';await correction.fire('submit');assert.equal(h.calls.length,0);correction.elements.confirmed.checked=true;await correction.fire('submit');assert.equal(h.calls.length,1);assert.deepEqual(h.calls[0].record.entries[0],original.entries[0]);assert.equal(h.calls[0].record.entries[1].kind,'reversal');assert.match(h.panel.innerHTML,/original retained/);}finally{h.restore();}
});
test('failed actual form save keeps edited source and shares without recreating the dialog',async()=>{
 const h=uiHarness([base()]);try{h.api.open(id);h.fail();const form=h.details();form.elements.label.value='Unsaved synthetic changes';await form.fire('input',form.elements.label);form.elements.agreementConfirmed.checked=true;await form.fire('submit');assert.equal(h.details(),form);assert.equal(form.elements.label.value,'Unsaved synthetic changes');assert.equal(h.records[0].label,'Synthetic household');assert.match(h.panel.querySelector('#ledger-error').textContent,/Not saved/);}finally{h.restore();}
});
test('unconfirmed allocation uses proposed wording rather than claiming agreed shares',()=>{
 const draft={...base(),agreementConfirmed:false},h=uiHarness([draft]);try{h.api.open(id);assert.match(h.panel.innerHTML,/>Proposed share</);assert.match(h.panel.innerHTML,/not yet confirmed/);assert.doesNotMatch(h.panel.innerHTML,/<th>Agreed share</);assert.equal(h.panel.querySelector('#ledger-contribution'),undefined);}finally{h.restore();}
});
test('ten-ledger limit keeps existing ledgers resumable without inviting an eleventh',()=>{
 const records=Array.from({length:10},(_,index)=>({...base(),id:`${String(index+1).padStart(8,'0')}-1111-4111-8111-111111111111`,label:`Synthetic ledger ${index+1}`})),h=uiHarness(records);try{assert.equal(h.api.open(),true);assert.match(h.panel.innerHTML,/limit of 10 private ledgers/);assert.equal(h.panel.querySelector('#ledger-new'),undefined);assert.equal(h.panel.querySelectorAll('[data-ledger-open]').length,9);assert.equal(h.details().elements.label.value,'Synthetic ledger 1');assert.match(h.messages[0],/10 private ledgers/);}finally{h.restore();}
});
function fillDeparture(h) {
 const form=h.panel.querySelector('#ledger-departure');
 for(const [key,value] of Object.entries({alias:'A',periodStart:'2026-04-01',leaveDate:'2026-10-01',periodEnd:'2027-03-31',
  'before-A':'30.00','before-B':'30.00','after-A':'0.00','after-B':'60.00',householdCaseId:''}))form.elements[key].value=value;
 return form;
}
test('departure form requires reviewed dates and both shares then retains original history and shows unreported status',async()=>{
 const paid=addFlatmateContribution(base(),{id:entryId,alias:'A',date:'2026-05-01',amountPence:6000},'2026-10-01');
 const h=uiHarness([paid]);try{
  h.api.open(id);const form=fillDeparture(h);
  assert.match(h.panel.innerHTML,/original total covers exactly this entered period/);
  assert.match(h.panel.innerHTML,/First day no longer included in private shares/);
  await form.fire('submit');assert.equal(h.calls.length,0);
  form.elements.confirmed.checked=true;await form.fire('submit');assert.equal(h.calls.length,1);
  assert.deepEqual(h.calls[0].record.entries,paid.entries);assert.deepEqual(h.calls[0].record.members,paid.members);
  assert.match(h.panel.innerHTML,/2026-04-01 to 2026-09-30 inclusive/);
  assert.match(h.panel.innerHTML,/2026-10-01 to 2027-03-31 inclusive/);
  assert.match(h.panel.innerHTML,/Personal-only \/ unreported/);
  assert.match(h.panel.innerHTML,/Original shares below are retained/);
  assert.equal(h.panel.querySelector('#ledger-departure'),undefined);
 }finally{h.restore();}
});
test('failed departure saves retain all entered fields; stale account, council or same-account reload blocks saving',async()=>{
 for(const change of ['fail','account','council','epoch']){
  const h=uiHarness([base()]);try{
   h.api.open(id);const form=fillDeparture(h);form.elements.confirmed.checked=true;
   if(change==='fail')h.fail();else if(change==='account')h.scope('b'.repeat(64));
   else if(change==='council')h.council({id:'southwark',name:'Southwark'});else h.reload();
   await form.fire('submit');assert.equal(h.calls.length,change==='fail'?1:0);
   assert.equal(form.elements['before-A'].value,'30.00');assert.equal(h.records[0].departure,undefined);
   if(change==='fail')assert.match(h.panel.querySelector('#ledger-error').textContent,/Not saved/);
  }finally{h.restore();}
 }
});
test('departure checks linked case again at save and escapes externally supplied option text',async()=>{
 const caseId='99999999-9999-4999-8999-999999999999';
 const cases=[{id:caseId,householdProgress:{kind:'discount-maintenance',action:'household-change',householdStaying:true,
  changeDate:'2026-10-01',councilId:'newham'}},{id:'<script>synthetic</script>',householdProgress:{action:'household-change',
  householdStaying:true,changeDate:'<img src=x onerror=alert(1)>'}}];
 const h=uiHarness([base()],cases);try{
  h.api.open(id);assert.doesNotMatch(h.panel.innerHTML,/<script>|<img src=x/);
  assert.match(h.panel.innerHTML,/&lt;script&gt;/);
  const form=fillDeparture(h);form.elements.confirmed.checked=true;form.elements.householdCaseId.value=caseId;
  cases[0].householdProgress.changeDate='2026-10-02';await form.fire('submit');assert.equal(h.calls.length,0);
  assert.match(h.panel.querySelector('#ledger-error').textContent,/must still match/);
  cases[0].householdProgress.changeDate='2026-10-01';await form.fire('submit');assert.equal(h.calls.length,1);
  assert.match(h.panel.innerHTML,/this link is not proof of reporting/);
 }finally{h.restore();}
});
test('selecting a case fills only an empty leaving date and edits clear the reviewed split',async()=>{
 const caseId='99999999-9999-4999-8999-999999999999',cases=[{id:caseId,householdProgress:{action:'household-change',
  householdStaying:true,changeDate:'2026-10-01',councilId:'newham'}}];
 const h=uiHarness([base()],cases);try{
  h.api.open(id);const form=fillDeparture(h),choice=form.elements.householdCaseId;
  choice.value=caseId;form.elements.leaveDate.value='';await choice.fire('change');
  assert.equal(form.elements.leaveDate.value,'2026-10-01');
  form.elements.leaveDate.value='2026-11-01';await choice.fire('change');
  assert.equal(form.elements.leaveDate.value,'2026-11-01');
  form.elements.confirmed.checked=true;await form.fire('input',form.elements['before-A']);
  assert.equal(form.elements.confirmed.checked,false);
 }finally{h.restore();}
});

test('whole-bill explanation precedes private shares for both councils and creates no liability state', () => {
 for(const councilId of ['newham','southwark']) {
  const h=uiHarness([base()]); try {
   h.council({id:councilId,name:councilId}); h.api.open(id);
   const html=h.panel.innerHTML;
   assert(html.indexOf('Asked to pay the whole bill?') < html.indexOf('Private agreement total'));
   assert.match(html,/whole unpaid Council Tax bill/);
   assert.match(html,/does not by itself limit/);
   assert.match(html,/Councilo does not decide whether you are liable/);
   assert.match(html,/room-only agreement or HMO/);
   assert.match(html,/Student rules may exclude/);
   assert.match(html,/directly to the council/);
   assert.match(html,/not your deadlines/);
   assert.equal(h.calls.length,0); assert.deepEqual(h.records,[base()]);
   const urls=h.panel.querySelectorAll('a').map(link=>link.href);
   assert.equal(urls.length,3);
   assert(urls.some(url=>url.startsWith(`https://www.${councilId}.gov.uk/`)));
   assert(!urls.some(url=>url.includes(councilId==='newham'?'southwark.gov.uk':'newham.gov.uk')));
  } finally {h.restore();}
 }
});
test('joint-liability public links refuse stale account, council, epoch and closed modal', () => {
 for(const change of [h=>h.scope('b'.repeat(64)),h=>h.council({id:'southwark',name:'Southwark'}),h=>h.reload(),h=>h.api.clear()]) {
  const h=uiHarness(); try {
   h.api.open(); const link=h.panel.querySelectorAll('a')[0]; assert(link);
   let prevented=false; change(h);
   link.listeners.click[0]({preventDefault(){prevented=true;}});
   assert.equal(prevented,true); assert.equal(h.calls.length,0);
  } finally {h.restore();}
 }
});
