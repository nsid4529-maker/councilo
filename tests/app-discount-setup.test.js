import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {codeIndex} from './helpers/source-code.js';
import {
  freshState,
  isValidState,
  isValidStateTransition
} from '../dist/model.js';
import {householdSignature} from '../dist/household.js';

const source = fs.readFileSync(
  new URL('../dist/app.js', import.meta.url),
  'utf8'
);
const scope = 'a'.repeat(64),
  other = 'b'.repeat(64);
const part = (start, end) =>
  source.slice(codeIndex(source, start), codeIndex(source, end));
function harness({secure = false, save} = {}) {
  const writes = [],
    events = [];
  const store = {
    identityScope: scope,
    revision: 'synthetic-r1',
    async save(candidate) {
      writes.push(structuredClone(candidate));
      return save
        ? save(candidate)
        : {workspace: structuredClone(candidate), identityScope: scope};
    }
  };
  const runtime = vm.createContext({
    state: freshState(false),
    residentAccess: {phase: 'ready', entered: true, identityScope: scope},
    workspaceStore: store,
    privateLocked: false,
    storageLoading: false,
    storageBusy: false,
    storageConsent: secure,
    storageWarning: '',
    pendingWorkspaceWrite: null,
    structuredClone,
    householdSignature,
    isValidState,
    isValidStateTransition,
    render: () => events.push('render'),
    close: () => events.push('close'),
    toast: message => events.push(message),
    $: () => ({disabled: false}),
    household: {openSetup: () => events.push('open-setup')},
    btn: (action, label) => `<button data-action="${action}">${label}</button>`
  });
  vm.runInContext(
    'const account = () => state.accounts[state.council];' +
      part('function residentReady()', 'function rememberDocumentSelection(') +
      part('function discountSetupCard()', 'function overview()') +
      part('function discount()', 'function registration()') +
      part(
        'async function saveHouseholdProfile(',
        'async function saveHouseholdTask('
      ) +
      part(
        'async function commitJourneyWorkspace(',
        'async function saveMovingJourney('
      ),
    runtime
  );
  return {runtime, writes, events, store};
}
function reviewed(profile, members = ['adult'], tenure = 'tenant') {
  return {
    ...profile,
    adults: members.length,
    tenure,
    household: {
      version: 1,
      members,
      tenure,
      reviewedSignature: householdSignature(tenure, members)
    }
  };
}
const metadata = h => ({
  councilId: h.runtime.state.council,
  identityScope: scope,
  expectedProfile: structuredClone(
    h.runtime.state.accounts[h.runtime.state.council].profile
  ),
  storageConsent: h.runtime.storageConsent
});

test('initial discount check is optional; reviewed matching answers suppress it for each council', () => {
  const h = harness();
  for (const council of ['newham', 'southwark']) {
    h.runtime.state.council = council;
    const html = h.runtime.discountSetupCard();
    assert.match(html, /Optional discount check/);
    assert.match(html, /data-action="discount-setup"/);
    assert.match(html, /Skip for now/);
    assert.match(html, /Nothing is sent/);
    h.runtime.state.accounts[council].profile = reviewed(
      h.runtime.state.accounts[council].profile
    );
    assert.equal(h.runtime.discountSetupCard(), '');
  }
  assert.equal(h.writes.length, 0);
});

test('changed household count, tenure, members or withdrawn review reoffers the check', () => {
  for (const change of [
    p => p.adults++,
    p => (p.tenure = 'owner'),
    p => (p.household.members[0] = 'student'),
    p => (p.household.reviewedSignature = '')
  ]) {
    const h = harness(),
      p = reviewed(h.runtime.state.accounts.newham.profile);
    h.runtime.state.accounts.newham.profile = p;
    assert.equal(h.runtime.discountSetupCard(), '');
    change(p);
    assert.match(h.runtime.discountSetupCard(), /Check discounts/);
  }
});

