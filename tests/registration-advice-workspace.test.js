import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {validWorkspace,validWorkspaceTransition} from '../worker/workspace.js';
import {freshRegistrationProgress,updateRegistrationProgress,appendRegistrationEvent,registrationProgressCase} from '../dist/registration-progress.js';
import {freshAffordability,affordabilityDraft,affordabilityCase,freshAffordabilityAdvice,appendAffordabilityAdviceEvent,affordabilityAdviceCase} from '../dist/affordability-model.js';
const day='2026-12-04',uuid=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
const stateWith=(council,item)=>{const state=freshState(false);state.accounts[council].cases.push(item);return state;};
const shape=(state,expected=true)=>{assert.equal(isValidState(state),expected,'client shape');assert.equal(validWorkspace(state),expected,'server shape');};
const transition=(before,after,expected=true)=>{assert.equal(isValidStateTransition(before,after),expected,'client transition');assert.equal(validWorkspaceTransition(before,after),expected,'server transition');};
function registration(council='newham',kind='registered'){
 let value=updateRegistrationProgress(freshRegistrationProgress(council),{address:'1 Synthetic Road',postcode:'E1 1AA',moveDate:'2026-11-01'});
 value=appendRegistrationEvent(value,{id:uuid(1),kind,date:'2026-12-01',reference:kind==='reference-received'?'SYNTHETIC-ACCOUNT':'SYNTHETIC-REG',note:'Resident-recorded event'},day);return registrationProgressCase(value,null,'synthetic-registration');
}
function offer(council='newham',accountReference='SYNTHETIC-ACCOUNT'){
 const value={...freshAffordability(council),accountReference};return affordabilityCase(value,affordabilityDraft(value,council),null,'synthetic-advice');
}
const adviceEvent=(reference='SYNTHETIC-ACCOUNT',n=2)=>({id:uuid(n),kind:'budget-reviewed',date:'2026-12-01',accountReference:reference,organisation:'Synthetic independent adviser',reference:'SYNTHETIC-REVIEW',note:'Private budget review happened; no budget figures here.',outcome:'more-work',proposalPence:null,proposalFrequency:'unknown',documentIds:[],relatedReviewId:''});
const advice=(council='newham')=>affordabilityAdviceCase(appendAffordabilityAdviceEvent(freshAffordabilityAdvice(),adviceEvent(),'SYNTHETIC-ACCOUNT',day),offer(council));
test('legacy workspaces remain valid and both new optional records bind to their case type and council',()=>{
 shape(freshState(false));transition(null,freshState(false));for(const council of ['newham','southwark'])for(const item of [registration(council),advice(council)]){const state=stateWith(council,item);shape(state);transition(null,state);const wrong=structuredClone(state);wrong.accounts[council].cases[0].type='query';shape(wrong,false);const moved=freshState(false);moved.accounts[council==='newham'?'southwark':'newham'].cases.push(item);shape(moved,false);}
});
test('registration completion requires actual received reference and cannot hide pending dates or a reply plan',()=>{
 const waiting=stateWith('newham',registration());waiting.accounts.newham.cases[0].status='Done';shape(waiting,false);
 const completed=stateWith('newham',registration('newham','reference-received'));shape(completed);for(const change of [c=>c.registrationProgress.checkDate='2026-12-10',c=>c.deadline='2026-12-09',c=>c.hearingDate='2026-12-11',c=>c.registrationProgress.address='2 Different synthetic road',c=>c.correspondence={version:1,entries:[],nextAction:'Still need reply',checkDate:''},c=>c.correspondence={version:1,entries:[],nextAction:123,checkDate:''}]){const next=structuredClone(completed);change(next.accounts.newham.cases[0]);shape(next,false);}
});
test('strict field and enum boundaries reject unexpected resident secrets and malformed history',()=>{
 for(const item of [registration(),advice()]){const before=stateWith('newham',item);for(const mutate of [c=>c.secret='never',c=>{const record=c.registrationProgress||c.affordabilityAdvice;record.PIN='never';},c=>{const record=c.registrationProgress||c.affordabilityAdvice;record.events[0].kind=[record.events[0].kind];}]){const next=structuredClone(before);mutate(next.accounts.newham.cases[0]);shape(next,false);}}
});
test('registration and adviser records cannot be deleted, rebound, rewritten or have original case logs replaced',()=>{
 for(const item of [registration(),advice()]){const before=stateWith('newham',item);transition(before,structuredClone(before));for(const mutate of [s=>s.accounts.newham.cases.pop(),s=>s.accounts.newham.cases[0].id='different-id',s=>s.accounts.southwark.cases.push(s.accounts.newham.cases.pop()),s=>s.accounts.newham.cases[0].logs[0].text='Replaced original history',s=>{const c=s.accounts.newham.cases[0];delete c[c.registrationProgress?'registrationProgress':'affordabilityAdvice'];},s=>{const c=s.accounts.newham.cases[0];(c.registrationProgress||c.affordabilityAdvice).events[0].note='Changed';}]){const next=structuredClone(before);mutate(next);transition(before,next,false);}}
});
test('first registration/adviser event preserves existing unrelated logs rather than only guarding later appends',()=>{
 for(const kind of ['registration','advice']){const old=kind==='registration'?registrationProgressCase(freshRegistrationProgress('newham'),null,'synthetic-registration'):offer();old.logs=[{date:'2026-11-01',text:'Earlier resident note'}];const before=stateWith('newham',old),next=structuredClone(before),item=kind==='registration'?registration():advice();next.accounts.newham.cases[0]=item;transition(before,next,false);item.logs=[...old.logs,...item.logs];transition(before,next);}
});
test('initial adviser-history import preserves older accounts but new events on an existing case bind current account',()=>{
 const historical=appendAffordabilityAdviceEvent(freshAffordabilityAdvice(),adviceEvent('SYNTHETIC-OLD'),'SYNTHETIC-OLD',day),item={...offer(),affordabilityAdvice:historical};const imported=stateWith('newham',item);shape(imported);transition(null,imported);
 const existing=stateWith('newham',offer());transition(existing,imported,false);
 const unchanged=structuredClone(imported);unchanged.accounts.newham.cases[0].affordabilityAdvice.preparation=['bill'];transition(imported,unchanged);
 const wrong=structuredClone(imported);wrong.accounts.newham.cases[0].affordabilityAdvice.events.push(adviceEvent('SYNTHETIC-OLD',3));transition(imported,wrong,false);
 const correct=structuredClone(imported);correct.accounts.newham.cases[0].affordabilityAdvice.events.push(adviceEvent('SYNTHETIC-ACCOUNT',3));transition(imported,correct);
});
