import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/evidence-checklist.js';
import {COUNCILS} from '../dist/councils.js';
import {escapeHTML} from '../dist/model.js';

const source = fs
  .readFileSync(
    new URL('../dist/evidence-checklist-ui.js', import.meta.url),
    'utf8'
  )
  .replace(/^import\s[\s\S]*?;\s*/gm, '')
  .replace(
    'export function initEvidenceChecklist',
    'function initEvidenceChecklist'
  );
const scopeA = 'a'.repeat(64),
  scopeB = 'b'.repeat(64);
function harness({
  councilId = 'newham',
  date = '2026-12-05',
  guidance,
  identity = scopeA
} = {}) {
  let panel,
    selected = councilId,
    scope = identity;
  const writes = [],
    titles = [];
  let consentReads = 0;
  const node = () => ({
    checked: false,
    textContent: '',
    events: {},
    addEventListener(event, handler) {
      this.events[event] = handler;
    }
  });
  const makePanel = () => ({
    isConnected: true,
    inputs: [],
    anchors: [],
    status: node(),
    replaceChildren() {
      this.html = '';
      this.inputs = [];
      this.anchors = [];
      this.cleared = true;
    },
    querySelector(selector) {
      return selector === '#specialist-check-status' ? this.status : null;
    },
    querySelectorAll(selector) {
      return selector === '[data-specialist-step]'
        ? this.inputs
        : selector === 'a'
          ? this.anchors
          : [];
    },
    get innerHTML() {
      return this.html;
    },
    set innerHTML(html) {
      this.html = html;
      this.inputs = [
        ...html.matchAll(/<input[^>]*data-specialist-step="(\d+)"[^>]*>/g)
      ].map(() => node());
      this.anchors = [...html.matchAll(/<a[^>]*href="([^"]+)"[^>]*>/g)].map(
        ([, href]) => ({...node(), href})
      );
    }
  });
  const runtime = vm.createContext({
    ...model,
    structuredClone,
    crypto: {randomUUID: () => '10000000-0000-4000-8000-000000000001'},
    escape: escapeHTML,
    today: () => date,
    document: {querySelector: () => panel}
  });
  vm.runInContext(source, runtime);
  const flow = runtime.initEvidenceChecklist({
    modal(title) {
      if (panel) panel.isConnected = false;
      panel = makePanel();
      titles.push(title);
    },
    council: () =>
      guidance
        ? {
            ...COUNCILS[selected],
            evidenceChecklistGuidance: {specialist: guidance}
          }
        : COUNCILS[selected],
    getIdentityScope: () => scope,
    hasStorageConsent: () => {
      consentReads++;
      return true;
    },
    onSave: (...args) => {
      writes.push(args);
      return true;
    }
  });
  return {
    flow,
    writes,
    titles,
    setScope: value => {
      scope = value;
    },
    setCouncil: value => {
      selected = value;
    },
    get panel() {
      return panel;
    },
    get consentReads() {
      return consentReads;
    },
    tick(index = 0) {
      panel.inputs[index].checked = true;
      panel.inputs[index].events.change({preventDefault() {}});
    }
  };
}
for (const councilId of ['newham', 'southwark'])
  test(`${councilId}: sourced specialist checklist exposes official handoff without data entry or persistence`, () => {
    const config = COUNCILS[councilId].evidenceChecklistGuidance.specialist;
    assert.ok(
      config,
      'Reviewed specialist config must be supplied by the council config owner.'
    );
    assert.equal(config.checked, '2026-12-05');
    assert.equal(config.reviewAfter, '2027-01-05');
    assert.ok(config.checklist.length >= 3);
    const h = harness({councilId});
    assert.equal(h.flow.openSpecialistGuidance(), true);
    assert.equal(h.panel.inputs.length, config.checklist.length);
    assert.equal(h.panel.anchors.length, Object.keys(config.routes).length);
    assert.match(h.panel.innerHTML, /medical certificates/);
    assert.match(h.panel.innerHTML, /Nothing is saved to your account/);
    assert.match(h.panel.innerHTML, /not an application/);
    assert.doesNotMatch(
      h.panel.innerHTML,
      /<(?:form|textarea|select)\b|type="(?:file|text|date|number)"|name="(?:storageConsent|eventNote|requestReference)"/
    );
    assert.ok(h.panel.anchors.every(a => a.href.startsWith('https://')));
    h.tick();
    assert.equal(h.writes.length, 0);
    assert.equal(h.consentReads, 0);
    assert.match(h.panel.status.textContent, /Nothing has been saved or sent/);
  });
