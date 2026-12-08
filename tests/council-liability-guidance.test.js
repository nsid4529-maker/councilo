import test from 'node:test';
import assert from 'node:assert/strict';
import {jointLiabilityGuidance} from '../dist/council-liability-guidance.js';
import {COUNCILS} from '../dist/councils.js';

test('joint liability is qualified and never allocates shares or decides liability', () => {
  for (const council of ['newham','southwark']) {
    const guide = jointLiabilityGuidance(council,{asOf:'2026-12-06'});
    assert.equal(guide.current,true);
    assert.match(guide.explanation,/If you are jointly and severally liable/);
    assert.match(guide.explanation,/whole unpaid/);
    assert.match(guide.exceptions,/HMO.*student status/);
    assert.match(guide.nextStep,/for which dates and why/);
    assert.equal(guide.routes[0].url,COUNCILS[council].householdGuidance.sources.liability.url);
    assert.equal(guide.routes[1].url,COUNCILS[council].householdGuidance.sources.student.url);
    assert.equal(Object.hasOwn(guide,'shares'),false);
    assert.equal(Object.hasOwn(guide,'liable'),false);
  }
  assert.equal(jointLiabilityGuidance('lambeth'),null);
  assert.equal(jointLiabilityGuidance('__proto__'),null);
});

test('expired, future and malformed review dates suppress substantive liability claims', () => {
  for (const asOf of ['2026-12-05','2027-01-06','2026-02-30','bad']) {
    const guide=jointLiabilityGuidance('newham',{asOf});
    assert.equal(guide.current,false);
    assert.match(guide.explanation,/fresh source review/);
    assert.doesNotMatch(guide.explanation,/whole unpaid Council Tax bill/);
    assert.equal(guide.routes.length,3);
  }
});

test('reused council URLs fail closed for hostile destinations and never change their source config', () => {
  const source=COUNCILS.newham.householdGuidance.sources.liability, original=source.url;
  try {
    for (const url of ['javascript:alert(1)','https://newham.gov.uk.evil.test/','https://user@www.newham.gov.uk/',
      'https://www.newham.gov.uk:123/','https://www.southwark.gov.uk/',null]) {
      source.url=url;
      const guide=jointLiabilityGuidance('newham',{asOf:'2026-12-06'});
      assert(!guide.routes.some(route=>route.label==='Council guidance: who should pay'));
      assert.equal(source.url,url);
    }
  } finally {source.url=original;}
});
