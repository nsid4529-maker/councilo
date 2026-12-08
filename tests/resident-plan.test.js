import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildResidentPlan, MOMENTS} from '../dist/resident-plan.js';
import {COUNCILS} from '../dist/councils.js';
const current = {asOf: '2026-12-07'};
const plan = (input, options = current) => buildResidentPlan({moment: 'changed', council: 'newham', ...input}, options);

test('every moment in both boroughs has at most five short single-action steps and no eligibility decision', () => {
  assert.equal(MOMENTS.length, 8);
  for (const council of ['newham', 'southwark']) for (const {id: moment} of MOMENTS) {
    const result = plan({council, moment});
    assert.equal(result.current, true, `${council}/${moment}`);
    assert.equal(result.councilDecision, 'not-assessed');
    assert(result.steps.length >= 2 && result.steps.length <= 5);
    for (const item of result.steps) {
      assert(item.title.length <= 50, item.title);
      assert(item.detail.length <= 150, item.detail);
      assert.equal([item.action.url,item.action.topic,item.action.kind].filter(Boolean).length,1);
      if (item.action.url) assert.match(item.action.url, /^(https:\/\/|tel:)/);
      else if (item.action.kind) assert.equal(item.action.kind,'bill-check');
      else assert.equal(item.action.topic, 'recovery');
    }
    assert(result.sources.length > 0); assert.match(result.caveats.join(' '), /has not sent anything/);
  }
});
test('existing residents check their bill first without being asked to report a move or change', () => {
  for (const council of ['newham', 'southwark']) {
    for (const household of ['unknown', 'one-adult', 'students', 'mixed-students', 'flatshare', 'multiple-adults']) {
      for (const moneyTight of ['yes', 'no', 'unknown']) {
        const result = plan({moment: 'settled', council, household, moneyTight});
        assert.equal(result.steps[0].id, 'bill');
        assert.equal(result.steps[0].action.kind, 'bill-check');
        assert.equal(result.steps[0].action.label, 'Compare my bill');
        assert.match(result.steps[0].detail, /band, charge and billed dates/);
        assert(!result.steps.some(item => ['register', 'old-council', 'change', 'report'].includes(item.id)));
        assert(result.steps.some(item => item.id === 'instalments'));
        assert.equal(result.steps.some(item => item.id === 'reduction'), moneyTight !== 'no' || household === 'one-adult');
        assert(result.steps.length <= (council === 'newham' ? 5 : 4));
        assert(result.sources.some(item => item.url === COUNCILS[council].account));
      }
    }
    const helper = plan({moment: 'settled', council, helper: true});
    assert.match(helper.steps[0].detail, /their band/);
    const parent = plan({moment: 'settled', council, situation: 'single-parent', moneyTight: 'no'});
    assert(parent.steps.some(item => item.id === 'discount'));
    assert(parent.steps.some(item => item.id === 'reduction'));
  }
});
test('guidance-page buttons describe checking options rather than promising an application form', () => {
  for (const council of ['newham', 'southwark']) for (const household of ['unknown', 'one-adult', 'students', 'mixed-students']) {
    const result = plan({moment: 'settled', council, household});
    assert(result.steps.every(item => !/Open|application route|discount routes/i.test(item.action.label)));
  }
});
test('unknown councils give honest finder and national advice without a local form or rule', () => {
  for (const council of ['', 'unknown', 'elsewhere']) for (const {id: moment} of MOMENTS) {
    const result = plan({moment, council});
    assert.equal(result.council, '');
    assert.deepEqual(new Set(result.steps.map(item => item.id)), new Set(['find-council', 'advice']));
    assert(result.steps.every(item => !/newham|southwark/i.test(item.action.url)));
    assert.match(result.caveats.join(' '), /has not identified or checked/);
    assert(!JSON.stringify(result.steps).includes('25%'));
  }
});
test('single-parent route includes both children wording and CTR even when money question is skipped', () => {
  for (const council of ['newham', 'southwark']) {
    const result = plan({council, household: 'one-adult', situation: 'single-parent', moneyTight: 'unknown'});
    const discount = result.steps.find(item => item.id === 'discount');
    assert.match(discount.title, /possible 25%/);
    assert.match(discount.detail, /Children under 18 do not count/);
    assert.equal(discount.action.kind,'bill-check');
    assert.match(discount.detail,/Estimate: about £[0-9]+\/year/);
    assert.match(discount.detail,/if eligible and not already applied/);
    assert(result.steps.some(item => item.id === 'reduction'));
    assert(result.sources.some(item => item.url === 'https://www.gov.uk/council-tax/who-has-to-pay'));
    assert(!result.steps.some(item => item.action.topic));
  }
});
test('low-income plan puts council reduction application before instalments and discretionary help', () => {
  for (const council of ['newham', 'southwark']) {
    const result = plan({council, moment: 'cannot-pay', moneyTight: 'yes'});
    assert.deepEqual(result.steps.map(item => item.id), ['reduction', 'instalments', 'hardship', 'advice', council === 'newham' ? 'energy-payment' : 'bill']);
    assert.equal(result.steps[0].action.url, COUNCILS[council].ctrPreparationGuidance.routes.application.url);
    assert.match(result.caveats.join(' '), /Universal Credit/);
    assert(!result.steps.some(item => item.action.topic));
  }
});
test('students and flat shares never receive an unconditional household exemption', () => {
  for (const council of ['newham', 'southwark']) for (const household of ['students', 'mixed-students', 'flatshare']) {
    const result = plan({council, household});
    const item = result.steps[1];
    assert(['student', 'liability'].includes(item.id));
    assert(!result.steps.some(step => step.id === 'discount'));
    assert(!JSON.stringify(result.steps).includes('you are exempt'));
    if (household === 'mixed-students') assert.match(item.detail, /can still owe/);
  }
  assert(!plan({household: 'students', situation: 'single-parent'}).steps.some(item => item.id === 'discount'));
  assert.match(plan({household: 'one-adult', situation: 'flatmate-left'}).steps[0].title, /flatmate left/);
});
test('moving routes never assume the old home belongs to the new council and first bill has a direct route', () => {
  for (const council of ['newham', 'southwark']) for (const moment of ['before-moving', 'mid-move', 'just-moved']) {
    const result = plan({council, moment, household: 'one-adult', moneyTight: 'yes'});
    const old = result.steps.find(item => item.id === 'old-council');
    assert.equal(old.action.url, 'https://www.gov.uk/find-local-council');
    assert.match(result.caveats.join(' '), /existing move confirmations/);
    assert.deepEqual(result.steps.slice(0, 2).map(step => step.id), ['register', 'old-council']);
    if (moment === 'just-moved') {
      assert.equal(result.steps[2].action.kind, 'bill-check');
      assert.match(result.steps[2].detail, /Wait for the account or bill details/);
    }
    if (council === 'southwark') assert.equal(result.steps.find(item => item.id === 'register').action.url,
      'https://coa.myforms.southwark.gov.uk/CoaPlus/launch');
  }
});
test('unknown chase keeps advice first while bereavement and care have distinct handoffs', () => {
  const chased = plan({moment: 'chased', date: '2026-12-09'});
  assert.equal(chased.steps[0].id, 'advice'); assert.match(chased.steps[0].action.url, /^tel:/);
  assert.equal(chased.date, '2026-12-09'); assert(!own(chased, 'deadline'));
  assert.match(chased.steps.find(item => item.id === 'dispute').title, /Moved out before/);
  assert.match(chased.steps[1].detail, /does not pause recovery/);
  const death = plan({moment: 'death-care', helper: true, careKind: 'bereavement'});
  assert.equal(death.title, 'Their Council Tax plan'); assert.equal(death.steps[0].id, 'report-death');
  assert.match(death.steps[1].detail, /not Council Tax advice/);
  for (const careKind of ['care', 'unknown']) {
    const care = plan({moment: 'death-care', careKind});
    assert.equal(care.steps[0].id, 'care-contact');
    assert(!care.steps.some(step => /death|Cruse|bereavement/.test(JSON.stringify(step))));
  }
  assert.match(death.caveats.join(' '), /does not give permission/);
  assert.match(plan({moment: 'before-moving', helper: true}).steps[0].detail, /^Their move:/);
  assert.match(plan({moment:'before-moving',helper:true,council:'southwark'}).steps[0].detail,/their moving/);
});
const own = (value, key) => Object.hasOwn(value, key);
test('future or expired guidance withholds specific claims instead of showing them as current', () => {
  for (const asOf of ['2026-12-01', '2027-01-06', '2028-01-01']) {
    for (const {id: moment} of MOMENTS) {
      const result = plan({moment, household: 'one-adult'}, {asOf});
      assert.equal(result.current, false);
      assert.deepEqual(result.steps.map(item => item.id), ['advice', 'check-source']);
      assert(!JSON.stringify(result.steps).includes('25%'));
    }
  }
});
test('input boundaries reject unsupported councils, invalid dates and hidden personal fields', () => {
  for (const input of [{council: 'lambeth'}, {moment: 'made-up'}, {household: 'child'}, {helper: 'true'},
    {date: '2026-02-30'}, {date: '2026-12-06T12:00:00Z'}, {postcode: 'PRIVATE'}, {situation: 'married'}]) assert.throws(() => plan(input));
  assert.throws(() => buildResidentPlan(Object.create({moment: 'changed'}), current));
  assert.throws(() => plan({}, {asOf: 'invalid'}));
  assert.equal(plan({date: '2027-12-25', moment: 'before-moving'}).date, '2027-12-25');
});
test('the short plan imports no letter generator or PDF library and uses no runtime network or storage', async () => {
  const code = await readFile(new URL('../dist/resident-plan.js', import.meta.url), 'utf8');
  assert(!/fetch\(|XMLHttpRequest|localStorage|sessionStorage|pdf\.mjs|free-check-model|bill-request\.js/.test(code));
});


test('moving plans use the selected old council, preserve both reports and label entered dates', () => {
  for (const council of ['newham', 'southwark']) for (const previousCouncil of ['', 'other', 'newham', 'southwark']) {
    const result = plan({council, previousCouncil, moment:'just-moved', moveDate:'2026-12-01'});
    assert.deepEqual(result.steps.slice(0,3).map(item=>item.id),['register','old-council','first-bill']);
    assert.equal(result.steps[1].action.url, COUNCILS[previousCouncil]?.moveRecoveryGuidance.routes.moving.url ||
      'https://www.gov.uk/find-local-council');
    assert.match(result.context[0],/2026-12-01/);
    assert.match(result.context[0],/does not decide liability or confirm a council report/);
    assert(!Object.hasOwn(result,'liabilityEnd'));
  }
});
test('all notice stages distinguish the immediate action without calculating a deadline', () => {
  for (const council of ['newham','southwark']) for (const chaseStage of ['reminder','final','summons','enforcement','unknown']) {
    const result=plan({council,moment:'chased',chaseStage,printedDeadline:'2026-12-15'});
    assert.equal(result.steps[0].id, ['reminder','final'].includes(chaseStage) ? 'contact' : 'advice');
    assert.match(result.steps[0].title,new RegExp(chaseStage==='unknown'?'identifying':chaseStage));
    assert.equal(result.steps.length,5);
    assert.match(result.context[0],/2026-12-15/);
    assert.match(result.context[0],/no deadline has been calculated/);
    assert(!Object.hasOwn(result,'deadline'));
    assert(result.steps.some(item=>item.id==='dispute'));
  }
});
test('changed plans distinguish joining, leaving, students and income without collecting private evidence', () => {
  for (const council of ['newham','southwark']) {
    const left=plan({council,changeKind:'flatmate-left'}), joined=plan({council,changeKind:'flatmate-joined'});
    assert.match(left.steps[0].title,/flatmate left/); assert.match(joined.steps[0].title,/new household member/);
    const student=plan({council,changeKind:'student'});
    assert.equal(student.steps[0].action.url,COUNCILS[council].householdProgressGuidance.maintenance.specialists.student.url);
    const income=plan({council,changeKind:'income'});
    assert.deepEqual(income.steps.map(item=>item.id),['reduction','income-change','bill']);
    assert.equal(income.steps[1].action.url,COUNCILS[council].ctrPreparationGuidance.routes.changes.url);
    assert(!JSON.stringify(income.steps).includes('automatically updated'));
  }
});
test('context validation rejects hidden private fields and invalid dates or categories', () => {
  for (const input of [{oldAddress:'PRIVATE'}, {changeKind:'diagnosis'}, {chaseStage:'bailiff guessed'},
    {careKind:'diagnosis'}, {previousCouncil:'lambeth'}, {moveDate:'2026-02-30'},
    {printedDeadline:'2026-12-01T12:00:00Z'}, {printedDeadline:123}, {moveDate:null}]) assert.throws(()=>plan(input));
});

test('pound illustrations are sourced, conditional and withheld when rate review is stale',()=>{
 for(const [council,amount] of [['newham','£486'],['southwark','£492']]){
  const result=plan({moment:'settled',council,household:'one-adult'});
  const discount=result.steps.find(x=>x.id==='discount');assert(discount.detail.includes(amount));
  assert(discount.detail.includes('Band D (2026/27)'));assert(result.sources.some(x=>x.url===COUNCILS[council].annualChargeExample.source));
  assert(!JSON.stringify(plan({moment:'settled',council,household:'one-adult'},{asOf:'2028-01-01'})).includes(amount));
 }
});

test('recovery meanings explain hearing, collection and before-hearing actions using dated council sources', () => {
  for (const council of ['newham','southwark']) {
    const hearing=plan({council,moment:'chased',chaseStage:'summons'});
    assert.match(hearing.steps[0].detail,/court hearing.*liability order/);
    assert.match(hearing.steps[1].detail,/balance, costs.*does not cancel the hearing/);
    assert.equal(hearing.steps[2].action.url,COUNCILS[council].moveRecoveryGuidance.routes.recovery.url);
    assert.equal(hearing.checked,'2026-12-07');
    assert(hearing.sources.some(s=>s.url===COUNCILS[council].moveRecoveryGuidance.routes.recovery.url));
    const enforcement=plan({council,moment:'chased',chaseStage:'enforcement'});
    assert.match(enforcement.steps[0].detail,council==='newham'?/agent.*Fees and a visit may follow/:/agent.*£442.*itemised notice/);
    assert.match(enforcement.steps[1].detail,/Verify the named agent.*does not confirm a hold/);
    if(council==='newham')assert(!JSON.stringify(enforcement.steps).includes('£'));
    else assert.match(enforcement.steps[0].detail,/No fee has been added here/);
    const stale=plan({council,moment:'chased',chaseStage:'summons'},{asOf:'2026-12-06'});
    assert.equal(stale.current,false); assert(!JSON.stringify(stale.steps).includes('liability order'));
  }
  assert.match(plan({moment:'chased',chaseStage:'summons'}).caveats.join(' '),/conflicting summons costs/);
});
test('bereavement and flatshare explain distinct liability questions without assigning a person a debt', () => {
  const newham=plan({moment:'death-care',careKind:'bereavement'});
  assert.match(newham.steps[0].detail,/Tell Us Once/);
  assert.match(newham.steps[2].detail,/Do not assume you must pay an estate bill personally/);
  const southwark=plan({council:'southwark',moment:'death-care',careKind:'bereavement'});
  assert.match(southwark.steps[0].detail,/separate routes.*household.*empty property/);
  for(const council of ['newham','southwark']) {
    const share=plan({council,moment:'settled',household:'flatshare'});
    assert.match(share.steps[1].detail,/Joint liability can cover the whole bill/);
    assert.match(share.caveats.join(' '),/Do not assume every sharer is jointly liable/);
    assert(share.sources.some(s=>s.url==='https://www.legislation.gov.uk/ukpga/1992/14/section/6'));
  }
});

test('Newham summons surfaces sourced payment options without settling the conflicting fee or calculating a date', () => {
  const result=plan({moment:'chased',chaseStage:'summons',printedDeadline:'2027-01-12'});
  const options=result.steps.find(item=>item.id==='notice-guidance');
  assert.match(options.detail,/full summons balance and confirmed costs before the hearing.*£42.50.*six-month/);
  assert.match(options.detail,/confirmed costs/);assert(options.detail.length<=150);
  assert.equal(options.translationPending,true);
  assert.match(result.caveats.join(' '),/£66.50 and £65.*Confirm the full balance/);
  assert(!options.detail.includes('2027-01-12'));assert.equal(result.councilDecision,'not-assessed');
  const other=plan({council:'southwark',moment:'chased',chaseStage:'summons'});
  assert(!JSON.stringify(other.steps).includes('six-month'));assert(!JSON.stringify(other.steps).includes('£42.50'));
});

test('Newham movers get preparation details and separate benefit reporting without extra personal fields', () => {
  for(const moment of ['before-moving','mid-move','just-moved']) {
    const result=plan({moment});const first=result.steps[0];
    assert.match(first.detail,/tenancy\/purchase date.*move-in date.*joint tenants\/owners.*landlord\/agent/);
    assert.match(first.detail,/Housing Benefit\/CTR.*Tell Benefits/);assert(first.detail.length<=150);
    assert.equal(first.translationPending,true);
    assert.match(result.caveats.join(' '),/names of other adults.*separate Benefits report/);
    assert(result.sources.some(source=>source.url.includes('housing-benefit-council-tax-reduction/2')));
    assert(result.sources.some(source=>source.url.includes('council-tax-reduction-ctr-disputes-appeals/3')));
    assert(result.steps.length<=5);
  }
  const southwark=plan({moment:'just-moved',council:'southwark'});
  assert(southwark.steps[0].translationPending);assert(!southwark.steps[0].detail.includes('Have ready'));
});

test('Energy Payment is a Newham upcoming pointer only, never an award or replaced debt-advice route', () => {
  for (const moment of ['cannot-pay','settled']) for (const household of ['unknown','one-adult','students','flatshare']) {
    const result=plan({moment,household});const energy=[...result.steps,...result.related].find(item=>item.id==='energy-payment');
    assert(energy);assert.match(energy.detail,/£100.*starting 4 January 2027.*no award is confirmed/);
    assert.match(energy.action.url,/newham.gov.uk\/council-tax\/100-energy-payment/);
    assert(energy.detail.length<=150);assert.equal(energy.translationPending,true);assert(result.steps.length<=5);
    assert.match(result.caveats.join(' '),/one payment per eligible household.*not a payment per adult/);
    assert.match(result.caveats.join(' '),/Never give bank details by text message/);
    if(moment==='cannot-pay')assert.deepEqual(result.steps.map(item=>item.id),household==='one-adult'
      ?['reduction','discount','instalments','hardship','advice']:['reduction','instalments','hardship','advice','energy-payment']);
    else assert.equal(result.steps[0].id,'bill');
    assert(!plan({moment,household,council:'southwark'}).steps.some(item=>item.id==='energy-payment'));
    for(const asOf of ['2026-12-06','2027-01-04','2027-06-01'])
      {const stale=plan({moment,household},{asOf});assert(![...stale.steps,...stale.related].some(item=>item.id==='energy-payment'));}
  }
});

test('one adult unable to pay retains discount, reduction and urgent help, with only related future energy information',()=>{
  for(const council of ['newham','southwark'])for(const input of [{household:'one-adult'},{situation:'single-parent'}]){
    const value=plan({council,moment:'cannot-pay',...input});
    assert.deepEqual(value.steps.map(s=>s.id),['reduction','discount','instalments','hardship','advice']);
    assert.match(value.steps[1].detail,/Children under 18/);
    assert.equal(value.related.length,council==='newham'?1:0);
    if(value.related.length){assert.equal(value.related[0].checked,'2026-12-07');assert(value.related[0].translationPending);}
  }
});
test('Southwark recovery stages retain dated notices, council-specific contacts and conditional support',()=>{
  const reminder=plan({council:'southwark',moment:'chased',chaseStage:'reminder'});
  assert.match(reminder.steps[0].detail,/7 days.*another 7/);
  const final=plan({council:'southwark',moment:'chased',chaseStage:'final'});
  assert.match(final.steps[0].detail,/two reminders.*third missed payment/);
  const summons=plan({council:'southwark',moment:'chased',chaseStage:'summons',printedDeadline:'2026-12-10'});
  assert.equal(summons.steps[1].action.url,'https://myforms.southwark.gov.uk/COUNCILTAXCOURTENQUIRY/launch');
  assert.match(summons.steps[2].detail,/up to £95.*may add costs/);
  assert.match(summons.caveats.join(' '),/attendance is optional.*read your notice/);
  assert.match(summons.caveats.join(' '),/already with that team/);
  assert.doesNotMatch(JSON.stringify(summons.steps),/£42.50|six-month/);
  const enforcement=plan({council:'southwark',moment:'chased',chaseStage:'enforcement'});
  assert.match(enforcement.steps[0].detail,/£442.*itemised/);
  assert.match(enforcement.steps[2].detail,/already with enforcement.*does not itself confirm a hold/);
  for(const value of [reminder,final,summons,enforcement]){
    assert.equal(value.steps.length,5);assert(value.steps.every(s=>s.detail.length<=150));
    assert(value.steps[0].translationPending);assert(value.sources.some(s=>s.url.includes('southwark.gov.uk/council-tax/if-you-do-not-pay')));
  }
  assert.match(plan({council:'southwark',moment:'just-moved'}).steps[0].detail,/within 21 days/);
});

test('2,880 synthetic council, household, stage, helper and review-date combinations stay bounded',()=>{
  let count=0;
  for(const council of ['newham','southwark'])for(const {id:moment} of MOMENTS)
  for(const household of ['unknown','one-adult','students','mixed-students','flatshare','multiple-adults'])
  for(const chaseStage of ['unknown','reminder','final','summons','enforcement'])for(const helper of [false,true])
  for(const asOf of ['2026-12-07','2027-01-04','2027-02-01']){
    const value=plan({council,moment,household,chaseStage,helper},{asOf});count++;
    assert(value.steps.length<=5&&value.related.length<=1);
    const all=[...value.steps,...value.related];assert.equal(new Set(all.map(s=>s.id)).size,all.length);
    assert(all.every(s=>s.detail.length<=150));
    if(!value.current)assert.equal(value.related.length,0);
    if(council==='southwark'||asOf>='2027-01-04')assert(!all.some(s=>s.id==='energy-payment'));
  }
  assert.equal(count,2880);
});
