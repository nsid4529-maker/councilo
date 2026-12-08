import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {escapeHTML} from '../dist/model.js';
import {caseProofCandidates, caseProofReferences, caseProofMatches} from '../dist/case-proof.js';
import {receiptDocument} from './helpers/payment-receipt-fixtures.js';
import {documentSummary} from '../dist/documents-model.js';
import {
  paymentPackComparisons,
  paymentPackCandidates,
  paymentPackRecordMatches,
  buildPaymentEvidencePack,
} from '../dist/payment-evidence-pack.js';
import {packFixture} from './helpers/payment-pack-fixtures.js';
const source = stripImports(
  fs.readFileSync(new URL('../dist/case-proof-ui.js', import.meta.url), 'utf8'),
).replace('export function initCaseProof', 'function initCaseProof');
function harness(pack = false, {legacy = false} = {}) {
  const fixture = pack ? packFixture('newham', {legacy}) : null;
  let payments = fixture?.payments || [];
  const record = fixture?.records[0] || {
    ...receiptDocument(),
    reviewedAt: '2026-12-05T10:00:00.000Z',
    createdAt: '2026-12-05T10:00:00.000Z',
  };
  let scope = 'synthetic-a',
    epoch = 1,
    councilId = 'newham',
    item = fixture?.item || {
      id: 'synthetic-case',
      title: '<img src=x onerror=bad()>',
      notes: 'Reviewed document: ' + record.id,
      logs: [],
    },
    panel;
  const downloads = [],
    requests = [],
    blobs = [],
    revoked = [];
  let invalidated = 0,
    archive = 0;
  const node = (tag) => ({
    tag,
    children: [],
    events: {},
    style: {},
    isConnected: true,
    textContent: '',
    checked: false,
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren() {
      this.children = [];
      this.innerHTML = '';
    },
    addEventListener(name, fn) {
      this.events[name] = fn;
    },
    click() {
      if (this.tag === 'a') downloads.push({href: this.href, name: this.download});
    },
  });
  let response = (path) => ({
    ok: true,
    status: 200,
    headers: {get: () => 'application/json'},
    json: async () =>
      path.includes('?')
        ? {identityScope: scope, record: structuredClone(record)}
        : {identityScope: scope, documents: [{...documentSummary(record), status: 'ready'}]},
  });
  const runtime = vm.createContext({
    structuredClone,
    escape: escapeHTML,
    caseProofCandidates,
    caseProofReferences,
    caseProofMatches,
    paymentPackComparisons,
    paymentPackCandidates,
    paymentPackRecordMatches,
    buildPaymentEvidencePack,
    Blob,
    URL: {
      createObjectURL: (blob) => {
        blobs.push(blob);
        return 'blob:synthetic-pack';
      },
      revokeObjectURL: (url) => revoked.push(url),
    },
    setTimeout: (fn) => fn(),
    fetch: async (path) => {
      requests.push(path);
      return response(path);
    },
    document: {querySelector: () => panel, createElement: node},
  });
  vm.runInContext(source + '\nglobalThis.init=initCaseProof;', runtime);
  const flow = runtime.init({
    modal: () => {
      panel = node('div');
      panel.nodes = {};
      panel.querySelector = (id) => panel.nodes[id];
      for (const id of [
        'case-proof-list',
        'case-proof-pages',
        'case-proof-status',
        'case-proof-archive',
      ])
        panel.nodes['#' + id] = node('div');
    },
    council: () => ({id: councilId, name: councilId}),
    getIdentityScope: () => scope,
    getSessionEpoch: () => epoch,
    getCurrentCase: () => item,
    onSessionInvalid: () => invalidated++,
    openArchive: () => archive++,
    getPayments: () => payments,
  });
  return {
    record,
    flow,
    requests,
    downloads,
    blobs,
    revoked,
    payments: () => payments,
    changePayments: () => (payments = []),
    open: () => flow.open(item),
    panel: () => panel,
    list: () => panel.nodes['#case-proof-list'],
    pages: () => panel.nodes['#case-proof-pages'],
    status: () => panel.nodes['#case-proof-status'].textContent,
    setResponse: (f) => (response = f),
    scope: (v) => (scope = v),
    council: (v) => (councilId = v),
    epoch: () => epoch++,
    changeCase: () => (item = {...item, notes: 'changed'}),
    changeStructuredComparison: () => { item.arrangementComparison.entries[0].draft += ' changed'; },
    invalidated: () => invalidated,
    archive: () => archive,
  };
}
const click = (button) => button.events.click();
const descendants = (node, tag) =>
  node.children.flatMap((child) =>
    typeof child === 'object'
      ? [...(child.tag === tag ? [child] : []), ...descendants(child, tag)]
      : [],
  );
