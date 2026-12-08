import test from 'node:test';
import assert from 'node:assert/strict';
import {careLeaverResult, careLeaverLinks} from '../dist/care-leaver.js';
import {CARE_LEAVER_GUIDANCE} from '../dist/council-care-leaver-guidance.js';
const council = id => ({id, careLeaverGuidance: structuredClone(CARE_LEAVER_GUIDANCE[id])});
const answers = {ageBand: '18-24', careLeaver: 'yes'};
test('both councils discover a possible route without an award; age ranges stay in council configuration', () => {
  for (const id of ['newham', 'southwark']) {
    const selected = council(id);
    assert.equal(careLeaverResult(answers, selected, '2026-12-06').kind, 'check');
    assert.match(careLeaverResult(answers, selected, '2026-12-06').message, /not confirm|not confirmation/);
    for (const ageBand of ['under-18', '25-plus']) {
      const result = careLeaverResult({...answers, ageBand}, selected, '2026-12-06');
      assert.equal(result.kind, 'other');
      assert.match(result.message, /does not rule out/);
    }
    selected.careLeaverGuidance.checkAgeBands = ['25-plus'];
    assert.equal(careLeaverResult(answers, selected, '2026-12-06').kind, 'other');
  }
  assert.match(CARE_LEAVER_GUIDANCE.newham.note, /not to use its ordinary Council Tax Reduction/);
  assert.match(CARE_LEAVER_GUIDANCE.southwark.conflicts[0].summary, /2024 policy.*Southwark’s care.*March 2025/);
  assert.equal(CARE_LEAVER_GUIDANCE.southwark.conflicts[0].url,
    'https://services.southwark.gov.uk/assets/attach/253809/Southwark-Council-Tax-Section-13A-policy-2024.pdf');
  assert.match(CARE_LEAVER_GUIDANCE.southwark.results.check, /sources differ in scope/);
});
test('unknown and declined answers never imply eligibility or a refusal', () => {
  for (const ageBand of ['unknown', 'under-18', '18-24', '25-plus']) {
    for (const careLeaver of ['unknown', 'yes', 'no']) {
      const result = careLeaverResult({ageBand, careLeaver}, council('southwark'), '2026-12-06');
      const expected = ageBand === 'unknown' || careLeaver === 'unknown' ? 'uncertain' :
        ageBand === '18-24' && careLeaver === 'yes' ? 'check' : 'other';
      assert.equal(result.kind, expected);
    }
  }
});
test('exact review boundary, future sources, invalid dates and missing config safely fall back', () => {
  const selected = council('southwark');
  assert.equal(careLeaverResult(answers, selected, '2027-01-05').kind, 'check');
  for (const date of ['2027-01-06', '2026-12-05', '2026-02-30', 'not a date'])
    assert.equal(careLeaverResult(answers, selected, date).kind, 'source-due');
  for (const key of ['checked', 'reviewAfter', 'applicability', 'ageBands', 'checkAgeBands', 'results', 'councilId']) {
    const missing = council('newham');
    delete missing.careLeaverGuidance[key];
    assert.equal(careLeaverResult(answers, missing, '2026-12-06').kind, 'source-due', key);
  }
  for (const selected of [{id: 'other'}, {id: 'newham'}, null,
    {id: 'newham', careLeaverGuidance: CARE_LEAVER_GUIDANCE.southwark}])
    assert.equal(careLeaverResult(answers, selected, '2026-12-06').kind, 'source-due');
});
test('unexpected sensitive fields and malformed answers are rejected', () => {
  for (const value of [null, [], {}, {...answers, birthDate: '2005-01-01'}, {...answers, ageBand: '21'},
    {...answers, careLeaver: true}, {...answers, careLeaver: '<script>'}])
    assert.throws(() => careLeaverResult(value, council('newham'), '2026-12-06'), /Choose an age group/);
});
test('official links stay council-scoped and reject attacker URLs', () => {
  const links = ['https://www.newham.gov.uk/CTR', 'https://www.southwark.gov.uk/council-tax',
    'https://www.newham.gov.uk.evil.test/', 'javascript:alert(1)', 'http://www.newham.gov.uk/',
    'https://user@www.newham.gov.uk/', 'https://www.newham.gov.uk:9443/'].map(url => ({url, label: 'Source'}));
  assert.deepEqual(careLeaverLinks('newham', links), links.slice(0, 1));
  assert.deepEqual(careLeaverLinks('other', links), []);
});
