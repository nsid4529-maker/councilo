import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {readResidentSession, saveResidentSession, clearResidentSession, readDevicePlan, saveDevicePlan, forgetDevicePlan} from '../dist/resident-session.js';
import {MOMENTS, buildResidentPlan} from '../dist/resident-plan.js';
import {translateResidentPlan, residentText, residentPlanContext, BENGALI_TRANSLATION_NOTE} from '../dist/resident-language.js';
import {inferHousehold} from '../dist/household-inference.js';
import {RESIDENT_TOOLS, residentToolFields, prepareResidentTool} from '../dist/resident-tools-model.js';
import {POSTCODE_SOURCE} from '../dist/council-postcode.js';
import {FREE_CHECK_TOPICS, freeCheckFields, createFreeCheck} from '../dist/free-check-model.js';
import {adviceFor} from '../dist/free-check-advice.js';
import {MAX_PRIVATE_CASE_FILE_BYTES} from '../dist/private-case-file.js';
import {createPlanCalendar, createPlanMailto, createPlanReturnURL, createPlanText, createPlanPDF} from '../dist/resident-plan-return.js';
const html = await readFile(new URL('../dist/free-check.html', import.meta.url), 'utf8');
const toolsSource = await readFile(new URL('../dist/resident-tools.js', import.meta.url), 'utf8');
const source = await readFile(new URL('../dist/resident-entry.js', import.meta.url), 'utf8');
const letterSource = await readFile(new URL('../dist/free-check-ui.js', import.meta.url), 'utf8');
function harness({storage, deviceStorage, fetchSession = async () => ({ok:false}), asyncHistory = false, query = '', realTools = false, realLegacy = false, confirm = () => true, loadPlan, loadLegacy, loadBill, loadTools, loadInference, loadExact = async () => ({lookupExactCouncil: () => ({status: 'unknown'})}), lookup = () => ({status: 'suggested', councils: ['newham']})} = {}) {
  const nodes = new Map(), opened = [], copied = [], billOpened = []; let billCleared = 0;
  class Node {
    constructor(tag = 'div') {this.tag = tag; this.children = []; this.listeners = {}; this.value = ''; this.checked = false;}
    set id(value) {this.nodeId = value; nodes.set('#' + value, this);} get id() {return this.nodeId;}
    append(...items) {this.children.push(...items);}
    replaceChildren(...items) {this.children = items;}
    addEventListener(kind, fn) {this.listeners[kind] = fn;}
    setAttribute(key, value) {this[key] = value;}
    removeAttribute(key) {delete this[key];}
    focus() {this.focused = true;}
    scrollIntoView() {}
    click() {return this.listeners.click?.({preventDefault() {}});}
    reset() {nodes.get('#free-council').value = ''; nodes.get('#free-topic').value = '';}
  }
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) nodes.set('#' + id, new Node());
  nodes.set('a[href="#privacy"]', new Node('a'));
  const url = 'https://borough.synthetic.test/free-check.html' + query;
  const windowListeners = {}, entries = [null], pendingHistory = []; let cursor = 0;
  const browserHistory = {
    replaceState(value) {entries[cursor] = value;},
    pushState(value) {entries.splice(++cursor); entries[cursor] = value;},
    go(delta) {const target=cursor+delta; if(target<0 || target>=entries.length)return;
      const apply=()=>{cursor=target; windowListeners.popstate?.({state:entries[cursor]});};
      if(asyncHistory)pendingHistory.push(apply);else apply();},
    back() {this.go(-1);}, forward() {this.go(1);}
  };
  const context = {window: {history:browserHistory, addEventListener:(type, fn)=>{windowListeners[type]=fn;}}, document: {querySelector: selector => nodes.get(selector), createElement: tag => new Node(tag)},
    location: {href: url}, URL, Blob, setTimeout, MOMENTS, POSTCODE_SOURCE, lookupCouncil: lookup,
    createPlanCalendar, createPlanMailto, createPlanReturnURL, createPlanText, createPlanPDF,
    loadInference:loadInference || (async()=>({inferHousehold})), loadLanguage:async()=>({translateResidentPlan,residentText,residentPlanContext,BENGALI_TRANSLATION_NOTE}),
    loadTools:loadTools || (async()=>({initResidentTools:()=>({open(){},clear(){}})})),
    loadPlanReturn:async()=>({createPlanCalendar, createPlanMailto, createPlanReturnURL, createPlanPDF}), loadExact, inferHousehold,
    fetch:fetchSession, readDevicePlan:()=>readDevicePlan(deviceStorage),
    saveDevicePlan:(value, consent)=>saveDevicePlan(JSON.parse(JSON.stringify(value)), consent, deviceStorage),
    forgetDevicePlan:()=>forgetDevicePlan(deviceStorage), readResidentSession:()=>readResidentSession(storage),
    saveResidentSession:value=>saveResidentSession(value,storage), clearResidentSession:()=>clearResidentSession(storage),
    loadPlan: loadPlan || (async () => ({buildResidentPlan: input => buildResidentPlan(JSON.parse(JSON.stringify(input)), {asOf: '2026-12-07'})})),
    loadBill: loadBill || (async () => ({initBillCheck: () => ({open: input => billOpened.push(input), clear: () => billCleared++})})),
    loadLegacy: loadLegacy || (async () => ({openPreparedCheck: input => {opened.push(input); return true;}})),
    navigator: {clipboard: {writeText: async value => copied.push(value)}}};
  if (realTools) {
    Object.assign(context, {RESIDENT_TOOLS,residentToolFields,prepareResidentTool});
    vm.runInNewContext(toolsSource.replace(/^import .*?;\n/gm, '').replace('export function','function'),context);
    context.loadTools=async()=>({initResidentTools:context.initResidentTools});
  }
  if (realLegacy) {
    let controller;
    context.loadLegacy = async () => {
      if (!controller) {
        const letterContext = {...context, FREE_CHECK_TOPICS, freeCheckFields, adviceFor, MAX_PRIVATE_CASE_FILE_BYTES, Intl,
          arrangementToday:()=>'2026-12-07', createFreeCheck:input=>createFreeCheck(JSON.parse(JSON.stringify(input)), {asOf:'2026-12-07'}),
          CustomEvent:class {constructor(type, options) {this.type=type; this.detail=options.detail;}},
          window:{...context.window, confirm, dispatchEvent:event=>windowListeners[event.type]?.(event)}};
        vm.runInNewContext(letterSource.replace(/^import .*?;\n/gm, '').replace(/^export /gm, ''), letterContext);
        controller = letterContext;
      }
      return controller;
    };
  }
  vm.runInNewContext(source.replace(/^import .*?;\n/gm, '').replace("import('./resident-plan.js')", 'loadPlan()')
    .replace("import('./household-inference.js')", 'loadInference()').replace("import('./resident-language.js')", 'loadLanguage()').replace("import('./resident-tools.js')", 'loadTools()')
    .replace("import('./resident-plan-return.js')", 'loadPlanReturn()').replace("import('./bill-check-ui.js')", 'loadBill()').replace("import('./free-check-ui.js')", 'loadLegacy()').replace("import('./council-postcode-exact.js')", 'loadExact()'), context);
  return {nodes, opened, copied, billOpened, billCleared:()=>billCleared, browserHistory, entries, windowListeners, flushHistory:()=>pendingHistory.splice(0).forEach(fn=>fn()), n: id => nodes.get('#' + id),
    fire: async (id, kind = 'click') => {await nodes.get('#' + id).listeners[kind]({preventDefault() {}}); await new Promise(setImmediate);}};
}
async function walk(h, moment, household = 0, money = 2) {
  let taps = 0;
  await h.n('moment-options').children[MOMENTS.findIndex(item => item.id === moment)].click(); taps++;
  h.n('resident-postcode').value = 'E16 1AA'; await h.fire('postcode-form', 'submit'); taps++;
  assert.equal(h.n('resident-postcode').value, 'E16 1AA');
  await h.n('council-options').children[0].click(); taps++;
  if (['before-moving','mid-move','just-moved','changed','chased'].includes(moment)) {await h.fire('context-form','submit'); taps++;}
  if (!['chased', 'death-care'].includes(moment)) {
    await h.n('household-options').children[household].click(); taps++;
    await h.n('money-options').children[money].click(); taps++;
  }
  await new Promise(setImmediate); return taps;
}
test('every moment reaches a bounded plan with at most one contextual question screen without an account or bill', async () => {
  for (const moment of MOMENTS) {
    const h = harness(); assert((await walk(h, moment.id)) <= 6);
    assert.equal(h.n('plan-screen').hidden, false, moment.id);
    assert(h.n('resident-plan-steps').children.length <= 5);
    assert(h.n('resident-plan-steps').children.every(item => item.children.length === 3));
    assert.equal(h.n('resident-error').textContent, '');
  }
});
test('explicit device saving keeps progress across a new visit and forgetting does not recreate a saved copy', async () => {
  const values=new Map(), storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const h=harness({deviceStorage:storage}); await walk(h,'settled'); assert.equal(readDevicePlan(storage),null);
  h.n('remember-device').checked=true; await h.fire('remember-device','change');
  const tick=h.n('resident-plan-steps').children[0].children[3].children[0]; tick.checked=true;tick.listeners.change();
  h.n('plan-calendar-date').value='2027-01-04';await h.fire('plan-calendar-date','change');
  assert.equal(readDevicePlan(storage).completed.length,1);
  const next=harness({deviceStorage:storage});await new Promise(setImmediate);
  assert.equal(next.n('plan-screen').hidden,false);assert.equal(next.n('plan-calendar-date').value,'2027-01-04');
  assert(next.n('resident-plan-steps').children[0].children[3].children[0].checked);
  await next.fire('forget-device');assert.equal(readDevicePlan(storage),null);assert.equal(next.n('remember-device').checked,false);
  await next.n('money-options').children[1].click();await new Promise(setImmediate);assert.equal(readDevicePlan(storage),null);
});
test('Start again clears actual letter details only after confirmation and the new plan survives refresh', async () => {
  const values=new Map(), storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  let approved=false;
  const h=harness({storage,realLegacy:true,confirm:()=>approved}); await walk(h,'settled');
  await h.fire('open-advanced');
  h.n('free-council').value='newham';await h.fire('free-council','change');
  h.n('free-topic').value='wrong-start';await h.fire('free-topic','change');
  h.n('answer-billedFrom').value='2026-01-01';h.n('answer-actualStart').value='2026-01-03';
  await h.fire('free-form','submit');
  h.n('contact-fullName').value='Synthetic Resident';h.n('contact-accountReference').value='SYNTHETIC-123';
  await h.fire('contact-fields','input');await h.fire('free-form','submit');
  assert.match(h.n('free-draft').value,/Synthetic Resident/);
  await h.fire('return-to-plan');
  const saved=JSON.stringify(readResidentSession(storage));
  await h.fire('resident-restart');
  assert.equal(h.n('contact-fullName').value,'Synthetic Resident');
  assert.equal(JSON.stringify(readResidentSession(storage)),saved);
  assert.equal(h.n('plan-screen').hidden,false);
  approved=true;await h.fire('resident-restart');await h.fire('open-advanced');
  for(const id of ['contact-fullName','contact-accountReference','free-draft','free-council','free-topic']) assert.equal(h.n(id).value,'',id);
  assert.equal(h.n('free-questions').children.length,0);
  await h.fire('return-to-plan');await walk(h,'settled',2,1);
  assert.equal(readResidentSession(storage).answers.household,'multiple-adults');
  const refreshed=harness({storage});await new Promise(setImmediate);
  assert.equal(refreshed.n('plan-screen').hidden,false);
  assert.equal(readResidentSession(storage).answers.household,'multiple-adults');
});
test('newer tab answers take precedence over a different saved device plan', async()=>{
  const memory=()=>{const data=new Map();return {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};};
  const device=memory(),tab=memory();
  saveDevicePlan({answers:{moment:'settled',council:'newham',household:'one-adult',moneyTight:'yes',helper:false},
    completed:['bill'],checkDate:'2027-01-01'},true,device);
  saveResidentSession({answers:{moment:'settled',council:'southwark',household:'multiple-adults',moneyTight:'no',helper:false},
    screen:'plan',navigation:{id:'123',index:0,screens:['plan']}},tab);
  const h=harness({storage:tab,deviceStorage:device});await new Promise(setImmediate);
  assert.match(h.n('resident-plan-context').textContent,/Southwark/);assert.equal(h.n('plan-calendar-date').value,'');
  assert.equal(h.n('resident-plan-steps').children[0].children[3].children[0].checked,false);
});
test('failed deletion does not claim removal or reset the current plan',async()=>{
  let raw;const device={getItem:()=>raw,setItem:(_,v)=>{raw=v;},removeItem(){throw Error('denied');}};
  let cleared=false;const h=harness({deviceStorage:device,loadLegacy:async()=>({confirmClearLetter:()=>true,clearLetter:()=>{cleared=true;}})});
  await walk(h,'settled');h.n('remember-device').checked=true;await h.fire('remember-device','change');
  await h.fire('open-advanced');await h.fire('return-to-plan');
  await h.fire('resident-restart');assert.equal(h.n('plan-screen').hidden,false);assert(h.n('remember-device').checked);
  assert.match(h.n('device-save-status').textContent,/Could not remove/);assert(raw);assert.equal(cleared,false);
});
test('forgetting in another tab prevents an old page recreating the stored plan',async()=>{
  const values=new Map(),device={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const h=harness({deviceStorage:device});await walk(h,'settled');h.n('remember-device').checked=true;await h.fire('remember-device','change');
  forgetDevicePlan(device);h.windowListeners.storage({key:'borough-device-plan-v1',newValue:null});await new Promise(setImmediate);
  assert.equal(h.n('remember-device').checked,false);assert.equal(readDevicePlan(device),null);
  await h.n('money-options').children[1].click();await new Promise(setImmediate);assert.equal(readDevicePlan(device),null);
});
test('specialist tools are reachable without an account and native Back returns to the plan', async () => {
  const opened=[];const h=harness({loadTools:async()=>({initResidentTools:()=>({open:x=>opened.push(x),clear(){}})})});
  await walk(h,'settled');await h.fire('open-specialist-tools');assert.equal(opened[0].councilId,'newham');
  assert.equal(h.n('specialist-tools-screen').hidden,false);h.browserHistory.back();
  assert.equal(h.n('plan-screen').hidden,false);assert.equal(h.n('specialist-tools-screen').hidden,true);
});
test('About urgent-help link opens the advice section directly',async()=>{
  const h=harness({query:'?help=urgent'});await new Promise(setImmediate);
  assert.equal(h.n('legacy-check').hidden,false);assert.equal(h.n('urgent-help').open,true);
});
test('Bengali plan preserves routes and makes the English PDF limit explicit', async()=>{
  const h=harness();await walk(h,'settled');h.n('resident-language').value='bn';await h.fire('resident-language','change');
  assert.match(h.n('resident-plan-steps').children[0].children[0].textContent,/[\u0980-\u09ff]/);
  assert.match(h.n('download-plan-pdf').textContent,/ইংরেজি/);assert.equal(h.n('language-note').hidden,false);
  h.n('resident-language').value='en';await h.fire('resident-language','change');
  assert.equal(h.n('resident-plan-steps').children[0].children[0].textContent,'Compare the bill inside Councilo');
});
test('single parent and helper mode expose reduction and discount with no automatic entitlement', async () => {
  const h = harness(); h.n('resident-helper').checked = true; await h.fire('resident-helper', 'change');
  await walk(h, 'just-moved', 1, 0);
  assert.equal(h.n('resident-plan-title').textContent, 'What they can do next');
  const titles = h.n('resident-plan-steps').children.map(item => item.children[0].textContent).join(' ');
  assert.match(titles, /25%/); assert.match(titles, /low income/);
  assert(h.n('resident-plan-steps').children.some(item => /under 18/.test(item.children[1].textContent)));
  const details = h.n('resident-plan-steps').children.map(item => item.children[1].textContent);
  assert(h.n('plan-caveats').children.every(item => !details.includes(item.textContent)));
});
test('elsewhere is a real exit and return links never contain entered postcode or situation', async () => {
  const h = harness({query: '?private=synthetic-private'});
  await h.n('moment-options').children[0].click(); await h.fire('skip-postcode');
  await h.n('council-options').children[2].click(); await new Promise(setImmediate);
  assert.equal(h.n('plan-screen').hidden, false);
  assert.match(h.n('resident-plan-steps').children[0].children[2].href, /gov.uk\/find-local-council/);
  await h.fire('copy-plan-link'); assert(!h.copied[0].includes('private'));
  assert(!h.n('email-plan-link').href.includes('synthetic-private'));
});
test('a late model load cannot restore a discarded plan', async () => {
  let finish;
  const h = harness({loadPlan: () => new Promise(resolve => {finish = resolve;})});
  await h.n('moment-options').children[MOMENTS.findIndex(x => x.id === 'chased')].click(); await h.fire('skip-postcode');
  await h.n('council-options').children[0].click(); await h.fire('context-form','submit'); await h.fire('resident-restart');
  finish({buildResidentPlan}); await new Promise(setImmediate);
  assert.equal(h.n('moment-screen').hidden, false);
  assert.equal(h.n('plan-screen').hidden, true);
  assert.equal(h.n('resident-plan-steps').children.length, 0);
});
test('private queries cannot choose a duplicated council in legacy or moment entry', async () => {
  const h = harness({query: '?topic=instalments&council=newham&council=southwark&account=synthetic'});
  await new Promise(setImmediate); assert.equal(h.opened[0].council, ''); assert(!('account' in h.opened[0]));
  const m = harness({query: '?moment=changed&council=newham&council=southwark'});
  assert.equal(m.n('council-screen').hidden, false);
});
test('a late letter-tool load cannot replace a restarted journey', async () => {
  let finish, opens = 0;
  const h = harness({loadLegacy: () => new Promise(resolve => {finish = resolve;})});
  await walk(h, 'chased');
  h.n('resident-plan-steps').children[3].children[2].click();
  await h.fire('resident-restart');
  finish({openPreparedCheck: () => {opens++; return true;}}); await new Promise(setImmediate);
  assert.equal(opens, 0); assert.equal(h.n('moment-screen').hidden, false);
  assert.notEqual(h.n('resident-journey').hidden, true);
});
test('the first question loads under 150 KB without the council rules, letter builders or PDF engine', async () => {
  const pending = ['free-check.html', ...[...html.matchAll(/(?:href|src)="\.\/([^"?#]+\.(?:css|js))"/g)].map(match => match[1])];
  const seen = new Set(); let bytes = 0;
  while (pending.length) {
    const file = pending.pop(); if (seen.has(file)) continue; seen.add(file);
    const data = await readFile(new URL('../dist/' + file, import.meta.url)); bytes += data.byteLength;
    if (file.endsWith('.js')) pending.push(...[...data.toString().matchAll(/^import .*? from ['"]\.\/([^'"]+)['"]/gm)].map(match => match[1]));
  }
  assert(bytes < 150000, `Initial static assets: ${bytes} bytes`);
  for (const heavy of ['councils.js', 'free-check-ui.js', 'vendor/pdf.mjs']) assert(!seen.has(heavy), heavy);
});

test('Back preserves answers and date, and editing regenerates the current plan', async () => {
  const h = harness(); await walk(h, 'settled', 1, 0);
  h.n('plan-calendar-date').value = '2026-12-20';
  await h.fire('resident-back'); assert.equal(h.n('money-screen').hidden, false);
  assert.equal(h.n('money-current').textContent, 'Selected: Yes');
  await h.n('money-options').children[1].click(); await new Promise(setImmediate);
  assert.equal(h.n('plan-calendar-date').value, '2026-12-20');
  assert.equal(h.n('money-current').textContent, 'Selected: No');
  await h.fire('resident-back'); await h.fire('resident-back');
  assert.equal(h.n('household-screen').hidden, false);
  assert.match(h.n('household-current').textContent, /children/);
  await h.fire('resident-back'); assert.equal(h.n('resident-postcode').value, 'E16 1AA');
  await h.fire('resident-back'); assert.equal(h.n('moment-screen').hidden, false);
  assert.equal(h.n('resident-back').hidden, true);
});
test('a complete postcode match skips council confirmation and remains correctable', async () => {
  const h = harness({loadExact: async () => ({lookupExactCouncil: () => ({status: 'matched', council: 'southwark'})})});
  await h.n('moment-options').children[3].click(); h.n('resident-postcode').value = 'SE1 0AB';
  await h.fire('postcode-form', 'submit');
  assert.equal(h.n('household-screen').hidden, false);
  assert.match(h.n('matched-council').textContent, /Southwark.*full postcode/);
  await h.fire('resident-back'); assert.equal(h.n('resident-postcode').value, 'SE1 0AB');
  await h.fire('skip-postcode'); await h.n('council-options').children[0].click();
  assert.match(h.n('matched-council').textContent, /Newham.*selected by you/);
});
test('late exact lookup cannot override a manual choice or Back navigation', async () => {
  for (const action of ['manual', 'back']) {
    let finish;
    const h = harness({loadExact: () => new Promise(resolve => {finish = resolve;})});
    await h.n('moment-options').children[3].click(); await h.fire('skip-postcode');
    const manual = h.n('council-options').children[1];
    h.n('resident-postcode').value = 'E16 1AA';
    const pending = h.fire('postcode-form', 'submit');
    assert.equal(h.n('council-options').hidden, true);
    if (action === 'manual') await manual.click(); else await h.fire('resident-back');
    finish({lookupExactCouncil: () => ({status: 'matched', council: 'newham'})}); await pending;
    if (action === 'manual') assert.match(h.n('matched-council').textContent, /Southwark.*selected by you/);
    else assert.equal(h.n('moment-screen').hidden, false);
  }
});
test('failed directory gives manual choice without inventing a match', async () => {
  const h = harness({loadExact: async () => {throw new Error('offline');}});
  await h.n('moment-options').children[3].click(); h.n('resident-postcode').value = 'E16 1AA';
  await h.fire('postcode-form', 'submit');
  assert.equal(h.n('council-screen').hidden, false); assert.equal(h.n('council-options').hidden, false);
  assert.match(h.n('postcode-status').textContent, /could not load/);
});
test('return from help restores the editing screen instead of an older plan', async () => {
  const h = harness(); await walk(h, 'settled');
  await h.fire('resident-back'); await h.fire('resident-back');
  await h.n('household-options').children[3].click();
  await h.fire('urgent-help-link'); await h.fire('return-to-plan');
  assert.equal(h.n('money-screen').hidden, false); assert.equal(h.n('plan-screen').hidden, true);
  await h.fire('resident-back'); assert.equal(h.n('household-screen').hidden, false);
});

async function typedHousehold(h, {description = 'I live with three other full time adults', adults = 'multiple', students = 'none'} = {}) {
  await h.n('moment-options').children[MOMENTS.findIndex(item => item.id === 'settled')].click();
  await h.fire('skip-postcode'); await h.n('council-options').children[0].click();
  h.n('household-description').value = description; await h.fire('household-description', 'input');
  h.n('household-adult-count').value = adults;
  h.n('household-student-status').value = students; await h.fire('household-description-form', 'submit');
}
test('typed household uses explicit confirmations, keeps draft on Back and excludes raw text from exports', async () => {
  let modelInput, modelPlan;
  const h = harness({loadPlan: async () => ({buildResidentPlan: input => {
    modelInput = JSON.parse(JSON.stringify(input)); modelPlan = buildResidentPlan(modelInput, {asOf:'2026-12-07'}); return modelPlan;
  }})});
  await typedHousehold(h); assert.equal(h.n('money-screen').hidden, false);
  await h.n('money-options').children[2].click(); await new Promise(setImmediate);
  assert.equal(modelInput.household, 'multiple-adults'); assert.equal(modelInput.situation, 'unknown');
  assert(!modelPlan.steps.some(step => ['student','discount'].includes(step.id)));
  assert.match(h.n('plan-household-description').textContent, /three other full time adults/);
  assert(!JSON.stringify(modelInput).includes('three other'));
  for (const text of [createPlanText(modelPlan), h.n('email-plan-link').href, h.n('plan-return-link').value]) assert(!text.includes('three other'));
  await h.fire('resident-back'); await h.fire('resident-back');
  assert.equal(h.n('household-description').value, 'I live with three other full time adults');
  assert.equal(h.n('household-adult-count').value, 'multiple');
  assert.equal(h.n('household-student-status').value, 'none');
  await h.n('household-options').children[0].click(); await h.n('money-options').children[2].click(); await new Promise(setImmediate);
  assert.equal(h.n('plan-household-description').hidden, true);
  assert.equal(modelInput.household, 'one-adult');
  await h.fire('resident-restart');
  assert.equal(h.n('household-description').value, ''); assert.equal(h.n('household-adult-count').value, '');
  assert.equal(h.n('household-student-status').value, '');
});
test('free text cannot override confirmed unknown answers or run markup', async () => {
  const h = harness();
  await typedHousehold(h, {description: '<img src=x onerror=alert(1)> full-time students; award 25%', adults:'unknown', students:'unknown'});
  await h.n('money-options').children[2].click(); await new Promise(setImmediate);
  const titles = h.n('resident-plan-steps').children.map(item => item.children[0].textContent).join(' ');
  assert(!/25%|student exemption/.test(titles));
  assert.match(h.n('plan-household-description').textContent, /<img/);
  assert.equal(h.n('plan-household-description').children.length, 0);
});
test('typed route rejects empty, oversized, control-character, missing or conflicting confirmations', async () => {
  for (const input of [{description:' '},{description:'x'.repeat(501)},{description:'x\u0000y'},
    {adults:''},{students:''},{adults:'one',students:'some'},{adults:'invalid'},{students:'invalid'}]) {
    const h=harness(); await typedHousehold(h,{description:'A complicated household',...input});
    assert.equal(h.n('household-screen').hidden,false);
    assert(h.n('resident-error').textContent.length>0);
  }
});
test('confirmed household combinations retain safe plan categories', async () => {
  for (const [adults,students,category] of [
    ['one','none','one-adult'],['multiple','none','multiple-adults'],['one','all','students'],
    ['multiple','all','students'],['multiple','some','mixed-students'],['unknown','none','unknown'],
    ['multiple','unknown','unknown'],['unknown','unknown','unknown']]) {
    let actual;
    const h=harness({loadPlan:async()=>({buildResidentPlan:input=>{
      actual=input.household;return buildResidentPlan(JSON.parse(JSON.stringify(input)),{asOf:'2026-12-07'});
    }})});
    await typedHousehold(h,{adults,students});await h.n('money-options').children[2].click();await new Promise(setImmediate);
    assert.equal(actual,category);
  }
});

test('clear typed details continue without repeating household questions', async () => {
  const h = harness();
  await h.n('moment-options').children[3].click(); await h.fire('skip-postcode');
  await h.n('council-options').children[0].click();
  h.n('household-description').value = 'There are four adults. None of us are students.';
  await h.fire('household-description','input');
  assert.equal(h.n('household-adult-count').value,'multiple');
  assert.equal(h.n('household-student-status').value,'none');
  assert.equal(h.n('household-adult-question').hidden,true);
  assert.equal(h.n('household-student-question').hidden,true);
  await h.fire('household-description-form','submit');
  assert.equal(h.n('money-screen').hidden,false);
  assert.match(h.n('money-household-summary').textContent,/two or more adults; no full-time students/);
});
test('ambiguous full time adults infers adult count and asks only student status', async () => {
  const h = harness();
  await h.n('moment-options').children[3].click(); await h.fire('skip-postcode'); await h.n('council-options').children[0].click();
  h.n('household-description').value='I live with three other full time adults'; await h.fire('household-description','input');
  assert.equal(h.n('household-adult-count').value,'multiple');
  assert.equal(h.n('household-adult-question').hidden,true);
  assert.equal(h.n('household-student-status').value,'');
  assert.equal(h.n('household-student-question').hidden,false);
  h.n('household-student-status').value='none'; await h.fire('household-description-form','submit');
  assert.equal(h.n('money-screen').hidden,false);
});

test('bare kids inference explains the age assumption and lets the resident correct it', async () => {
  const h=harness();
  h.n('household-description').value='Me and my two kids'; await h.fire('household-description','input');
  assert.equal(h.n('household-adult-count').value,'one');
  assert.match(h.n('household-inference-summary').textContent,/If any of your children are 18 or older, change the adult count below/);
  assert.equal(h.n('household-edit-inference').hidden,false);
  await h.fire('household-edit-inference'); assert.equal(h.n('household-adult-question').hidden,false);
  h.n('household-description').value='Me and my two adult kids'; await h.fire('household-description','input');
  assert.equal(h.n('household-adult-count').value,''); assert.equal(h.n('household-adult-question').hidden,false);
  assert.doesNotMatch(h.n('household-inference-summary').textContent,/From your description: one adult|If any of your children/);
});
test('inferred facts can be corrected and editing the description clears stale corrections', async () => {
  const h = harness(); await typedHousehold(h);
  await h.fire('resident-back');
  h.n('household-description').value='I live alone. I am not a student.'; await h.fire('household-description','input');
  assert.equal(h.n('household-adult-count').value,'one');
  await h.fire('household-edit-inference'); assert.equal(h.n('household-adult-question').hidden,false);
  h.n('household-adult-count').value='multiple'; await h.fire('household-adult-count','change');
  await h.fire('household-description-form','submit');
  assert.match(h.n('money-household-summary').textContent,/two or more adults/);
  await h.fire('resident-back');
  h.n('household-description').value='My circumstances are complicated'; await h.fire('household-description','input');
  assert.equal(h.n('household-adult-count').value,''); assert.equal(h.n('household-student-status').value,'');
  assert.equal(h.n('household-adult-question').hidden,false);
});

test('native Back and Forward restore the flow without putting private answers in history', async () => {
  const h=harness(); await walk(h,'settled',1,0);
  h.n('plan-calendar-date').value='2026-12-20';
  h.browserHistory.back(); assert.equal(h.n('money-screen').hidden,false);
  h.browserHistory.back(); assert.equal(h.n('household-screen').hidden,false);
  h.browserHistory.back(); assert.equal(h.n('resident-postcode').value,'E16 1AA');
  h.browserHistory.forward(); assert.equal(h.n('household-screen').hidden,false);
  h.browserHistory.forward(); h.browserHistory.forward(); assert.equal(h.n('plan-screen').hidden,false);
  assert.equal(h.n('plan-calendar-date').value,'2026-12-20');
  assert(h.entries.every(entry=>Object.keys(entry).sort().join(',')==='borough,index'));
  assert(!JSON.stringify(h.entries).includes('E16'));
});
test('restart prevents interaction while asynchronous native history returns to the start', async () => {
  const h=harness({asyncHistory:true}); await walk(h,'settled');
  await h.fire('resident-restart');
  assert.equal(h.n('resident-journey').inert,true); assert.equal(h.n('resident-back').hidden,true);
  h.flushHistory();
  assert.equal(h.n('resident-journey').inert,false); assert.equal(h.n('moment-screen').hidden,false);
  await h.n('moment-options').children[3].click(); assert.equal(h.n('council-screen').hidden,false);
  h.browserHistory.back(); h.flushHistory(); assert.equal(h.n('moment-screen').hidden,false);
});
test('letter stages share native history and reopening explicitly restores questions', async () => {
  const restored=[];
  const h=harness({loadLegacy:async()=>({openPreparedCheck:()=>true,restoreLetterScreen:screen=>{restored.push(screen);return true;}})});
  await walk(h,'settled'); await h.fire('urgent-help-link');
  h.windowListeners['borough-letter-screen']({detail:{screen:'details'}});
  h.windowListeners['borough-letter-screen']({detail:{screen:'result'}});
  h.browserHistory.back(); assert.equal(restored.at(-1),'details');
  h.browserHistory.forward(); assert.equal(restored.at(-1),'result');
  await h.fire('return-to-plan'); assert.equal(h.n('plan-screen').hidden,false);
  await h.fire('open-advanced'); assert.equal(restored.at(-1),'questions');
  h.browserHistory.back(); assert.equal(h.n('plan-screen').hidden,false);
});

function memorySession() {
  const values = new Map();
  return {getItem:key=>values.get(key), setItem:(key,value)=>values.set(key,value), removeItem:key=>values.delete(key), values};
}
test('refresh restores the plan and native Back without storing private text or postcode', async () => {
  const storage=memorySession(), first=harness({storage});
  await typedHousehold(first, {description:'I live with three other adults at PRIVATE ADDRESS', adults:'multiple', students:'none'});
  await first.n('money-options').children[0].click(); await new Promise(setImmediate);
  const raw=[...storage.values.values()].join('');
  assert(!raw.includes('PRIVATE') && !raw.includes('ADDRESS') && !raw.includes('E16'));
  const second=harness({storage}); await new Promise(setImmediate);
  assert.equal(second.n('plan-screen').hidden,false);
  assert.equal(second.n('household-description').value,'');
  assert.equal(second.n('money-current').textContent,'Selected: Yes');
  assert.equal(second.n('resident-plan-steps').children.length,first.n('resident-plan-steps').children.length);
  const saved=readResidentSession(storage);
  second.windowListeners.popstate({state:{borough:saved.navigation.id,index:saved.navigation.index-1}});
  assert.equal(second.n('money-screen').hidden,false);
  second.windowListeners.popstate({state:{borough:saved.navigation.id,index:saved.navigation.index}});
  assert.equal(second.n('plan-screen').hidden,false);
  await second.fire('resident-restart'); assert.equal(readResidentSession(storage),null);
});
test('unavailable session storage does not interrupt the plan and explains refresh risk', async () => {
  const h=harness({storage:{getItem(){throw Error('blocked');},setItem(){throw Error('blocked');},removeItem(){throw Error('blocked');}}});
  await walk(h,'settled'); assert.equal(h.n('plan-screen').hidden,false);
  assert.match(h.n('session-progress-note').textContent,/could not keep/);
});
test('free check does not fetch a blocked account session or advertise unavailable sign-in', async () => {
  let calls=0; const h=harness({fetchSession:async()=>{calls++;return {ok:true};}});await new Promise(setImmediate);
  assert.equal(calls,0);assert.notEqual(h.n('existing-workspace-link').hidden,false);
  assert.match(html, /id="existing-workspace-link"[^>]*hidden/);
  assert(!html.includes('are still available'));
});

test('no-match postcode remains editable and moving details route through a compact optional screen', async () => {
  let input;
  const storage=memorySession(), h=harness({storage, loadPlan:async()=>({buildResidentPlan:value=>{
    input=JSON.parse(JSON.stringify(value)); return buildResidentPlan(input,{asOf:'2026-12-07'});
  }})});
  await h.n('moment-options').children[0].click();h.n('resident-postcode').value='E16 1AA';
  await h.fire('postcode-form','submit');assert.equal(h.n('resident-postcode').value,'E16 1AA');
  await h.n('council-options').children[1].click();assert.equal(h.n('context-screen').hidden,false);
  h.n('move-date').value='2026-12-20';h.n('old-address').value='42 Synthetic Old Street';h.n('previous-council').value='newham';
  await h.fire('context-form','submit');await h.n('household-options').children[0].click();await h.n('money-options').children[1].click();
  await new Promise(setImmediate);
  assert.equal(input.moveDate,'2026-12-20');assert.equal(input.previousCouncil,'newham');assert(!('oldAddress' in input));
  assert.match(h.n('plan-old-address').textContent,/42 Synthetic Old Street/);
  const raw=[...storage.values.values()].join('');assert(!raw.includes('Synthetic Old') && !raw.includes('2026-12-20'));
});
test('notice stage and exact printed date are asked before a chased plan, with no inferred deadline', async () => {
  let input;const h=harness({loadPlan:async()=>({buildResidentPlan:value=>{input=JSON.parse(JSON.stringify(value));return buildResidentPlan(input,{asOf:'2026-12-07'});}})});
  await h.n('moment-options').children[6].click();await h.fire('skip-postcode');await h.n('council-options').children[0].click();
  assert.equal(h.n('chase-context').hidden,false);h.n('chase-stage').value='summons';h.n('printed-deadline').value='2026-12-15';
  await h.fire('context-form','submit');assert.equal(input.chaseStage,'summons');assert.equal(input.printedDeadline,'2026-12-15');
  assert.equal(h.n('plan-screen').hidden,false);
});
test('care and bereavement are separate choices and changed households ask what changed', async () => {
  for (const [index,kind] of [[7,'bereavement'],[8,'care']]) {
    let input;const h=harness({loadPlan:async()=>({buildResidentPlan:value=>{input=JSON.parse(JSON.stringify(value));return buildResidentPlan(input,{asOf:'2026-12-07'});}})});
    await h.n('moment-options').children[index].click();await h.fire('skip-postcode');await h.n('council-options').children[0].click();
    await new Promise(setImmediate);assert.equal(input.careKind,kind);
  }
  const h=harness();await h.n('moment-options').children[4].click();await h.fire('skip-postcode');await h.n('council-options').children[0].click();
  assert.equal(h.n('change-context').hidden,false);h.n('change-kind').value='flatmate-joined';await h.fire('context-form','submit');
  assert.equal(h.n('household-screen').hidden,false);
});
test('clear typing submits directly without repeating inferred fields, and settled options omit a departed flatmate', async () => {
  const h=harness();await h.n('moment-options').children[3].click();await h.fire('skip-postcode');await h.n('council-options').children[0].click();
  assert(!h.n('household-options').children.some(item=>/flatmate left/i.test(item.textContent)));
  h.n('household-description').value='I live alone. I am not a student.';
  await h.fire('household-description-form','submit');assert.equal(h.n('money-screen').hidden,false);
  assert.equal(h.n('household-adult-question').hidden,true);assert.equal(h.n('household-student-question').hidden,true);
});
test('context rejects invalid dates and oversized addresses without leaving the questions', async () => {
  const h=harness();await h.n('moment-options').children[0].click();await h.fire('skip-postcode');await h.n('council-options').children[0].click();
  h.n('move-date').value='2026-02-30';await h.fire('context-form','submit');assert.equal(h.n('context-screen').hidden,false);
  assert.match(h.n('resident-error').textContent,/Check the moving date/);
  h.n('move-date').value='';h.n('old-address').value='x'.repeat(301);await h.fire('context-form','submit');
  assert.equal(h.n('context-screen').hidden,false);assert.match(h.n('resident-error').textContent,/old address/);
});
test('refresh keeps context categories but discards optional dates and old address', async () => {
  const storage=memorySession(),h=harness({storage});
  await h.n('moment-options').children[0].click();await h.fire('skip-postcode');await h.n('council-options').children[0].click();
  h.n('move-date').value='2026-12-19';h.n('old-address').value='Private synthetic old home';h.n('previous-council').value='southwark';
  await h.fire('context-form','submit');await h.fire('resident-back');
  const again=harness({storage});await new Promise(setImmediate);
  assert.equal(again.n('context-screen').hidden,false);assert.equal(again.n('previous-council').value,'southwark');
  assert.equal(again.n('move-date').value,'');assert.equal(again.n('old-address').value,'');
});

test('Back from a refreshed completed plan rebuilds its contextual questions', async () => {
  for (const moment of ['before-moving','chased','changed']) {
    const storage=memorySession(),first=harness({storage});await walk(first,moment);
    const saved=readResidentSession(storage),again=harness({storage});await new Promise(setImmediate);
    assert.equal(again.n('plan-screen').hidden,false);
    again.windowListeners.popstate({state:{borough:saved.navigation.id,index:saved.navigation.screens.lastIndexOf('context')}});
    assert.equal(again.n('context-screen').hidden,false);
    const relevant={'before-moving':'moving-context',chased:'chase-context',changed:'change-context'}[moment];
    assert.equal(again.n(relevant).hidden,false);
    assert.equal(again.n('care-context').hidden,true);
  }
});

test('native Back and Forward retain unfinished contextual answers without saving them', async () => {
  for (const moment of ['before-moving','chased','changed']) {
    const h=harness();await h.n('moment-options').children[MOMENTS.findIndex(item=>item.id===moment)].click();
    await h.fire('skip-postcode');await h.n('council-options').children[0].click();
    const field={'before-moving':'old-address',chased:'printed-deadline',changed:'change-kind'}[moment];
    const value={'before-moving':'Unsubmitted synthetic address',chased:'2026-12-18',changed:'income'}[moment];
    h.n(field).value=value;h.browserHistory.back();h.browserHistory.forward();
    assert.equal(h.n('context-screen').hidden,false);assert.equal(h.n(field).value,value);
  }
});


test('bill comparison opens directly and native Back/Forward keeps its existing form controller', async () => {
  const h = harness(); await h.fire('open-bill-check');
  assert.equal(h.n('bill-check-screen').hidden, false); assert.equal(h.n('resident-journey').hidden, true);
  assert.equal(h.billOpened.length, 2); assert.equal(h.billOpened[0].councilId, ''); assert.equal(h.billOpened[1], undefined);
  h.n('bill-charge').value = '1234.56'; h.n('bill-from').value = '2026-05-19';
  await h.fire('bill-check-back'); assert.equal(h.n('moment-screen').hidden, false);
  assert.equal(h.n('bill-check-screen').hidden, true);
  h.browserHistory.forward(); assert.equal(h.n('bill-check-screen').hidden, false);
  assert.equal(h.n('bill-charge').value, '1234.56'); assert.equal(h.n('bill-from').value, '2026-05-19');
  assert(!JSON.stringify(h.entries).includes('1234.56')); assert(!JSON.stringify(h.entries).includes('2026-05-19'));
});
test('cancelling a bill context change keeps the current plan and navigation',async()=>{
  const h=harness({loadBill:async()=>({initBillCheck:()=>({open:()=>false})})});
  await walk(h,'settled');const history=JSON.stringify(h.entries), hidden=h.n('resident-journey').hidden;
  await h.fire('open-bill-check');
  assert.equal(h.n('resident-journey').hidden,hidden);assert.equal(h.n('plan-screen').hidden,false);
  assert.notEqual(h.n('bill-check-screen').hidden,false);assert.equal(JSON.stringify(h.entries),history);
});
test('bill plan actions keep household context locally and do not open the letter tool', async () => {
  const h = harness(); await walk(h, 'settled');
  const action = h.n('resident-plan-steps').children.flatMap(x => x.children).find(x => x.textContent === 'Compare my bill');
  assert(action); await action.click(); await new Promise(setImmediate);
  assert.equal(h.billOpened[0].councilId, 'newham'); assert.equal(h.billOpened[0].household, 'one-adult');
  assert.equal(h.opened.length, 0); await h.fire('bill-check-back'); assert.equal(h.n('plan-screen').hidden, false);
  await h.fire('resident-restart'); assert.equal(h.billCleared(), 1);
});
test('late bill module cannot reopen a restarted journey', async () => {
  let finish, initialised = 0;
  const h = harness({loadBill:()=>new Promise(resolve => {finish=resolve;})});
  const pending = h.fire('open-bill-check'); await h.fire('resident-restart');
  finish({initBillCheck:()=>{initialised++; return {open(){}};}}); await pending;
  assert.equal(initialised, 0); assert.equal(h.n('bill-check-screen').hidden, true);
});

test('bereavement plan opens the matching support tool and native Forward restores its explicit topic', async () => {
  for (const [index,councilId] of [[0,'newham'],[1,'southwark']]) {
    const opened=[];let active='payment';
    const h=harness({loadTools:async()=>({initResidentTools:()=>({
      open:(value={})=>{opened.push(value);if(value.topic)active=value.topic;},clear(){}
    })})});
    await h.n('moment-options').children[7].click();await h.fire('skip-postcode');
    await h.n('council-options').children[index].click();await new Promise(setImmediate);
    const request=h.n('resident-plan-steps').children.find(item=>item.children[0].textContent==='Ask for extra help with recovery contact');
    assert(request);await request.children[2].click();
    assert.equal(active,'bereavement');assert.equal(opened.at(-1).councilId,councilId);
    assert.equal(h.n('specialist-tools-screen').hidden,false);assert.equal(h.opened.length,0);
    h.browserHistory.back();assert.equal(h.n('plan-screen').hidden,false);
    h.browserHistory.forward();assert.equal(active,'bereavement');assert.equal(h.n('specialist-tools-screen').hidden,false);
  }
});


test('named first-screen tools select their own topic and native Forward keeps that topic', async () => {
  const calls = [], h = harness({loadTools:async()=>({initResidentTools:()=>({open:value=>{if(value)calls.push(value);},clear(){}})})});
  for (const topic of ['payment','band','complaint','property','disability','message']) {
    await h.fire(`open-${topic}-tool`); assert.equal(calls.at(-1).topic, topic);
    assert.equal(h.n('specialist-tools-screen').hidden, false);
    h.browserHistory.back(); assert.equal(h.n('moment-screen').hidden, false);
    h.browserHistory.forward(); assert.equal(calls.at(-1).topic, topic);
    h.browserHistory.back();
  }
});

test('first-screen urgent help and named routes precede optional storage details', () => {
  const start = html.slice(html.indexOf('id="moment-screen"'), html.indexOf('id="council-screen"'));
  assert(start.indexOf('id="moment-urgent"') < start.indexOf('id="moment-options"'));
  assert(start.indexOf('id="open-payment-tool"') < start.indexOf('id="session-progress-note"'));
  assert(start.indexOf('id="open-band-tool"') < start.indexOf('id="session-progress-note"'));
  assert.match(html, /aria-label="I'm helping someone else"/);
  assert(!html.includes('02086327936'));
});

test('care-leaver support opens directly from household and Back preserves unfinished household details', async () => {
  const calls=[], h=harness({loadTools:async()=>({initResidentTools:()=>({open:value=>{if(value)calls.push(value);},clear(){}})})});
  await h.n('moment-options').children[MOMENTS.findIndex(item=>item.id==='settled')].click();
  await h.fire('skip-postcode'); await h.n('council-options').children[1].click();
  h.n('household-description').value='Synthetic unfinished household';
  await h.fire('open-care-leaver-tool');
  assert.equal(calls.at(-1).topic,'care-leaver'); assert.equal(calls.at(-1).councilId,'southwark');
  h.browserHistory.back(); assert.equal(h.n('household-screen').hidden,false);
  assert.equal(h.n('household-description').value,'Synthetic unfinished household');
  h.browserHistory.forward(); assert.equal(calls.at(-1).topic,'care-leaver');
});

test('related support is separate from numbered plan steps and never marks an award', async () => {
  const related = [{title:'Upcoming support',detail:'Check the scheme; no award is confirmed.',
    action:{label:'Read council information',url:'https://www.newham.gov.uk/council-tax'}}];
  const h = harness({loadPlan:async()=>({buildResidentPlan:input=>({...buildResidentPlan(JSON.parse(JSON.stringify(input)),{asOf:'2026-12-07'}),related})})});
  await walk(h,'settled'); assert.equal(h.n('resident-related').hidden,false);
  assert.equal(h.n('resident-related').children.length,1);
  assert.equal(h.n('resident-related').children[0].children[2].href,related[0].action.url);
  assert(h.n('resident-plan-steps').children.length <= 5);
});

test('lazy inference failures and late results keep the description without advancing a discarded screen', async () => {
  let reject; const h=harness({loadInference:()=>new Promise((_,no)=>{reject=no;})});
  h.n('household-description').value='I live alone'; const pending=h.fire('household-description-form','submit');
  reject(new Error('offline')); await pending;
  assert.equal(h.n('household-description').value,'I live alone'); assert.match(h.n('resident-error').textContent,/could not load/);
  let resolve; const next=harness({loadInference:()=>new Promise(yes=>{resolve=yes;})});
  next.n('household-description').value='I live alone'; const late=next.fire('household-description-form','submit');
  await next.fire('resident-restart'); resolve({inferHousehold}); await late;
  assert.equal(next.n('moment-screen').hidden,false); assert.notEqual(next.n('money-screen').hidden,false);
});

test('late household module rejection cannot overwrite a restarted journey with an obsolete error', async () => {
  let reject; const h=harness({loadInference:()=>new Promise((_,no)=>{reject=no;})});
  h.n('household-description').value='I live alone'; const pending=h.fire('household-description-form','submit');
  await h.fire('resident-restart');
  assert.equal(h.n('resident-error').textContent,'');
  reject(new Error('offline')); await pending;
  assert.equal(h.n('resident-error').textContent,'');
  assert.equal(h.n('moment-screen').hidden,false);
  assert.notEqual(h.n('money-screen').hidden,false);
});


test('native history resumes actual specialist council, topic and unfinished answers without resetting them', async () => {
  const h=harness({realTools:true}); await h.fire('open-payment-tool');
  const find=id=>{const visit=n=>n.id===id?n:n.children.map(visit).find(Boolean);return visit(h.n('specialist-tools-screen'));};
  const choose=(id,value)=>{const field=find(id);field.value=value;field.listeners.change();};
  choose('tool-council','southwark'); find('tool-amount').value='123.45';
  h.browserHistory.back(); h.browserHistory.forward();
  assert.equal(find('tool-council').value,'southwark'); assert.equal(find('tool-amount').value,'123.45');
  choose('tool-topic','complaint'); find('tool-stage').value='unknown';
  find('tool-reason').value='Synthetic complaint';
  const sameStage=find('tool-stage'); h.browserHistory.back(); h.browserHistory.forward();
  assert.equal(find('tool-topic').value,'complaint'); assert.equal(find('tool-stage'),sameStage);
  assert.equal(find('tool-reason').value,'Synthetic complaint');
});
