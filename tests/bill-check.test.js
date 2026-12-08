import test from 'node:test';
import assert from 'node:assert/strict';
import {COUNCILS} from '../dist/councils.js';
import {estimateCouncilTax} from '../dist/cost-estimate.js';
import {compareCouncilTaxBill} from '../dist/bill-check.js';

const asOf = '2026-12-07';
const input = (councilId = 'newham') => ({councilId, taxYear: '2026/27', band: 'C', from: '2026-04-01', to: '2027-03-31',
  chargePence: COUNCILS[councilId].annualCharges.years['2026/27'].bands.C, adjustment: 'none', comparisonConfirmed: true});
const compare = value => compareCouncilTaxBill(value, COUNCILS[value.councilId], asOf);

test('compares all published bands for both councils without treating a difference as debt or a refund', () => {
  for (const councilId of ['newham', 'southwark']) for (const band of 'ABCDEFGH') {
    const rate = COUNCILS[councilId].annualCharges.years['2026/27'].bands[band];
    const value = compare({...input(councilId), band, chargePence: rate + 12345});
    assert.equal(value.annualPence, rate); assert.equal(value.estimatedPence, rate);
    assert.equal(value.differencePence, 12345); assert.equal(value.comparison, 'above');
    assert.equal(value.kind, 'bill-arithmetic-comparison');
    assert.equal(compare({...input(councilId), band, chargePence: rate - 1}).comparison, 'below');
    assert.equal(compare({...input(councilId), band, chargePence: rate}).comparison, 'matches');
    assert.match(value.source.url, new RegExp(councilId + '\\.gov\\.uk'));
    assert(!Object.hasOwn(value, 'refund') && !Object.hasOwn(value, 'amountDue'));
  }
});

test('partial periods include both dates and agree exactly with the existing estimator', () => {
  for (const [from, to, days] of [['2026-04-01', '2026-04-01', 1], ['2026-12-01', '2026-12-31', 31], ['2027-03-31', '2027-03-31', 1]]) {
    const value = {...input(), from, to};
    const result = compare(value), existing = estimateCouncilTax({councilId: value.councilId, taxYear: value.taxYear,
      band: value.band, from, to}, COUNCILS.newham, asOf);
    assert.equal(result.days, days); assert.equal(result.estimatedPence, existing.amountPence);
    assert.equal(result.yearDays, 365);
  }
});

test('discount scenario uses configured percentage and is not applied again when already on the bill', () => {
  const full = compare(input());
  assert.equal(full.singlePersonScenario.percent, 25);
  assert.equal(full.singlePersonScenario.estimatedPence, 129615);
  assert.equal(full.singlePersonScenario.savingPence, 43205);
  const already = compare({...input(), adjustment: 'single-person', chargePence: 129615});
  assert.equal(already.estimatedPence, 129615); assert.equal(already.differencePence, 0);
  assert.equal(already.discountPercent, 25); assert.equal(already.singlePersonScenario, null);
  const oneDay = compare({...input(), band: 'A', from: '2026-04-01', to: '2026-04-01', adjustment: 'single-person'});
  assert.equal(oneDay.estimatedPence, Math.round(129615 * 75 / (365 * 100)));
});

test('alternative dates use the same selected discount and are reported separately, not added to savings', () => {
  const result = compare({...input(), proposedFrom: '2026-05-01', proposedTo: '2027-03-31'});
  assert.equal(result.proposedPeriod.days, 335);
  assert.equal(result.proposedPeriod.estimatedPence, Math.round(172820 * 335 / 365));
  assert.equal(result.proposedPeriod.periodDifferencePence, result.estimatedPence - result.proposedPeriod.estimatedPence);
  assert.equal(result.proposedPeriod.differencePence, result.chargePence - result.proposedPeriod.estimatedPence);
  assert.equal(result.singlePersonScenario.savingPence, 43205);
  const discounted = compare({...input(), adjustment: 'single-person', proposedFrom: '2026-05-01', proposedTo: '2027-03-31'});
  assert.equal(discounted.proposedPeriod.estimatedPence, Math.round(172820 * 335 * 75 / (365 * 100)));
  assert.equal(discounted.singlePersonScenario, null);
  assert.equal(compare({...input(), proposedFrom: '2026-04-01', proposedTo: '2027-03-31'}).proposedPeriod.periodDifferencePence, 0);
});

