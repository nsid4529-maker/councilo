import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {escapeHTML} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';
const source=fs.readFileSync(new URL('../dist/moving-ui.js',import.meta.url),'utf8'),scopeA='a'.repeat(64),scopeB='b'.repeat(64);
const saved=councilId=>({identityScope:scopeA,revision:'profile-v1',councilId,address:'Flat 1\nSynthetic Road',postcode:'E1 1AA',accountReference:'SYNTHETIC-REF'});
function harness({fetchReference=({councilId})=>saved(councilId)}={}){
 let scope=scopeA;const calls=[];
 const element=()=>({value:'',checked:false,disabled:false,textContent:'',addEventListener(type,fn){this[type]=fn;},closest:()=>null});
 const form={elements:Object.fromEntries(Object.entries({fromCouncil:'newham',toCouncil:'southwark',oldAddress:'1 Old Synthetic Road',oldPostcode:'E1 1AA',newAddress:'2 New Synthetic Road',newPostcode:'SE1 1AA',oldAccountReference:'',newAccountReference:''}).map(([name,value])=>[name,{...element(),name,value}])),addEventListener(type,fn){this[type]=fn;}};
 const hosts={},buttons={};for(const side of ['old','new']){const host={textContent:'',html:'',replaceChildren(){this.html='';this.textContent='';},set innerHTML(value){this.html=value;this.confirm=element();this.confirm.closest=()=>host;this.apply=element();this.status=element();},querySelector(selector){return selector==='[data-reference-confirm]'?this.confirm:selector==='[data-reference-apply]'?this.apply:this.status;}};hosts[side]=host;buttons[side]={...element(),dataset:{referenceSide:side}};}
 const panel={isConnected:true,querySelector(selector){return selector==='#moving-details'?form:hosts[/"(old|new)"/.exec(selector)?.[1]];},querySelectorAll:selector=>selector==='[data-reference-side]'?Object.values(buttons):Object.values(hosts)};
 const context={identityScope:scopeA,panel,busy:false};
 for(const input of Object.values(form.elements))input.dispatchEvent=()=>form.input({target:input});
 const runtime=vm.createContext({context,COUNCILS,structuredClone,escape:escapeHTML,Event,getIdentityScope:()=>scope,getSavedReference:async args=>{calls.push(args);return await fetchReference(args);},document:{}});
 vm.runInContext(source.slice(codeIndex(source,' let active=null;'),codeIndex(source,' function open('))+source.slice(codeIndex(source,' function wireReferences('),codeIndex(source,' function legHTML('))+'\nactive=context;wireReferences(context);',runtime);
 return{context,form,hosts,buttons,calls,load:side=>buttons[side].click(),confirm:side=>{hosts[side].confirm.checked=true;form.change({target:hosts[side].confirm});return hosts[side].apply.click();},edit:(name,value)=>{form.elements[name].value=value;form.elements[name].dispatchEvent();},scope:value=>scope=value};
}
test('reference reuse shows both properties and council, accepts multiline address, and copies only after explicit confirmation and second read',async()=>{
 const h=harness();await h.load('old');assert.equal(h.calls.length,1);assert.equal(h.form.elements.oldAccountReference.value,'');for(const text of ['Newham','1 Old Synthetic Road','Flat 1\nSynthetic Road','SYNTHETIC-REF'])assert(h.hosts.old.html.includes(text));await h.hosts.old.apply.click();assert.equal(h.calls.length,1);assert.match(h.hosts.old.status.textContent,/Confirm/);await h.confirm('old');assert.equal(h.calls.length,2);assert.equal(h.form.elements.oldAccountReference.value,'SYNTHETIC-REF');assert.equal(h.form.elements.newAccountReference.value,'');assert.match(h.hosts.old.textContent,/No council form/);
});
test('old and new references use their explicitly selected council and never replace an existing value',async()=>{
 const h=harness();h.form.elements.oldAccountReference.value='Typed reference';await h.load('old');assert.equal(h.calls.length,0);assert.equal(h.form.elements.oldAccountReference.value,'Typed reference');await h.load('new');assert.equal(h.calls[0].councilId,'southwark');await h.confirm('new');assert.equal(h.form.elements.newAccountReference.value,'SYNTHETIC-REF');assert.equal(h.form.elements.oldAccountReference.value,'Typed reference');
});
test('reference removal or address/council edits while a request is pending are not undone by its response',async()=>{
 for(const mode of ['removed','address','council']){let release;const h=harness({fetchReference:()=>new Promise(resolve=>release=resolve)});const request=h.load('old');if(mode==='removed'){h.edit('oldAccountReference','Typed then removed');h.edit('oldAccountReference','');}if(mode==='address')h.edit('oldAddress','Changed address');if(mode==='council')h.edit('fromCouncil','southwark');release(saved('newham'));await request;assert.equal(h.form.elements.oldAccountReference.value,'');assert.equal(h.hosts.old.html,'');}
});
test('identity/form changes during confirmation and changed saved revision cannot copy stale references',async()=>{
 for(const mode of ['identity','form','revision']){let release,count=0;const h=harness({fetchReference:args=>++count===1?saved(args.councilId):new Promise(resolve=>release=resolve)});await h.load('old');const applying=h.confirm('old');if(mode==='identity')h.scope(scopeB);if(mode==='form')h.edit('oldAccountReference','New typed value');release({...saved('newham'),revision:mode==='revision'?'profile-v2':'profile-v1'});await applying;assert.equal(h.form.elements.oldAccountReference.value,mode==='form'?'New typed value':'');if(mode==='revision')assert.match(h.hosts.old.status.textContent,/changed/);}
});
test('missing identity/address/reference or malformed reference never gets silently reused',async()=>{
 const missingAddress=harness();missingAddress.form.elements.oldAddress.value='';await missingAddress.load('old');assert.equal(missingAddress.calls.length,0);const unsigned=harness();unsigned.scope(null);await unsigned.load('old');assert.equal(unsigned.calls.length,0);
 for(const result of [null,{...saved('newham'),accountReference:'bad\nreference'},{...saved('newham'),identityScope:scopeB}]){const h=harness({fetchReference:()=>result});await h.load('old');assert.equal(h.form.elements.oldAccountReference.value,'');assert.equal(h.hosts.old.html,'');}
});
