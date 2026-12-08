import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {escapeHTML} from '../dist/model.js';
import {guidanceStatus} from '../dist/guidance-status.js';
import {
  isBereavementRequest,
  prepareBereavementRequest,
  bereavementRequestCase,
  bereavementChecklist
} from '../dist/bereavement-request.js';
const source = stripImports(
  fs.readFileSync(
    new URL('../dist/bereavement-request-ui.js', import.meta.url),
    'utf8'
  )
).replace(
  'export function initBereavementRequest',
  'function initBereavementRequest'
);
const sample = () => ({
  id: 'synthetic-90',
  title: '<img src=x onerror=bad()>',
  status: 'Needs you',
  deadline: '2026-12-08',
  hearingDate: '',
  logs: [{date: '2026-12-01', text: 'Original'}],
  notes: 'Original notes'
});
const deferred = () => {
  let resolve;
  const promise = new Promise(r => (resolve = r));
  return {promise, resolve};
};
function harness({save, storage = false, item = sample(), guidance, checklistDate = '2026-12-06'} = {}) {
  let panel,
    current = structuredClone(item),
    scope = 'a'.repeat(64),
    epoch = 1,
    councilId = 'newham',
    consent = storage;
  const copies = [],
    saves = [],
    toasts = [];
  const node = () => ({
    value: '',
    checked: false,
    disabled: false,
    textContent: '',
    events: {},
    addEventListener(name, fn) {
      this.events[name] = fn;
    }
  });
  const makePanel = () => ({
    isConnected: true,
    nodes: {},
    links: [],
    querySelector(s) {
      return this.nodes[s];
    },
    querySelectorAll() {
      return this.links;
    },
    replaceChildren() {
      this.html = '';
      this.nodes = {};
      this.cleared = true;
    },
    set innerHTML(html) {
      this.html = html;
      this.nodes = {};
      for (const [, id] of html.matchAll(/id="([^"]+)"/g))
        this.nodes['#' + id] = node();
      this.links = [node()];
    },
    get innerHTML() {
      return this.html;
    }
  });
  const runtime = vm.createContext({
    escape: escapeHTML,
    guidanceStatus: r => guidanceStatus(r, {asOf: '2026-12-05'}),
    isBereavementRequest,
    prepareBereavementRequest,
    bereavementRequestCase,
    bereavementChecklist: (id, choices) => bereavementChecklist(id, choices, {asOf: checklistDate}),
    structuredClone,
    URL,
    document: {querySelector: () => panel},
    navigator: {clipboard: {writeText: async text => copies.push(text)}}
  });
  vm.runInContext(source, runtime);
  const flow = runtime.initBereavementRequest({
    modal() {
      if (panel) panel.isConnected = false;
      panel = makePanel();
    },
    council: () => ({
      id: councilId,
      name: councilId === 'newham' ? 'Newham' : 'Southwark',
      bereavementGuidance: guidance || {
        checked: '2026-12-05',
        reviewAfter: '2027-01-05',
        availability: 'guidance-only',
        applicability: 'Contact preparation',
        note: 'Current public contact guidance',
        routes: [
          {
            label: 'Council contact',
            url: 'https://www.newham.gov.uk/council-tax/help-paying-council-tax'
          }
        ]
      }
    }),
    getIdentityScope: () => scope,
    getSessionEpoch: () => epoch,
    getCurrentCase: id =>
      current?.id === id ? structuredClone(current) : null,
    getStorageConsent: () => consent,
    onSave: async (next, meta) => {
      saves.push({next: structuredClone(next), meta: structuredClone(meta)});
      const result = save ? await save(next, meta) : true;
      if (result === true) {
        current = structuredClone(next);
        consent = meta.storageConsent;
      }
      return result;
    },
    toast: t => toasts.push(t)
  });
  const q = id => panel.nodes['#bereavement-' + id];
  return {
    flow,
    saves,
    copies,
    toasts,
    q,
    get panel() {
      return panel;
    },
    get item() {
      return current;
    },
    open: () => flow.open(current),
    edit(id, value) {
      const target = q(id);
      if (typeof value === 'boolean') target.checked = value;
      else target.value = value;
      q('form').events.input({target});
    },
    prepare: () => q('form').events.submit({preventDefault() {}}),
    copy: () => q('copy').events.click(),
    save: () => q('save').events.click(),
    setScope: v => (scope = v),
    setCouncil: v => (councilId = v),
    setEpoch: () => epoch++,
    setCase: v => (current = v),
    setConsent: v => (consent = v)
  };
}
function prepare(h, mention = false) {
  h.open();
  if (mention) h.edit('mention', true);
  h.prepare();
  h.edit('reviewed', true);
}
test('actual handlers keep mention optional, escape context and require review before copy/save', async () => {
  const h = harness(),
    before = structuredClone(h.item);
  h.open();
  assert.equal(h.q('mention').checked, false);
  assert.match(h.panel.html, /&lt;img/);
  assert.doesNotMatch(h.panel.html, /<img|type="file"/);
  await h.save();
  assert.equal(h.saves.length, 0);
  h.prepare();
  await h.copy();
  assert.equal(h.copies.length, 0);
  h.edit('reviewed', true);
  await h.copy();
  assert.equal(h.copies.length, 1);
  assert.doesNotMatch(h.copies[0], /I am dealing with a bereavement/);
  assert.deepEqual(h.item, before);
  assert.match(h.q('error').textContent, /not been sent or saved by copying/);
});

