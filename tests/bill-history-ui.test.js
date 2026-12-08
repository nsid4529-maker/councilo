import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/bill-history-model.js';
import {COUNCILS} from '../dist/councils.js';
import {escapeHTML} from '../dist/model.js';
const source=fs.readFileSync(new URL('../dist/bill-history-ui.js',import.meta.url),'utf8').replace(/^import\s[\s\S]*?;\s*/gm,'').replace('export function initBillHistory','function initBillHistory'),scopeA='a'.repeat(64),scopeB='b'.repeat(64);
const decode=value=>String(value||'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
function harness({billAutofill,identity=scopeA,storage=false,onSave=async()=>true}={}){
 let panel,scope=identity,councilId='newham';const calls=[],toasts=[];
 const node=()=>({value:'',checked:false,disabled:false,textContent:'',events:{},addEventListener(type,callback){this.events[type]=callback;}});
 function makePanel(){return {isConnected:true,nodes:{},replaceChildren(){this.cleared=true;this.nodes={};},querySelector(selector){return this.nodes[selector]||null;},get innerHTML(){return this.html;},set innerHTML(html){this.html=html;this.nodes={};for(const [,id]of html.matchAll(/id="([^"]+)"/g))this.nodes['#'+id]=node();const form=this.nodes['#bill-history-form'];if(!form)return;form.elements={};for(const [,name,attrs]of html.matchAll(/<input name="([^"]+)"([^>]*)>/g)){const el=node();el.name=name;el.value=decode(attrs.match(/value="([^"]*)"/)?.[1]||'');el.checked=/\bchecked\b/.test(attrs);el.disabled=/\bdisabled\b/.test(attrs);form.elements[name]=el;}for(const [,name,text]of html.matchAll(/<textarea name="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g)){const el=node();el.name=name;el.value=decode(text);form.elements[name]=el;}for(const [,name,options] of html.matchAll(/<select name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){const el=node();el.name=name;const values=[...options.matchAll(/<option value="([^"]*)"([^>]*)>/g)];el.value=(values.find(item=>item[2].includes('selected'))||values[0])[1];form.elements[name]=el;}form.querySelectorAll=()=>Object.values(form.elements);form.reportValidity=()=>true;}};}
 const runtime=vm.createContext({...model,structuredClone,crypto:{randomUUID:(()=>{let i=0;return ()=>`10000000-0000-4000-8000-${String(++i).padStart(12,'0')}`;})()},escape:escapeHTML,today:()=> '2026-12-04',document:{querySelector:selector=>selector==='#bill-history-panel'?panel:null}});vm.runInContext(source,runtime);
 const flow=runtime.initBillHistory({billAutofill,modal(_title,html){if(panel)panel.isConnected=false;panel=makePanel();panel.innerHTML=html;},council:()=>COUNCILS[councilId],getIdentityScope:()=>scope,hasStorageConsent:()=>storage,toast:message=>toasts.push(message),onSave:async(...args)=>{calls.push(structuredClone(args));return onSave(...args);}});
 return {flow,calls,toasts,setScope:value=>scope=value,setCouncil:value=>councilId=value,get panel(){return panel;},get form(){return panel.nodes['#bill-history-form'];},click:id=>panel.nodes['#'+id].events.click(),submit:(action='add')=>panel.nodes['#bill-history-form'].events.submit({preventDefault(){},submitter:{value:action}}),error:()=>panel.nodes['#bill-history-error']?.textContent};
}
function fill(h,values){for(const [key,value]of Object.entries(values)){const field=h.form.elements[key];if(typeof value==='boolean')field.checked=value;else field.value=value;}}
function prepare(h,extra={}){fill(h,{accountReference:'SYNTHETIC',taxYear:'2026/2027',issueDate:'2026-11-01',amount:'1200',reference:'SYNTHETIC-BILL',reviewed:true,...extra});}
test('bill save requires explicit review and preserves unknowns without an account write',async()=>{const h=harness();h.flow.open();prepare(h,{amount:'',reviewed:false});await h.submit();assert.equal(h.calls.length,0);fill(h,{reviewed:true});await h.submit();assert.equal(h.calls.length,1);assert.equal(h.calls[0][0].billHistory.entries[0].amountPence,null);assert.equal(h.calls[0][1].storageConsent,false);assert.match(h.panel.innerHTML,/never added together/);});
test('failed bill save retains edited fields for retry, stale resident cannot save',async()=>{let success=false;const h=harness({onSave:async()=>success});h.flow.open();prepare(h);await h.submit();assert.match(h.error(),/not confirmed/);assert.equal(h.form.elements.reference.value,'SYNTHETIC-BILL');h.setScope(scopeB);await h.submit();assert.equal(h.calls.length,1);h.setScope(scopeA);success=true;await h.submit();assert.equal(h.calls.length,2);assert.equal(h.calls[0][0].id,h.calls[1][0].id);});
test('a final bill can be reviewed after an explicitly selected comparison; provisional alone cannot finish',async()=>{const h=harness();h.flow.open();prepare(h);await h.submit();assert(!h.panel.innerHTML.includes('Mark this comparison reviewed'));prepare(h,{kind:'final',reference:'FINAL',amount:'1000',replacesId:h.calls[0][0].billHistory.entries[0].id});await h.submit();assert.match(h.panel.innerHTML,/printed total changed by/);fill(h,{reviewed:true});await h.submit('finish');assert.equal(h.calls.at(-1)[0].status,'Done');assert.equal(h.calls.at(-1)[0].billHistory.entries.length,2);});
test('finish or check-date action cannot discard a partly typed replacement bill',async()=>{const h=harness();h.flow.open();prepare(h,{kind:'final'});await h.submit();fill(h,{reference:'UNSAVED REPLACEMENT',amount:'950',reviewed:true});await h.submit('finish');assert.equal(h.calls.length,1);assert.match(h.error(),/still unsaved/);assert.equal(h.form.elements.reference.value,'UNSAVED REPLACEMENT');await h.submit('check');assert.equal(h.calls.length,1);});
test('a provisional case can save only its check date without inventing another bill',async()=>{const h=harness();h.flow.open();prepare(h);await h.submit();const first=h.calls[0][0].billHistory.entries[0];fill(h,{checkDate:'2026-12-12',reviewed:true});await h.submit('check');assert.equal(h.calls.length,2);assert.equal(h.calls[1][0].checkDate,'2026-12-12');assert.equal(h.calls[1][0].status,'Needs you');assert.deepEqual(h.calls[1][0].billHistory.entries,[first]);});


test('reviewed bill picker changes only allowed current controls, clears review and never saves or overwrites the request',()=>{
 const bindings=[],h=harness({billAutofill:{bind(options){bindings.push(options);return {clear(){}};}}});h.flow.open();const binding=bindings.at(-1),form=h.form;
 assert(binding);assert.equal(binding.councilId,'newham');assert.deepEqual(Array.from(binding.targets,target=>target.field),Object.keys({"accountReference": "SYN-BILL-REF", "taxYear": "2026/2027", "issueDate": "2026-12-01", "amount": "1250.00"}));
 if(form.elements.draft)form.elements.draft.value='Exact synthetic request retained';form.elements.reviewed.checked=true;const original=binding.read();
 assert.equal(binding.apply({"accountReference": "SYN-BILL-REF", "taxYear": "2026/2027", "issueDate": "2026-12-01", "amount": "1250.00"}),true);for(const [key,value]of Object.entries({"accountReference": "SYN-BILL-REF", "taxYear": "2026/2027", "issueDate": "2026-12-01", "amount": "1250.00"}))assert.equal(form.elements[key].value,value);
 assert.equal(form.elements.reviewed.checked,false);if(form.elements.draft)assert.equal(form.elements.draft.value,'Exact synthetic request retained');assert.equal(h.calls.length,0);
 assert.equal(binding.apply({deadline:'2026-12-09'}),false);assert.notEqual(binding.read().__form,original.__form);
 h.setScope(scopeB);const retained=binding.read();assert.equal(binding.apply({"accountReference": "SYN-BILL-REF", "taxYear": "2026/2027", "issueDate": "2026-12-01", "amount": "1250.00"}),false);assert.deepEqual(binding.read(),retained);assert.equal(h.calls.length,0);
});


test('replacement bill copying locks the saved account/year, rejects mismatched sources and requires a fresh explicit bill type',async()=>{
 const bindings=[],h=harness({billAutofill:{bind(options){bindings.push(options);return {clear(){}};}}});h.flow.open();prepare(h);await h.submit();const original=structuredClone(h.calls[0][0]),binding=bindings.at(-1),history=original.billHistory;
 assert.deepEqual(Array.from(binding.targets,target=>target.field),['issueDate','amount']);
 assert.equal(binding.validateSource({metadata:{accountReference:history.accountReference,taxYear:history.taxYear}}),true);
 assert.equal(typeof binding.validateSource({metadata:{accountReference:'OTHER',taxYear:history.taxYear}}),'string');
 assert.equal(typeof binding.validateSource({metadata:{accountReference:history.accountReference,taxYear:'2025/2026'}}),'string');
 assert.equal(binding.apply({accountReference:'OTHER'}),false);assert.equal(h.form.elements.accountReference.value,history.accountReference);
 assert.equal(binding.apply({issueDate:'2026-12-02',amount:'1150.00'}),true);assert.equal(h.form.elements.kind.value,'');assert.equal(h.form.elements.reviewed.checked,false);
 fill(h,{reviewed:true});await h.submit();assert.equal(h.calls.length,1);assert.match(h.error(),/Choose the type printed/);
 fill(h,{kind:'revised',reference:'SYNTHETIC-REPLACEMENT',reviewed:true});await h.submit();assert.equal(h.calls.length,2);assert.deepEqual(h.calls[1][0].billHistory.entries[0],history.entries[0]);assert.equal(h.calls[1][0].billHistory.entries.length,2);assert.equal(h.calls[1][0].billHistory.entries[1].amountPence,115000);
});
