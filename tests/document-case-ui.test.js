import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshState,isValidState,escapeHTML} from '../dist/model.js';
import {noticeFactFromDocument,appendNoticeFact,noticeCaseSummary} from '../dist/notice-facts.js';

// Exercise the shipped app callbacks with synthetic state, without a real UI/session.
const app=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const callbacks=app.slice(codeIndex(app,'async function saveDocumentCase('),codeIndex(app,'household=initHousehold('));
const linkParser=app.slice(codeIndex(app,'function linkedDocuments('),codeIndex(app,'function paperlessStatus('));
const addCase=app.slice(codeIndex(app,'function addCase('),codeIndex(app,'function download('));
function harness(){
 const state=freshState(false);let serial=0,shouldSave=true;const writes=[];
 const context=vm.createContext({noticeFactFromDocument,appendNoticeFact,noticeCaseSummary,toast(){},state,privateLocked:false,storageLoading:false,storageBusy:false,storageConsent:true,structuredClone,uid:()=>`synthetic-${++serial}`,workspaceStore:{ready:true,identityScope:'synthetic-a'},account:()=>context.state.accounts[context.state.council],render(){},async save(options){if(!shouldSave)return false;assert.equal(isValidState(context.state),true);writes.push({state:structuredClone(context.state),options});return true;},async commitJourneyWorkspace(candidate,options){if(!shouldSave)return false;assert.equal(isValidState(candidate),true);context.state=candidate;writes.push({state:structuredClone(candidate),options});return true;}});
 vm.runInContext(linkParser+addCase+callbacks,context);
 return {get state(){return context.state;},writes,context,setSave:value=>{shouldSave=value;},documentCase:(doc,options)=>context.saveDocumentCase(doc,options),householdTask:(task,meta)=>context.saveHouseholdTask(task,{identityScope:'synthetic-a',...meta})};
}
const doc=type=>({id:'b2d223c4-bb24-4783-96d8-212a84204129',council:'newham',redactionConfirmed:true,reviewedAt:'2026-12-04T12:00:00.000Z',metadata:{documentType:type,accountReference:'SYNTHETIC',taxYear:'2026/2027',noticeDate:'2026-12-01',deadline:'2026-12-10',hearingDate:'2026-12-12',totalPence:10000}});

test('reviewed urgent document creates one typed durable case and keeps notice/hearing dates distinct',async()=>{
 const h=harness();const id=await h.documentCase(doc('summons'),{purpose:'notice',storageConsent:true});const item=h.state.accounts.newham.cases[0];
 assert.equal(item.id,id);assert.equal(item.type,'summons');assert.equal(item.urgent,true);assert.equal(item.deadline,'2026-12-10');assert.equal(item.hearingDate,'2026-12-12');assert.equal(item.due,'2026-12-10');assert.equal(item.dateKind,'notice');assert.match(item.notes,/Reviewed document: b2d223c4/);
 await h.documentCase(doc('summons'),{purpose:'notice',storageConsent:true});assert.equal(h.state.accounts.newham.cases.length,1);assert.equal(h.writes.length,2);assert.equal(h.writes[0].options.consent,true);
});

test('a first bill opens the email-billing next step without claiming a council registration or email confirmation',async()=>{
 const h=harness();await h.documentCase(doc('bill'),{purpose:'first-bill',storageConsent:true});const account=h.state.accounts.newham;
 assert.equal(account.profile.referenceReady,true);assert.equal(account.profile.registrationStatus,'reference-ready');assert.equal(account.profile.paperless,'Not requested');assert(account.cases.some(item=>item.type==='paperless'&&item.status!=='Done'));assert.match(account.cases.find(item=>item.type==='registration').notes,/does not prove Councilo registered/);
});

test('linking email confirmation requires a separate resident assertion and preserves earlier case notes',async()=>{
 const h=harness();h.state.accounts.newham.cases.push({id:'prior',type:'paperless',title:'Email billing',status:'Awaiting council',due:'',urgent:false,notes:'Earlier acknowledgement: synthetic receipt.',logs:[]});
 assert.equal(await h.documentCase(doc('confirmation'),{purpose:'paperless',storageConsent:true,emailEvidenceConfirmed:false}),false);assert.equal(h.writes.length,0);
 await h.documentCase(doc('confirmation'),{purpose:'paperless',storageConsent:true,emailEvidenceConfirmed:true});const item=h.state.accounts.newham.cases[0];
 assert.equal(h.state.accounts.newham.profile.paperless,'Confirmed');assert.match(item.notes,/Evidence kind: paperless/);assert.match(item.notes,/has not independently verified/);assert.match(item.notes,/Earlier acknowledgement: synthetic receipt/);
});

