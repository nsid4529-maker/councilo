import {createCasePreparationSaves} from '../dist/case-preparation-saves.js';
import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Execute the actual app session hooks with a minimal DOM and synthetic identity.
// No browser storage, resident data, network, or copied implementation is used.
const source = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const sessionHooks = source.slice(0, codeIndex(source,'const $=')).replace(/^import\s[\s\S]*?;\s*/gm, '');
const snapshotInitialisation = source.slice(codeIndex(source,'const snapshot='), codeIndex(source,'\ninitialised=true;'));

function harness(initialScope = 'synthetic-account-a') {
  let scope = initialScope, hooks, snapshotOptions;
  const calls = {clear:0, reset:0, revoke:0, discardPanel:0, routeReset:0};
  const dialog = {open:true, style:{}, inert:false, dispatchEvent(){}};
  const panel = {replaceChildren(){calls.discardPanel++;}};
  const sandbox = vm.createContext({
    createCasePreparationSaves,
    clearFreeCheckSession(){},
    resetAccountRoute(){calls.routeReset++;},
    freshState:()=>({synthetic:true}),
    createWorkspaceStore:options=>{
      hooks=options;
      return {
        get identityScope(){return scope;},
        reset(){calls.reset++;const previous=scope;scope=null;if(previous)hooks.onIdentityChange();},
      };
    },
    initCouncilSnapshot:options=>{snapshotOptions=options;return {clear(){calls.clear++;}};},
    window:{dispatchEvent(){calls.revoke++;}}, Event,
    $:selector=>selector==='#dialog'?dialog:panel,
    close:()=>{dialog.open=false;}, planArchivedReadingCheck(){}, modal(){}, toast(){}, council(){return {id:'newham'};}, render(){},
  });
  vm.runInContext(sessionHooks, sandbox);
  vm.runInContext(snapshotInitialisation, sandbox);
  vm.runInContext('initialised=true;state={syntheticUnsaved:true}', sandbox);
  return {hooks, snapshotOptions, dialog, calls, setScope:value=>{scope=value;}, read:expression=>vm.runInContext(expression,sandbox)};
}

test('repeated offline checks preserve a quarantined dialog and its snapshot form context',()=>{
  const h=harness();
  h.hooks.onUnavailable();
  assert.equal(h.dialog.open,false);
  assert.equal(h.read('privateLocked'),true);
  assert.equal(h.read('quarantinedDialog'),true);
  h.hooks.onUnavailable();
  assert.equal(h.read('quarantinedDialog'),true,'A second failure must not forget the previously open dialog');
  assert.equal(h.read('state.syntheticUnsaved'),true);
  assert.equal(h.calls.clear,0,'A transient lock must not invalidate the snapshot edit context');
  assert.equal(h.calls.discardPanel,0);
  assert.equal(h.calls.revoke,2,'Every unverified session must revoke outstanding helper permission');
  h.hooks.onIdentityChange();
  assert.equal(h.read('quarantinedDialog'),false);
  assert.equal(h.read('privateLocked'),false);
  assert.equal(h.read('state.syntheticUnsaved'),undefined);
  assert.equal(h.calls.clear,1);
  assert.equal(h.calls.discardPanel,1);
  assert.equal(h.calls.routeReset,1);
});

test('snapshot session failure clears all resident UI even when workspace scope is already null',()=>{
  const h=harness(null);
  h.snapshotOptions.onSessionInvalid();
  assert.equal(h.calls.reset,1);
  assert.equal(h.calls.clear,1);
  assert.equal(h.calls.discardPanel,1);
  assert.equal(h.calls.routeReset,1);
  assert.equal(h.calls.revoke,1);
  assert.equal(h.read('state.syntheticUnsaved'),undefined);
  assert.equal(h.dialog.open,false);
});

test('snapshot uses the current workspace scope and bound-session invalidation clears exactly once',()=>{
  const h=harness();
  assert.equal(h.snapshotOptions.getIdentityScope(),'synthetic-account-a');
  h.setScope('synthetic-account-b');
  assert.equal(h.snapshotOptions.getIdentityScope(),'synthetic-account-b');
  h.snapshotOptions.onSessionInvalid();
  assert.equal(h.calls.reset,1);
  assert.equal(h.calls.clear,1);
  assert.equal(h.calls.revoke,1);
  assert.equal(h.snapshotOptions.getIdentityScope(),null);
});
