import test from 'node:test';
import assert from 'node:assert/strict';
import {FREE_CHECK_TOPICS, freeCheckFields, validFreeCheckInput, createFreeCheck} from '../dist/free-check-model.js';

const now = {asOf: '2026-12-06'};
test('each borough and priority problem produces an unsent first result with at most four initial questions', () => {
  for (const council of ['newham', 'southwark']) for (const {id: topic} of FREE_CHECK_TOPICS) {
    assert(freeCheckFields(topic).length <= 2);
    const result = createFreeCheck({council, topic, fields: {}}, now);
    assert(result.draft.length > 250 && result.draft.length < 12000, topic);
    assert(result.sources.length > 0 && result.sources.every(source => source.url.startsWith('https:') && source.label));
    assert.equal(result.current, true);
    assert(result.nextSteps.some(step => /Nothing has been sent/.test(step)));
    assert.equal(result.urgent, topic === 'recovery');
    assert(result.missingDetails.includes('Your full name'));
    assert(result.missingDetails.some(detail => /account reference/.test(detail)));
    assert(result.delivery.label.includes(council === 'newham' ? 'Newham' : 'Southwark'));
    assert.match(result.delivery.url, /^https:\/\//);
    assert(result.delivery.instructions.length > 80);
  }
});
test('wrong dates and move-out letters preserve unknown liability and recovery facts', () => {
  const wrong = createFreeCheck({council: 'newham', topic: 'wrong-start',
    fields: {billedFrom: '2026-07-01', actualStart: '2026-08-01'}}, now);
  assert.match(wrong.draft, /2026-07-01/); assert.match(wrong.draft, /2026-08-01/);
  assert.match(wrong.draft, /tenancy start and ownership or purchase dates are not recorded/);
  assert(!/addressee|addressed to|another person|previous occupier/i.test(wrong.draft));
  const move = createFreeCheck({council: 'southwark', topic: 'move-out',
    fields: {moveOutDate: '2026-06-01', tenancyEndDate: '2026-06-30'}}, now);
  assert.match(move.draft, /I did not report the move/);
  assert.match(move.draft, /2026-06-01/); assert.match(move.draft, /2026-06-30/);
  assert.match(move.draft, /does not mean a pause has been agreed/);
  assert(!move.draft.includes('oneSource'));
});
test('unknown tax year is not replaced by a guessed year and optional profile is reused', () => {
  const result = createFreeCheck({council: 'newham', topic: 'instalments', fields: {
    fullName: 'Synthetic Alex', address: '10 Synthetic Street', postcode: 'E16 1AA', accountReference: 'SYNTHETIC-TEST'
  }}, now);
  assert(!/not (yet )?confirmed|not yet provided|\[add|2027\/28/.test(result.draft));
  assert.match(result.draft, /twelve monthly instalments/);
  assert.match(result.draft, /continue following my current bill/);
  assert.match(result.draft, /not an agreed arrangement/);
  assert.match(result.draft, /Synthetic Alex/);
  assert.match(result.draft, /SYNTHETIC-TEST/);
  assert.deepEqual(result.missingDetails, []);
});
test('letter completeness accepts an account reference or full property address and separates missing action dates from structural validity', () => {
  for (const {id: topic} of FREE_CHECK_TOPICS) {
    const actionFields = topic === 'wrong-start' ? {billedFrom: '2026-01-01', actualStart: '2026-02-01'} :
      ['move-out', 'recovery'].includes(topic) ? {moveOutDate: '2026-02-01'} : {};
    for (const identifiers of [{accountReference: 'TEST-123'}, {address: '1 Synthetic Street', postcode: 'E16 1AA'}]) {
      const input = {council: 'newham', topic, fields: {...actionFields, ...identifiers, fullName: 'Synthetic Alex'}};
      for (const council of ['newham', 'southwark']) {
        const result = createFreeCheck({...input, council}, now);
        assert.deepEqual(result.missingDetails, [], topic);
        assert(!/\[|unknown|not (?:yet )?confirmed|not yet provided|date: not recorded|source not yet identified/i.test(result.draft), topic);
        assert.match(result.draft, /not sent/);
        assert.match(result.draft, /bill|payment requirements/);
      }
      assert(validFreeCheckInput({...input, fields: {}}), 'unfinished historic drafts still import');
    }
  }
  const input = {council: 'newham', topic: 'instalments', fields: {fullName: '  ', address: '  ', postcode: 'E16 1AA', accountReference: ' '}};
  assert.equal(createFreeCheck(input, now).missingDetails.length, 2);
  const incompleteAddress = {...input, fields: {fullName: 'Synthetic Alex', address: '1 Synthetic Street', postcode: 'E16'}};
  assert.equal(createFreeCheck(incompleteAddress, now).missingDetails.length, 1);
  const wrong = {council: 'newham', topic: 'wrong-start', fields: {fullName: 'Synthetic Alex', accountReference: 'TEST-123'}};
  assert.equal(createFreeCheck(wrong, now).missingDetails.length, 2);
  for (const topic of ['move-out', 'recovery'])
    assert.equal(createFreeCheck({...wrong, topic}, now).missingDetails.length, 1, 'post-move request needs the actual moving date');
});
test('concise enquiries keep only supplied optional facts and retain evidence and outcome boundaries', () => {
  const fields = {fullName: 'Synthetic Alex', accountReference: 'TEST-123'};
  const request = (topic, extra = {}) => createFreeCheck({council: 'southwark', topic, fields: {...fields, ...extra}}, now).draft;
  const move = request('recovery', {moveOutDate: '2026-02-01'});
  assert(!/My tenancy ended|Later occupancy|Correspondence date|Disputed billed period/.test(move));
  assert.match(move, /Moving out does not by itself establish when liability ended/);
  assert.match(move, /No evidence is attached/);
  const hardship = request('hardship');
  assert(!/income has reduced|costs have increased|I have checked|Requested period/.test(hardship));
  assert.match(hardship, /not a complete application/);
  assert.match(hardship, /not an award, debt cancellation, payment change or recovery hold/);
  assert.match(request('hardship', {reason: 'income', otherHelp: 'pending'}), /My income has reduced/);
  assert.match(request('hardship', {reason: 'income', otherHelp: 'pending'}), /waiting for a response/);
  const discount = request('discount-removal', {discountType: 'single', removedFrom: '2026-04-01'});
  assert.match(discount, /single-person discount from 2026-04-01/);
  assert.match(discount, /does not confirm reinstatement, a refund/);
  assert(!request('discounts', {household: 'unknown'}).includes('Household description:'));
});
test('instalment requests include only supplied year and payment status', () => {
  const input = {council: 'southwark', topic: 'instalments', fields: {fullName: 'Synthetic Alex', accountReference: 'TEST-123'}};
  const draft = createFreeCheck({...input, fields: {...input.fields, taxYear: '2026/27', paymentStatus: 'behind'}}, now).draft;
  assert.match(draft, /for 2026\/27/);
  assert.match(draft, /I am behind with payments/);
  assert(!draft.includes('up to date'));
  assert(!/not confirmed|not yet provided|\[/.test(draft));
});
test('delivery routes distinguish enquiries from moving reports and Southwark bill challenges', () => {
  const result = (council, topic) => createFreeCheck({council, topic, fields: {}}, now).delivery;
  assert.match(result('newham', 'instalments').url, /CTax_Contact_Us$/);
  assert.match(result('southwark', 'instalments').url, /COUNCILTAXENQUIRYSFORM\/launch$/);
  for (const topic of ['wrong-start', 'recovery', 'discount-removal'])
    assert.match(result('southwark', topic).url, /appeal-decision$/);
  for (const council of ['newham', 'southwark']) {
    assert.match(result(council, 'move-out').url, /moving-/);
    assert.match(result(council, 'move-out').instructions, /new address/);
    assert.match(result(council, 'hardship').instructions, /not a complete application/);
    assert.match(result(council, 'discounts').instructions, /separate application/);
  }
});
test('discount finder reuses household rules, only labels an example, and expires estimates', () => {
  const input = {council: 'newham', topic: 'discounts', fields: {household: 'one-adult', tenure: 'tenant'}};
  const result = createFreeCheck(input, now);
  assert(result.estimate && result.estimate.pence > 0);
  assert.match(result.estimate.label, /not your bill, an award or money owed/);
  const stale = createFreeCheck(input, {asOf: '2028-01-01'});
  assert.equal(stale.current, false); assert.equal(stale.estimate, null);
  assert.match(stale.summary, /fresh source check/);
  const mixed = createFreeCheck({...input, fields: {household: 'two-one-student', tenure: 'tenant'}}, now);
  assert.equal(mixed.estimate, null);
  assert.match(mixed.summary, /student|discount/i);
});
test('strict structural input rejects extra councils, fields, controls, prototype keys and malformed dates', () => {
  const good = {council: 'newham', topic: 'wrong-start', fields: {actualStart: '2026-02-28'}};
  assert(validFreeCheckInput(good));
  for (const bad of [
    {...good, council: 'lambeth'}, {...good, topic: 'unknown'}, {...good, secret: 'x'},
    {...good, fields: {actualStart: '2026-02-30'}}, {...good, fields: {fullName: 'x\nInjected'}},
    {...good, fields: {password: 'secret'}}, {...good, fields: {address: 'x'.repeat(301)}},
    {...good, fields: JSON.parse('{"__proto__":"x"}')},
    {...good, fields: {__proto__: {polluted: true}}},
    {council: 'southwark', topic: 'instalments', fields: {taxYear: '2026/29'}},
    {council: 'southwark', topic: 'discounts', fields: {household: 'made-up'}}
  ]) {
    assert.equal(validFreeCheckInput(bad), false);
    assert.throws(() => createFreeCheck(bad, now));
  }
  const future = {...good, fields: {actualStart: '2027-01-01'}};
  assert(validFreeCheckInput(future), 'saved drafts remain structurally valid independently of the current date');
  assert.throws(() => createFreeCheck(future, now), /future/);
  assert.throws(() => freeCheckFields('__proto__'));
});
