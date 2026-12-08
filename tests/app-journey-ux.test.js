import {noticeCaseSummary, NOTICE_TYPES, noticeFactFromDocument, appendNoticeFact} from '../dist/notice-facts.js';
import {ombudsmanTiming} from '../dist/ombudsman-preparation.js';
import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshState,escapeHTML,orderedCases,caseDateLabel,isValidState} from '../dist/model.js';
import {COUNCILS} from '../dist/councils.js';
import {householdSignature} from '../dist/household.js';
import {freshRegistrationProgress,updateRegistrationProgress,appendRegistrationEvent,registrationProgressCase} from '../dist/registration-progress.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const part=(from,to)=>source.slice(codeIndex(source,from),codeIndex(source,to));
function harness(){
 const state=freshState(false),snapshot={hasReading:false,render:()=>'<section>Saved bill details fixture</section>'};let content='',serial=0;
 const context=vm.createContext({noticeCaseSummary, NOTICE_TYPES, noticeFactFromDocument, appendNoticeFact, ombudsmanTiming, state,snapshot,COUNCILS,householdSignature,residentAccess:{phase:'ready',entered:true},storageConsent:false,account:()=>state.accounts[state.council],council:()=>COUNCILS[state.council],esc:escapeHTML,orderedCases,caseDateLabel,today:()=> '2026-12-04',date:value=>value,money:value=>`£${(value/100).toFixed(2)}`,uid:()=>`case-${++serial}`,icons:{},heading:(title,subtitle,actions='')=>`<h1>${title}</h1><p>${subtitle}</p>${actions}`,badge:()=>'',paperlessStatus:()=>'',registrationFlow:{open:item=>{context.openedRegistration=structuredClone(item);}},modal:(title,html)=>{content=html;},$:()=>({value:''}),btn:(action,label,style,extra='')=>`<button data-action="${action}" ${extra}>${label}</button>`,link:(url,label)=>`<a href="${url}">${label}</a>`});
 vm.runInContext(part('function caseAction(','function heading(')+part('function unreportedMoveOuts(','function guideView()')+part('function registration()','function newCase()')+part('function linkedDocuments(','function paperless(){')+part('function addCase(','function download('),context);
 return {state,snapshot,context,content:()=>content};
}

