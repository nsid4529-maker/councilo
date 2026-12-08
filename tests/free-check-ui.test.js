import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {FREE_CHECK_TOPICS, freeCheckFields, createFreeCheck} from '../dist/free-check-model.js';
import {adviceFor} from '../dist/free-check-advice.js';
import {MAX_PRIVATE_CASE_FILE_BYTES} from '../dist/private-case-file.js';

const source = await readFile(new URL('../dist/free-check-ui.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../dist/free-check.html', import.meta.url), 'utf8');
const now = '2026-12-06';
const snapshot = value => JSON.parse(JSON.stringify(value));
const saved = (changes = {}) => ({version: 1, councilId: 'southwark', topic: 'wrong-start',
  fields: {actualStart: '2026-01-03', fullName: 'Synthetic Example'},
  draft: 'Synthetic saved letter edited by the resident.', checkedAt: now, ...changes});

function harness({encrypt = async () => ({synthetic: 'encrypted'}), decrypt = async () => saved()} = {}) {
  const nodes = new Map(), windowListeners = {}, transitions = [], downloads = [], copied = [], blobs = new Map();
  let networkCalls = 0, storageReads = 0, blobSerial = 0;
  class Node {
    constructor(tag) {this.tag = tag; this.children = []; this.listeners = {}; this.value = ''; this.checked = false; this.files = [];}
    set id(value) {this.nodeId = value; nodes.set(value, this);}
    get id() {return this.nodeId;}
    append(...children) {for (const child of children) {this.children.push(child); child.parent = this;}}
    prepend(child) {this.children.unshift(child); child.parent = this;}
    replaceChildren(...children) {this.children = []; this.append(...children);}
    addEventListener(kind, listener) {this.listeners[kind] = listener;}
    focus() {this.focused = true;}
    scrollIntoView() {this.scrolled = true;}
    remove() {if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);}
    click() {if (this.tag === 'a') downloads.push({filename: this.download, blob: blobs.get(this.href)});}
    reset() {nodes.get('free-council').value = ''; nodes.get('free-topic').value = '';}
  }
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {const node = new Node('div'); node.id = id;}
  nodes.get('help-kind').value = 'debt';
  class LocalURL extends URL {
    static createObjectURL(blob) {const url = 'blob:synthetic-' + ++blobSerial; blobs.set(url, blob); return url;}
    static revokeObjectURL(url) {blobs.delete(url);}
  }
  const window = {dispatchEvent(event) {transitions.push(snapshot(event.detail));}, confirm: () => true, addEventListener(kind, listener) {windowListeners[kind] = listener;}};
  const context = {window, URL: LocalURL, Blob, Intl, SyntaxError, CustomEvent: class {constructor(type, value) {this.type = type; this.detail = value.detail;}},
    document: {body: new Node('body'), querySelector: selector => nodes.get(selector.slice(1)), createElement: tag => new Node(tag)},
    navigator: {clipboard: {writeText: async text => {copied.push(text);}}},
    setTimeout() {}, FREE_CHECK_TOPICS, freeCheckFields, adviceFor, MAX_PRIVATE_CASE_FILE_BYTES,
    createFreeCheck: input => createFreeCheck(snapshot(input), {asOf: now}), arrangementToday: () => now,
    encryptCaseFile: encrypt, decryptCaseFile: decrypt,
    fetch() {networkCalls++; throw new Error('Unexpected network request');}
  };
  for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(context, name,
    {get() {storageReads++; throw new Error('Unexpected persistent storage access');}});
  vm.runInContext(source.replace(/^import .*?;\n/gm, '').replace(/^export /gm, ''), vm.createContext(context));
  const fire = async (id, kind) => {
    const node = nodes.get(id);
    assert(node, 'Missing UI node: ' + id);
    assert(node.listeners[kind], `Missing listener: ${id}.${kind}`);
    return node.listeners[kind]({target: node, preventDefault() {}});
  };
  const choose = async (council = 'newham', topic = 'wrong-start') => {
    nodes.get('free-council').value = council; await fire('free-council', 'change');
    nodes.get('free-topic').value = topic; await fire('free-topic', 'change');
    if (topic === 'wrong-start') {
      nodes.get('answer-billedFrom').value = '2026-01-01'; nodes.get('answer-actualStart').value = '2026-01-03';
    }
    await fire('free-form', 'submit');
    nodes.get('contact-fullName').value = 'Synthetic Resident'; nodes.get('contact-accountReference').value = 'SYNTHETIC-123';
    await fire('contact-fields', 'input'); await fire('free-form', 'submit');
  };
  const beforeUnloadWarns = () => {
    let prevented = false;
    windowListeners.beforeunload({preventDefault() {prevented = true;}});
    return prevented;
  };
  return {nodes, fire, choose, transitions, restore: context.restoreLetterScreen, downloads, copied, beforeUnloadWarns, networkCalls: () => networkCalls, storageReads: () => storageReads,
    openPrepared: context.openPreparedCheck, confirmClear:context.confirmClearLetter, clear:context.clearLetter, setConfirm: value => {window.confirm = () => value;}};
}

