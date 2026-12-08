import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createCasePreparationSaves} from '../dist/case-preparation-saves.js';
import {freshState, isValidState, isValidStateTransition} from '../dist/model.js';
import {validWorkspace} from '../worker/workspace.js';
import {COUNCILS} from '../dist/councils.js';
import {freshFeeReview, feeReviewDraft, feeReviewCase} from '../dist/fee-review-model.js';
import {freshAffordability, affordabilityDraft, affordabilityCase} from '../dist/affordability-model.js';
import {freshLandlordReport, landlordReportCase} from '../dist/landlord-report.js';
import {freshHouseholdProgress, householdProgressCase} from '../dist/household-progress.js';
import {billHistoryCase} from '../dist/bill-history-model.js';
import {freshCorrespondence, correspondenceCase} from '../dist/correspondence-model.js';
import {freshPaymentChange, paymentChangeDraft, paymentChangeCase} from '../dist/payment-change-model.js';
import {freshArrearsTimeline, arrearsStatementDraft, arrearsTimelineCase} from '../dist/arrears-timeline.js';
import {evidenceChecklistCase} from '../dist/evidence-checklist.js';
import {freshPremium, premiumCase} from '../dist/premium-model.js';

const fixture = (name, council) => JSON.parse(fs.readFileSync(new URL(
  `./fixtures/v28-workspaces/${name}.json`, import.meta.url), 'utf8')).accounts[council].cases[0];
const base = () => ({id:'synthetic-case',type:'query',title:'Synthetic query',status:'Draft',due:'',urgent:false,notes:'Original note',logs:[]});
const flows = {
  saveFeeReview: council => { const value=freshFeeReview(council); return {build: existing=>feeReviewCase(value,feeReviewDraft(value,council),existing,'synthetic-case')}; },
  saveAffordability: council => { const value=freshAffordability(council); return {build: existing=>affordabilityCase(value,affordabilityDraft(value,council),existing,'synthetic-case')}; },
  saveLandlordReport: council => ({build: existing=>landlordReportCase(freshLandlordReport(council),existing,'synthetic-case')}),
  saveHouseholdProgress: council => ({build: existing=>householdProgressCase(freshHouseholdProgress(council),existing,'synthetic-case',
    {guidance:COUNCILS[council].householdProgressGuidance.ctr,reopen:false})}),
  saveBillHistory: council => {const existing=fixture('bill-history',council);return {existing,build: prior=>billHistoryCase(existing.billHistory,prior,existing.id,{checkDate:existing.checkDate,finish:false})};},
  saveCorrespondenceCase: () => ({existing:base(),build:existing=>correspondenceCase(freshCorrespondence(),existing)}),
  savePaymentChange: council => {const value={...freshPaymentChange(council),preferredDay:1};return {build:existing=>paymentChangeCase(value,paymentChangeDraft(value,council),existing,'synthetic-case')};},
  saveArrearsTimeline: council => {const value=freshArrearsTimeline(council);return {build:existing=>arrearsTimelineCase(value,arrearsStatementDraft(value,council),existing,'synthetic-case')};},
  saveEvidenceChecklist: council => {const existing=fixture('evidence-checklist',council);return {existing,build:prior=>evidenceChecklistCase(existing.evidenceChecklist,prior,existing.id,{reopen:false})};},
  savePremium: council => ({build:existing=>premiumCase({...freshPremium(council),property:'Synthetic property'},existing,'synthetic-case')})
};
function harness(name,council,commit) {
  const state=freshState(false);state.council=council;
  const flow=flows[name](council),existing=flow.existing||null,next=flow.build(existing);
  state.accounts[council].cases=existing?[structuredClone(existing)]:[];
  const original=structuredClone(state),writes=[],messages=[];
  const c={state,privateLocked:false,storageLoading:false,storageBusy:false,storageConsent:true,authEpoch:7,
    residentReady:()=>true,workspaceStore:{identityScope:'synthetic-a'},account:()=>c.state.accounts[c.state.council],
    toast:message=>messages.push(message),commitJourneyWorkspace:async(candidate,metadata)=>{
      assert.equal(metadata.protectPendingSave,true);assert(isValidState(candidate));assert(validWorkspace(candidate));
      assert(isValidStateTransition(c.state,candidate));writes.push(structuredClone(candidate));
      return commit?commit(candidate):true;
    }};
  const metadata={identityScope:'synthetic-a',councilId:council,sessionEpoch:7,expectedStorageConsent:true,
    storageConsent:true,reopen:false,finish:false,originalCase:structuredClone(existing)};
  return {c,state,original,writes,messages,next,metadata,flow,save:createCasePreparationSaves(()=>c)[name]};
}

