import test from 'node:test';
import assert from 'node:assert/strict';
import {singlePersonSavingExample,assessHousehold,householdSignature} from '../dist/household.js';
const day='2026-12-04';
const profile=(members=['adult'],tenure='tenant')=>({adults:members.length,tenure,household:{version:1,members,tenure,reviewedSignature:householdSignature(tenure,members)}});
test('published 2026/27 Band D examples show approximately £486 Newham and £492 Southwark, never a resident balance',()=>{
 const n=singlePersonSavingExample('newham',day),s=singlePersonSavingExample('southwark',day);assert.equal(n.annualPence,194423);assert.equal(s.annualPence,196726);assert.equal(Math.round(n.savingPence/100),486);assert.equal(Math.round(s.savingPence/100),492);assert.equal(n.band,'D');assert.equal(n.taxYear,'2026/27');assert.match(n.source,/newham.gov.uk/);
 assert.deepEqual(assessHousehold('newham',profile(),{asOf:day}).savingExample,n);
});
test('no estimate for unknown/review-needed household, students, another council or stale rates',()=>{
 for(const p of [profile(['unknown']),profile(['student']),profile(['adult'],'unknown'),{...profile(),household:{...profile().household,reviewedSignature:''}}])assert.equal(assessHousehold('newham',p,{asOf:day}).savingExample,null);
 for(const date of ['2026-12-03','2027-01-04','2027-04-01','invalid'])assert.equal(singlePersonSavingExample('newham',date),null);assert.equal(singlePersonSavingExample('lambeth',day),null);
});
