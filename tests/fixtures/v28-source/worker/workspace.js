import {validArrearsTimeline,validArrearsTimelineUpdate,arrearsNewDocumentLinks} from '../dist/arrears-timeline.js';
import {isValidEvidenceChecklist,validEvidenceChecklistUpdate} from '../dist/evidence-checklist.js';
import {isValidFormDrafts} from '../dist/form-drafts.js';
import {isValidCtrPreparation,validCtrPreparationUpdate} from '../dist/ctr-preparation.js';
import {isValidRegistrationProgress,validRegistrationProgressUpdate,registrationProgressCanFinish} from '../dist/registration-progress.js';
import {isValidHouseholdProgress,validHouseholdProgressUpdate,householdProgressCanComplete} from '../dist/household-progress.js';
import {affordabilityHistory,affordabilityFromCase,validAffordabilityHistoryCase,validAffordabilityHistoryUpdate,validAffordabilityAdvice,validAffordabilityAdviceUpdate,affordabilityAdviceDocumentRefs} from '../dist/affordability-model.js';
import {validBillHistory,validBillHistoryUpdate,billHistoryCanFinish} from '../dist/bill-history-model.js';
import { configuredKey, context, readRecord, writeRecord, readJSON, reply, fail, RequestError, exact, validRevision, validDay } from './vault.js';
import {isValidMovingWorkspace,isValidMovingTransition,movingReportedDetailsSame,movingReportTracks} from '../dist/moving-model.js';
import {isValidRefund,validRefundUpdate,refundDraft} from '../dist/refund-model.js';
import {isValidFlatmateLedgers,validFlatmateLedgerUpdate} from '../dist/flatmate-ledger.js';
import {isValidMoveRecovery,validMoveRecoveryUpdate,moveRecoveryCanResolve} from '../dist/move-recovery-model.js';

import {isValidCorrespondence,validCorrespondenceUpdate,correspondenceDraftSnapshot} from '../dist/correspondence-model.js';
import {getReviewedDocument} from './documents.js';

