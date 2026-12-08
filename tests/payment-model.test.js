import test from 'node:test';
import assert from 'node:assert/strict';
import {taxYearForDate, councilReadingSummary} from '../dist/payment-model.js';

test('tax year rolls over on 1 April and accepts historical entries', () => {
  assert.equal(taxYearForDate('2027-03-31'), '2026/27');
  assert.equal(taxYearForDate('2027-04-01'), '2027/28');
  assert.equal(taxYearForDate('2028-02-29'), '2027/28');
  assert.equal(taxYearForDate('2000-04-01'), '2000/01');
  assert.throws(() => taxYearForDate('2026-02-30'));
});

const fixture = () => ({retrievedAt:'2026-12-04T09:00:00.000Z',arrearsPence:12000,allYearsBalancePence:36000,
  lastPayment:{date:'2026-11-12',amountPence:12000},
  instalments:[{date:'2026-11-01',amountPence:12000},{date:'2026-12-01',amountPence:12000},{date:'2027-01-01',amountPence:12000},{date:'2027-02-01',amountPence:12000}]});

test('receipt never becomes new debt or guessed settlement and reconciliation never double subtracts it', () => {
  const record=fixture(), before=structuredClone(record);
  const summary=councilReadingSummary(record,new Date('2026-12-04T12:00:00Z'));
  assert.equal(summary.balancePence,36000);
  assert.equal(summary.listedTotal,36000);
  assert.equal(summary.reconciles,true);
  assert.equal(summary.receipt.amountPence,12000);
  assert(summary.upcoming.every(row=>row.settlement==='unknown'));
  assert(summary.past.every(row=>row.settlement==='unknown'));
  assert.deepEqual(record,before);
});

test('reading preserves historical source date while identifying dates that have since passed', () => {
  const summary=councilReadingSummary(fixture(),new Date('2027-01-02T12:00:00Z'));
  assert.equal(summary.readingDay,'2026-12-04');
  assert.equal(summary.hasPassedDates,true);
  assert.equal(summary.ageDays,29);
  assert.equal(summary.sourceMethod,'manually-supplied');
  assert.equal(summary.upcoming.length,2);
  assert.equal(councilReadingSummary({...fixture(),allYearsBalancePence:1},new Date('2026-12-04T12:00:00Z')).reconciles,false);
});

test('London summer midnight does not misclassify the reading day', () => {
  const summary=councilReadingSummary({...fixture(),retrievedAt:'2026-06-01T23:30:00.000Z'},new Date('2026-06-02T00:00:00Z'));
  assert.equal(summary.readingDay,'2026-06-02');
  assert.equal(summary.ageDays,0);
});

test('a separately captured next payment triggers the stale-date warning even without an instalment schedule', () => {
  const record={...fixture(),instalments:[],nextPayment:{date:'2027-01-01',amountPence:12000}};
  assert.equal(councilReadingSummary(record,new Date('2027-01-01T12:00:00Z')).hasPassedDates,false);
  const summary=councilReadingSummary(record,new Date('2027-01-02T12:00:00Z'));
  assert.equal(summary.hasPassedDates,true);
  assert.equal(summary.balancePence,36000);
  assert.equal(summary.upcoming.length,0);
  assert.equal(councilReadingSummary({...record,nextPayment:null},new Date('2027-01-02T12:00:00Z')).hasPassedDates,false);
});