test('first home puts three plain tasks and email billing before optional desktop help without empty figures',()=>{
 const h=harness(),html=h.context.overview();
 assert.match(html,/data-action="move"/);assert.match(html,/>Moving</);assert.match(html,/>Bill problem</);assert.match(html,/>Pay less</);assert.match(html,/>Set up email billing</);
 assert(html.indexOf('class="home-task-grid"')<html.indexOf('class="home-email"'));assert(html.indexOf('class="home-email"')<html.indexOf('class="card home-tools"'));
 assert.doesNotMatch(html,/class="stats-grid"|class="hero"|Saved bill details fixture|href="undefined"/);
 assert.match(html,/No extension is needed for these steps/);assert.match(html,/<details class="home-details">/);
 for(const council of ['newham','southwark']){h.state.council=council;const page=h.context.overview();assert(page.includes(COUNCILS[council].moving));assert(page.includes(COUNCILS[council].payment||COUNCILS[council].hub));assert.match(page,/data-action="documents"/);assert.match(page,/data-action="registration"/);}
});
test('next steps use known registration and email progress; urgent cases suppress onboarding and stay above saved figures',()=>{
 const h=harness(),a=h.state.accounts.newham;a.profile.tenure='tenant';assert.equal(h.context.nextStep().action,'registration');
 a.profile.registrationStatus='waiting-for-bill';assert.match(h.context.nextStep().title,/Waiting for your first bill/);
 a.profile.referenceReady=true;assert.equal(h.context.nextStep().action,'paperless');a.profile.paperless='Requested';assert.match(h.context.nextStep().label,/Update/);a.profile.paperless='Confirmed';assert.equal(h.context.nextStep().action,'view-cases');
 h.snapshot.hasReading=true;a.cases.push({id:'urgent',type:'summons',title:'Synthetic notice',status:'Needs you',due:'2026-12-10',urgent:true,logs:[]});assert.equal(h.context.nextStep(),null);const html=h.context.overview();assert(html.indexOf('Review urgent case')<html.indexOf('class="home-email"'));assert(html.indexOf('Review urgent case')<html.indexOf('Saved bill details fixture'));assert.doesNotMatch(html,/YOUR NEXT STEP/);
});
test('registration stage updates preserve check date, resident notes, linked evidence and history without repeated guidance',()=>{
 const h=harness(),a=h.state.accounts.newham;a.profile.registrationStatus='not-started';const item=h.context.ensureRegistration();item.due=item.checkDate='2026-12-12';item.logs.push({date:'2026-12-01',text:'Synthetic acknowledgement'});item.notes+='\n\nReviewed document: b2d223c4-bb24-4783-96d8-212a84204129\nMy existing note.';
 a.profile.registrationStatus='waiting-for-bill';assert.equal(h.context.ensureRegistration().id,item.id);assert.equal(item.status,'Awaiting council');assert.equal(item.checkDate,'2026-12-12');assert.match(item.notes,/My existing note/);assert.match(item.notes,/Reviewed document:/);assert.equal(item.logs.length,1);const notes=item.notes;h.context.ensureRegistration();assert.equal(item.notes,notes);
 h.context.registration();assert.deepEqual(h.context.openedRegistration,structuredClone(item));assert.equal(h.context.openedRegistration.checkDate,'2026-12-12');h.context.storageConsent=true;h.context.registration();assert.deepEqual(h.context.openedRegistration,structuredClone(item));
});
test('registration and email cards provide one case entry with reply and further help',()=>{
 const h=harness();for(const type of ['registration','paperless']){const html=h.context.caseCard({id:type,type,title:'Synthetic',status:'Needs you',due:'',urgent:false,logs:[]});assert.match(html,/data-action="case"/);assert.match(html,/data-action="case-reply"/);assert.match(html,/data-action="case-tools"/);assert.equal((html.match(/<button /g)||[]).length,3);}
 const done=h.context.caseCard({id:'closed',type:'registration',title:'Completed',status:'Done',due:'',urgent:false,logs:[]});assert.match(done,/View case record/);assert.doesNotMatch(done,/data-action="registration"/);
});
test('empty cases and payment notes give usable next actions and manual past dates are not called unpaid debt',()=>{
 const h=harness();assert.match(h.context.casesView(),/data-action="registration"/);assert.match(h.context.casesView(),/data-action="discount"/);
 assert.match(h.context.paymentsView(),/Record an instalment from my bill/);assert.match(h.context.paymentsView(),/does not take payments/);
 h.state.accounts.newham.payments.push({id:'manual',date:'2026-12-01',year:'2026/27',amount:12000,paid:false,note:''});const html=h.context.paymentsView();assert.match(html,/Past scheduled date/);assert.doesNotMatch(html,/Past due/);
});