test('opening another plan letter preserves an edited draft when replacement is declined', async () => {
  const h = harness(); await h.choose();
  h.nodes.get('free-draft').value = 'Synthetic edited letter'; await h.fire('free-draft', 'input');
  h.setConfirm(false);
  assert.equal(h.openPrepared({council: 'newham', topic: 'recovery', helper: true}), false);
  assert.equal(h.nodes.get('free-draft').value, 'Synthetic edited letter');
  h.setConfirm(true);
  assert.equal(h.openPrepared({council: 'newham', topic: 'recovery', helper: true}), true);
  assert.equal(h.nodes.get('free-draft').value, '');
  assert.equal(h.nodes.get('free-council').value, 'newham');
  assert.match(h.nodes.get('helper-letter-note').textContent, /does not give permission/);
});

test('free check and reviewed letter work without an identity request or automatic persistence', async () => {
  const h = harness(); await h.choose();
  assert.equal(h.nodes.get('free-result').hidden, false);
  assert.match(h.nodes.get('result-title').textContent, /wrong date/);
  assert(h.nodes.get('free-draft').value.length > 100);
  await h.fire('download-letter', 'click');
  assert.equal(h.downloads.length, 0);
  assert.match(h.nodes.get('letter-status').textContent, /review box/);
  h.nodes.get('free-draft').value = 'Synthetic resident-edited letter'; await h.fire('free-draft', 'input');
  h.nodes.get('draft-reviewed').checked = true;
  await h.fire('copy-letter', 'click'); await h.fire('download-letter', 'click');
  assert.deepEqual(h.copied, ['Synthetic resident-edited letter']);
  assert.equal(await h.downloads[0].blob.text(), 'Synthetic resident-edited letter');
  assert.equal(h.networkCalls(), 0); assert.equal(h.storageReads(), 0);
  assert.match(html, /connect-src 'none'/);
  assert(!/localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest/.test(source));
});

test('result shows the estimate amount and changing answers revokes draft review', async () => {
  const h = harness(); await h.choose('newham', 'discounts');
  h.nodes.get('answer-household').value = 'one-adult'; h.nodes.get('answer-tenure').value = 'tenant';
  await h.fire('free-questions', 'input'); await h.fire('free-form', 'submit');
  assert.match(h.nodes.get('result-estimate').textContent, /£\d/);
  assert.match(h.nodes.get('result-estimate').textContent, /not your bill/);
  h.nodes.get('draft-reviewed').checked = true;
  h.nodes.get('contact-fullName').value = 'Synthetic New Name'; await h.fire('contact-fields', 'input');
  assert.equal(h.nodes.get('draft-reviewed').checked, false);
  await h.fire('download-letter', 'click'); assert.equal(h.downloads.length, 0);
  assert.match(h.nodes.get('letter-status').textContent, /Run the check again/);
});

