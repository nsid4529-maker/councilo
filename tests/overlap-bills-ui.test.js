import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import * as model from '../dist/overlap-bills.js';
import {escapeHTML} from '../dist/model.js';
const source = stripImports(
  fs.readFileSync(
    new URL('../dist/overlap-bills-ui.js', import.meta.url),
    'utf8'
  )
).replace('export function initOverlapBills', 'function initOverlapBills');
const delay = () => {
  let resolve;
  const promise = new Promise(r => (resolve = r));
  return {promise, resolve};
};
function harness({save, fetchSources} = {}) {
  let panel,
    scope = 'a'.repeat(64),
    epoch = 1,
    councilId = 'newham',
    consent = false;
  let item = {
    id: 'synthetic-case',
    title: 'Synthetic overlap <img>',
    status: 'Awaiting council',
    deadline: '2026-12-08',
    logs: [{text: 'Keep'}]
  };
  const calls = [],
    copies = [],
    messages = [];
  let sources = {
    identityScope: scope,
    councilId,
    moves: [
      {
        id: 'synthetic-move',
        fromCouncil: 'newham',
        toCouncil: 'southwark',
        details: {
          oldAddress: 'Old synthetic property',
          newAddress: 'New synthetic property',
          oldAccountReference: 'OLD',
          newAccountReference: 'NEW',
          moveOutDate: '2026-11-01',
          moveInDate: '2026-11-10',
          oldTenancyEndDate: '2026-11-15',
          newTenancyStartDate: '2026-11-05',
          oldOwnershipEndDate: '',
          newOwnershipStartDate: ''
        }
      }
    ],
    billHistories: ['newham', 'southwark'].map(c => ({
      councilId: c,
      caseId: 'same-case',
      title: c,
      record: {
        accountReference: c + '-REF',
        taxYear: '2026/2027',
        entries: [
          {
            id: 'same-entry',
            kind: 'final',
            issueDate: '2026-11-20',
            reference: ''
          }
        ]
      }
    }))
  };
  const node = () => ({
    value: '',
    checked: false,
    disabled: false,
    textContent: '',
    innerHTML: '',
    events: {},
    addEventListener(k, f) {
      this.events[k] = f;
    }
  });
  const context = vm.createContext({
    ...model,
    escape: escapeHTML,
    structuredClone,
    document: {querySelector: () => panel},
    navigator: {clipboard: {writeText: async text => copies.push(text)}}
  });
  vm.runInContext(source, context);
  const flow = context.initOverlapBills({
    modal() {
      if (panel) panel.isConnected = false;
      panel = {
        isConnected: true,
        nodes: {},
        querySelector(s) {
          return this.nodes[s];
        },
        replaceChildren() {
          this.nodes = {};
          this.cleared = true;
        },
        set innerHTML(html) {
          this.html = html;
          for (const [, id] of html.matchAll(/id="([^"]+)"/g))
            this.nodes['#' + id] = node();
          this.nodes['#overlap-target'].value = '0';
        }
      };
    },
    council: () => ({id: councilId, name: councilId}),
    getIdentityScope: () => scope,
    getSessionEpoch: () => epoch,
    hasStorageConsent: () => consent,
    getCurrentCase: id => (id === item.id ? structuredClone(item) : null),
    getSources: async args =>
      fetchSources
        ? fetchSources(args, structuredClone(sources))
        : structuredClone(sources),
    onSave: async (record, metadata) => {
      calls.push({record: structuredClone(record), metadata});
      const saved = save ? await save(record, metadata) : true;
      if (!saved) return false;
      item = structuredClone(record);
      consent = metadata.storageConsent;
      return structuredClone(item);
    },
    toast: t => messages.push(t)
  });
  const q = id => panel.nodes['#overlap-' + id];
  return {
    flow,
    q,
    calls,
    copies,
    messages,
    get panel() {
      return panel;
    },
    get item() {
      return item;
    },
    get sources() {
      return sources;
    },
    open: () => flow.open(item),
    click: id => q(id).events.click(),
    submit: () => q('form').events.submit({preventDefault() {}}),
    edit(id, value) {
      const n = q(id);
      if (typeof value === 'boolean') n.checked = value;
      else n.value = value;
      q('form').events.input({target: n});
    },
    select(value) {
      q('source').value = value;
      q('source').events.change();
    },
    setScope: s => (scope = s),
    setCouncil: s => (councilId = s),
    nextEpoch: () => epoch++,
    changeCase: () => (item.title += ' changed'),
    fill() {
      for (const [i, address] of [
        'Old synthetic property',
        'New synthetic property'
      ].entries()) {
        q(i + '-address').value = address;
        q(i + '-periodFrom').value = i ? '2026-11-10' : '2026-11-01';
        q(i + '-periodTo').value = '2026-11-15';
        q(i + '-reviewed').checked = true;
      }
      q('1-councilId').value = 'southwark';
    }
  };
}
test('actual comparison/query save preserves case dates/history, unknowns and reviewed draft edits', async () => {
  const h = harness();
  h.open();
  h.fill();
  const before = structuredClone(h.item);
  await h.click('generate');
  assert.match(h.q('draft').value, /6 calendar days/);
  assert.match(h.q('result').innerHTML, /liability decision/);
  h.edit('draft', h.q('draft').value + '\nResident addition');
  h.edit('reviewed', true);
  await h.submit();
  assert.equal(h.calls.length, 1);
  assert.deepEqual(
    h.calls[0].record,
    model.overlapBillsCase(h.item.overlapBills, before)
  );
  assert.deepEqual(h.item.logs, before.logs);
  assert.equal(h.item.deadline, before.deadline);
  assert.match(h.item.overlapBills.draft, /Resident addition/);
  assert.equal(h.calls[0].metadata.expectedStorageConsent, false);
  assert.match(h.panel.html, /&lt;img&gt;/);
  assert.equal(h.panel.html.includes('Synthetic overlap <img>'), false);
});
test('source identity includes council even with same case and entry IDs; bill issue date never becomes period', async () => {
  const h = harness();
  h.open();
  await h.click('load');
  h.select('bill:southwark:same-case:same-entry');
  h.q('target').value = '1';
  h.q('source-reviewed').checked = true;
  h.q('overwrite').checked = true;
  await h.click('use');
  assert.equal(h.q('1-accountReference').value, 'southwark-REF');
  assert.equal(h.q('1-periodFrom').value, '');
  assert.equal(h.q('1-address').value, '');
  assert.equal(h.q('1-reviewed').checked, false);
  assert.equal(h.q('0-accountReference').value, '');
});
test('moving source requires association and replacement; dates stay distinct and query is preserved', async () => {
  const h = harness();
  h.open();
  await h.click('load');
  h.select('move:synthetic-move');
  h.q('0-address').value = 'Typed other property';
  h.q('source-reviewed').checked = true;
  await h.click('use');
  assert.match(h.q('error').textContent, /typed property differs/);
  assert.equal(h.q('0-accountReference').value, '');
  h.q('overwrite').checked = true;
  h.q('draft').value = 'Keep query';
  await h.click('use');
  assert.equal(h.q('0-address').value, 'Old synthetic property');
  assert.equal(h.q('1-councilId').value, 'southwark');
  assert.equal(h.q('moveOutDate').value, '2026-11-01');
  assert.equal(h.q('oldTenancyEndDate').value, '2026-11-15');
  assert.equal(h.q('draft').value, 'Keep query');
  assert.equal(h.q('0-periodFrom').value, '');
});
test('delayed source recheck rejects source change, revoked permission, edited fields and identity switch', async () => {
  for (const scenario of [
    'source',
    'permission',
    'edit',
    'identity',
    'council',
    'epoch'
  ]) {
    let count = 0;
    const pending = delay();
    const h = harness({
      fetchSources: async (a, s) => (++count === 1 ? s : pending.promise)
    });
    h.open();
    await h.click('load');
    h.select('move:synthetic-move');
    h.q('source-reviewed').checked = true;
    const work = h.click('use');
    const originalPanel = h.panel;
    const result = structuredClone(h.sources);
    if (scenario === 'source')
      result.moves[0].details.oldAddress = 'Changed source';
    if (scenario === 'permission') h.q('source-reviewed').checked = false;
    if (scenario === 'edit') h.edit('draft', 'New typing');
    if (scenario === 'identity') h.setScope('b'.repeat(64));
    if (scenario === 'council') h.setCouncil('southwark');
    if (scenario === 'epoch') h.nextEpoch();
    pending.resolve(result);
    await work;
    if (originalPanel.cleared)
      assert.equal(['identity', 'council', 'epoch'].includes(scenario), true);
    else {
      assert.equal(h.q('0-address').value, '');
      if (scenario === 'edit') assert.equal(h.q('draft').value, 'New typing');
    }
  }
});
test('failed save retains edited draft and original expected case, retry succeeds; changed case prevents copy/save', async () => {
  let success = false;
  const h = harness({save: async () => success});
  h.open();
  h.fill();
  await h.click('generate');
  h.q('reviewed').checked = true;
  const draft = h.q('draft').value;
  await h.submit();
  assert.equal(h.q('draft').value, draft);
  assert.equal(h.item.overlapBills, undefined);
  success = true;
  await h.submit();
  assert.deepEqual(
    h.calls[1].metadata.originalCase,
    h.calls[0].metadata.originalCase
  );
  h.changeCase();
  await h.click('copy');
  await h.submit();
  assert.equal(h.copies.length, 0);
  assert.equal(h.calls.length, 2);
});
test('late save response cannot restore a closed or changed-identity panel; review withdrawal is honored', async () => {
  const p = delay(),
    h = harness({save: () => p.promise});
  h.open();
  h.fill();
  await h.click('generate');
  h.q('reviewed').checked = true;
  const work = h.submit();
  const panel = h.panel;
  h.setScope('b'.repeat(64));
  h.flow.clear();
  p.resolve(true);
  await work;
  assert.equal(panel.cleared, true);
  const next = harness();
  next.open();
  next.fill();
  await next.click('generate');
  next.q('reviewed').checked = false;
  await next.submit();
  assert.equal(next.item.overlapBills.reviewed, false);
});

test('source conflicts never mix same-address wrong council, account or year without explicit replacement', async () => {
  for (const conflict of ['council', 'reference', 'year']) {
    const h = harness();
    h.open();
    await h.click('load');
    h.select(
      conflict === 'year'
        ? 'bill:newham:same-case:same-entry'
        : 'move:synthetic-move'
    );
    h.q('0-address').value = 'Old synthetic property';
    if (conflict === 'council') h.q('0-councilId').value = 'southwark';
    if (conflict === 'reference')
      h.q('0-accountReference').value = 'OTHER-ACCOUNT';
    if (conflict === 'year') h.q('0-taxYear').value = '2025/2026';
    h.q('source-reviewed').checked = true;
    await h.click('use');
    assert.match(h.q('error').textContent, /differs/);
    assert.equal(h.q('moveOutDate').value, '');
    if (conflict !== 'reference')
      assert.equal(h.q('0-accountReference').value, '');
    h.q('overwrite').checked = true;
    await h.click('use');
    assert.equal(
      h.q('0-accountReference').value,
      conflict === 'year' ? 'newham-REF' : 'OLD'
    );
    assert.equal(h.q('0-councilId').value, 'newham');
  }
});
