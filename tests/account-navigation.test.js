import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshState} from '../dist/model.js';

const source = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const navigation = source.slice(source.indexOf('const close = () =>'), source.indexOf('// A queued close event'));
function harness(hash = '#overview') {
  const dialog = {open: false, close() {this.open = false;}}, listeners = {}, calls = [], entries = [{hash, state: null}];
  let position = 0, confirmation = false;
  const pending = [], state = freshState(false);
  state.accounts.newham.cases.push({id: 'synthetic-case', notes: 'Private synthetic note'});
  const window = {location: {hash}, confirm() {calls.push('confirm'); return confirmation;},
    addEventListener(name, fn) {listeners[name] = fn;}, history: {
      pushState(value, title, hash) {entries.splice(++position); entries.push({hash, state: value}); window.location.hash = hash;},
      replaceState(value, title, hash) {entries[position] = {hash, state: value}; window.location.hash = hash;},
      go(delta) {
        const next = position + delta;
        if (next < 0 || next >= entries.length) return;
        position = next; window.location.hash = entries[position].hash;
        pending.push(() => listeners.popstate({state: entries[position].state}));
      }
    }};
  const context = vm.createContext({window, crypto: {randomUUID: () => 'navigation-id'}, state,
    view: 'overview', unsavedForm: false, privateLocked: false, storageLoading: false, storageBusy: false,
    authEpoch: 1, quarantinedDialog: false, formDrafts: {async flushCurrent() {return true;}}, workspaceFormSignature: () => 'unchanged',
    residentReady: () => !context.privateLocked, $: key => key === '#dialog' ? dialog : {focus() {}},
    render() {calls.push('render');}, openCase(id) {dialog.open = true; calls.push({opened: id});},
    toast(message) {calls.push(message);}});
  vm.runInContext(navigation, context);
  return {context, window, dialog, calls, entries, pending,
    confirm(value) {confirmation = value;},
    async flush() {while (pending.length) await pending.shift()();}};
}

test('account tabs and case URLs restore through native Back, Forward and initial reload', async () => {
  const h = harness();
  h.context.writeAccountRoute({view: 'cases'});
  h.context.writeAccountRoute({view: 'cases', councilId: 'newham', caseId: 'synthetic-case'});
  h.context.restoreAccountRoute();
  assert.equal(h.dialog.open, true);
  h.window.history.go(-1); await h.flush();
  assert.equal(h.context.view, 'cases'); assert.equal(h.dialog.open, false);
  h.window.history.go(-1); await h.flush();
  assert.equal(h.context.view, 'overview');
  h.window.history.go(2); await h.flush();
  assert.equal(h.dialog.open, true);
  const reloaded = harness(h.window.location.hash);
  reloaded.context.restoreAccountRoute();
  assert.deepEqual(reloaded.calls.find(value => value?.opened), {opened: 'synthetic-case'});
  assert(!JSON.stringify(h.entries).includes('Private synthetic note'));
  for (const entry of h.entries) assert.deepEqual(Object.keys(entry.state).sort(), ['boroughAccount', 'index']);
});

test('cancelled browser Back keeps the dirty dialog and restores history without another prompt', async () => {
  const h = harness();
  h.context.writeAccountRoute({view: 'cases'});
  h.context.writeAccountRoute({view: 'cases', councilId: 'newham', caseId: 'synthetic-case'});
  h.dialog.open = true; h.context.unsavedForm = true;
  h.window.history.go(-1); await h.flush();
  assert.equal(h.dialog.open, true); assert.equal(h.context.unsavedForm, true);
  assert.equal(h.window.location.hash, '#cases/newham/synthetic-case');
  assert.equal(h.calls.filter(value => value === 'confirm').length, 1);
  h.confirm(true); h.window.history.go(-1); await h.flush();
  assert.equal(h.dialog.open, false); assert.equal(h.context.unsavedForm, false);
  assert.equal(h.context.view, 'cases');
});

test('Back during an identity recheck does not schedule disposal of the hidden dirty dialog', async () => {
  const h = harness();
  h.context.writeAccountRoute({view: 'cases'});
  h.context.writeAccountRoute({view: 'cases', councilId: 'newham', caseId: 'synthetic-case'});
  h.context.unsavedForm = true; h.context.privateLocked = true;
  h.window.history.go(-1); await h.flush();
  assert.equal(h.window.location.hash, '#cases/newham/synthetic-case');
  assert.equal(h.context.unsavedForm, true);
  assert.equal(h.calls.length, 0);
});

test('Back waits for the current unfinished draft and preserves the form when saving fails', async () => {
  for (const saved of [true, false]) {
    const h = harness();
    h.context.writeAccountRoute({view: 'cases'});
    h.context.writeAccountRoute({view: 'cases', councilId: 'newham', caseId: 'synthetic-case'});
    h.dialog.open = true;
    let resolve;
    h.context.formDrafts.flushCurrent = () => new Promise(done => {resolve = done;});
    h.window.history.go(-1);
    const finished = h.flush();
    assert.equal(h.dialog.open, true, 'Keep the form visible until its unfinished typing is confirmed');
    resolve(saved); await finished;
    assert.equal(h.dialog.open, !saved);
    assert.equal(h.window.location.hash, saved ? '#cases' : '#cases/newham/synthetic-case');
  }
});

