import test from 'node:test';
import assert from 'node:assert/strict';
import {createFlatmateLedger,updateFlatmateLedger,confirmFlatmateAgreement,addFlatmateContribution,reverseFlatmateContribution,flatmateBalances,isValidFlatmateLedger,isValidFlatmateLedgers,validFlatmateLedgerUpdate,FLATMATE_MAX_CONTRIBUTIONS,FLATMATE_MAX_ENTRIES} from '../dist/flatmate-ledger.js';

const now='2026-12-04';
const id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
const input=()=>({id:id(1),label:'Synthetic winter shares',taxYear:'2026/27',sourceKind:'estimate',totalPence:10001,members:[{alias:'A',sharePence:5001},{alias:'B',sharePence:5000}]});
const draft=()=>createFlatmateLedger(input());
const agreed=()=>confirmFlatmateAgreement(draft());
const contribution=(record=agreed(),extra={})=>addFlatmateContribution(record,{id:id(2),alias:'A',date:'2026-12-01',amountPence:5001,...extra},now);

test('whole-penny shares exactly match the private total including remainder pennies and zero totals',()=>{
 const value=draft();assert(isValidFlatmateLedger(value));assert.equal(value.agreementConfirmed,false);assert.equal(value.sourceLabel,'');assert.equal(value.sourceDate,'');
 assert.deepEqual(flatmateBalances(value),{totalPence:10001,contributedPence:0,remainingPence:10001,members:[{alias:'A',sharePence:5001,contributedPence:0,remainingPence:5001},{alias:'B',sharePence:5000,contributedPence:0,remainingPence:5000}]});
 assert.throws(()=>createFlatmateLedger({...input(),members:[{alias:'A',sharePence:5000},{alias:'B',sharePence:5000}]}));
 const zero=createFlatmateLedger({...input(),totalPence:0,members:[{alias:'A',sharePence:0}]});assert.equal(flatmateBalances(zero).remainingPence,0);
 for(const bad of [-1,1.5,Number.NaN,Number.POSITIVE_INFINITY,1e9+1,'10001'])assert.throws(()=>createFlatmateLedger({...input(),totalPence:bad}));
});

test('copied bill labels require a dated source and never upgrade an estimate into council evidence',()=>{
 for(const patch of [{sourceKind:'copied-bill'},{sourceKind:'copied-bill',sourceLabel:'Synthetic bill'},{sourceKind:'copied-bill',sourceDate:'2026-12-01'},{sourceKind:'bank-payment'},{sourceLabel:null},{sourceDate:null},{agreementConfirmed:null}])assert.throws(()=>createFlatmateLedger({...input(),...patch}));
 const copied=createFlatmateLedger({...input(),sourceKind:'copied-bill',sourceLabel:'Synthetic bill copied by resident',sourceDate:'2026-12-01'});assert(isValidFlatmateLedger(copied));assert.equal(flatmateBalances(copied).contributedPence,0);assert.equal(draft().sourceKind,'estimate');
});

test('tax years are consecutive YYYY/YY and dates are real calendar dates',()=>{
 for(const taxYear of ['2026/28','2026/2027','26/27','2026','2026/2','2026/07','2026/27 '])assert.throws(()=>createFlatmateLedger({...input(),taxYear}));
 assert(isValidFlatmateLedger(createFlatmateLedger({...input(),taxYear:'2099/00'})));
 for(const sourceDate of ['2026-02-30','2026-13-01','not a date',null])assert.throws(()=>createFlatmateLedger({...input(),sourceDate}));
});

test('only bounded anonymous aliases and exact schema are accepted, with no contacts, credentials or account linkage fields',()=>{
 for(const bad of [null,{},[],{...draft(),members:null},{...draft(),members:[null]},{...draft(),entries:[null]},{...draft(),password:'not-collected'},{...draft(),councilId:'newham'},{...draft(),accountReference:'not-collected'}])assert.equal(isValidFlatmateLedger(bad),false);
 for(const members of [[],[{alias:'Named Person',sharePence:10001}],[{alias:'a',sharePence:10001}],[{alias:'M',sharePence:10001}],[{alias:'A',sharePence:5001},{alias:'A',sharePence:5000}],[{alias:'A',sharePence:10001,email:'no@example.test'}]])assert.throws(()=>createFlatmateLedger({...input(),members}));
 assert.throws(()=>createFlatmateLedger({...input(),label:'x'.repeat(81)}));assert.throws(()=>createFlatmateLedger({...input(),sourceLabel:'x'.repeat(161)}));assert.throws(()=>createFlatmateLedger({...input(),label:'\nSecret'}));
});