test('wrong council, refused consent and failed persistence cannot replace the resident workspace',async()=>{
 const h=harness(),before=JSON.stringify(h.state);
 assert.equal(await h.documentCase({...doc('summons'),council:'southwark'},{purpose:'notice',storageConsent:true}),false);assert.equal(await h.documentCase(doc('summons'),{purpose:'notice',storageConsent:false}),false);
 h.setSave(false);assert.equal(await h.documentCase(doc('summons'),{purpose:'notice',storageConsent:true}),false);assert.equal(JSON.stringify(h.state),before);assert.equal(h.writes.length,0);
});

test('household tasks bind to reviewed council/signature and reuse an open checklist without dropping contact history',async()=>{
 const h=harness();h.state.accounts.newham.profile.household={version:1,members:['adult'],tenure:'unknown',reviewedSignature:'v1:unknown:adult'};
 const task={type:'discount',title:'Reviewed checklist',notes:'Synthetic source and next steps.',due:'2026-12-10',checkDate:'2026-12-10',dateKind:'check',urgent:false,status:'Needs you'};
 assert.equal(await h.householdTask(task,{councilId:'southwark',householdSignature:'v1:unknown:adult'}),false);assert.equal(await h.householdTask(task,{councilId:'newham',householdSignature:'stale'}),false);
 const id=await h.householdTask(task,{councilId:'newham',householdSignature:'v1:unknown:adult'});h.state.accounts.newham.cases[0].logs.push({date:'2026-12-04',text:'Synthetic contact'});
 assert.equal(await h.householdTask(task,{councilId:'newham',householdSignature:'v1:unknown:adult'}),id);assert.equal(h.state.accounts.newham.cases.length,1);assert.equal(h.state.accounts.newham.cases[0].logs.length,1);
});

test('explicit selected-case attachment preserves dates, status, draft and contact history; retries are idempotent',async()=>{
 const h=harness(),item={id:'selected-case',type:'no-reply',title:'Existing enquiry',status:'Awaiting council',due:'2026-12-09',urgent:false,notes:'Previous notes.',logs:[{date:'2026-12-01',text:'Existing contact.'}],issue:{facts:{kind:'no-reply',intent:'inquiry',what:'Synthetic bill enquiry.',outcome:'Please explain the figures.',contactDate:'',deadline:'',checkDate:'',reference:'SYNTHETIC',confirmation:'unsure',followUp:false,evidence:[]},draft:'My exact edited draft.'}};
 h.state.accounts.newham.cases.push(item);const before=structuredClone(item),document={...doc('other'),caseId:item.id};
 assert.equal(await h.documentCase(document,{purpose:'attach',storageConsent:false}),false);
 assert.equal(await h.documentCase({...document,caseId:'missing'},{purpose:'attach',storageConsent:true}),false);
 assert.equal(await h.documentCase(document,{purpose:'attach',storageConsent:true}),item.id);
 const {notes,...updated}=item,{notes:oldNotes,...expected}=before;assert.deepEqual(updated,expected);assert.match(notes,/Previous notes\./);assert.match(notes,/Evidence kind: attach/);
 await h.documentCase(document,{purpose:'attach',storageConsent:true});assert.equal(item.notes,notes);
 const second={...document,id:'c2d223c4-bb24-4783-96d8-212a84204129'};await h.documentCase(second,{purpose:'attach',storageConsent:true});assert.equal(h.context.linkedDocuments(item).length,2);
 const saved=JSON.stringify(h.state);h.setSave(false);assert.equal(await h.documentCase({...document,id:'d2d223c4-bb24-4783-96d8-212a84204129'},{purpose:'attach',storageConsent:true}),false);assert.equal(JSON.stringify(h.state),saved);
});

