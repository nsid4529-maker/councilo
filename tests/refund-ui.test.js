import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/refund-model.js';
import {COUNCILS} from '../dist/councils.js';
const source=fs.readFileSync(new URL('../dist/refund-ui.js',import.meta.url),'utf8').replace(/^import\s[\s\S]*?;\s*/gm,'').replace('export function initRefund','function initRefund');
const day='2026-12-04',scopeA='a'.repeat(64),scopeB='b'.repeat(64);
const decode=value=>String(value||'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
function harness({onSave=async()=>true,storage=false,identity=scopeA,reading=null,councilId='newham',routeExpired=false,billAutofill}={}){
 let panel,scope=identity,serial=0;const calls=[],toasts=[],council={id:'newham',name:'Newham',refundGuidance:{checkedAt:'2026-12-04',reviewAfter:'2027-01-04',url:'https://www.newham.gov.uk/moving',requestUrl:'https://www.newham.gov.uk/council-tax',note:'Synthetic guidance',automaticConditions:['moving','forwarding address','Direct Debit'],exclusions:[]}};
 if(councilId==='southwark'){Object.assign(council,structuredClone(COUNCILS.southwark));if(routeExpired)council.refundGuidance.routes.standard.reviewAfter='2026-12-03';}
 const node=()=>({value:'',checked:false,disabled:false,hidden:false,textContent:'',events:{},addEventListener(type,callback){this.events[type]=callback;}});
 function makePanel(){const p={isConnected:true,nodes:{},replaceChildren(){this.cleared=true;},querySelector(selector){return this.nodes[selector]||null;},get innerHTML(){return this.html;},set innerHTML(html){this.html=html;this.nodes={};for(const [,id] of html.matchAll(/id="([^"]+)"/g))this.nodes['#'+id]=node();const form=this.nodes['#refund-form'];form.elements={};for(const [,name,attrs]of html.matchAll(/<input name="([^"]+)"([^>]*)>/g)){const el=node();el.name=name;el.value=decode(attrs.match(/value="([^"]*)"/)?.[1]||'');el.checked=/\bchecked\b/.test(attrs);el.disabled=/\bdisabled\b/.test(attrs);form.elements[name]=el;}for(const [,name,options] of html.matchAll(/<select name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){const el=node();el.name=name;const values=[...options.matchAll(/<option value="([^"]+)"([^>]*)>/g)];el.value=(values.find(item=>item[2].includes('selected'))||values[0])[1];form.elements[name]=el;}for(const el of Object.values(form.elements))el.dispatchEvent=event=>el.events[event.type]?.({target:el});form.reportValidity=()=>form.elements.confirmed.checked;form.querySelectorAll=()=>Object.values(form.elements);}};return p;}
 // Imported model functions run outside the VM; pin their default clock too.
 const transitionRefund=(previous,action,input,now=day)=>model.transitionRefund(previous,action,input,now);
 const runtime=vm.createContext({...model,transitionRefund,URL,structuredClone,Event,crypto:{randomUUID:()=>`synthetic-refund-${++serial}`},escape:input=>String(input??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),today:()=>day,document:{querySelector:selector=>selector==='#refund-panel'?panel:null}});
 vm.runInContext(source,runtime);
 const flow=runtime.initRefund({billAutofill,modal(){if(panel)panel.isConnected=false;panel=makePanel();},council:()=>council,getIdentityScope:()=>scope,getReading:()=>reading,hasStorageConsent:()=>storage,toast:message=>toasts.push(message),onSave:async(...args)=>{calls.push(structuredClone(args));return onSave(...args);}});
 return {flow,calls,toasts,setScope:value=>{scope=value;},setCouncil:value=>{council.id=value;},get panel(){return panel;},get form(){return panel.nodes['#refund-form'];},submit:async()=>panel.nodes['#refund-form'].events.submit({preventDefault(){}}),error:()=>panel.nodes['#refund-error'].textContent};
}
function fill(h,values={}){Object.assign(values,{confirmed:true});for(const [key,value]of Object.entries(values)){const field=h.form.elements[key];if(typeof value==='boolean')field.checked=value;else field.value=value;}}
const credit={accountReference:'SYNTHETIC',taxYear:'2026/2027',sourceKind:'resident',sourceReference:'Synthetic credit record',sourceDate:'2026-12-01',creditPence:'125.00',requestedPence:'125.00',action:'review'};

test('unknown credit can be kept in this tab; explicit secure permission is passed separately',async()=>{
 const h=harness({identity:null});assert.equal(h.flow.open(),true);fill(h);await h.submit();assert.equal(h.calls.length,1);assert.equal(h.calls[0][1].storageConsent,false);assert.equal(h.calls[0][1].identityScope,null);assert.equal(h.calls[0][0].refund.creditPence,null);assert.match(h.toasts[0],/tab only/);
 const secure=harness({storage:true});secure.flow.open();assert.equal(secure.form.elements.storageConsent.checked,true);assert.equal(secure.form.elements.storageConsent.disabled,true);fill(secure);await secure.submit();assert.equal(secure.calls[0][1].storageConsent,true);
});
test('reviewed request remains unsent and failed persistence preserves entered details for retry',async()=>{
 let succeeds=false;const h=harness({onSave:async()=>succeeds});h.flow.open();fill(h,credit);await h.submit();assert.match(h.error(),/not saved/);assert.equal(h.form.elements.sourceReference.value,'Synthetic credit record');assert.equal(h.calls[0][0].refund.sentOn,'');assert.equal(h.calls[0][0].refund.reviewedOn,day);
 succeeds=true;await h.submit();assert.equal(h.calls.length,2);assert.equal(h.calls[0][0].id,h.calls[1][0].id);assert.match(h.panel.innerHTML,/Reviewed request text — not sent/);assert.match(h.panel.innerHTML,/Amount prepared to request — not sent/);
});
test('delayed A save cannot redraw B or clear its controls',async()=>{
 let release,started;const waiting=new Promise(resolve=>{started=resolve;});const h=harness({onSave:()=>{started();return new Promise(resolve=>{release=resolve;});}});h.flow.open();fill(h,credit);const saving=h.submit();await waiting;h.setScope(scopeB);h.flow.open();const newPanel=h.panel;release(true);await saving;assert.equal(h.panel,newPanel);assert.equal(h.form.elements.accountReference.value,'');assert.equal(h.toasts.length,0);assert.equal(h.calls[0][1].identityScope,scopeA);
});
test('scope change blocks stale submit before callback; clearing panel also stops writes',async()=>{
 const h=harness();h.flow.open();fill(h,credit);h.setScope(scopeB);await h.submit();assert.equal(h.calls.length,0);h.setScope(scopeA);h.flow.clear();await h.submit();assert.equal(h.calls.length,0);
});
test('saved reading is labelled suggestion, never auto-approved or converted from all-years credit',()=>{
 const reading={council:'newham',accountReference:'SYNTHETIC',taxYear:'2026/2027',currentYearBalancePence:-12500,allYearsBalancePence:-20000,source:'newham-portal',retrievedAt:'2026-12-01T12:00:00Z'};
 const h=harness({reading});h.flow.open();assert.equal(h.form.elements.creditPence.value,'');assert.match(h.panel.innerHTML,/suggests a £125.00/);h.panel.nodes['#refund-use-reading'].events.click();assert.equal(h.form.elements.creditPence.value,'125.00');assert.equal(h.form.elements.requestedPence.value,'');assert.equal(h.form.elements.confirmed.checked,false);
 const allYears=harness({reading:{...reading,currentYearBalancePence:null}});allYears.flow.open();assert.equal(allYears.panel.nodes['#refund-use-reading'],undefined);
});
test('editing reviewed request cannot silently send earlier facts; no bank input exists',async()=>{
 const value=model.transitionRefund(model.freshRefund('newham'),'review',{accountReference:'SYNTHETIC',taxYear:'2026/2027',sourceKind:'resident',sourceReference:'Synthetic',sourceDate:'2026-12-01',creditPence:12500,requestedPence:12500},day);
 const saved=model.refundCase(value,null,'synthetic-case',day),h=harness();h.flow.open(saved);fill(h,{action:'sent',eventDate:day,accountReference:'CHANGED'});await h.submit();assert.match(h.error(),/changed/);assert.equal(h.calls.length,0);assert.equal(Object.keys(h.form.elements).some(key=>/bank|iban|sortCode/i.test(key)),false);
});
test('mixed balances display separately, suppress credit copy and require council allocation confirmation before manual review',async()=>{
 const reading={council:'newham',accountReference:'SYNTHETIC',taxYear:'2026/2027',currentYearBalancePence:-10000,allYearsBalancePence:50000,arrearsPence:60000,source:'newham-portal',retrievedAt:'2026-12-01T12:00:00Z'};
 const h=harness({reading});h.flow.open();assert.equal(h.panel.nodes['#refund-use-reading'],undefined);assert.match(h.panel.innerHTML,/£100.00 credit/);assert.match(h.panel.innerHTML,/£500.00 debit/);assert.match(h.panel.innerHTML,/£600.00 debit/);assert.match(h.panel.innerHTML,/Account review enquiry — editable, not sent/);assert.equal(h.form.elements.creditPence.value,'');
 fill(h,{...credit,creditPence:'100.00',requestedPence:'100.00'});await h.submit();assert.equal(h.calls.length,0);assert.match(h.error(),/allocation/);
 fill(h,{allocationConfirmed:true});await h.submit();assert.equal(h.calls.length,1);assert.equal(h.calls[0][0].refund.sentOn,'');assert.equal(h.calls[0][0].refund.requestedPence,10000);
});
test('unknown overall balance requires explicit separate review, while unknown amounts remain saveable without review',async()=>{
 const reading={council:'newham',accountReference:'SYNTHETIC',taxYear:'2026/2027',currentYearBalancePence:-10000,allYearsBalancePence:null,source:'newham-portal',retrievedAt:'2026-12-01T12:00:00Z'};
 const h=harness({reading});h.flow.open();assert.equal(h.panel.nodes['#refund-use-reading'],undefined);assert.match(h.panel.innerHTML,/overall balance is not recorded/);fill(h,{accountReference:'SYNTHETIC',taxYear:'2026/2027'});await h.submit();assert.equal(h.calls[0][0].refund.creditPence,null);
 fill(h,credit);await h.submit();assert.equal(h.calls.length,1);assert.match(h.error(),/allocation/);fill(h,{allocationConfirmed:true});h.form.elements.creditPence.events.input();assert.equal(h.form.elements.allocationConfirmed.checked,false);fill(h,{allocationConfirmed:true});await h.submit();assert.equal(h.calls.length,2);
});
test('allocation guard applies to the relevant account and catches reading changes before recording a request',async()=>{
 const reading={council:'newham',accountReference:'OTHER',taxYear:'2026/2027',currentYearBalancePence:-10000,allYearsBalancePence:50000,source:'newham-portal',retrievedAt:'2026-12-01T12:00:00Z'};
 const h=harness({reading});h.flow.open();fill(h,credit);await h.submit();assert.equal(h.calls.length,1);reading.accountReference='SYNTHETIC';fill(h,{action:'sent',eventDate:day,allocationConfirmed:true});await h.submit();assert.equal(h.calls.length,1);assert.match(h.error(),/balance changed/);
});

test('Southwark route choice opens only the selected verified entry and never collects financial evidence',async()=>{
 const h=harness({councilId:'southwark'});h.flow.open();assert.equal(h.form.elements.routeKind.value,'unknown');assert.doesNotMatch(h.panel.innerHTML,/refundrequest\.myforms/);assert.doesNotMatch(h.panel.nodes['#refund-route-panel'].innerHTML,/refundrequest\.myforms/);
 for(const [choice,key] of [['standard','standard'],['overpaid','overpaid'],['deceased','deceased'],['company','company'],['no-uk-bank','noUKBank']]){h.form.elements.routeKind.value=choice;h.form.elements.confirmed.checked=true;h.form.elements.routeKind.events.change();const html=h.panel.nodes['#refund-route-panel'].innerHTML;assert(html.includes(COUNCILS.southwark.refundGuidance.routes[key].url));assert.match(html,/does not submit/);assert.equal(h.form.elements.confirmed.checked,false);}
 assert.equal(Object.keys(h.form.elements).some(key=>/bank|iban|sortCode|probate/i.test(key)),false);
 fill(h,{...credit,routeKind:'deceased'});await h.submit();assert.equal(h.calls[0][0].refund.routeKind,'deceased');assert.equal(h.calls[0][0].refund.sentOn,'');const reopened=harness({councilId:'southwark'});reopened.flow.open(h.calls[0][0]);assert.equal(reopened.form.elements.routeKind.value,'deceased');
});
test('unknown or stale Southwark route remains a draft and failed saves retain the chosen exception',async()=>{
 const h=harness({councilId:'southwark'});h.flow.open();fill(h,credit);await h.submit();assert.equal(h.calls.length,0);assert.match(h.error(),/route/);fill(h,{action:'save'});await h.submit();assert.equal(h.calls[0][0].refund.routeKind,'unknown');assert.equal(h.calls[0][0].refund.reviewedOn,'');
 const expired=harness({councilId:'southwark',routeExpired:true});expired.flow.open();fill(expired,{...credit,routeKind:'standard'});await expired.submit();assert.equal(expired.calls.length,0);assert.match(expired.error(),/source review/);
 const failed=harness({councilId:'southwark',onSave:async()=>false});failed.flow.open();fill(failed,{...credit,routeKind:'company'});await failed.submit();assert.equal(failed.form.elements.routeKind.value,'company');assert.match(failed.error(),/not saved/);
});
test('Southwark route never bypasses mixed balance checks or stale council context',async()=>{
 const reading={council:'southwark',accountReference:'SYNTHETIC',taxYear:'2026/2027',currentYearBalancePence:-12500,allYearsBalancePence:40000,arrearsPence:52500,source:'southwark-portal',retrievedAt:'2026-12-01T12:00:00Z'};
 const h=harness({councilId:'southwark',reading});h.flow.open();fill(h,{...credit,routeKind:'overpaid'});await h.submit();assert.equal(h.calls.length,0);assert.match(h.error(),/allocation/);fill(h,{allocationConfirmed:true});h.form.elements.routeKind.value='deceased';h.form.elements.routeKind.events.change();assert.equal(h.form.elements.allocationConfirmed.checked,false);
 fill(h,{allocationConfirmed:true});h.setCouncil('newham');await h.submit();assert.equal(h.calls.length,0);
});
test('legacy Southwark recorded requests retain absent route and their exact history',async()=>{
 const {action,confirmed,...facts}=credit;let value=model.transitionRefund(model.freshRefund('southwark'),'review',{...facts,creditPence:12500,requestedPence:12500,routeKind:'standard'},day);value=model.transitionRefund(value,'sent',{date:day},day);delete value.routeKind;const saved=model.refundCase(value,null,'synthetic-case',day);saved.logs.push({date:day,text:'Prior resident history'});const h=harness({councilId:'southwark'});h.flow.open(saved);assert.match(h.panel.nodes['#refund-route-panel'].innerHTML,/older recorded request/);fill(h,{checkDate:'2026-12-10'});await h.submit();assert.equal(Object.hasOwn(h.calls[0][0].refund,'routeKind'),false);assert.equal(h.calls[0][0].refund.sentOn,day);assert.equal(h.calls[0][0].logs[0].text,saved.logs[0].text);assert.deepEqual(h.calls[0][1].originalCase,saved);
});


test('bill reuse copies only account/year, leaves credit unknown and requires renewed review',()=>{const bindings=[],h=harness({billAutofill:{bind:config=>{bindings.push(config);return {clear(){}};}}});h.flow.open();h.form.elements.confirmed.checked=true;assert(bindings[0].apply({accountReference:'SYNTHETIC-BILL',taxYear:'2026/2027'}));assert.equal(h.form.elements.creditPence.value,'');assert.equal(h.form.elements.requestedPence.value,'');assert.equal(h.form.elements.confirmed.checked,false);assert.equal(bindings[0].apply({creditPence:'120.00'}),false);h.setScope(scopeB);assert.equal(bindings[0].apply({accountReference:'WRONG'}),false);});
