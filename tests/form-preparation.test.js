import test from 'node:test';
import assert from 'node:assert/strict';
import {FORM_DETAILS, prepareFormAnswers as buildAnswers, savedFormDetails} from '../dist/form-preparation.js';
import {COUNCILS} from '../dist/councils.js';

const blank = () => Object.fromEntries(Object.keys(FORM_DETAILS).map(key => [key, '']));
const scope = 'a'.repeat(64);
const prepareFormAnswers = (councilId, answers, guidance, asOf = '2026-12-06') =>
  buildAnswers(councilId, answers, guidance, asOf);
const saved = () => ({councilId: 'newham', identityScope: scope, revision: 'r1',
  fields: {...blank(), fullName: 'Synthetic Resident', accountReference: 'SYNTHETIC-ONLY'}});

test('both councils produce reusable basic answers without filling unknowns or claiming an application', () => {
  for (const id of ['newham', 'southwark']) {
    const result = prepareFormAnswers(id, {stage: 'unsure', details: blank()}, COUNCILS[id].ctrPreparationGuidance);
    assert.equal(result.missing.length, 4);
    assert.match(result.text, /not mean no, zero or not applicable/);
    assert.match(result.text, /No council form has been filled in, saved or submitted/);
    assert.match(result.text, /not a claim, eligibility decision/);
    assert.match(result.text, /Public instructions checked: 2026-12-04/);
    assert.match(result.text, /National Insurance numbers.*only through the council/);
  }
});

test('stage and missing-reference routes retain existing council-specific preparation rules', () => {
  const guide = COUNCILS.newham.ctrPreparationGuidance;
  const result = prepareFormAnswers('newham', {stage: 'new', details: blank()}, guide);
  assert.equal(result.plan.route, guide.routes.missingAccount);
  const details = saved().fields;
  assert.equal(prepareFormAnswers('newham', {stage: 'new', details}, guide).plan.route, guide.routes.application);
  assert.equal(prepareFormAnswers('newham', {stage: 'submitted', details: blank()}, guide).plan.route, guide.routes.progress);
  const southwark = prepareFormAnswers('southwark', {stage: 'saved', details: blank()}, COUNCILS.southwark.ctrPreparationGuidance);
  assert.match(southwark.text, /does not invent an expiry date/);
});

test('bounded basic fields reject malformed data and new sensitive fields', () => {
  for (const details of [null, [], {...blank(), income: '100'}, {...blank(), fullName: ['Name']},
    {...blank(), postcode: 'X'.repeat(13)}, {...blank(), fullName: 'line\nInjected answer'},
    {...blank(), accountReference: 'x\u0000y'}])
    assert.throws(() => prepareFormAnswers('newham', {stage: 'new', details}));
  assert.throws(() => prepareFormAnswers('other', {stage: 'new', details: blank()}));
  assert.throws(() => prepareFormAnswers('newham', {stage: ['new'], details: blank()}));
  const original = saved().fields;
  const result = prepareFormAnswers('newham', {stage: 'new', details: original});
  assert.match(result.text, /Your full name: Synthetic Resident/);
  assert.equal(original.fullName, 'Synthetic Resident');
});

test('saved details are scoped and only four basic fields can enter the answer sheet', () => {
  const source = saved();
  source.fields.bankDetails = 'not copied';
  assert.deepEqual(savedFormDetails(source, 'newham', scope), saved().fields);
  for (const altered of [{...source, councilId: 'southwark'}, {...source, identityScope: 'b'.repeat(64)},
    {...source, revision: ''}, {...source, fields: null}, {...source, fields: []},
    {...source, fields: {...blank(), fullName: 'X'.repeat(121)}}])
    assert.throws(() => savedFormDetails(altered, 'newham', scope));
  assert.throws(() => savedFormDetails(source, 'newham', null));
});

test('saved multiline addresses remain visible and absent records need no invented revision', () => {
  const source = saved(); source.fields.address = '1 Synthetic Street\r\nLondon';
  const details = savedFormDetails(source, 'newham', scope);
  assert.equal(details.address, source.fields.address);
  assert.match(prepareFormAnswers('newham', {stage: 'new', details}).text,
    /address this council tax form is about: 1 Synthetic Street\n  London/);
  assert.equal(savedFormDetails({...source, revision: null, fields: {}}, 'newham', scope), null);
  assert.throws(() => savedFormDetails({...source, revision: null}, 'newham', scope));
});

test('missing, invalid, future and expired guidance cannot become definite application instructions', () => {
  const guidance = COUNCILS.newham.ctrPreparationGuidance;
  for (const [guide, now] of [[guidance, '2027-01-04'], [guidance, '2027-01-05'],
    [guidance, '2026-12-03'], [{}, '2026-12-06'], [{...guidance, checked: '2026-02-30'}, '2026-12-06'],
    [{...guidance, reviewAfter: undefined}, '2026-12-06']]) {
    const result = prepareFormAnswers('newham', {stage: 'new', details: blank()}, guide, now);
    assert.match(result.plan.title, /current instructions/);
    assert.match(result.text, /missing or due for review/);
    assert.doesNotMatch(result.text, /Newham requires a council tax account number/);
    assert.doesNotMatch(result.text, /Universal Credit claim can be used/);
    assert.notEqual(result.plan.route, guidance.routes.application);
  }
  const current = prepareFormAnswers('newham', {stage: 'new', details: blank()}, guidance, '2026-12-04');
  assert.equal(current.plan.route, guidance.routes.missingAccount);
});
