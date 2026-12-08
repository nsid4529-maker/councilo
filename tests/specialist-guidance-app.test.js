import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {codeIndex, codeIncludes} from './helpers/source-code.js';
const source = fs.readFileSync(
  new URL('../dist/app.js', import.meta.url),
  'utf8'
);
const part = (start, end) =>
  source.slice(codeIndex(source, start), codeIndex(source, end));
test('normal dialog close clears temporary specialist choices; authentication quarantine and a newly opened dialog preserve them', () => {
  let handler,
    cleared = 0,
    landlordCleared = 0,
    propertyCleared = 0,
    complaintCleared = 0,
    ombudsmanCleared = 0,
    preparationClears = {},
    stopped = 0;
  const dialog = {
    open: false,
    addEventListener(type, fn) {
      assert.equal(type, 'close');
      handler = fn;
    }
  };
  const runtime = vm.createContext({
    $: () => dialog,
    privateLocked: false,
    evidenceChecklist: {clearSpecialistGuidance: () => cleared++},
    landlordReportFlow: {clear: () => landlordCleared++},
    propertyDiscountFlow: {clear: () => propertyCleared++},
    complaintDraftFlow: {clear: () => complaintCleared++},
    ombudsmanFlow: {clear: () => ombudsmanCleared++},
    ...Object.fromEntries(['bereavementFlow', 'overlapBillsFlow', 'arrangementFlow', 'supportOverpaymentFlow', 'discountRemovalFlow', 'caseProofFlow', 'formPreparationFlow', 'hardshipRequestFlow', 'disputeRouteFlow', 'careLeaverFlow', 'annexeDiscountFlow', 'messageCheckFlow', 'billRequestFlow', 'previousOccupierFlow'].map(name=>[name,{clear(){preparationClears[name]=(preparationClears[name]||0)+1;}}]))
  });
  vm.runInContext(
    part(
      "$('#dialog').addEventListener(\n  'close'",
      'function workspaceSettings()'
    ),
    runtime
  );
  handler({
    stopImmediatePropagation() {
      stopped++;
    }
  });
  assert.equal(cleared, 1);
  assert.equal(landlordCleared, 1);
  assert.equal(propertyCleared, 1);
  assert.equal(complaintCleared, 1);
  assert.equal(ombudsmanCleared, 1);
  assert.deepEqual(preparationClears,Object.fromEntries(['bereavementFlow', 'overlapBillsFlow', 'arrangementFlow', 'supportOverpaymentFlow', 'discountRemovalFlow', 'caseProofFlow', 'formPreparationFlow', 'hardshipRequestFlow', 'disputeRouteFlow', 'careLeaverFlow', 'annexeDiscountFlow', 'messageCheckFlow', 'billRequestFlow', 'previousOccupierFlow'].map(name=>[name,1])));
  runtime.privateLocked = true;
  handler({
    stopImmediatePropagation() {
      stopped++;
    }
  });
  assert.equal(cleared, 1);
  runtime.privateLocked = false;
  dialog.open = true;
  handler({
    stopImmediatePropagation() {
      stopped++;
    }
  });
  assert.equal(cleared, 1);
  assert.equal(stopped, 2);
  assert.equal(propertyCleared, 1);
  assert.equal(complaintCleared, 1);
  assert.equal(ombudsmanCleared, 1);
  assert.deepEqual(preparationClears,Object.fromEntries(['bereavementFlow', 'overlapBillsFlow', 'arrangementFlow', 'supportOverpaymentFlow', 'discountRemovalFlow', 'caseProofFlow', 'formPreparationFlow', 'hardshipRequestFlow', 'disputeRouteFlow', 'careLeaverFlow', 'annexeDiscountFlow', 'messageCheckFlow', 'billRequestFlow', 'previousOccupierFlow'].map(name=>[name,1])));
});
test('council change clears specialist preparation before selecting another council and never saves the ticks', async () => {
  let callback;
  const trace = [],
    state = {council: 'newham'};
  const runtime = vm.createContext({
    privateLocked: false,
    storageLoading: false,
    storageBusy: false,
    discardDialogEdits: () => true,
    close() {},
    state,
    $: () => ({
      addEventListener(type, fn) {
        callback = fn;
      }
    }),
    evidenceChecklist: {
      clearSpecialistGuidance: () => trace.push('clear:' + state.council)
    },
    landlordReportFlow: {clear() {}},
    ombudsmanFlow: {clear: () => trace.push("ombudsman:" + state.council)},
    ...Object.fromEntries(['bereavementFlow', 'overlapBillsFlow', 'arrangementFlow', 'supportOverpaymentFlow', 'discountRemovalFlow', 'caseProofFlow', 'formPreparationFlow', 'hardshipRequestFlow', 'disputeRouteFlow', 'careLeaverFlow', 'annexeDiscountFlow', 'messageCheckFlow', 'billRequestFlow', 'previousOccupierFlow'].map(name=>[name,{clear:()=>trace.push(name+":"+state.council)}])),
    complaintDraftFlow: {clear: () => trace.push("complaint:" + state.council)},
    propertyDiscountFlow: {clear: () => trace.push("property:" + state.council)},
    save: async () => {
      trace.push('save:' + state.council);
      return true;
    },
    snapshot: {load() {}},
    connection: {open() {}},
    needsHouseholdSetup: () => false
  });
  vm.runInContext(
    part(
      "$('#council-select').addEventListener('change'",
      "$('#setup-button').addEventListener("
    ),
    runtime
  );
  await callback({target: {value: 'southwark'}});
  assert.deepEqual(trace, ['clear:newham', 'property:newham', 'complaint:newham', 'ombudsman:newham', 'bereavementFlow:newham', 'overlapBillsFlow:newham', 'arrangementFlow:newham', 'supportOverpaymentFlow:newham', 'discountRemovalFlow:newham', 'caseProofFlow:newham', 'formPreparationFlow:newham', 'hardshipRequestFlow:newham', 'disputeRouteFlow:newham', 'careLeaverFlow:newham', 'annexeDiscountFlow:newham', 'messageCheckFlow:newham', 'billRequestFlow:newham', 'previousOccupierFlow:newham', 'save:southwark']);
  assert(
    codeIncludes(
      source,
      "'specialist-discount': () => evidenceChecklist.openSpecialistGuidance()"
    )
  );
});
test('temporary specialist checkbox input does not mark the private workspace as unsaved', () => {
  let handler;
  const start = codeIndex(source, "document.addEventListener('input'"),
    end = codeIndex(source, "window.addEventListener('beforeunload'", start);
  const runtime = vm.createContext({
    document: {
      addEventListener(type, fn) {
        handler = fn;
      }
    },
    unsavedForm: false
  });
  vm.runInContext(source.slice(start, end), runtime);
  handler({
    target: {
      closest: () => true,
      hasAttribute: name => name === 'data-specialist-step'
    }
  });
  assert.equal(runtime.unsavedForm, false);
  handler({target: {closest: () => true, hasAttribute: name => name === 'data-ephemeral-property'}});
  assert.equal(runtime.unsavedForm, false);
  for (const marker of ['data-ephemeral-care-leaver', 'data-ephemeral-annexe']) {
    handler({target: {closest: () => true, hasAttribute: name => name === marker}});
    assert.equal(runtime.unsavedForm, false);
  }
  handler({target: {closest: () => true, hasAttribute: () => false}});
  assert.equal(runtime.unsavedForm, true);
});

test('property adaptation check is reachable from initial and saved household checks', () => {
  const household = fs.readFileSync(new URL('../dist/household-ui.js', import.meta.url), 'utf8');
  assert.equal(household.match(/data-action="property-discount"/g)?.length, 2);
  assert(codeIncludes(source, "'property-discount': () => propertyDiscountFlow.open()"));
  let opened = 0;
  const runtime = vm.createContext({propertyDiscountFlow: {open(){ opened++; }}});
  vm.runInContext('(' + part("    'property-discount':", "    'student-certificates':").split(':').slice(1).join(':').trim().replace(/,$/, '') + ')()', runtime);
  assert.equal(opened, 1);
});
