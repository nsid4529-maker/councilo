import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {escapeHTML} from '../dist/model.js';
import {guidanceStatus} from '../dist/guidance-status.js';
import {HARDSHIP_REQUEST_GUIDANCE} from '../dist/council-hardship-guidance.js';
import {freshHardshipRequest, validHardshipRequest, hardshipRequestDraft, hardshipRequestCase} from '../dist/hardship-request.js';
const source = stripImports(fs.readFileSync(new URL('../dist/hardship-request-ui.js', import.meta.url), 'utf8')).replace('export function initHardshipRequest', 'function initHardshipRequest');
const item = () => ({id: 'synthetic-69', title: '<img src=x onerror=bad()>', deadline: '2026-12-08', status: 'Needs you', logs: [{date: '2026-12-01', text: 'Original'}]});
const deferred = () => { let resolve; const promise = new Promise(r => resolve = r); return {promise, resolve}; };
function harness({save, loadProfile, guidance, asOf = '2026-12-06', record = item()} = {}) {
  let panel, selected = 'newham', scope = 'a'.repeat(64), epoch = 1, current = structuredClone(record), consent = false;
  const copies = [], saves = [], toasts = [];
  const node = () => ({value: '', checked: false, disabled: false, textContent: '', events: {}, addEventListener(type, fn) { this.events[type] = fn; }});
  const makePanel = () => ({isConnected: true, nodes: {}, links: [], querySelector(id) { return this.nodes[id]; }, querySelectorAll() { return this.links; }, replaceChildren() { this.html = ''; this.nodes = {}; this.cleared = true; }, set innerHTML(html) { this.html = html; for (const [, id] of html.matchAll(/id="([^"]+)"/g)) this.nodes['#' + id] = node(); this.links = [node()]; }, get innerHTML() { return this.html; }});
  const runtime = vm.createContext({escape: escapeHTML, guidanceStatus: value => guidanceStatus(value, {asOf}), arrangementToday: () => '2026-12-06', freshHardshipRequest, validHardshipRequest, hardshipRequestDraft, hardshipRequestCase, structuredClone, URL,
    document: {querySelector: () => panel}, navigator: {clipboard: {writeText: async draft => copies.push(draft)}}});
  vm.runInContext(source, runtime);
  const flow = runtime.initHardshipRequest({modal() { if (panel) panel.isConnected = false; panel = makePanel(); }, council: () => ({id: selected, name: selected, hardshipRequestGuidance: guidance || HARDSHIP_REQUEST_GUIDANCE[selected]}), getIdentityScope: () => scope, getSessionEpoch: () => epoch, getCurrentCase: id => current?.id === id ? structuredClone(current) : null, getStorageConsent: () => consent, loadProfile, toast: text => toasts.push(text),
    onSave: async (value, draft, meta) => { saves.push({value, draft, meta}); const ok = save ? await save(value, draft, meta) : true; if (ok) { current = hardshipRequestCase(current, value, draft, meta.preparedOn); consent = meta.storageConsent; } return ok; }});
  return {flow, copies, saves, toasts, get panel() {return panel;}, get current() {return current;}, q: id => panel.querySelector('#hardship-' + id),
    open: () => flow.open(current), prepare: () => panel.querySelector('#hardship-form').events.submit({preventDefault() {}}),
    switchCouncil: () => {selected = selected === 'newham' ? 'southwark' : 'newham';}, switchIdentity: () => {scope = 'b'.repeat(64);}, switchEpoch: () => {epoch++;},
    changeCase: () => {current.title = 'Changed';}, changeConsent: () => {consent = !consent;}};
}
test('escaped modal makes unanswered facts explicit and requires exact review before copy/save', async () => {
  const h = harness(); assert.equal(h.open(), true);
  assert.match(h.panel.innerHTML, /&lt;img/); assert.doesNotMatch(h.panel.innerHTML, /<img/);
  h.prepare(); assert.match(h.q('draft').value, /not yet been recorded/);
  await h.q('copy').events.click(); assert.equal(h.copies.length, 0);
  h.q('draft').value = 'Reviewed synthetic request'; h.q('reviewed').checked = true;
  await h.q('copy').events.click(); assert.deepEqual(h.copies, ['Reviewed synthetic request']); assert.equal(h.saves.length, 0);
  await h.q('save').events.click(); assert.equal(h.saves.length, 1); assert.equal(h.current.logs.length, 2);
  assert.equal(h.current.logs[0].text, 'Original'); assert.match(h.q('error').textContent, /tab only/);
});
test('changed answers require regeneration and existing wording cannot be silently replaced', async () => {
  const h = harness(); h.open(); h.prepare(); h.q('draft').value = 'My wording'; h.q('reason').value = 'income'; h.q('reviewed').checked = true;
  await h.q('save').events.click(); assert.equal(h.saves.length, 0);
  h.prepare(); assert.equal(h.q('draft').value, 'My wording'); assert.match(h.q('error').textContent, /Confirm replacement/);
  h.q('replace').checked = true; h.prepare(); assert.match(h.q('draft').value, /My income has reduced/); assert.equal(h.q('reviewed').checked, false);
});
test('identity, council, epoch, case and consent changes reject old actions', async () => {
  for (const action of ['switchIdentity', 'switchCouncil', 'switchEpoch', 'changeCase', 'changeConsent']) {
    const h = harness(); h.open(); h.prepare(); h.q('reviewed').checked = true; const click = h.q('save').events.click; h[action](); await click(); assert.equal(h.saves.length, 0, action);
    if (action.startsWith('switch')) assert.equal(h.panel.cleared, true, action);
  }
});
test('modal clear and detached modal reject retained handlers', async () => {
  for (const clear of [true, false]) {
    const h = harness(); h.open(); h.prepare(); h.q('reviewed').checked = true; const click = h.q('copy').events.click;
    if (clear) h.flow.clear(); else h.panel.isConnected = false;
    await click(); assert.equal(h.copies.length, 0);
  }
});
test('save failure preserves edits and pending save cannot update another council modal', async () => {
  const h = harness({save: async () => false}); h.open(); h.prepare(); h.q('reviewed').checked = true;
  const draft = h.q('draft').value; await h.q('save').events.click(); assert.equal(h.q('draft').value, draft); assert.match(h.q('error').textContent, /not kept/);
  const wait = deferred(), other = harness({save: () => wait.promise}); other.open(); other.prepare(); other.q('reviewed').checked = true; const pending = other.q('save').events.click();
  other.switchCouncil(); other.flow.clear(); other.open(); const replacement = other.panel; wait.resolve(false); await pending; assert.equal(replacement.querySelector('#hardship-error').textContent, '');
});
test('newer edits during save remain unsaved and review resets on input', async () => {
  const wait = deferred(), h = harness({save: () => wait.promise}); h.open(); h.prepare(); h.q('reviewed').checked = true;
  const pending = h.q('save').events.click(); h.q('draft').value = 'Newer wording'; h.q('form').events.input({target: h.q('draft')});
  wait.resolve(true); await pending; assert.equal(h.q('draft').value, 'Newer wording'); assert.equal(h.q('reviewed').checked, false); assert.match(h.q('error').textContent, /newer edits/);
});
test('expired guidance and hostile/cross-council routes cannot look like current verified instructions', () => {
  const h = harness({asOf: '2027-01-06', guidance: {...HARDSHIP_REQUEST_GUIDANCE.newham, note: 'STALE RULE', routes: [
    {label: 'Bad', url: 'javascript:alert(1)'}, {label: 'Other council', url: 'https://www.southwark.gov.uk/'}, {label: 'Credentials', url: 'https://user@www.newham.gov.uk/'}, {label: 'Safe <label>', url: 'https://www.newham.gov.uk/'}]}});
  h.open(); assert.doesNotMatch(h.panel.innerHTML, /STALE RULE|javascript:|Other council|user@/); assert.match(h.panel.innerHTML, /Source review is due/); assert.match(h.panel.innerHTML, /Safe &lt;label&gt;/);
});
test('Southwark route remains distinct from its closed Hardship Fund', () => {
  const h = harness(); h.switchCouncil(); h.open(); h.prepare(); assert.match(h.panel.innerHTML, /Hardship Fund is closed/); assert.match(h.q('draft').value, /Section 13A Application/); assert.doesNotMatch(h.q('draft').value, /Hardship Fund/);
});
test('expired or future Southwark sources never repeat the fund closure as current', () => {
  for (const asOf of ['2027-01-06', '2027-02-01', '2026-12-05']) {
    const h = harness({asOf}); h.switchCouncil(); h.open();
    assert.doesNotMatch(h.panel.innerHTML, /Hardship Fund is closed/);
    assert.match(h.panel.innerHTML, /Check current availability directly/);
    assert.match(h.panel.innerHTML, /sources to recheck/);
    h.prepare(); assert.match(h.q('draft').value, /not sent/);
  }
});
const profile = () => ({identityScope: 'a'.repeat(64), councilId: 'newham', revision: 'rev-1', fields: {fullName: 'Synthetic Person', address: '1 Example Road', postcode: 'E1 1AA', accountReference: 'SYNTHETIC-69'}});
test('saved profile requires matched council, identity, revision and bounded fields', async () => {
  for (const changed of [{}, {councilId: 'southwark'}, {identityScope: 'b'.repeat(64)}, {revision: ''}, {fields: {...profile().fields, accountReference: 'a'.repeat(31)}}]) {
    const h = harness({loadProfile: async () => ({...profile(), ...changed})}); h.open(); await h.q('profile').events.click();
    assert.equal(h.q('accountReference').value, Object.keys(changed).length ? '' : 'SYNTHETIC-69');
  }
});
test('profile reply cannot cross identity/council boundaries or overwrite edits made while loading', async () => {
  for (const action of ['switchIdentity', 'switchCouncil', 'edit']) {
    const wait = deferred(), h = harness({loadProfile: () => wait.promise}); h.open(); const old = h.panel; const pending = h.q('profile').events.click();
    if (action === 'edit') h.q('accountReference').value = 'Newer'; else h[action]();
    wait.resolve(profile()); await pending;
    if (action === 'edit') assert.equal(h.q('accountReference').value, 'Newer'); else assert.equal(old.cleared, true);
  }
});
test('full log prevents save without blocking reviewed copy', async () => {
  const h = harness({record: {...item(), logs: Array.from({length: 200}, () => item().logs[0])}}); h.open(); h.prepare(); h.q('reviewed').checked = true;
  await h.q('save').events.click(); assert.equal(h.saves.length, 0); assert.match(h.q('error').textContent, /full/);
  await h.q('copy').events.click(); assert.equal(h.copies.length, 1);
});
test('partial or missing saved profiles are supported without replacing typed answers', async () => {
  const h = harness({loadProfile: async () => ({...profile(), fields: {accountReference: 'SYNTHETIC-PARTIAL', address: '1 Synthetic Road\r\nLondon\rUK'}})});
  h.open(); h.q('fullName').value = 'Keep my typed name'; await h.q('profile').events.click();
  assert.equal(h.q('fullName').value, 'Keep my typed name');
  assert.equal(h.q('accountReference').value, 'SYNTHETIC-PARTIAL');
  assert.equal(h.q('address').value, '1 Synthetic Road, London, UK');
  assert.equal(h.q('postcode').value, '');
  const empty = harness({loadProfile: async () => ({...profile(), revision: null, fields: {}})});
  empty.open(); await empty.q('profile').events.click(); assert.match(empty.q('error').textContent, /No saved details/);
});
test('saved profile fills unchanged blank fields only while preserving typed and in-flight edits', async () => {
  const wait = deferred(), h = harness({loadProfile: () => wait.promise}); h.open(); h.q('fullName').value = 'Keep typed name';
  const pending = h.q('profile').events.click(); h.q('address').value = 'Address typed while loading'; wait.resolve(profile()); await pending;
  assert.equal(h.q('fullName').value, 'Keep typed name'); assert.equal(h.q('address').value, 'Address typed while loading');
  assert.equal(h.q('accountReference').value, 'SYNTHETIC-69'); assert.equal(h.q('postcode').value, 'E1 1AA');
});