test('first-time topbar council choice continues to household details; known households are not asked again',async()=>{
 const h=harness();let changed,opened,households=0,loads=0,saveOK=true;
 Object.assign(h.context,{discardDialogEdits:()=>true,close(){},privateLocked:false,storageLoading:false,storageBusy:false,evidenceChecklist:null,landlordReportFlow:null,complaintDraftFlow:null,ombudsmanFlow:null,bereavementFlow:null,overlapBillsFlow:null,arrangementFlow:null,supportOverpaymentFlow:null,discountRemovalFlow:null,caseProofFlow:null,formPreparationFlow:null,hardshipRequestFlow:null,disputeRouteFlow:null,careLeaverFlow:null,annexeDiscountFlow:null,messageCheckFlow:null,billRequestFlow:null,previousOccupierFlow:null,propertyDiscountFlow:null,$:()=>({addEventListener:(_name,handler)=>{changed=handler;}}),save:async()=>saveOK,connection:{open:options=>{opened=options;}},setupHousehold:()=>{households++;}});h.snapshot.load=()=>{loads++;};
 vm.runInContext(part("$('#council-select').addEventListener('change'", "$('#setup-button').addEventListener"),h.context);
 await changed({target:{value:'southwark'}});assert.equal(h.state.council,'southwark');assert.equal(loads,1);assert.equal(typeof opened.onContinue,'function');opened.onContinue();assert.equal(households,1);
 h.state.accounts.newham.profile.tenure='tenant';await changed({target:{value:'newham'}});assert.equal(opened.onContinue,undefined);assert.equal(households,1);
 opened=null;saveOK=false;await changed({target:{value:'southwark'}});assert.equal(opened,null,'Failed workspace save must not start another setup handoff');
});
test('case notification instructions link directly to existing settings without claiming alerts are enabled',()=>{
 const html=harness().context.casesView();assert.match(html,/data-action="payment-reminders"[^>]*>Open reminder settings/);assert.match(html,/Saving a case date does not enable notifications/);
});

test('email progress keeps its reviewed confirmation link after status updates, without recognising unrelated attachment labels',()=>{
 const h=harness(),a=h.state.accounts.newham,evidence='Reviewed document: b2d223c4-bb24-4783-96d8-212a84204129\nEvidence kind: paperless\nReviewed confirmation.';
 a.cases.push({id:'email',type:'paperless',title:'Email progress',notes:evidence,due:'',status:'Done',urgent:false,logs:[]});a.profile.paperless='Confirmed';assert.match(h.context.paperlessStatus(),/— document linked$/);
 h.context.setPaperlessProgress('Requested');h.context.setPaperlessProgress('Confirmed');assert.match(h.context.paperlessStatus(),/— document linked$/);assert.match(a.cases[0].notes,/Reviewed confirmation/);
 a.cases[0].notes=a.cases[0].notes.replace('Evidence kind: paperless','Evidence kind: attach');assert.match(h.context.paperlessStatus(),/— no document linked$/);
});
test('registration and email progress preserve notes at their size limit and remain saveable without accumulating generated status text',()=>{
 const h=harness(),a=h.state.accounts.newham,resident='X'.repeat(4000);
 a.cases.push({id:'full-registration',type:'registration',title:'First bill',notes:resident,due:'2026-12-12',status:'Needs you',urgent:false,logs:[]});a.profile.registrationStatus='waiting-for-bill';const item=h.context.ensureRegistration();assert.equal(item.notes,resident);assert.equal(item.status,'Awaiting council');assert.equal(isValidState(h.state),true);
 const email={id:'full-email',type:'paperless',title:'Email progress',notes:resident,due:'',status:'Needs you',urgent:false,logs:[]};a.cases.push(email);h.context.setPaperlessProgress('Requested');h.context.setPaperlessProgress('Confirmed');assert.equal(email.notes,resident);assert.equal(isValidState(h.state),true);
 email.notes='Existing acknowledgement.';for(let n=0;n<50;n++)h.context.setPaperlessProgress(n%2?'Confirmed':'Requested');assert.equal((email.notes.match(/Resident-reported email billing status:/g)||[]).length,1);assert.match(email.notes,/Existing acknowledgement\.$/);assert.equal(isValidState(h.state),true);
 const fresh=harness(),b=fresh.state.accounts.newham;let registration=fresh.context.ensureRegistration();const generated=registration.notes;registration.notes+= '\n'+'Z'.repeat(3999-generated.length);b.profile.registrationStatus='waiting-for-bill';fresh.context.ensureRegistration();assert(registration.notes.includes('Z'.repeat(3999-generated.length)));assert.equal(isValidState(fresh.state),true);
});
test('manual instalment table offers a labelled keyboard-focusable scrolling region and a visible sideways-scroll hint',()=>{
 const html=harness().context.paymentsView();assert.match(html,/On a small screen, scroll sideways/);assert.match(html,/class="table-wrap" role="region" aria-label="Manual instalment records — scroll for all columns" tabindex="0"/);
});

