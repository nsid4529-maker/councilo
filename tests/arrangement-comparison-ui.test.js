import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {escapeHTML} from '../dist/model.js';
import * as model from '../dist/arrangement-comparison.js';
const source = stripImports(
  fs.readFileSync(
    new URL('../dist/arrangement-comparison-ui.js', import.meta.url),
    'utf8'
  )
).replace(
  'export function initArrangementComparison',
  'function initArrangementComparison'
);
function harness({save, clipboard, initialConsent = false, day = model.arrangementToday} = {}) {
  let identity = 'A',
    councilId = 'newham',
    epoch = 1,
    consent = initialConsent;
  let item = {
    id: 'case1',
    title: '<img src=x>',
    status: 'Needs you',
    deadline: '2026-12-20',
    logs: []
  };
  let payments = [
    {id: 'saved1', paid: true, amount: 100, date: '2026-11-01', year: '2026/27'}
  ];
  const fields = new Map(),
    nodes = new Map(),
    saves = [],
    copies = [];
  function node() {
    const result = {
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      children: [],
      events: {},
      isConnected: true,
      textContent: '',
      append(...children) {
        this.children.push(...children);
      },
      addEventListener(k, fn) {
        this.events[k] = fn;
      },
      replaceChildren() {
        for (const child of this.children) remove(child);
        this.children = [];
        this._html = '';
      },
      querySelector: id => nodes.get(id)
    };
    Object.defineProperty(result, 'name', {
      get() {
        return this._name;
      },
      set(value) {
        this._name = value;
        fields.set(value, this);
      }
    });
    Object.defineProperty(result, 'elements', {
      get: () => Object.assign([...fields.values()], Object.fromEntries(fields))
    });
    Object.defineProperty(result, 'innerHTML', {
      get() {
        return this._html || '';
      },
      set(html) {
        this._html = html;
        fields.clear();
        nodes.clear();
        for (const match of html.matchAll(/id="([^"]+)"/g))
          nodes.set('#' + match[1], node());
        for (const match of html.matchAll(/name="([^"]+)"/g)) {
          const f = node();
          f.name = match[1];
        }
      }
    });
    return result;
  }
  function remove(value) {
    if (value.name) fields.delete(value.name);
    value.children.forEach(remove);
  }
  const panel = node();
  const runtime = vm.createContext({
    ...model,
    arrangementToday: day,
    structuredClone,
    crypto,
    escape: escapeHTML,
    document: {querySelector: () => panel, createElement: node},
    navigator: {
      clipboard: {
        writeText: async text => {
          copies.push(text);
          if (clipboard) await clipboard(text);
        }
      }
    }
  });
  vm.runInContext(
    source + '\nglobalThis.init = initArrangementComparison;',
    runtime
  );
  const flow = runtime.init({
    modal: () => {},
    council: () => ({id: councilId, name: councilId}),
    getCurrentCase: () => item,
    getPayments: () => payments,
    getIdentityScope: () => identity,
    getSessionEpoch: () => epoch,
    hasStorageConsent: () => consent,
    onSave: async (value, draft, metadata) => {
      saves.push({value, draft, metadata});
      const next = save
        ? await save(value, draft, metadata)
        : model.arrangementComparisonCase(item, value, draft, metadata.preparedOn);
      if (next) {
        item = next;
        consent = metadata.storageConsent;
      }
      return next;
    }
  });
  const open = () => flow.open(item);
  open();
  const click = id => nodes.get(id).events.click();
  const fill = () => {
    fields.get('accountReference').value = 'SYNTHETIC';
    fields.get('taxYear').value = '2026/27';
    fields.get('arrangementReference').value = 'Synthetic letter';
    fields.get('due-0').value = '2026-11-01';
    fields.get('due-amount-0').value = '100';
  };
  const build = () => {
    fields.get('matchingReviewed').checked = true;
    click('#arrangement-build');
  };
  return {
    flow,
    fields,
    nodes,
    panel,
    saves,
    copies,
    open,
    click,
    fill,
    build,
    submit: () =>
      nodes.get('#arrangement-form').events.submit({preventDefault() {}}),
    input: name =>
      nodes.get('#arrangement-form').events.input({target: {name}}),
    identity: value => {
      identity = value;
    },
    council: value => {
      councilId = value;
    },
    epoch: () => {
      epoch++;
    },
    changeCase: () => {
      item = {...item, notes: 'New note'};
    },
    changePayment: () => {
      payments = [];
    },
    consent: value => {
      consent = value;
    },
    currentItem: () => item
  };
}
test('actual form requires review, keeps unknowns, preserves case and uses explicit storage choice', async () => {
  const h = harness();
  assert.match(h.panel.innerHTML, /&lt;img/);
  h.fill();
  h.click('#arrangement-build');
  assert.match(
    h.nodes.get('#arrangement-status').textContent,
    /Review the arrangement/
  );
  h.build();
  assert.match(h.fields.get('draft').value, /matched £0.00/);
  await h.submit();
  assert.equal(h.saves.length, 0);
  h.fields.get('draftReviewed').checked = true;
  await h.submit();
  assert.equal(h.saves.length, 1);
  assert.equal(h.saves[0].metadata.storageConsent, false);
  assert.equal(h.currentItem().deadline, '2026-12-20');
  assert.equal(h.currentItem().logs.length, 1);
  assert.match(
    h.nodes.get('#arrangement-status').textContent,
    /lost on reload/
  );
});
test('recorded payment is explicit, no due-to-paid inference, duplicate use refused and changed sources block save', async () => {
  const h = harness();
  h.fill();
  h.fields.get('paymentSource').value = 'saved1';
  h.click('#arrangement-use-payment');
  assert.equal(h.fields.get('paid-0').value, '');
  assert.equal(h.fields.get('paid-amount-0').value, '100.00');
  h.click('#arrangement-use-payment');
  assert.match(h.nodes.get('#arrangement-status').textContent, /already/);
  h.fields.get('paid-0').value = '2026-10-30';
  h.fields.get('allocate-0-0').value = '100';
  h.build();
  assert.match(h.fields.get('draft').value, /difference £0.00/);
  h.fields.get('draftReviewed').checked = true;
  h.changePayment();
  await h.submit();
  assert.equal(h.saves.length, 0);
});
test('changed matching invalidates approval and edited query requires explicit replacement', () => {
  const h = harness();
  h.fill();
  h.build();
  h.fields.get('draft').value = 'My edited question';
  h.fields.get('draftReviewed').checked = true;
  h.fields.get('due-amount-0').value = '110';
  h.input('due-amount-0');
  assert.equal(h.fields.get('draftReviewed').checked, false);
  h.build();
  assert.equal(h.fields.get('draft').value, 'My edited question');
  assert.match(
    h.nodes.get('#arrangement-status').textContent,
    /Confirm replacement/
  );
  h.fields.get('replaceDraft').checked = true;
  h.build();
  assert.match(h.fields.get('draft').value, /expected £110.00/);
});
test('identity/council/epoch/case changes and refused secure saving prevent stale writes', async () => {
  for (const change of [
    h => h.identity('B'),
    h => h.council('southwark'),
    h => h.epoch(),
    h => h.changeCase(),
    h => h.flow.clear()
  ]) {
    const h = harness();
    h.fill();
    h.build();
    h.fields.get('draftReviewed').checked = true;
    const submit = h.submit;
    change(h);
    if (h.nodes.get('#arrangement-form')) await submit();
    assert.equal(h.saves.length, 0);
  }
  const h = harness();
  h.fill();
  h.build();
  h.fields.get('draftReviewed').checked = true;
  h.consent(true);
  await h.submit();
  assert.equal(h.saves.length, 0);
  assert.match(h.nodes.get('#arrangement-status').textContent, /saving choice/);
});
test('failed save keeps exact draft and a late save or clipboard result cannot overwrite reopened context', async () => {
  const failed = harness({save: async () => false});
  failed.fill();
  failed.build();
  failed.fields.get('draftReviewed').checked = true;
  const text = failed.fields.get('draft').value;
  await failed.submit();
  assert.equal(failed.fields.get('draft').value, text);
  assert.match(
    failed.nodes.get('#arrangement-status').textContent,
    /Not saved/
  );
  let release;
  const pending = harness({
    save: () =>
      new Promise(resolve => {
        release = resolve;
      })
  });
  pending.fill();
  pending.build();
  pending.fields.get('draftReviewed').checked = true;
  const saving = pending.submit();
  pending.identity('B');
  pending.open();
  release(false);
  await saving;
  assert.equal(pending.nodes.get('#arrangement-status').textContent, '');
  let finish;
  const copy = harness({
    clipboard: () =>
      new Promise(resolve => {
        finish = resolve;
      })
  });
  copy.fill();
  copy.build();
  copy.fields.get('draftReviewed').checked = true;
  const copying = copy.click('#arrangement-copy');
  copy.open();
  finish();
  await copying;
  assert.equal(copy.nodes.get('#arrangement-status').textContent, '');
});

