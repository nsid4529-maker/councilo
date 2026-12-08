import test from 'node:test';
import assert from 'node:assert/strict';
import {shortcutTask,profileUpdates} from '../dist/profile-shortcuts.js';

const record = (agentRead=true) => ({consent:{storage:true,agentRead},accounts:{
  newham:{accountReference:'N123',fullName:'Alex Resident',address:'1 Newham Road',postcode:'E6 1AA',email:'alex@example.test',firstName:'',dateOfBirth:''},
  southwark:{accountReference:'S456',address:'2 Southwark Road'}
}});

test('shortcuts choose supported tasks without treating a refund chase as a new refund application',()=>{
  assert.equal(shortcutTask('bill').task,'billing');
  assert.equal(shortcutTask('missing-payment').task,'payment-query');
  assert.equal(shortcutTask('refund-chase').task,'billing');
  assert.match(shortcutTask('refund-chase').goal,/existing.*refund request/);
  assert.equal(shortcutTask('moving').task,'moving');
  for(const action of ['ebilling','connect-account','__proto__','unknown'])assert.throws(()=>shortcutTask(action));
  const preset=shortcutTask('bill');preset.task='refund';assert.equal(shortcutTask('bill').task,'billing');
});

test('automatic profile reuse requires live storage and agent consent, while explicit per-task reuse changes no saved consent',()=>{
  const current={accountReference:''};
  assert.deepEqual(profileUpdates(record(), 'newham', current),{accountReference:'N123'});
  const revoked=record(false),snapshot=structuredClone(revoked);
  assert.deepEqual(profileUpdates(revoked,'newham',current),{});
  assert.deepEqual(profileUpdates(revoked,'newham',current,{oneTask:true}),{accountReference:'N123'});
  assert.deepEqual(revoked,snapshot);
  assert.deepEqual(profileUpdates(revoked,'newham',current,{oneTask:'true'}),{});
  assert.deepEqual(profileUpdates({...record(),consent:{storage:false,agentRead:true}},'newham',current,{oneTask:true}),{});
  assert.deepEqual(profileUpdates(null,'newham',current,{oneTask:true}),{});
});

test('profile reuse stays within the selected council and maps only existing matching fields',()=>{
  const current={accountReference:'',oldAddress:'',oldPostcode:''};
  assert.deepEqual(profileUpdates(record(),'newham',current),{oldAddress:'1 Newham Road',oldPostcode:'E6 1AA',accountReference:'N123'});
  assert.deepEqual(profileUpdates(record(),'southwark',current),{oldAddress:'2 Southwark Road',accountReference:'S456'});
  assert.deepEqual(profileUpdates(record(),'hackney',current),{});
  assert.deepEqual(profileUpdates({...record(),accounts:{}},'newham',current),{});
  assert.deepEqual(profileUpdates(record(),'newham',{accountReference:''}),{accountReference:'N123'});
});

test('typed values, deliberate removals and reviewed messages survive delayed profile loading',()=>{
  const current={accountReference:'MY CURRENT REF',oldAddress:'',email:'',message:'My exact reviewed draft'};
  assert.deepEqual(profileUpdates(record(),'newham',current,{edited:['oldAddress','email']}),{});
  assert.equal(current.message,'My exact reviewed draft');
  const extra=record();extra.accounts.newham.message='Do not replace my draft';
  assert.deepEqual(profileUpdates(extra,'newham',{message:''}),{});
});

test('skipped details are not inferred and moving dates or destination are never sourced from the profile',()=>{
  const saved=record();Object.assign(saved.accounts.newham,{moveDate:'2026-12-03',tenancyEndDate:'2026-12-04',newAddress:'Wrong destination',newPostcode:'XX1 1XX'});
  const current={fullName:'',firstName:'',lastName:'',dateOfBirth:'',newAddress:'',newPostcode:'',moveDate:'',tenancyEndDate:''};
  assert.deepEqual(profileUpdates(saved,'newham',current),{fullName:'Alex Resident'});
});