test('proof flow lists real case references, previews actual pages, requires consent and rechecks before local download', async () => {
  const h = harness();
  await h.open();
  assert.match(h.panel().innerHTML, /&lt;img/);
  await click(h.list().children[0]);
  assert.equal(descendants(h.pages(), 'img').length, 1);
  const button = descendants(h.pages(), 'button')[0];
  await click(button);
  assert.equal(h.downloads.length, 0);
  descendants(h.pages(), 'input')[0].checked = true;
  await click(button);
  assert.equal(h.downloads.length, 1);
  assert.match(h.downloads[0].href, /^data:image\/png;base64,/);
  assert.equal(h.requests.filter((p) => p.includes('?')).length, 2);
  assert.match(h.status(), /Nothing was sent/);
});
test('missing, deleted, pending or wrong-case evidence does not produce a download', async () => {
  for (const mutate of [
    (r) => (r.pending = true),
    (r) => (r.record.caseId = 'wrong'),
    (r) => (r.record.metadata.accountReference = 'other'),
    (r) => (r.record = null),
  ]) {
    const h = harness();
    await h.open();
    h.setResponse(() => ({
      ok: true,
      status: 200,
      headers: {get: () => 'application/json'},
      json: async () => {
        const result = {identityScope: 'synthetic-a', record: structuredClone(h.record)};
        mutate(result);
        return result;
      },
    }));
    await click(h.list().children[0]);
    assert.equal(descendants(h.pages(), 'img').length, 0);
    assert.equal(h.downloads.length, 0);
  }
  const h = harness();
  await h.open();
  await click(h.list().children[0]);
  descendants(h.pages(), 'input')[0].checked = true;
  h.setResponse(() => ({ok: false, status: 404, headers: {get: () => 'application/json'}}));
  await click(descendants(h.pages(), 'button')[0]);
  assert.equal(h.downloads.length, 0);
  assert.match(h.status(), /unavailable/);
});
test('context and source changes, late responses and auth failures cannot leak proof or download from the stale view', async () => {
  for (const change of [
    (h) => h.scope('synthetic-b'),
    (h) => h.council('southwark'),
    (h) => h.epoch(),
    (h) => h.changeCase(),
    (h) => h.flow.clear(),
  ]) {
    const h = harness();
    await h.open();
    await click(h.list().children[0]);
    descendants(h.pages(), 'input')[0].checked = true;
    const button = descendants(h.pages(), 'button')[0];
    change(h);
    await click(button);
    assert.equal(h.downloads.length, 0);
  }
  const h = harness();
  await h.open();
  let release;
  h.setResponse(() => new Promise((resolve) => (release = resolve)));
  const pending = click(h.list().children[0]);
  h.scope('synthetic-b');
  h.flow.clear();
  release({
    ok: true,
    status: 200,
    headers: {get: () => 'application/json'},
    json: async () => ({identityScope: 'synthetic-a', record: h.record}),
  });
  await pending;
  assert.equal(descendants(h.pages(), 'img').length, 0);
  assert.equal(h.downloads.length, 0);
  const auth = harness();
  auth.setResponse(() => ({ok: false, status: 401}));
  await auth.open();
  assert.equal(auth.invalidated(), 1);
});
const packButton = (h) =>
  h.list().children.find((node) => node.textContent.startsWith('Prepare payment evidence pack'));