const WORKSPACE_LIMIT = 256 * 1024;
const WORKSPACE_CONSENT_VERSION = '2026-12-04';
const wsObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const wsKeys = (value, required, optional = []) => wsObject(value) && required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const wsText = (value, max, required = false) => typeof value === 'string' && value.length <= max && (!required || value.trim().length > 0) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const wsDate = value => value === '' || validDay(value);
const wsUniqueIds = list => new Set(list.map(item => item.id)).size === list.length;
function wsHousehold(value) {
  return exact(value, ['version','members','tenure','reviewedSignature']) && value.version === 1 && Array.isArray(value.members) && value.members.length >= 1 && value.members.length <= 20 && value.members.every(member => ['adult','student','unknown'].includes(member)) && ['tenant','owner','individual','unknown'].includes(value.tenure) && typeof value.reviewedSignature === 'string' && value.reviewedSignature.length <= 240 && (value.reviewedSignature === '' || /^v1:(tenant|owner|individual|unknown):(adult|student|unknown)(,(adult|student|unknown)){0,19}$/.test(value.reviewedSignature));
}
function wsProfile(value) {
  return wsKeys(value,['adults','tenure','referenceReady','paperless'],['registrationStatus','household']) && Number.isInteger(value.adults) && value.adults >= 1 && value.adults <= 20 && ['tenant','owner','individual','unknown'].includes(value.tenure) && typeof value.referenceReady === 'boolean' && ['Not requested','Requested','Confirmed'].includes(value.paperless) && (!Object.hasOwn(value,'registrationStatus') || ['not-started','waiting-for-bill','reference-ready'].includes(value.registrationStatus)) && (!Object.hasOwn(value,'household') || wsHousehold(value.household));
}
function wsIssue(value) {
  if (!exact(value,['facts','draft']) || !wsText(value.draft,4000,true)) return false;
  const f=value.facts;
  return wsKeys(f,['kind','intent','what','outcome','contactDate','deadline','checkDate','reference','confirmation','followUp','evidence'],['noticeStage','hearingDate']) && ['no-reply','bill-error','missing-payment','refund-delay','discount-status','urgent-notice','support-delay','unaffordable-plan'].includes(f.kind) && ['inquiry','complaint','challenge'].includes(f.intent) && wsText(f.what,1000,true) && wsText(f.outcome,500,true) && wsText(f.reference,80) && !/[\r\n\t]/.test(f.reference) && ['yes','no','unsure'].includes(f.confirmation) && typeof f.followUp === 'boolean' && (f.kind!=='support-delay'||f.followUp===true) && ['contactDate','deadline','checkDate'].every(key=>wsDate(f[key])) && (!f.contactDate || f.contactDate <= new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())) && Array.isArray(f.evidence) && f.evidence.length <= 6 && new Set(f.evidence).size === f.evidence.length && f.evidence.every(key=>['bill','payment','application','reply','notice','contacts'].includes(key)) && (!Object.hasOwn(f,'noticeStage') || ['','reminder','final-notice','summons','enforcement'].includes(f.noticeStage)) && (!Object.hasOwn(f,'hearingDate') || wsDate(f.hearingDate));
}
function wsCase(value) {
  return wsKeys(value,['id','type','title','status','due','urgent','notes','logs'],['issue','deadline','checkDate','hearingDate','dateKind','refund','moveRecovery','correspondence','billHistory','householdProgress','registrationProgress','affordabilityAdvice','ctrPreparation','arrearsTimeline','evidenceChecklist']) && wsText(value.id,100,true) && wsText(value.type,40,true) && wsText(value.title,120,true) && ['Draft','Needs you','Submitted','Awaiting council','Done'].includes(value.status) && wsDate(value.due) && typeof value.urgent === 'boolean' && wsText(value.notes,4000) && (value.moveRecovery===undefined || (value.type==='move-recovery' && isValidMoveRecovery(value.moveRecovery) && (value.status!=='Done'||moveRecoveryCanResolve(value.moveRecovery)))) && (value.arrearsTimeline===undefined || (value.type==='arrears-timeline' && validArrearsTimeline(value.arrearsTimeline))) && (value.evidenceChecklist===undefined || (value.type==='evidence-checklist' && isValidEvidenceChecklist(value.evidenceChecklist))) && (value.ctrPreparation===undefined||(value.type==='ctr-preparation'&&isValidCtrPreparation(value.ctrPreparation))) && (value.registrationProgress===undefined||(value.type==='registration'&&isValidRegistrationProgress(value.registrationProgress)&&(value.status!=='Done'||registrationProgressCanFinish(value.registrationProgress)&&!value.registrationProgress.checkDate&&!value.deadline&&!value.hearingDate&&!(typeof value.correspondence?.nextAction==='string'&&value.correspondence.nextAction.trim())&&!value.correspondence?.checkDate))) && (value.affordabilityAdvice===undefined||(value.type==='affordability'&&validAffordabilityHistoryCase(value)&&validAffordabilityAdvice(value.affordabilityAdvice))) && (!affordabilityHistory(value).length||validAffordabilityHistoryCase(value)) && (value.householdProgress===undefined || (value.type==='household-progress' && isValidHouseholdProgress(value.householdProgress) && (value.status!=='Done'||householdProgressCanComplete(value.householdProgress)))) && (value.billHistory===undefined || (value.type==='bill-history' && validBillHistory(value.billHistory) && (value.status!=='Done'||billHistoryCanFinish(value.billHistory)))) && (value.correspondence===undefined || isValidCorrespondence(value.correspondence)) && Array.isArray(value.logs) && value.logs.length <= 200 && value.logs.every(log=>exact(log,['date','text']) && validDay(log.date) && wsText(log.text,2000,true)) && ['deadline','checkDate','hearingDate'].every(key=>!Object.hasOwn(value,key)||wsDate(value[key])) && (!Object.hasOwn(value,'dateKind')||['notice','check','hearing','unknown'].includes(value.dateKind)) && (!Object.hasOwn(value,'issue')||wsIssue(value.issue)) && (!Object.hasOwn(value,'refund')||(value.type==='refund' && isValidRefund(value.refund)));
}
function wsPayment(value) {
  return exact(value,['id','date','amount','paid','year','note']) && wsText(value.id,100,true) && validDay(value.date) && Number.isSafeInteger(value.amount) && value.amount > 0 && value.amount <= 1e9 && typeof value.paid === 'boolean' && wsText(value.year,9,true) && wsText(value.note,120);
}
const wsCorrespondenceIdsUnique=accounts=>{const ids=Object.values(accounts).flatMap(account=>account.cases.flatMap(item=>[...(item.correspondence?.entries||[]),...(item.correspondence?.complaint?.events||[]),...(item.arrearsTimeline?.entries||[]),...(item.evidenceChecklist?.events||[])].map(entry=>entry.id)));return new Set(ids).size===ids.length;};
export function validWorkspace(value) {
  return wsKeys(value,['version','demo','council','accounts'],['moves']) && value.version === 1 && typeof value.demo === 'boolean' && ['newham','southwark'].includes(value.council) && exact(value.accounts,['newham','southwark']) && Object.entries(value.accounts).every(([council,account])=>wsKeys(account,['profile','cases','payments'],['ledgers','formDrafts']) && isValidFormDrafts(account.formDrafts,council) && isValidFlatmateLedgers(account.ledgers) && wsProfile(account.profile) && Array.isArray(account.cases) && account.cases.length <= 500 && account.cases.every(item=>wsCase(item) && (!item.arrearsTimeline || item.arrearsTimeline.councilId===council) && (!item.evidenceChecklist || item.evidenceChecklist.councilId===council) && (!item.refund || item.refund.councilId===council) && (!item.moveRecovery || item.moveRecovery.oldCouncil===council) && (!item.householdProgress || item.householdProgress.councilId===council) && (!item.billHistory || item.billHistory.councilId===council) && (!item.ctrPreparation||item.ctrPreparation.councilId===council) && (!item.registrationProgress||item.registrationProgress.councilId===council) && (!item.affordabilityAdvice||affordabilityFromCase(item)?.councilId===council) && (!affordabilityHistory(item).length||affordabilityFromCase(item)?.councilId===council)) && wsUniqueIds(account.cases) && Array.isArray(account.payments) && account.payments.length <= 1000 && account.payments.every(wsPayment) && wsUniqueIds(account.payments)) && wsCorrespondenceIdsUnique(value.accounts) && new Set(Object.values(value.accounts).flatMap(account=>(account.ledgers||[]).map(ledger=>ledger.id))).size===Object.values(value.accounts).reduce((count,account)=>count+(account.ledgers?.length||0),0) && isValidMovingWorkspace(value.moves,value.accounts);
}
export function validWorkspaceTransition(previous,next) {
  if(!validWorkspace(next) || (previous!==null && !validWorkspace(previous))) return false;
  for(const move of next.moves || []) {
    if(!(previous?.moves || []).some(item=>item.id===move.id) && !isValidMovingTransition(null,move)) return false;
  }
  for(const council of ['newham','southwark'])for(const item of next.accounts[council].cases)if(!previous?.accounts[council].cases.some(old=>old.id===item.id)&&!validAffordabilityAdviceUpdate(undefined,item.affordabilityAdvice,affordabilityFromCase(item)?.accountReference,{allowInitialHistory:true}))return false;
  for(const council of ['newham','southwark'])for(const item of next.accounts[council].cases){
    if(!(previous?.accounts[council].cases||[]).some(old=>old.id===item.id)&&(!validArrearsTimelineUpdate(undefined,item.arrearsTimeline)||!validEvidenceChecklistUpdate(undefined,item.evidenceChecklist)))return false;
  }
  if(previous===null) return true;
  for(const council of ['newham','southwark']) for(const ledger of previous.accounts[council].ledgers||[]) {
    const replacement=(next.accounts[council].ledgers||[]).find(item=>item.id===ledger.id);
    if(!validFlatmateLedgerUpdate(ledger,replacement)) return false;
  }
  for(const move of previous.moves || []) {
    const replacement=(next.moves || []).find(item=>item.id===move.id);
    if(!replacement) { if(Object.values(movingReportTracks(move)).some(track=>track.entries.length)) return false; }
    else if(!isValidMovingTransition(move,replacement)) return false;
  }
  for(const council of ['newham','southwark']) for(const item of previous.accounts[council].cases) {
    const nextCase=next.accounts[council].cases.find(candidate=>candidate.id===item.id);
    if(!validArrearsTimelineUpdate(item.arrearsTimeline,nextCase?.arrearsTimeline)||!validEvidenceChecklistUpdate(item.evidenceChecklist,nextCase?.evidenceChecklist))return false;
    if((item.arrearsTimeline?.entries.length||nextCase?.arrearsTimeline?.entries.length||item.evidenceChecklist?.events.length||nextCase?.evidenceChecklist?.events.length)&&item.logs.some((log,index)=>JSON.stringify(log)!==JSON.stringify(nextCase?.logs[index])))return false;
    if(!validCtrPreparationUpdate(item.ctrPreparation,nextCase?.ctrPreparation))return false;
    if(!validRegistrationProgressUpdate(item.registrationProgress,nextCase?.registrationProgress))return false;
    if(!validAffordabilityAdviceUpdate(item.affordabilityAdvice,nextCase?.affordabilityAdvice,affordabilityFromCase(nextCase)?.accountReference))return false;
    if((item.registrationProgress?.events.length||nextCase?.registrationProgress?.events.length||item.affordabilityAdvice?.events.length||nextCase?.affordabilityAdvice?.events.length)&&item.logs.some((log,index)=>log.date!==nextCase?.logs[index]?.date||log.text!==nextCase?.logs[index]?.text))return false;
    if(!validAffordabilityHistoryUpdate(item,nextCase)) return false;
    if(!validHouseholdProgressUpdate(item.householdProgress,nextCase?.householdProgress)) return false;
    if(item.householdProgress?.events.length&&item.logs.some((log,index)=>JSON.stringify(log)!==JSON.stringify(nextCase?.logs[index]))) return false;
    if(!validBillHistoryUpdate(item.billHistory,nextCase?.billHistory)) return false;
    if(!validCorrespondenceUpdate(item.correspondence,nextCase?.correspondence)) return false;
    if((item.correspondence?.entries.length||item.correspondence?.complaint?.events.length) && item.logs.some((log,index)=>log.date!==nextCase?.logs[index]?.date || log.text!==nextCase?.logs[index]?.text)) return false;
    const priorIds=new Set([...(item.correspondence?.entries||[]),...(item.correspondence?.complaint?.events||[])].map(entry=>entry.id));
    const draft=correspondenceDraftSnapshot(item,item.refund?refundDraft(item.refund):'');
    if((nextCase?.correspondence?.entries||[]).some(entry=>!priorIds.has(entry.id)&&entry.kind==='received'&&entry.outgoingDraft!==draft)) return false;
    if(item.moveRecovery){
      const replacement=next.accounts[council].cases.find(candidate=>candidate.id===item.id);
      if(!validMoveRecoveryUpdate(item.moveRecovery,replacement?.moveRecovery)) return false;
      if(item.moveRecovery.events.length && item.logs.some((log,index)=>log.date!==replacement?.logs[index]?.date || log.text!==replacement?.logs[index]?.text)) return false;
    }
    if(!item.refund) continue;
    const replacement=next.accounts[council].cases.find(candidate=>candidate.id===item.id);
    if(!validRefundUpdate(item.refund,replacement?.refund)) return false;
    if((item.refund.sentOn||item.refund.acknowledgedOn||item.refund.chasedOn||item.refund.receivedOn) && item.logs.some((log,index)=>log.date!==replacement?.logs[index]?.date || log.text!==replacement?.logs[index]?.text)) return false;
  }
  return true;
}
const wsCanonical=value=>JSON.stringify(value,(_,item)=>item && typeof item==='object' && !Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const wsSame=(a,b)=>wsCanonical(a)===wsCanonical(b);
const wsMoveImportNeeded=move=>move.revision>1 || Object.values(movingReportTracks(move)).some(track=>track.entries.length);
function wsImportedMoveCoherent(move){
  const factsByRevision=new Map([[move.revision,move.details]]),eventIds=new Set();
  for(const [side,track] of Object.entries(movingReportTracks(move))){
    let previous=null;
    for(const entry of track.entries){
      if(!entry.details.oldAddress.trim() || !entry.details.newAddress.trim() || !validDay(entry.details.moveOutDate) || !validDay(entry.details.moveInDate) || eventIds.has(entry.id)) return false;
      eventIds.add(entry.id);
      const known=factsByRevision.get(entry.detailsRevision);
      if(known && !wsSame(known,entry.details)) return false;
      factsByRevision.set(entry.detailsRevision,entry.details);
      if(previous && entry.kind==='reported' && !movingReportedDetailsSame(previous.details,entry.details,move,side)) return false;
      previous=entry;
    }
  }
  return true;
}
// Import is an explicit resident history review, never evidence of council verification.
// It may add new local records but cannot alter any existing saved record.
export function validMovingHistoryImport(previous,next,reviewedMoveIds){
  if(!validWorkspace(next) || next.demo || previous!==null && (!validWorkspace(previous)||previous.demo) || !Array.isArray(reviewedMoveIds) || reviewedMoveIds.length<1 || reviewedMoveIds.length>20 || reviewedMoveIds.some(id=>typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) || new Set(reviewedMoveIds).size!==reviewedMoveIds.length) return false;
  const existingMoves=previous?.moves||[],needed=(next.moves||[]).filter(move=>!existingMoves.some(old=>old.id===move.id)&&wsMoveImportNeeded(move));
  if(needed.length!==reviewedMoveIds.length || needed.some(move=>!reviewedMoveIds.includes(move.id)||!wsImportedMoveCoherent(move))) return false;
  if(previous){
    if(existingMoves.some(old=>!wsSame(old,(next.moves||[]).find(move=>move.id===old.id)))) return false;
    for(const council of ['newham','southwark']){
      const before=previous.accounts[council],after=next.accounts[council];
      if(!wsSame(before.profile,after.profile)||!wsSame(before.formDrafts||[],after.formDrafts||[])) return false;
      for(const collection of ['cases','payments','ledgers']) if((before[collection]||[]).some(old=>!wsSame(old,(after[collection]||[]).find(item=>item.id===old.id)))) return false;
    }
  }
  const ordinary=structuredClone(next);
  for(const move of ordinary.moves||[])if(reviewedMoveIds.includes(move.id)){
    move.revision=1;for(const track of Object.values(movingReportTracks(move)))track.entries=[];
    for(const account of Object.values(ordinary.accounts))for(const item of account.cases)if(item.id.startsWith(`move:${move.id}:`)&&item.type!=='move')return false;
  }
  return validWorkspaceTransition(previous,ordinary);
}
const wsRecord = value => exact(value,['workspace','consent','updatedAt']) && validWorkspace(value.workspace) && exact(value.consent,['storage','version']) && value.consent.storage === true && value.consent.version === WORKSPACE_CONSENT_VERSION && typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt));
const wsResult = (record, revision, identityScope) => ({available:true,workspace:record?.workspace||null,revision,identityScope,storageConsent:record?.consent.storage===true});

