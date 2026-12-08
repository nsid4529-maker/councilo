import {validArrearsTimeline,validArrearsTimelineUpdate} from './arrears-timeline.js';
import {isValidEvidenceChecklist,validEvidenceChecklistUpdate} from './evidence-checklist.js';
import {isValidFormDrafts} from './form-drafts.js';
import {isValidCtrPreparation,validCtrPreparationUpdate} from './ctr-preparation.js';
import {isValidRegistrationProgress,validRegistrationProgressUpdate,registrationProgressCanFinish} from './registration-progress.js';
import {isValidHouseholdProgress,validHouseholdProgressUpdate,householdProgressCanComplete} from './household-progress.js';
import {affordabilityHistory,affordabilityFromCase,validAffordabilityHistoryCase,validAffordabilityHistoryUpdate,validAffordabilityAdvice,validAffordabilityAdviceUpdate} from './affordability-model.js';
import {validBillHistory,validBillHistoryUpdate,billHistoryCanFinish} from './bill-history-model.js';
import {validStoredIssue} from './issues.js';
import {isValidHousehold} from './household.js';
import {isValidMovingWorkspace,isValidMovingTransition,movingReportTracks} from './moving-model.js';
import {isValidRefund,validRefundUpdate,refundDraft} from './refund-model.js';
import {isValidFlatmateLedgers,validFlatmateLedgerUpdate} from './flatmate-ledger.js';
import {isValidMoveRecovery,validMoveRecoveryUpdate,moveRecoveryCanResolve} from './move-recovery-model.js';
import {isValidCorrespondence,validCorrespondenceUpdate,correspondenceDraftSnapshot} from './correspondence-model.js';
export const STATUSES = ['Draft', 'Needs you', 'Submitted', 'Awaiting council', 'Done'];
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
export function addDays(date, days) { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0,10); }
export const dayDifference = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
export function moveTiming(date, rules, now = today()) {
  if (!validDate(date)) throw new Error('Enter a valid move date.');
  const available = rules.moveEarliestDaysBefore == null ? null : addDays(date, -rules.moveEarliestDaysBefore);
  const deadline = rules.moveReportWithinDays == null ? null : addDays(date, rules.moveReportWithinDays);
  return {available, deadline, wait: Boolean(available && now < available), overdue: Boolean(deadline && now > deadline)};
}
export function splitPennies(total, people) {
  if (!Number.isInteger(total) || total < 0 || !Number.isInteger(people) || people < 1 || people > 20) throw new Error('Invalid split.');
  return Array.from({length:people}, (_, i) => Math.floor(total / people) + (i < total % people ? 1 : 0));
}
export const casePriority = c => c.status === 'Done' ? 9 : ['summons','enforcement'].includes(c.type) ? 0 : c.urgent ? 1 : c.deadline ? 2 : c.type==='refund' ? 3 : 4;
export const orderedCases = items => [...items].sort((a,b) => casePriority(a)-casePriority(b) || (a.due || '9999').localeCompare(b.due || '9999'));
export const caseDateLabel = c => c.dateKind==='hearing'?'Hearing date':c.dateKind==='notice'?'Deadline on notice':c.dateKind==='check'?'Your next check':'Date to verify';
export function freshState(demo = true) {
  const date = today();
  return {version:1, demo, council:'newham', accounts:Object.fromEntries(['newham','southwark'].map(id => [id, {
    profile:{adults:1,tenure:demo?'tenant':'unknown',referenceReady:false,paperless:'Not requested'},
    cases: demo ? [{id:id+'-paperless',type:'paperless',title:'Switch to email bills',status:'Needs you',due:'',urgent:false,notes:'',logs:[]}, {id:id+'-discount',type:'discount',title:'Check single person discount',status:'Draft',due:addDays(date,5),urgent:false,notes:'Sample case: check whether only one adult is counted for council tax.',logs:[]}]:[],
    payments: demo ? [{id:id+'-pay-1',date:addDays(date,-26),amount:16800,paid:true,year:'2026/27',note:'Sample instalment'}, {id:id+'-pay-2',date:addDays(date,4),amount:16800,paid:false,year:'2026/27',note:'Sample instalment'}, {id:id+'-pay-3',date:addDays(date,35),amount:16800,paid:false,year:'2026/27',note:'Sample instalment'}]:[]
  }]))};
}
const exactKeys = (value,required,optional=[]) => value && typeof value==='object' && !Array.isArray(value) && required.every(key=>Object.hasOwn(value,key)) && Object.keys(value).every(key=>required.includes(key)||optional.includes(key));
const bounded = (value,max,required=false) => typeof value==='string' && value.length<=max && (!required || value.trim().length>0) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const optionalDate = value => value==='' || validDate(value);
const correspondenceIdsUnique=accounts=>{const ids=Object.values(accounts).flatMap(account=>account.cases.flatMap(item=>[...(item.correspondence?.entries||[]),...(item.correspondence?.complaint?.events||[]),...(item.arrearsTimeline?.entries||[]),...(item.evidenceChecklist?.events||[])].map(entry=>entry.id)));return new Set(ids).size===ids.length;};
export function isValidState(s) {
  return exactKeys(s,['version','demo','council','accounts'],['moves']) && s.version===1 && typeof s.demo==='boolean' && ['newham','southwark'].includes(s.council) && exactKeys(s.accounts,['newham','southwark']) && ['newham','southwark'].every(id=>{
    const a=s.accounts[id],p=a?.profile;
    return exactKeys(a,['profile','cases','payments'],['ledgers','formDrafts']) && isValidFormDrafts(a.formDrafts,id) && isValidFlatmateLedgers(a.ledgers) && exactKeys(p,['adults','tenure','referenceReady','paperless'],['household','registrationStatus']) && Number.isInteger(p.adults) && p.adults>=1 && p.adults<=20 && ['tenant','owner','individual','unknown'].includes(p.tenure) && typeof p.referenceReady==='boolean' && ['Not requested','Requested','Confirmed'].includes(p.paperless) && (p.household===undefined || isValidHousehold(p.household)) && (p.registrationStatus===undefined || ['not-started','waiting-for-bill','reference-ready'].includes(p.registrationStatus)) && Array.isArray(a.cases) && a.cases.length<=500 && new Set(a.cases.map(c=>c?.id)).size===a.cases.length && a.cases.every(c=>
      exactKeys(c,['id','type','title','status','due','urgent','notes','logs'],['issue','deadline','checkDate','hearingDate','dateKind','refund','moveRecovery','correspondence','billHistory','householdProgress','registrationProgress','affordabilityAdvice','ctrPreparation','arrearsTimeline','evidenceChecklist']) && bounded(c.id,100,true) && bounded(c.title,120,true) && bounded(c.type,40,true) && STATUSES.includes(c.status) && typeof c.urgent==='boolean' && optionalDate(c.due) && bounded(c.notes,4000) && ['deadline','checkDate','hearingDate'].every(key=>c[key]===undefined || optionalDate(c[key])) && (c.dateKind===undefined || ['notice','check','hearing','unknown'].includes(c.dateKind)) && (c.issue===undefined || validStoredIssue(c.issue)) && (c.refund===undefined || (c.type==='refund' && isValidRefund(c.refund) && c.refund.councilId===id)) && (c.moveRecovery===undefined || (c.type==='move-recovery' && isValidMoveRecovery(c.moveRecovery) && c.moveRecovery.oldCouncil===id && (c.status!=='Done'||moveRecoveryCanResolve(c.moveRecovery)))) && (!affordabilityHistory(c).length||validAffordabilityHistoryCase(c)&&affordabilityFromCase(c)?.councilId===id) && (c.arrearsTimeline===undefined || (c.type==='arrears-timeline' && validArrearsTimeline(c.arrearsTimeline) && c.arrearsTimeline.councilId===id)) && (c.evidenceChecklist===undefined || (c.type==='evidence-checklist' && isValidEvidenceChecklist(c.evidenceChecklist) && c.evidenceChecklist.councilId===id)) && (c.ctrPreparation===undefined || (c.type==='ctr-preparation' && isValidCtrPreparation(c.ctrPreparation) && c.ctrPreparation.councilId===id)) && (c.registrationProgress===undefined || (c.type==='registration' && isValidRegistrationProgress(c.registrationProgress) && c.registrationProgress.councilId===id && (c.status!=='Done'||registrationProgressCanFinish(c.registrationProgress)&&!c.registrationProgress.checkDate&&!c.deadline&&!c.hearingDate&&!(typeof c.correspondence?.nextAction==='string'&&c.correspondence.nextAction.trim())&&!c.correspondence?.checkDate))) && (c.affordabilityAdvice===undefined || (c.type==='affordability' && validAffordabilityHistoryCase(c) && affordabilityFromCase(c)?.councilId===id && validAffordabilityAdvice(c.affordabilityAdvice))) && (c.householdProgress===undefined || (c.type==='household-progress' && isValidHouseholdProgress(c.householdProgress) && c.householdProgress.councilId===id && (c.status!=='Done'||householdProgressCanComplete(c.householdProgress)))) && (c.billHistory===undefined || (c.type==='bill-history' && validBillHistory(c.billHistory) && c.billHistory.councilId===id && (c.status!=='Done'||billHistoryCanFinish(c.billHistory)))) && (c.correspondence===undefined || isValidCorrespondence(c.correspondence)) && Array.isArray(c.logs) && c.logs.length<=200 && c.logs.every(l=>exactKeys(l,['date','text'])&&bounded(l.text,2000,true)&&validDate(l.date))) && Array.isArray(a.payments) && a.payments.length<=1000 && new Set(a.payments.map(p=>p?.id)).size===a.payments.length && a.payments.every(p=>exactKeys(p,['id','date','amount','paid','year','note']) && bounded(p.id,100,true) && validDate(p.date) && Number.isSafeInteger(p.amount) && p.amount>0 && p.amount<=1000000000 && typeof p.paid==='boolean' && bounded(p.year,9,true) && bounded(p.note,120));
  }) && correspondenceIdsUnique(s.accounts) && new Set(Object.values(s.accounts).flatMap(account=>(account.ledgers||[]).map(ledger=>ledger.id))).size===Object.values(s.accounts).reduce((count,account)=>count+(account.ledgers?.length||0),0) && isValidMovingWorkspace(s.moves,s.accounts);
}