async function previewPack(h) {
  await h.open();
  await click(packButton(h));
  descendants(h.pages(), 'input')[0].checked = true;
  await click(descendants(h.pages(), 'button')[0]);
}
test('payment pack previews exact redacted receipts and downloads one printable file only after explicit review', async () => {
  const h = harness(true);
  await previewPack(h);
  assert.equal(descendants(h.pages(), 'img').length, 1);
  const download = descendants(h.pages(), 'button')[0];
  await click(download);
  assert.equal(h.downloads.length, 0);
  descendants(h.pages(), 'input')[0].checked = true;
  await click(download);
  assert.equal(h.downloads.length, 1);
  assert.match(h.downloads[0].name, /payment-evidence-newham\.html$/);
  assert.equal(h.blobs.length, 1);
  const html = await h.blobs[0].text();
  assert.ok(html.includes(h.record.pages[0].png));
  assert.match(html, /Instalment 1/);
  assert.match(h.status(), /Nothing was sent/);
  assert.equal(h.revoked.length, 1);
});
test('pack requires a selection and ignores changed payment, identity, council, case or session contexts', async () => {
  const empty = harness(true);
  await empty.open();
  await click(packButton(empty));
  await click(descendants(empty.pages(), 'button')[0]);
  assert.match(empty.status(), /Choose one to six/);
  assert.equal(empty.downloads.length, 0);
  for (const change of [
    (h) => h.changePayments(),
    (h) => h.scope('synthetic-b'),
    (h) => h.council('southwark'),
    (h) => h.epoch(),
    (h) => h.changeCase(),
    (h) => h.changeStructuredComparison(),
    (h) => h.flow.clear(),
  ]) {
    const h = harness(true);
    await previewPack(h);
    descendants(h.pages(), 'input')[0].checked = true;
    const button = descendants(h.pages(), 'button')[0];
    change(h);
    await click(button);
    assert.equal(h.downloads.length, 0);
  }
});
test('changed or removed pack receipts and switched identity during fetch cannot produce files', async () => {
  for (const response of [
    () => ({ok: false, status: 404, headers: {get: () => 'application/json'}}),
    (record) => ({
      ok: true,
      status: 200,
      headers: {get: () => 'application/json'},
      json: async () => ({identityScope: 'synthetic-a', pending: true, record}),
    }),
    (record) => ({
      ok: true,
      status: 200,
      headers: {get: () => 'application/json'},
      json: async () => ({identityScope: 'synthetic-a', record: {...record, caseId: 'different'}}),
    }),
  ]) {
    const h = harness(true);
    await previewPack(h);
    descendants(h.pages(), 'input')[0].checked = true;
    h.setResponse(() => response(h.record));
    await click(descendants(h.pages(), 'button')[0]);
    assert.equal(h.downloads.length, 0);
  }
  const h = harness(true);
  await previewPack(h);
  descendants(h.pages(), 'input')[0].checked = true;
  let release;
  h.setResponse(() => new Promise((resolve) => (release = resolve)));
  const downloading = click(descendants(h.pages(), 'button')[0]);
  h.scope('synthetic-b');
  h.flow.clear();
  release({
    ok: true,
    status: 200,
    headers: {get: () => 'application/json'},
    json: async () => ({identityScope: 'synthetic-a', record: h.record}),
  });
  await downloading;
  assert.equal(h.downloads.length, 0);
  assert.equal(h.blobs.length, 0);
});
test('detached consent from an earlier pack view cannot download after a different preview opens', async () => {
  const h = harness(true);
  await previewPack(h);
  descendants(h.pages(), 'input')[0].checked = true;
  const old = descendants(h.pages(), 'button')[0];
  await click(packButton(h));
  await click(old);
  assert.equal(h.downloads.length, 0);
});


test('legacy pack route is labelled as an older note and still requires reviewed download consent', async () => {
  const h = harness(true, {legacy: true});
  await h.open();
  assert.match(packButton(h).textContent, /older saved note/);
  await click(packButton(h));
  assert.match(descendants(h.pages(), 'h3')[0].textContent, /older saved comparison/);
  descendants(h.pages(), 'input')[0].checked = true;
  await click(descendants(h.pages(), 'button')[0]);
  await click(descendants(h.pages(), 'button')[0]);
  assert.equal(h.downloads.length, 0);
  descendants(h.pages(), 'input')[0].checked = true;
  await click(descendants(h.pages(), 'button')[0]);
  assert.equal(h.downloads.length, 1);
  assert.match(await h.blobs[0].text(), /Older saved comparison/);
});
