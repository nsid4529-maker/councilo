import test from 'node:test';
import assert from 'node:assert/strict';
import {assessHousehold as assessAtDate,householdSignature,isValidHousehold,prepareHouseholdTask,councilTaxReductionGuidance,householdChanged} from '../dist/household.js';
import {freshState,isValidState} from '../dist/model.js';
import {validWorkspace} from '../worker/workspace.js';
const assessHousehold=(council,profile,options={})=>assessAtDate(council,profile,{asOf:'2026-12-04',...options});
import {COUNCILS} from '../dist/councils.js';

const profile=(members,tenure='tenant')=>({adults:members.length,tenure,referenceReady:false,paperless:'Not requested',household:{version:1,members,tenure,reviewedSignature:householdSignature(tenure,members)}});
for(const council of ['newham','southwark']) {
  test(`${council}: single adult has a named, sourced discount route rather than a bill guarantee`,()=>{
    const result=assessHousehold(council,profile(['adult']));
    assert.equal(result.kind,'single'); assert.equal(result.needsReview,false);
    assert.equal(result.councilDecision,'not-assessed'); assert.equal(result.possibleCountedAdults,1);
    assert.match(result.body,/may qualify/); assert.match(result.body,new RegExp(`${COUNCILS[council].verifiedRules.singlePersonDiscountPercent}%`));
    assert.notEqual(result.route.url,COUNCILS[council].hub);
    assert.ok(result.sources.every(source=>source.checked==='2026-12-04'&&source.url.startsWith('https://')));
  });
  test(`${council}: mixed and all-student households stay conditional and require council proof`,()=>{
    const mixed=assessHousehold(council,profile(['adult','student']));
    assert.equal(mixed.kind,'mixed-student'); assert.equal(mixed.possibleCountedAdults,1);
    assert.match(mixed.body,/If the council accepts/);
    const all=assessHousehold(council,profile(['student','student']));
    assert.equal(all.kind,'all-student'); assert.match(all.body,/may qualify/);
    assert.equal(all.councilDecision,'not-assessed');
    assert.ok(all.checklist.some(text=>/certificate|study proof/.test(text)));
    const two=assessHousehold(council,profile(['adult','adult','student']));
    assert.equal(two.kind,'student-check'); assert.equal(two.possibleCountedAdults,2);
    assert.doesNotMatch(two.body,/25%/);
  });
  test(`${council}: unknown facts or individual tenancy never become a liability or eligibility decision`,()=>{
    const unknown=assessHousehold(council,profile(['adult','unknown']));
    assert.equal(unknown.kind,'uncertain'); assert.equal(unknown.possibleCountedAdults,null);
    for(const tenure of ['individual','unknown']){
      const result=assessHousehold(council,profile(['student'],tenure));
      assert.equal(result.kind,'liability'); assert.equal(result.possibleCountedAdults,null);
      assert.match(result.body,/cannot decide/); assert.notEqual(result.route.url,COUNCILS[council].discounts);
    }
    assert.equal(assessHousehold(council,profile(['adult','adult'])).kind,'other');
  });
}

test('Legacy profiles start with unknown answers and require review',()=>{
  const result=assessHousehold('newham',{adults:1,tenure:'tenant'});
  assert.equal(result.needsReview,true); assert.equal(result.kind,'uncertain');
  assert.equal(result.counts.unknown,1);
});

test('Changing an adult status, tenure or count invalidates the previous review',()=>{
  const original=profile(['adult','student']);
  const changed=structuredClone(original); changed.household.members[1]='adult';
  assert.equal(assessHousehold('southwark',changed).needsReview,true);
  const tenure=structuredClone(original); tenure.tenure='individual';
  assert.equal(assessHousehold('southwark',tenure).needsReview,true);
  assert.equal(assessHousehold('southwark',tenure).kind,'liability');
  const count=structuredClone(original);count.adults=3;
  const result=assessHousehold('southwark',count);
  assert.equal(result.needsReview,true);assert.equal(result.counts.unknown,3);
  assert.deepEqual(original,profile(['adult','student']),'Assessment does not mutate saved household facts');
});

test('Strict household shape excludes sensitive or invented facts and invalid sizes',()=>{
  const valid=profile(['unknown']).household;
  assert.equal(isValidHousehold(valid),true);
  const invalid=[null,{},[],{...valid,version:2},{...valid,members:[]},{...valid,members:Array(21).fill('adult')},{...valid,members:['worker']},{...valid,members:[{kind:'student',name:'Synthetic'}]},{...valid,tenure:'landlord'},{...valid,name:'Synthetic'},{...valid,dateOfBirth:'2000-01-01'},{...valid,reviewedSignature:'approved by council'},{...valid,reviewedSignature:42}];
  for(const value of invalid)assert.equal(isValidHousehold(value),false,JSON.stringify(value));
  for(const value of invalid)assert.throws(()=>assessHousehold('newham',{...profile(['adult']),household:value}),/saved household/);
});