test('header edits clear agreement review; first contributions require explicit reconfirmation',()=>{
 const original=agreed(),changed=updateFlatmateLedger(original,{totalPence:12000,members:[{alias:'A',sharePence:6000},{alias:'B',sharePence:6000}]});
 assert.equal(changed.agreementConfirmed,false);assert.throws(()=>contribution(changed),/confirm/);assert.equal(original.totalPence,10001);
 const reviewed=confirmFlatmateAgreement(changed);assert(validFlatmateLedgerUpdate(original,reviewed));assert(isValidFlatmateLedger(contribution(reviewed)));assert.deepEqual(updateFlatmateLedger(original,{label:original.label}),original);
});

test('contributions stay private and may exceed an agreed share without implying council credit or receipt',()=>{
 const before=agreed(),after=contribution(before,{amountPence:12000}),balances=flatmateBalances(after);
 assert.equal(before.entries.length,0);assert.equal(after.sourceKind,'estimate');assert.equal(after.totalPence,10001);assert.equal(balances.contributedPence,12000);assert.equal(balances.remainingPence,-1999);assert.equal(balances.members[0].remainingPence,-6999);assert.equal(balances.members[1].remainingPence,5000);
 assert(!Object.hasOwn(after,'councilBalance'));assert(!Object.hasOwn(after,'paid'));
});

test('a reversal cancels exactly one original contribution while retaining every original fact',()=>{
 const paid=contribution(),before=structuredClone(paid.entries[0]),reversed=reverseFlatmateContribution(paid,{id:id(3),entryId:id(2),date:'2026-12-02'},now);
 assert.deepEqual(reversed.entries[0],before);assert.equal(paid.entries.length,1);assert.equal(reversed.entries[1].amountPence,5001);assert.equal(reversed.entries[1].alias,'A');assert.equal(reversed.entries[1].reversesId,id(2));assert.equal(flatmateBalances(reversed).contributedPence,0);
 assert.throws(()=>reverseFlatmateContribution(reversed,{id:id(4),entryId:id(2),date:'2026-12-03'},now));
 assert.throws(()=>reverseFlatmateContribution(reversed,{id:id(4),entryId:id(3),date:'2026-12-03'},now));
 assert.throws(()=>reverseFlatmateContribution(paid,{id:id(3),entryId:id(2),date:'2026-11-30'},now));
 for(const mutate of [entry=>entry.amountPence=5000,entry=>entry.alias='B',entry=>entry.reversesId=id(99)]){const bad=structuredClone(reversed);mutate(bad.entries[1]);assert.equal(isValidFlatmateLedger(bad),false);}
});

test('changing a mistaken contribution uses a full reversal plus a separate corrected contribution',()=>{
 const original=contribution(),reversed=reverseFlatmateContribution(original,{id:id(3),entryId:id(2),date:'2026-12-02'},now),corrected=contribution(reversed,{id:id(4),alias:'B',amountPence:4800,date:'2026-12-01'});
 assert(validFlatmateLedgerUpdate(original,corrected));assert.deepEqual(corrected.entries.slice(0,1),original.entries);assert.equal(flatmateBalances(corrected).members[0].contributedPence,0);assert.equal(flatmateBalances(corrected).members[1].contributedPence,4800);
});

