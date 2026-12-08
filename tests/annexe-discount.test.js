import test from 'node:test';
import assert from 'node:assert/strict';
import {ANNEXE_DISCOUNT_FIELDS, annexeDiscountResult, annexeGuidanceCurrent} from '../dist/annexe-discount.js';
import {ANNEXE_DISCOUNT_GUIDANCE} from '../dist/council-annexe-guidance.js';
import {propertyDiscountLinks} from '../dist/property-discount.js';

const answers = (separateBand = 'yes', mainHomeUse = 'yes', relativeUse = 'no') => ({separateBand, mainHomeUse, relativeUse});
for (const councilId of ['newham', 'southwark']) {
  const guide = ANNEXE_DISCOUNT_GUIDANCE[councilId];
  test(`${councilId}: all 27 answer combinations route conservatively, with separate band required`, () => {
    for (const band of ['yes', 'no', 'unknown']) for (const main of ['yes', 'no', 'unknown']) for (const relative of ['yes', 'no', 'unknown']) {
      const value = answers(band, main, relative);
      const result = annexeDiscountResult(value, guide, '2026-12-06', councilId);
      assert.equal(result.kind, Object.values(value).includes('unknown') ? 'uncertain' :
        band === 'yes' && (main === 'yes' || relative === 'yes') ? 'check' : 'none');
      assert.doesNotMatch(result.message, /you qualify|you are eligible|you will receive/i);
    }
    assert.match(guide.distinction, /discount.*exemption.*disregard/i);
    assert.equal(propertyDiscountLinks(councilId, guide.routes).length, 1);
    assert.equal(propertyDiscountLinks(councilId, guide.sources).length, 2);
  });
  test(`${councilId}: absent, mismatched, future, expired and malformed source information cannot return a result`, () => {
    for (const invalid of [undefined, {}, {...guide, councilId: 'other'}, {...guide, checked: '2027-01-01'},
      {...guide, reviewAfter: '2026-12-06'}, {...guide, checked: '2026-02-30'}, {...guide, checkWhen: []},
      {...guide, checkWhen: [{}]}, {...guide, checkWhen: [{madeUp: 'yes'}]}, {...guide, questions: {}}, {...guide, results: {}}]) {
      assert.equal(annexeGuidanceCurrent(invalid, '2026-12-06', councilId), false);
      assert.equal(annexeDiscountResult(answers(), invalid, '2026-12-06', councilId).kind, 'source-due');
    }
    for (const date of ['bad', '2026-02-30', '2026-12-05', '2027-01-06'])
      assert.equal(annexeDiscountResult(answers(), guide, date, councilId).kind, 'source-due');
    assert.equal(annexeDiscountResult(answers(), guide, '2026-12-06', 'other').kind, 'source-due');
  });
}
test('malformed, hostile, missing and unexpected answers are rejected without being echoed', () => {
  const guide = ANNEXE_DISCOUNT_GUIDANCE.newham;
  for (const invalid of [null, [], 'yes', {}, {...answers(), privateName: 'example'}, Object.create(answers()),
    ...ANNEXE_DISCOUNT_FIELDS.flatMap(key => ['<script>bad</script>', true, 1, {}, [], null, undefined].map(value =>
      ({...answers(), [key]: value})))])
    assert.throws(() => annexeDiscountResult(invalid, guide, '2026-12-06', 'newham'), /^Error: Choose Yes, No or Not sure/);
});
