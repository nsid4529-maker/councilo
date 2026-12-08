import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshState} from '../dist/model.js';
import {codeIndex} from './helpers/source-code.js';
const app = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8'),
  docs = fs.readFileSync(
    new URL('../dist/documents-ui.js', import.meta.url),
    'utf8'
  ),
  scope = 'a'.repeat(64);
function harness() {
  let releaseSession,
    changed,
    readCount = 0;
  const listeners = {},
    nodes = new Map(),
    node = key => {
      if (!nodes.has(key))
        nodes.set(key, {
          isConnected: true,
          open: key === '#dialog',
          hidden: false,
          inert: false,
          innerHTML: '',
          classList: {toggle() {}},
          getAttribute() {
            return '';
          }
        });
      return nodes.get(key);
    };
  const input = node('#document-file');
  Object.assign(input, {
    id: 'document-file',
    type: 'file',
    value: '',
    files: [],
    addEventListener: (_name, handler) => {
      changed = handler;
    },
    closest: () => null
  });
  const content = node('[data-document-content]'),
    back = {addEventListener() {}};
  let runtime;
  const dispatchChange = (isTrusted = true) => {
    let stopped = false;
    const event = {
      type: 'change',
      isTrusted,
      target: input,
      preventDefault() {},
      stopImmediatePropagation() {
        stopped = true;
      }
    };
    listeners.change(event);
    if (!stopped) changed(event);
  };
  input.dispatchEvent = () => {
    dispatchChange(false);
    return true;
  };
  runtime = vm.createContext({
    residentAccess: {phase: 'ready', identityScope: scope, entered: true},
    authEpoch: 0,
    authBusy: false,
    initialSavingChosen: true,
    storageBusy: false,
    storageLoading: false,
    privateLocked: false,
    initialised: true,
    quarantinedDialog: false,
    storageConsent: true,
    storageWarning: '',
    state: freshState(false),
    workspaceStore: {identityScope: scope, reset() {}},
    structuredClone,
    AbortSignal,
    Event,
    freshState,
    unsavedForm: false,
    pendingWorkspaceWrite: null,
    window: {
      addEventListener: (kind, fn) => {
        listeners['window-' + kind] = fn;
      }
    },
    $: node,
    document: {
      addEventListener: (kind, fn) => {
        listeners[kind] = fn;
      }
    },
    invalidateHelper() {},
    close() {
      node('#dialog').open = false;
    },
    render() {
      runtime.renderResidentGate();
    },
    snapshot: {load() {}},
    esc: String,
    btn: () => '',
    fetch: () =>
      new Promise(resolve => {
        releaseSession = resolve;
      }),
    clearResidentSession() {
      runtime.residentAccess = {
        phase: 'signed-out',
        identityScope: null,
        entered: false
      };
      input.isConnected = false;
    },
    async loadWorkspace() {
      runtime.privateLocked = false;
      runtime.storageLoading = false;
      node('#dialog').open = true;
      return true;
    }
  });
  vm.runInContext(
    app.slice(
      codeIndex(app, 'function residentReady()'),
      codeIndex(app, 'function workspaceFormSignature()')
    ),
    runtime
  );
  vm.runInContext(
    app.slice(
      codeIndex(app, "window.addEventListener('focus'"),
      codeIndex(app, "document.addEventListener('visibilitychange'")
    ),
    runtime
  );
  Object.assign(runtime, {
    crypto: {randomUUID: () => 'synthetic'},
    escape: String,
    DOCUMENT_MAX_PAGES: 8,
    busy: async (_context, work) => work(),
    readFile: async () => {
      readCount++;
    },
    renderArchive() {}
  });
  vm.runInContext(
    docs.slice(
      codeIndex(docs, 'function renderIntake('),
      codeIndex(docs, 'async function readFile(')
    ),
    runtime
  );
  runtime.renderIntake({
    pages: [],
    panel: {
      querySelector: selector =>
        selector === '[data-document-content]'
          ? content
          : selector === '#document-file'
            ? input
            : back
    }
  });
  runtime.state.council = 'southwark';
  return {
    runtime,
    input,
    node,
    dispatchChange,
    replaceInput: () => {
      input.isConnected = false;
      nodes.set('#document-file', {
        isConnected: true,
        type: 'file',
        files: [],
        value: ''
      });
    },
    readCount: () => readCount,
    focus: () => listeners['window-focus'](),
    release: identityScope =>
      releaseSession({
        ok: true,
        status: 200,
        json: async () => ({authenticated: true, identityScope})
      }),
    fail: () => releaseSession({ok: false, status: 503, json: async () => ({})})
  };
}
test('file chosen during native-picker focus recheck opens locally only after the same resident is reverified', async () => {
  const h = harness(),
    pending = h.focus();
  assert.equal(h.runtime.residentAccess.phase, 'checking');
  h.input.files = [
    {name: 'synthetic-autofill-southwark.png', type: 'image/png', size: 24}
  ];
  h.input.value = 'synthetic-autofill-southwark.png';
  h.dispatchChange();
  assert.equal(
    h.readCount(),
    0,
    'no file processing while identity is unverified'
  );
  h.release(scope);
  await pending;
  await Promise.resolve();
  assert.equal(h.runtime.residentAccess.phase, 'ready');
  assert.equal(
    h.readCount(),
    1,
    'the explicit selection must not be silently dropped'
  );
  assert.equal(h.input.value, '');
});

