import {guidanceStatus, paymentReviewGuidance} from '../dist/guidance-status.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/fee-review-model.js';
import {COUNCILS} from '../dist/councils.js';
import {escapeHTML} from '../dist/model.js';
const source=fs.readFileSync(new URL('../dist/fee-review-ui.js',import.meta.url),'utf8').replace(/^import\s[\s\S]*?;\s*/gm,'').replace('export function initFeeReview','function initFeeReview'),scopeA='a'.repeat(64),scopeB='b'.repeat(64);
const decode=value=>String(value||'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
function harness({billAutofill,identity=scopeA,storage=false,onSave=async()=>true}={}){
 let panel,scope=identity,councilId='newham';const calls=[],toasts=[];
 const node=()=>({value:'',checked:false,disabled:false,textContent:'',events:{},addEventListener(type,callback){this.events[type]=callback;}});
 function makePanel(){return {isConnected:true,nodes:{},replaceChildren(){this.cleared=true;this.nodes={};},querySelector(selector){return this.nodes[selector]||null;},get innerHTML(){return this.html;},set innerHTML(html){this.html=html;this.nodes={};for(const [,id]of html.matchAll(/id="([^"]+)"/g))this.nodes['#'+id]=node();const form=this.nodes['#fee-review-form'];if(!form)return;form.elements={};for(const [,name,attrs]of html.matchAll(/<input name="([^"]+)"([^>]*)>/g)){const el=node();el.name=name;el.value=decode(attrs.match(/value="([^"]*)"/)?.[1]||'');el.checked=/\bchecked\b/.test(attrs);el.disabled=/\bdisabled\b/.test(attrs);form.elements[name]=el;}for(const [,name,text]of html.matchAll(/<textarea name="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g)){const el=node();el.name=name;el.value=decode(text);form.elements[name]=el;}form.querySelectorAll=()=>Object.values(form.elements);form.reportValidity=()=>true;}};}
 const runtime=vm.createContext({...model,guidanceStatus,paymentReviewGuidance,structuredClone,crypto:{randomUUID:()=> 'synthetic-fee-id'},escape:escapeHTML,today:()=> '2026-12-04',document:{querySelector:selector=>selector==='#fee-review-panel'?panel:null}});vm.runInContext(source,runtime);
 const flow=runtime.initFeeReview({billAutofill,modal(_title,html){if(panel)panel.isConnected=false;panel=makePanel();panel.innerHTML=html;},council:()=>COUNCILS[councilId],getIdentityScope:()=>scope,hasStorageConsent:()=>storage,toast:message=>toasts.push(message),onSave:async(...args)=>{calls.push(structuredClone(args));return onSave(...args);}});
 return {flow,calls,toasts,setScope:value=>scope=value,setCouncil:value=>councilId=value,get panel(){return panel;},get form(){return panel.nodes['#fee-review-form'];},click:id=>panel.nodes['#'+id].events.click(),submit:()=>panel.nodes['#fee-review-form'].events.submit({preventDefault(){}}),error:()=>panel.nodes['#fee-error']?.textContent};
}
function fill(h,values){for(const [key,value]of Object.entries(values)){const field=h.form.elements[key];if(typeof value==='boolean')field.checked=value;else field.value=value;}}
function prepare(h){fill(h,{principalPence:'40.00',statedTotalPence:'100.00',paymentsPence:'20.00',sourceLabel:'Synthetic notice',sourceDate:'2026-12-01'});h.click('fee-add');fill(h,{feeLabel0:'Recovery charge as printed',feeAmount0:'60.00',feeDisputed0:true,feeReason0:'This differs from the earlier notice.'});h.click('fee-prepare');fill(h,{reviewed:true});}
test('resident prepares itemisation and exact disputed request then saves tab-only or encrypted with separate consent',async()=>{
 for(const secure of [false,true]){const h=harness({identity:secure?scopeA:null,storage:secure});h.flow.open();prepare(h);assert.match(h.panel.nodes['#fee-summary'].textContent,/exceed the copied principal/);assert.match(h.panel.nodes['#fee-summary'].textContent,/not been deducted/);await h.submit();assert.equal(h.calls.length,1);const [item,meta]=h.calls[0];assert.equal(meta.storageConsent,secure);assert.equal(meta.identityScope,secure?scopeA:null);assert.equal(item.issue.facts.intent,'challenge');assert.match(item.issue.draft,/I dispute this entry/);assert.equal(model.feeReviewFromCase(item).paymentsPence,2000);assert.match(h.toasts[0],secure?/saved securely/:/tab only/);}
});
test('unknown figures save as unknown, invalid amounts and missing disputed reasons cannot be prepared or saved',async()=>{
 const h=harness();h.flow.open();h.click('fee-prepare');fill(h,{reviewed:true});await h.submit();assert.equal(model.feeReviewFromCase(h.calls[0][0]).principalPence,null);
 const bad=harness();bad.flow.open();prepare(bad);fill(bad,{feeReason0:''});bad.click('fee-prepare');assert.match(bad.error(),/disputed entry needs a reason/);fill(bad,{reviewed:true});await bad.submit();assert.equal(bad.calls.length,0);fill(bad,{feeReason0:'Synthetic reason',principalPence:'-1'});bad.click('fee-prepare');assert.match(bad.error(),/no currency symbol/);assert.equal(bad.calls.length,0);
});
test('failed saves retain exact edited request and all figures without claiming saved',async()=>{
 const h=harness({onSave:async()=>false});h.flow.open();prepare(h);fill(h,{draft:'My exact synthetic wording',reviewed:true});await h.submit();assert.equal(h.form.elements.draft.value,'My exact synthetic wording');assert.equal(h.form.elements.feeAmount0.value,'60.00');assert.match(h.error(),/not confirmed/);assert.equal(h.toasts.length,0);
});
test('row changes preserve draft text and invalidate review; rereview required before save',async()=>{
 const h=harness();h.flow.open();prepare(h);fill(h,{draft:'Edited draft retained',reviewed:true});h.click('fee-add');assert.equal(h.form.elements.draft.value,'Edited draft retained');assert.equal(h.form.elements.reviewed.checked,false);h.click('fee-remove-1');assert.equal(h.form.elements.draft.value,'Edited draft retained');await h.submit();assert.match(h.error(),/Review the copied figures/);assert.equal(h.calls.length,0);
});
test('stale identity or council cannot save and late old-session response cannot redraw a new form',async()=>{
 for(const change of [h=>h.setScope(scopeB),h=>h.setCouncil('southwark'),h=>h.flow.clear()]){const h=harness();h.flow.open();prepare(h);const submit=h.form.events.submit;change(h);await submit({preventDefault(){}});assert.equal(h.calls.length,0);}
 let release;const h=harness({onSave:()=>new Promise(resolve=>release=resolve)});h.flow.open();prepare(h);const pending=h.submit();h.setScope(scopeB);h.flow.open();const newPanel=h.panel;release(true);await pending;assert.equal(h.panel,newPanel);assert.equal(h.form.elements.draft.value,'');assert.equal(h.toasts.length,0);
});
test('malformed saved notes remain untouched and no overwrite form is exposed',()=>{
 const value={...model.freshFeeReview('newham'),sourceLabel:'Synthetic notice'},item=model.feeReviewCase(value,model.feeReviewDraft(value,'Newham'),null,'synthetic-fee');item.notes+='\nManual note that must not be lost';const before=structuredClone(item),h=harness();assert.equal(h.flow.open(item),false);assert.match(h.panel.innerHTML,/has not been changed/);assert.match(h.panel.innerHTML,/Manual note that must not be lost/);assert.equal(h.form,undefined);assert.deepEqual(item,before);
});
test('completed fee case explicitly reopens without altering history or its prior outcome',async()=>{
 const value={...model.freshFeeReview('newham'),checkDate:'2026-12-12'},item={...model.feeReviewCase(value,model.feeReviewDraft(value,'Newham'),null,'synthetic-fee'),status:'Done',logs:[{date:'2026-12-01',text:'Synthetic original contact'}]},h=harness();h.flow.open(item);fill(h,{reviewed:true});await h.submit();assert.match(h.error(),/Reopen/);fill(h,{reopen:true,reviewed:true});await h.submit();assert.equal(h.calls[0][0].status,'Needs you');assert.deepEqual(h.calls[0][0].logs,item.logs);assert.equal(h.calls[0][1].reopen,true);assert.equal(item.status,'Done');
});