test('explicit split allocation is captured once, copied amount cannot silently grow and remove controls preserve other rows', () => {
  const h = harness();
  h.fill();
  h.click('#arrangement-add-due');
  h.fields.get('due-1').value = '2026-12-01';
  h.fields.get('due-amount-1').value = '100';
  h.fields.get('paymentSource').value = 'saved1';
  h.click('#arrangement-use-payment');
  assert.equal(h.fields.get('paid-amount-0').readOnly, true);
  h.fields.get('allocate-0-0').value = '60';
  h.fields.get('allocate-0-1').value = '40';
  h.build();
  assert.match(h.fields.get('draft').value, /matches 1:£60.00, 2:£40.00/);
  h.fields.get('paid-amount-0').value = '200';
  h.input('paid-amount-0');
  h.build();
  assert.match(
    h.nodes.get('#arrangement-status').textContent,
    /copied payment changed/
  );
  h.fields.get('paid-amount-0').value = '100';
  const paymentRow = h.nodes.get('#arrangement-payments').children[0];
  paymentRow.children
    .find(n => n.textContent === 'Remove this payment')
    .events.click();
  assert.equal(h.fields.has('paid-0'), false);
  assert.equal(h.fields.get('due-amount-1').value, '100.00');
});

test('revoked opening storage choice blocks source copy and save; deliberate opt-in updates only after confirmed success', async () => {
  const h = harness({initialConsent: true});
  h.fill();
  h.build();
  h.fields.get('draftReviewed').checked = true;
  assert.equal(h.fields.get('storageConsent').checked, true);
  h.consent(false);
  await h.submit();
  assert.equal(h.saves.length, 0);
  assert.match(h.nodes.get('#arrangement-status').textContent, /saving choice/);
  h.fields.get('paymentSource').value = 'saved1';
  h.click('#arrangement-use-payment');
  assert.equal(h.fields.has('paid-0'), false);
  const opt = harness();
  opt.fill();
  opt.build();
  opt.fields.get('draftReviewed').checked = true;
  opt.fields.get('storageConsent').checked = true;
  await opt.submit();
  assert.equal(opt.saves[0].metadata.expectedStorageConsent, false);
  assert.match(
    opt.nodes.get('#arrangement-status').textContent,
    /Preparation saved/
  );
  await opt.submit();
  assert.equal(opt.saves[1].metadata.expectedStorageConsent, true);
  assert.equal(opt.currentItem().logs.length, 1);
});

 test('comparison prepared before London midnight saves with the day actually reviewed', async t => {
  for (const [before, after] of [
    ['2026-12-05T23:59:59Z', '2026-12-06T00:00:01Z'],
    ['2027-07-05T22:59:59Z', '2027-07-05T23:00:01Z']
  ]) {
    // Keep the UI clock and the real model's future-date guard in the same simulated instant.
    t.mock.timers.enable({apis: ['Date'], now: Date.parse(before)});
    let instant = before;
    const londonDay = () => new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date(instant));
    const h = harness({day: londonDay});
    h.fill(); h.build();
    const reviewedDay = londonDay(), originalDraft = h.fields.get('draft').value;
    instant = after;
    t.mock.timers.setTime(Date.parse(after));
    assert.notEqual(londonDay(), reviewedDay);
    h.fields.get('draftReviewed').checked = true;
    await h.submit();
    assert.equal(h.saves.length, 1);
    assert.equal(h.saves[0].metadata.preparedOn, reviewedDay);
    assert.equal(h.currentItem().logs[0].date, reviewedDay);
    assert.equal(h.fields.get('draft').value, originalDraft);
    assert.doesNotMatch(h.nodes.get('#arrangement-status').textContent, /could not|Not saved/);
    t.mock.timers.reset();
  }
});
