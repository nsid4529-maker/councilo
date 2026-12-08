import test from 'node:test';
import assert from 'node:assert/strict';
import {freshPreviousOccupier, validPreviousOccupier, previousOccupierDraft, previousOccupierCase} from '../dist/move-recovery-model.js';
import {freshState, isValidState, isValidStateTransition} from '../dist/model.js';
import {validWorkspace, validWorkspaceTransition} from '../worker/workspace.js';
const day = '2026-12-06';
test('both councils separate all addressee choices without asserting liability or another person’s debt', () => {
  for (const council of ['newham', 'southwark']) for (const addressee of ['unknown', 'me', 'previous', 'occupier']) {
    const value = {...freshPreviousOccupier(council), addressee}, draft = previousOccupierDraft(value, day);
    assert(validPreviousOccupier(value)); assert.match(draft, /not accepting another person’s debt/);
    assert.match(draft, /not a confirmed recovery hold/); assert.match(draft, /not sent from Councilo/);
    assert.match(draft, /No evidence is attached/); assert.match(draft, /not recorded/);
    if (addressee === 'me') {assert.match(draft, /letter is addressed to me/); assert.doesNotMatch(draft, /letter is addressed to a previous occupier/);}
    if (addressee === 'previous') assert.match(draft, /not asking for the other person’s account information/);
    if (addressee === 'unknown') assert.match(draft, /not confirmed who the letter is addressed to/);
    if (addressee === 'occupier') assert.match(draft, /no clear personal addressee/);
  }
});
test('own move-in, tenancy and purchase dates remain distinct; evidence labels never become sent proof', () => {
  const value = {...freshPreviousOccupier('newham'), moveInDate: '2026-11-04', tenancyStartDate: '2026-11-01',
    ownershipStartDate: '2026-10-30', evidence: ['tenancy', 'ownership', 'occupancy']};
  const draft = previousOccupierDraft(value, day);
  assert.match(draft, /move-in date: 2026-11-04/); assert.match(draft, /tenancy start: 2026-11-01/);
  assert.match(draft, /ownership\/purchase start: 2026-10-30/); assert.match(draft, /No evidence is attached/);
  assert.match(draft, /dates may differ/);
});
test('private extra fields, invalid names, dates, coercion and future actual starts fail closed', () => {
  const value = freshPreviousOccupier('newham');
  for (const patch of [{previousName:'Private'}, {debtPence:10000}, {councilId:'other'}, {addressee:'John Smith'},
    {moveInDate:'2026-02-30'}, {address:[]}, {address:'a\nprivate'}, {ownAccountReference:'a'.repeat(31)},
    {evidence:['tenancy','tenancy']}, {evidence:['bank']}, {version:'1'}]) assert.equal(validPreviousOccupier({...value,...patch}), false);
  assert.throws(() => previousOccupierDraft({...value, moveInDate:'2026-12-07'}, day), /future/);
  assert.throws(() => previousOccupierCase(null,value,'reviewed','2099-01-01','id'), /date/);
});
test('new and existing generic cases preserve documents, deadlines, history and shared schemas in both councils', () => {
  for (const council of ['newham','southwark']) {
    const value = freshPreviousOccupier(council), draft = previousOccupierDraft(value,day), state = freshState(false);
    const next = previousOccupierCase(null,value,draft,day,'synthetic-previous');
    state.accounts[council].cases.push(next); assert(isValidState(state)); assert(validWorkspace(state));
    Object.assign(next,{status:'Needs you',deadline:'2026-12-09',hearingDate:'2026-12-12',due:'2026-12-09',
      notes:'Original letter reference retained',checkDate:'2026-12-10'});
    const before = structuredClone(state), old = structuredClone(next);
    const changed = previousOccupierCase(next,{...value,addressee:'me'},previousOccupierDraft({...value,addressee:'me'},day),day);
    assert.deepEqual(next,old); assert.deepEqual({...changed,logs:old.logs},old); assert.deepEqual(changed.logs.slice(0,1),old.logs);
    state.accounts[council].cases[0] = changed; assert(isValidStateTransition(before,state)); assert(validWorkspaceTransition(before,state));
    assert.deepEqual(previousOccupierCase(changed,{...value,addressee:'me'},changed.logs[1].text.split('\n').slice(1).join('\n'),day),changed);
  }
});
test('size and history caps refuse data loss, and maximum optional fields fit a private case note', () => {
  const value = {...freshPreviousOccupier('southwark'), address:'A'.repeat(300),ownAccountReference:'R'.repeat(30),
    moveInDate:day,tenancyStartDate:day,ownershipStartDate:day,addressee:'previous',evidence:['tenancy','ownership','occupancy']};
  const draft = previousOccupierDraft(value,day); assert(draft.length <=1800);
  const item = previousOccupierCase(null,value,draft,day,'synthetic'); assert(item.logs[0].text.length <=2000);
  assert.throws(() => previousOccupierCase({...item,logs:Array.from({length:200},()=>({date:day,text:'Original'}))},value,draft,day),/full/);
  assert.throws(() => previousOccupierCase(item,value,'x'.repeat(1801),day),/wording/);
});