test('fee dispute selector separates Southwark hardship, liability, address and court-cost routes without changing the draft',()=>{
 const h=harness();h.setCouncil('southwark');h.flow.open();prepare(h);const draft=h.form.elements.draft.value,node=h.panel.nodes['#fee-dispute-route'];
 for(const [kind,fragment]of [['earningsHardship','deducting-your-earnings'],['liability',COUNCILS.southwark.disputeGuidance.routes.liability.url],['address',COUNCILS.southwark.disputeGuidance.routes.address.url],['courtCosts',COUNCILS.southwark.contact]]){node.value=kind;node.events.change({target:node});const html=h.panel.nodes['#fee-route-detail'].innerHTML;assert(html.includes(fragment));assert.match(html,/does not send the draft/);assert.equal(h.form.elements.draft.value,draft);}
 node.value='earningsHardship';node.events.change({target:node});assert.match(h.panel.nodes['#fee-route-detail'].innerHTML,/not a liability, discount, court-cost or address-change appeal/);
});
test('Newham fee route explains court-cost and tribunal limits and requires local preparation before tribunal handoff',()=>{
 const h=harness();h.flow.open();prepare(h);assert(!h.panel.innerHTML.includes('value="earningsHardship"'));assert.match(h.panel.innerHTML,/does not cover nonpayment court costs/);const node=h.panel.nodes['#fee-dispute-route'];node.value='tribunal';node.events.change({target:node});const html=h.panel.nodes['#fee-route-detail'].innerHTML;assert.match(html,/cannot deal with liability orders or payment disputes/);assert.match(html,/cannot save a partial application/);assert.match(html,/download it below before opening/);assert(h.panel.nodes['#fee-download-preparation']);assert.equal(h.calls.length,0);
});


