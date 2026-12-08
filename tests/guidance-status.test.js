import test from 'node:test';
import assert from 'node:assert/strict';
import {COUNCILS} from '../dist/councils.js';
import {guidanceStatus} from '../dist/guidance-status.js';
const asOf='2026-12-04';
test('Southwark closed fund cannot be offered as accepting applications; successor remains unverified with current contact alternative',()=>{
 const {hardshipFund,crisisFund,localSupport}=COUNCILS.southwark.supportOptions;
 assert.equal(guidanceStatus(hardshipFund,{asOf}).state,'closed');assert.equal(guidanceStatus(hardshipFund,{asOf}).canOfferApplication,false);assert.match(hardshipFund.note,/no longer available/);
 assert.equal(guidanceStatus(crisisFund,{asOf}).state,'unverified');assert.match(crisisFund.note,/not verified/);assert.match(crisisFund.note,/does not confirm support or cancel/);assert.match(crisisFund.url,/crisis-and-resilience-fund$/);
 for(const item of [hardshipFund,crisisFund,localSupport]){assert.equal(item.fallback.telephone,'020 7525 2434');assert.match(item.fallback.url,/get-help-claiming-benefits$/);assert.equal(item.checked,asOf);assert(item.applicability);assert(item.sources.length);}
 assert.match(localSupport.note,/goods or services rather than cash/);assert.equal(COUNCILS.newham.supportOptions,undefined);
});
test('all configured topics expose source provenance and refuse numeric or deadline generation',()=>{
 assert.deepEqual(Object.keys(COUNCILS).sort(),['newham','southwark']);
 for(const council of Object.values(COUNCILS))for(const topic of Object.values(council.guidanceTopics)){
  const status=guidanceStatus(topic,{asOf});assert.equal(status.current,true);assert.equal(status.canGenerateAmount,false);assert.equal(status.canGenerateDeadline,false);assert(topic.sources.length);assert(topic.applicability);
  for(const source of [...topic.sources,...topic.conflicts.flatMap(item=>item.sources)]){assert(source.url.startsWith('https://'));assert.equal(source.checked,asOf);assert.equal(source.reviewAfter,'2027-01-04');}
  if(topic.conflicts.length){assert.equal(status.state,'conflict');assert(status.messages.length>=topic.conflicts.length);}
 }
});
test('expiry boundary, future checks, invalid dates and missing metadata fail closed without hiding conflict or closed-route facts',()=>{
 const fee=COUNCILS.newham.guidanceTopics.fees;
 assert.equal(guidanceStatus(fee,{asOf:'2027-01-03'}).current,true);
 for(const date of ['2027-01-04','2026-12-03','2026-02-30','nonsense']){const status=guidanceStatus(fee,{asOf:date});assert.equal(status.current,false);assert.equal(status.state,'needs-review');assert(status.messages.some(s=>s.includes('conflicting summons')));assert.equal(status.canGenerateDeadline,false);}
 for(const bad of [null,{}, {...fee,checked:'2026-02-30'},{...fee,reviewAfter:fee.checked},{...fee,applicability:''}])assert.equal(guidanceStatus(bad,{asOf}).current,false);
 const closed=guidanceStatus(COUNCILS.southwark.supportOptions.hardshipFund,{asOf:'2027-02-01'});assert.equal(closed.state,'closed');assert.equal(closed.current,false);assert.match(closed.messages.join(' '),/closed.*source review/);
});
test('fee and premium conflicts stay council-specific and dated; no numerical machine rule supplied',()=>{
 const n=COUNCILS.newham.guidanceTopics,s=COUNCILS.southwark.guidanceTopics;
 assert.match(n.fees.conflicts.map(x=>x.summary).join(' '),/1 May 2026/);assert.match(n.fees.conflicts.map(x=>x.summary).join(' '),/transition rules have not been determined/);
 assert.match(n.premiums.conflicts[0].summary,/one year from April 2024/);assert.equal(s.premiums,undefined);
 assert.doesNotMatch(JSON.stringify(s.fees),/£66.50|oneSource/);
 for(const topic of [n.fees,n.premiums,s.fees,s.appeals])for(const value of Object.values(topic))assert.notEqual(typeof value,'number');
 assert.match(s.appeals.conflicts[0].summary,/Housing Benefit/);
});
test('dispute subjects use separate routes and do not send court costs or address changes to earnings hardship',()=>{
 const n=COUNCILS.newham.disputeGuidance,s=COUNCILS.southwark.disputeGuidance;
 assert.equal(n.routes.earningsHardship,undefined);assert.match(s.routes.earningsHardship.url,/deducting-your-earnings$/);
 for(const c of [n,s]){assert.match(c.routes.courtCosts.note,/liability orders or payment disputes/);assert.notEqual(c.routes.courtCosts.url,c.routes.tribunal.url);assert.notEqual(c.routes.address.url,c.routes.tribunal.url);assert.match(c.tribunalPreparation,/thirty minutes/);for(const route of Object.values(c.routes))assert(route.note&&route.url.startsWith('https://'));}
 assert.match(n.routes.courtCosts.note,/does not cover nonpayment court costs/);assert.match(s.routes.earningsHardship.note,/not a liability, discount, court-cost or address-change appeal/);
});
test('recovery support and moved-out tracks preserve pending requests and named-agent boundary',()=>{
 for(const c of Object.values(COUNCILS)){assert.match(c.recoverySupportGuidance.note,/request, acknowledgement, decision, actual arrangement/);assert.match(c.moveRecoveryGuidance.reportTracks.hold,/request, acknowledgement or complaint is not a hold/);assert.match(c.moveRecoveryGuidance.applicability,/only if your notice names/);assert.match(c.moveRecoveryGuidance.routes.agentComplaint.url,/onesource.co.uk\/faq/);}
 const s=COUNCILS.southwark.recoverySupportGuidance;assert.match(s.benefitDeductionPrerequisite,/liability order naming/);assert.match(s.postalConfirmationNote,/confirmation by post/);assert.match(s.routes.benefitDeductions.url,/COUNCILTAXREQUESTBENEFITDEDUCTIONS/);assert.equal(COUNCILS.newham.recoverySupportGuidance.routes.benefitDeductions,undefined);
});
