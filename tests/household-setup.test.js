import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as household from '../dist/household.js';
import {escapeHTML} from '../dist/model.js';
import {codeIndex} from './helpers/source-code.js';

const raw = fs.readFileSync(
  new URL('../dist/household-ui.js', import.meta.url),
  'utf8'
);
const source = raw
  .slice(0, codeIndex(raw, '\nfunction renderResult'))
  .replace(/^import\s[\s\S]*?;\s*/gm, '')
  .replace('export function initHousehold', 'function initHousehold');
const scopeA = 'a'.repeat(64),
  scopeB = 'b'.repeat(64);
const basic = () => ({
  adults: 1,
  tenure: 'tenant',
  referenceReady: false,
  paperless: 'Not requested'
});
const reviewed = (members, tenure = 'tenant') => ({
  ...basic(),
  adults: members.length,
  tenure,
  household: {
    version: 1,
    members,
    tenure,
    reviewedSignature: household.householdSignature(tenure, members)
  }
});
function harness({
  initial = basic(),
  initialCouncil = 'newham',
  saving = false,
  save = async () => true
} = {}) {
  let panel,
    scope = scopeA,
    selected = initialCouncil,
    resident = structuredClone(initial),
    consent = saving;
  const calls = [],
    tasks = [],
    completions = [],
    results = [],
    messages = [];
  const element = () => ({
    value: '',
    checked: false,
    disabled: false,
    textContent: '',
    dataset: {},
    events: {},
    addEventListener(type, fn) {
      this.events[type] = fn;
    },
    replaceChildren() {
      this.cleared = true;
    }
  });
  const runtime = vm.createContext({
    ...household,
    structuredClone,
    escape: escapeHTML,
    document: {querySelector: () => panel},
    renderResult(_panel, result) {
      results.push(structuredClone(result));
    },
    wireTasks() {}
  });
  vm.runInContext(source, runtime);
  const flow = runtime.initHousehold({
    council: () => ({
      id: selected,
      name: selected === 'newham' ? 'Newham' : 'Southwark'
    }),
    getProfile: () => resident,
    getIdentityScope: () => scope,
    hasStorageConsent: () => consent,
    toast: message => messages.push(message),
    onSetupComplete: metadata => completions.push(structuredClone(metadata)),
    modal(title, html) {
      if (panel) panel.isConnected = false;
      panel = {
        title,
        html,
        isConnected: true,
        nodes: {},
        members: [],
        querySelector(selector) {
          return this.nodes[selector];
        },
        querySelectorAll(selector) {
          return selector.startsWith('[name^=') ? this.members : [];
        },
        replaceChildren() {
          this.cleared = true;
        }
      };
      for (const key of [
        '#household-form',
        '#household-members',
        '#household-error',
        '#household-result',
        '#household-review-status',
        '#household-task-status',
        '#household-setup-result',
        '#household-setup-skip'
      ])
        panel.nodes[key] = element();
      const form = panel.nodes['#household-form'],
        fields = Object.fromEntries(
          ['adults', 'tenure', 'reviewed', 'setupSupport'].map(name => [
            name,
            {...element(), name}
          ])
        );
      fields.adults.value = String(resident.adults);
      fields.tenure.value = resident.tenure;
      fields.setupSupport.value = 'unknown';
      fields.reviewed.checked = /name="reviewed"[^>]*checked/.test(html);
      form.elements = Object.assign(Object.values(fields), fields);
      form.reportValidity = () => fields.reviewed.checked;
      Object.defineProperty(panel.nodes['#household-members'], 'innerHTML', {
        set(html) {
          panel.members = [
            ...html.matchAll(/<select name="member-\d+">([\s\S]*?)<\/select>/g)
          ].map(([, options]) => {
            const choices = [
              ...options.matchAll(/<option value="([^"]+)"([^>]*)>/g)
            ];
            return {
              ...element(),
              value: (choices.find(item => item[2].includes('selected')) ||
                choices[0])[1]
            };
          });
        }
      });
    },
    saveProfile: async (next, metadata) => {
      calls.push(structuredClone({next, metadata}));
      const success = await save(next, metadata);
      if (
        success &&
        scope === metadata.identityScope &&
        selected === metadata.councilId &&
        consent === (metadata.storageConsent ?? consent)
      )
        resident = structuredClone(next);
      return success;
    },
    onSaveTask: async (task, metadata) => {
      tasks.push(structuredClone({task, metadata}));
      return 'synthetic-case';
    }
  });
  return {
    flow,
    calls,
    tasks,
    completions,
    results,
    messages,
    setScope: value => {
      scope = value;
    },
    setCouncil: value => {
      selected = value;
    },
    setConsent: value => {
      consent = value;
    },
    get panel() {
      return panel;
    },
    get form() {
      return panel.nodes['#household-form'];
    },
    get profile() {
      return resident;
    },
    submit: () =>
      panel.nodes['#household-form'].events.submit({preventDefault() {}}),
    skip: () => panel.nodes['#household-setup-skip'].events.click(),
    changeSupport(value) {
      const form = panel.nodes['#household-form'];
      form.elements.setupSupport.value = value;
      form.events.change({target: form.elements.setupSupport});
    }
  };
}

