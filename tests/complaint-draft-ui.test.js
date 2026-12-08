import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripImports} from './helpers/source-code.js';
import {prepareServiceComplaint} from '../dist/complaint-draft.js';
import {escapeHTML} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';
import {
  freshCorrespondence,
  appendComplaintEvent
} from '../dist/correspondence-model.js';
const source = stripImports(
  fs.readFileSync(
    new URL('../dist/complaint-draft-ui.js', import.meta.url),
    'utf8'
  )
).replace('export function initComplaintDraft', 'function initComplaintDraft');
const sample = () => ({
  id: 'synthetic-98',
  title: 'Synthetic unanswered enquiry',
  status: 'Awaiting council',
  deadline: '2026-12-08',
  logs: [
    {date: '2026-12-01', text: '<img src=x onerror=synthetic()> original note'}
  ],
  issue: {
    facts: {
      intent: 'follow-up',
      what: 'Unanswered synthetic enquiry',
      reference: 'SYNTHETIC'
    },
    draft: 'Keep saved draft'
  },
  correspondence: freshCorrespondence()
});
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return {promise, resolve, reject};
};
function harness({copy = async () => {}, item = sample()} = {}) {
  let panel,
    identity = 'a'.repeat(64),
    epoch = 1,
    councilId = 'newham',
    current = structuredClone(item);
  const copies = [],
    messages = [];
  const node = () => ({
    value: '',
    checked: false,
    disabled: false,
    isConnected: true,
    textContent: '',
    events: {},
    addEventListener(name, fn) {
      this.events[name] = fn;
    }
  });
  function makePanel() {
    return {
      isConnected: true,
      nodes: {},
      querySelector(selector) {
        return this.nodes[selector];
      },
      replaceChildren() {
        this.nodes = {};
        this.html = '';
        this.cleared = true;
      },
      set innerHTML(html) {
        this.html = html;
        this.nodes = {};
        for (const [, id] of html.matchAll(/id="([^"]+)"/g))
          this.nodes['#' + id] = node();
        this.nodes['#complaint-stage'].value = 'stage-1';
        this.nodes['#complaint-earlier'].disabled = true;
      },
      get innerHTML() {
        return this.html;
      }
    };
  }
  const runtime = vm.createContext({
    escape: escapeHTML,
    prepareServiceComplaint: (...args) =>
      prepareServiceComplaint(args[0], args[1], {
        ...args[2],
        asOf: '2026-12-05'
      }),
    structuredClone,
    document: {querySelector: () => panel},
    navigator: {
      clipboard: {
        writeText: async text => {
          copies.push(text);
          await copy(text);
        }
      }
    }
  });
  vm.runInContext(source, runtime);
  const flow = runtime.initComplaintDraft({
    modal() {
      if (panel) panel.isConnected = false;
      panel = makePanel();
    },
    council: () => COUNCILS[councilId],
    getIdentityScope: () => identity,
    getSessionEpoch: () => epoch,
    getCurrentCase: id =>
      id === current?.id ? structuredClone(current) : null,
    toast: text => messages.push(text)
  });
  const q = id => panel.nodes['#complaint-' + id];
  return {
    flow,
    copies,
    messages,
    get panel() {
      return panel;
    },
    get item() {
      return current;
    },
    q,
    open: () => flow.open(current),
    edit: (id, value) => {
      const target = q(id);
      if (typeof value === 'boolean') target.checked = value;
      else target.value = value;
      q('form').events.input({target});
      if (id === 'stage') target.events.change();
    },
    generate: () => q('form').events.submit({preventDefault() {}}),
    copy: () => q('copy').events.click(),
    setScope: value => (identity = value),
    setEpoch: () => epoch++,
    setCouncil: value => (councilId = value),
    setCase: value => (current = value)
  };
}
test('actual form generates escaped context and reviewed editable copy without changing the saved case', async () => {
  const h = harness();
  const before = structuredClone(h.item);
  h.open();
  h.generate();
  assert.match(h.q('text').value, /service complaint/);
  assert.match(h.q('context').innerHTML, /&lt;img/);
  assert.doesNotMatch(h.q('context').innerHTML, /<img/);
  await h.copy();
  assert.equal(h.copies.length, 0);
  h.edit('text', 'My independently edited synthetic wording.');
  h.edit('reviewed', true);
  await h.copy();
  assert.deepEqual(h.copies, ['My independently edited synthetic wording.']);
  assert.match(h.q('error').textContent, /not been sent or saved/);
  assert.deepEqual(h.item, before);
});
test('draft regeneration requires explicit replacement and changed preparation choices require regeneration', async () => {
  const h = harness();
  h.open();
  h.generate();
  h.edit('text', 'Keep these resident edits');
  h.edit('reason', 'A changed service concern');
  h.generate();
  assert.equal(h.q('text').value, 'Keep these resident edits');
  assert.match(h.q('error').textContent, /Confirm replacement/);
  h.edit('reviewed', true);
  await h.copy();
  assert.equal(h.copies.length, 0);
  h.edit('replace', true);
  h.generate();
  assert.match(h.q('text').value, /changed service concern/);
  assert.equal(h.q('reviewed').checked, false);
  assert.equal(h.q('replace').checked, false);
});
test('stage-two selector requires actual service history and multiple requests require exact selection', () => {
  const item = sample();
  for (let n = 1; n <= 2; n++)
    item.correspondence = appendComplaintEvent(
      item.correspondence,
      {
        track: 'service',
        recipient: 'Synthetic team',
        event: {
          id: `0000000${n}-1111-4111-8111-111111111111`,
          kind: 'sent',
          stage: 'stage-1',
          date: '2026-12-01',
          reference: 'SYNTHETIC-' + n,
          note: 'Original complaint ' + n,
          relatedId: '',
          promisedDate: ''
        }
      },
      '2026-12-05'
    );
  const h = harness({item});
  h.open();
  h.edit('stage', 'stage-2');
  assert.equal(h.q('earlier').disabled, false);
  h.generate();
  assert.match(h.q('error').textContent, /Choose the exact/);
  h.edit('earlier', item.correspondence.complaint.events[1].id);
  h.generate();
  assert.match(h.q('text').value, /reference SYNTHETIC-2/);
  assert.match(h.q('text').value, /Original complaint 2/);
  const empty = harness();
  empty.open();
  empty.edit('stage', 'stage-2');
  empty.generate();
  assert.match(empty.q('error').textContent, /Record the actual/);
});
test('scope, epoch, council and unchanged-case guards reject generation and copy', async () => {
  for (const change of [
    h => h.setScope('b'.repeat(64)),
    h => h.setEpoch(),
    h => h.setCouncil('southwark')
  ]) {
    const h = harness();
    h.open();
    h.generate();
    h.edit('reviewed', true);
    change(h);
    await h.copy();
    assert.equal(h.copies.length, 0);
    assert.equal(h.panel.cleared, true);
  }
  const h = harness();
  h.open();
  h.generate();
  h.edit('reviewed', true);
  h.setCase({...h.item, notes: 'New saved note'});
  await h.copy();
  assert.equal(h.copies.length, 0);
  assert.match(h.q('error').textContent, /case has changed/);
  assert.ok(h.q('text').value);
  h.generate();
  assert.match(h.q('error').textContent, /case has changed/);
  assert.equal(h.flow.open(sample()), false);
});
test('failed clipboard keeps edits and allows a reviewed retry', async () => {
  let fail = true;
  const h = harness({
    copy: async () => {
      if (fail) throw new Error('Clipboard denied');
    }
  });
  h.open();
  h.generate();
  h.edit('text', 'Keep these words');
  h.edit('reviewed', true);
  await h.copy();
  assert.equal(h.q('text').value, 'Keep these words');
  assert.match(h.q('error').textContent, /Could not copy/);
  assert.equal(h.q('copy').disabled, false);
  fail = false;
  await h.copy();
  assert.equal(h.copies.length, 2);
  assert.match(h.q('error').textContent, /copied/);
});
test('late clipboard completion cannot report success into a reopened or changed-identity panel', async () => {
  for (const change of [
    h => h.open(),
    h => h.setEpoch(),
    h => h.setScope('b'.repeat(64)),
    h => h.setCase({...h.item, status: 'Done'})
  ]) {
    const pending = deferred(),
      h = harness({copy: () => pending.promise});
    h.open();
    h.generate();
    h.edit('reviewed', true);
    const operation = h.copy();
    assert.equal(h.copies.length, 1);
    change(h);
    pending.resolve();
    await operation;
    if (h.panel.cleared) continue;
    assert.doesNotMatch(h.q('error').textContent, /Reviewed wording copied/);
  }
});
test('edits during an already requested copy are distinguished from the actual clipboard text', async () => {
  const pending = deferred(),
    h = harness({copy: () => pending.promise});
  h.open();
  h.generate();
  h.edit('reviewed', true);
  const original = h.q('text').value,
    operation = h.copy();
  h.edit('text', 'New unsaved wording');
  pending.resolve();
  await operation;
  assert.equal(h.copies[0], original);
  assert.equal(h.q('text').value, 'New unsaved wording');
  assert.match(
    h.q('error').textContent,
    /newer edits are not on the clipboard/
  );
  assert.equal(h.q('reviewed').checked, false);
});
test('clear wipes temporary private text and no previous draft reappears when reopened', () => {
  const h = harness();
  h.open();
  h.generate();
  h.edit('text', 'Temporary private wording');
  h.flow.clear();
  assert.equal(h.panel.cleared, true);
  h.open();
  assert.equal(h.q('text').value, '');
  assert.equal(h.item.issue.draft, 'Keep saved draft');
});

test('actual generation never renders unsafe or empty links and displays an actionable missing-route message', () => {
  const council = COUNCILS.newham,
    original = structuredClone(council);
  try {
    council.guidanceTopics.complaints.url = 'javascript:alert(1)';
    const safe = harness();
    safe.open();
    safe.generate();
    assert.ok(
      safe
        .q('context')
        .innerHTML.includes(`href="${original.issueRoutes.complaint}"`)
    );
    assert.doesNotMatch(safe.q('context').innerHTML, /javascript:/);
    council.issueRoutes.complaint = 'https://evil.example/';
    council.contact = 'https://user@www.newham.gov.uk/';
    const missing = harness();
    missing.open();
    missing.generate();
    assert.doesNotMatch(missing.q('context').innerHTML, /<a\b|href=/);
    assert.match(missing.q('context').innerHTML, /verified council letter/);
    assert.match(missing.q('text').value, /Council Tax service complaint/);
  } finally {
    Object.assign(council, original);
  }
});
