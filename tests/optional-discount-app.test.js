import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {codeIndex} from './helpers/source-code.js';
const source = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const part = (a, b) => source.slice(codeIndex(source, a), codeIndex(source, b));
test('optional discount discovery is available before initial household questions and from both reviewed household results', () => {
  const c = vm.createContext({account: () => ({profile: {}}), residentAccess: {}, state: {council: 'southwark'},
    btn: (action, label) => `<button data-action="${action}">${label}</button>`});
  vm.runInContext(part('function discountSetupCard(', 'function finishDiscountSetup('), c);
  const html = c.discountSetupCard();
  assert.match(html, /data-action="care-leaver"/); assert.match(html, /data-action="annexe-discount"/);
  assert.match(html, /Other optional discount checks/);
  const household = fs.readFileSync(new URL('../dist/household-ui.js', import.meta.url), 'utf8');
  assert.equal(household.match(/data-action="care-leaver"/g).length, 2);
  assert.equal(household.match(/data-action="annexe-discount"/g).length, 2);
});
test('actual optional action handlers open only their intended private temporary flows', () => {
  const calls = [], c = vm.createContext({careLeaverFlow: {open: () => calls.push('care')},
    annexeDiscountFlow: {open: () => calls.push('annexe')}});
  vm.runInContext('globalThis.actions = ({' + part("    'care-leaver':", "    'form-preparation':") + '});', c);
  c.actions['care-leaver'](); c.actions['annexe-discount']();
  assert.deepEqual(calls, ['care', 'annexe']);
});
test('actual optional initializers expose live session context without storage or profile data callbacks', () => {
  const configs = [], c = vm.createContext({modal() {}, council() {}, workspaceStore: {identityScope: 'synthetic-a'}, authEpoch: 1,
    initCareLeaver: config => {configs.push(config); return {};}, initAnnexeDiscount: config => {configs.push(config); return {};}});
  vm.runInContext(part('careLeaverFlow = initCareLeaver(', 'formPreparationFlow = initFormPreparation('), c);
  for (const config of configs) {
    assert.equal(config.getIdentityScope(), 'synthetic-a'); assert.equal(config.getSessionEpoch(), 1);
    assert.deepEqual(Object.keys(config).sort(), ['council', 'getIdentityScope', 'getSessionEpoch', 'modal']);
  }
  c.workspaceStore.identityScope = 'synthetic-b'; c.authEpoch++;
  for (const config of configs) {
    assert.equal(config.getIdentityScope(), 'synthetic-b'); assert.equal(config.getSessionEpoch(), 2);
  }
});