test('Unsupported council and malformed base profile do not produce a route',()=>{
  assert.throws(()=>assessHousehold('other',profile(['adult'])),/Newham or Southwark/);
  for(const bad of [null,{}, {adults:0,tenure:'tenant'},{adults:1.5,tenure:'tenant'},{adults:21,tenure:'tenant'},{adults:1,tenure:'landlord'}])assert.throws(()=>assessHousehold('newham',bad),/adult count/);
  assert.throws(()=>householdSignature('tenant',[]));
  assert.throws(()=>householdSignature('unknown',['made-up']));
});

test('Rule percentage comes from council configuration rather than assessment code',()=>{
  const rules=COUNCILS.newham.verifiedRules,original=rules.singlePersonDiscountPercent;
  try{rules.singlePersonDiscountPercent=17;assert.match(assessHousehold('newham',profile(['adult'])).body,/17%/);}
  finally{rules.singlePersonDiscountPercent=original;}
});

test('Household sources have bounded review dates and stale guidance cannot pass review',()=>{
  for(const council of ['newham','southwark']){
    const current=assessHousehold(council,profile(['adult']),{asOf:'2026-12-04'});
    assert.equal(current.freshness.current,true);
    assert.ok(current.sources.every(source=>source.reviewAfter==='2027-01-04'&&source.applicability));
    assert.equal(assessHousehold(council,profile(['adult']),{asOf:'2027-01-04'}).needsReview,true);
    assert.equal(assessHousehold(council,profile(['adult']),{asOf:'2026-12-03'}).freshness.current,false);
    assert.throws(()=>assessHousehold(council,profile(['adult']),{asOf:'2026-02-30'}),/valid review date/);
  }
});

test('Southwark application-specific note is not asserted on liability or unknown routes',()=>{
  assert.match(assessHousehold('southwark',profile(['adult'])).note,/21 days/);
  assert.doesNotMatch(assessHousehold('southwark',profile(['adult'],'individual')).note,/21 days/);
  assert.doesNotMatch(assessHousehold('southwark',profile(['unknown'])).note,/21 days/);
});

const task=(council,value,options={})=>prepareHouseholdTask(council,value,{asOf:'2026-12-04',reviewed:true,...options});
for(const council of ['newham','southwark']) {
  test(`${council}: reviewed single and student application checklists are distinct, source-retaining cases`,()=>{
    const single=task(council,profile(['adult']),{checkDate:'2026-12-10'});
    const mixed=task(council,profile(['adult','student']));
    assert.equal(single.type,'discount');assert.equal(mixed.type,'discount');assert.notEqual(single.title,mixed.title);
    assert.match(single.notes,/single person discount|discounts-reductions-exemptions\/2/);
    assert.match(mixed.notes,/students \(unverified\): 1/);assert.match(mixed.notes,/certificate|study proof/);
    assert.match(single.notes,/not submitted or awarded/);assert.match(single.notes,/Policy version/);assert.match(single.notes,/checked 2026-12-04/);
    assert.equal(single.status,'Needs you');assert.equal(single.dateKind,'check');assert.equal(single.due,'2026-12-10');assert.equal(single.urgent,false);
    assert.match(single.notes,/not a council deadline/);
    for(const entry of [single,mixed,task(council,profile(['student','student'])),task(council,profile(['adult'],'individual')),task(council,profile(['unknown']))]){
      const state=freshState(false);state.accounts[council].cases.push({...entry,id:'synthetic-household-task',logs:[]});
      assert(isValidState(state));assert(validWorkspace(state));assert(entry.notes.length<=4000);
    }
  });
  test(`${council}: household changes create review work without declaring a cancellation or award`,()=>{
    const before=profile(['adult']),after=profile(['adult','student']);
    assert.equal(householdChanged(before,after),true);assert.equal(householdChanged(after,after),false);
    assert.equal(householdChanged({adults:1,tenure:'tenant'},after),false);
    const entry=task(council,after,{purpose:'change',changeReason:'adult-joined',changeDate:'2026-12-01'});
    assert.equal(entry.type,'household-review');assert.equal(entry.status,'Needs you');assert.match(entry.notes,/adult joined/);assert.match(entry.notes,/2026-12-01/);
    assert.match(entry.notes,/does not notify the council/);assert.equal(entry.due,'');assert.equal(entry.dateKind,'unknown');
    const course=task(council,profile(['adult','unknown']),{purpose:'change',changeReason:'course-ended'});
    assert.match(course.notes,/course ended/);assert.match(course.notes,/No counted-adult total or discount is confirmed/);
  });
  test(`${council}: CTR is a bounded manual handoff with no benefit or bank facts`,()=>{
    const guidance=councilTaxReductionGuidance(council,{asOf:'2026-12-04'});
    assert.equal(guidance.current,true);assert.match(guidance.title,/Council Tax Reduction/);assert.ok(guidance.sources.every(source=>source.checked==='2026-12-04'));
    const entry=task(council,profile(['adult']),{purpose:'ctr'});
    assert.equal(entry.type,'support');assert.match(entry.notes,/not submitted or awarded/);assert.match(entry.notes,/council|Council/);
    assert.doesNotMatch(entry.notes,/you must (?:always )?(?:make|submit) a separate/i);
    const state=freshState(false);state.accounts[council].cases.push({...entry,id:'synthetic-ctr',logs:[]});assert(validWorkspace(state));
  });
}

