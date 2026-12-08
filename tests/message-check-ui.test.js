import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {escapeHTML} from '../dist/model.js';
import {checkCouncilMessage} from '../dist/message-check.js';
import {COUNCIL_MESSAGE_GUIDANCE, MESSAGE_REPORT_GUIDANCE} from '../dist/council-message-guidance.js';
const source = stripImports(fs.readFileSync(new URL('../dist/message-check-ui.js', import.meta.url), 'utf8'))
  .replace('export function initMessageCheck', 'function initMessageCheck');
function harness() {
  let scope = 'synthetic-a', epoch = 1, councilId = 'newham';
  const node = () => ({value: '', textContent: '', children: [], events: {},
    addEventListener(event, handler) {this.events[event] = handler;}, append(child) {this.children.push(child);},
    replaceChildren() {this.children = []; this.textContent = '';}});
  const input = node(), output = node(), form = node(), routes = node();
  const nodes = {'#message-check-input': input, '#message-check-result': output, '#message-check-form': form, '#message-check-routes': routes};
  const panel = {...node(), isConnected: true, innerHTML: '', querySelector: id => nodes[id],
    replaceChildren() {this.innerHTML = ''; output.replaceChildren(); routes.replaceChildren();}};
  const runtime = vm.createContext({escape: escapeHTML, checkCouncilMessage: (id, text) => checkCouncilMessage(id, text, {asOf: '2026-12-06'}),
    COUNCIL_MESSAGE_GUIDANCE, MESSAGE_REPORT_GUIDANCE,
    fetch: () => {throw new Error('No network allowed');}, localStorage: {setItem() {throw new Error('No persistence allowed');}},
    document: {querySelector: () => panel, createElement: node}});
  vm.runInContext(source + '\nglobalThis.init = initMessageCheck;', runtime);
  const flow = runtime.init({modal() {}, council: () => ({id: councilId}), getIdentityScope: () => scope, getSessionEpoch: () => epoch});
  flow.open();
  return {flow, input, output, panel, routes, submit: () => form.events.submit({preventDefault() {}}),
    scope: () => {scope = 'synthetic-b';}, epoch: () => {epoch++;}, council: () => {councilId = 'southwark';}};
}

test('incoming tokens stay out of rendered content and links; edits clear previous results', () => {
  const h = harness();
  assert.match(h.panel.innerHTML, /data-ephemeral-message-check/);
  h.input.value = 'https://newham.gov.uk/secret-path?token=secret-token#secret-fragment'; h.submit();
  assert.match(h.output.children.map(p => p.textContent).join(' '), /not verification/);
  assert(!JSON.stringify(h.output.children).includes('secret'));
  assert.deepEqual(h.routes.children.map(p => p.children[0].href), [COUNCIL_MESSAGE_GUIDANCE.newham.home, COUNCIL_MESSAGE_GUIDANCE.newham.source, MESSAGE_REPORT_GUIDANCE]);
  for (const p of h.routes.children) assert.equal(p.children[0].rel, 'noopener noreferrer');
  h.input.value = '<script>secret</script>'; h.input.events.input();
  assert.equal(h.output.children.length, 0); h.submit();
  assert(!JSON.stringify(h.output.children).includes('<script>'));
});

test('identity, council, session, close and detached modal cannot reuse pasted link', () => {
  for (const change of [h => h.scope(), h => h.council(), h => h.epoch(), h => h.flow.clear(), h => h.panel.isConnected = false]) {
    const h = harness(); h.input.value = 'https://newham.gov.uk/private?token=synthetic'; change(h); h.submit();
    assert.equal(h.output.children.length, 0);
    assert.equal(h.input.value, '');
  }
  const h = harness(); h.input.value = 'https://newham.gov.uk/'; h.scope(); h.input.events.input();
  assert.equal(h.panel.innerHTML, ''); assert.equal(h.input.value, '');
});

test('independent council links also refuse a stale council or resident context', () => {
  for (const change of [h => h.scope(), h => h.council(), h => h.epoch()]) {
    const h = harness(), link = h.routes.children[0].children[0];
    h.input.value = 'https://newham.gov.uk/?token=synthetic'; change(h);
    let prevented = false; link.events.click({preventDefault() {prevented = true;}});
    assert.equal(prevented, true); assert.equal(h.input.value, '');
  }
});