export async function checkMovingContext(userId,env,identityScope,moveContext) {
  if(!userId) fail(401,'Sign in before using saved moving details.');
  if(!exact(moveContext,['moveId','revision','side','council','workspaceRevision']) || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(moveContext.moveId) || !Number.isInteger(moveContext.revision) || moveContext.revision<1 || moveContext.revision>100 || !['outgoing','incoming'].includes(moveContext.side) || !['newham','southwark'].includes(moveContext.council) || !moveContext.workspaceRevision || !validRevision(moveContext.workspaceRevision) || typeof identityScope!=='string') fail(400,'Invalid saved moving context.');
  const bytes=configuredKey(env);
  if(!bytes) fail(503,'Saved moving details cannot be checked right now.');
  const ctx=await context(userId,env,bytes,'workspace'),actualScope=ctx.path.slice('workspace/'.length);
  const changed=code=>{const error=new RequestError(409,code==='IDENTITY_CHANGED'?'Your signed-in account changed. Reopen the moving plan.':'Your saved workspace changed. Reopen the moving plan and review it again.');error.code=code;throw error;};
  if(identityScope!==actualScope)changed('IDENTITY_CHANGED');
  const stored=await readRecord(ctx,wsRecord,WORKSPACE_LIMIT*2),move=stored.record?.workspace.moves?.find(item=>item.id===moveContext.moveId);
  if(stored.revision!==moveContext.workspaceRevision || !move || !move.reviewed || move.revision!==moveContext.revision || moveContext.council!==(moveContext.side==='outgoing'?move.fromCouncil:move.toCouncil))changed('MOVING_CHANGED');
  return {identityScope:actualScope,moveContext:{...moveContext}};
}

