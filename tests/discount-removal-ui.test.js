import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {escapeHTML} from '../dist/model.js';
import {paymentReviewGuidance} from '../dist/guidance-status.js';
import {COUNCILS} from '../dist/councils.js';
import * as model from '../dist/discount-removal.js';
const source = stripImports(
  fs.readFileSync(new URL('../dist/discount-removal-ui.js', import.meta.url), 'utf8'),
).replace('export function initDiscountRemoval', 'function initDiscountRemoval');
function harness({save, initialConsent = false, onOpenEvidence} = {}) {
  let identity = 'A',
    councilId = 'newham',
    epoch = 1,
    consent = initialConsent;
  let item = {
    id: 'case1',
    title: '<img src=x>',
    status: 'Needs you',
    deadline: '2026-12-20',
    logs: [],
  };
  const fields = new Map(),
    nodes = new Map(),
    saves = [],
    copies = [];
  function node() {
    const n = {
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      isConnected: true,
      textContent: '',
      events: {},
      addEventListener(k, fn) {
        this.events[k] = fn;
      },
      replaceChildren() {
        this._html = '';
      },
      querySelector: (id) => nodes.get(id),
    };
    Object.defineProperty(n, 'elements', {
      get: () => Object.assign([...fields.values()], Object.fromEntries(fields)),
    });
    Object.defineProperty(n, 'innerHTML', {
      get() {
        return this._html || '';
      },
      set(html) {
        this._html = html;
        fields.clear();
        nodes.clear();
        for (const m of html.matchAll(/id="([^"]+)"/g)) nodes.set('#' + m[1], node());
        for (const m of html.matchAll(/name="([^"]+)"/g)) fields.set(m[1], {...node(), name: m[1]});
      },
    });
    return n;
  }
  const panel = node(),
    runtime = vm.createContext({
      ...model,
      paymentReviewGuidance,
      escape: escapeHTML,
      structuredClone,
      discountRemovalToday: () => '2026-12-06',
      document: {querySelector: () => panel},
      navigator: {clipboard: {writeText: async (text) => copies.push(text)}},
    });
  vm.runInContext(source + '\nglobalThis.init = initDiscountRemoval;', runtime);
  const flow = runtime.init({
    modal: () => {},
    council: () => COUNCILS[councilId] || {id: councilId},
    getCurrentCase: () => item,
    getIdentityScope: () => identity,
    getSessionEpoch: () => epoch,
    hasStorageConsent: () => consent,
    onOpenEvidence,
    onSave: async (value, draft, metadata) => {
      saves.push({value, draft, metadata});
      const next = save
        ? await save(value, draft, metadata)
        : model.discountRemovalCase(item, value, draft, metadata.preparedOn);
      if (next) {
        item = next;
        consent = metadata.storageConsent;
      }
      return next;
    },
  });
  const h = {
    flow,
    fields,
    nodes,
    panel,
    saves,
    copies,
    get item() {
      return item;
    },
    setIdentity(value) {
      identity = value;
    },
    setCouncil(value) {
      councilId = value;
    },
    setEpoch(value) {
      epoch = value;
    },
    setConsent(value) {
      consent = value;
    },
    changeCase() {
      item = {...item, title: 'Changed'};
    },
    click: (id) => nodes.get('#discount-removal-' + id).events.click(),
    submit: () => nodes.get('#discount-removal-form').events.submit({preventDefault() {}}),
    status: () => nodes.get('#discount-removal-status').textContent,
    input(key, value) {
      fields.get(key).value = value;
      nodes.get('#discount-removal-form').events.input({target: {name: key}});
    },
    prepare() {
      fields.get('factsReviewed').checked = true;
      h.click('build');
      fields.get('draftReviewed').checked = true;
    },
  };
  return h;
}
test('reviewed synthetic removal saves in each council and preserves case facts', async () => {
  for (const council of ['newham', 'southwark']) {
    const h = harness();
    h.setCouncil(council);
    assert.equal(h.flow.open(h.item), true);
    assert.match(h.panel.innerHTML, /&lt;img src=x&gt;/);
    assert.match(h.panel.innerHTML, /Official review and appeal guidance/);
    h.prepare();
    h.fields.get('storageConsent').checked = true;
    await h.submit();
    assert.equal(h.saves.length, 1);
    assert.equal(h.saves[0].value.councilId, council);
    assert.equal(h.saves[0].metadata.preparedOn, '2026-12-06');
    assert.equal(h.item.deadline, '2026-12-20');
    assert.match(h.status(), /saved, not sent/);
  }
});
test('unknowns stay explicit and draft changes require fresh review', async () => {
  const h = harness();
  h.flow.open(h.item);
  h.prepare();
  assert.match(h.fields.get('draft').value, /dates are incomplete/);
  h.input('draft', 'Edited query');
  await h.submit();
  assert.equal(h.saves.length, 0);
  h.fields.get('draftReviewed').checked = true;
  await h.click('copy');
  assert.deepEqual(h.copies, ['Edited query']);
  h.click('build');
  assert.match(h.status(), /edited query is kept/);
  assert.equal(h.fields.get('draft').value, 'Edited query');
});
test('date edits invalidate the prepared result and never erase the draft silently', async () => {
  const h = harness();
  h.flow.open(h.item);
  h.prepare();
  const draft = h.fields.get('draft').value;
  h.input('removedFrom', '2026-04-01');
  await h.submit();
  assert.equal(h.saves.length, 0);
  assert.equal(h.fields.get('draft').value, draft);
  assert.match(h.status(), /Review the current dates/);
});
test('stale case or consent rejects save while identity, council and session switches stop callbacks', async () => {
  for (const action of ['changeCase', 'setConsent', 'setIdentity', 'setCouncil', 'setEpoch']) {
    const h = harness();
    h.flow.open(h.item);
    h.prepare();
    if (action === 'changeCase') h.changeCase();
    else
      h[action]({setConsent: true, setIdentity: 'B', setCouncil: 'southwark', setEpoch: 2}[action]);
    await h.submit();
    await h.click('copy');
    assert.equal(h.saves.length, 0);
    assert.equal(h.copies.length, 0);
  }
});
test('failed save preserves the query and existing storage cannot be silently declined', async () => {
  const h = harness({save: async () => false});
  h.flow.open(h.item);
  h.prepare();
  const draft = h.fields.get('draft').value;
  await h.submit();
  assert.match(h.status(), /Not saved/);
  assert.equal(h.fields.get('draft').value, draft);
  const saved = harness({initialConsent: true});
  saved.flow.open(saved.item);
  saved.prepare();
  saved.fields.get('storageConsent').checked = false;
  await saved.submit();
  assert.equal(saved.saves.length, 0);
});
test('clear and late save cannot restore previous resident UI', async () => {
  let finish;
  const h = harness({
    save: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  h.flow.open(h.item);
  h.prepare();
  const pending = h.submit();
  h.setIdentity('B');
  h.flow.clear();
  finish(false);
  await pending;
  assert.equal(h.panel.innerHTML, '');
});
test('unsupported council, missing identity and mismatched cases cannot open', () => {
  const h = harness();
  h.setCouncil('lambeth');
  assert.equal(h.flow.open(h.item), false);
  h.setCouncil('newham');
  h.setIdentity('');
  assert.equal(h.flow.open(h.item), false);
  h.setIdentity('A');
  assert.equal(h.flow.open({...h.item, title: 'Stale'}), false);
});
test('saved evidence handoff is explicit and cannot open another resident case', () => {
  const opened = [],
    h = harness({onOpenEvidence: (item) => opened.push(item)});
  h.flow.open(h.item);
  assert.match(h.panel.innerHTML, /Opening evidence leaves this unsaved preparation/);
  h.click('evidence');
  assert.equal(opened.length, 1);
  assert.equal(opened[0].id, h.item.id);
  h.setIdentity('B');
  h.click('evidence');
  assert.equal(opened.length, 1);
});