test('relinking an archived notice preserves later resident dates, status, notes, draft and acknowledgement',async()=>{
 const h=harness(),document=doc('summons');await h.documentCase(document,{purpose:'notice',storageConsent:true});const item=h.state.accounts.newham.cases[0];
 item.deadline='2026-12-14';item.hearingDate='2026-12-16';item.checkDate='2026-12-08';item.due='2026-12-14';item.dateKind='notice';item.status='Awaiting council';item.logs.push({date:'2026-12-04',text:'Synthetic acknowledgement'});item.notes='Resident update.\n'+item.notes;
 item.issue={facts:{kind:'urgent-notice',intent:'inquiry',what:'Synthetic notice question.',outcome:'Please confirm the corrected dates.',contactDate:'',deadline:'2026-12-14',hearingDate:'2026-12-16',checkDate:'2026-12-08',noticeStage:'summons',reference:'SYNTHETIC-REF',confirmation:'yes',followUp:true,evidence:['notice']},draft:'Exact resident-edited draft.'};
 const before=structuredClone(item);assert.equal(await h.documentCase(document,{purpose:'notice',storageConsent:true}),item.id);assert.deepEqual(structuredClone(item),before);assert.equal(h.state.accounts.newham.cases.length,1);
 item.status='Done';const done=structuredClone(item);await h.documentCase(document,{purpose:'notice',storageConsent:true});assert.deepEqual(structuredClone(item),done);
});

test('household retry retains extra case fields; changed checklist or resident edits create a separate case without data loss',async()=>{
 const h=harness(),account=()=>h.state.accounts.newham;account().profile.household={version:1,members:['adult'],tenure:'unknown',reviewedSignature:'v1:unknown:adult'};
 const metadata={councilId:'newham',householdSignature:'v1:unknown:adult'},task={type:'discount',title:'Reviewed checklist',notes:'Synthetic source and next steps.',due:'2026-12-10',checkDate:'2026-12-10',dateKind:'check',urgent:false,status:'Needs you'};
 const id=await h.householdTask(task,metadata);let item=account().cases[0];item.deadline='2026-12-18';item.logs.push({date:'2026-12-04',text:'Synthetic contact'});item.issue={facts:{kind:'no-reply',intent:'inquiry',what:'Synthetic discount enquiry.',outcome:'Please confirm progress.',contactDate:'',deadline:'2026-12-18',checkDate:'2026-12-10',reference:'SYNTHETIC-REF',confirmation:'unsure',followUp:true,evidence:[]},draft:'Edited draft to retain.'};
 const pristine=structuredClone(item);assert.equal(await h.householdTask(task,metadata),id);assert.deepEqual(structuredClone(account().cases[0]),pristine);
 item=account().cases[0];item.notes='Resident notes and acknowledgement.';item.due='2026-12-18';item.checkDate='2026-12-08';item.dateKind='notice';const original=structuredClone(item);
 const changed={...task,notes:'New reviewed checklist.',due:'2026-12-11',checkDate:'2026-12-11'};const newId=await h.householdTask(changed,metadata);assert.notEqual(newId,id);assert.equal(account().cases.length,2);assert.deepEqual(structuredClone(account().cases.find(value=>value.id===id)),original);assert.equal(account().cases.find(value=>value.id===newId).checkDate,'2026-12-11');
 assert.equal(await h.householdTask(changed,metadata),newId);assert.equal(account().cases.length,2);
 const before=JSON.stringify(h.state);h.setSave(false);assert.equal(await h.householdTask({...changed,notes:'Another checklist revision.'},metadata),false);assert.equal(JSON.stringify(h.state),before);
});

test('both boroughs retain first-bill evidence and require separate confirmation before email-billing completion',async()=>{
 for(const council of ['newham','southwark']){
  const h=harness();h.state.council=council;const account=h.state.accounts[council];account.profile.registrationStatus='waiting-for-bill';const bill={...doc('bill'),council};
  const id=await h.documentCase(bill,{purpose:'first-bill',storageConsent:true});assert(id);assert.equal(account.profile.referenceReady,true);assert.equal(account.profile.paperless,'Not requested');assert.match(account.cases.find(item=>item.id===id).notes,/Reviewed document:/);
  const confirmation={...doc('confirmation'),council,id:'c2d223c4-bb24-4783-96d8-212a84204129'};assert.equal(await h.documentCase(confirmation,{purpose:'paperless',storageConsent:true,emailEvidenceConfirmed:false}),false);assert.equal(account.profile.paperless,'Not requested');
  await h.documentCase(confirmation,{purpose:'paperless',storageConsent:true,emailEvidenceConfirmed:true});assert.equal(account.profile.paperless,'Confirmed');assert.match(account.cases.find(item=>item.type==='paperless').notes,/Evidence kind: paperless/);assert.equal(h.state.accounts[council==='newham'?'southwark':'newham'].cases.length,0);assert.equal(isValidState(h.state),true);
 }
});

