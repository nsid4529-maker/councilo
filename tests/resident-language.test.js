import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildResidentPlan,MOMENTS} from '../dist/resident-plan.js';
import {translateResidentPlan,residentMomentLabel,residentPlanContext,residentText,BENGALI_TRANSLATION_NOTE} from '../dist/resident-language.js';
const make=input=>buildResidentPlan({moment:'settled',council:'newham',...input},{asOf:'2026-12-07'});
test('every current plan has Bengali core steps while routes, dates and source URLs stay unchanged',()=>{
  for(const council of ['newham','southwark',''])for(const {id:moment} of MOMENTS)
    for(const household of ['unknown','one-adult','students','mixed-students','flatshare'])
      for(const chaseStage of ['unknown','reminder','final','summons','enforcement']) {
        const original=make({council,moment,household,chaseStage,careKind:'bereavement',moveDate:'2026-12-10',printedDeadline:'2026-12-11'});
        const before=JSON.stringify(original), translated=translateResidentPlan(original,'bn');
        assert.equal(JSON.stringify(original),before); assert.equal(translated.lang,'bn');
        assert.equal(translated.checked,original.checked); assert.equal(translated.reviewAfter,original.reviewAfter);
        assert.equal(translated.councilDecision,'not-assessed');
        assert.deepEqual(translated.sources.map(s=>s.url),original.sources.map(s=>s.url));
        original.steps.forEach((step,index)=>{
          const result=translated.steps[index]; assert.equal(result.id,step.id);
          for(const key of ['url','kind','topic'])assert.equal(result.action[key],step.action[key]);
          for(const [text,source] of [[result.title,step.title],[result.detail,step.detail],[result.action.label,step.action.label]]) {
            assert.match(text,/[\u0980-\u09ff]/);
            if (step.translationPending) {
              assert.equal(text, residentText(source,'bn') === source ? `ইংরেজি মূল নির্দেশনা: ${source}` : residentText(source,'bn'));
            } else assert(!text.startsWith('ইংরেজি মূল'),text);
          }
          for(const amount of step.detail.match(/£[\d,]+/g)||[]) assert(result.detail.includes(amount));
        });
        assert.deepEqual(translated.context.map(s=>s.match(/20\d{2}-\d{2}-\d{2}/)?.[0]),
          original.context.map(s=>s.match(/20\d{2}-\d{2}-\d{2}/)?.[0]));
      }
});
test('pending wording never reuses an older translation by step ID',()=>{
  const plan=make({}), changed={...plan,steps:[{...plan.steps[0],translationPending:true,detail:'Latest verified English facts.'}]};
  const result=translateResidentPlan(changed,'bn');
  assert.equal(result.steps[0].detail,'ইংরেজি মূল নির্দেশনা: Latest verified English facts.');
  assert.deepEqual(result.steps[0].action,{
    ...changed.steps[0].action,label:residentText(changed.steps[0].action.label,'bn') === changed.steps[0].action.label
      ? `ইংরেজি মূল নির্দেশনা: ${changed.steps[0].action.label}` : residentText(changed.steps[0].action.label,'bn')
  });
});
test('English identity and honest fallback preserve unknown instructions instead of inventing a translation',()=>{
  const plan=make({});assert.equal(translateResidentPlan(plan,'en'),plan);
  const changed={...plan,steps:[{id:'new-unknown',title:'New instruction',detail:'Needs human review',action:{label:'Unknown action',url:'https://example.test'}}]};
  const result=translateResidentPlan(changed,'bn');assert.match(result.steps[0].detail,/ইংরেজি মূল নির্দেশনা: Needs human review/);
  assert.equal(residentText('Unmapped text','bn'),'Unmapped text');
  assert.match(BENGALI_TRANSLATION_NOTE,/পেশাদার ভাষা-পর্যালোচনা হয়নি/);
  assert.match(residentText('Download my plan (PDF)','bn'),/ইংরেজি/);
});
test('death, care and urgent stages have distinct labels and translated next actions',()=>{
  assert.equal(residentMomentLabel('death-care','bereavement'),'Someone has died');
  assert.equal(residentMomentLabel('death-care','care'),'Someone needs care');
  assert.notEqual(residentMomentLabel('death-care','care','bn'),residentMomentLabel('death-care','bereavement','bn'));
  const care=translateResidentPlan(make({moment:'death-care',careKind:'care'}),'bn');
  assert(care.steps.every(s=>!s.detail.includes('Cruse')));
  const summons=translateResidentPlan(make({moment:'chased',chaseStage:'summons'}),'bn');
  assert.match(summons.steps[0].detail,/liability order/);assert.match(summons.steps[1].detail,/শুনানি বাতিল হয় না/);
});
test('translations make no network, storage or automated council actions',async()=>{
  const code=await readFile(new URL('../dist/resident-language.js',import.meta.url),'utf8');
  assert(!/fetch\(|XMLHttpRequest|localStorage|sessionStorage|sendBeacon|innerHTML/.test(code));
});
test('Bengali saving consent and controls preserve the privacy warning and no-submission meaning',()=>{
  for(const text of ['Forget this device','I have done this step','Keep this case on this device',
    'Save my plan answers, dates and completed steps on this device until I choose Forget this device.',
    'More problems: payments, bands, complaints and more',
    'Your saved plan is on this device. It is visible to anyone using this browser.',
    'Saved on this device. Your ticks do not confirm anything was sent to a council.',
    'Your calendar provider may sync imported dates.',
    'Your email app opens a draft. You choose whether to send it. Councilo sends nothing.']) {
    assert.notEqual(residentText(text,'bn'),text);assert.match(residentText(text,'bn'),/[\u0980-\u09ff]/);
  }
  const warning='Optional. This can reveal your household or financial situation. Anyone using this browser could see this plan. ' +
    'It is not encrypted or sent to a server. Names, addresses, bill figures, letters, documents and typed descriptions are not saved. ' +
    'Avoid this on a shared device.';
  const translated=residentText(warning,'bn');
  assert.match(translated,/ইচ্ছাধীন/);assert.match(translated,/এনক্রিপ্ট করা নয়/);assert.match(translated,/সার্ভারে পাঠানো হয় না/);
  assert.match(translated,/যে কেউ/);assert.match(translated,/সবার ব্যবহারের ডিভাইসে/);
});
test('Bengali dynamic plan context names the council and distinct death or care moment',()=>{
  const death=residentPlanContext('Newham','death-care','bereavement',true,'bn');
  const care=residentPlanContext('Southwark','death-care','care',false,'bn');
  assert.match(death,/Newham/);assert.match(death,/যাঁকে সাহায্য করছেন/);assert.match(death,/মারা গেছেন/);
  assert.match(care,/Southwark/);assert.match(care,/যত্নের প্রয়োজন/);assert(!care.includes('মারা গেছেন'));
  assert.match(residentPlanContext('','settled','',false,'bn'),/কাউন্সিল মেলানো হয়নি/);
  assert.match(residentPlanContext('Newham','settled','',false),/I already live here/);
});