// Retain resident-recorded events and private contributions across workspace saves.
// Explicit workspace deletion remains a separate operation.
export function isValidStateTransition(previous,next) {
  if(!isValidState(next) || (previous!==null && !isValidState(previous))) return false;
  for(const move of next.moves || []) {
    if(!(previous?.moves || []).some(item=>item.id===move.id) && !isValidMovingTransition(null,move)) return false;
  }
  for(const council of ['newham','southwark'])for(const item of next.accounts[council].cases){
    if(!(previous?.accounts[council].cases||[]).some(old=>old.id===item.id)&&!validAffordabilityAdviceUpdate(undefined,item.affordabilityAdvice,affordabilityFromCase(item)?.accountReference,{allowInitialHistory:true}))return false;
  }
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
    if(!validAffordabilityHistoryUpdate(item,nextCase)) return false;
    if(!validArrearsTimelineUpdate(item.arrearsTimeline,nextCase?.arrearsTimeline)||!validEvidenceChecklistUpdate(item.evidenceChecklist,nextCase?.evidenceChecklist))return false;
    if((item.arrearsTimeline?.entries.length||nextCase?.arrearsTimeline?.entries.length||item.evidenceChecklist?.events.length||nextCase?.evidenceChecklist?.events.length)&&item.logs.some((log,index)=>JSON.stringify(log)!==JSON.stringify(nextCase?.logs[index])))return false;
    if(!validCtrPreparationUpdate(item.ctrPreparation,nextCase?.ctrPreparation))return false;
    if(!validRegistrationProgressUpdate(item.registrationProgress,nextCase?.registrationProgress))return false;
    if(!validAffordabilityAdviceUpdate(item.affordabilityAdvice,nextCase?.affordabilityAdvice,affordabilityFromCase(nextCase)?.accountReference))return false;
    if((item.registrationProgress?.events.length||nextCase?.registrationProgress?.events.length||item.affordabilityAdvice?.events.length||nextCase?.affordabilityAdvice?.events.length)&&item.logs.some((log,index)=>JSON.stringify(log)!==JSON.stringify(nextCase?.logs[index])))return false;
    if(!validHouseholdProgressUpdate(item.householdProgress,nextCase?.householdProgress)) return false;
    if(item.householdProgress?.events.length&&item.logs.some((log,index)=>JSON.stringify(log)!==JSON.stringify(nextCase?.logs[index]))) return false;
    if(!validBillHistoryUpdate(item.billHistory,nextCase?.billHistory)) return false;
    if(!validCorrespondenceUpdate(item.correspondence,nextCase?.correspondence)) return false;
    if((item.correspondence?.entries.length || item.correspondence?.complaint?.events.length) && item.logs.some((log,index)=>log.date!==nextCase?.logs[index]?.date || log.text!==nextCase?.logs[index]?.text)) return false;
    const priorIds=new Set((item.correspondence?.entries||[]).map(entry=>entry.id));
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
