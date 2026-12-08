import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {escapeHTML} from '../dist/model.js';
import {guidanceStatus} from '../dist/guidance-status.js';
import {PENDING_BAND_GUIDANCE} from '../dist/council-pending-band-guidance.js';
import * as costs from '../dist/cost-estimate.js';
const source = stripImports(fs.readFileSync(new URL('../dist/cost-estimate-ui.js', import.meta.url), 'utf8')).replace('export function initCostEstimate', 'function initCostEstimate');
const item = () => ({id: 'synthetic-69', title: '<img src=x onerror=bad()>', deadline: '2026-12-08', status: 'Needs you', logs: [{date: '2026-12-01', text: 'Original'}]});
const deferred = () => { let resolve; const promise = new Promise(r => resolve = r); return {promise, resolve}; };
function harness({save, asOf = '2026-12-06', record = item()} = {}) {
  let panel, selected = 'newham', scope = 'a'.repeat(64), epoch = 1, current = structuredClone(record), consent = false;
  const copies = [], saves = [], toasts = [];
  const node = () => ({value: '', checked: false, disabled: false, textContent: '', events: {}, addEventListener(type, fn) { this.events[type] = fn; }});
  const makePanel = () => ({isConnected: true, nodes: {}, links: [], querySelector(id) { return this.nodes[id]; }, querySelectorAll() { return this.links; }, replaceChildren() { this.html = ''; this.nodes = {}; this.cleared = true; }, set innerHTML(html) { this.html = html; for (const [, id] of html.matchAll(/id="([^"]+)"/g)) this.nodes['#' + id] = node(); this.links = [node()]; }, get innerHTML() { return this.html; }});
  const runtime = vm.createContext({...costs,escape:escapeHTML,guidanceStatus,today:()=>asOf,PENDING_BAND_GUIDANCE,structuredClone,URL,crypto:{randomUUID:()=> 'synthetic-pending-new'},
    document:{querySelector:selector=>selector==='#dialog'?null:panel},navigator:{clipboard:{writeText:async draft=>copies.push(draft)}}});
  vm.runInContext(source, runtime);
  const flow = runtime.initCostEstimate({modal() { if (panel) panel.isConnected = false; panel = makePanel(); }, council: () => ({id: selected, name: selected}), getIdentityScope: () => scope, getSessionEpoch: () => epoch, getCurrentCase: id => current?.id === id ? structuredClone(current) : null, getStorageConsent: () => consent, toast: text => toasts.push(text),
    onSavePending: async (value, draft, meta) => { saves.push({value, draft, meta}); const ok = save ? await save(value, draft, meta) : true; if (ok) { current = costs.pendingBandCase(current, value, draft, meta.preparedOn, meta.caseId, asOf); consent = meta.storageConsent; } return ok; }});
  return {flow, copies, saves, toasts, get panel() {return panel;}, get current() {return current;}, q: id => panel.querySelector('#cost-pending-' + id),
    open: () => flow.openPending(current), prepare: () => panel.querySelector('#cost-pending-form').events.submit({preventDefault() {}}),
    switchCouncil: () => {selected = selected === 'newham' ? 'southwark' : 'newham';}, switchIdentity: () => {scope = 'b'.repeat(64);}, switchEpoch: () => {epoch++;},
    changeCase: () => {current.title = 'Changed';}, changeConsent: () => {consent = !consent;}};
}
test('pending band avoids financial estimates and exposes council-specific guidance for both boroughs',()=>{
 for(const southwark of [false,true]){const h=harness();if(southwark)h.switchCouncil();h.open();assert.match(h.panel.innerHTML,/official band unconfirmed/);assert.match(h.panel.innerHTML,/Money you keep aside is not a council payment/);assert.doesNotMatch(h.panel.innerHTML,/Budget estimate:|£|3 months/);assert.match(h.panel.innerHTML,southwark?/No provisional-band scheme/:/Newham describes a provisional-band process/);h.prepare();assert.match(h.q('draft').value,/not confirmed whether/);assert.equal(h.saves.length,0);}
});
test('preparing and copying need review, save only creates a pending case and own date',async()=>{
 for(const storage of [false,true]){const h=harness({record:null});h.open();h.q('address').value='1 Synthetic Road';h.q('checkDate').value='2027-01-02';h.prepare();await h.q('copy').events.click();assert.equal(h.copies.length,0);h.q('reviewed').checked=true;await h.q('copy').events.click();assert.equal(h.copies.length,1);assert.equal(h.saves.length,0);h.q('storage').checked=storage;await h.q('save').events.click();assert.equal(h.saves.length,1);assert.equal(h.current.status,'Needs you');assert.equal(h.current.type,'pending-band');assert.equal(h.current.due,'2027-01-02');assert.equal(h.current.dateKind,'check');assert.match(h.q('error').textContent,storage?/saved securely/:/tab only/);assert.equal(h.q('copy').disabled,false);}
});
test('future contact dates fail and edits clear review without discarding custom wording',async()=>{
 const h=harness();h.open();h.q('reportedOn').value='2026-12-07';h.prepare();assert.match(h.q('error').textContent,/contact date/);assert.equal(h.q('draft').value,'');h.q('reportedOn').value='2026-12-01';h.prepare();h.q('draft').value='Exact wording';h.q('reference').value='SYNTHETIC-REF';h.q('reviewed').checked=true;await h.q('save').events.click();assert.equal(h.saves.length,0);h.prepare();assert.equal(h.q('draft').value,'Exact wording');assert.match(h.q('error').textContent,/Confirm replacement/);h.q('replace').checked=true;h.prepare();assert.match(h.q('draft').value,/SYNTHETIC-REF/);assert.equal(h.q('reviewed').checked,false);
});
test('changed account, council, epoch, consent and case block retained actions',async()=>{
 for(const action of ['switchIdentity','switchCouncil','switchEpoch','changeCase','changeConsent']){const h=harness();h.open();h.prepare();h.q('reviewed').checked=true;const click=h.q('save').events.click;h[action]();await click();assert.equal(h.saves.length,0,action);}
});
test('failed saves and late callbacks preserve exact draft and do not affect replacement panel',async()=>{
 const h=harness({save:async()=>false});h.open();h.prepare();h.q('draft').value='Exact reviewed enquiry';h.q('reviewed').checked=true;await h.q('save').events.click();assert.equal(h.q('draft').value,'Exact reviewed enquiry');assert.match(h.q('error').textContent,/not confirmed/);
 const wait=deferred(),other=harness({save:()=>wait.promise});other.open();other.prepare();other.q('reviewed').checked=true;const pending=other.q('save').events.click();other.switchCouncil();other.flow.clear();other.open();const panel=other.panel;wait.resolve(false);await pending;assert.equal(other.panel,panel);assert.equal(other.q('error').textContent,'');
});
test('expired sources do not repeat provisional schemes as current and existing case evidence survives',async()=>{
 const h=harness({asOf:'2027-01-06'});h.open();assert.match(h.panel.innerHTML,/Source review is due/);assert.doesNotMatch(h.panel.innerHTML,/Newham describes a provisional-band process/);h.prepare();h.q('checkDate').value='2027-02-01';h.q('replace').checked=true;h.prepare();h.q('reviewed').checked=true;await h.q('save').events.click();assert.equal(h.current.deadline,'2026-12-08');assert.equal(h.current.logs[0].text,'Original');assert.equal(h.current.logs.length,2);assert.equal(h.current.due,undefined);
});
