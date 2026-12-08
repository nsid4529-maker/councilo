import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshState, isValidState} from '../dist/model.js';
import {codeIndex} from './helpers/source-code.js';

const source = fs.readFileSync(
  new URL('../dist/app.js', import.meta.url),
  'utf8'
);
function harness(save) {
  const nodes = new Map(),
    node = selector => {
      if (!nodes.has(selector))
        nodes.set(selector, {
          hidden: false,
          inert: false,
          innerHTML: '',
          classList: {toggle() {}}
        });
      return nodes.get(selector);
    };
  const calls = [],
    state = freshState(false);
  state.accounts.newham.cases.push({
    id: 'synthetic-navigation',
    type: 'general',
    title: 'Synthetic saved case',
    status: 'Needs you',
    due: '',
    urgent: false,
    notes: 'Synthetic navigation regression',
    logs: []
  });
  const runtime = vm.createContext({
    state,
    storageConsent: true,
    storageBusy: false,
    storageLoading: false,
    privateLocked: false,
    pendingWorkspaceWrite: null,
    storageWarning: '',
    residentAccess: {phase: 'ready', entered: true},
    structuredClone,
    isValidState,
    $: node,
    toast: message => calls.push(message),
    esc: String,
    btn: () => '',
    workspaceStore: {
      async save(candidate, options) {
        calls.push({candidate, options});
        return save ? save(candidate, options) : {storageConsent: true};
      }
    },
    render() {
      runtime.renderResidentGate();
    }
  });
  vm.runInContext(
    source.slice(
      codeIndex(source, 'function renderResidentGate()'),
      codeIndex(source, '// Capture before feature handlers:')
    ),
    runtime
  );
  vm.runInContext(
    source.slice(
      codeIndex(source, 'async function save('),
      codeIndex(source, 'function modal(')
    ),
    runtime
  );
  return {runtime, node, calls};
}
const assertUsable = h => {
  for (const selector of ['.topbar', '.sidebar']) {
    assert.equal(h.node(selector).hidden, false, selector + ' remains visible');
    assert.equal(
      h.node(selector).inert,
      false,
      selector + ' remains keyboard/accessibility usable'
    );
  }
  assert.equal(h.runtime.storageBusy, false);
};
test('actual ordinary case save leaves topbar and sidebar usable after completion without a reload', async () => {
  const h = harness();
  assert.equal(await h.runtime.save(), true);
  assertUsable(h);
  assert.equal(h.calls.filter(c => typeof c === 'object').length, 1);
  assert.equal(
    h.calls[0].candidate.accounts.newham.cases[0].id,
    'synthetic-navigation'
  );
});
test('failed ordinary save releases navigation while retaining the error and unsaved case', async () => {
  const h = harness(async () => {
      throw new Error('Synthetic temporary failure');
    }),
    original = h.runtime.state;
  assert.equal(await h.runtime.save(), false);
  assertUsable(h);
  assert.strictEqual(h.runtime.state, original);
  assert.match(h.runtime.storageWarning, /Synthetic temporary failure/);
});
test('save completion cannot unlock a session that became private-locked or signed out while awaiting storage', async () => {
  for (const phase of ['locked', 'signed-out']) {
    let reject;
    const h = harness(
      () =>
        new Promise((_, fail) => {
          reject = fail;
        })
    );
    const pending = h.runtime.save();
    assert.equal(h.runtime.storageBusy, true);
    h.runtime.render();
    assert.equal(h.node('.sidebar').inert, true);
    if (phase === 'locked') h.runtime.privateLocked = true;
    else h.runtime.residentAccess.phase = 'signed-out';
    reject(
      Object.assign(new Error('Synthetic identity change'), {status: 401})
    );
    assert.equal(await pending, false);
    assert.equal(h.runtime.storageBusy, false);
    assert.equal(h.node('.topbar').inert, true);
    assert.equal(h.node('.sidebar').inert, true);
    assert.equal(h.node('.sidebar').hidden, phase === 'signed-out');
  }
});
test('tab-only save does not request storage consent or make a network write', async () => {
  const h = harness();
  h.runtime.storageConsent = false;
  assert.equal(await h.runtime.save(), true);
  assertUsable(h);
  assert.equal(h.calls.length, 0);
  assert.equal(h.runtime.storageConsent, false);
});
