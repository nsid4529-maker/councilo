import test from 'node:test';
import assert from 'node:assert/strict';
import {readResidentSession, saveResidentSession, clearResidentSession, freeCheckHouseholdSummary} from '../dist/resident-session.js';
const now = Date.now();
const snapshot = () => ({answers:{moment:'settled',council:'newham',household:'multiple-adults',moneyTight:'no',helper:false},
  screen:'plan', navigation:{id:'123-0.3',index:1,screens:['moment','plan']}});
function memory() {let raw; return {getItem:()=>raw, setItem:(_,value)=>{raw=value;},removeItem:()=>{raw=undefined;}};}
test('session accepts only bounded categories and never stores additional private fields', () => {
  const storage=memory(), value=snapshot(); value.answers.address='PRIVATE'; value.answers.raw='SECRET'; value.letter='PRIVATE';
  assert(saveResidentSession(value,storage,now));
  assert(!storage.getItem().includes('PRIVATE') && !storage.getItem().includes('SECRET'));
  assert.deepEqual(freeCheckHouseholdSummary(storage),{council:'newham',household:'multiple-adults',helper:false});
  assert.equal(readResidentSession(storage,now+86400000),null);
});
test('invalid, oversized, expired or corrupt storage is discarded rather than used', () => {
  for (const modify of [value=>{value.answers.household='admin';},value=>{value.navigation.index=-1;},
    value=>{value.navigation.screens=Array(101).fill('plan');},value=>{value.answers.helper='true';},
    value=>{value.screen='<script>';},value=>{value.answers.council='elsewhere';}]) {
    const storage=memory(),value=snapshot();modify(value);assert.equal(saveResidentSession(value,storage,now),false);
    assert.equal(readResidentSession(storage,now),null);
  }
  for (const raw of ['{','x'.repeat(4097),JSON.stringify({...snapshot(),version:1,expires:now-1})]) {
    const storage=memory();storage.setItem('',raw);assert.equal(readResidentSession(storage,now),null);assert.equal(storage.getItem(),undefined);
  }
});
test('clear removes the tab session and unknown household cannot be handed off', () => {
  const storage=memory(),value=snapshot();value.answers.household='unknown';saveResidentSession(value,storage,now);
  assert.equal(freeCheckHouseholdSummary(storage),null);clearResidentSession(storage);assert.equal(readResidentSession(storage),null);
});
