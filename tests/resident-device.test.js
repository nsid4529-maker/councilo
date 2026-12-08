import test from 'node:test';
import assert from 'node:assert/strict';
import {readDevicePlan, saveDevicePlan, forgetDevicePlan} from '../dist/resident-session.js';
const value = () => ({answers:{moment:'just-moved', council:'newham', household:'one-adult', moneyTight:'yes', helper:false,
  moveDate:'2026-12-01', printedDeadline:'2026-12-20', name:'PRIVATE', address:'PRIVATE', bill:'PRIVATE'},
  completed:['report'], checkDate:'2027-01-05', letter:'PRIVATE'});
function memory() {let raw;return {getItem:()=>raw,setItem:(_,v)=>{raw=v;},removeItem:()=>{raw=undefined;}};}
test('device plan requires explicit consent and preserves only agreed categories, dates and progress',()=>{
  const storage=memory(); assert.equal(saveDevicePlan(value(),false,storage),false); assert.equal(storage.getItem(),undefined);
  assert(saveDevicePlan(value(),true,storage));assert(!storage.getItem().includes('PRIVATE'));
  const read=readDevicePlan(storage);assert.equal(read.answers.moveDate,'2026-12-01');assert.deepEqual(read.completed,['report']);
  assert.equal(read.checkDate,'2027-01-05');assert(!storage.getItem().includes('expires'));
  assert(forgetDevicePlan(storage));assert.equal(readDevicePlan(storage),null);
});
test('invalid or corrupt device plans are not used and unavailable storage is handled',()=>{
  for(const raw of ['{','x'.repeat(4097),JSON.stringify({...value(),version:1,consent:false})]) {
    const storage=memory();storage.setItem('',raw);assert.equal(readDevicePlan(storage),null);assert.equal(storage.getItem(),undefined);
  }
  for(const change of [{checkDate:'2026-02-30'},{completed:['<script>']},{completed:Array(6).fill('report')},
    {answers:{...value().answers,council:'lambeth'}},{answers:{...value().answers,moveDate:'yesterday'}}]) {
    assert.equal(saveDevicePlan({...value(),...change},true,memory()),false);
  }
  const denied={getItem(){throw Error('denied');},setItem(){throw Error('quota');},removeItem(){throw Error('denied');}};
  assert.equal(saveDevicePlan(value(),true,denied),false);assert.equal(readDevicePlan(denied),null);assert.equal(forgetDevicePlan(denied),false);
});
