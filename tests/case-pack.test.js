import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createCasePack} from '../dist/case-pack.js';
import {createMovingRecord,reviewMovingDetails,recordMovingOutcome} from '../dist/moving-model.js';
import {freshRefund} from '../dist/refund-model.js';
import fs from 'node:fs';
import vm from 'node:vm';
const base=()=>({id:'synthetic-case',title:'Synthetic question',type:'query',status:'Awaiting council',due:'2026-12-12',dateKind:'check',checkDate:'2026-12-12',deadline:'2026-12-10',hearingDate:'2026-12-20',notes:'Reviewed document: 11111111-1111-4111-8111-111111111111',logs:[{date:'2026-12-02',text:'Called with a synthetic question.'}]});
const pack=item=>createCasePack({councilId:'newham',item,exportedOn:'2026-12-04'});
test('case pack keeps deadline, hearing, personal check, exact draft and contact history distinct',()=>{
 const item={...base(),issue:{facts:{what:'Synthetic bill question',outcome:'Explain it',reference:'SYNTHETIC-REF',confirmation:'unsure'},draft:'Exact draft\nnot sent.'}};const text=pack(item);
 for(const value of ['Deadline copied from notice: 2026-12-10','Hearing date copied from notice: 2026-12-20','Personal check date: 2026-12-12','Exact draft\nnot sent.','2026-12-02\nCalled with a synthetic question.','Referenced documents are not included'])assert(text.includes(value));
 assert.match(text,/not a council statement or proof of submission/);
});
test('export ignores unexpected private fields and does not mutate the selected case',()=>{
 const item={...base(),profile:{dateOfBirth:'SECRET-DOB'},password:'SECRET-PASSWORD',issue:{facts:{what:'Question',unknownSecret:'SECRET-FACT'},draft:'Draft'}},before=structuredClone(item);const text=pack(item);
 assert.doesNotMatch(text,/SECRET-/);assert.deepEqual(item,before);assert.throws(()=>createCasePack({councilId:'other',item,exportedOn:'2026-12-04'}));
});
test('refund export refuses another council and never merges credit with actual receipt',()=>{
 const refund=freshRefund('newham');refund.creditPence=12000;refund.sourceKind='resident';const text=pack({...base(),refund});assert.match(text,/Recorded credit: £120\.00/);assert.match(text,/Actual receipt confirmed by resident: Not recorded/);assert.match(text,/do not change the saved bill balance/);
 assert.throws(()=>pack({...base(),refund:freshRefund('southwark')}));
});
test('moving pack includes only selected council history and retains original reported answers',()=>{
 let move=reviewMovingDetails(createMovingRecord({id:'11111111-1111-4111-8111-111111111111',fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'Synthetic old',newAddress:'Synthetic new',moveOutDate:'2026-12-01',moveInDate:'2026-12-02'}}));
 move=recordMovingOutcome(move,'outgoing',{id:'22222222-2222-4222-8222-222222222222',kind:'reported',recordedOn:'2026-12-01',reference:'OUTGOING-REF'},'2026-12-04');move=recordMovingOutcome(move,'incoming',{id:'33333333-3333-4333-8333-333333333333',kind:'reported',recordedOn:'2026-12-02',reference:'OTHER-COUNCIL-REF'},'2026-12-04');
 const item={...base(),id:`move:${move.id}:outgoing`},text=createCasePack({councilId:'newham',item,move,exportedOn:'2026-12-04'});assert.match(text,/OUTGOING-REF/);assert.doesNotMatch(text,/OTHER-COUNCIL-REF/);assert.match(text,/Move-out date: 2026-12-01/);
 assert.throws(()=>createCasePack({councilId:'southwark',item,move,exportedOn:'2026-12-04'}));
});

test('source issue dates remain visible when current tracked dates differ',()=>{
 const item={...base(),deadline:'2026-12-10',issue:{facts:{kind:'urgent-notice',noticeStage:'summons',deadline:'2026-12-08',hearingDate:'2026-12-19',checkDate:'2026-12-06'},draft:'Saved draft'}};const text=pack(item);
 for(const value of ['Deadline copied from notice: 2026-12-10','Deadline recorded in issue facts: 2026-12-08','Hearing date recorded in issue facts: 2026-12-19','Check date recorded in issue facts: 2026-12-06','Notice stage recorded in issue facts: summons'])assert(text.includes(value));
});
test('download uses the reviewed text and refuses changed identity or changed case content',()=>{
 const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8'),code=source.slice(codeIndex(source,'function downloadCasePack('));
 const make=()=>{const item=base(),writes=[],runtime=vm.createContext({caseExport:{identityScope:'synthetic-a',councilId:'newham',id:item.id,item:JSON.stringify(item),move:'null',text:'Exact reviewed pack'},privateLocked:false,storageLoading:false,workspaceStore:{identityScope:'synthetic-a'},state:{council:'newham',moves:[]},account:()=>({cases:[item]}),toast(){},close(){},download:(...args)=>writes.push(args)});vm.runInContext(code,runtime);return{runtime,item,writes};};
 const normal=make();normal.runtime.downloadCasePack();assert.equal(normal.writes.length,1);assert.deepEqual(normal.writes[0],['councilo-case-pack.txt','Exact reviewed pack','text/plain;charset=utf-8']);assert.equal(normal.runtime.caseExport,null);
 const switched=make();switched.runtime.workspaceStore.identityScope='synthetic-b';switched.runtime.downloadCasePack();assert.equal(switched.writes.length,0);
 const stale=make();stale.item.notes='Updated after preview';stale.runtime.downloadCasePack();assert.equal(stale.writes.length,0);assert.equal(stale.runtime.caseExport,null);
});