for (const council of ['newham', 'southwark'])
  test(`${council}: common and uncertain answers select existing routes without an award decision`, () => {
    for (const [members, tenure, kind] of [
      [['adult'], 'tenant', 'single'],
      [['student'], 'tenant', 'all-student'],
      [['adult', 'student'], 'tenant', 'mixed-student'],
      [['student', 'unknown'], 'tenant', 'uncertain'],
      [['adult'], 'individual', 'liability']
    ]) {
      const check = household.setupDiscountCheck(
        council,
        reviewed(members, tenure),
        {asOf: '2026-12-05'}
      );
      assert.equal(check.assessment.kind, kind);
      assert.equal(check.councilDecision, 'not-assessed');
      assert.equal(check.showSupport, true);
      assert.match(check.otherDiscounts.url, new RegExp(council));
    }
    assert.equal(
      household.setupDiscountCheck(council, basic(), {
        support: 'no',
        asOf: '2026-12-05'
      }).showSupport,
      false
    );
    assert.equal(
      household.setupDiscountCheck(council, basic(), {
        support: 'yes',
        asOf: '2026-12-05'
      }).showSupport,
      true
    );
    assert.throws(() =>
      household.setupDiscountCheck(council, basic(), {support: ['yes']})
    );
  });
test('setup does not confirm default adult count or infer a single-person discount', async () => {
  const h = harness();
  h.flow.openSetup();
  assert.equal(h.form.elements.reviewed.checked, false);
  assert.equal(h.panel.members[0].value, 'unknown');
  await h.submit();
  assert.equal(h.calls.length, 0);
  assert.equal(h.results.length, 0);
  h.form.elements.reviewed.checked = true;
  await h.submit();
  assert.equal(h.results[0].kind, 'uncertain');
  assert.equal(h.results[0].savingExample, null);
  assert.equal(h.tasks.length, 0);
});
test('saved mixed-student answers are reused, setup review is explicit, repeated checks create no duplicate cases', async () => {
  const h = harness({
    initial: reviewed(['adult', 'student']),
    initialCouncil: 'southwark'
  });
  h.flow.openSetup();
  assert.deepEqual(
    h.panel.members.map(item => item.value),
    ['adult', 'student']
  );
  assert.equal(h.form.elements.reviewed.checked, false);
  h.form.elements.reviewed.checked = true;
  await h.submit();
  await h.submit();
  assert.equal(h.results[0].kind, 'mixed-student');
  assert.equal(h.tasks.length, 0);
  assert.equal(h.completions.length, 1);
  assert.equal(h.completions[0].councilId, 'southwark');
  assert.equal(h.completions[0].skipped, false);
  h.flow.openSetup();
  assert.deepEqual(
    h.panel.members.map(item => item.value),
    ['adult', 'student']
  );
  assert.equal(h.form.elements.reviewed.checked, false);
});
test('skip writes nothing, callback is scoped and once-only, reopening resumes saved answers', () => {
  const h = harness({initial: reviewed(['student'])});
  h.flow.openSetup();
  h.skip();
  h.skip();
  assert.equal(h.calls.length, 0);
  assert.equal(h.tasks.length, 0);
  assert.deepEqual(h.completions, [
    {councilId: 'newham', identityScope: scopeA, skipped: true}
  ]);
  assert.equal(h.panel.cleared, true);
  h.flow.openSetup();
  assert.equal(h.panel.members[0].value, 'student');
  assert.equal(h.form.elements.reviewed.checked, false);
});
test('support interest is optional, invalidates review, and routes without saving sensitive answers', async () => {
  const h = harness({initial: reviewed(['adult'])});
  h.flow.openSetup();
  h.form.elements.reviewed.checked = true;
  h.changeSupport('yes');
  assert.equal(h.form.elements.reviewed.checked, false);
  h.form.elements.reviewed.checked = true;
  await h.submit();
  assert.match(
    h.panel.nodes['#household-setup-result'].innerHTML,
    /Help with paying/
  );
  assert.match(
    h.panel.nodes['#household-setup-result'].innerHTML,
    /existing claim/
  );
  assert.ok(!Object.hasOwn(h.calls[0].next, 'setupSupport'));
  assert.match(
    h.panel.html,
    /No income amounts, medical details or benefit evidence/
  );
  h.changeSupport('no');
  h.form.elements.reviewed.checked = true;
  await h.submit();
  assert.match(
    h.panel.nodes['#household-setup-result'].innerHTML,
    /not to check help with paying now/
  );
  assert.match(
    h.panel.nodes['#household-setup-result'].innerHTML,
    /Check other discounts and exemptions/
  );
});
test('tab-only choice remains tab-only; existing saving permission is captured and changing it blocks the old form', async () => {
  const h = harness();
  h.flow.openSetup();
  assert.match(h.panel.html, /lost when you reload or close/);
  h.form.elements.reviewed.checked = true;
  await h.submit();
  assert.equal(h.calls[0].metadata.storageConsent, false);
  const saved = harness({saving: true});
  saved.flow.openSetup();
  assert.match(saved.panel.html, /permission you already chose/);
  saved.setConsent(false);
  saved.form.elements.reviewed.checked = true;
  await saved.submit();
  saved.skip();
  assert.equal(saved.calls.length, 0);
  assert.equal(saved.completions.length, 0);
});
test('changed council or identity cannot save or complete a stale setup', async () => {
  for (const mutate of [
    h => h.setScope(scopeB),
    h => h.setCouncil('southwark')
  ]) {
    const h = harness();
    h.flow.openSetup();
    h.form.elements.reviewed.checked = true;
    mutate(h);
    await h.submit();
    h.skip();
    assert.equal(h.calls.length, 0);
    assert.equal(h.completions.length, 0);
  }
});
test('failed saving retains answers and never completes; duplicate pending submits are refused', async () => {
  let release;
  const h = harness({
    save: () =>
      new Promise(resolve => {
        release = resolve;
      })
  });
  h.flow.openSetup();
  h.panel.members[0].value = 'student';
  h.form.elements.reviewed.checked = true;
  const pending = h.submit();
  await h.submit();
  h.skip();
  assert.equal(h.calls.length, 1);
  release(false);
  await pending;
  assert.equal(h.completions.length, 0);
  assert.equal(h.panel.members[0].value, 'student');
  assert.match(h.panel.nodes['#household-error'].textContent, /not saved/);
});
test('late response cannot complete another resident or council setup', async () => {
  let release;
  const h = harness({
    save: () =>
      new Promise(resolve => {
        release = resolve;
      })
  });
  h.flow.openSetup();
  h.form.elements.reviewed.checked = true;
  const pending = h.submit();
  h.setScope(scopeB);
  h.setCouncil('southwark');
  h.flow.openSetup();
  const newer = h.panel;
  release(true);
  await pending;
  assert.equal(h.panel, newer);
  assert.equal(h.completions.length, 0);
  assert.equal(h.results.length, 0);
  assert.equal(h.tasks.length, 0);
});
test('ordinary household entry retains its reviewed-answer behavior', () => {
  const h = harness({initial: reviewed(['adult'])});
  h.flow.open();
  assert.equal(h.form.elements.reviewed.checked, true);
  assert.equal(h.results[0].kind, 'single');
  assert.equal(h.completions.length, 0);
});
