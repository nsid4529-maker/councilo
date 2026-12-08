import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import * as model from '../dist/form-preparation.js';
import {CTR_STAGES, CTR_TOPICS} from '../dist/ctr-preparation.js';
import {escapeHTML} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';

const source = stripImports(fs.readFileSync(new URL('../dist/form-preparation-ui.js', import.meta.url), 'utf8'))
  .replace('export function initFormPreparation', 'function initFormPreparation');
const scopeA = 'a'.repeat(64), scopeB = 'b'.repeat(64);
const saved = () => ({identityScope: scopeA, councilId: 'newham', revision: 'r1', fields: {
  fullName: 'Synthetic Name', address: '1 Synthetic Street\nLondon', postcode: 'E00 0AA', accountReference: 'SYNTHETIC'}});
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => {resolve = a; reject = b;}); return {promise, resolve, reject}; };

function harness({copy = async () => {}, reuse = async () => saved()} = {}) {
  let panel, scope = scopeA, councilId = 'newham', epoch = 1;
  const copies = [], reuseCalls = [];
  const node = () => ({value: '', checked: false, disabled: false, textContent: '', innerHTML: '', events: {},
    addEventListener(type, fn) { this.events[type] = fn; }});
  const runtime = vm.createContext({...model, CTR_STAGES, CTR_TOPICS, URL,
    escape: escapeHTML,
    formGuidanceCurrent: guide => model.formGuidanceCurrent(guide, '2027-02-04'),
    document: {querySelector: () => panel},
    navigator: {clipboard: {writeText: async text => {copies.push(text); return copy(text);}}}});
  vm.runInContext(source, runtime);
  const flow = runtime.initFormPreparation({
    modal() {
      if (panel) panel.isConnected = false;
      panel = {isConnected: true, nodes: {}, querySelector(selector) {return this.nodes[selector];},
        replaceChildren() {this.html = ''; this.nodes = {}; this.cleared = true;},
        get innerHTML() {return this.html;}, set innerHTML(html) {this.html = html;
          for (const [, id] of html.matchAll(/id="([^"]+)"/g)) this.nodes['#' + id] = node();
          this.nodes['#form-stage'].value = 'unsure';}};
    },
    council: () => COUNCILS[councilId], getIdentityScope: () => scope, getSessionEpoch: () => epoch,
    getSavedDetails: async args => {reuseCalls.push(args); return reuse(args);}
  });
  const q = id => panel.nodes['#form-' + id];
  return {flow, copies, reuseCalls, q, get panel() {return panel;},
    scope: value => scope = value, council: value => councilId = value, epoch: () => epoch++,
    prepare: () => q('answers').events.submit({preventDefault() {}}),
    change: id => q('answers').events.input({target: q(id)}),
    reuse: () => q('reuse').events.click(), copy: () => q('copy').events.click()};
}

test('plain questions produce editable, reviewed, copyable sheets for either council', async () => {
  for (const council of ['newham', 'southwark']) {
    const h = harness(); h.council(council); h.flow.open();
    assert.match(h.panel.innerHTML, /Due for rechecking/);
    assert.match(h.panel.innerHTML, /Temporary only/);
    assert.doesNotMatch(h.panel.innerHTML, /id="form-(?:income|nationalInsurance|bank|evidence)"/);
    h.q('fullName').value = 'Synthetic <resident>';
    h.prepare();
    assert.match(h.q('sheet').value, /Synthetic <resident>/);
    assert.doesNotMatch(h.q('next-step').innerHTML, /Synthetic <resident>/);
    await h.copy(); assert.equal(h.copies.length, 0);
    h.q('sheet').value += '\nReviewed personal reminder'; h.change('sheet');
    h.q('reviewed').checked = true; await h.copy();
    assert.match(h.copies[0], /Reviewed personal reminder/);
    assert.match(h.q('error').textContent, /Nothing was sent/);
    h.flow.clear(); assert(h.panel.cleared);
  }
});

test('saved details are explicit, fill blanks only, and do not overwrite edits during a request', async () => {
  const pending = deferred(), h = harness({reuse: () => pending.promise});
  h.flow.open(); assert.equal(h.reuseCalls.length, 0);
  h.q('fullName').value = 'Typed synthetic name';
  const request = h.reuse();
  h.q('address').value = 'Address typed while loading';
  pending.resolve(saved()); await request;
  assert.equal(h.q('fullName').value, 'Typed synthetic name');
  assert.equal(h.q('address').value, 'Address typed while loading');
  assert.equal(h.q('accountReference').value, 'SYNTHETIC');
  assert.equal(h.q('reviewed').checked, false);
  assert.equal(h.reuseCalls[0].identityScope, scopeA);
  h.prepare(); assert.match(h.q('sheet').value, /Typed synthetic name/);
});

