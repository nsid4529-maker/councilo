import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/property-discount.js';
import {escapeHTML} from '../dist/model.js';
const source = fs
  .readFileSync(
    new URL('../dist/property-discount-ui.js', import.meta.url),
    'utf8'
  )
  .replace(/^import[\s\S]*?;\s*/gm, '')
  .replace(
    'export function initPropertyDiscount',
    'function initPropertyDiscount'
  );
function harness() {
  let scope = 'a'.repeat(64),
    councilId = 'newham',
    panel;
  let configuration = {
    checked: '2026-12-05',
    reviewAfter: '2027-01-05',
    title: 'Property check',
    note: 'The council decides.',
    questions: {
      extraRoom: 'Extra room?',
      extraFacility: 'Extra facility?',
      wheelchairSpace: 'Wheelchair space?'
    },
    results: {
      check: 'Ask the council to assess.',
      uncertain: 'Do not guess.',
      none: 'This cannot rule out a reduction.'
    },
    routes: [
      {
        label: 'Read official instructions',
        url: 'https://www.newham.gov.uk/council-tax'
      }
    ]
  };
  const node = () => ({
    events: {},
    textContent: '',
    addEventListener(kind, handler) {
      this.events[kind] = handler;
    }
  });
  const makePanel = () => ({
    isConnected: true,
    form: {
      ...node(),
      elements: Object.fromEntries(
        model.PROPERTY_DISCOUNT_FIELDS.map(key => [key, {value: 'unknown'}])
      )
    },
    result: node(),
    links: [node()],
    html: '',
    set innerHTML(html) {
      this.html = html;
    },
    get innerHTML() {
      return this.html;
    },
    querySelector(selector) {
      return selector === '#property-discount-form' ? this.form : this.result;
    },
    querySelectorAll() {
      return this.links;
    },
    replaceChildren() {
      this.html = '';
      this.form.elements = {};
      this.result.textContent = '';
      this.cleared = true;
    }
  });
  const runtime = vm.createContext({
    ...model,
    escape: escapeHTML,
    today: () => '2026-12-05',
    document: {querySelector: () => panel}
  });
  vm.runInContext(source, runtime);
  const flow = runtime.initPropertyDiscount({
    modal() {
      if (panel) panel.isConnected = false;
      panel = makePanel();
    },
    council: () => ({
      id: councilId,
      name: councilId,
      contact: `https://www.${councilId}.gov.uk/council-tax`,
      propertyDiscountGuidance: configuration
    }),
    getIdentityScope: () => scope
  });
  return {
    flow,
    get panel() {
      return panel;
    },
    setScope(value) {
      scope = value;
    },
    setCouncil(value) {
      councilId = value;
    },
    setConfig(value) {
      configuration = value;
    },
    submit() {
      panel.form.events.submit({preventDefault() {}});
    }
  };
}
test('optional check defaults to unknown, gives no award, and clears a changed answer result', () => {
  const h = harness();
  assert.equal(h.flow.open(), true);
  h.submit();
  assert.equal(h.panel.result.textContent, 'Do not guess.');
  h.panel.form.elements.extraRoom.value = 'yes';
  h.submit();
  assert.equal(h.panel.result.textContent, 'Ask the council to assess.');
  h.panel.form.events.change({preventDefault() {}});
  assert.equal(h.panel.result.textContent, '');
  for (const field of Object.values(h.panel.form.elements)) field.value = 'no';
  h.submit();
  assert.match(h.panel.result.textContent, /cannot rule out/);
});
test('close and reopen discard answers; UI has no sensitive fields, save or upload controls', () => {
  const h = harness();
  h.flow.open();
  const old = h.panel;
  old.form.elements.extraRoom.value = 'yes';
  assert.match(old.html, /Nothing is saved/);
  assert.match(old.html, /data-ephemeral-property/);
  assert.doesNotMatch(
    old.html,
    /<(?:input|textarea)\b|type="file"|name="(?:name|diagnosis|benefit|reference)"/
  );
  h.flow.clear();
  assert.equal(old.cleared, true);
  h.flow.open();
  h.submit();
  assert.equal(h.panel.result.textContent, 'Do not guess.');
});
test('identity and council changes prevent route navigation and discard old answers', () => {
  for (const change of ['scope', 'council']) {
    const h = harness();
    h.flow.open();
    const old = h.panel;
    old.form.elements.extraRoom.value = 'yes';
    if (change === 'scope') h.setScope('b'.repeat(64));
    else h.setCouncil('southwark');
    let prevented = false;
    old.links[0].events.click({
      preventDefault() {
        prevented = true;
      }
    });
    assert.equal(prevented, true);
    assert.equal(old.cleared, true);
  }
});
test('stale handlers cannot clear or change a newer panel', () => {
  const h = harness();
  h.flow.open();
  const old = h.panel;
  h.flow.open();
  const current = h.panel;
  old.form.events.submit({preventDefault() {}});
  old.links[0].events.click({preventDefault() {}});
  assert.notEqual(current.cleared, true);
  assert.equal(current.result.textContent, '');
});
test('unsupported council refuses opening; missing or stale rules offer only source follow-up', () => {
  const h = harness();
  h.setCouncil('other');
  assert.equal(h.flow.open(), false);
  h.setCouncil('newham');
  h.setConfig({});
  h.flow.open();
  assert.match(h.panel.html, /questions are unavailable/);
  assert.match(h.panel.html, /href="https:\/\/www.newham.gov.uk\/council-tax"/);
  assert.match(h.panel.html, /Contact newham about Council Tax/);
  h.submit();
  assert.equal(h.panel.result.textContent, '');
  h.setConfig({
    checked: '2025-01-01',
    reviewAfter: '2025-02-01',
    questions: {
      extraRoom: 'Room?',
      extraFacility: 'Facility?',
      wheelchairSpace: 'Space?'
    }
  });
  h.flow.open();
  h.submit();
  assert.match(h.panel.result.textContent, /source review is due/);
});
test('configuration markup is escaped and unsafe handoff URL excluded', () => {
  const h = harness();
  h.setConfig({
    title: '<img onerror=alert(1)>',
    note: '<script>bad</script>',
    routes: [{label: 'Unsafe', url: 'javascript:alert(1)'}]
  });
  h.flow.open();
  assert.match(h.panel.html, /&lt;img/);
  assert.doesNotMatch(h.panel.html, /<img|<script|href="javascript/);
});
