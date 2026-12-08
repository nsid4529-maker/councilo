import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {escapeHTML} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';
import {buildDisputeRouteGuidance} from '../dist/council-dispute-route-guidance.js';
import {
  DISPUTE_ISSUES,
  disputeStages,
  resolveDisputeRoute
} from '../dist/dispute-route.js';

const source = stripImports(
  fs.readFileSync(
    new URL('../dist/dispute-route-ui.js', import.meta.url),
    'utf8'
  )
).replace('export function initDisputeRoute', 'function initDisputeRoute');
function harness() {
  let panel,
    councilId = 'newham',
    scope = 'synthetic-a',
    epoch = 1,
    now = '2026-12-06';
  const councils = structuredClone(COUNCILS);
  for (const id of ['newham', 'southwark'])
    councils[id].disputeRouteGuidance = buildDisputeRouteGuidance(councils[id]);
  const node = () => ({
    value: '',
    disabled: false,
    isConnected: true,
    innerHTML: '',
    textContent: '',
    events: {},
    addEventListener(name, callback) {
      this.events[name] = callback;
    },
    replaceChildren() {
      this.innerHTML = '';
      this.textContent = '';
    }
  });
  const runtime = vm.createContext({
    escape: escapeHTML,
    DISPUTE_ISSUES,
    disputeStages,
    resolveDisputeRoute: (options) => resolveDisputeRoute({...options, now}),
    document: {querySelector: () => panel}
  });
  vm.runInContext(source + ';globalThis.init = initDisputeRoute;', runtime);
  const ui = runtime.init({
    modal: () => {
      ui.clear();
      if (panel) panel.isConnected = false;
      panel = {
        ...node(),
        nodes: {},
        querySelector(id) {
          return this.nodes[id];
        },
        replaceChildren() {
          this.html = '';
          this.nodes = {};
        },
        set innerHTML(html) {
          this.html = html;
          for (const [, id] of html.matchAll(/id="([^"]+)"/g))
            this.nodes['#' + id] = node();
        },
        get innerHTML() {
          return this.html;
        }
      };
    },
    council: () => councils[councilId],
    getIdentityScope: () => scope,
    getSessionEpoch: () => epoch
  });
  const query = (name) => panel.querySelector('#dispute-route-' + name);
  const show = (issue, stage) => {
    query('issue').value = issue;
    query('issue').events.change();
    query('stage').value = stage;
    query('stage').events.change();
    query('form').events.submit({preventDefault() {}});
    return query('result');
  };
  const click = (result, type = 'click') => {
    let prevented = false;
    result.events[type]({
      target: {closest: () => ({})},
      preventDefault() {
        prevented = true;
      }
    });
    return prevented;
  };
  return {
    ui,
    query,
    show,
    click,
    councils,
    panel: () => panel,
    identity: () => {
      scope = 'synthetic-b';
    },
    session: () => {
      epoch++;
    },
    council: () => {
      councilId = 'southwark';
    },
    expire: () => {
      now = '2027-01-06';
    }
  };
}
test('temporary form asks issue then stage, clears stale result and resets on reopen', () => {
  const h = harness();
  assert.equal(h.ui.open(), true);
  assert.match(h.panel().innerHTML, /does not save your answers/);
  assert.match(h.panel().innerHTML, /required disabled/);
  const result = h.show('ctr', 'review-rejected');
  assert.match(result.innerHTML, /council-tax-reduction-appeal/);
  assert.match(result.innerHTML, /Source checked 2026-12-06/);
  assert.match(result.innerHTML, /rel="noopener noreferrer"/);
  assert.equal(h.click(result), false);
  h.query('issue').value = 'service';
  h.query('issue').events.change();
  assert.equal(result.innerHTML, '');
  assert.equal(h.query('stage').value, '');
  assert.match(h.query('stage').innerHTML, /final-response/);
  h.ui.clear();
  assert.equal(h.panel().innerHTML, '');
  h.ui.open();
  assert.equal(h.query('issue').value, '');
  assert.equal(h.query('result').innerHTML, '');
});
for (const change of ['identity', 'session', 'council', 'expire']) {
  test(`${change} change blocks old links including alternate/context activation`, () => {
    for (const type of ['click', 'auxclick', 'contextmenu']) {
      const h = harness();
      h.ui.open();
      const result = h.show('service', 'final-response');
      h[change]();
      assert.equal(h.click(result, type), true);
      if (change === 'expire')
        assert.match(result.textContent, /guidance changed/);
      else assert.equal(h.panel().innerHTML, '');
    }
  });
}
test('modal closure, replaced modal and programmatic answer/config changes cannot follow old links', () => {
  for (const change of ['close', 'replace', 'answer', 'source']) {
    const h = harness();
    h.ui.open();
    const result = h.show('liability', 'review-rejected');
    if (change === 'close') h.ui.clear();
    if (change === 'replace') h.ui.open();
    if (change === 'answer') h.query('stage').value = 'not-requested';
    if (change === 'source')
      h.councils.newham.disputeRouteGuidance.liabilityTribunal.url =
        'javascript:alert(1)';
    assert.equal(h.click(result), true);
  }
});
test('labels and notes render as escaped text and invalid inputs do not become links', () => {
  const h = harness();
  h.councils.newham.name = '<img src=x onerror=synthetic()>';
  h.councils.newham.disputeRouteGuidance.complaintNotes = [
    '<script>synthetic()</script>'
  ];
  h.ui.open();
  assert.ok(!h.panel().innerHTML.includes('<img'));
  assert.match(h.panel().innerHTML, /&lt;img/);
  const result = h.show('service', 'stage-one-reply');
  assert.ok(!result.innerHTML.includes('<script>'));
  assert.match(result.innerHTML, /&lt;script/);
  h.show('<script>synthetic()</script>', '__proto__');
  assert.ok(!result.innerHTML.includes('href='));
});