test('reviewed bill picker changes only allowed current controls, clears review and never saves or overwrites the request',()=>{
 const bindings=[],h=harness({billAutofill:{bind(options){bindings.push(options);return {clear(){}};}}});h.flow.open();const binding=bindings.at(-1),form=h.form;
 assert(binding);assert.equal(binding.councilId,'newham');assert.deepEqual(Array.from(binding.targets,target=>target.field),Object.keys({"accountReference": "SYN-FEE-REF"}));
 if(form.elements.draft)form.elements.draft.value='Exact synthetic request retained';form.elements.reviewed.checked=true;const original=binding.read();
 assert.equal(binding.apply({"accountReference": "SYN-FEE-REF"}),true);for(const [key,value]of Object.entries({"accountReference": "SYN-FEE-REF"}))assert.equal(form.elements[key].value,value);
 assert.equal(form.elements.reviewed.checked,false);if(form.elements.draft)assert.equal(form.elements.draft.value,'Exact synthetic request retained');assert.equal(h.calls.length,0);
 assert.equal(binding.apply({deadline:'2026-12-09'}),false);assert.notEqual(binding.read().__form,original.__form);
 h.setScope(scopeB);const retained=binding.read();assert.equal(binding.apply({"accountReference": "SYN-FEE-REF"}),false);assert.deepEqual(binding.read(),retained);assert.equal(h.calls.length,0);
});

test('appeal route changes expose the matching council payment note without changing fee facts or draft',()=>{
 for(const id of ['newham','southwark']){
  const h=harness();h.setCouncil(id);h.flow.open();prepare(h);
  const before=Object.fromEntries(Object.entries(h.form.elements).map(([k,v])=>[k,v.value]));
  const selector=h.panel.nodes['#fee-dispute-route'];
  for(const key of ['liability','discount','tribunal']){selector.value=key;selector.events.change({target:selector});const html=h.panel.nodes['#fee-route-detail'].innerHTML;assert(html.includes(escapeHTML(COUNCILS[id].moveRecoveryGuidance.paymentNote)));assert.match(html,/not a hold/);assert.match(html,/For banding or another decision/);}
  selector.value='address';selector.events.change({target:selector});assert.doesNotMatch(h.panel.nodes['#fee-route-detail'].innerHTML,/Payments while a decision is reviewed/);
  assert.deepEqual(Object.fromEntries(Object.entries(h.form.elements).map(([k,v])=>[k,v.value])),before);assert.equal(h.calls.length,0);
 }
});
