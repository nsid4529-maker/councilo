import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {escapeHTML} from '../dist/model.js';
import {isOmbudsmanPreparation, isOmbudsmanCheckDate, ombudsmanTiming} from '../dist/ombudsman-preparation.js';
const source = stripImports(fs.readFileSync(new URL('../dist/ombudsman-preparation-ui.js', import.meta.url), 'utf8'))
  .replace('export function initOmbudsmanPreparation', 'function initOmbudsmanPreparation');
function harness(save, type = 'query') {
  let identity = 'synthetic-A', council = 'newham', epoch = 1;
  let item = {type, id: 'synthetic-99', title: '<img src=x onerror=bad()>', deadline: '2026-12-10', logs: []};
  const nodes = {}, saves = [];
  const node = () => ({textContent: '', dataset: {}, children: [], append(child) {this.children.push(child);}, replaceChildren() {this.children = [];}});
  const fields = ['awarenessDate', 'reviewed', 'storageConsent', 'prepareReminder', 'personalCheckDate'].map(name => ({name, value: '', checked: false, disabled: false}));
  const elements = Object.assign(fields, Object.fromEntries(fields.map(f => [f.name, f])));
  const form = {elements, events: {}, addEventListener(name, fn) {this.events[name] = fn;}};
  nodes['#ombudsman-form'] = form;
  nodes['#ombudsman-status'] = node();
  nodes['#ombudsman-guidance'] = node();
  const panel = {isConnected: true, innerHTML: '', querySelector: id => nodes[id], replaceChildren() {this.innerHTML = '';}};
  const runtime = vm.createContext({structuredClone, escape: escapeHTML, isOmbudsmanPreparation,
    isOmbudsmanCheckDate: date => isOmbudsmanCheckDate(date, {asOf: '2026-12-05'}),
    ombudsmanTiming: (id, date) => ombudsmanTiming(id, date, {asOf: '2026-12-05'}), ombudsmanToday: () => '2026-12-05',
    document: {querySelector: () => panel, createElement: node}});
  vm.runInContext(source + '\nglobalThis.init = initOmbudsmanPreparation;', runtime);
  const flow = runtime.init({modal: () => {}, council: () => ({id: council, name: council}), getIdentityScope: () => identity,
    getSessionEpoch: () => epoch, getCurrentCase: () => item, hasStorageConsent: () => false,
    onSave: async (value, meta) => {
      saves.push({value, meta});
      const result = save ? await save(value, meta) : {...item, ombudsmanPreparation: value};
      if (result) item = result;
      return result;
    }});
  const open = () => {flow.open(item); fields[0].value = item.ombudsmanPreparation?.awarenessDate || '';};
  open();
  return {flow, panel, elements, saves, form, nodes, open,
    submit: () => form.events.submit({preventDefault() {}}),
    fill: () => {elements.awarenessDate.value = '2025-12-04'; elements.reviewed.checked = true; elements.storageConsent.checked = true;},
    identity: v => {identity = v;}, council: v => {council = v;}, epoch: () => {epoch++;}, change: () => {item = {...item, status: 'Done'};}};
}
test('timing requires reviewed date and consent, saves exact case context and escapes title', async () => {
  const h = harness();
  assert.match(h.panel.innerHTML, /&lt;img/);
  await h.submit(); assert.equal(h.saves.length, 0);
  h.fill(); await h.submit();
  assert.equal(h.saves.length, 1);
  assert.equal(h.saves[0].meta.identityScope, 'synthetic-A');
  assert.equal(h.saves[0].value.awarenessDate, '2025-12-04');
  assert.match(h.nodes['#ombudsman-status'].textContent, /No complaint has been sent/);
  h.open(); assert.equal(h.elements.awarenessDate.value, '2025-12-04');
});
test('identity, council, epoch, close and concurrent case changes block stale save', async () => {
  for (const change of [h => h.identity('synthetic-B'), h => h.council('southwark'), h => h.epoch(), h => h.flow.clear(), h => h.change()]) {
    const h = harness(); h.fill(); change(h); await h.submit(); assert.equal(h.saves.length, 0);
  }
  const h = harness(); h.fill(); h.elements.awarenessDate.value = '2026-12-06'; await h.submit(); assert.equal(h.saves.length, 0);
  h.elements.awarenessDate.value = '2025-12-04';
  h.form.events.input({target: {name: 'awarenessDate'}});
  assert.equal(h.elements.reviewed.checked, false);
});
test('failed save preserves input; pending save cannot overwrite a later identity UI', async () => {
  const failed = harness(async () => false); failed.fill(); await failed.submit();
  assert.equal(failed.elements.awarenessDate.value, '2025-12-04');
  assert.match(failed.nodes['#ombudsman-status'].textContent, /Not saved/);
  let release;
  const h = harness(() => new Promise(resolve => {release = resolve;})); h.fill();
  const pending = h.submit();
  assert.equal(h.elements.awarenessDate.disabled, true);
  h.identity('synthetic-B'); h.flow.clear(); release(false); await pending;
  assert.equal(h.panel.innerHTML, '');
  assert.equal(h.nodes['#ombudsman-status'].textContent, '');
});

test('optional personal check date is explicit, validated and passed separately from awareness', async () => {
  const h = harness(); h.fill(); h.elements.prepareReminder.checked = true;
  for (const date of ['', '2026-02-30', '2026-12-04', '2101-01-01']) {
    h.elements.personalCheckDate.value = date; await h.submit(); assert.equal(h.saves.length, 0);
  }
  h.elements.personalCheckDate.value = '2026-12-06'; await h.submit();
  assert.equal(h.saves[0].meta.personalCheckDate, '2026-12-06');
  assert.equal(h.saves[0].value.awarenessDate, '2025-12-04');
  assert.equal(h.nodes['#ombudsman-status'].children[0].dataset.action, 'payment-reminders');
  assert.match(h.nodes['#ombudsman-status'].textContent, /notification delivery is not confirmed/);
  const done = harness(); done.change(); done.open(); done.fill();
  done.elements.prepareReminder.checked = true; done.elements.personalCheckDate.value = '2026-12-06';
  await done.submit(); assert.equal(done.saves.length, 0);
  const optional = harness(); optional.fill(); optional.elements.personalCheckDate.value = '2026-12-06'; await optional.submit();
  assert.equal(Object.hasOwn(optional.saves[0].meta, 'personalCheckDate'), false);
});

test('reminder settings guidance matches the worker category for the case type', async () => {
  for (const type of ['registration', 'paperless', 'post-check', 'query']) {
    const h = harness(undefined, type), category = type === 'query' ? 'case' : 'post';
    assert(h.panel.innerHTML.includes(`Enable ${category} reminders separately`));
    h.fill(); h.elements.prepareReminder.checked = true; h.elements.personalCheckDate.value = '2026-12-06';
    await h.submit();
    assert(h.nodes['#ombudsman-status'].textContent.includes(`enable and test ${category} reminders`));
  }
});