test('invalid imported future dates and oversized files preserve the current unsaved draft', async () => {
  let reads = 0;
  const h = harness({decrypt: async () => saved({fields: {actualStart: '2099-01-01'}})});
  await h.choose(); h.nodes.get('free-draft').value = 'Keep my synthetic unsaved words'; await h.fire('free-draft', 'input');
  h.nodes.get('resume-file').files = [{size: MAX_PRIVATE_CASE_FILE_BYTES + 1, text() {reads++; throw new Error('Must not read');}}];
  await h.fire('resume-case', 'click'); assert.equal(reads, 0);
  h.nodes.get('resume-file').files = [{size: 2, text: async () => '{}'}];
  h.nodes.get('resume-passphrase').value = 'Synthetic passphrase'; await h.fire('resume-case', 'click');
  assert.match(h.nodes.get('resume-status').textContent, /future/);
  assert.equal(h.nodes.get('free-draft').value, 'Keep my synthetic unsaved words');
  assert.equal(h.nodes.get('free-council').value, 'newham');
  assert.equal(h.nodes.get('resume-passphrase').value, '');
  assert(h.beforeUnloadWarns());
});

test('successful import opens resident wording but clears review and passphrases before use', async () => {
  const h = harness(); await h.choose();
  h.nodes.get('resume-file').files = [{size: 2, text: async () => '{}'}];
  h.nodes.get('resume-passphrase').value = 'Synthetic passphrase';
  h.nodes.get('draft-reviewed').checked = true; await h.fire('resume-case', 'click');
  assert.equal(h.nodes.get('free-council').value, 'southwark');
  assert.equal(h.nodes.get('free-draft').value, saved().draft);
  assert.equal(h.nodes.get('draft-reviewed').checked, false);
  assert.equal(h.nodes.get('save-consent').checked, false);
  assert.equal(h.nodes.get('resume-passphrase').value, '');
  await h.fire('download-letter', 'click'); assert.equal(h.downloads.length, 0);
});

test('regenerating a draft during encryption cancels the stale download and preserves the unsaved warning', async () => {
  let finish;
  const h = harness({encrypt: () => new Promise(resolve => {finish = resolve;})});
  await h.choose(); h.nodes.get('free-draft').value = 'Synthetic edited draft before encryption'; await h.fire('free-draft', 'input');
  h.nodes.get('save-passphrase').value = 'Synthetic passphrase'; h.nodes.get('save-confirm').value = 'Synthetic passphrase';
  h.nodes.get('save-consent').checked = true;
  const saving = h.fire('save-case', 'click');
  assert(finish); assert.equal(h.nodes.get('save-passphrase').value, '');
  await h.fire('update-letter', 'click');
  h.nodes.get('save-consent').checked = true;
  finish({synthetic: 'encrypted'}); await saving;
  assert.equal(h.downloads.length, 0);
  assert.match(h.nodes.get('save-status').textContent, /case changed/);
  assert(h.beforeUnloadWarns());
});

test('starting an encrypted download does not assume the browser actually saved a file', async () => {
  const h = harness(); await h.choose();
  h.nodes.get('save-passphrase').value = 'Synthetic passphrase'; h.nodes.get('save-confirm').value = 'Synthetic passphrase';
  h.nodes.get('save-consent').checked = true; await h.fire('save-case', 'click');
  assert.equal(h.downloads.length, 1);
  assert.equal(h.downloads[0].filename, 'councilo-private-case.json');
  assert(h.beforeUnloadWarns(), 'Browser download cancellation must not suppress the only unsaved-work warning');
  assert.match(h.nodes.get('save-status').textContent, /started|check.*file/i);
});

