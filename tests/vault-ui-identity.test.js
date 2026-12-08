import test from 'node:test';
import assert from 'node:assert/strict';
import {initVault} from '../dist/vault-ui.js';
const a='a'.repeat(64),b='b'.repeat(64);
const reply=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
function harness(fetchImpl,billAutofill){
 const prior={document:globalThis.document,fetch:globalThis.fetch};let scope=a,selected='newham',panel,invalid=0;const calls=[];
 const element=()=>({isConnected:true,listeners:{},innerHTML:'',textContent:'',addEventListener(name,fn){this.listeners[name]=fn;},setAttribute(){},removeAttribute(){},remove(){this.removed=true;},scrollIntoView(){},querySelectorAll(){return [];}});
 const dialog=element(),title=element(),missing=element(),form=element(),editor=element(),revoke=element(),del=element(),error=element();form.elements=Object.fromEntries(['tenure','email','mobilePhone','homePhone','fullName','firstName','lastName','dateOfBirth','address','postcode','accountReference'].map(k=>[k,{value:'',dispatchEvent(){}}]));
 globalThis.document={addEventListener(){},querySelector:s=>s==='#dialog'?dialog:s==='#vault-panel'?(panel?.removed?null:panel):s==='#dialog-title'?title:s==='#vault-missing-details'?missing:null};
 globalThis.fetch=async(path,options)=>{calls.push({path,method:options.method||'GET'});return fetchImpl(path,options);};
 const flow=initVault({billAutofill,modal:()=>{panel=element();panel.querySelector=s=>({'#vault-form':form,'#vault-editor':editor,'#vault-revoke':revoke,'#vault-delete':del,'#vault-error':error}[s]||element());},close(){},toast(){},council:()=>({id:selected,name:selected,account:'https://example.test/'}),getIdentityScope:()=>scope,onSessionInvalid(){invalid++;}});
 return{flow,calls,revoke,form,error,scope(v){scope=v;},council(v){selected=v;},get panel(){return panel;},get invalid(){return invalid;},restore(){Object.assign(globalThis,prior);}};
}
test('profile refuses anonymous access before fetching and does not render another identity from either read',async()=>{
 let h=harness(async()=>{throw new Error('must not fetch');});try{h.scope(null);assert.equal(await h.flow.open(),false);assert.equal(h.calls.length,0);}finally{h.restore();}
 for(const mismatch of ['session','vault']){h=harness(async path=>reply(path==='/api/session'?{authenticated:true,storageAvailable:true,identityScope:mismatch==='session'?b:a}:{identityScope:b,revision:'r1',record:{accounts:{newham:{fullName:'FOREIGN SENTINEL'}},consent:{storage:true,agentRead:false}}}));try{await h.flow.open();assert.equal(h.invalid,1);assert(h.panel.removed);assert(!h.panel.innerHTML.includes('FOREIGN SENTINEL'));assert.equal(h.calls.length,mismatch==='session'?1:2);}finally{h.restore();}}
});
test('late profile read is discarded when the open workspace changes',async()=>{
 let release;const h=harness(async path=>path==='/api/session'?reply({authenticated:true,storageAvailable:true,identityScope:a}):await new Promise(resolve=>release=resolve));
 try{const opening=h.flow.open();while(!release)await new Promise(resolve=>setTimeout(resolve,0));h.scope(b);release(reply({identityScope:a,revision:'r1',record:null}));await opening;assert.equal(h.invalid,1);assert(h.panel.removed);}finally{h.restore();}
});
test('late profile mutation cannot render or retain old details inside the replacement workspace',async()=>{
 let release;const record={accounts:{newham:{fullName:'SYNTHETIC A'}},consent:{storage:true,agentRead:true}};const h=harness(async(path,options)=>options.method==='PUT'?await new Promise(resolve=>release=resolve):reply(path==='/api/session'?{authenticated:true,storageAvailable:true,identityScope:a}:{identityScope:a,revision:'r1',record}));
 try{await h.flow.open();assert.match(h.panel.innerHTML,/SYNTHETIC A/);h.revoke.listeners.click();while(!release)await new Promise(resolve=>setTimeout(resolve,0));h.scope(b);release(reply({identityScope:a,revision:'r2',record:{...record,consent:{storage:true,agentRead:false}}}));await new Promise(resolve=>setTimeout(resolve,0));assert.equal(h.invalid,1);assert(h.panel.removed);}finally{h.restore();}
});

for(const phase of ['read','write'])test(`late ${phase} failure also clears the former resident panel`,async()=>{
 let release;const record={accounts:{newham:{fullName:'SYNTHETIC OLD'}},consent:{storage:true,agentRead:true}};
 const h=harness(async(path,options)=>path==='/api/session'?reply({authenticated:true,storageAvailable:true,identityScope:a}):(phase==='read'||options.method==='PUT')?await new Promise(resolve=>release=resolve):reply({identityScope:a,revision:'r1',record}));
 try{const opening=h.flow.open();if(phase==='write'){await opening;h.revoke.listeners.click();}while(!release)await new Promise(resolve=>setTimeout(resolve,0));h.scope(b);release(new Response(JSON.stringify({error:'Unavailable'}),{status:503,headers:{'content-type':'application/json'}}));if(phase==='read')await opening;else await new Promise(resolve=>setTimeout(resolve,0));assert.equal(h.invalid,1);assert(h.panel.removed);}finally{h.restore();}
});

test('bill profile copy cannot leave a contradictory first/last name and does not save or enable agent consent',async()=>{
 let binding;const h=harness(async path=>reply(path==='/api/session'?{authenticated:true,storageAvailable:true,identityScope:a}:{identityScope:a,revision:'r1',record:null}),{bind:args=>{binding=args;return {clear(){}};}});
 try{await h.flow.open();h.form.elements.fullName.value='Synthetic Older Name';h.form.elements.firstName.value='Older';h.form.elements.address.value='Original synthetic address';const updates={fullName:'Synthetic Alex',address:'New synthetic address'};assert.equal(binding.apply(updates),false);assert.equal(h.form.elements.address.value,'Original synthetic address');assert.match(h.error.textContent,/separate first and last/);assert.equal(binding.read().firstName,'Older');h.form.elements.firstName.value='';assert.equal(binding.apply(updates),true);assert.equal(h.form.elements.fullName.value,'Synthetic Alex');assert.equal(h.form.elements.address.value,'New synthetic address');assert(h.calls.every(item=>item.method==='GET'));h.scope(b);assert.equal(binding.apply({address:'Foreign replacement'}),false);assert.equal(h.form.elements.address.value,'New synthetic address');}finally{h.restore();}
});
