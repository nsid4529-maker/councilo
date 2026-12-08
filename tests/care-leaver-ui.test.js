import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/care-leaver.js';
import {CARE_LEAVER_GUIDANCE} from '../dist/council-care-leaver-guidance.js';
import {escapeHTML} from '../dist/model.js';
const source = fs.readFileSync(new URL('../dist/care-leaver-ui.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?;\s*/gm, '').replace('export function initCareLeaver', 'function initCareLeaver');
function harness() {
  let scope = 'a'.repeat(64), epoch = 1, id = 'southwark', panel, date = '2026-12-06';
  let config = structuredClone(CARE_LEAVER_GUIDANCE.southwark);
  const node = () => ({events: {}, textContent: '', addEventListener(kind, handler) {this.events[kind] = handler;}});
  const runtime = vm.createContext({...model, escape: escapeHTML, today: () => date, document: {querySelector: () => panel}});
  vm.runInContext(source, runtime);
  const flow = runtime.initCareLeaver({
    modal() {
      if (panel) panel.isConnected = false;
      panel = {
        isConnected: true, innerHTML: '',
        form: {...node(), elements: {ageBand: {value: 'unknown'}, careLeaver: {value: 'unknown'}}},
        result: node(), links: [node()],
        querySelector(selector) {return selector === '#care-leaver-form' ? this.form : this.result;},
        querySelectorAll(selector) {return selector === 'select' ? Object.values(this.form.elements) : this.links;},
        replaceChildren() {this.innerHTML = ''; this.result.textContent = ''; this.cleared = true;}
      };
    },
    council: () => ({id, name: id, contact: `https://www.${id}.gov.uk/council-tax`, careLeaverGuidance: config}),
    getIdentityScope: () => scope, getSessionEpoch: () => epoch
  });
  return {flow, get panel() {return panel;}, setScope(v) {scope = v;}, setEpoch(v) {epoch = v;},
    setCouncil(v) {id = v;}, setConfig(v) {config = v;}, setDate(v) {date = v;},
    submit() {panel.form.events.submit({preventDefault() {}});}};
}
test('optional discovery defaults to skipped questions and displays the unresolved source conflict', () => {
  const h = harness();
  assert.equal(h.flow.open(), true);
  h.submit();
  assert.match(h.panel.result.textContent, /skip either/);
  h.panel.form.elements.ageBand.value = '18-24';
  h.panel.form.elements.careLeaver.value = 'yes';
  h.submit();
  assert.match(h.panel.result.textContent, /may be relevant/);
  assert.match(h.panel.innerHTML, /current scope is not resolved/);
  h.panel.form.events.change({});
  assert.equal(h.panel.result.textContent, '');
});
test('closing actively erases both answers, and reopening cannot restore them', () => {
  const h = harness(); h.flow.open(); const old = h.panel;
  old.form.elements.ageBand.value = '18-24'; old.form.elements.careLeaver.value = 'yes';
  assert.match(old.innerHTML, /Nothing is saved/);
  assert.doesNotMatch(old.innerHTML, /<(?:input|textarea)\b|type="file"/);
  h.flow.clear();
  assert.equal(old.form.elements.ageBand.value, 'unknown');
  assert.equal(old.form.elements.careLeaver.value, 'unknown');
  assert.equal(old.innerHTML, '');
  h.flow.open(); h.submit();
  assert.match(h.panel.result.textContent, /skip either/);
});
test('scope, session epoch, council and detached modal handlers clear answers and block primary and auxiliary navigation', () => {
  for (const kind of ['click', 'auxclick']) for (const change of ['scope', 'epoch', 'council', 'modal']) {
    const h = harness(); h.flow.open(); const old = h.panel;
    old.form.elements.careLeaver.value = 'yes';
    if (change === 'scope') h.setScope('b'.repeat(64));
    if (change === 'epoch') h.setEpoch(2);
    if (change === 'council') h.setCouncil('newham');
    if (change === 'modal') old.isConnected = false;
    let prevented = false;
    old.links[0].events[kind]({preventDefault() {prevented = true;}});
    assert.equal(prevented, true, change);
    assert.equal(old.cleared, true, change);
    assert.equal(old.form.elements.careLeaver.value, 'unknown', change);
  }
});
test('an old handler cannot overwrite or clear a newer panel', () => {
  const h = harness(); h.flow.open(); const old = h.panel; h.flow.open();
  old.form.events.submit({preventDefault() {}});
  assert.notEqual(h.panel.cleared, true);
  assert.equal(h.panel.result.textContent, '');
});
test('unsupported scope clears the prior panel; missing, stale and future sources show official contact only', () => {
  const h = harness(); h.flow.open(); const old = h.panel;
  h.setScope('invalid'); assert.equal(h.flow.open(), false); assert.equal(old.cleared, true);
  h.setScope(null); assert.equal(h.flow.open(), true);
  h.setCouncil('other'); assert.equal(h.flow.open(), false); assert.equal(old.cleared, true);
  h.setCouncil('southwark');
  for (const date of ['2026-12-05', '2027-01-06']) {
    h.setDate(date); h.flow.open();
    assert.doesNotMatch(h.panel.innerHTML, /<form/);
    assert.match(h.panel.innerHTML, /needs review/);
    assert.match(h.panel.innerHTML, /Contact southwark/);
  }
  h.setDate('2026-12-06'); h.setConfig({}); h.flow.open();
  assert.doesNotMatch(h.panel.innerHTML, /<form/);
  assert.match(h.panel.innerHTML, /Contact southwark/);
  const missingQuestions = structuredClone(CARE_LEAVER_GUIDANCE.southwark);
  delete missingQuestions.questions;
  h.setConfig(missingQuestions); h.flow.open();
  assert.doesNotMatch(h.panel.innerHTML, /<form/);
  assert.match(h.panel.innerHTML, /guidance is unavailable/);
});
test('expiry while the modal is open prevents a fresh eligibility hint; unsafe text and links are escaped or excluded', () => {
  const h = harness(); h.flow.open();
  h.panel.form.elements.ageBand.value = '18-24'; h.panel.form.elements.careLeaver.value = 'yes';
  h.setDate('2027-01-06'); h.submit(); assert.match(h.panel.result.textContent, /needs review/);
  const config = structuredClone(CARE_LEAVER_GUIDANCE.southwark);
  config.note = '<img src=x onerror=alert(1)>';
  config.routes = [{label: '<script>', url: 'javascript:alert(1)'}];
  h.setConfig(config); h.setDate('2026-12-06'); h.flow.open();
  assert.match(h.panel.innerHTML, /&lt;img/);
  assert.doesNotMatch(h.panel.innerHTML, /<img|javascript:|<script/);
});
