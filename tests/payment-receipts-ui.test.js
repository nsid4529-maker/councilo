import test from 'node:test';
import assert from 'node:assert/strict';
import {initPaymentReceipts} from '../dist/payment-receipts-ui.js';
import {paymentWithReceipt} from '../dist/payment-receipts.js';
import {
  receiptPayment,
  reviewedReceipt
} from './helpers/payment-receipt-fixtures.js';
const scope = 'a'.repeat(64);
function fixture({
  documents = async () => [reviewedReceipt()],
  openDocument = async () => ({
    identityScope: scope,
    document: reviewedReceipt()
  }),
  save = async () => true,
  storage = false,
  onAddDocument
} = {}) {
  const oldDocument = globalThis.document;
  let identity = scope,
    councilId = 'newham',
    markup = '',
    closed = 0,
    stored = storage;
  const saves = [],
    messages = [],
    queries = [];
  const node = name => ({
    name,
    value: '',
    checked: false,
    disabled: false,
    readOnly: false,
    textContent: '',
    innerHTML: '',
    listeners: {},
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    },
    replaceChildren() {
      this.innerHTML = '';
    }
  });
  const elements = Object.fromEntries(
    [
      'documentId',
      'accountReference',
      'reviewed',
      'storageConsent',
      'confirmUnlink'
    ].map(name => [name, node(name)])
  );
  const nodes = Object.fromEntries(
    [
      'load',
      'view',
      'preview',
      'availability',
      'source',
      'unlink',
      'error',
      'add'
    ].map(name => ['#payment-receipt-' + name, node(name)])
  );
  const form = {
    elements,
    listeners: {},
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    }
  };
  const panel = {
    isConnected: true,
    replaceChildren() {
      this.isConnected = false;
    },
    querySelector(selector) {
      return selector === '#payment-receipt-form' ? form : nodes[selector];
    },
    querySelectorAll() {
      return [...Object.values(elements), ...Object.values(nodes)];
    }
  };
  globalThis.document = {querySelector: () => panel};
  const flow = initPaymentReceipts({
    modal(_title, html) {
      markup = html;
      panel.isConnected = true;
      elements.storageConsent.checked = stored;
      elements.storageConsent.disabled = stored;
      elements.accountReference.value =
        html.match(/name="accountReference"[^>]*value="([^"]*)"/)?.[1] || '';
    },
    close() {
      closed++;
    },
    toast: message => messages.push(message),
    council: () => ({id: councilId, name: councilId}),
    getIdentityScope: () => identity,
    hasStorageConsent: () => stored,
    getDocuments: async metadata => {
      queries.push(metadata);
      return {identityScope: scope, documents: await documents()};
    },
    onOpenDocument: openDocument,
    onAddDocument,
    onSave: async (...args) => {
      saves.push(structuredClone(args));
      const saved = await save(...args);
      if (saved) stored = args[1].storageConsent;
      return saved;
    }
  });
  return {
    flow,
    elements,
    nodes,
    saves,
    messages,
    queries,
    panel,
    markup: () => markup,
    closed: () => closed,
    setScope: value => (identity = value),
    setStorage: value => (stored = value),
    setCouncil: value => (councilId = value),
    load: () => nodes['#payment-receipt-load'].listeners.click(),
    view: () => nodes['#payment-receipt-view'].listeners.click(),
    add: () => nodes['#payment-receipt-add'].listeners.click(),
    unlink: () => nodes['#payment-receipt-unlink'].listeners.click(),
    submit: () => form.listeners.submit({preventDefault() {}}),
    choose(id = reviewedReceipt().id) {
      elements.documentId.value = id;
      form.listeners.change({target: elements.documentId});
    },
    input() {
      form.listeners.input({target: elements.accountReference});
    },
    restore() {
      globalThis.document = oldDocument;
    }
  };
}
async function prepare(h) {
  h.flow.open(receiptPayment());
  await h.load();
  h.choose();
  await h.view();
  h.elements.reviewed.checked = true;
}
test('visible source reference is reused after actual inline review and explicit association; payment data stays unchanged', async () => {
  const h = fixture();
  try {
    await prepare(h);
    assert.equal(h.elements.accountReference.value, 'SYNTHETIC-ACCOUNT');
    assert.equal(h.elements.accountReference.readOnly, true);
    assert.match(
      h.nodes['#payment-receipt-preview'].innerHTML,
      /data:image\/png;base64/
    );
    await h.submit();
    assert.equal(h.saves.length, 1);
    const [payment, metadata] = h.saves[0];
    assert.equal(payment.paid, false);
    assert.equal(payment.amount, 12000);
    assert.equal(payment.note, receiptPayment().note);
    assert.deepEqual(metadata.originalPayment, receiptPayment());
    assert.equal(metadata.storageConsent, false);
    assert.equal(h.queries.length, 2);
    assert.match(h.messages[0], /tab only/);
  } finally {
    h.restore();
  }
});
test('missing account/year requires manual account and actual-copy association, never an inferred payment', async () => {
  const doc = reviewedReceipt();
  doc.metadata.accountReference = '';
  doc.metadata.taxYear = '';
  const h = fixture({
    documents: async () => [doc],
    openDocument: async () => ({identityScope: scope, document: doc})
  });
  try {
    h.flow.open(receiptPayment());
    await h.load();
    h.choose();
    assert.equal(h.elements.accountReference.readOnly, false);
    assert.match(
      h.nodes['#payment-receipt-source'].textContent,
      /not recorded/
    );
    h.elements.accountReference.value = 'RESIDENT-CHECKED';
    h.elements.reviewed.checked = true;
    await h.submit();
    assert.equal(h.saves.length, 0);
    await h.view();
    h.elements.reviewed.checked = true;
    h.input();
    assert.equal(h.elements.reviewed.checked, false);
    h.elements.reviewed.checked = true;
    await h.submit();
    assert.equal(h.saves[0][0].receipt.accountReference, 'RESIDENT-CHECKED');
    assert.equal(h.saves[0][0].paid, false);
  } finally {
    h.restore();
  }
});
test('known wrong year/account, stale document and guessed IDs fail with no save and keep the local record', async () => {
  for (const mode of ['year', 'account', 'deleted', 'guess']) {
    let reads = 0;
    const doc = reviewedReceipt();
    if (mode === 'year') doc.metadata.taxYear = '2025/2026';
    const h = fixture({
      documents: async () => (mode === 'deleted' && ++reads > 1 ? [] : [doc]),
      openDocument: async () => ({identityScope: scope, document: doc})
    });
    try {
      await prepare(h);
      if (mode === 'account') h.elements.accountReference.value = 'OTHER';
      if (mode === 'guess') h.elements.documentId.value = 'unknown';
      await h.submit();
      assert.equal(h.saves.length, 0, mode);
      assert.equal(h.closed(), 0);
      assert(h.nodes['#payment-receipt-error'].textContent);
    } finally {
      h.restore();
    }
  }
});
test('deleted historical reference stays visible and explicit unlink never deletes payment or archive', async () => {
  const original = paymentWithReceipt(
      receiptPayment(),
      reviewedReceipt(),
      'SYNTHETIC-ACCOUNT'
    ),
    h = fixture({documents: async () => []});
  try {
    h.flow.open(original);
    assert.match(h.markup(), /Availability has not been checked/);
    await h.load();
    assert.match(
      h.nodes['#payment-receipt-availability'].textContent,
      /not found/
    );
    await h.unlink();
    assert.equal(h.saves.length, 0);
    h.elements.confirmUnlink.checked = true;
    await h.unlink();
    assert.deepEqual(h.saves[0][0], receiptPayment());
    assert.deepEqual(h.saves[0][1].originalPayment, original);
    assert.match(h.messages[0], /archived copy are unchanged/);
  } finally {
    h.restore();
  }
});
test('failed saves retain exact preview, entered association and confirmation for retry', async () => {
  const h = fixture({save: async () => false, storage: true});
  try {
    await prepare(h);
    const preview = h.nodes['#payment-receipt-preview'].innerHTML;
    await h.submit();
    assert.equal(h.closed(), 0);
    assert.equal(h.elements.accountReference.value, 'SYNTHETIC-ACCOUNT');
    assert.equal(h.nodes['#payment-receipt-preview'].innerHTML, preview);
    assert.equal(h.elements.reviewed.checked, true);
    assert.equal(h.elements.reviewed.disabled, false);
    assert.equal(h.elements.storageConsent.disabled, true);
    assert.match(
      h.nodes['#payment-receipt-error'].textContent,
      /not confirmed/
    );
    assert.equal(h.messages.length, 0);
  } finally {
    h.restore();
  }
});
test('tab-only resident can explicitly opt in once; changing the opening choice during archive read stops the handoff', async () => {
  const h = fixture();
  try {
    await prepare(h);
    h.elements.storageConsent.checked = true;
    await h.submit();
    assert.equal(h.saves[0][1].expectedStorageConsent, false);
    assert.equal(h.saves[0][1].storageConsent, true);
    assert.equal(h.closed(), 1);
    assert.match(h.messages[0], /saved securely/);
  } finally {
    h.restore();
  }
  let release;
  const other = fixture({
    storage: true,
    documents: () => new Promise(resolve => (release = resolve))
  });
  try {
    other.flow.open(receiptPayment());
    const pending = other.load();
    other.setStorage(false);
    release([reviewedReceipt()]);
    await pending;
    assert.equal(other.elements.documentId.innerHTML, '');
    assert.equal(other.saves.length, 0);
    assert.equal(other.messages.length, 0);
  } finally {
    other.restore();
  }
});
test('empty archive offers existing receipt import without discarding a typed reference or handing off a stale resident', async () => {
  const handoffs = [],
    h = fixture({
      documents: async () => [],
      onAddDocument: metadata => handoffs.push(metadata)
    });
  try {
    h.flow.open(receiptPayment());
    await h.load();
    assert.equal(h.nodes['#payment-receipt-add'].hidden, false);
    h.elements.accountReference.value = 'Keep this typed reference';
    h.add();
    assert.equal(handoffs.length, 0);
    assert.match(h.nodes['#payment-receipt-error'].textContent, /Keep a copy/);
    h.elements.accountReference.value = '';
    h.add();
    assert.equal(handoffs.length, 1);
    assert.deepEqual(handoffs[0].originalPayment, receiptPayment());
    h.setScope('b'.repeat(64));
    h.add();
    assert.equal(handoffs.length, 1);
  } finally {
    h.restore();
  }
});
test('late archive, full-page and save responses cannot populate a different identity or council', async () => {
  for (const stage of ['list', 'pages', 'save']) {
    let release, started;
    const ready = new Promise(resolve => (started = resolve)),
      deferred = () => {
        started();
        return new Promise(resolve => (release = resolve));
      };
    const h = fixture({
      documents: stage === 'list' ? deferred : undefined,
      openDocument: stage === 'pages' ? deferred : undefined,
      save: stage === 'save' ? deferred : undefined
    });
    try {
      h.flow.open(receiptPayment());
      let pending;
      if (stage === 'list') pending = h.load();
      else {
        await h.load();
        h.choose();
        if (stage === 'pages') pending = h.view();
        else {
          await h.view();
          h.elements.reviewed.checked = true;
          pending = h.submit();
        }
      }
      await ready;
      h.setScope('b'.repeat(64));
      h.setCouncil('southwark');
      release(
        stage === 'list'
          ? [reviewedReceipt()]
          : stage === 'pages'
            ? {identityScope: scope, document: reviewedReceipt()}
            : true
      );
      await pending;
      assert.equal(h.messages.length, 0);
      assert.equal(h.closed(), 0);
      if (stage !== 'save')
        assert.equal(h.nodes['#payment-receipt-preview'].innerHTML, '');
    } finally {
      h.restore();
    }
  }
});
