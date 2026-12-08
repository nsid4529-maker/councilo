import test from 'node:test';
import assert from 'node:assert/strict';
import {MOMENTS, buildResidentPlan} from '../dist/resident-plan.js';
import {createPlanText} from '../dist/resident-plan-return.js';
const make = (moment = 'changed', council = 'newham') => buildResidentPlan({moment, council,
  household: 'one-adult', moneyTight: 'yes'}, {asOf: '2026-12-07'});

test('all moment plans download their displayed steps and real council links without private extras', () => {
  for (const {id} of MOMENTS) for (const council of ['newham', 'southwark', '']) {
    const plan = make(id, council);
    const copy = createPlanText({...plan, fullName: 'PRIVATE NAME', postcode: 'PRIVATE POSTCODE',
      accountReference: 'PRIVATE ACCOUNT', date: '2099-12-31', answers: {private: 'PRIVATE ANSWER'}});
    assert.match(copy, /^Councilo — Council Tax steps\n/);
    assert.match(copy, /Nothing has been sent, agreed or awarded/);
    assert.match(copy, /ordinary file, not an encrypted case file/);
    assert(copy.includes(`Guidance checked: ${plan.checked}`));
    assert(!copy.includes('PRIVATE')); assert(!copy.includes('2099-12-31'));
    for (const [index, step] of plan.steps.entries()) {
      assert(copy.includes(`${index + 1}. ${step.title}\n${step.detail}\n`));
      assert(copy.includes(step.action.label));
      if (step.action.url) assert(copy.includes(new URL(step.action.url).href));
      else if(step.action.kind==='bill-check') assert.match(copy,/reopen Councilo and choose Compare my bill/);
      else assert.match(copy, /reopen this plan in Councilo to use its letter tool/);
    }
    assert(copy.length < 20000);
  }
});

test('unknown council, stale guidance and invalid checked dates are stated without invented dates', () => {
  assert.match(createPlanText(make('chased', '')), /Council not confirmed/);
  const stale = buildResidentPlan({moment: 'changed', council: 'newham'}, {asOf: '2028-01-01'});
  assert.match(createPlanText(stale), /Some guidance needs a fresh check/);
  for (const checked of ['2026-02-30', 'tomorrow', '', undefined]) {
    const text = createPlanText({...make(), checked});
    assert(!text.includes('Guidance checked:'));
  }
});

test('malformed or oversized plan fields and injected actions are rejected without partial output', () => {
  for (const plan of [null, [], {}, {...make(), council: 'lambeth'}, {...make(), steps: []},
    {...make(), steps: Array(6).fill(make().steps[0])}]) assert.throws(() => createPlanText(plan));
  for (const alteration of [
    {title: 'Injected\n2. Fake step'}, {detail: 'x'.repeat(601)}, {title: ''}, {detail: null},
    {action: {label: 'Bad', url: 'javascript:alert(1)'}},
    {action: {label: 'Bad', url: 'data:text/html,secret'}},
    {action: {label: 'Bad', url: 'https://secret@example.test'}},
    {action: {label: 'Bad', url: 'https://example.test/%0aInjected'}},
    {action: {label: 'Bad', url: 'https://example.test/', topic: 'recovery'}},
    {action: {label: 'Bad', topic: '__proto__'}},
    {action: {label:'Bad',kind:'bill-check',url:'https://example.test'}},
    {action: {label:'Bad',kind:'unknown'}},
    {action: {label: 'Bad\r\nInjected', topic: 'recovery'}}
  ]) {
    const plan = make(); plan.steps[0] = {...plan.steps[0], ...alteration};
    assert.throws(() => createPlanText(plan));
  }
});


test('download keeps clearly labelled entered dates but ignores old addresses and validates context', () => {
  const moving = buildResidentPlan({moment:'just-moved', council:'southwark', previousCouncil:'newham', moveDate:'2026-12-03'},
    {asOf:'2026-12-07'});
  const text = createPlanText({...moving, oldAddress:'PRIVATE OLD ADDRESS'});
  assert.match(text,/Moving date entered by you: 2026-12-03/);
  assert.match(text,/does not decide liability or confirm a council report/);
  assert(!text.includes('PRIVATE'));
  for (const context of ['bad', [null], ['x'.repeat(201)], ['Injected\nstep'], ['one','two','three']])
    assert.throws(()=>createPlanText({...moving,context}));
});