function select(h) {
  h.input.files = [
    {name: 'synthetic-selected.png', type: 'image/png', size: 24}
  ];
  h.input.value = 'synthetic-selected.png';
  h.dispatchChange();
}
test('changed resident and failed verification never process a retained file', async () => {
  for (const mode of ['changed', 'failed']) {
    const h = harness(),
      pending = h.focus();
    select(h);
    if (mode === 'changed') h.release('b'.repeat(64));
    else h.fail();
    await pending;
    await Promise.resolve();
    assert.equal(h.readCount(), 0);
    assert.notEqual(h.runtime.residentAccess.phase, 'ready');
  }
});
test('cancelled or replaced native selection cannot replay the older File', async () => {
  for (const mode of ['cancel', 'replace']) {
    const h = harness(),
      pending = h.focus();
    select(h);
    h.input.files =
      mode === 'cancel'
        ? []
        : [{name: 'synthetic-replacement.png', type: 'image/png', size: 30}];
    h.input.value = mode === 'cancel' ? '' : 'synthetic-replacement.png';
    h.release(scope);
    await pending;
    await Promise.resolve();
    assert.equal(h.readCount(), 0);
    if (mode === 'replace')
      assert.equal(h.input.value, 'synthetic-replacement.png');
  }
});
test('different council, replaced input and sign-out while checking refuse old file replay', async () => {
  for (const mode of ['council', 'node', 'signout']) {
    const h = harness(),
      pending = h.focus();
    select(h);
    if (mode === 'council') h.runtime.state.council = 'newham';
    else if (mode === 'node') h.replaceInput();
    else h.runtime.signOutLocally();
    h.release(scope);
    await pending;
    await Promise.resolve();
    assert.equal(h.readCount(), 0);
  }
});
test('untrusted gated change is not remembered or replayed', async () => {
  const h = harness(),
    pending = h.focus();
  h.input.files = [{name: 'synthetic.png', type: 'image/png', size: 20}];
  h.input.value = 'synthetic.png';
  h.dispatchChange(false);
  h.release(scope);
  await pending;
  assert.equal(h.readCount(), 0);
});
test('opposite event order keeps the active local file read busy and does not quarantine or duplicate it', async () => {
  const h = harness();
  let finish,
    reads = 0;
  h.runtime.current = context => {
    context.panel.querySelectorAll = () => [];
    return true;
  };
  h.runtime.setBusy = value => {
    h.runtime.storageBusy = value;
    h.runtime.render();
  };
  h.runtime.error = (_context, message) => assert.fail(message);
  h.runtime.readFile = async () => {
    reads++;
    await new Promise(resolve => {
      finish = resolve;
    });
  };
  vm.runInContext(
    'let busyOwner=null;' +
      docs.slice(
        codeIndex(docs, 'async function busy('),
        codeIndex(docs, 'function open(')
      ),
    h.runtime
  );
  select(h);
  assert.equal(reads, 1);
  assert.equal(h.runtime.storageBusy, true);
  assert.equal(h.input.value, '');
  await h.focus();
  assert.equal(h.runtime.residentAccess.phase, 'ready');
  assert.equal(h.runtime.authBusy, false);
  assert.equal(h.node('#dialog').open, true);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.runtime.storageBusy, false);
  assert.equal(reads, 1);
  const later = h.focus();
  assert.equal(h.runtime.residentAccess.phase, 'checking');
  h.release(scope);
  await later;
  assert.equal(h.runtime.residentAccess.phase, 'ready');
  assert.equal(reads, 1);
});