test('late draft flush cannot close newer typing or restore an old resident route', async () => {
  for (const change of ['typing', 'identity']) {
    const h = harness();
    h.context.writeAccountRoute({view: 'cases'});
    h.context.writeAccountRoute({view: 'cases', councilId: 'newham', caseId: 'synthetic-case'});
    h.dialog.open = true;
    let resolve;
    h.context.formDrafts.flushCurrent = () => new Promise(done => {resolve = done;});
    h.window.history.go(-1); const finished = h.flush();
    if (change === 'typing') h.context.workspaceFormSignature = () => 'newer typing';
    else {h.context.authEpoch++; h.context.resetAccountRoute(); h.dialog.open = false;}
    resolve(true); await finished;
    assert.equal(h.dialog.open, change === 'typing');
    assert.equal(h.window.location.hash, change === 'typing' ? '#cases/newham/synthetic-case' : '#overview');
  }
});

test('unfinished draft fields without saving consent also trigger discard protection', () => {
  const h = harness();
  let handler;
  h.context.document = {addEventListener(name, callback) {handler = callback;}};
  h.context.storageConsent = false;
  const start = source.indexOf("document.addEventListener('input', event =>");
  vm.runInContext(source.slice(start, source.indexOf("window.addEventListener('beforeunload'", start)), h.context);
  handler({target: {closest: () => true, hasAttribute: name => name === 'data-form-draft-field'}});
  assert.equal(h.context.unsavedForm, true);
  h.context.unsavedForm = false; h.context.storageConsent = true;
  handler({target: {closest: () => true, hasAttribute: name => name === 'data-form-draft-field'}});
  assert.equal(h.context.unsavedForm, false, 'Consented recovery uses flush confirmation instead of a duplicate discard prompt');
});

test('Escape, close button and backdrop all use the discard check after safe draft flushing', async () => {
  const h = harness();
  h.context.formDrafts = {async flushCurrent() {return true;}};
  h.context.pendingWorkspaceWrite = null;
  vm.runInContext(source.slice(source.indexOf('async function closeResidentDialog('), source.indexOf("$('#dialog-close').addEventListener")), h.context);
  h.dialog.open = true; h.context.unsavedForm = true;
  await h.context.closeResidentDialog();
  assert.equal(h.dialog.open, true);
  h.confirm(true); await h.context.closeResidentDialog();
  assert.equal(h.dialog.open, false);
  const handlers = source.slice(source.indexOf("$('#dialog-close').addEventListener"), source.indexOf("document.addEventListener('click', async e =>"));
  assert.equal((handlers.match(/closeResidentDialog\(\)/g) || []).length, 3);
  assert.match(handlers, /cancel[\s\S]*preventDefault/);
});

test('missing case links cannot cross resident boundaries; private locks retain quarantined drafts', () => {
  const h = harness('#cases/newham/synthetic-case');
  h.context.privateLocked = true; h.dialog.open = true; h.context.unsavedForm = true;
  vm.runInContext('close()', h.context);
  assert.equal(h.context.unsavedForm, true);
  assert.equal(h.window.location.hash, '#cases/newham/synthetic-case');
  h.context.restoreAccountRoute();
  assert.equal(h.calls.length, 0);
  h.context.privateLocked = false; h.context.state = freshState(false);
  h.context.restoreAccountRoute();
  assert(!h.calls.some(value => value?.opened));
  assert.equal(h.window.location.hash, '#cases');
  assert(h.calls.some(value => String(value).includes('not available')));
  h.context.resetAccountRoute();
  assert.equal(h.window.location.hash, '#overview');
});

test('case editor has a top save control and malformed routes never execute or select another borough', () => {
  const h = harness('#cases/lambeth/synthetic-case');
  assert.equal(h.context.readAccountRoute().caseId, undefined);
  assert.equal(h.context.readAccountRoute('#cases/newham/%E0%A4').caseId, undefined);
  assert.equal(h.context.readAccountRoute('#cases/newham/%00').caseId, undefined);
  assert.equal(h.context.readAccountRoute('#garbage').view, 'overview');
  const editor = source.slice(source.indexOf('function openCase('), source.indexOf('function payment()'));
  assert(editor.indexOf('case-save-bar') >= 0);
  assert(editor.indexOf('case-save-bar') < editor.indexOf('<form id="case-edit-form"'));
  assert(editor.indexOf('case-save-bar') < editor.indexOf('name="notes"'));
  assert.match(editor, /case-save-bar[\s\S]*button type="submit" form="case-edit-form"/);
});