test('bereavement support action exports its precise account-free route without private details', () => {
  for (const council of ['newham','southwark']) {
    const plan=buildResidentPlan({moment:'death-care',careKind:'bereavement',council},{asOf:'2026-12-07'});
    assert.equal(plan.steps[0].id,'report-death');assert.match(plan.steps[0].action.url,/^https:/);
    const request=plan.steps.find(step=>step.id==='bereavement-request');
    assert.equal(request.action.kind,'bereavement-support');assert.match(request.detail,/not a death report.*does not pause recovery/);
    assert.match(createPlanText(plan),/choose More problems, then Support after a death\. No request has been sent/);
    for(const extra of [{url:'https://example.test'},{topic:'recovery'}]) {
      request.action={label:'Support',kind:'bereavement-support',...extra};
      assert.throws(()=>createPlanText(plan));
    }
  }
});

test('one related support pointer is exported with its source and the same text safety checks', () => {
  const plan = buildResidentPlan({moment:'settled',council:'newham'}, {asOf:'2026-12-07'});
  const support = {title:'Upcoming support',detail:'Check the official scheme dates.',
    action:{label:'Official guidance',url:'https://www.newham.gov.uk/council-tax'}};
  const copy = createPlanText({...plan,related:[support]});
  assert.match(copy,/Other support\n\nUpcoming support/);
  assert.match(copy,/Official guidance: https:\/\/www.newham.gov.uk\/council-tax/);
  for (const related of [[support,support],[{...support,detail:'Bad\nInjected'}],
    [{...support,action:{label:'Unsafe',url:'javascript:alert(1)'}}]]) {
    assert.throws(()=>createPlanText({...plan,related}));
  }
});

test('related pointers cannot bypass route validation or leak unused private fields', () => {
  const plan = buildResidentPlan({moment:'settled',council:'newham'}, {asOf:'2026-12-07'});
  const support = {title:'Support',detail:'Check the official rules.',
    action:{label:'Official rules',url:'https://www.newham.gov.uk/council-tax'}};
  for (const related of [null, {}, 'bad', [null], [{...support,action:{label:'Internal',kind:'bill-check'}}],
    ...['http://example.test', 'data:text/html,bad', 'https://user:secret@example.test',
      'https://example.test/%0d%0aInjected'].map(url => [{...support,action:{label:'Bad',url}}]),
    [{...support,action:{...support.action,topic:'recovery'}}], [{...support,title:'x'.repeat(161)}]]) {
    assert.throws(()=>createPlanText({...plan,related}));
  }
  const clean = createPlanText({...plan,related:[support]});
  assert.equal(createPlanText({...plan,related:[{...support,accountReference:'PRIVATE-REFERENCE',
    address:'PRIVATE-ADDRESS',notes:'PRIVATE-NOTES',action:{...support.action,privateText:'PRIVATE-TEXT'}}]}),clean);
});

test('expired plans remove local rule caveats from Details and exported text while keeping recheck sources',()=>{
  for(const council of ['newham','southwark'])for(const helper of [false,true])
  for(const input of [{moment:'chased',chaseStage:'summons'},{moment:'chased',chaseStage:'enforcement'},{moment:'just-moved'}]){
    const expired=buildResidentPlan({...input,council,helper},{asOf:'2027-02-01'});
    assert.equal(expired.current,false);assert.equal(expired.related.length,0);
    assert.equal(expired.caveats.length,helper?4:3);
    assert.match(expired.caveats.join(' '),/has not sent anything.*not a deadline calculated.*fresh check/);
    if(helper)assert.match(expired.caveats.join(' '),/does not give permission/);
    assert(expired.sources.some(s=>s.url.includes(council+'.gov.uk')));
    const text=createPlanText(expired);
    assert.doesNotMatch(text,/£(?:42\.50|66\.50|65|95|442)|six-month|attendance is optional|within 21 days|another 7|two reminders/i);
    assert.match(text,/recovery guidance has been withheld/);
  }
});
