import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createMovingRecord,reviewMovingDetails,recordMovingOutcome,movingLegState} from '../dist/moving-model.js';
import {movingHelperSeed,movingHelperTiming} from '../dist/moving-helper.js';
import {COUNCILS} from '../dist/councils.js';
import {escapeHTML,moveTiming} from '../dist/model.js';
const now='2026-11-15',id='11111111-1111-4111-8111-111111111111';
const plan=(from='southwark',to=from)=>reviewMovingDetails(createMovingRecord({id,fromCouncil:from,toCouncil:to,details:{oldAddress:'Synthetic old home',newAddress:'Synthetic future home',moveOutDate:'2026-11-01',moveInDate:'2026-12-20',oldAccountReference:'SYNTHETIC-OLD'}}));
const timing=(record,side='outgoing',date=now)=>movingHelperTiming(record,side,COUNCILS[side==='outgoing'?record.fromCouncil:record.toCouncil].verifiedRules,date);
test('Southwark within-borough gap retains old reporting deadline while future combined form stays gated',()=>{
 const record=plan(),seed=movingHelperSeed(record,'outgoing','synthetic-revision'),value=timing(record);assert.equal(seed.direction,'within');assert.equal(seed.facts.moveDate,undefined);assert.equal(seed.timingDate,'2026-12-20');assert.equal(value.outgoing.deadline,'2026-11-22');assert.equal(value.incoming.available,'2026-12-13');assert.equal(value.deadline,'2026-11-22');assert.equal(value.available,'2026-12-13');assert.equal(value.wait,true);assert.equal(value.oldStep.waiting,false);assert.equal(value.oldStep.reported,false);
 const late=timing(record,'outgoing','2026-11-23');assert.equal(late.overdue,true);assert.equal(late.oldStep.overdue,true);assert.equal(late.wait,true);
 const arrival=timing(record,'incoming','2026-12-13');assert.equal(arrival.wait,false);assert.equal(arrival.overdue,true);assert.equal(arrival.deadline,'2026-11-22');
});
test('existing outgoing report removes the unnecessary manual-report prompt; changing reported details restores correction work',()=>{
 const original=plan(),reported=recordMovingOutcome(original,'outgoing',{id:'22222222-2222-4222-8222-222222222222',kind:'reported',recordedOn:'2026-11-02',reference:'SYNTHETIC-REPORT'},now);assert.equal(timing(reported).oldStep,null);assert.equal(timing(reported).wait,true);const changed=structuredClone(reported);changed.details.oldAddress='Corrected synthetic old address';changed.revision++;changed.reviewed=true;assert.equal(timing(changed).oldStep.correctionRequired,true);
});
test('Newham does not acquire Southwark timing rules and cross-borough legs stay independent',()=>{
 const newham=timing(plan('newham'));assert.equal(newham.wait,false);assert.equal(newham.deadline,null);assert.equal(newham.available,null);assert.equal(newham.oldStep,null);
 for(const [from,to]of [['southwark','newham'],['newham','southwark']]){const record=plan(from,to),out=timing(record),incoming=timing(record,'incoming');assert.equal(out.wait,false);assert.equal(out.deadline,from==='southwark'?'2026-11-22':null);assert.equal(incoming.wait,to==='southwark');assert.equal(out.oldStep,null);assert.equal(incoming.oldStep,null);assert.equal(out.within,false);}
 const same=plan();same.details.moveInDate=same.details.moveOutDate;assert.equal(timing(same).oldStep,null);assert.equal(timing(same).wait,false);
});
function reviewHarness(record=plan()){
 const source=fs.readFileSync(new URL('../dist/move-agent-ui.js',import.meta.url),'utf8'),nodes=new Map();let html='',error='',bridgeCalls=0;
 const node=()=>({checked:false,disabled:false,events:{},addEventListener(type,callback){this.events[type]=callback;}}),panel={querySelector:selector=>nodes.get(selector),set innerHTML(value){html=value;for(const key of ['#move-agent-consent','#move-agent-start','#move-agent-edit'])nodes.set(key,node());},get innerHTML(){return html;}};
 const context={generic:false,task:'moving',direction:'within',council:COUNCILS.southwark,moveContext:movingHelperSeed(record,'outgoing','synthetic-revision').moveContext,moveSource:record,facts:{},goal:'Synthetic reviewed moving task',busy:false};
 const runtime=vm.createContext({movingHelperTiming:(value,side,rules)=>movingHelperTiming(value,side,rules,now),moveTiming,escape:escapeHTML,context,document:{querySelector:selector=>selector==='#move-agent-panel'?panel:nodes.get(selector)},complaintNotice:()=>'',movingReference:()=>'',missingNotice:()=>'',fieldLabels:{},directionLabels:{within:'Moving within the council area'},taskLabels:{},installInstructions:()=>'',bound:()=>true,showError:message=>error=message,bridge:()=>{bridgeCalls++;},renderGenericForm(){},renderForm(){}});
 const review=source.slice(codeIndex(source,'  function renderReview('),codeIndex(source,'  function showError(')),start=source.slice(codeIndex(source,'  async function startHelper('),codeIndex(source,'  document.addEventListener'));
 vm.runInContext(review+start+'\nrenderReview(context);globalThis.start=()=>startHelper(context);',runtime);
 return {panel,nodes,get error(){return error;},get bridgeCalls(){return bridgeCalls;},start:()=>runtime.start()};
}
test('actual helper review offers official old-address contact instead of a blanket wait, and start sends no future facts',async()=>{
 const h=reviewHarness();assert.match(h.panel.innerHTML,/Handle the old-address step separately/);assert.match(h.panel.innerHTML,/2026-11-22/);assert.match(h.panel.innerHTML,/2026-12-13/);assert.match(h.panel.innerHTML,/Do not wait/);assert.match(h.panel.innerHTML,new RegExp(COUNCILS.southwark.contact.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));assert.match(h.panel.innerHTML,/Opening it does not notify/);assert.doesNotMatch(h.panel.innerHTML,/cannot accept this move yet/);
 const consent=h.nodes.get('#move-agent-consent');consent.checked=true;consent.events.change();assert.equal(h.nodes.get('#move-agent-start').disabled,true);await h.start();assert.equal(h.bridgeCalls,0);assert.match(h.error,/Do not delay the old-address step/);assert.match(h.error,/2026-11-22/);
});
test('actual linked moving cards show old-address action and correctly scope the incoming wait',()=>{
 const source=fs.readFileSync(new URL('../dist/moving-ui.js',import.meta.url),'utf8'),runtime=vm.createContext({COUNCILS,escape:escapeHTML,movingLegState:(record,side,config)=>movingLegState(record,side,config,now),movingHelperTiming:(record,side,rules)=>movingHelperTiming(record,side,rules,now),movingToday:()=>now,onOpenHelper:()=>{},movingLink:(url,label)=>`<a href="${url}">${label}</a>`,movingOptions:()=>'',movingLabels:{}});
 vm.runInContext(source.slice(codeIndex(source,' function legHTML('),codeIndex(source,' function followHTML('))+'\nglobalThis.card=legHTML;',runtime);
 const outgoing=runtime.card(plan(),'outgoing'),incoming=runtime.card(plan(),'incoming');assert.match(outgoing,/Handle leaving the old address separately/);assert.match(outgoing,/2026-11-22/);assert.match(outgoing,/Contact Southwark about the old address/);assert.match(outgoing,/Opening this official contact route does not notify/);assert.match(incoming,/waiting step for this incoming leg/);assert.match(incoming,/does not delay the separate old-address step/);
});
