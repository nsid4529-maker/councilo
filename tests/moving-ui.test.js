import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {movingReportTracks} from '../dist/moving-model.js';
const source=fs.readFileSync(new URL('../dist/moving-ui.js',import.meta.url),'utf8');
// Exercise shipped async save/clear/identity checks with a synthetic dialog.
function harness(){
 let scope='a'.repeat(64),secure=false,resolve,wait=false;const calls=[],renders=[],messages=[];
 const storage={checked:false},error={textContent:''},controls=[{disabled:false}],panel={isConnected:true,querySelector(selector){return selector==='#moving-storage'?storage:error;},querySelectorAll(){return controls;},replaceChildren(){this.cleared=true;}};
 const context={identityScope:scope,expected:{id:'old'},record:{id:'old'},panel,busy:false};
 const sandbox=vm.createContext({movingReportTracks,structuredClone,context,onSave:async(record,metadata)=>{calls.push({record,metadata});return wait?await new Promise(done=>resolve=done):true;},getIdentityScope:()=>scope,hasStorageConsent:()=>secure,toast:message=>messages.push(message),render:ctx=>renders.push(ctx.record),MOVING_DETAIL_LIMITS:{},MOVING_DATE_FIELDS:[],document:{},crypto:{},modal(){},getMoves(){return[];}});
 const chunk=source.slice(codeIndex(source,' let active=null;'),codeIndex(source,' function render(context,records=[]){'));
 vm.runInContext(chunk+'\nactive=context;globalThis.api={save,clear,current};',sandbox);
 return {context,storage,error,controls,calls,renders,messages,save:next=>sandbox.api.save(context,{revision:1,legs:{outgoing:{entries:[]},incoming:{entries:[]}},...next}),clear:()=>sandbox.api.clear(),scope:value=>scope=value,secure:value=>secure=value,pending:()=>wait=true,finish:value=>resolve(value)};
}
test('refusing storage still prepares tab-only journey; encrypted saving requires checked or existing consent',async()=>{
 const h=harness();assert.equal(await h.save({id:'next'}),true);assert.equal(h.calls[0].metadata.storageConsent,false);assert.match(h.messages[0],/tab only/);const secure=harness();secure.storage.checked=true;await secure.save({id:'next'});assert.equal(secure.calls[0].metadata.storageConsent,true);const existing=harness();existing.secure(true);await existing.save({id:'next'});assert.equal(existing.calls[0].metadata.storageConsent,true);
});
test('a pending save cannot repopulate private details after clear or an account change',async()=>{
 for(const action of ['clear','switch']){const h=harness();h.pending();const pending=h.save({id:'new-private'});assert.equal(h.context.busy,true);if(action==='clear'){h.clear();assert.equal(h.context.panel.cleared,true);}else h.scope('b'.repeat(64));h.finish(true);assert.equal(await pending,false);assert.equal(h.renders.length,0);assert.equal(h.messages.length,0);assert.equal(h.context.record.id,'old');}
});
test('failed save retains prior expected record and draft; concurrent duplicate click makes one write',async()=>{
 const h=harness();h.pending();const pending=h.save({id:'next'});assert.equal(await h.save({id:'duplicate'}),false);h.finish(false);assert.equal(await pending,false);assert.equal(h.calls.length,1);assert.equal(h.context.expected.id,'old');assert.equal(h.context.record.id,'old');assert.match(h.error.textContent,/not saved/);assert.equal(h.controls[0].disabled,false);
});
