import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../scripts/demo-client.js', import.meta.url), 'utf8');
class Node {
  constructor(tag, attributes = {}) {
    this.tag = tag; this.attributes = {...attributes}; this.dataset = {};
    this.children = []; this.listeners = {}; this.textContent = '';
    this.id = attributes.id || '';
    if (tag === 'button') this.disabled = false;
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  hasAttribute(name) {
    return Object.hasOwn(this.attributes, name) || (name === 'data-demo-blocked' && this.dataset.demoBlocked !== undefined);
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  matches(selectors) {
    return selectors.split(',').some(part => {
      const selector = part.trim();
      if (selector.startsWith('#')) return this.id === selector.slice(1);
      if (selector.startsWith('.')) return this.className === selector.slice(1);
      if (selector === 'a[href]') return this.tag === 'a' && this.hasAttribute('href');
      const attribute = /^\[([^=^]+)(\^?=\"([^\"]*)\")?\]$/.exec(selector);
      if (!attribute) throw new Error('Unsupported test selector: ' + selector);
      if (!attribute[2]) return this.hasAttribute(attribute[1]);
      const value = attribute[1] === 'id' ? this.id : this.getAttribute(attribute[1]);
      return attribute[2].startsWith('^') ? value?.startsWith(attribute[3]) : value === attribute[3];
    });
  }
  closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector) || null; }
  querySelector(selector) { return this.children.find(child => child.matches(selector)) || null; }
  prepend(child) { this.children.unshift(child); child.parent = this; }
  get childElementCount() { return this.children.length; }
  addEventListener(type, callback) { this.listeners[type] = callback; }
}
function harness() {
  const elements = [], listeners = {}, forwarded = [], opened = [];
  const add = (tag, attributes) => {const node = new Node(tag, attributes); elements.push(node); return node;};
  const status = add('small', {id: 'demo-status'}), reset = add('button', {id: 'demo-reset'});
  const enter = add('button', {'data-action': 'auth-open'});
  enter.textContent = 'Open my workspace';
  const dialog = add('div', {id: 'dialog-content'}); dialog.prepend(new Node('form'));
  const external = ['https://www.newham.gov.uk/', 'mailto:synthetic@example.test', 'tel:02000000000']
    .map(href => add('a', {href}));
  const auth = add('a', {href: '/auth/start', 'data-borough-auth': ''});
  const controls = [add('button', {form: 'borough-logout'}), add('button', {'data-action': 'legacy-migration'}),
    ...['connect-open-window', 'reminder-enable', 'reminder-test', 'capture-read'].map(id => add('button', {id}))];
  const local = ['#overview', '/__demo__/sample.pdf', 'blob:http://127.0.0.1:4174/sample']
    .map(href => add('a', {href}));
  local[1].setAttribute('download', 'synthetic-bill.pdf');
  let observer;
  const document = {
    body: new Node('body'),
    querySelector: selector => elements.find(element => element.matches(selector)) || null,
    querySelectorAll: selector => elements.filter(element => element.matches(selector)),
    createElement: tag => new Node(tag),
    addEventListener: (type, callback) => {listeners[type] = callback;}
  };
  const window = {open: (...args) => opened.push(args), postMessage: (...args) => forwarded.push(args)};
  const runtime = vm.createContext({document, window, URL,
    location: {origin: 'http://127.0.0.1:4174', href: 'http://127.0.0.1:4174/'},
    MutationObserver: class {constructor(callback) {observer = callback;} observe() {}}
  });
  vm.runInContext(source, runtime);
  const event = (type, target) => {
    const calls = {prevented: false, stopped: false};
    listeners[type]({target, preventDefault() {calls.prevented = true;}, stopImmediatePropagation() {calls.stopped = true;}});
    return calls;
  };
  return {add, window, status, reset, enter, dialog, external, auth, controls, local, forwarded, opened,
    event, ready: () => listeners.DOMContentLoaded(), mutate: () => observer()};
}

test('actual demo client blocks windows and extension bridge before app initialization', () => {
  const h = harness();
  assert.equal(h.window.open('https://www.newham.gov.uk/', '_blank'), null);
  assert.deepEqual(h.opened, []);
  h.window.postMessage({type: 'BOROUGH_AGENT_START', payload: {synthetic: true}}, '*');
  h.window.postMessage({type: 'BOROUGH_EXTENSION_PING'}, '*');
  assert.deepEqual(h.forwarded, []);
  assert.match(h.status.textContent, /No council connections/);
  const ordinary = {type: 'ordinary-local-message'};
  h.window.postMessage(ordinary, 'http://127.0.0.1:4174');
  assert.deepEqual(h.forwarded, [[ordinary, 'http://127.0.0.1:4174']]);
});

test('actual client sanitizes external/auth links, blocks unsafe controls and preserves local downloads', () => {
  const h = harness(); h.ready();
  for (const node of [...h.external, h.auth]) {
    assert.equal(node.getAttribute('href'), null);
    assert.equal(node.getAttribute('aria-disabled'), 'true');
    for (const type of ['click', 'auxclick']) assert.deepEqual(h.event(type, node), {prevented: true, stopped: true});
  }
  for (const control of h.controls) {
    assert.equal(control.disabled, true);
    assert.deepEqual(h.event('click', control), {prevented: true, stopped: true});
  }
  for (const node of h.local) {
    assert(node.getAttribute('href'));
    assert.deepEqual(h.event('click', node), {prevented: false, stopped: false});
  }
  assert.equal(h.local[1].getAttribute('download'), 'synthetic-bill.pdf');
  const lateLink = h.add('a', {href: 'https://www.southwark.gov.uk/'});
  assert.deepEqual(h.event('auxclick', lateLink), {prevented: true, stopped: true});
  h.mutate(); assert.equal(lateLink.getAttribute('href'), null);
  assert.deepEqual(h.event('submit', new Node('form', {action: 'https://www.newham.gov.uk/'})), {prevented: true, stopped: true});
  assert.deepEqual(h.event('submit', new Node('form')), {prevented: false, stopped: false});
});

test('demo labels the real workspace entry and adds one memory-only notice per rendered modal', () => {
  const h = harness(); h.ready(); h.mutate(); h.mutate();
  assert.equal(h.enter.textContent, 'Open demo workspace');
  assert.deepEqual(h.event('click', h.enter), {prevented: false, stopped: false});
  assert.equal(h.dialog.children.filter(node => node.className === 'demo-dialog-note').length, 1);
  assert.match(h.dialog.children[0].textContent, /saves stay in memory/);
  h.dialog.children = [new Node('form')]; h.mutate();
  assert.equal(h.dialog.children.filter(node => node.className === 'demo-dialog-note').length, 1);
});
