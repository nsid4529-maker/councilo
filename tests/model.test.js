import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validDate, addDays, moveTiming, splitPennies, orderedCases,
  freshState, isValidState, escapeHTML, caseDateLabel,
} from '../dist/model.js';
import { COUNCILS, BOROUGHS } from '../dist/councils.js';

test('Southwark move window opens exactly seven days before and expires after day 21', () => {
  const rules = COUNCILS.southwark.verifiedRules;
  const early = moveTiming('2026-12-10', rules, '2026-12-02');
  assert.deepEqual(early, {
    available: '2026-12-03', deadline: '2026-12-31', wait: true, overdue: false,
  });
  assert.equal(moveTiming('2026-12-10', rules, '2026-12-03').wait, false);
  assert.equal(moveTiming('2026-12-10', rules, '2026-12-31').overdue, false);
  assert.equal(moveTiming('2026-12-10', rules, '2027-01-01').overdue, true);
});

test('Newham does not acquire an invented numeric deadline', () => {
  assert.deepEqual(moveTiming('2026-12-10', COUNCILS.newham.verifiedRules, '2026-12-03'), {
    available: null, deadline: null, wait: false, overdue: false,
  });
});

test('Dates reject calendar overflow and cross leap day, year end and DST safely', () => {
  for (const invalid of ['2026-02-29', '2026-04-31', '2026-13-01', '', '03/12/2026', null]) {
    assert.equal(validDate(invalid), false, String(invalid));
    assert.throws(() => moveTiming(invalid, {}), /valid move date/);
  }
  assert.equal(validDate('2028-02-29'), true);
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-29', 1), '2026-03-30');
  assert.equal(addDays('2026-10-25', 1), '2026-10-26');
});

test('Household split conserves every penny, including remainders and tiny amounts', () => {
  assert.deepEqual(splitPennies(100, 3), [34, 33, 33]);
  assert.deepEqual(splitPennies(1, 3), [1, 0, 0]);
  assert.deepEqual(splitPennies(0, 2), [0, 0]);
  for (const total of [1, 2, 999, 16800, 100000000]) {
    for (let people = 1; people <= 20; people++) {
      const parts = splitPennies(total, people);
      assert.equal(parts.length, people);
      assert.equal(parts.reduce((sum, part) => sum + part, 0), total);
      assert(parts.every(Number.isInteger));
      assert(Math.max(...parts) - Math.min(...parts) <= 1);
    }
  }
  for (const [total, people] of [[-1, 2], [0.5, 2], [100, 0], [100, 21], [100, 1.5]]) {
    assert.throws(() => splitPennies(total, people), /Invalid split/);
  }
});

test('Open urgent cases precede routine tasks and completed urgent cases stay last', () => {
  const items = [
    {id: 'routine', status: 'Draft', urgent: false, due: '2026-01-01'},
    {id: 'done-urgent', status: 'Done', urgent: true, due: '2026-01-01'},
    {id: 'urgent-later', status: 'Needs you', urgent: true, due: '2026-12-20'},
    {id: 'undated', status: 'Draft', urgent: false, due: ''},
    {id: 'urgent-sooner', status: 'Awaiting council', urgent: true, due: '2026-12-10'},
  ];
  const original = structuredClone(items);
  assert.deepEqual(orderedCases(items).map(item => item.id), [
    'urgent-sooner', 'urgent-later', 'routine', 'undated', 'done-urgent',
  ]);
  assert.deepEqual(items, original, 'Sorting must not mutate stored order');
});

test('Fresh workspaces separate councils and separate demo records from real entries', () => {
  const demo = freshState();
  const clean = freshState(false);
  assert.equal(isValidState(demo), true);
  assert.equal(isValidState(clean), true);
  assert.equal(clean.demo, false);
  for (const account of Object.values(clean.accounts)) {
    assert.equal(account.profile.tenure, 'unknown', 'Do not assume the resident is a tenant');
    assert.equal(account.cases.length, 0);
    assert.equal(account.payments.length, 0);
  }
  demo.accounts.newham.profile.adults = 4;
  assert.equal(demo.accounts.southwark.profile.adults, 1);
  assert.equal(clean.accounts.newham.profile.adults, 1);
});

test('Corrupted persisted state is rejected without throwing', () => {
  for (const value of [null, {}, [], 'not a workspace', {version: 1}]) {
    assert.equal(Boolean(isValidState(value)), false);
  }
  const mutations = [
    state => { state.council = 'lambeth'; },
    state => { state.accounts.newham = null; },
    state => { state.accounts.newham.profile.adults = 0; },
    state => { state.accounts.newham.profile.paperless = 'Yes'; },
    state => { state.accounts.newham.cases = [null]; },
    state => { state.accounts.newham.cases[0].logs = [null]; },
    state => { state.accounts.newham.cases[0].due = '2026-02-30'; },
    state => { state.accounts.newham.payments = [null]; },
    state => { state.accounts.newham.payments[0].amount = 1.5; },
    state => { state.accounts.newham.payments[0].amount = Number.MAX_SAFE_INTEGER + 1; },
  ];
  for (const mutate of mutations) {
    const state = freshState();
    mutate(state);
    assert.equal(Boolean(isValidState(state)), false, mutate.toString());
  }
});

test('User text is escaped for both text and quoted attribute insertion', () => {
  const payload = '<img src=x onerror="alert(1)"> & \' onclick=\'evil';
  assert.equal(escapeHTML(payload), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39; onclick=&#39;evil');
  assert.equal(escapeHTML('</textarea><script>alert(1)</script>'), '&lt;/textarea&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(escapeHTML(null), '');
});

test('Council configuration covers exactly the two agreed councils with HTTPS sources', () => {
  assert.deepEqual(Object.keys(COUNCILS).sort(), ['newham', 'southwark']);
  assert.deepEqual(BOROUGHS.map(council => council.id).sort(), ['newham', 'southwark']);
  for (const council of Object.values(COUNCILS)) {
    for (const key of ['hub', 'moving', 'ebilling', 'discounts', 'contact', 'help']) {
      const url = new URL(council[key]);
      assert.equal(url.protocol, 'https:');
    }
    assert(council.sources.length > 0);
    for (const source of council.sources) {
      assert(validDate(source.checked));
      assert.equal(new URL(source.url).protocol, 'https:');
    }
  }
});

test('triage orders enforcement and summons before reminders, statutory dates, refunds and routine cases',()=>{
 const common={status:'Draft',due:'2026-12-20',urgent:false};
 const input=[{...common,id:'routine',type:'query'},{...common,id:'refund',type:'refund'},{...common,id:'deadline',type:'move',deadline:'2026-12-20'},{...common,id:'reminder',type:'reminder',urgent:true},{...common,id:'summons',type:'summons',urgent:true}];
 assert.deepEqual(orderedCases(input).map(c=>c.id),['summons','reminder','deadline','refund','routine']);
 assert.equal(caseDateLabel({dateKind:'check'}),'Your next check');assert.equal(caseDateLabel({dateKind:'notice'}),'Deadline on notice');assert.equal(caseDateLabel({dateKind:'hearing'}),'Hearing date');
});
test('workspace validation rejects extra private fields, duplicate records and implausibly large payments',()=>{
 const unknown=freshState(false);unknown.accounts.newham.profile.password='synthetic';assert.equal(isValidState(unknown),false);
 const repeated=freshState();repeated.accounts.newham.cases.push(structuredClone(repeated.accounts.newham.cases[0]));assert.equal(isValidState(repeated),false);
 const amount=freshState();amount.accounts.newham.payments[0].amount=1000000001;assert.equal(isValidState(amount),false);
});
