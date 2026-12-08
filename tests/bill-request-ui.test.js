import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {escapeHTML} from '../dist/model.js';
import {guidanceStatus} from '../dist/guidance-status.js';
import {BILL_REQUEST_GUIDANCE} from '../dist/council-bill-request-guidance.js';
import {freshBillRequest, validBillRequest, billRequestDraft, billRequestCase, billRequestPrompt} from '../dist/bill-request.js';
const source = stripImports(fs.readFileSync(new URL('../dist/bill-request-ui.js', import.meta.url), 'utf8')).replace('export function initBillRequest', 'function initBillRequest');
const item = () => ({id: 'synthetic-69', title: '<img src=x onerror=bad()>', deadline: '2026-12-08', status: 'Needs you', logs: [{date: '2026-12-01', text: 'Original'}]});
const deferred = () => { let resolve; const promise = new Promise(r => resolve = r); return {promise, resolve}; };
function harness({save, loadProfile, guidance, asOf = '2026-12-06', record = item()} = {}) {
  let panel, selected = 'newham', scope = 'a'.repeat(64), epoch = 1, current = structuredClone(record), consent = false;
  const copies = [], saves = [], toasts = [];
  const node = () => ({value: '', checked: false, disabled: false, textContent: '', events: {}, addEventListener(type, fn) { this.events[type] = fn; }});
  const makePanel = () => ({isConnected: true, nodes: {}, links: [], querySelector(id) { return this.nodes[id]; }, querySelectorAll() { return this.links; }, replaceChildren() { this.html = ''; this.nodes = {}; this.cleared = true; }, set innerHTML(html) { this.html = html; for (const [, id] of html.matchAll(/id="([^"]+)"/g)) this.nodes['#' + id] = node(); this.links = [node()]; }, get innerHTML() { return this.html; }});
  const runtime = vm.createContext({escape: escapeHTML, guidanceStatus: value => guidanceStatus(value, {asOf}), arrangementToday: () => '2026-12-06', freshBillRequest: (id)=>freshBillRequest(id,'2026-12-06'), validBillRequest, billRequestDraft, billRequestCase, billRequestPrompt: (year)=>billRequestPrompt(year,'2026-12-06'), BILL_REQUEST_GUIDANCE, structuredClone, URL, crypto: {randomUUID:()=> 'synthetic-new-request'},
    document: {querySelector: () => panel}, navigator: {clipboard: {writeText: async draft => copies.push(draft)}}});
  vm.runInContext(source, runtime);
  const flow = runtime.initBillRequest({modal() { if (panel) panel.isConnected = false; panel = makePanel(); }, council: () => ({id: selected, name: selected, billRequestGuidance: guidance || BILL_REQUEST_GUIDANCE[selected]}), getIdentityScope: () => scope, getSessionEpoch: () => epoch, getCurrentCase: id => current?.id === id ? structuredClone(current) : null, getStorageConsent: () => consent, getSavedDetails: loadProfile, toast: text => toasts.push(text),
    onSave: async (value, draft, meta) => { saves.push({value, draft, meta}); const ok = save ? await save(value, draft, meta) : true; if (ok) { current = billRequestCase(current, value, draft, meta.preparedOn, meta.caseId); consent = meta.storageConsent; } return ok; }});
  return {flow, copies, saves, toasts, get panel() {return panel;}, get current() {return current;}, q: id => panel.querySelector('#bill-request-' + id),
    open: () => flow.open(current), prepare: () => panel.querySelector('#bill-request-form').events.submit({preventDefault() {}}),
    switchCouncil: () => {selected = selected === 'newham' ? 'southwark' : 'newham';}, switchIdentity: () => {scope = 'b'.repeat(64);}, switchEpoch: () => {epoch++;},
    changeCase: () => {current.title = 'Changed';}, changeConsent: () => {consent = !consent;}};
}
test('both councils offer before-year-start planning, unknown facts and reviewed copy without sending',async()=>{
 for(const southwark of [false,true]){const h=harness();if(southwark)h.switchCouncil();assert.equal(h.open(),true);assert.match(h.panel.innerHTML,/&lt;img/);assert.doesNotMatch(h.panel.innerHTML,/<img/);assert.match(h.q('prompt').textContent,/2027-04-01/);h.q('use-date').events.click();assert.equal(h.q('checkDate').value,'2027-03-01');h.prepare();assert.match(h.q('draft').value,/twelve monthly instalments/);await h.q('copy').events.click();assert.equal(h.copies.length,0);h.q('reviewed').checked=true;await h.q('copy').events.click();assert.equal(h.copies.length,1);assert.equal(h.saves.length,0);}
});
test('new request save creates only a draft case and honours optional storage consent',async()=>{
 const h=harness({record:null});assert.equal(h.open(),true);h.q('use-date').events.click();h.prepare();h.q('reviewed').checked=true;h.q('storage').checked=true;await h.q('save').events.click();assert.equal(h.saves.length,1);assert.equal(h.saves[0].meta.originalCase,null);assert.equal(h.current.status,'Draft');assert.equal(h.current.due,'2027-03-01');assert.match(h.q('error').textContent,/saved securely/);
});
test('changed answers require regeneration, review resets, existing wording requires replacement',async()=>{
 const h=harness();h.open();h.prepare();h.q('draft').value='My exact edited wording';h.q('preferredDay').value='15';h.q('reviewed').checked=true;await h.q('save').events.click();assert.equal(h.saves.length,0);h.prepare();assert.equal(h.q('draft').value,'My exact edited wording');assert.match(h.q('error').textContent,/Confirm replacement/);h.q('replace').checked=true;h.prepare();assert.match(h.q('draft').value,/15 of the month/);assert.equal(h.q('reviewed').checked,false);
});
test('identity, council, session, source case and consent changes block retained actions',async()=>{
 for(const action of ['switchIdentity','switchCouncil','switchEpoch','changeCase','changeConsent']){const h=harness();h.open();h.prepare();h.q('reviewed').checked=true;const click=h.q('save').events.click;h[action]();await click();assert.equal(h.saves.length,0,action);}
});
test('failed saves preserve wording and pending callback cannot update replacement panel',async()=>{
 const h=harness({save:async()=>false});h.open();h.prepare();h.q('draft').value='Exact synthetic request';h.q('reviewed').checked=true;await h.q('save').events.click();assert.equal(h.q('draft').value,'Exact synthetic request');assert.match(h.q('error').textContent,/not kept/);
 const wait=deferred(),other=harness({save:()=>wait.promise});other.open();other.prepare();other.q('reviewed').checked=true;const pending=other.q('save').events.click();other.switchCouncil();other.flow.clear();other.open();const panel=other.panel;wait.resolve(false);await pending;assert.equal(other.panel,panel);assert.equal(other.q('error').textContent,'');
});
test('save during newer editing keeps newer wording unsaved and original evidence unchanged',async()=>{
 const wait=deferred(),h=harness({save:()=>wait.promise});h.open();h.prepare();h.q('reviewed').checked=true;const pending=h.q('save').events.click();h.q('draft').value='Newer wording';h.q('form').events.input({target:h.q('draft')});wait.resolve(true);await pending;assert.equal(h.q('draft').value,'Newer wording');assert.equal(h.q('reviewed').checked,false);assert.match(h.q('error').textContent,/newer edits/);assert.equal(h.current.deadline,'2026-12-08');assert.equal(h.current.logs[0].text,'Original');
});
test('stale guidance does not repeat payment eligibility as verified',()=>{
 const h=harness({asOf:'2027-01-06'});h.open();assert.match(h.panel.innerHTML,/needs a source review/);assert.doesNotMatch(h.panel.innerHTML,/If payments are up to date/);
});
test('saved profile reuse rejects wrong council and late consent changes, only fills blank approved fields',async()=>{
 for(const bad of [true,false]){
  const h=harness({loadProfile:async()=>({councilId:bad?'southwark':'newham',identityScope:'a'.repeat(64),revision:'revision-1',fields:{fullName:'Synthetic Person',address:'1 Synthetic Road\nLondon',accountReference:'SYNTHETIC',bank:'DO NOT COPY'}})});h.open();h.q('accountReference').value='Keep mine';await h.q('profile').events.click();assert.equal(h.q('accountReference').value,'Keep mine');assert.equal(h.q('fullName').value,bad?'':'Synthetic Person');assert.equal(h.q('address').value,bad?'':'1 Synthetic Road, London');assert.equal(h.saves.length,0);
 }
 const wait=deferred(),h=harness({loadProfile:()=>wait.promise});h.open();const pending=h.q('profile').events.click();h.changeConsent();wait.resolve({councilId:'newham',identityScope:'a'.repeat(64),revision:'revision-1',fields:{fullName:'Do not fill'}});await pending;assert.equal(h.q('fullName').value,'');
});
