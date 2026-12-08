import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../dist/ctr-preparation.js';
const guidance={requiresAccountReference:true,missingAccountNote:'A reference is required for this application.',savedFormNote:'Use the council saved-form instructions.',routes:Object.fromEntries(['guidance','application','missingAccount','resume','progress','changes'].map(key=>[key,{label:key,url:'https://example.invalid/'+key}]))};
test('unknown choices are valid and no account, benefit evidence or financial amounts are required',()=>{
 for(const council of ['newham','southwark']){const value=m.freshCtrPreparation(council);assert(m.isValidCtrPreparation(value));assert.equal(value.stage,'unsure');assert.equal(value.checkDate,'');assert.deepEqual(value.ready,[]);const item=m.ctrPreparationCase(value,null,'synthetic-case');assert.equal(item.status,'Needs you');assert.equal(item.due,'');assert.equal(m.ctrPreparationPlan(value,guidance).route.label,'guidance');}
});
test('only a configured account requirement gates a new application, without blocking saved or existing claims',()=>{
 for(const council of ['newham','southwark']){let value=m.updateCtrPreparation(m.freshCtrPreparation(council),{stage:'new',accountReady:'no'});assert.equal(m.ctrPreparationPlan(value,guidance).route.label,'missingAccount');assert.equal(m.ctrPreparationPlan(value,{routes:guidance.routes}).route.label,'application');value=m.updateCtrPreparation(value,{accountReady:'yes'});assert.equal(m.ctrPreparationPlan(value,guidance).route.label,'application');for(const [stage,route] of [['saved','resume'],['submitted','progress'],['receiving','changes']])assert.equal(m.ctrPreparationPlan({...value,stage,accountReady:'no'},guidance).route.label,route);}
});
test('selected explanations and incomplete readiness remain plain preparation, never an award or accepted claim',()=>{
 const value=m.updateCtrPreparation(m.freshCtrPreparation('newham'),{stage:'submitted',topics:['income','household'],ready:['claimCheck'],checkDate:'2026-12-09'}),plan=m.ctrPreparationPlan(value,guidance);assert.equal(plan.explanations.length,2);assert.equal(plan.readyCount,1);assert.equal(plan.remaining.length,5);assert.match(plan.body,/does not itself pause/);assert.equal(m.ctrPreparationCase(value,null,'synthetic-case').status,'Needs you');
 const complete={...value,ready:Object.keys(m.CTR_READY)};assert.equal(m.ctrPreparationCase(complete,null,'synthetic-case').status,'Needs you');
});
test('existing case drafts, real deadlines, status, notes and dated logs survive preparation edits exactly',()=>{
 const old={id:'synthetic-case',type:'ctr-preparation',title:'My case',status:'Awaiting council',due:'2026-12-07',deadline:'2026-12-07',hearingDate:'2026-12-11',urgent:true,notes:'Resident note',logs:[{date:'2026-12-01',text:'Resident contact'}],issue:{draft:'Keep my exact draft'}};
 const value=m.updateCtrPreparation(m.freshCtrPreparation('newham'),{checkDate:'2026-12-15'}),next=m.ctrPreparationCase(value,old,old.id),{ctrPreparation,...rest}=next;assert.deepEqual(rest,old);assert.equal(ctrPreparation.checkDate,'2026-12-15');assert.equal(next.due,'2026-12-07');assert.deepEqual(old.logs,next.logs);
 const legacy={...old,dateKind:'notice'};delete legacy.deadline;delete legacy.hearingDate;assert.equal(m.ctrPreparationCase(value,legacy,legacy.id).due,legacy.due);
});
test('strict schema rejects coercible enums, impossible dates, duplicate topics and extra sensitive fields',()=>{
 const base=m.freshCtrPreparation('newham');for(const patch of [{stage:['new']},{accountReady:['yes']},{councilId:['newham']},{checkDate:'2026-02-30'},{topics:['income','income']},{topics:[['income']]},{ready:['bank']},{income:1},{nationalInsurance:'not-collected'}, {topics:null}])assert.equal(m.isValidCtrPreparation({...base,...patch}),false);
 assert.throws(()=>m.updateCtrPreparation(base,{councilId:'southwark'}));assert.throws(()=>m.updateCtrPreparation(base,{checkDate:'invalid'}));assert.equal(m.validCtrPreparationUpdate(base,{...base,councilId:'southwark'}),false);assert.equal(m.validCtrPreparationUpdate(base,undefined),false);assert.equal(m.validCtrPreparationUpdate(undefined,base),true);assert.equal(m.validCtrPreparationUpdate(base,structuredClone(base)),true);
});