test('clearing the tab removes answers, visible private text, file selections and passphrases', async () => {
  const h = harness(); await h.choose();
  h.nodes.get('contact-fullName').value = 'Synthetic Private Name'; await h.fire('contact-fields', 'input');
  for (const id of ['save-passphrase', 'save-confirm', 'resume-passphrase']) h.nodes.get(id).value = 'Synthetic password';
  await h.fire('clear-case', 'click');
  assert.equal(h.nodes.get('free-result').hidden, true);
  for (const id of ['contact-fullName', 'free-draft', 'save-passphrase', 'save-confirm', 'resume-passphrase', 'free-council', 'free-topic'])
    assert.equal(h.nodes.get(id).value, '', id);
  assert.equal(h.nodes.get('free-questions').children.length, 0);
  assert.equal(h.nodes.get('bill-proposals').children.length, 0);
  assert.equal(h.nodes.get('result-summary').textContent, '');
  assert.equal(h.nodes.get('result-steps').children.length, 0);
  assert(!h.beforeUnloadWarns());
});

test('a cleared letter cannot be restored by an already pending private case unlock',async()=>{
  let finish;const h=harness({decrypt:()=>new Promise(resolve=>{finish=resolve;})});
  await h.choose();
  h.nodes.get('resume-file').files=[{size:10,text:async()=>'{"synthetic":true}'}];
  h.nodes.get('resume-passphrase').value='Synthetic passphrase';
  const pending=h.fire('resume-case','click');await new Promise(setImmediate);
  assert.equal(h.confirmClear(),true);h.clear();finish(saved());await pending;
  assert.equal(h.nodes.get('contact-fullName').value,'');assert.equal(h.nodes.get('free-draft').value,'');
  assert.equal(h.restore('result'),false);assert(!h.beforeUnloadWarns());
});


test('letter screens keep questions, details and result separate and restore without regeneration', async () => {
  const h = harness();
  assert.equal(h.nodes.get('letter-questions-screen').hidden, false);
  assert.equal(h.nodes.get('letter-details-screen').hidden, true);
  assert.equal(h.nodes.get('free-result').hidden, true);
  assert.equal(h.restore('details'), false);
  h.openPrepared({council: 'southwark', topic: 'instalments'});
  h.nodes.get('answer-taxYear').value = '2026/27'; await h.fire('free-questions', 'input');
  await h.fire('free-form', 'submit');
  assert.equal(h.nodes.get('letter-questions-screen').hidden, true);
  assert.equal(h.nodes.get('letter-details-screen').hidden, false);
  assert.equal(h.nodes.get('letter-details-title').scrolled, true);
  await h.fire('letter-details-back', 'click');
  assert.deepEqual(h.transitions.at(-1), {screen: 'questions', back: true});
  assert.equal(h.nodes.get('answer-taxYear').value, '2026/27');
  await h.fire('free-form', 'submit');
  h.nodes.get('contact-fullName').value = 'Synthetic Resident';
  h.nodes.get('contact-accountReference').value = 'SYNTHETIC-456';
  await h.fire('contact-fields', 'input'); await h.fire('update-letter', 'click');
  assert.equal(h.nodes.get('free-form').hidden, true);
  assert.equal(h.nodes.get('free-result').hidden, false);
  assert.equal(h.nodes.get('result-title').focused, true);
  assert.equal(h.nodes.get('result-title').scrolled, true);
  assert.equal(h.nodes.get('letter-delivery').children[1].href,
    createFreeCheck({council: 'southwark', topic: 'instalments', fields: {}}, {asOf: now}).delivery.url);
  h.nodes.get('free-draft').value = 'Synthetic edited wording'; await h.fire('free-draft', 'input');
  h.nodes.get('draft-reviewed').checked = true;
  const transitions = h.transitions.length;
  assert.equal(h.restore('details'), true); assert.equal(h.restore('result'), true);
  assert.equal(h.nodes.get('free-draft').value, 'Synthetic edited wording');
  assert.equal(h.nodes.get('draft-reviewed').checked, true);
  assert.equal(h.transitions.length, transitions);
  assert(h.transitions.every(item => Object.keys(item).every(key => ['screen', 'back'].includes(key))));
  assert.equal(h.restore('unknown'), false);
});