test('reviewed final-notice and summons amounts survive repeat attachment while original printed dates remain distinct',async()=>{
 const h=harness(),document=doc('final-notice');document.metadata.totalPence=12345;
 await h.documentCase(document,{purpose:'notice',storageConsent:true});const item=h.state.accounts.newham.cases[0];
 assert.equal(item.noticeFacts[0].demandPence,12345);assert.equal(item.noticeFacts[0].deadline,'2026-12-10');
 item.deadline='2026-12-14';item.due='2026-12-14';item.status='Awaiting council';item.logs.push({date:'2026-12-05',text:'Exact contact'});
 const before=structuredClone(item);await h.documentCase(document,{purpose:'notice',storageConsent:true});assert.deepEqual(structuredClone(item),before);
 item.notes='Resident replaced free notes';assert.deepEqual(Array.from(h.context.linkedDocuments(item)),[document.id]);
 const other={...doc('summons'),id:'c2d223c4-bb24-4783-96d8-212a84204129',caseId:item.id};other.metadata.printedCostsPence=6500;
 const oldDates={deadline:item.deadline,due:item.due,status:item.status,logs:structuredClone(item.logs)};
 assert.equal(await h.documentCase(other,{purpose:'attach',storageConsent:true}),item.id);
 assert.equal(item.noticeFacts.length,2);assert.equal(item.noticeFacts[1].printedCostsPence,6500);
 assert.deepEqual({deadline:item.deadline,due:item.due,status:item.status,logs:structuredClone(item.logs)},oldDates);
 assert.equal(item.noticeFacts[0].demandPence,12345);
});

test('notice summary is escaped and visible on common case cards, urgent home and opened notice case without changing source facts',()=>{
 const state=freshState(false),document=doc('final-notice');document.metadata.accountReference='SYNTHETIC<svg>';
 const item={id:'notice',type:'final-notice',title:'Synthetic final notice',status:'Needs you',urgent:true,due:'2026-12-14',
  deadline:'2026-12-14',hearingDate:'',checkDate:'',dateKind:'notice',notes:'Exact notes',logs:[],noticeFacts:[noticeFactFromDocument(document)]};
 state.accounts.newham.cases=[item];let opened='';
 const context=vm.createContext({restoringAccountRoute:false,writeAccountRoute(){},state,account:()=>state.accounts.newham,council:()=>({id:'newham',name:'Newham',contact:'https://council.test',
  moving:'https://council.test',discounts:'https://council.test',hub:'https://council.test'}),esc:escapeHTML,
  noticeCaseSummary:(item,options)=>noticeCaseSummary(item,{...options,now:new Date('2026-12-05T12:00:00Z')}),
  badge:()=>'',caseAction:()=>'',date:value=>value,caseDateLabel:()=> 'Current case deadline',
  btn:()=>'<button>Action</button>',link:()=>'<a>Source</a>',heading:()=>'',orderedCases:items=>items,
  unreportedMoveOuts:()=>[],discountSetupCard:()=>'',snapshot:{hasReading:false},icons:{},modal:(_title,html)=>{opened=html;},GUIDANCE:{arrears:{body:'Synthetic guidance',url:'https://example.test'}},
  STATUSES:['Needs you'],recordLabel:()=> 'Save',linkedDocuments:()=>[document.id]});
 const part=(start,end)=>app.slice(codeIndex(app,start),codeIndex(app,end));
 vm.runInContext(part('function caseCard(','function needsHouseholdSetup(')+part('function overview(','function casesView(')+
  part('function openCase(','function payment('),context);
 const pristine=JSON.stringify(item);context.openCase(item.id);
 for(const html of [context.caseCard(item),context.overview(),opened]){
  assert.match(html,/Printed notice amount: £100.00/);assert.match(html,/Deadline printed on notice: 2026-12-10/);
  assert.match(html,/different deadlines/);assert.match(html,/SYNTHETIC&lt;svg&gt;/);assert.doesNotMatch(html,/<svg>/);
 }
 assert.equal(JSON.stringify(item),pristine);
});
