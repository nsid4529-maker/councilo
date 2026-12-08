import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFlatmateLedger, reviseFlatmateDeparture, flatmateDeparturePeriods, flatmateBalances,
  validFlatmateLedgerUpdate, isValidFlatmateLedger, addFlatmateContribution, reverseFlatmateContribution,
  validFlatmateDepartureLink
} from '../dist/flatmate-ledger.js';
const id = n => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
const members = (a, b) => [{alias:'A',sharePence:a},{alias:'B',sharePence:b}];
const original = () => createFlatmateLedger({id:id(1),label:'Synthetic agreement',taxYear:'2027/28',sourceKind:'estimate',
  totalPence:10001,members:members(5001,5000),agreementConfirmed:true});
const departure = () => ({alias:'A',periodStart:'2027-04-01',leaveDate:'2028-03-01',periodEnd:'2028-03-31',
  beforeMembers:members(4001,4000),afterMembers:members(0,2000),householdCaseId:''});
test('departure keeps original agreement and every contribution, with exact private revised balances', () => {
  const paid = addFlatmateContribution(original(),{id:id(2),alias:'A',date:'2027-10-31',amountPence:5001},'2028-03-01');
  const revised = reviseFlatmateDeparture(paid,departure());
  assert.deepEqual(revised.entries,paid.entries);assert.deepEqual(revised.members,paid.members);
  assert.equal(revised.totalPence,paid.totalPence);assert.equal(paid.departure,undefined);
  assert.deepEqual(flatmateBalances(revised).members,members(4001,6000).map((member,index)=>({...member,
    contributedPence:index?0:5001,remainingPence:index?6000:-1000})));
  assert(validFlatmateLedgerUpdate(paid,revised));
  const reversed = reverseFlatmateContribution(revised,{id:id(3),entryId:id(2),date:'2028-03-01'},'2028-03-01');
  assert.equal(flatmateBalances(reversed).contributedPence,0);assert.deepEqual(reversed.entries[0],paid.entries[0]);
});
test('civil dates give disjoint inclusive periods through leap day and DST with council tax year bounds', () => {
  for (const [date,before] of [['2028-03-01','2028-02-29'],['2027-10-31','2027-10-30'],['2028-03-26','2028-03-25']]) {
    const periods=flatmateDeparturePeriods(reviseFlatmateDeparture(original(),{...departure(),leaveDate:date}));
    assert.equal(periods[0].end,before);assert.equal(periods[1].start,date);
    assert.equal(periods[0].start,'2027-04-01');assert.equal(periods[1].end,'2028-03-31');
  }
  for (const patch of [{leaveDate:'2027-02-29'},{leaveDate:'2028-02-30'},{leaveDate:'2028-2-01'},
    {periodStart:'2027-03-31'},{periodEnd:'2028-04-01'},{leaveDate:'2027-04-01'},{leaveDate:'2028-04-01'},
    {periodStart:'2028-03-02'},{periodEnd:'2028-02-28'}, {periodStart:null}])
    assert.throws(()=>reviseFlatmateDeparture(original(),{...departure(),...patch}));
});
test('departure rejects wrong sums, leaving shares, missing members, unknown keys and malformed links', () => {
  for(const patch of [{beforeMembers:members(4000,4000)},{afterMembers:members(1,1999)},
    {afterMembers:members(0,2000.1)},{beforeMembers:[{alias:'A',sharePence:8001}]},
    {alias:'C'},{householdCaseId:'personal account'},{reported:true},{beforeMembers:null}, {afterMembers:[null,null]}])
    assert.throws(()=>reviseFlatmateDeparture(original(),{...departure(),...patch}));
  const zero={...original(),totalPence:0,members:members(0,0)};
  assert(isValidFlatmateLedger(reviseFlatmateDeparture(zero,{...departure(),beforeMembers:members(0,0),afterMembers:members(0,0)})));
});
test('saved departure and original header cannot be silently revised, dropped or deleted even without contributions', () => {
  const revised=reviseFlatmateDeparture(original(),departure());
  for(const next of [null,{...revised,departure:undefined},{...revised,departure:{...departure(),leaveDate:'2028-02-28'}},
    {...revised,label:'Rewritten original'},{...revised,members:members(5000,5001)}, {...revised,agreementConfirmed:false}])
    assert.equal(validFlatmateLedgerUpdate(revised,next),false);
  assert.throws(()=>reviseFlatmateDeparture(revised,departure()));
  assert.throws(()=>reviseFlatmateDeparture({...original(),agreementConfirmed:false},departure()));
});
test('full 100-entry contribution and reversal history still accepts one departure without copying or erasing payments', () => {
  let record=original();
  for(let i=0;i<50;i++) {
    record=addFlatmateContribution(record,{id:id(i+2),alias:'A',date:'2027-10-01',amountPence:1},'2028-03-01');
    record=reverseFlatmateContribution(record,{id:id(i+52),entryId:id(i+2),date:'2027-10-02'},'2028-03-01');
  }
  const revised=reviseFlatmateDeparture(record,departure());
  assert.equal(revised.entries.length,100);assert.deepEqual(revised.entries,record.entries);
  assert.equal(flatmateBalances(revised).contributedPence,0);
});
test('new case links require matching council, date and household-change purpose; later case evolution preserves snapshot', () => {
  const next=reviseFlatmateDeparture(original(),{...departure(),householdCaseId:id(99)});
  const progress={kind:'discount-maintenance',action:'household-change',councilId:'newham',householdStaying:true,changeDate:'2028-03-01'};
  const cases=[{id:id(99),householdProgress:progress}];
  assert(validFlatmateDepartureLink(original(),next,cases,'newham'));
  for(const patch of [{kind:'ctr-review'},{action:'review'},{councilId:'southwark'},{householdStaying:false},{changeDate:'2028-03-02'}])
    assert.equal(validFlatmateDepartureLink(original(),next,[{id:id(99),householdProgress:{...progress,...patch}}],'newham'),false);
  assert.equal(validFlatmateDepartureLink(original(),next,[],'newham'),false);
  assert(validFlatmateDepartureLink(next,structuredClone(next),[],'newham'));
  assert(validFlatmateDepartureLink(original(),reviseFlatmateDeparture(original(),departure()),[],'newham'));
});