test('blank previews label missing facts and cannot be copied or downloaded even after review', async () => {
  const h = harness(); h.openPrepared({council: 'newham', topic: 'wrong-start'});
  await h.fire('free-form', 'submit'); await h.fire('update-letter', 'click');
  assert.equal(h.nodes.get('free-result').hidden, false);
  assert.equal(h.nodes.get('letter-incomplete').hidden, false);
  assert.match(h.nodes.get('letter-incomplete').textContent, /Incomplete preview/);
  assert.equal(h.nodes.get('download-letter').disabled, true);
  assert.equal(h.nodes.get('copy-letter').disabled, true);
  h.nodes.get('draft-reviewed').checked = true;
  await h.fire('copy-letter', 'click'); await h.fire('download-letter', 'click');
  assert.equal(h.copied.length, 0); assert.equal(h.downloads.length, 0);
  assert.match(h.nodes.get('letter-status').textContent, /Complete the missing details/);
  await h.fire('letter-edit-answers', 'click');
  assert.equal(h.nodes.get('free-result').hidden, true);
  assert.equal(h.nodes.get('letter-questions-screen').hidden, false);
  h.nodes.get('answer-billedFrom').value = '2026-01-01'; h.nodes.get('answer-actualStart').value = '2026-01-03';
  await h.fire('free-questions', 'input'); await h.fire('free-form', 'submit');
  h.nodes.get('contact-fullName').value = 'Synthetic Resident'; h.nodes.get('contact-accountReference').value = 'SYNTHETIC-123';
  await h.fire('contact-fields', 'input'); await h.fire('update-letter', 'click');
  assert.equal(h.nodes.get('letter-incomplete').hidden, true);
  assert.equal(h.nodes.get('download-letter').disabled, false);
  h.nodes.get('draft-reviewed').checked = true; await h.fire('download-letter', 'click');
  assert.equal(h.downloads.length, 1);
});

test('declining regeneration returns to the edited letter and preserves changed-answer export guard', async () => {
  const h = harness(); await h.choose();
  h.nodes.get('free-draft').value = 'Synthetic wording to keep'; await h.fire('free-draft', 'input');
  await h.fire('letter-edit-answers', 'click');
  h.nodes.get('answer-billedFrom').value = '2026-01-02'; await h.fire('free-questions', 'input');
  await h.fire('free-form', 'submit'); h.setConfirm(false); await h.fire('update-letter', 'click');
  assert.equal(h.nodes.get('free-result').hidden, false);
  assert.equal(h.nodes.get('free-draft').value, 'Synthetic wording to keep');
  h.nodes.get('draft-reviewed').checked = true; await h.fire('download-letter', 'click');
  assert.equal(h.downloads.length, 0); assert.match(h.nodes.get('letter-status').textContent, /Run the check again/);
});


test('the local 12-payment link protects edited letters without reloading the page', async () => {
  const h = harness(); await h.choose();
  h.nodes.get('free-draft').value = 'Synthetic edited wording'; await h.fire('free-draft', 'input');
  h.setConfirm(false); await h.fire('instalments-entry', 'click');
  assert.equal(h.nodes.get('free-draft').value, 'Synthetic edited wording');
  assert.equal(h.nodes.get('free-topic').value, 'wrong-start');
  assert.equal(h.nodes.get('free-result').hidden, false);
  h.setConfirm(true); await h.fire('instalments-entry', 'click');
  assert.equal(h.nodes.get('free-topic').value, 'instalments');
  assert.equal(h.nodes.get('free-council').value, 'newham');
  assert.equal(h.nodes.get('letter-questions-screen').hidden, false);
  assert.equal(h.nodes.get('free-draft').value, '');
});