test('a synthetic leap-year fixture uses 366 days and includes February 29', () => {
  const council = structuredClone(COUNCILS.newham);
  council.annualCharges.years['2023/24'] = {...council.annualCharges.years['2026/27'], from: '2023-04-01', to: '2024-03-31'};
  const result = compareCouncilTaxBill({...input(), taxYear: '2023/24', from: '2024-02-29', to: '2024-03-01'}, council, asOf);
  assert.equal(result.yearDays, 366); assert.equal(result.days, 2); assert.equal(result.estimatedPence, Math.round(172820 * 2 / 366));
});

test('refuses balances, mixed adjustments, incomplete alternatives, bad dates and unknown years or councils', () => {
  for (const changes of [{comparisonConfirmed: false}, {comparisonConfirmed: 'true'}, {adjustment: 'unknown'}, {adjustment: 'student'},
    {from: '2026-02-30'}, {from: '2027-03-31', to: '2026-04-01'}, {from: '2025-04-01'}, {to: '2027-04-01'}, {taxYear: '2027/28'},
    {band: 'unknown'}, {proposedFrom: '2026-05-01'}, {proposedTo: '2027-03-31'}, {proposedFrom: '', proposedTo: ''},
    {proposedFrom: '2026-02-30', proposedTo: '2027-03-31'}, {proposedFrom: '2026-05-01', proposedTo: '2027-04-01'},
    {unexpected: 'ignored?'}]) assert.throws(() => compare({...input(), ...changes}));
  assert.throws(() => compareCouncilTaxBill({...input(), councilId: 'southwark'}, COUNCILS.newham, asOf));
  assert.throws(() => compareCouncilTaxBill({...input(), councilId: 'elsewhere'}, {id: 'elsewhere'}, asOf));
  for (const chargePence of [-1, 1.5, NaN, Infinity, '172820', 1e9 + 1, Number.MAX_SAFE_INTEGER])
    assert.throws(() => compare({...input(), chargePence}));
  assert.equal(compare({...input(), chargePence: 0}).comparison, 'below');
  assert.throws(() => compareCouncilTaxBill(Object.create(input()), COUNCILS.newham, asOf));
});

test('stale or missing published rates and invalid configured discounts fail closed', () => {
  assert.throws(() => compareCouncilTaxBill(input(), COUNCILS.newham, '2027-02-01'), /overdue/);
  for (const mutate of [c => {delete c.annualCharges;}, c => {c.annualCharges.years['2026/27'].source.url = 'https://unverified.test/rates';},
    c => {c.verifiedRules.singlePersonDiscountPercent = 0;}, c => {c.verifiedRules.singlePersonDiscountPercent = 25.5;}]) {
    const council = structuredClone(COUNCILS.newham); mutate(council);
    assert.throws(() => compareCouncilTaxBill(input(), council, asOf));
  }
});

test('synthetic period stress test agrees with exact integer arithmetic across both boroughs and every band', () => {
  const start = Date.parse('2026-04-01T00:00:00Z'), date = day => new Date(start + day * 86400000).toISOString().slice(0, 10);
  let seed = 47, checked = 0;
  const random = limit => {seed = (seed * 1664525 + 1013904223) >>> 0; return seed % limit;};
  for (const councilId of ['newham', 'southwark']) for (const band of 'ABCDEFGH') for (let sample = 0; sample < 64; sample++) {
    const first = random(365), last = first + random(365 - first), days = last - first + 1;
    const adjustment = sample % 2 ? 'single-person' : 'none';
    const annual = COUNCILS[councilId].annualCharges.years['2026/27'].bands[band];
    const numerator = BigInt(annual) * BigInt(days) * BigInt(adjustment === 'none' ? 100 : 75);
    const expected = Number((numerator + 18250n) / 36500n);
    const result = compare({...input(councilId), band, from: date(first), to: date(last), adjustment, chargePence: expected});
    assert.equal(result.estimatedPence, expected); assert.equal(result.differencePence, 0);
    assert.equal(result.comparison, 'matches'); checked++;
  }
  assert.equal(checked, 1024);
});
