import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import * as model from '../dist/move-recovery-model.js';
import {escapeHTML} from '../dist/model.js';
import {guidanceStatus} from '../dist/guidance-status.js';
import {PREVIOUS_OCCUPIER_GUIDANCE} from '../dist/council-previous-occupier-guidance.js';
const source = stripImports(fs.readFileSync(new URL('../dist/move-recovery-ui.js',import.meta.url),'utf8')).replaceAll('export function ','function ');
const sample = () => ({id:'synthetic-existing',type:'query',title:'<img src=x>',status:'Needs you',due:'2026-12-10',
  urgent:false,notes:'Original letter preserved',deadline:'2026-12-10',logs:[{date:'2026-12-01',text:'Original evidence reference'}]});
const deferred = () => {let resolve; const promise = new Promise(r=>resolve=r); return {promise,resolve};};
function harness({record=sample(),save,asOf='2026-12-06'}={}) {
  let panel, item=structuredClone(record), councilId='newham',scope='a'.repeat(64),epoch=1,consent=false;
  const saves=[],copies=[];
  const node=()=>({value:'',checked:false,disabled:false,textContent:'',events:{},addEventListener(type,fn){this.events[type]=fn;}});
  const makePanel=()=>({isConnected:true,nodes:{},links:[],querySelector(s){return this.nodes[s];},querySelectorAll(){return this.links;},
    replaceChildren(){this.html='';this.nodes={};},set innerHTML(html){this.html=html;for(const [,id]of html.matchAll(/id="([^"]+)"/g))this.nodes['#'+id]=node();this.links=[node()];},get innerHTML(){return this.html;}});
  const runtime=vm.createContext({...model,escape:escapeHTML,today:()=> '2026-12-06',guidanceStatus:r=>guidanceStatus(r,{asOf}),
    PREVIOUS_OCCUPIER_GUIDANCE,structuredClone,crypto:{randomUUID:()=> 'synthetic-new'},URL,
    document:{querySelector:()=>panel},navigator:{clipboard:{writeText:async text=>copies.push(text)}}});
  vm.runInContext(source,runtime);
  const flow=runtime.initPreviousOccupier({modal(){if(panel)panel.isConnected=false;panel=makePanel();},council:()=>({id:councilId,name:councilId}),
    getIdentityScope:()=>scope,getSessionEpoch:()=>epoch,getStorageConsent:()=>consent,getCurrentCase:id=>item?.id===id?structuredClone(item):null,
    onSave:async(value,draft,meta)=>{saves.push({value,draft,meta});const ok=save?await save(value,draft,meta):true;if(ok===true){item=model.previousOccupierCase(item,value,draft,meta.preparedOn,meta.caseId);consent=meta.storageConsent;}return ok;}});
  const q=id=>panel.querySelector('#previous-occupier-'+id);
  return {flow,q,saves,copies,get panel(){return panel;},get item(){return item;},open:()=>flow.open(item),prepare:()=>q('form').events.submit({preventDefault(){}}),
    copy:()=>q('copy').events.click(),save:()=>q('save').events.click(),edit(id,v){if(typeof v==='boolean')q(id).checked=v;else q(id).value=v;q('form').events.input({target:q(id)});},
    scope:()=>scope='b'.repeat(64),epoch:()=>epoch++,council:()=>councilId='southwark',consent:()=>consent=true,
    changeCase:()=>item={...item,notes:'Changed'},detach:()=>panel.isConnected=false};
}
function prepare(h){h.open();h.prepare();h.edit('reviewed',true);}
test('all addressee choices stay explicit, unknown by default, and copy requires exact reviewed preparation in both councils',async()=>{
  for(const southwark of [false,true])for(const choice of ['unknown','me','previous','occupier']){
    const h=harness();if(southwark)h.council();h.open();assert.equal(h.q('addressee').value,'unknown');assert.match(h.panel.html,/&lt;img/);
    assert.doesNotMatch(h.panel.html,/type="file"|previousName|debtAmount/);h.edit('addressee',choice);h.prepare();await h.copy();assert.equal(h.copies.length,0);
    h.edit('reviewed',true);await h.copy();assert.equal(h.copies.length,1);assert.equal(h.saves.length,0);assert.match(h.copies[0],/No evidence is attached/);
  }
});
test('prepared choice changes require regeneration; existing wording is protected',async()=>{
  const h=harness();prepare(h);h.edit('draft','Exact wording');h.edit('addressee','me');h.edit('reviewed',true);await h.save();assert.equal(h.saves.length,0);
  h.prepare();assert.equal(h.q('draft').value,'Exact wording');h.edit('replace',true);h.prepare();assert.match(h.q('draft').value,/letter is addressed to me/);
  assert.equal(h.q('reviewed').checked,false);
});
test('generic case creation and existing-case saving respect both consent choices and preserve prior letters',async()=>{
  for(const record of [null,sample()])for(const consent of [false,true]){
    const h=harness({record});prepare(h);h.edit('storage',consent);await h.save();assert.equal(h.saves.length,1);
    assert.equal(h.saves[0].meta.expectedStorageConsent,false);assert.equal(h.saves[0].meta.storageConsent,consent);
    assert.equal(h.saves[0].meta.sessionEpoch,1);assert.equal(h.item.logs.length,record?2:1);
    if(record){assert.equal(h.item.deadline,record.deadline);assert.equal(h.item.notes,record.notes);assert.deepEqual(h.item.logs[0],record.logs[0]);}
    else assert.equal(h.item.status,'Draft');
  }
});
test('retained copy, save and official links reject stale identity, epoch, council, consent, case or closed modal',async()=>{
  for(const change of ['scope','epoch','council','consent','changeCase','detach']){
    const h=harness();prepare(h);const copy=h.q('copy').events.click,save=h.q('save').events.click,link=h.panel.links[0].events.click;
    h[change]();await copy();await save();let blocked=false;link({preventDefault(){blocked=true;}});
    assert.equal(h.saves.length+h.copies.length,0,change);assert(blocked,change);
  }
});
test('failure and delayed saves preserve exact wording and newer context',async()=>{
  for(const result of [false,{accepted:true}]){const h=harness({save:async()=>result});prepare(h);h.edit('draft','Exact resident text');h.edit('reviewed',true);
    await h.save();assert.equal(h.q('draft').value,'Exact resident text');assert.match(h.q('error').textContent,/Not kept|could not be confirmed/);}
  const wait=deferred(),h=harness({save:()=>wait.promise});prepare(h);const pending=h.save();h.epoch();h.open();h.edit('draft','New session text');
  wait.resolve(false);await pending;assert.equal(h.q('draft').value,'New session text');
});
test('copy remains available with full history, while save refuses to discard it; stale policy stays neutral',async()=>{
  const item=sample();item.logs=Array.from({length:200},()=>({date:'2026-12-01',text:'Original'}));const h=harness({record:item});prepare(h);
  await h.copy();assert.equal(h.copies.length,1);await h.save();assert.equal(h.saves.length,0);assert.match(h.q('error').textContent,/history is full/);
  const stale=harness({asOf:'2027-01-06'});stale.open();assert.match(stale.panel.html,/Source review is due/);
  assert.doesNotMatch(stale.panel.html,/Newham asks new residents/);
});
