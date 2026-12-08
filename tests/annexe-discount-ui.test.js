import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/annexe-discount.js';
import {ANNEXE_DISCOUNT_GUIDANCE} from '../dist/council-annexe-guidance.js';
import {propertyDiscountLinks} from '../dist/property-discount.js';
import {escapeHTML} from '../dist/model.js';
const source = fs
  .readFileSync(
    new URL('../dist/annexe-discount-ui.js', import.meta.url),
    'utf8'
  )
  .replace(/^import[\s\S]*?;\s*/gm, '')
  .replace(
    'export function initAnnexeDiscount',
    'function initAnnexeDiscount'
  );
function harness() {
  let scope = 'a'.repeat(64),
    councilId = 'newham',
    panel;
  let epoch = 1, date = '2026-12-06';
  let configuration = structuredClone(ANNEXE_DISCOUNT_GUIDANCE.newham);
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
        model.ANNEXE_DISCOUNT_FIELDS.map(key => [key, {value: 'unknown'}])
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
      return selector === '#annexe-discount-form' ? this.form : this.result;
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
    propertyDiscountLinks,
    escape: escapeHTML,
    today: () => date,
    document: {querySelector: () => panel}
  });
  vm.runInContext(source, runtime);
  const flow = runtime.initAnnexeDiscount({
    modal() {
      if (panel) panel.isConnected = false;
      panel = makePanel();
    },
    council: () => ({
      id: councilId,
      name: councilId,
      contact: `https://www.${councilId}.gov.uk/council-tax`,
      annexeDiscountGuidance: configuration
    }),
    getIdentityScope: () => scope,
    getSessionEpoch: () => epoch
  });
  return {
    flow,
    get panel() {
      return panel;
    },
    setEpoch(value) { epoch = value; },
    setDate(value) { date = value; },
    replaceModal() { panel = makePanel(); },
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
for (const councilId of ['newham', 'southwark']) {
  test(`${councilId}: temporary choices provide cautious guidance, clear on change and never collect sensitive details`, () => {
    const h = harness();
    h.setCouncil(councilId);
    h.setConfig(structuredClone(ANNEXE_DISCOUNT_GUIDANCE[councilId]));
    assert.equal(h.flow.open(), true);
    h.submit();
    assert.match(h.panel.result.textContent, /Do not guess/);
    Object.assign(h.panel.form.elements.separateBand, {value: 'yes'});
    Object.assign(h.panel.form.elements.mainHomeUse, {value: 'yes'});
    Object.assign(h.panel.form.elements.relativeUse, {value: 'no'});
    h.submit();
    assert.match(h.panel.result.textContent, /not an award/);
    h.panel.form.events.change({preventDefault() {}});
    assert.equal(h.panel.result.textContent, '');
    h.panel.form.elements.mainHomeUse.value = '<img onerror=alert(1)>';
    h.submit();
    assert.match(h.panel.result.textContent, /^Choose Yes/);
    assert.doesNotMatch(h.panel.result.textContent, /<img/);
    assert.match(h.panel.html, /Nothing is saved/);
    assert.match(h.panel.html, /data-ephemeral-annexe/);
    assert.doesNotMatch(h.panel.html, /<(?:input|textarea)\b|type="file"|name="(?:name|diagnosis|benefit|reference)"/);
    const old = h.panel;
    h.flow.clear();
    assert.equal(old.html, '');
    h.flow.open();
    assert.ok(Object.values(h.panel.form.elements).every(field => field.value === 'unknown'));
  });
}
test('scope, council, session epoch, detached and replaced modals block old action links and submits', () => {
  for (const action of ['click', 'auxclick', 'submit']) for (const change of ['scope', 'council', 'epoch', 'detach', 'modal']) {
    const h = harness();
    h.flow.open();
    const old = h.panel;
    if (change === 'scope') h.setScope('b'.repeat(64));
    if (change === 'council') h.setCouncil('southwark');
    if (change === 'epoch') h.setEpoch(2);
    if (change === 'detach') old.isConnected = false;
    if (change === 'modal') h.replaceModal();
    let prevented = false;
    const event = {preventDefault() { prevented = true; }};
    if (action === 'submit') old.form.events.submit(event);
    else old.links[0].events[action](event);
    assert.equal(prevented, true);
    assert.equal(old.cleared, true);
    assert.equal(old.result.textContent, '');
  }
});
test('stale handlers cannot clear or change a newly opened annexe panel', () => {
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
test('invalid scope or council refuses opening; absent, stale, future or mismatched guidance hides criteria', () => {
  const h = harness();
  h.setScope('bad');
  assert.equal(h.flow.open(), false);
  h.setScope(null);
  h.setCouncil('other');
  assert.equal(h.flow.open(), false);
  h.setCouncil('newham');
  const guide = ANNEXE_DISCOUNT_GUIDANCE.newham;
  for (const config of [{}, {...guide, checked: '2027-01-01'}, {...guide, reviewAfter: '2026-12-06'},
    ANNEXE_DISCOUNT_GUIDANCE.southwark]) {
    h.setConfig(config);
    h.flow.open();
    assert.match(h.panel.html, /guidance is unavailable or due/);
    assert.doesNotMatch(h.panel.html, /<select|50%|southwark.gov.uk/);
    assert.match(h.panel.html, /href="https:\/\/www.newham.gov.uk/);
    h.submit();
    assert.equal(h.panel.result.textContent, '');
  }
});
test('source expires while panel is open; result falls back and never assumes eligibility', () => {
  const h = harness();
  h.flow.open();
  h.setDate('2027-01-06');
  h.submit();
  assert.match(h.panel.result.textContent, /guidance is unavailable or due/);
});
test('configuration is escaped and unsafe, foreign and credential-bearing URLs are omitted', () => {
  const h = harness();
  const config = structuredClone(ANNEXE_DISCOUNT_GUIDANCE.newham);
  config.note = '<img onerror=alert(1)>';
  config.questions.separateBand = '<script>bad</script>';
  config.routes = [
    {label: '<svg>', url: 'https://www.newham.gov.uk/council-tax'},
    ...['javascript:alert(1)', 'https://evil.example/', 'https://www.southwark.gov.uk/',
      'https://user:password@www.newham.gov.uk/'].map(url => ({label: 'Unsafe', url}))
  ];
  h.setConfig(config);
  h.flow.open();
  assert.match(h.panel.html, /&lt;img/);
  assert.match(h.panel.html, /&lt;script/);
  assert.match(h.panel.html, /&lt;svg/);
  assert.doesNotMatch(h.panel.html, /<img|<script|<svg|javascript:|evil.example|password@|>Unsafe</);
});
