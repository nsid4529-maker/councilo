import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROPERTY_DISCOUNT_FIELDS,
  propertyDiscountResult,
  propertyDiscountLinks
} from '../dist/property-discount.js';
const guidance = {
  checked: '2026-12-05',
  reviewAfter: '2027-01-05',
  results: {
    check: 'Ask the council to check.',
    uncertain: 'Ask without guessing.',
    none: 'Not an eligibility refusal.'
  }
};
const answers = (a = 'unknown', b = 'unknown', c = 'unknown') => ({
  extraRoom: a,
  extraFacility: b,
  wheelchairSpace: c
});
test('all 27 property answer combinations give routing only, including mixed and unknown', () => {
  for (const a of ['yes', 'no', 'unknown'])
    for (const b of ['yes', 'no', 'unknown'])
      for (const c of ['yes', 'no', 'unknown']) {
        const result = propertyDiscountResult(
          answers(a, b, c),
          guidance,
          '2026-12-05'
        );
        assert.deepEqual(Object.keys(result), ['kind', 'message']);
        assert.equal(
          result.kind,
          [a, b, c].includes('yes')
            ? 'check'
            : [a, b, c].includes('unknown')
              ? 'uncertain'
              : 'none'
        );
      }
});
test('strict answer enums reject coercion, extra personal fields and missing fields', () => {
  for (const value of [
    null,
    [],
    {},
    {...answers(), extraRoom: ['yes']},
    {...answers(), extraRoom: true},
    {...answers(), name: 'Synthetic'},
    {...answers(), extraRoom: '<script>'}
  ]) {
    assert.throws(() => propertyDiscountResult(value, guidance, '2026-12-05'));
  }
  assert.equal(PROPERTY_DISCOUNT_FIELDS.length, 3);
});
test('stale, missing, future or invalid guidance dates never produce a property-route result', () => {
  for (const [config, date] of [
    [guidance, '2027-01-05'],
    [{...guidance, checked: '2026-12-06'}, '2026-12-05'],
    [{...guidance, reviewAfter: '2027-02-30'}, '2026-12-05'],
    [{}, '2026-12-05'],
    [guidance, 'not-date'],
    [{...guidance, results: {}}, '2026-12-05']
  ]) {
    assert.equal(
      propertyDiscountResult(answers('yes'), config, date).kind,
      'source-due'
    );
  }
});
test('official links cannot cross councils, use executable protocols or embed credentials', () => {
  const links = [
    'https://www.newham.gov.uk/council-tax',
    'https://www.southwark.gov.uk/council-tax',
    'https://myforms.southwark.gov.uk/form',
    'https://www.gov.uk/council-tax',
    'javascript:alert(1)',
    'https://www.newham.gov.uk.evil.test/',
    'https://x@www.newham.gov.uk/',
    'https://www.newham.gov.uk:444/'
  ].map(url => ({label: 'Official instructions', url}));
  assert.deepEqual(
    propertyDiscountLinks('newham', links).map(x => x.url),
    [links[0].url, links[3].url]
  );
  assert.deepEqual(
    propertyDiscountLinks('southwark', links).map(x => x.url),
    [links[1].url, links[2].url, links[3].url]
  );
  assert.deepEqual(propertyDiscountLinks('other', links), []);
});

test('both configured council routes retain property-only questions and checked official handoffs', async () => {
  const {COUNCILS} = await import('../dist/councils.js');
  for (const id of ['newham', 'southwark']) {
    const config = COUNCILS[id].propertyDiscountGuidance;
    assert.equal(config.checked, '2026-12-05');
    assert.deepEqual(
      Object.keys(config.questions).sort(),
      [...PROPERTY_DISCOUNT_FIELDS].sort()
    );
    assert.equal(
      propertyDiscountResult(answers(), config, '2026-12-05').kind,
      'uncertain'
    );
    assert.equal(
      propertyDiscountResult(answers('yes'), config, '2026-12-05').kind,
      'check'
    );
    assert.equal(
      propertyDiscountLinks(id, config.routes).length,
      config.routes.length
    );
    assert.equal(
      propertyDiscountLinks(id, [
        {label: 'Contact council', url: COUNCILS[id].contact}
      ]).length,
      1
    );
    assert.match(config.note, /council checks/);
    for (const question of Object.values(config.questions))
      assert.match(question, /disabled/);
    assert.doesNotMatch(
      Object.values(config.questions).join(' '),
      /diagnos|benefit|medical|name|date of birth/i
    );
  }
  assert.match(
    COUNCILS.newham.propertyDiscountGuidance.paymentNote,
    /020 8430 2000/
  );
  assert.match(
    COUNCILS.southwark.propertyDiscountGuidance.paymentNote,
    /continue paying/
  );
});
