import test from 'node:test';
import assert from 'node:assert/strict';
import {freshHardshipRequest, validHardshipRequest, hardshipRequestDraft, hardshipRequestCase} from '../dist/hardship-request.js';
import {HARDSHIP_REQUEST_GUIDANCE} from '../dist/council-hardship-guidance.js';
import {guidanceStatus} from '../dist/guidance-status.js';

const item = () => ({id: 'synthetic-69', title: 'Synthetic bill', status: 'Needs you', deadline: '2026-12-08', logs: [{date: '2026-12-01', text: 'Original evidence'}]});
test('unanswered questions remain unknown and cannot imply hardship facts, eligibility or a hold', () => {
  const value = freshHardshipRequest('newham');
  assert.equal(validHardshipRequest(value), true);
  const draft = hardshipRequestDraft(value);
  assert.match(draft, /reason has not yet been recorded/);
  assert.match(draft, /start not confirmed/);
  assert.match(draft, /not confirmed whether other Council Tax help/);
  assert.match(draft, /not treating this request as an award/);
  assert.doesNotMatch(draft, /My income has reduced/);
});
test('targeted facts produce council-specific editable request', () => {
  const value = {...freshHardshipRequest('southwark'), reason: 'both', otherHelp: 'pending', periodStart: '2026-04-01', periodEnd: '2027-03-31', accountReference: 'SYNTHETIC-69'};
  const draft = hardshipRequestDraft(value);
  assert.match(draft, /Section 13A Application/);
  assert.match(draft, /My income has reduced and my essential costs have increased/);
  assert.match(draft, /waiting for a response/);
  assert.match(draft, /SYNTHETIC-69/);
  assert.doesNotMatch(draft, /Newham|Hardship Fund/);
});
test('strict validation rejects unexpected evidence, invalid councils, dates, controls and lengths', () => {
  const value = freshHardshipRequest('newham');
  for (const changed of [{councilId: 'other'}, {reason: 'eligible'}, {otherHelp: 'awarded'}, {periodStart: '2026-02-30'}, {periodStart: '2026-12-10', periodEnd: '2026-12-01'}, {fullName: 'a\nb'}, {accountReference: 'x'.repeat(31)}, {health: 'private evidence'}]) {
    assert.equal(validHardshipRequest({...value, ...changed}), false);
    assert.throws(() => hardshipRequestDraft({...value, ...changed}));
  }
});
test('save preserves evidence and only appends the exact reviewed unsent wording once', () => {
  const original = item(), value = freshHardshipRequest('newham');
  const next = hardshipRequestCase(original, value, 'My edited factual request', '2026-12-06');
  assert.deepEqual(original, item());
  assert.equal(next.deadline, original.deadline);
  assert.equal(next.status, original.status);
  assert.deepEqual(next.logs[0], original.logs[0]);
  assert.equal(next.logs[1].text, 'Discretionary Council Tax reduction request — reviewed, not sent\nMy edited factual request');
  assert.deepEqual(hardshipRequestCase(next, value, 'My edited factual request', '2026-12-06'), next);
  assert.deepEqual(Object.keys(next), Object.keys(original));
});
test('save refuses invalid/future preparation dates, full history, empty and overlong drafts', () => {
  const value = freshHardshipRequest('newham');
  for (const draft of ['', ' ', '\u0000bad', 'a'.repeat(2000)]) assert.throws(() => hardshipRequestCase(item(), value, draft, '2026-12-06'));
  for (const date of ['2099-01-01', '2026-02-30', 'wrong']) assert.throws(() => hardshipRequestCase(item(), value, 'Draft', date));
  assert.throws(() => hardshipRequestCase({...item(), logs: Array.from({length: 200}, () => item().logs[0])}, value, 'Draft', '2026-12-06'), /full/);
});
test('guidance separates closed emergency funding and dates source review explicitly', () => {
  assert.match(HARDSHIP_REQUEST_GUIDANCE.southwark.distinction, /Hardship Fund is closed/);
  assert.match(HARDSHIP_REQUEST_GUIDANCE.southwark.distinction, /not verified/);
  assert.match(HARDSHIP_REQUEST_GUIDANCE.southwark.note, /2024/);
  assert.equal(guidanceStatus(HARDSHIP_REQUEST_GUIDANCE.newham, {asOf: '2027-01-06'}).current, false);
  assert.equal(guidanceStatus(HARDSHIP_REQUEST_GUIDANCE.newham, {asOf: '2026-12-06'}).current, true);
});