test('all ten consolidated save methods keep canonical records, council separation and protected commit contracts',async()=>{
  for(const council of ['newham','southwark'])for(const name of Object.keys(flows)){
    const h=harness(name,council);const result=await h.save(h.next,h.metadata);
    assert.deepEqual(result,h.next,name);assert.equal(h.writes.length,1,name);
    assert.deepEqual(h.writes[0].accounts[council].cases[0],h.next);
    const other=council==='newham'?'southwark':'newham';
    assert.deepEqual(h.writes[0].accounts[other],h.original.accounts[other]);
    assert.deepEqual(h.state,h.original,'Controller must not adopt an unconfirmed workspace itself');
    // Updates use the current original snapshot as well as the same canonical builder.
    h.state.accounts[council].cases=[structuredClone(h.next)];h.metadata.originalCase=structuredClone(h.next);
    const update=h.flow.build(h.next);assert.deepEqual(await h.save(update,h.metadata),update,name+' update');
  }
});

test('each consolidated caller rejects stale context, malformed candidates and injected case changes before storage',async()=>{
  for(const name of Object.keys(flows))for(const council of ['newham','southwark']){
    for(const mutate of [
      h=>{h.metadata.identityScope='synthetic-b';},h=>{h.metadata.councilId=council==='newham'?'southwark':'newham';},
      h=>{h.metadata.sessionEpoch++;},h=>{h.metadata.expectedStorageConsent=false;},h=>{h.c.privateLocked=true;},
      h=>{h.c.storageLoading=true;},h=>{h.c.storageBusy=true;},h=>{h.metadata.originalCase={id:'stale'};},
      h=>{h.next=null;},h=>{h.next.logs.push({date:'2026-12-06',text:'Synthetic unreviewed injection'});}
    ]){
      const h=harness(name,council);mutate(h);assert.equal(await h.save(h.next,h.metadata),false,name);
      assert.equal(h.writes.length,0,name);assert(h.messages.length,name+' explains refusal');
    }
  }
});

test('shared create limit rejects the 501st case and never drops existing data',async()=>{
  for(const name of Object.keys(flows)){
    const h=harness(name,'newham');if(h.metadata.originalCase)continue;
    h.state.accounts.newham.cases=Array.from({length:500},(_,i)=>({...base(),id:'synthetic-'+i}));
    const before=structuredClone(h.state);
    assert.equal(await h.save(h.next,h.metadata),false,name);assert.equal(h.writes.length,0);
    assert.deepEqual(h.state,before);assert.match(h.messages.at(-1),/case limit/);
  }
});

test('failed commits preserve records and late account/session changes suppress previous-resident feedback',async()=>{
  for(const name of Object.keys(flows)){
    const failed=harness(name,'newham',()=>false);
    assert.equal(await failed.save(failed.next,failed.metadata),false);assert.deepEqual(failed.state,failed.original);
    assert.match(failed.messages.at(-1),/could not be confirmed/);
    for(const change of [h=>{h.c.workspaceStore.identityScope='synthetic-b';},h=>{h.c.authEpoch++;},h=>{h.c.state.council='southwark';}]){
      let finish;const h=harness(name,'newham',()=>new Promise(resolve=>{finish=resolve;}));
      const pending=h.save(h.next,h.metadata);assert.equal(typeof finish,'function',name);change(h);finish(false);
      assert.equal(await pending,false);assert.deepEqual(h.messages,[],name+' late error');
    }
  }
});

test('strict existing-only preparation path still requires resident, explicit epoch/consent and original case ID',async()=>{
  for(const mutate of [h=>{h.c.residentReady=()=>false;},h=>{delete h.metadata.sessionEpoch;},
    h=>{delete h.metadata.expectedStorageConsent;},h=>{delete h.metadata.storageConsent;},h=>{h.next.id='other';}]){
    const h=harness('saveCorrespondenceCase','newham');mutate(h);
    const saves=createCasePreparationSaves(()=>h.c);
    assert.equal(await saves.saveCasePreparation(h.next,h.metadata,()=>h.next),false);assert.equal(h.writes.length,0);
  }
});