test('old-council unreported move remains visible in the new workspace below urgent notices',()=>{
 const h=harness();h.snapshot.hasReading=true;h.state.council='southwark';h.state.moves=[{id:'synthetic-move',fromCouncil:'newham',details:{moveOutDate:'2026-12-01'},legs:{outgoing:{entries:[]}}}];
 h.state.accounts.southwark.cases.push({id:'urgent',type:'summons',title:'Synthetic notice',status:'Needs you',due:'2026-12-10',urgent:true,logs:[]});
 const html=h.context.overview();assert(html.includes('Check that you told Newham you moved out.'));assert(html.indexOf('Review urgent case')<html.indexOf('Check that you told'));assert(html.indexOf('Check that you told')<html.indexOf('Saved bill details fixture'));assert(html.includes('No report is recorded here; the council may still need it.'));
});

test('first-bill attachment preserves tracked registration progress instead of completing it, in both boroughs',async()=>{
 for(const councilId of ['newham','southwark']){
  const h=harness();h.state.council=councilId;const account=h.state.accounts[councilId];
  let progress=updateRegistrationProgress(freshRegistrationProgress(councilId),{address:'1 Synthetic Road',postcode:'E1 1AA',moveDate:'2026-11-01',checkDate:'2026-12-09',draft:'Please check my original registration.'});
  progress=appendRegistrationEvent(progress,{id:'11111111-1111-4111-8111-000000000001',kind:'registered',date:'2026-12-01',reference:'SYNTHETIC-REG',note:'Resident recorded a registration receipt.'},'2026-12-04');
  const item=registrationProgressCase(progress,null,'registration-case');item.notes='Keep my resident notes.';account.cases.push(item);
  const before=structuredClone(item);let writes=0;
  Object.assign(h.context,{discardDialogEdits:()=>true,close(){},privateLocked:false,storageLoading:false,storageBusy:false,structuredClone,workspaceStore:{ready:true,identityScope:'synthetic-resident'},render(){},save:async()=>{assert.equal(isValidState(h.state),true);writes++;return true;}});
  vm.runInContext(part('async function saveDocumentCase(','async function saveHouseholdProfile('),h.context);
  const document={id:'b2d223c4-bb24-4783-96d8-212a84204129',council:councilId,reviewedAt:'2026-12-04T12:00:00.000Z',metadata:{documentType:'bill',accountReference:'SYNTHETIC-ACCOUNT',noticeDate:'2026-12-01'}};
  assert.equal(await h.context.saveDocumentCase(document,{purpose:'first-bill',storageConsent:true}),item.id);
  assert.equal(writes,1);assert.equal(account.profile.referenceReady,true);assert.equal(account.profile.registrationStatus,'reference-ready');
  assert.equal(item.status,before.status);assert.notEqual(item.status,'Done');
  const {notes,...saved}=structuredClone(item),{notes:priorNotes,...original}=before;assert.deepEqual(saved,original);
  assert.match(notes,/Evidence kind: first-bill/);assert(notes.includes(priorNotes));
  assert.equal(item.registrationProgress.events.some(event=>event.kind==='reference-received'),false,'Attaching a bill must not fabricate an explicit registration-history event');
  const afterAttachment=structuredClone(item);
  h.context.ensureRegistration();assert.deepEqual(structuredClone(item),afterAttachment);
  account.profile.referenceReady=false;
  for(const profileStage of ['not-started','waiting-for-bill','reference-ready']){
   account.profile.registrationStatus=profileStage;assert.equal(h.context.ensureRegistration(),item);assert.deepEqual(structuredClone(item),afterAttachment);
  }
  assert.equal(account.cases.filter(value=>value.type==='registration').length,1);assert.equal(isValidState(h.state),true);
 }
});