test('recorded history cannot be edited, removed, reordered or moved to another ledger, even after every reversal',()=>{
 const first=contribution(),second=contribution(first,{id:id(3),alias:'B',amountPence:1,date:'2026-12-02'});
 for(const mutate of [v=>v.entries.pop(),v=>v.entries.reverse(),v=>v.entries[0].date='2026-11-30',v=>v.entries[0].amountPence=1,v=>v.entries[0].alias='B',v=>v.id=id(99),v=>v.members.reverse(),v=>v.taxYear='2027/28',v=>v.sourceKind='copied-bill',v=>v.agreementConfirmed=false]){const changed=structuredClone(second);mutate(changed);assert.equal(validFlatmateLedgerUpdate(second,changed),false);}
 assert.equal(validFlatmateLedgerUpdate(first,undefined),false);const reversed=reverseFlatmateContribution(first,{id:id(3),entryId:id(2),date:'2026-12-02'},now);assert.equal(validFlatmateLedgerUpdate(reversed,null),false);
 assert.throws(()=>updateFlatmateLedger(reversed,{label:'Different agreement'}),/already has/);
 assert(validFlatmateLedgerUpdate(draft(),undefined));assert(validFlatmateLedgerUpdate(agreed(),null));
});

test('new secure saves may contain complete reviewed private history; persisted prefixes remain immutable',()=>{
 const local=reverseFlatmateContribution(contribution(),{id:id(3),entryId:id(2),date:'2026-12-02'},now);
 assert(validFlatmateLedgerUpdate(null,local));assert(validFlatmateLedgerUpdate(undefined,local));assert(validFlatmateLedgerUpdate(agreed(),local));
 const bad=structuredClone(local);bad.entries[0].amountPence=1;assert.equal(validFlatmateLedgerUpdate(null,bad),false);
 const reordered=JSON.parse(JSON.stringify(local));reordered.members[0]=Object.fromEntries(Object.entries(reordered.members[0]).reverse());assert(validFlatmateLedgerUpdate(local,reordered));
});

test('action dates reject future claims while persistence validation does not expire with time',()=>{
 assert.throws(()=>contribution(agreed(),{date:'2026-12-05'}),/future/);assert.throws(()=>reverseFlatmateContribution(contribution(),{id:id(3),entryId:id(2),date:'2026-12-05'},now),/future/);
 const syntheticLater=contribution(agreed(),{date:'2026-12-04'});assert(isValidFlatmateLedger(syntheticLater));
 const storedFuture=structuredClone(syntheticLater);storedFuture.entries[0].date='2027-01-01';assert(isValidFlatmateLedger(storedFuture),'Stored validity has no wall-clock dependency; action helpers enforce dates.');
 for(const patch of [{amountPence:0},{amountPence:-1},{amountPence:1.5},{amountPence:1e9+1},{alias:'Z'},{date:'2026-02-30'},{id:'duplicate-not-uuid'}])assert.throws(()=>contribution(agreed(),patch));
 assert.throws(()=>contribution(contribution()),/identifier/);
});

test('capacity reserves enough space to reverse every original, never trapping an uncorrectable final entry',()=>{
 let record=agreed();for(let index=0;index<FLATMATE_MAX_CONTRIBUTIONS;index++)record=contribution(record,{id:id(100+index),amountPence:1});
 assert.throws(()=>contribution(record,{id:id(999)}),/50-contribution limit/);
 for(let index=0;index<FLATMATE_MAX_CONTRIBUTIONS;index++)record=reverseFlatmateContribution(record,{id:id(200+index),entryId:id(100+index),date:'2026-12-02'},now);
 assert.equal(record.entries.length,FLATMATE_MAX_ENTRIES);assert.equal(flatmateBalances(record).contributedPence,0);assert(isValidFlatmateLedger(record));
});

test('optional legacy collection remains compatible but duplicate IDs and too many ledgers fail',()=>{
 assert(isValidFlatmateLedgers(undefined));assert(isValidFlatmateLedgers([]));assert(!isValidFlatmateLedgers(null));assert(!isValidFlatmateLedgers([null]));assert(!isValidFlatmateLedgers([draft(),draft()]));
 const records=Array.from({length:10},(_,index)=>createFlatmateLedger({...input(),id:id(index+1)}));assert(isValidFlatmateLedgers(records));records.push(createFlatmateLedger({...input(),id:id(20)}));assert(!isValidFlatmateLedgers(records));
});