test('close and reopen discard every preparation tick, while no record or shared model kind is introduced', () => {
  const h = harness();
  h.flow.openSpecialistGuidance();
  h.tick();
  assert.equal(h.panel.inputs[0].checked, true);
  const old = h.panel;
  h.flow.clearSpecialistGuidance();
  assert.equal(old.cleared, true);
  h.flow.openSpecialistGuidance();
  assert.ok(h.panel.inputs.every(input => !input.checked));
  assert.deepEqual(h.writes, []);
  assert.equal(model.EVIDENCE_KINDS['specialist-discount'], undefined);
});
test('changed identity or council clears stale ticks and prevents an old council handoff', () => {
  for (const mutate of [
    h => h.setScope(scopeB),
    h => h.setCouncil('southwark')
  ]) {
    const h = harness();
    h.flow.openSpecialistGuidance();
    const old = h.panel,
      anchor = old.anchors[0];
    mutate(h);
    let prevented = false;
    anchor.events.click({
      preventDefault() {
        prevented = true;
      }
    });
    assert.equal(prevented, true);
    assert.equal(old.cleared, true);
    assert.equal(h.writes.length, 0);
  }
});
test('an old panel event cannot erase a newer identity or council panel', () => {
  const h = harness();
  h.flow.openSpecialistGuidance();
  const old = h.panel,
    tick = old.inputs[0];
  h.setScope(scopeB);
  h.setCouncil('southwark');
  h.flow.openSpecialistGuidance();
  const fresh = h.panel;
  tick.events.change({preventDefault() {}});
  assert.equal(h.panel, fresh);
  assert.equal(fresh.cleared, undefined);
  assert.match(fresh.innerHTML, /Southwark/);
  assert.equal(h.writes.length, 0);
});
test('unknown resident identity can read public guidance without saving, and stale source dates stay explicit', () => {
  const h = harness({identity: null, date: '2027-02-01'});
  assert.equal(h.flow.openSpecialistGuidance(), true);
  assert.match(h.panel.innerHTML, /source review is due or unavailable/);
  h.tick();
  assert.equal(h.writes.length, 0);
  assert.equal(h.consentReads, 0);
  assert.doesNotMatch(h.panel.innerHTML, /you qualify|you are eligible/i);
});
test('malicious source labels are text, missing guidance fails into council-check wording without invented requirements', () => {
  const h = harness({
    guidance: {
      title: '<img src=x onerror=alert(1)>',
      note: '<script>unsafe</script>',
      checklist: ['<iframe srcdoc=bad>'],
      routes: {unsafe: {url: 'javascript:alert(1)', label: 'Do not open'}},
      checked: '',
      reviewAfter: ''
    }
  });
  h.flow.openSpecialistGuidance();
  assert.doesNotMatch(h.panel.innerHTML, /<img|<script|<iframe/);
  assert.equal(h.panel.anchors.length, 0);
  assert.match(h.panel.innerHTML, /source review is due or unavailable/);
  assert.equal(h.writes.length, 0);
});
test('existing evidence model remains compatible and does not acquire a medical-proof schema', () => {
  for (const kind of ['discount-review', 'student-certificates'])
    assert.equal(
      model.isValidEvidenceChecklist(
        model.freshEvidenceChecklist('newham', kind)
      ),
      true
    );
  assert.throws(() =>
    model.freshEvidenceChecklist('newham', 'specialist-discount')
  );
  assert.throws(() =>
    model.freshEvidenceChecklist('lambeth', 'discount-review')
  );
});
