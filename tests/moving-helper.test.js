import test from 'node:test';
import assert from 'node:assert/strict';
import {createMovingRecord,reviewMovingDetails} from '../dist/moving-model.js';
import {movingHelperSeed,movingHelperCurrent} from '../dist/moving-helper.js';
import {fieldValue,validPayload} from '../extension/policy.js';
import {profileUpdates} from '../dist/profile-shortcuts.js';
const record=(fromCouncil='newham',toCouncil='southwark')=>reviewMovingDetails(createMovingRecord({id:'11111111-1111-4111-8111-111111111111',fromCouncil,toCouncil,details:{fullName:'Synthetic Multi Part Name',oldAddress:'1 Synthetic Road',newAddress:'2 Example Road',oldPostcode:'E1 1AA',newPostcode:'SE1 1AA',moveOutDate:'2026-11-20',moveInDate:'2026-11-22',oldTenancyEndDate:'2026-11-30',newTenancyStartDate:'2026-11-18',oldOwnershipEndDate:'2026-12-01',newOwnershipStartDate:'2026-11-17',phone:'020 0000 0000',tenure:'tenant'}}));
const field=label=>({visible:true,disabled:false,readOnly:false,type:'date',label,value:''});
test('both cross-borough directions reuse exact fields and select the correct independent moving date',()=>{
 for(const [from,to] of [['newham','southwark'],['southwark','newham']])for(const side of ['outgoing','incoming']){const source=record(from,to),seed=movingHelperSeed(source,side,'synthetic-revision');assert.equal(seed.moveContext.council,side==='outgoing'?from:to);assert.equal(seed.direction,side==='outgoing'?'out':'in');assert.equal(seed.facts.moveDate,side==='outgoing'?'2026-11-20':'2026-11-22');assert.equal(seed.facts.tenancyEndDate,side==='outgoing'?'2026-11-30':undefined);assert.equal(seed.facts.fullName,'Synthetic Multi Part Name');assert.equal(seed.facts.firstName,undefined);assert.equal(seed.facts.lastName,undefined);assert.equal(seed.facts.mobilePhone,undefined);assert.equal(seed.facts.homePhone,undefined);assert.equal(seed.facts.tenure,undefined);assert.equal(seed.moveContext.workspaceRevision,'synthetic-revision');assert(validPayload({task:'moving',council:seed.moveContext.council,direction:seed.direction,facts:seed.facts,moveContext:seed.moveContext,confirmed:true,identityScope:'a'.repeat(64),profileRevision:null}));}
});
test('within-borough unequal move dates never collapse into one fact; all distinct dates remain visible',()=>{
 const seed=movingHelperSeed(record('newham','newham'),'outgoing','rev');assert.equal(seed.direction,'within');assert.equal(seed.facts.moveDate,undefined);assert.equal(seed.timingDate,'2026-11-22');for(const key of ['moveOutDate','moveInDate','newTenancyStartDate','oldOwnershipEndDate','newOwnershipStartDate'])assert(seed.manual.some(item=>item.key===key));assert.equal(seed.facts.tenancyEndDate,'2026-11-30');const same=record('southwark','southwark');same.details.moveInDate=same.details.moveOutDate;assert.equal(movingHelperSeed(same,'incoming','rev').facts.moveDate,'2026-11-20');
});
test('unreviewed, unsaved and stale moving sources fail instead of quietly refreshing the task',()=>{
 const source=record(),seed=movingHelperSeed(source,'outgoing','rev');assert(movingHelperCurrent(structuredClone(source),source,seed.moveContext));const changed=structuredClone(source);changed.details.newAddress='Changed address';assert(!movingHelperCurrent(changed,source,seed.moveContext));changed.reviewed=false;assert.throws(()=>movingHelperSeed(changed,'outgoing','rev'),/review/);assert.throws(()=>movingHelperSeed(source,'outgoing',null),/encrypted workspace/);assert.throws(()=>movingHelperSeed(source,'bad','rev'));
});
test('saved profile cannot replace mapped moving values or derive names',()=>{
 const seed=movingHelperSeed(record(),'outgoing','rev');const current={...seed.facts,firstName:'',lastName:'',email:''};const updates=profileUpdates({consent:{storage:true},accounts:{newham:{fullName:'Stale profile name',address:'Stale old address',postcode:'XX1 1XX',email:'synthetic@example.test'}}},'newham',current,{oneTask:true,edited:Object.keys(seed.facts)});assert.deepEqual(updates,{email:'synthetic@example.test'});assert.equal(seed.facts.fullName,'Synthetic Multi Part Name');
});
test('even an AI mapping cannot exchange moving, tenancy and ownership dates or guess an ambiguous moving postcode',()=>{
 const facts={moveDate:'2026-11-20',tenancyEndDate:'2026-11-30',oldPostcode:'E1 1AA'};
 for(const label of ['Tenancy start date','Ownership end date','Purchase date','Sale date'])assert.equal(fieldValue('newham',field(label),facts,'moveDate').kind,'unsupported');
 for(const label of ['Moving date','Tenancy start date','Ownership end date'])assert.equal(fieldValue('newham',field(label),facts,'tenancyEndDate').kind,'unsupported');
 assert.equal(fieldValue('newham',field('Actual moving date'),facts,'moveDate').kind,'fill');assert.equal(fieldValue('newham',field('Tenancy end date'),facts,'tenancyEndDate').kind,'fill');
 const prompt={...field("What's your postcode?"),type:'text'};assert.equal(fieldValue('southwark',prompt,facts,undefined,{task:'moving'}).kind,'unsupported');assert.equal(fieldValue('southwark',prompt,facts,undefined,{task:'billing'}).kind,'fill');
});

test('linked date and address fields refuse the opposite side even when AI proposes the key',()=>{
 const facts={moveDate:'2026-11-20',tenancyEndDate:'2026-11-30',oldAddress:'1 Synthetic Road',newAddress:'2 Example Road',oldPostcode:'E1 1AA'},context={task:'moving',direction:'out',moveContext:{}};
 assert.equal(fieldValue('newham',field('Date you moved in'),facts,'moveDate',context).kind,'unsupported');assert.equal(fieldValue('newham',field('Date you moved out'),facts,'moveDate',{...context,direction:'in'}).kind,'unsupported');assert.equal(fieldValue('newham',field('New tenancy end date'),facts,'tenancyEndDate',context).kind,'unsupported');
 assert.equal(fieldValue('newham',{...field('New address'),type:'textarea'},facts,'oldAddress',context).kind,'unsupported');assert.equal(fieldValue('newham',{...field('Current address'),type:'textarea'},facts,'oldAddress',context).kind,'unsupported');assert.equal(fieldValue('newham',{...field('Previous address'),type:'textarea'},facts,'oldAddress',context).kind,'fill');assert.equal(fieldValue('newham',field('Date you moved out'),facts,'moveDate',context).kind,'fill');
});
