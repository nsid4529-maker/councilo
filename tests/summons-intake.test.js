import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import * as model from '../dist/documents-model.js';
import {escapeHTML} from '../dist/model.js';
import {handleDocuments} from '../worker/documents.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {codeIndex} from './helpers/source-code.js';
const user = 'synthetic-summons',
  scope = createHash('sha256').update(user).digest('hex');
const page = {
  png: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC',
  width: 1,
  height: 1,
  reviewed: true
};
const metadata = () => ({
  documentType: 'summons',
  accountReference: 'SYNTHETIC',
  taxYear: '2026/2027',
  noticeDate: '2026-12-01',
  deadline: '2026-12-12',
  hearingDate: '2026-12-15',
  totalPence: 50000
});
const doc = () => ({
  id: crypto.randomUUID(),
  council: 'newham',
  metadata: metadata(),
  caseId: '',
  sourceKind: 'image',
  redactionConfirmed: true,
  pages: [page]
});
async function api(env, method, body, id = '') {
  const response = await handleDocuments(
    new Request(
      'https://borough.test/api/documents' + (id ? '?id=' + id : ''),
      {
        method,
        headers: {
          'content-type': 'application/json',
          origin: 'https://borough.test',
          'oai-authenticated-user-id': user
        },
        ...(body ? {body: JSON.stringify(body)} : {})
      }
    ),
    env
  );
  return {status: response.status, ...(await response.json())};
}
test('legacy metadata and summons unknown/zero costs are valid, with no total arithmetic', () => {
  const before = metadata();
  assert(model.validDocumentMetadata(before));
  for (const printedCostsPence of [null, 0, 6500, 1000000000]) {
    const value = {...before, printedCostsPence};
    assert(model.validDocumentMetadata(value));
    assert.equal(value.totalPence, 50000);
  }
  for (const cost of [
    -1,
    1.5,
    '6500',
    true,
    [],
    {},
    1000000001,
    Number.MAX_SAFE_INTEGER + 1
  ])
    assert.equal(
      model.validDocumentMetadata({...before, printedCostsPence: cost}),
      false
    );
  for (const type of model.DOCUMENT_TYPES.filter(t => t !== 'summons'))
    assert.equal(
      model.validDocumentMetadata({
        ...before,
        documentType: type,
        printedCostsPence: null
      }),
      false
    );
  assert.equal(
    model.validDocumentMetadata({
      ...before,
      printedCostsPence: 0,
      guessedFee: 1
    }),
    false
  );
});
test('encrypted worker roundtrip preserves separate printed costs, zero and unknown, while legacy absence stays absent', async () => {
  const env = syntheticEnvironment();
  for (const cost of [undefined, null, 0, 6500]) {
    const document = doc();
    if (cost !== undefined) document.metadata.printedCostsPence = cost;
    const index = await api(env, 'GET'),
      saved = await api(env, 'POST', {
        document,
        identityScope: scope,
        revision: index.revision,
        storageConsent: true
      });
    assert.equal(saved.status, 201);
    const read = await api(env, 'GET', undefined, document.id);
    assert.equal(read.status, 200);
    assert.deepEqual(read.record.metadata, document.metadata);
    assert.equal(read.record.metadata.totalPence, 50000);
    assert.equal(
      Object.hasOwn(read.record.metadata, 'printedCostsPence'),
      cost !== undefined
    );
  }
  assert(
    ![...env.VAULT_BUCKET.objects.values()].some(x =>
      x.value.includes('SYNTHETIC')
    )
  );
});
test('worker rejects malformed or wrong-type costs before storage and never rewrites saved evidence', async () => {
  const env = syntheticEnvironment(),
    document = doc();
  document.metadata.printedCostsPence = 6500;
  const saved = await api(env, 'POST', {
    document,
    identityScope: scope,
    revision: null,
    storageConsent: true
  });
  assert.equal(saved.status, 201);
  const baseline = [...env.VAULT_BUCKET.objects.entries()].map(([k, v]) => [
    k,
    v.value
  ]);
  for (const [type, cost] of [
    ['summons', -1],
    ['summons', '6500'],
    ['bill', 6500],
    ['other', null]
  ]) {
    const changed = doc();
    changed.metadata = {
      ...changed.metadata,
      documentType: type,
      printedCostsPence: cost
    };
    assert.equal(
      (
        await api(env, 'POST', {
          document: changed,
          identityScope: scope,
          revision: saved.revision,
          storageConsent: true
        })
      ).status,
      400
    );
  }
  const altered = structuredClone(document);
  altered.metadata.printedCostsPence = 9900;
  assert.equal(
    (
      await api(env, 'POST', {
        document: altered,
        identityScope: scope,
        revision: saved.revision,
        storageConsent: true
      })
    ).status,
    409
  );
  assert.deepEqual(
    [...env.VAULT_BUCKET.objects.entries()].map(([k, v]) => [k, v.value]),
    baseline
  );
});
const source = fs.readFileSync(
  new URL('../dist/documents-ui.js', import.meta.url),
  'utf8'
);
function harness() {
  const nodes = new Map(),
    writes = [],
    errors = [],
    handoffs = [];
  let pending = Promise.resolve(),
    live = true;
  const node = () => ({
    querySelector: selector => get(selector),
    value: '',
    checked: false,
    disabled: false,
    required: false,
    hidden: false,
    textContent: '',
    innerHTML: '',
    events: {},
    addEventListener(k, fn) {
      this.events[k] = fn;
    },
    insertAdjacentHTML(_position, html) {
      this.innerHTML += html;
    },
    replaceChildren() {
      this.innerHTML = '';
    }
  });
  const get = key => {
    if (!nodes.has(key)) nodes.set(key, node());
    return nodes.get(key);
  };
  const elements = Object.fromEntries(
    [
      'documentType',
      'accountReference',
      'taxYear',
      'noticeDate',
      'deadline',
      'hearingDate',
      'total',
      'printedCosts',
      'costsReviewed',
      'factsReviewed',
      'storageConsent',
      'caseId'
    ].map(k => [k, node()])
  );
  const form = {...node(), elements, reportValidity: () => true};
  nodes.set('#document-form', form);
  const metadataNode = {...node(), querySelector: get};
  nodes.set('#document-metadata', metadataNode);
  const context = {
    id: crypto.randomUUID(),
    council: {id: 'newham'},
    identityScope: scope,
    indexRevision: null,
    pages: [{...page}],
    sourceKind: 'image',
    panel: {querySelector: get, querySelectorAll: () => []}
  };
  const runtime = vm.createContext({
    ...model,
    escape: escapeHTML,
    document: {},
    getCases: () => [],
    current: () => live,
    FormData: class {
      constructor(f) {
        this.values = new Map(
          Object.entries(f.elements)
            .filter(([, v]) => !v.disabled)
            .map(([k, v]) => [
              k,
              ['factsReviewed', 'storageConsent', 'costsReviewed'].includes(k)
                ? v.checked
                  ? 'on'
                  : null
                : v.value
            ])
        );
      }
      get(k) {
        return this.values.get(k);
      }
    },
    captureReviewedPages: () => [{...page}],
    busy: (_c, fn) => {
      pending = Promise.resolve()
        .then(() => {
          if (!live) return;
          return fn();
        })
        .catch(e => errors.push(e.message));
      return pending;
    },
    request: async (_c, path, opts) => {
      if (path.endsWith('/suggest'))
        return {
          reviewRequired: true,
          proposals: {
            ...metadata(),
            totalPence: 50000,
            printedCostsPence: 99999
          },
          confidence: {}
        };
      const payload = JSON.parse(opts.body);
      writes.push(payload);
      return {revision: 'saved', documents: [], document: payload.document};
    },
    onSaveCase: () => {},
    wireDocumentTasks: (_c, record) => handoffs.push(record),
    wireBillSchedule: () => {},
    wireBillFacts: () => {},
    renderArchive: () => {},
    error: (_c, msg) => {
      if (msg) errors.push(msg);
    },
    viewDocument: () => {}
  });
  vm.runInContext(
    source.slice(
      codeIndex(source, 'const documentFieldLabels'),
      codeIndex(source, 'export function initDocuments')
    ),
    runtime
  );
  vm.runInContext(
    source.slice(
      codeIndex(source, ' function renderMetadata('),
      codeIndex(source, ' async function viewDocument(')
    ),
    runtime
  );
  vm.runInContext(
    source.slice(
      codeIndex(source, ' function clearSuggestions('),
      codeIndex(source, ' function captureReviewedPages(')
    ),
    runtime
  );
  runtime.renderMetadata(context);
  return {
    context,
    form,
    get,
    writes,
    errors,
    handoffs,
    tasks(record) {
      const start = codeIndex(source, ' function wireDocumentTasks(');
      vm.runInContext(
        source.slice(
          start,
          source.indexOf('  return {open, openDocument:', start)
        ),
        runtime
      );
      runtime.wireDocumentTasks(context, record);
      return get('[data-document-content]').innerHTML;
    },
    async view(record) {
      runtime.request = async () => ({
        record,
        revision: 'saved',
        indexRevision: 'index'
      });
      vm.runInContext(
        source.slice(
          codeIndex(source, ' async function viewDocument('),
          codeIndex(source, ' function wireBillFacts(')
        ),
        runtime
      );
      await runtime.viewDocument(context, record.id);
      return get('[data-document-content]').innerHTML;
    },
    setLive: v => (live = v),
    setType(type) {
      elements.documentType.value = type;
      elements.documentType.events.change();
    },
    input(name, value) {
      elements[name].value = value;
      form.events.input({target: {name}});
    },
    async submit() {
      form.events.submit({preventDefault() {}});
      await pending;
    },
    async suggest() {
      get('#document-ai-consent').checked = true;
      get('#document-suggest').events.click();
      await pending;
    },
    clearPages() {
      runtime.clearSuggestions(context);
    },
    apply() {
      get('#document-apply-suggestions').events.click();
    }
  };
}
test('actual intake requires separate costs review and hands off the unchanged printed total/cost pair', async () => {
  const h = harness();
  h.setType('summons');
  h.input('total', '500');
  h.input('printedCosts', '65');
  await h.submit();
  assert.equal(h.writes.length, 0);
  assert.match(h.errors.at(-1), /separately printed/);
  h.form.elements.costsReviewed.checked = true;
  await h.submit();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].document.metadata.totalPence, 50000);
  assert.equal(h.writes[0].document.metadata.printedCostsPence, 6500);
  assert.equal(h.handoffs[0].metadata.printedCostsPence, 6500);
});
test('unknown and zero stay distinct; negative costs block save', async () => {
  for (const [input, wanted] of [
    ['', null],
    ['0', 0]
  ]) {
    const h = harness();
    h.setType('summons');
    h.input('printedCosts', input);
    h.form.elements.costsReviewed.checked = true;
    await h.submit();
    assert.equal(h.writes[0].document.metadata.printedCostsPence, wanted);
  }
  const h = harness();
  h.setType('summons');
  h.input('printedCosts', '-1');
  h.form.elements.costsReviewed.checked = true;
  await h.submit();
  assert.equal(h.writes.length, 0);
  assert.match(h.errors.at(-1), /zero or positive/);
});
test('changing type clears costs/review; other documents never carry the optional field', async () => {
  const h = harness();
  h.setType('summons');
  h.input('printedCosts', '65');
  h.form.elements.costsReviewed.checked = true;
  h.setType('bill');
  assert.equal(h.form.elements.printedCosts.value, '');
  assert.equal(h.form.elements.costsReviewed.checked, false);
  assert.equal(h.form.elements.printedCosts.disabled, true);
  await h.submit();
  assert.equal(
    Object.hasOwn(h.writes[0].document.metadata, 'printedCostsPence'),
    false
  );
  const again = harness();
  again.setType('summons');
  again.input('printedCosts', '65');
  again.setType('bill');
  again.setType('summons');
  assert.equal(again.form.elements.printedCosts.value, '');
  assert.equal(again.form.elements.costsReviewed.checked, false);
});
test('page and metadata edits revoke costs review; AI proposals cannot restore or supply printed costs', async () => {
  const h = harness();
  h.setType('summons');
  h.input('printedCosts', '65');
  h.form.elements.costsReviewed.checked = true;
  h.input('accountReference', 'CHANGED');
  assert.equal(h.form.elements.costsReviewed.checked, false);
  h.form.elements.costsReviewed.checked = true;
  h.clearPages();
  assert.equal(h.form.elements.printedCosts.value, '');
  assert.equal(h.form.elements.costsReviewed.checked, false);
  await h.suggest();
  h.apply();
  assert.equal(h.form.elements.printedCosts.value, '');
  assert.equal(h.form.elements.costsReviewed.checked, false);
  const oldApply = h.get('#document-apply-suggestions').events.click;
  h.setLive(false);
  oldApply();
  assert.equal(h.form.elements.printedCosts.value, '');
});

test('saved summons shows separate printed total and costs, including explicit zero and unknown', async () => {
  for (const [cost, shown] of [
    [6500, '£65.00'],
    [0, '£0.00'],
    [null, 'Not recorded']
  ]) {
    const h = harness(),
      record = {...doc(), reviewedAt: '2026-12-05T09:00:00.000Z'};
    record.metadata.printedCostsPence = cost;
    const html = await h.view(record);
    assert.match(html, /£500\.00/);
    assert(
      html.includes('Printed summons costs (separate figure)</dt><dd>' + shown)
    );
    assert.equal(h.handoffs[0].metadata.printedCostsPence, cost);
    assert.equal(h.handoffs[0].metadata.totalPence, 50000);
  }
});

test('case-bound summons offers attachment to its original case, never an unusable new-case action', () => {
  const bound = harness().tasks({...doc(), caseId: 'existing-synthetic-case'});
  assert(bound.includes('data-document-task="attach"'));
  assert(!bound.includes('data-document-task="notice"'));
  const unbound = harness().tasks(doc());
  assert(unbound.includes('data-document-task="notice"'));
  assert(!unbound.includes('data-document-task="attach"'));
});
