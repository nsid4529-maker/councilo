import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {FREE_CHECK_TOPICS, freeCheckFields, createFreeCheck} from '../dist/free-check-model.js';
import {adviceFor} from '../dist/free-check-advice.js';
const source = await readFile(new URL('../dist/free-check-ui.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../dist/free-check.html', import.meta.url), 'utf8');
function harness(query = '') {
  const nodes = new Map(), copied = [];
  class Node {
    constructor(tag) {this.tag = tag; this.children = []; this.listeners = {}; this.value = ''; this.checked = false; this.files = []; this.open = false;}
    set id(id) {nodes.set(id, this); this.nodeId = id;}
    get id() {return this.nodeId;}
    append(...children) {this.children.push(...children);}
    prepend(child) {this.children.unshift(child);}
    replaceChildren(...children) {this.children = children;}
    addEventListener(kind, fn) {this.listeners[kind] = fn;}
    focus() {this.focused = true;}
    scrollIntoView() {this.scrolled = true;}
    reset() {nodes.get('free-council').value = ''; nodes.get('free-topic').value = '';}
  }
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {const node = new Node('div'); node.id = id;}
  nodes.get('help-kind').value = 'debt';
  const context = {URL, Intl, Date, CustomEvent: class {constructor(type, value) {this.type = type; this.detail = value.detail;}}, FREE_CHECK_TOPICS, freeCheckFields, adviceFor,
    createFreeCheck: value => createFreeCheck(JSON.parse(JSON.stringify(value)), {asOf: '2026-12-06'}),
    window: {location: {href: `https://borough.synthetic.test/free-check.html${query}`}, confirm: () => true, addEventListener() {}, dispatchEvent() {}},
    document: {querySelector: selector => nodes.get(selector.slice(1)), createElement: tag => new Node(tag)},
    navigator: {clipboard: {writeText: async value => copied.push(value)}}, arrangementToday: () => '2026-12-06'};
  vm.runInNewContext(source.replace(/^import .*?;\n/gm, '').replace(/^export /gm, ''), context);
  return {nodes, copied, fire: async (id, kind) => nodes.get(id).listeners[kind]({preventDefault() {}})};
}

test('a phone-ready instalment link goes to the existing letter without an account reference', async () => {
  for (const council of ['newham', 'southwark']) {
    const h = harness(`?topic=instalments&council=${council}&accountReference=DO-NOT-COPY&fullName=DO-NOT-COPY`);
    assert.equal(h.nodes.get('free-council').value, council); assert.equal(h.nodes.get('free-topic').value, 'instalments');
    assert.equal(h.nodes.get('contact-accountReference').value, ''); assert.equal(h.nodes.get('contact-fullName').value, '');
    await h.fire('free-form', 'submit');
    assert.equal(h.nodes.get('letter-details-screen').hidden, false);
    await h.fire('free-form', 'submit');
    assert.match(h.nodes.get('result-title').textContent, /twelve monthly instalments/);
    assert(!h.nodes.get('free-draft').value.includes('Council Tax year:'), 'Unknown tax year must not be assumed');
    assert.match(h.nodes.get('letter-incomplete').textContent, /Incomplete preview/);
    assert(!h.nodes.get('free-draft').value.includes('DO-NOT-COPY'));
    await h.fire('copy-instalments-link', 'click');
    assert.equal(h.copied[0], `https://borough.synthetic.test/free-check.html?topic=instalments&council=${council}#check-title`);
  }
});
test('missing, duplicate or unsupported councils cannot silently select one', async () => {
  for (const query of ['?topic=instalments', '?topic=instalments&council=lambeth', '?topic=instalments&council=newham&council=southwark']) {
    const h = harness(query); assert.equal(h.nodes.get('free-council').value, '');
    assert.match(h.nodes.get('entry-status').textContent, /Choose Newham or Southwark/);
    await h.fire('free-form', 'submit'); assert.match(h.nodes.get('free-error').textContent, /Check the council/);
    assert.equal(h.nodes.get('contact-accountReference').value, '');
  }
  for (const query of ['?topic=instalments&topic=recovery', '?topic=<script>alert(1)</script>', '?topic=recovery'])
    assert.equal(harness(query).nodes.get('free-topic').value, '');
});
test('direct link changes with council but never includes entered details or original query data', async () => {
  const h = harness('?topic=instalments&council=newham&secret=synthetic-private');
  h.nodes.get('contact-accountReference').value = 'PRIVATE-123';
  h.nodes.get('free-council').value = 'southwark'; await h.fire('free-council', 'change');
  await h.fire('copy-instalments-link', 'click');
  assert.deepEqual(h.copied, ['https://borough.synthetic.test/free-check.html?topic=instalments&council=southwark#check-title']);
  assert.equal(h.nodes.get('contact-accountReference').value, '');
});
test('urgent call routes reuse verified advice contacts before council selection and Bengali only opens help', () => {
  const h = harness('?lang=bn'); const national = adviceFor('newham', 'summons')[0];
  assert.equal(h.nodes.get('bengali-help').open, true); assert.equal(h.nodes.get('urgent-help').open, true);
  assert.equal(h.nodes.get('free-council').value, ''); assert.equal(h.nodes.get('free-topic').value, '');
  assert.equal(h.nodes.get('urgent-links').children[0].href, `tel:${national.phone.replace(/\s/g, '')}`);
  assert.equal(h.nodes.get('bengali-advice-call').href, `tel:${national.phone.replace(/\s/g, '')}`);
  assert.match(html, /Bengali urgent-help summary only. Questions and letters remain in English/);
  assert.match(html, /lang="bn"/); assert.match(html, /it is not guaranteed/);
  assert(html.indexOf('id="urgent-help"') < html.indexOf('id="free-form"'));
  assert(!/fetch\(|XMLHttpRequest|translation\.google|translate\.google/.test(source));
});
test('notice date is shown exactly as entered, is never an inferred deadline and clears with the tab', async () => {
  const h = harness(); h.nodes.get('notice-date').value = '2026-12-07'; await h.fire('notice-date', 'input');
  assert.match(h.nodes.get('notice-date-status').textContent, /2026-12-07/);
  assert.match(h.nodes.get('notice-date-status').textContent, /no deadline has been calculated/);
  h.nodes.get('notice-date').value = '2026-02-30'; await h.fire('notice-date', 'input');
  assert.match(h.nodes.get('notice-date-status').textContent, /Check the date on the original/);
  await h.fire('clear-case', 'click'); assert.equal(h.nodes.get('notice-date').value, '');
  assert.equal(h.nodes.get('notice-date-status').textContent, '');
  assert.match(html, /not included in a saved case/);
});

test('urgent help is compact by default and both navigation links open the intended sections', async () => {
  const h = harness(); assert.equal(h.nodes.get('urgent-help').open, false);
  assert.match(html, /<details id="urgent-help" class="card">\s*<summary>Court or enforcement date coming up\? Get human help now<\/summary>/);
  await h.fire('urgent-help-link', 'click'); assert.equal(h.nodes.get('urgent-help').open, true);
  assert.equal(h.nodes.get('bengali-help').open, false);
  h.nodes.get('urgent-help').open = false; await h.fire('bengali-help-link', 'click');
  assert.equal(h.nodes.get('urgent-help').open, true); assert.equal(h.nodes.get('bengali-help').open, true);
});
