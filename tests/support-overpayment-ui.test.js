import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {escapeHTML} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';
import {paymentReviewGuidance} from '../dist/guidance-status.js';
import {arrangementToday, arrangementParseMoney} from '../dist/arrangement-comparison.js';
import * as model from '../dist/support-overpayment.js';
const source = stripImports(
  fs.readFileSync(new URL('../dist/support-overpayment-ui.js', import.meta.url), 'utf8'),
).replace('export function initSupportOverpayment', 'function initSupportOverpayment');
function harness({save, clipboard, selected = 'newham', day = arrangementToday} = {}) {
  let identity = 'A',
    councilId = selected,
    epoch = 1,
    consent = false;
  let item = {
    id: 'case70',
    title: '<script>synthetic</script>',
    status: 'Waiting',
    deadline: '2026-12-20',
    logs: [],
  };
  const fields = new Map(),
    nodes = new Map(),
    saves = [],
    copies = [];
  const node = () => ({
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    isConnected: true,
    textContent: '',
    events: {},
    addEventListener(key, fn) {
      this.events[key] = fn;
    },
    querySelector: (key) => nodes.get(key),
    replaceChildren() {
      this.innerHTML = '';
    },
    get elements() {
      return Object.assign([...fields.values()], Object.fromEntries(fields));
    },
  });
  const panel = node();
  Object.defineProperty(panel, 'innerHTML', {
    get() {
      return this.html || '';
    },
    set(html) {
      this.html = html;
      fields.clear();
      nodes.clear();
      for (const match of html.matchAll(/id="([^"]+)"/g)) nodes.set('#' + match[1], node());
      for (const match of html.matchAll(/name="([^"]+)"/g)) fields.set(match[1], node());
    },
  });
  const runtime = vm.createContext({
    ...model,
    escape: escapeHTML,
    paymentReviewGuidance,
    arrangementParseMoney,
    arrangementToday: day,
    structuredClone,
    document: {querySelector: () => panel},
    navigator: {
      clipboard: {
        writeText: async (text) => {
          copies.push(text);
          if (clipboard) await clipboard(text);
        },
      },
    },
  });
  vm.runInContext(source + '\nglobalThis.init = initSupportOverpayment;', runtime);
  const flow = runtime.init({
    modal: () => {},
    council: () => COUNCILS[councilId],
    getCurrentCase: () => item,
    getIdentityScope: () => identity,
    getSessionEpoch: () => epoch,
    hasStorageConsent: () => consent,
    onSave: async (value, draft, metadata) => {
      saves.push({value, draft, metadata});
      const saved = save
        ? await save(value, draft, metadata)
        : model.supportOverpaymentCase(item, value, draft, metadata.preparedOn);
      if (saved) {
        item = saved;
        consent = metadata.storageConsent;
      }
      return saved;
    },
  });
  flow.open(item);
  const click = (suffix) => nodes.get('#support-overpayment-' + suffix).events.click();
  return {
    flow,
    panel,
    fields,
    saves,
    copies,
    click,
    status: () => nodes.get('#support-overpayment-status').textContent,
    fill() {
      for (const [key, value] of Object.entries({
        accountReference: 'SYNTHETIC-70',
        letterDate: '2026-11-20',
        previousAmount: '800',
        revisedAmount: '500',
        previousStart: '2026-04-01',
        previousEnd: '2026-10-31',
        revisedStart: '2026-04-01',
        revisedEnd: '2026-10-31',
        printedIncrease: '325',
      }))
        fields.get(key).value = value;
    },
    build() {
      fields.get('factsReviewed').checked = true;
      click('build');
    },
    submit: () => nodes.get('#support-overpayment-form').events.submit({preventDefault() {}}),
    input: (name) => nodes.get('#support-overpayment-form').events.input({target: {name}}),
    identity: (value) => {
      identity = value;
    },
    council: (value) => {
      councilId = value;
    },
    epoch: () => {
      epoch++;
    },
    consent: (value) => {
      consent = value;
    },
    changeCase: () => {
      item = {...item, notes: 'changed'};
    },
    currentItem: () => item,
  };
}
test('both council dialogs require review, preserve source facts and disclose unsent local-only result', async () => {
  for (const selected of ['newham', 'southwark']) {
    const h = harness({selected});
    h.fill();
    h.click('build');
    assert.match(h.status(), /Check the totals/);
    assert.match(h.panel.innerHTML, /&lt;script/);
    assert.match(h.panel.innerHTML, /Council Tax Reduction review|CTR review/);
    h.build();
    assert.match(h.fields.get('draft').value, /£25.00/);
    await h.submit();
    assert.equal(h.saves.length, 0);
    h.fields.get('draftReviewed').checked = true;
    await h.submit();
    assert.equal(h.saves.length, 1);
    assert.equal(h.saves[0].metadata.councilId, selected);
    assert.equal(h.currentItem().deadline, '2026-12-20');
    assert.match(h.status(), /lost on reload/);
  }
});
test('changed identity, council, session, original case and consent block stale writes', async () => {
  for (const change of [
    (h) => h.identity('B'),
    (h) => h.council('southwark'),
    (h) => h.epoch(),
    (h) => h.changeCase(),
    (h) => h.consent(true),
  ]) {
    const h = harness();
    h.fill();
    h.build();
    h.fields.get('draftReviewed').checked = true;
    change(h);
    await h.submit();
    assert.equal(h.saves.length, 0);
  }
});
test('edited facts invalidate preparation, existing edited query is not silently overwritten', async () => {
  const h = harness();
  h.fill();
  h.build();
  const initial = h.fields.get('draft').value;
  h.fields.get('draft').value = 'My edited query';
  h.fields.get('draftReviewed').checked = true;
  h.fields.get('printedIncrease').value = '350';
  h.input('printedIncrease');
  await h.submit();
  assert.equal(h.saves.length, 0);
  h.build();
  assert.match(h.status(), /Confirm replacement/);
  assert.equal(h.fields.get('draft').value, 'My edited query');
  h.fields.get('replaceDraft').checked = true;
  h.build();
  assert.notEqual(h.fields.get('draft').value, initial);
  assert.match(h.fields.get('draft').value, /£50.00/);
});
test('failed save retains draft and late completion cannot write a status into another resident screen', async () => {
  const h = harness({save: async () => false});
  h.fill();
  h.build();
  h.fields.get('draftReviewed').checked = true;
  const draft = h.fields.get('draft').value;
  await h.submit();
  assert.match(h.status(), /Not saved/);
  assert.equal(h.fields.get('draft').value, draft);
  let finish;
  const late = harness({
    save: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  late.fill();
  late.build();
  late.fields.get('draftReviewed').checked = true;
  const pending = late.submit();
  late.identity('B');
  const status = late.status();
  finish(false);
  await pending;
  assert.equal(late.status(), status);
});
test('reviewed query copy is explicit and clearing removes private preparation', async () => {
  const h = harness();
  h.fill();
  h.build();
  await h.click('copy');
  assert.equal(h.copies.length, 0);
  h.fields.get('draftReviewed').checked = true;
  await h.click('copy');
  assert.equal(h.copies.length, 1);
  assert.match(h.status(), /Nothing sent/);
  h.flow.clear();
  assert.equal(h.panel.innerHTML, '');
});
test('malicious amount and future decision date are rejected before saving', () => {
  const h = harness();
  h.fill();
  h.fields.get('previousAmount').value = '1e9';
  h.build();
  assert.match(h.status(), /Enter pounds/);
  h.fill();
  h.fields.get('letterDate').value = '2999-01-01';
  h.build();
  assert.match(h.status(), /decision date/);
  assert.equal(h.saves.length, 0);
});
