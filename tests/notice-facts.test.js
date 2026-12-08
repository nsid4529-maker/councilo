import test from 'node:test';
import assert from 'node:assert/strict';
import {noticeFactFromDocument, validNoticeFact, validNoticeFacts, validNoticeFactsUpdate,
  noticeFactMatchesDocument, appendNoticeFact, noticeCaseSummary} from '../dist/notice-facts.js';
const document = () => ({id:'10000000-0000-4000-8000-000000000001',council:'newham',caseId:'',
  redactionConfirmed:true,reviewedAt:'2026-12-04T12:00:00.000Z',metadata:{documentType:'final-notice',
  accountReference:'SYNTHETIC',taxYear:'2026/2027',noticeDate:'2026-12-01',deadline:'2026-12-10',hearingDate:'',totalPence:12345}});
const now=new Date('2026-12-05T12:00:00Z');
test('both boroughs retain exact reviewed printed facts; costs remain separate and unknown stays unknown',()=>{
 for(const council of ['newham','southwark']){
  const doc=document();doc.council=council;doc.metadata.documentType='summons';doc.metadata.printedCostsPence=6500;
  const fact=noticeFactFromDocument(doc);assert.equal(fact.demandPence,12345);assert.equal(fact.printedCostsPence,6500);
  const text=noticeCaseSummary({noticeFacts:[fact],deadline:fact.deadline},{councilId:council,now});
  assert.match(text,/£123.45/);assert.match(text,/£65.00/);assert.doesNotMatch(text,/£188.45|£58.45/);
  doc.metadata.totalPence=null;doc.metadata.printedCostsPence=null;doc.metadata.deadline='';
  const unknown=noticeFactFromDocument(doc);assert.equal(unknown.demandPence,null);assert.equal(unknown.printedCostsPence,null);
  assert.match(noticeCaseSummary({noticeFacts:[unknown]},{councilId:council,now}),/Printed notice amount: Not recorded/);
 }
});
test('strict notice shape rejects unsafe values, nonnotice evidence, malformed dates and coerced types',()=>{
 const fact=noticeFactFromDocument(document());assert(validNoticeFact(fact));
 for(const patch of [{demandPence:NaN},{demandPence:1e9+1},{demandPence:0.5},{demandPence:'100'},
  {printedCostsPence:0},{deadline:'2026-02-30'},{documentReviewedAt:'2026-12-04'},
  {council:['newham']},{documentType:['final-notice']},{documentType:'bill'},{extra:true}])assert(!validNoticeFact({...fact,...patch}));
 assert(!noticeFactFromDocument({...document(),redactionConfirmed:false}));
 assert(!validNoticeFacts([fact,fact],'newham'));assert(!validNoticeFacts([fact],'southwark'));
 const negative={...fact,demandPence:-400};assert(validNoticeFact(negative));
 assert.match(noticeCaseSummary({noticeFacts:[negative]},{councilId:'newham',now}),/not treated as a payable balance/);
});
test('source matching is exact, appending is idempotent and prior printed history cannot be rewritten or removed',()=>{
 const doc=document(),fact=noticeFactFromDocument(doc),original={id:'case',notes:'Original',logs:[]};
 const item=appendNoticeFact(original,doc);assert.equal(item.noticeFacts.length,1);assert.equal(original.noticeFacts,undefined);
 assert.equal(appendNoticeFact(item,doc),item);assert(validNoticeFactsUpdate(undefined,[fact]));
 assert(!validNoticeFactsUpdate([fact],undefined));assert(!validNoticeFactsUpdate([fact],[{...fact,deadline:'2026-12-11'}]));
 assert(noticeFactMatchesDocument(fact,doc,'newham','case'));
 for(const changed of [{...doc,caseId:'other'}, {...doc,reviewedAt:'2026-12-04T13:00:00.000Z'},
  {...doc,metadata:{...doc.metadata,totalPence:20000}},{...doc,council:'southwark'}])
  assert(!noticeFactMatchesDocument(fact,changed,'newham','case'));
 assert.throws(()=>appendNoticeFact(item,{...doc,metadata:{...doc.metadata,totalPence:20000}}),/source changed/);
});
test('reviewed reminder countdown uses exact deadline; edited and conflicting source dates suppress a numeric countdown',()=>{
 const doc=document();doc.metadata.documentType='reminder';const fact=noticeFactFromDocument(doc);
 const item={type:'reminder',deadline:'2026-12-10',due:'2026-12-10',dateKind:'notice',noticeFacts:[fact]};
 assert.match(noticeCaseSummary(item,{councilId:'newham',now}),/in 5 calendar days/);
 assert.match(noticeCaseSummary({...item,due:'2026-12-12'},{councilId:'newham',now}),/different deadlines/);
 const later={...fact,documentId:'20000000-0000-4000-8000-000000000001',deadline:'2026-12-20'};
 const text=noticeCaseSummary({...item,noticeFacts:[fact,later]},{councilId:'newham',now});
 assert.match(text,/Check the notice dates/);assert.doesNotMatch(text,/in 5 calendar days|in 15 calendar days/);
 assert.match(noticeCaseSummary({type:'reminder',deadline:'2026-12-10'},{councilId:'newham',now}),/Review this deadline/);
});