test('skip is per council and tab, writes nothing and leaves the Pay less entry available', () => {
  const h = harness(),
    before = structuredClone(h.runtime.state);
  h.runtime.finishDiscountSetup({
    councilId: 'newham',
    identityScope: scope,
    skipped: true
  });
  assert.equal(h.runtime.discountSetupCard(), '');
  assert.deepEqual(h.runtime.state, before);
  assert.equal(h.writes.length, 0);
  assert.deepEqual(h.events, ['close', 'render']);
  h.runtime.state.council = 'southwark';
  assert.match(h.runtime.discountSetupCard(), /Check discounts/);
  assert.match(harness().runtime.discountSetupCard(), /Check discounts/);
  h.runtime.discount();
  assert.equal(h.events.at(-1), 'open-setup');
  h.runtime.state.council = 'newham';
  h.runtime.finishDiscountSetup({
    councilId: 'newham',
    identityScope: scope,
    skipped: false
  });
  assert.equal(
    h.runtime.residentAccess.discountSetupSkipped.has('newham'),
    false
  );
});

test('stale, locked or unsigned completion callbacks cannot skip or redraw another context', () => {
  for (const mutate of [
    h => (h.store.identityScope = other),
    h => (h.runtime.state.council = 'southwark'),
    h => (h.runtime.privateLocked = true),
    h => (h.runtime.residentAccess.phase = 'checking'),
    h => (h.runtime.residentAccess.entered = false)
  ]) {
    const h = harness();
    mutate(h);
    h.runtime.finishDiscountSetup({
      councilId: 'newham',
      identityScope: scope,
      skipped: true
    });
    assert.equal(h.runtime.residentAccess.discountSetupSkipped, undefined);
    assert.deepEqual(h.events, []);
    assert.equal(h.writes.length, 0);
  }
});

test('profile save preserves existing facts and respects the previously chosen saving permission', async () => {
  for (const secure of [false, true])
    for (const council of ['newham', 'southwark']) {
      const h = harness({secure});
      h.runtime.state.council = council;
      const previous = h.runtime.state.accounts[council].profile;
      const next = reviewed(previous, ['adult', 'student']);
      assert.equal(
        await h.runtime.saveHouseholdProfile(next, metadata(h)),
        true
      );
      assert.deepEqual(h.runtime.state.accounts[council].profile, next);
      assert.equal(h.runtime.storageConsent, secure);
      assert.equal(h.writes.length, secure ? 1 : 0);
      assert.equal(isValidState(h.runtime.state), true);
    }
});

test('stale consent, profile, council, identity and busy state reject before any profile write', async () => {
  for (const change of [
    (h, m) => (m.storageConsent = true),
    (h, m) => (m.identityScope = other),
    (h, m) => (m.councilId = 'southwark'),
    (h, m) => m.expectedProfile.adults++,
    h => (h.runtime.privateLocked = true),
    h => (h.runtime.storageLoading = true),
    h => (h.runtime.storageBusy = true)
  ]) {
    const h = harness(),
      m = metadata(h),
      before = structuredClone(h.runtime.state);
    change(h, m);
    assert.equal(
      await h.runtime.saveHouseholdProfile(
        reviewed(before.accounts.newham.profile),
        m
      ),
      false
    );
    assert.deepEqual(h.runtime.state, before);
    assert.equal(h.writes.length, 0);
  }
});

test('failed save retains previous profile and allows an unchanged explicit retry', async () => {
  let fail = true;
  const h = harness({
      secure: true,
      save: async workspace => {
        if (fail) throw new Error('Synthetic interrupted save');
        return {workspace, identityScope: scope};
      }
    }),
    before = structuredClone(h.runtime.state),
    m = metadata(h);
  const next = reviewed(before.accounts.newham.profile);
  assert.equal(await h.runtime.saveHouseholdProfile(next, m), false);
  assert.deepEqual(h.runtime.state, before);
  assert.equal(h.runtime.storageBusy, false);
  fail = false;
  assert.equal(await h.runtime.saveHouseholdProfile(next, m), true);
  assert.deepEqual(h.runtime.state.accounts.newham.profile, next);
});

test('late A profile response cannot replace the newly selected resident workspace', async () => {
  let release;
  const h = harness({
    secure: true,
    save: workspace =>
      new Promise(resolve => {
        release = () => resolve({workspace, identityScope: scope});
      })
  });
  const saving = h.runtime.saveHouseholdProfile(
    reviewed(h.runtime.state.accounts.newham.profile),
    metadata(h)
  );
  const replacement = freshState(false);
  replacement.council = 'southwark';
  h.runtime.state = replacement;
  h.store.identityScope = other;
  release();
  assert.equal(await saving, false);
  assert.equal(h.runtime.state, replacement);
  assert.equal(h.runtime.state.accounts.newham.profile.household, undefined);
});
