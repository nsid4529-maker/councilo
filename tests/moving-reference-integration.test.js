import test from 'node:test';
import assert from 'node:assert/strict';
import {createMovingRecord,reviewMovingDetails,updateMovingDetails,recordMovingOutcome,isValidMovingRecord,isValidMovingTransition,movingLegState,movingCaseUpdates,MOVING_DETAIL_LIMITS,MOVING_DATE_FIELDS} from '../dist/moving-model.js';
import {movingHelperSeed,movingHelperCurrent} from '../dist/moving-helper.js';
import {fieldValue,validPayload} from '../extension/policy.js';
import {createCasePack} from '../dist/case-pack.js';
import {renderLegacyMovingHistory} from '../dist/legacy-migration-ui.js';
import {freshState} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';
import {validMovingHistoryImport} from '../worker/workspace.js';

const now='2026-12-04';
const make=(fromCouncil,toCouncil,refs={oldAccountReference:'SYNTHETIC-OLD',newAccountReference:'SYNTHETIC-NEW'})=>reviewMovingDetails(createMovingRecord({id:'11111111-1111-4111-8111-111111111111',fromCouncil,toCouncil,details:{oldAddress:'1 Synthetic Street',newAddress:'2 Synthetic Street',moveOutDate:'2026-11-20',moveInDate:'2026-11-21',...refs}}));
const payload=seed=>({...seed,council:seed.moveContext.council,confirmed:true,identityScope:'a'.repeat(64),profileRevision:null});
const field=label=>({label,type:'text',visible:true,disabled:false,readOnly:false,value:''});
const mapped=(seed,label,plannedFact='accountReference')=>fieldValue(seed.moveContext.council,field(label),seed.facts,plannedFact,payload(seed));

test('reviewed account numbers survive both borough directions and map only to the corresponding address side',()=>{
 for(const [from,to] of [['newham','southwark'],['southwark','newham']])for(const side of ['outgoing','incoming']){
  const seed=movingHelperSeed(make(from,to),side,'synthetic-revision');
  const task=payload(seed);delete task.manual;delete task.timingDate;
  assert(validPayload(task));
  assert.equal(seed.moveContext.council,side==='outgoing'?from:to);
  assert.equal(seed.facts.accountReference,side==='outgoing'?'SYNTHETIC-OLD':'SYNTHETIC-NEW');
  const own=side==='outgoing'?'Old':'New',opposite=side==='outgoing'?'New':'Old';
  assert.equal(mapped(seed,`${own} council tax account number`).value,seed.facts.accountReference);
  assert.equal(mapped(seed,`${opposite} council tax account number`).kind,'unsupported');
 }
});

test('within either borough uses the old account only for explicit old-address fields and leaves the new account manual',()=>{
 for(const council of ['newham','southwark'])for(const side of ['outgoing','incoming']){
  const seed=movingHelperSeed(make(council,council),side,'synthetic-revision');
  assert.equal(seed.direction,'within');assert.equal(seed.facts.accountReference,'SYNTHETIC-OLD');
  assert.equal(mapped(seed,'Previous council tax account reference').value,'SYNTHETIC-OLD');
  for(const label of ['Council tax account number','Account reference','New council tax account number'])assert.equal(mapped(seed,label).kind,'unsupported',label);
  assert(seed.manual.some(item=>item.key==='newAccountReference'&&item.value==='SYNTHETIC-NEW'));
 }
});

test('unknown references stay unknown and neither an opposite-side account nor a report reference becomes a substitute',()=>{
 for(const [from,to] of [['newham','southwark'],['southwark','newham'],['newham','newham'],['southwark','southwark']]){
  const source=make(from,to,{oldAccountReference:'',newAccountReference:''});
  const reported=recordMovingOutcome(source,'outgoing',{id:'22222222-2222-4222-8222-222222222222',kind:'reported',recordedOn:'2026-12-01',reference:'REPORT-ONLY'},now);
  for(const side of ['outgoing','incoming'])assert.equal(movingHelperSeed(reported,side,'rev').facts.accountReference,undefined);
 }
 assert.equal(movingHelperSeed(make('newham','southwark',{oldAccountReference:'OLD-ONLY',newAccountReference:''}),'incoming','rev').facts.accountReference,undefined);
 assert.equal(movingHelperSeed(make('southwark','newham',{oldAccountReference:'',newAccountReference:'NEW-ONLY'}),'outgoing','rev').facts.accountReference,undefined);
});