test('changed inputs invalidate review and prepared sheet, while regeneration protects edits', async () => {
  const h = harness(); h.flow.open(); h.prepare();
  const earlier = h.q('sheet').value;
  h.q('reviewed').checked = true; h.q('stage').value = 'submitted'; h.change('stage');
  assert.equal(h.q('reviewed').checked, false);
  h.q('reviewed').checked = true; await h.copy(); assert.equal(h.copies.length, 0);
  h.prepare(); assert.equal(h.q('sheet').value, earlier);
  assert.match(h.q('error').textContent, /Confirm replacement/);
  h.q('replace').checked = true; h.prepare();
  assert.match(h.q('sheet').value, /already applied/);
  assert.equal(h.q('reviewed').checked, false);
});

test('stale identity, council, epoch and modal exit block reuse and copy side effects', async () => {
  for (const mode of ['identity', 'council', 'epoch', 'exit']) {
    const pending = deferred(), h = harness({reuse: () => pending.promise});
    h.flow.open(); const request = h.reuse(); const oldPanel = h.panel;
    if (mode === 'identity') h.scope(scopeB);
    if (mode === 'council') h.council('southwark');
    if (mode === 'epoch') h.epoch();
    if (mode === 'exit') h.flow.clear();
    pending.resolve(saved()); await request;
    assert(oldPanel.cleared);
  }
  const h = harness(); h.flow.open(); h.prepare(); h.q('reviewed').checked = true;
  h.scope(scopeB); await h.copy(); assert.equal(h.copies.length, 0); assert(h.panel.cleared);
});

test('late copy results cannot change another panel and mid-copy edits get an accurate message', async () => {
  const pending = deferred(), h = harness({copy: () => pending.promise});
  h.flow.open(); h.prepare(); h.q('reviewed').checked = true;
  const request = h.copy(); h.scope(scopeB); h.flow.open();
  pending.resolve(); await request;
  assert.equal(h.q('sheet').value, ''); assert.equal(h.q('error').textContent, '');
  const other = deferred(), edited = harness({copy: () => other.promise});
  edited.flow.open(); edited.prepare(); edited.q('reviewed').checked = true;
  const copying = edited.copy(); edited.q('sheet').value += '\nNew edit'; edited.change('sheet');
  other.resolve(); await copying;
  assert.match(edited.q('error').textContent, /earlier reviewed sheet/);
});

test('copy failure and unavailable or wrong-scope saved details preserve current work', async () => {
  const h = harness({copy: async () => {throw new Error('Synthetic clipboard failure');},
    reuse: async () => ({...saved(), identityScope: scopeB})});
  h.flow.open(); h.q('fullName').value = 'Keep this';
  await h.reuse(); assert.match(h.q('error').textContent, /could not be verified/);
  assert.equal(h.q('fullName').value, 'Keep this');
  h.prepare(); h.q('reviewed').checked = true; const sheet = h.q('sheet').value;
  await h.copy(); assert.equal(h.q('sheet').value, sheet);
  assert.match(h.q('error').textContent, /select and copy it manually/);
  assert.equal(h.q('copy').disabled, false);
  const unsigned = harness(); unsigned.scope(null); unsigned.flow.open(); await unsigned.reuse();
  assert.equal(unsigned.reuseCalls.length, 0);
  assert.match(unsigned.q('error').textContent, /enter the basic details yourself/);
});

test('multiline addresses are editable and a missing saved record gives a useful empty state', async () => {
  const h = harness(); h.flow.open(); await h.reuse();
  assert.match(h.panel.innerHTML, /<textarea id="form-address"/);
  assert.equal(h.q('address').value, '1 Synthetic Street\nLondon');
  h.prepare(); assert.match(h.q('sheet').value, /1 Synthetic Street\n  London/);
  const empty = harness({reuse: async () => ({...saved(), revision: null, fields: {}})});
  empty.flow.open(); empty.q('fullName').value = 'Keep typed name'; await empty.reuse();
  assert.match(empty.q('error').textContent, /No saved details are available/);
  assert.equal(empty.q('fullName').value, 'Keep typed name');
});