async function wsVerifyNewCorrespondenceDocuments(userId,env,previous,next){
  const links=[];
  for(const council of ['newham','southwark'])for(const item of next.accounts[council].cases){
    const old=previous?.accounts[council].cases.find(candidate=>candidate.id===item.id);
    const ids=new Set((old?.correspondence?.entries||[]).map(entry=>entry.id));
    for(const entry of item.correspondence?.entries||[])if(entry.documentId&&!ids.has(entry.id))links.push({id:entry.documentId,council,caseId:item.id});
    for(const link of arrearsNewDocumentLinks(old?.arrearsTimeline,item.arrearsTimeline))links.push({...link,council,caseId:item.id,arrears:true});
    const newAdviceIds=new Set(affordabilityAdviceDocumentRefs(old?.affordabilityAdvice,item.affordabilityAdvice));
    for(const event of (item.affordabilityAdvice?.events||[]).slice(old?.affordabilityAdvice?.events.length||0))for(const id of event.documentIds)if(newAdviceIds.has(id))links.push({id,council,caseId:item.id,adviser:true,accountReference:event.accountReference});
  }
  if(new Set(links.map(link=>link.id)).size>10)fail(400,'A save can verify up to ten new linked documents. Keep your original records and review a smaller batch; nothing has been saved.');
  const documents=new Map();
  for(const link of links){
    if(!documents.has(link.id))documents.set(link.id,await getReviewedDocument(userId,link.id,env));
    const document=documents.get(link.id);
    if(!document||document.council!==link.council||document.caseId!==link.caseId||document.redactionConfirmed!==true||!document.reviewedAt||link.adviser&&(!['other','confirmation'].includes(document.metadata?.documentType)||document.metadata.accountReference!==link.accountReference)||link.arrears&&(!['other','confirmation'].includes(document.metadata?.documentType)||document.metadata.accountReference&&document.metadata.accountReference!==link.accountReference||document.metadata.taxYear&&link.taxYear&&document.metadata.taxYear!==link.taxYear))throw Object.assign(new RequestError(409,'A linked document is unavailable or does not belong to this signed-in council case. Reopen the evidence chooser; nothing has been saved.'),{code:'DOCUMENT_UNAVAILABLE'});
  }
}