test('account facts never fill report, acknowledgement, unrelated-payment or credential identifiers',()=>{
 for(const council of ['newham','southwark'])for(const side of ['outgoing','incoming']){
  const seed=movingHelperSeed(make(council,council==='newham'?'southwark':'newham'),side,'rev');
  for(const label of ['Council tax report reference','Council tax acknowledgement reference','Council tax confirmation number','Council tax case reference','Council tax payment reference','Council tax bank account number','Council tax account PIN'])assert.equal(mapped(seed,label).kind,'unsupported',label);
 }
});

test('legacy moving records remain valid without account fields and historical details stay byte-for-byte intact',()=>{
 const legacy=make('newham','southwark');delete legacy.details.oldAccountReference;delete legacy.details.newAccountReference;
 assert(isValidMovingRecord(legacy,now));
 const reported=recordMovingOutcome(legacy,'outgoing',{id:'33333333-3333-4333-8333-333333333333',kind:'reported',recordedOn:'2026-12-01',reference:'REPORT-REF'},now);
 const previous=JSON.stringify(reported.legs.outgoing.entries),seed=movingHelperSeed(reported,'outgoing','rev');
 const changed=updateMovingDetails(reported,{...reported.details,oldAccountReference:'NEWLY-KNOWN'});
 assert.equal(changed.revision,2);assert.equal(changed.reviewed,false);assert.equal(JSON.stringify(changed.legs.outgoing.entries),previous);
 assert(!movingHelperCurrent(changed,reported,seed.moveContext));
 assert.throws(()=>movingHelperSeed(changed,'outgoing','rev'),/review/);
 const reviewed=reviewMovingDetails(changed),corrected=recordMovingOutcome(reviewed,'outgoing',{id:'44444444-4444-4444-8444-444444444444',kind:'correction-reported',recordedOn:'2026-12-03',reference:'CORRECTION-REF'},now);
 assert.equal(corrected.legs.outgoing.entries[0].details.oldAccountReference,undefined);
 assert.equal(corrected.legs.outgoing.entries[1].details.oldAccountReference,'NEWLY-KNOWN');
 assert.equal(movingHelperSeed(corrected,'outgoing','new-rev').facts.accountReference,'NEWLY-KNOWN');
 const rewrite=structuredClone(corrected);rewrite.legs.outgoing.entries[0].details.oldAccountReference='NEWLY-KNOWN';assert(!isValidMovingTransition(corrected,rewrite,now));
});

test('optional account fields reject null, numbers, overlong and control-character values',()=>{
 for(const key of ['oldAccountReference','newAccountReference'])for(const value of [null,123,'x'.repeat(31),'ABC\nDEF','ABC\tDEF']){
  const source=make('newham','southwark');source.details[key]=value;
  assert.equal(isValidMovingRecord(source,now),false,`${key}: ${JSON.stringify(value)}`);
 }
});

test('selected-case packs omit the opposite account in current and historical answers; private import review labels both',()=>{
 for(const [from,to] of [['newham','southwark'],['southwark','newham'],['newham','newham'],['southwark','southwark']]){
  let move=make(from,to,{oldAccountReference:'HISTORIC-OLD',newAccountReference:'HISTORIC-NEW'});
  for(const [side,id] of [['outgoing','55555555-5555-4555-8555-555555555555'],['incoming','66666666-6666-4666-8666-666666666666']])move=recordMovingOutcome(move,side,{id,kind:'reported',recordedOn:'2026-12-01',reference:`REPORT-${side}`},now);
  move=updateMovingDetails(move,{...move.details,oldAccountReference:'CURRENT-OLD',newAccountReference:'CURRENT-NEW'});
  for(const side of ['outgoing','incoming']){
   const text=createCasePack({councilId:side==='outgoing'?from:to,item:{id:`move:${move.id}:${side}`,title:'Synthetic move',type:'move',logs:[]},move,exportedOn:now});
   const own=side==='outgoing'?'OLD':'NEW',opposite=side==='outgoing'?'NEW':'OLD';
   assert(text.includes(`CURRENT-${own}`));assert(text.includes(`HISTORIC-${own}`));
   assert(!text.includes(`CURRENT-${opposite}`));assert(!text.includes(`HISTORIC-${opposite}`));
   assert(!text.includes(`REPORT-${side==='outgoing'?'incoming':'outgoing'}`));
  }
  const preview=renderLegacyMovingHistory([move]);
  for(const value of ['Council tax account reference for the address leaving','Council tax account reference for the new address','CURRENT-OLD','CURRENT-NEW','HISTORIC-OLD','HISTORIC-NEW'])assert(preview.includes(value));
 }
});