test('manual checklist switches safely and never stores choices or documents in the support request', async () => {
  for (const council of ['newham', 'southwark']) {
    const h = harness();
    h.setCouncil(council); h.open();
    for (let n = 0; n < 24; n++) {
      h.edit('home', n % 2 ? 'occupied' : 'empty');
      h.q('home').events.change();
      h.edit('authority', n % 2 ? 'helper' : 'representative');
      h.q('authority').events.change();
      assert.match(h.q('checklist').innerHTML, n % 2 ? /Do not claim to be the executor/ : /has not verified that authority/);
    }
    assert.match(h.panel.html, /choices and ticks are temporary/);
    assert.doesNotMatch(h.panel.html, /type="file"|name=".*(?:bank|document|death)/);
    h.prepare(); h.edit('reviewed', true); await h.save();
    assert.deepEqual(Object.keys(h.item.bereavementRequest).sort(), ['draft', 'mentionBereavement', 'version']);
    assert.doesNotMatch(h.item.bereavementRequest.draft, /executor|will|probate|letters of administration/);
    h.open();
    assert.equal(h.q('home').value, 'unknown');
    assert.equal(h.q('authority').value, 'unknown');
  }
});

test('checklist handlers and official links refuse stale session, council, case and consent', () => {
  for (const change of [h => h.setScope('b'.repeat(64)), h => h.setEpoch(), h => h.setCouncil('southwark'), h => h.setCase({...h.item, notes: 'Changed'}), h => h.setConsent(true)]) {
    const h = harness(); h.open();
    const checklist = h.q('checklist'), before = checklist.innerHTML;
    const changed = h.q('home').events.change, link = h.panel.links[0].events.click;
    h.edit('home', 'empty'); change(h); changed();
    let prevented = false;
    link({preventDefault() { prevented = true; }});
    assert.equal(prevented, true);
    assert.equal(checklist.innerHTML, before);
    assert.equal(h.saves.length + h.copies.length, 0);
  }
});

test('stale checklist shows sources but suppresses requirements; invalid selections replace prior advice', () => {
  const stale = harness({checklistDate: '2027-01-06'}); stale.open();
  assert.match(stale.q('checklist').innerHTML, /Source review is due/);
  assert.doesNotMatch(stale.q('checklist').innerHTML, /Estate refund: questions|letters of administration/);
  const invalid = harness(); invalid.open();
  invalid.edit('home', 'invalid'); invalid.q('home').events.change();
  assert.match(invalid.q('checklist').textContent, /Choose the current council/);
});
test('prepare protects edited wording and changed optional mention needs new preparation/review', async () => {
  const h = harness();
  prepare(h);
  h.edit('draft', 'Resident exact wording $&');
  h.prepare();
  assert.equal(h.q('draft').value, 'Resident exact wording $&');
  h.edit('mention', true);
  h.edit('reviewed', true);
  await h.save();
  assert.equal(h.saves.length, 0);
  h.edit('replace', true);
  h.prepare();
  assert.match(h.q('draft').value, /I am dealing with a bereavement/);
  assert.equal(h.q('reviewed').checked, false);
});
test('tab-only and explicit secure opt-in save exact prepared case and epoch without changing notice/history', async () => {
  for (const optIn of [false, true]) {
    const h = harness();
    prepare(h, true);
    const before = structuredClone(h.item);
    h.edit('storage', optIn);
    await h.save();
    assert.equal(h.saves.length, 1);
    assert.equal(h.saves[0].meta.expectedStorageConsent, false);
    assert.equal(h.saves[0].meta.storageConsent, optIn);
    assert.equal(h.saves[0].meta.sessionEpoch, 1);
    assert.deepEqual(h.saves[0].meta.originalCase, before);
    const {bereavementRequest, ...rest} = h.item;
    assert.deepEqual(rest, before);
    assert.equal(bereavementRequest.mentionBereavement, true);
    assert.match(
      h.q('error').textContent,
      optIn ? /saved securely/ : /tab only/
    );
  }
});
test('failure and unconfirmed readback retain exact resident wording without success claims', async () => {
  for (const response of [false, {accepted: true}]) {
    const h = harness({save: async () => response});
    prepare(h);
    h.edit('draft', 'Exact pending wording');
    h.edit('reviewed', true);
    await h.save();
    assert.equal(h.q('draft').value, 'Exact pending wording');
    assert.equal(h.item.bereavementRequest, undefined);
    assert.match(h.q('error').textContent, /not kept|could not be confirmed/);
  }
});
test('scope, epoch, council, original case and consent changes block stale copy/save', async () => {
  const changes = [
    h => h.setScope('b'.repeat(64)),
    h => h.setEpoch(),
    h => h.setCouncil('southwark'),
    h => h.setCase({...h.item, notes: 'New saved note'}),
    h => h.setConsent(true)
  ];
  for (const change of changes) {
    const h = harness();
    prepare(h);
    const save = h.q('save').events.click,
      copy = h.q('copy').events.click;
    change(h);
    await save();
    await copy();
    assert.equal(h.saves.length, 0);
    assert.equal(h.copies.length, 0);
  }
});
test('late old save cannot overwrite or clear newer panel; explicit clear wipes temporary text', async () => {
  const wait = deferred(),
    h = harness({save: () => wait.promise});
  prepare(h);
  const pending = h.save();
  const old = h.panel;
  h.setEpoch();
  h.open();
  const newer = h.panel;
  h.edit('draft', 'New panel wording');
  wait.resolve(false);
  await pending;
  assert.equal(h.panel, newer);
  assert.equal(h.q('draft').value, 'New panel wording');
  assert.equal(old.isConnected, false);
  h.flow.clear();
  assert.equal(newer.html, '');
});
test('typing during save stays visible and is clearly distinguished from earlier saved wording', async () => {
  const wait = deferred(),
    h = harness({save: () => wait.promise});
  prepare(h);
  const reviewed = h.q('draft').value,
    pending = h.save();
  h.edit('draft', 'New unsaved wording');
  wait.resolve(true);
  await pending;
  assert.equal(h.item.bereavementRequest.draft, reviewed);
  assert.equal(h.q('draft').value, 'New unsaved wording');
  assert.match(h.q('error').textContent, /newer edits.*not been kept/);
  assert.equal(h.q('reviewed').checked, false);
});
test('saved opt-out resumes; stale guidance stays neutral and unsafe links or corrupt saved records are refused', () => {
  const record = prepareBereavementRequest(sample(), 'newham'),
    h = harness({
      item: {...sample(), bereavementRequest: record},
      guidance: {
        checked: '2020-01-01',
        reviewAfter: '2020-02-01',
        applicability: 'old',
        note: 'OLD POLICY CLAIM',
        routes: [
          {label: 'Bad', url: 'javascript:bad()'},
          {label: 'Wrong council', url: 'https://www.southwark.gov.uk/'}
        ]
      }
    });
  h.open();
  assert.equal(h.q('mention').checked, false);
  assert.equal(h.q('draft').value, record.draft);
  assert.match(h.panel.html, /Source review is due/);
  assert.doesNotMatch(
    h.panel.html,
    /OLD POLICY CLAIM|javascript:|Wrong council/
  );
  const bad = harness({
    item: {...sample(), bereavementRequest: {...record, privateDetails: 'x'}}
  });
  assert.equal(bad.open(), false);
  assert.equal(bad.toasts.length, 1);
});