export async function handleWorkspace(request, env) {
  const url=new URL(request.url);
  const moveCheck=url.pathname==='/api/agent/move-context',movingImport=url.pathname==='/api/workspace/moving-import';
  if(url.pathname !== '/api/workspace' && !moveCheck && !movingImport) return null;
  try {
    if(url.search) fail(400,'Workspace queries are not supported.');
    if(moveCheck){
      if(request.method!=='POST') fail(405,'Method not allowed.');
      if(!request.headers.get('oai-authenticated-user-id')) fail(401,'Sign in before using saved moving details.');
      if(request.headers.get('origin')!==url.origin) fail(403,'Request origin is not allowed.');
      const body=await readJSON(request,2048);
      if(!exact(body,['identityScope','moveContext'])) fail(400,'Invalid saved moving request.');
      return reply(await checkMovingContext(request.headers.get('oai-authenticated-user-id'),env,body.identityScope,body.moveContext));
    }
    if(movingImport?request.method!=='POST':!['GET','PUT','DELETE'].includes(request.method)) fail(405,'Method not allowed.');
    const userId=request.headers.get('oai-authenticated-user-id');
    if(!userId) fail(401,'Sign in to access your saved workspace.');
    const bytes=configuredKey(env);
    if(!bytes) fail(503,'Encrypted workspace storage is unavailable. Your changes have not been saved.');
    if(request.method !== 'GET' && request.headers.get('origin') !== url.origin) fail(403,'Request origin is not allowed.');
    const ctx=await context(userId,env,bytes,'workspace');
    const identityScope=ctx.path.slice('workspace/'.length);
    if(request.method === 'GET') {
      const {record,revision}=await readRecord(ctx,wsRecord,WORKSPACE_LIMIT*2);
      return reply(wsResult(record,revision,identityScope));
    }
    const body=await readJSON(request,WORKSPACE_LIMIT);
    if(!wsKeys(body,['revision','identityScope'],movingImport?['workspace','storageConsent','reviewedMoveIds','historyConsent']:request.method === 'PUT'?['workspace','storageConsent']:[]) || !validRevision(body.revision) || typeof body.identityScope !== 'string') fail(400,'Invalid workspace request.');
    // Bind every mutation to the identity seen by the caller's most recent load.
    // A sign-in change cannot copy the previous resident's in-memory data to the new account.
    if(body.identityScope !== identityScope) return reply({error:'The signed-in account changed. Reload your workspace before continuing.',code:'IDENTITY_CHANGED'},409);
    if(request.method === 'DELETE') {
      const revision=await writeRecord(ctx,{deleted:true},body.revision);
      return reply(wsResult(null,revision,identityScope));
    }
    if(!exact(body,['workspace','storageConsent','revision','identityScope',...(movingImport?['reviewedMoveIds','historyConsent']:[])]) || body.storageConsent !== true || !validWorkspace(body.workspace)) fail(400,'Check the workspace fields and confirm encrypted storage before saving.');
    const previous=await readRecord(ctx,wsRecord,WORKSPACE_LIMIT*2);
    if(previous.revision!==body.revision) fail(409,'Workspace changed in another session. Reload before saving.');
    if(movingImport && body.historyConsent!==true) fail(400,'Review all imported moving histories and confirm they are your own recorded events before saving.');
    if(movingImport && !validMovingHistoryImport(previous.record?.workspace||null,body.workspace,body.reviewedMoveIds)) return reply({error:'The moving history review does not match this import, or it would change existing saved records. Reload and resolve the conflict; nothing was imported.',code:'MOVING_IMPORT_CONFLICT'},409);
    if(!movingImport && !validWorkspaceTransition(previous.record?.workspace||null,body.workspace)) return reply({error:'Recorded history cannot be replaced or removed by this update. Keep the earlier record and add a correction, reversal or follow-up.',code:'HISTORY_CHANGED'},409);
    await wsVerifyNewCorrespondenceDocuments(userId,env,previous.record?.workspace||null,body.workspace);
    const record={workspace:body.workspace,consent:{storage:true,version:WORKSPACE_CONSENT_VERSION},updatedAt:new Date().toISOString()};
    const revision=await writeRecord(ctx,record,body.revision);
    return reply({...wsResult(record,revision,identityScope),...(movingImport?{importedMoveIds:[...body.reviewedMoveIds]}:{})});
  } catch(error) {
    return reply({error:error instanceof RequestError?error.message:'Encrypted workspace request failed.',...(error instanceof RequestError && ['MOVING_CHANGED','IDENTITY_CHANGED','DOCUMENT_UNAVAILABLE'].includes(error.code)?{code:error.code}:error instanceof RequestError && error.status===401?{code:'SESSION_REQUIRED'}:{})},error instanceof RequestError?error.status:500);
  }
}