const acknowledged=(source,side)=>{
 const reported=recordMovingOutcome(source,side,{id:'77777777-7777-4777-8777-777777777777',kind:'reported',recordedOn:'2026-12-01',reference:'SYNTHETIC-REPORT'},now);
 return recordMovingOutcome(reported,side,{id:'88888888-8888-4888-8888-888888888888',kind:'acknowledged',recordedOn:'2026-12-02',reference:'SYNTHETIC-ACK'},now);
};
const workspaceFor=move=>{const state=freshState(false);state.moves=[move];for(const {councilId,case:item} of movingCaseUpdates(move,state.accounts,COUNCILS,now))state.accounts[councilId].cases.push(item);return state;};

test('cross-borough opposite account changes preserve acknowledged work and ordinary repeat-report/import consistency',()=>{
 for(const [from,to] of [['newham','southwark'],['southwark','newham']])for(const side of ['outgoing','incoming']){
  const opposite=side==='outgoing'?'newAccountReference':'oldAccountReference';
  const before=acknowledged(make(from,to),side),history=JSON.stringify(before.legs[side].entries);
  const edited=updateMovingDetails(before,{...before.details,[opposite]:'OTHER-ACCOUNT-UPDATED'});
  assert.equal(edited.reviewed,false,'Every changed plan still needs resident review.');
  assert.equal(movingLegState(edited,side,COUNCILS,now).correctionRequired,false);
  const updates=movingCaseUpdates(edited,workspaceFor(before).accounts,COUNCILS,now);
  assert.equal(updates.find(x=>x.case.id===`move:${before.id}:${side}`).case.status,'Done');
  assert(!updates.some(x=>x.case.id===`move:${before.id}:correction-${side}`));
  assert.equal(JSON.stringify(edited.legs[side].entries),history);
  const repeated=recordMovingOutcome(reviewMovingDetails(edited),side,{id:'99999999-9999-4999-8999-999999999999',kind:'reported',recordedOn:'2026-12-03',reference:'SYNTHETIC-REPEAT'},now);
  assert(isValidMovingTransition(reviewMovingDetails(edited),repeated,now));
  assert(validMovingHistoryImport(null,workspaceFor(repeated),[repeated.id]),'Import accepts the same side-specific repeat-report semantics.');
 }
});

test('own account and every existing non-reference detail change still requires correction; history/import cannot disguise it',()=>{
 for(const side of ['outgoing','incoming']){
  const before=acknowledged(make('newham','southwark'),side),own=side==='outgoing'?'oldAccountReference':'newAccountReference';
  const changes={...Object.fromEntries(Object.keys(MOVING_DETAIL_LIMITS).filter(key=>!['oldAccountReference','newAccountReference'].includes(key)).map(key=>[key,'Changed'])),...Object.fromEntries(MOVING_DATE_FIELDS.map(key=>[key,'2026-11-23'])),tenure:'tenant',[own]:'OWN-ACCOUNT-CHANGED'};
  for(const [key,value] of Object.entries(changes)){
   const edited=reviewMovingDetails(updateMovingDetails(before,{...before.details,[key]:value}));
   assert.equal(movingLegState(edited,side,COUNCILS,now).correctionRequired,true,key);
   const event={id:'99999999-9999-4999-8999-999999999999',kind:'reported',recordedOn:'2026-12-03',reference:'SYNTHETIC-CHANGED'};
   assert.throws(()=>recordMovingOutcome(edited,side,event,now),undefined,key);
   const corrected=recordMovingOutcome(edited,side,{...event,kind:'correction-reported'},now);
   assert(validMovingHistoryImport(null,workspaceFor(corrected),[corrected.id]),key);
   corrected.legs[side].entries.at(-1).kind='reported';
   assert.equal(validMovingHistoryImport(null,workspaceFor(corrected),[corrected.id]),false,key);
  }
 }
});

test('within-borough acknowledgement remains conservative for changes to either property account',()=>{
 for(const council of ['newham','southwark'])for(const side of ['outgoing','incoming'])for(const key of ['oldAccountReference','newAccountReference']){
  const before=acknowledged(make(council,council),side),edited=updateMovingDetails(before,{...before.details,[key]:'CHANGED-ACCOUNT'});
  assert(movingLegState(edited,side,COUNCILS,now).correctionRequired);
 }
});
