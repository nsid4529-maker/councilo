import {noticeCaseSummary, NOTICE_TYPES, noticeFactFromDocument, appendNoticeFact} from '../dist/notice-facts.js';
import {ombudsmanTiming} from '../dist/ombudsman-preparation.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {codeIndex} from './helpers/source-code.js';
import {freshState, escapeHTML} from '../dist/model.js';
import {ASSET_TYPES} from '../scripts/assets.mjs';

const source = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const part = (start, end) => source.slice(codeIndex(source, start), codeIndex(source, end));
test('complaint controller reads only the current unlocked council case and current session', () => {
  const state = freshState(false);
  const first = {id: 'same-id', title: 'Synthetic Newham case', logs: []};
  const second = {id: 'same-id', title: 'Synthetic Southwark case', logs: []};
  state.accounts.newham.cases.push(first);
  state.accounts.southwark.cases.push(second);
  let config;
  const runtime = vm.createContext({
    complaintDraftFlow: null,
    modal() {}, council() {}, toast() {},
    workspaceStore: {identityScope: 'synthetic-a'}, authEpoch: 1,
    privateLocked: false, storageLoading: false, storageBusy: false,
    ready: true, residentReady: () => runtime.ready,
    account: () => state.accounts[state.council],
    initComplaintDraft: options => { config = options; return {}; }
  });
  vm.runInContext(part('complaintDraftFlow = initComplaintDraft({', 'propertyDiscountFlow = initPropertyDiscount({'), runtime);
  assert.equal(config.getCurrentCase(first.id), first);
  assert.equal(config.getCurrentCase('missing'), null);
  state.council = 'southwark';
  assert.equal(config.getCurrentCase(first.id), second);
  for (const flag of ['privateLocked', 'storageLoading', 'storageBusy']) {
    runtime[flag] = true;
    assert.equal(config.getCurrentCase(first.id), null);
    runtime[flag] = false;
  }
  runtime.ready = false;
  assert.equal(config.getCurrentCase(first.id), null);
  runtime.authEpoch++;
  runtime.workspaceStore.identityScope = 'synthetic-b';
  assert.equal(config.getSessionEpoch(), 2);
  assert.equal(config.getIdentityScope(), 'synthetic-b');
  assert.equal('onSave' in config, false);
});

test('case action resolves the current exact case and ignores a stale case identifier', () => {
  const current = {id: 'synthetic-case', title: 'Synthetic', logs: []};
  const opened = [];
  const runtime = vm.createContext({
    account: () => ({cases: [current]}),
    el: {dataset: {id: current.id}},
    complaintDraftFlow: {open: item => opened.push(item)}
  });
  vm.runInContext('const action = ({' + part("    'complaint-draft':", "    'call-import':") + "})['complaint-draft']; action();", runtime);
  assert.equal(opened[0], current);
  runtime.el.dataset.id = 'deleted-or-other-council';
  vm.runInContext('action();', runtime);
  assert.equal(opened.length, 1);
});

test('case cards keep reply and one tools entry while complaint preparation remains case-scoped', () => {
  const runtime = vm.createContext({
    noticeCaseSummary, ombudsmanTiming, state: {council: 'newham'}, esc: escapeHTML, badge: () => '', caseAction: () => 'Open case',
    btn: (action, label, style, extra = '') => `<button data-action="${action}" ${extra}>${label}</button>`
  });
  vm.runInContext(part('function caseCard(', 'function needsHouseholdSetup('), runtime);
  for (const type of ['issue', 'registration', 'refund', 'landlord-report', 'summons']) {
    const html = runtime.caseCard({id: 'case"<img>', type, title: 'Synthetic', status: 'Needs you', logs: []});
    assert.equal((html.match(/<button /g)||[]).length,3);
    assert.match(html, /data-action="case-tools"/);
    let menu='';runtime.account=()=>({cases:[{id:'case"<img>',type,title:'Synthetic'}]});runtime.modal=(_title,content)=>{menu=content;};
    runtime.caseTools('case"<img>');assert.match(menu,/data-action="complaint-draft"/);
    assert.match(menu,/data-action="call-import"/);assert.match(menu,/case&quot;&lt;img&gt;/);
    menu='';runtime.caseTools('another-resident-case');assert.equal(menu,'');
    assert.match(html, /data-action="case-reply"/);
    assert.match(html, /case&quot;&lt;img&gt;/);
    assert.doesNotMatch(html, /<img>/);
  }
  for (const asset of ['complaint-draft.js', 'complaint-draft-ui.js'])
    assert.equal(ASSET_TYPES[asset], 'text/javascript');
});
