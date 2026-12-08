import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/landlord-report.js';
import {escapeHTML} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';
import {stripImports} from './helpers/source-code.js';
const source = stripImports(
  fs.readFileSync(
    new URL('../dist/landlord-report-ui.js', import.meta.url),
    'utf8'
  )
).replace('export function initLandlordReport', 'function initLandlordReport');
const scope = 'a'.repeat(64),
  other = 'b'.repeat(64),
  decode = text =>
    String(text || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
function harness({save = async () => true, sources, secure = false} = {}) {
  let panel,
    identity = scope,
    councilId = 'newham',
    consent = secure,
    epoch = 1;
  const writes = [],
    messages = [],
    copies = [],
    replies = [];
  const node = () => ({
    value: '',
    checked: false,
    disabled: false,
    isConnected: true,
    textContent: '',
    name: '',
    events: {},
    addEventListener(type, fn) {
      this.events[type] = fn;
    },
    replaceChildren() {
      this.innerHTML = '';
      this.cleared = true;
    }
  });
  function makePanel() {
    return {
      isConnected: true,
      nodes: {},
      replaceChildren() {
        this.nodes = {};
        this.cleared = true;
      },
      querySelector(selector) {
        return this.nodes[selector] || null;
      },
      set innerHTML(html) {
        this.html = html;
        this.nodes = {};
        for (const [, id] of html.matchAll(/id="([^"]+)"/g))
          this.nodes['#' + id] = node();
        const form = this.nodes['#landlord-report-form'];
        form.elements = [];
        const add = (name, field) => {
          field.name = name;
          form.elements.push(field);
          form.elements[name] = field;
        };
        for (const [, attrs] of html.matchAll(/<input\s([^>]+)>/g)) {
          const name = attrs.match(/name="([^"]+)"/)?.[1];
          if (!name) continue;
          const field = node();
          field.value = decode(attrs.match(/value="([^"]*)"/)?.[1]);
          field.checked = /\bchecked\b/.test(attrs);
          field.disabled = /\bdisabled\b/.test(attrs);
          add(name, field);
        }
        for (const [, name, text] of html.matchAll(
          /<textarea name="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g
        )) {
          const field = node();
          field.value = decode(text);
          add(name, field);
        }
        for (const [, name, options] of html.matchAll(
          /<select name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g
        )) {
          const field = node(),
            values = [...options.matchAll(/<option value="([^"]*)"([^>]*)>/g)];
          field.value = (values.find(value => value[2].includes('selected')) ||
            values[0])[1];
          add(name, field);
        }
        form.reportValidity = () => true;
      },
      get innerHTML() {
        return this.html;
      }
    };
  }
  const runtime = vm.createContext({
    ...model,
    escape: escapeHTML,
    structuredClone,
    crypto: {randomUUID: () => '10000000-0000-4000-8000-000000000076'},
    navigator: {clipboard: {writeText: async text => copies.push(text)}},
    document: {querySelector: () => panel}
  });
  vm.runInContext(source, runtime);
  const flow = runtime.initLandlordReport({
    modal() {
      if (panel) panel.isConnected = false;
      panel = makePanel();
    },
    council: () => COUNCILS[councilId],
    getIdentityScope: () => identity,
    getSessionEpoch: () => epoch,
    hasStorageConsent: () => consent,
    getSources: sources,
    onRecordReply: (...args) => replies.push(args),
    toast: text => messages.push(text),
    onSave: async (...args) => {
      writes.push(structuredClone(args));
      const result = await save(...args);
      if (result && identity === args[1].identityScope)
        consent = args[1].storageConsent;
      return result;
    }
  });
  return {
    flow,
    writes,
    messages,
    copies,
    replies,
    get panel() {
      return panel;
    },
    get fields() {
      return panel.nodes['#landlord-report-form'].elements;
    },
    setScope: value => (identity = value),
    setCouncil: value => (councilId = value),
    setEpoch: () => epoch++,
    setConsent: value => (consent = value),
    click: id => panel.nodes['#' + id].events.click(),
    submit: () =>
      panel.nodes['#landlord-report-form'].events.submit({preventDefault() {}}),
    error: () => panel.nodes['#landlord-error'].textContent
  };
}
function fill(h, values = {}) {
  for (const [key, value] of Object.entries({
    address: '12 Synthetic Road',
    reportDate: '2026-11-01',
    reportReference: 'SYNTHETIC-REPORT',
    ...values
  })) {
    if (typeof value === 'boolean') h.fields[key].checked = value;
    else h.fields[key].value = value;
  }
}
test('progressive preparation generates editable chase, copying never saves/sends and acknowledgements never close cases', async () => {
  for (const council of ['newham', 'southwark']) {
    const h = harness();
    h.setCouncil(council);
    h.flow.open();
    assert.match(h.panel.innerHTML, /Tenancy dates, account details/);
    fill(h, {confirmation: 'council-acknowledged'});
    h.click('landlord-generate');
    assert.match(h.fields.draft.value, /does not establish/);
    assert.equal(h.fields.reviewed.checked, false);
    await h.click('landlord-copy');
    assert.equal(h.copies.length, 0);
    h.fields.reviewed.checked = true;
    await h.click('landlord-copy');
    assert.equal(h.copies.length, 1);
    assert.equal(h.writes.length, 0);
    await h.submit();
    assert.equal(h.writes[0][0].status, 'Needs you');
    assert.equal(h.writes[0][1].storageConsent, false);
    assert.match(h.messages.at(-1), /tab only/);
  }
});
test('custom wording is preserved until explicit replacement and edits invalidate review', () => {
  const h = harness();
  h.flow.open();
  fill(h, {draft: 'Exact resident wording $&', reviewed: true});
  h.click('landlord-generate');
  assert.equal(h.fields.draft.value, 'Exact resident wording $&');
  assert.match(h.error(), /replacement/);
  h.fields.replaceDraft.checked = true;
  h.click('landlord-generate');
  assert.notEqual(h.fields.draft.value, 'Exact resident wording $&');
  h.fields.reviewed.checked = true;
  h.panel.nodes['#landlord-report-form'].events.input({
    target: {name: 'reportReference'}
  });
  assert.equal(h.fields.reviewed.checked, false);
});
test('failed saving retains draft/contact fields and retries the exact original without duplicate log history', async () => {
  let succeed = false;
  const h = harness({save: async () => succeed});
  h.flow.open();
  fill(h);
  h.click('landlord-generate');
  fill(h, {
    reviewed: true,
    chaseDate: '2026-11-10',
    chaseReference: 'SYNTHETIC-CHASE',
    chaseNote: 'Asked for update',
    chaseConfirmed: true
  });
  await h.submit();
  assert.match(h.error(), /not confirmed/);
  assert.equal(h.fields.chaseNote.value, 'Asked for update');
  assert.equal(h.writes[0][0].logs.length, 1);
  succeed = true;
  await h.submit();
  assert.deepEqual(h.writes[1], h.writes[0]);
  assert.equal(h.writes[1][0].logs.length, 1);
  assert.equal(h.fields.chaseNote.value, '');
});
test('reply log handoff requires unchanged saved facts and keeps existing evidence/real deadlines', async () => {
  const record = model.freshLandlordReport('newham');
  record.address = 'Saved synthetic address';
  const existing = {
    ...model.landlordReportCase(record, null, 'synthetic-case'),
    deadline: '2026-12-08',
    due: '2026-12-08',
    notes: 'Evidence preserved',
    logs: [{date: '2026-11-01', text: 'Prior report'}]
  };
  const h = harness();
  h.flow.open(existing);
  assert.match(h.panel.innerHTML, /2026-12-08/);
  h.click('landlord-reply');
  assert.equal(h.replies.length, 1);
  h.fields.reportReference.value = 'Changed';
  h.click('landlord-reply');
  assert.equal(h.replies.length, 1);
  assert.match(h.error(), /Save your current/);
  h.fields.reviewed.checked = true;
  await h.submit();
  assert.equal(h.writes[0][0].notes, existing.notes);
  assert.deepEqual(h.writes[0][0].logs, existing.logs);
  assert.equal(h.writes[0][0].due, existing.due);
});
test('stale identity, council, same-resident session and saving choice reject before write; late save never redraws', async () => {
  for (const change of [
    h => h.setScope(other),
    h => h.setCouncil('southwark'),
    h => h.setEpoch(),
    h => h.setConsent(true)
  ]) {
    const h = harness();
    h.flow.open();
    fill(h, {reviewed: true});
    change(h);
    await h.submit();
    assert.equal(h.writes.length, 0);
  }
  let release;
  const h = harness({save: () => new Promise(resolve => (release = resolve))});
  h.flow.open();
  fill(h, {reviewed: true});
  const pending = h.submit();
  h.setScope(other);
  h.flow.open();
  const panel = h.panel;
  release(true);
  await pending;
  assert.equal(h.panel, panel);
  assert.equal(h.fields.address.value, '');
  assert.equal(h.messages.length, 0);
});
test('explicit property reuse preserves nonempty typing, never imports role/report claims, and rejects changed sources', async () => {
  let record = {
    id: 'synthetic-source',
    councilId: 'newham',
    label: 'Saved incoming property',
    fields: {
      address: '22 Synthetic Road',
      postcode: 'E1 2AA',
      accountReference: 'SYNTHETIC-ACCOUNT',
      tenancyStart: '2026-10-01',
      moveInDate: '2026-10-05'
    }
  };
  const h = harness({sources: async () => [structuredClone(record)]});
  h.flow.open();
  fill(h);
  await h.click('landlord-load-source');
  const choose = h.panel.nodes['#landlord-source'];
  choose.value = record.id;
  choose.events.change();
  h.fields.sourceConfirmed.checked = true;
  await h.click('landlord-apply-source');
  assert.equal(h.fields.address.value, '12 Synthetic Road');
  assert.equal(h.fields.postcode.value, 'E1 2AA');
  assert.equal(h.fields.moveInDate.value, '2026-10-05');
  assert.equal(h.fields.reportReference.value, 'SYNTHETIC-REPORT');
  assert.equal(h.fields.reviewed.checked, false);
  assert.equal(h.writes.length, 0);
  choose.events.change();
  h.fields.sourceConfirmed.checked = true;
  h.fields.replaceSource.checked = true;
  record.fields.address = 'Changed source';
  await h.click('landlord-apply-source');
  assert.match(h.error(), /saved property changed/);
  assert.equal(h.fields.address.value, '12 Synthetic Road');
});
test('typing or revoking property confirmation while a fresh source read is pending prevents applying it', async () => {
  for (const revoke of [
    h => (h.fields.address.value = 'New typing'),
    h => (h.fields.sourceConfirmed.checked = false),
    h => h.setEpoch()
  ]) {
    let reads = 0,
      release;
    const record = {
        id: 'synthetic-source',
        councilId: 'newham',
        label: 'Synthetic',
        fields: {address: 'Source address'}
      },
      h = harness({
        sources: () =>
          ++reads === 1
            ? Promise.resolve([record])
            : new Promise(resolve => (release = resolve))
      });
    h.flow.open();
    await h.click('landlord-load-source');
    const choose = h.panel.nodes['#landlord-source'];
    choose.value = record.id;
    choose.events.change();
    h.fields.sourceConfirmed.checked = true;
    const pending = h.click('landlord-apply-source');
    revoke(h);
    release([record]);
    await pending;
    assert.notEqual(h.fields.address.value, 'Source address');
    assert.equal(h.writes.length, 0);
  }
});