test('Newham Universal Credit wording follows its actual claim guidance, not an invented separate-form rule',()=>{
  const guidance=councilTaxReductionGuidance('newham',{asOf:'2026-12-04'});
  assert.match(guidance.universalCredit,/can use a Universal Credit claim/);
  assert.match(guidance.universalCredit,/does not confirm/);
  assert.ok(guidance.checklist.some(item=>/account number/.test(item)));
});

test('Task preparation requires reviewed current facts, known options and valid dates',()=>{
  const resident=profile(['adult']);
  for(const options of [{reviewed:false},{purpose:'submit'},{checkDate:'2026-02-30'},{changeDate:'tomorrow'},{changeReason:'invented'},{income:'synthetic'},{asOf:'2027-01-04'}])assert.throws(()=>task('newham',resident,options));
  const changed=structuredClone(resident);changed.household.members=['student'];
  assert.throws(()=>task('newham',changed),/Review the current household/);
  assert.throws(()=>task('outside',resident));
  assert.equal(councilTaxReductionGuidance('southwark',{asOf:'2027-01-04'}).current,false);
});

for(const council of ['newham','southwark']){
  test(`${council}: change checklist follows existing award rather than inferring it from new occupancy`,()=>{
    const previous=profile(['adult']),current=profile(['adult','adult']);
    const entry=task(council,current,{purpose:'change',existingDiscount:'single',changeAction:'cancel',changeDate:'2026-12-01',changeReason:'adult-joined',previousProfile:previous});
    assert.match(entry.title,/cancellation request/);assert.match(entry.notes,/Previous answers: 1 non-student adult/);assert.match(entry.notes,/Current answers: 2 non-student adult/);assert.match(entry.notes,/Single person discount on my bill/);
    assert(entry.notes.includes(COUNCILS[council].householdGuidance.sources.single.url));assert(entry.notes.includes(COUNCILS[council].contact));assert.match(entry.notes,/does not notify the council or cancel/);assert.match(entry.notes,/council acknowledgement/);assert.equal(entry.status,'Needs you');
    const state=freshState(false);state.accounts[council].cases.push({...entry,id:'synthetic-cancel',logs:[]});assert(isValidState(state));assert(validWorkspace(state));
  });
  test(`${council}: student course change retains student route, unknown date and uncertainty`,()=>{
    const entry=task(council,profile(['adult','unknown']),{purpose:'change',existingDiscount:'student',changeReason:'course-ended'});
    assert(entry.notes.includes(COUNCILS[council].householdGuidance.sources.student.url));assert.match(entry.notes,/Change date unknown/);assert.match(entry.notes,/Previous household answers not recorded/);assert.match(entry.notes,/unknown/);assert.doesNotMatch(entry.notes,/discount has been cancelled/);
    const future=task(council,profile(['adult']),{purpose:'change',changeReason:'adult-left',changeDate:'2027-01-01'});assert.match(future.notes,/Planned change date: 2027-01-01/);assert.equal(future.due,'');
  });
}
test('cancellation cannot be prepared from unknown or absent award; no sensitive previous details copied',()=>{
  const current=profile(['adult']);for(const existingDiscount of ['unknown','none','invented'])assert.throws(()=>task('newham',current,{purpose:'change',existingDiscount,changeAction:'cancel'}));
  assert.throws(()=>task('newham',current,{purpose:'change',changeAction:'submit'}));
  const previous={...profile(['adult','student']),privateFixture:'PRIVATE_VALUE_MUST_NOT_APPEAR'};const entry=task('newham',current,{purpose:'change',previousProfile:previous});assert(!entry.notes.includes('PRIVATE_VALUE'));assert.match(entry.notes,/not inferred/);
});
