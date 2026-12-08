import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState,isValidState} from '../dist/model.js';
import {freshHouseholdProgress,updateHouseholdProgress,householdProgressCase,studentCourseRecheckDate} from '../dist/household-progress.js';
import {createCasePack} from '../dist/case-pack.js';
import {handleWorkspace} from '../worker/workspace.js';
import {handlePaymentReminders,dispatchPaymentReminders} from '../worker/payment-reminders.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
const user='synthetic-course-owner',origin='https://synthetic-course.test';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const after=days=>{const value=new Date(today()+'T12:00:00Z');value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};
const request=(path,method='GET',body)=>new Request(origin+path,{method,headers:{'oai-authenticated-user-id':user,origin,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
async function save(env,workspace){const old=await(await handleWorkspace(request('/api/workspace'),env)).json();return handleWorkspace(request('/api/workspace','PUT',{workspace,storageConsent:true,revision:old.revision,identityScope:old.identityScope}),env);}
const courseCase=(council,course=after(3),check=studentCourseRecheckDate(course,today()))=>householdProgressCase(updateHouseholdProgress(freshHouseholdProgress(council,'discount-maintenance'),{action:'course-recheck',discountKind:'student',courseEndDate:course,checkDate:check,noticeDeadline:after(8)}),null,'synthetic-course-case');
for(const council of ['newham','southwark'])test(`${council}: saved course check reaches only consented case reminder plan and retains separate notice`,async()=>{
 const env=syntheticEnvironment(),pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);env.PUSH_VAPID_PRIVATE_JWK=JSON.stringify(await crypto.subtle.exportKey('jwk',pair.privateKey));env.REMINDERS_SCHEDULE_ACTIVE='true';const state=freshState(false);state.accounts[council].cases.push(courseCase(council));assert(isValidState(state));assert.equal((await save(env,state)).status,200);
 const readback=await(await handleWorkspace(request('/api/workspace'),env)).json();assert.deepEqual(readback.workspace.accounts[council].cases,state.accounts[council].cases);assert.equal(readback.workspace.accounts[council].cases[0].deadline,after(8));
 const oldFetch=globalThis.fetch;let calls=0;globalThis.fetch=async(_url,options)=>{calls++;assert(!options.body,'no course/account/date data in push');return new Response(null,{status:201});};
 try{
  assert.equal((await dispatchPaymentReminders(user,env,origin)).sent,0,'saved check alone does not enrol a device');
  const enroll=async categories=>{const current=await(await handlePaymentReminders(request('/api/payment-reminders'),env)).json();const response=await handlePaymentReminders(request('/api/payment-reminders','PUT',{endpoint:'https://fcm.googleapis.com/fcm/send/synthetic-course',consent:true,revision:current.revision,identityScope:current.identityScope,councils:[council],categories}),env);assert.equal(response.status,200);};
  await enroll(['payments']);assert.equal((await dispatchPaymentReminders(user,env,origin)).sent,0);assert.equal(calls,0);
  await enroll(['cases']);assert.equal((await dispatchPaymentReminders(user,env,origin)).sent,1);assert.equal(calls,1);assert.equal((await dispatchPaymentReminders(user,env,origin)).sent,0,'dedup retains one reminder');
  assert.equal((await dispatchPaymentReminders(user,env,origin,new Date(after(5)+'T12:00:00Z'))).sent,1,'notice date remains a separate reminder');
 }finally{globalThis.fetch=oldFetch;}
});
test('unknown course date creates no automatic end date; invalid enums fail client/server without replacing saved data',async()=>{
 const env=syntheticEnvironment(),state=freshState(false),value=updateHouseholdProgress(freshHouseholdProgress('newham','discount-maintenance'),{action:'course-recheck',discountKind:'student',checkDate:after(5)});state.accounts.newham.cases.push(householdProgressCase(value,null,'unknown-course'));assert.equal((await save(env,state)).status,200);
 assert(!Object.hasOwn(state.accounts.newham.cases[0].householdProgress,'courseEndDate'));
 const invalid=structuredClone(state);invalid.accounts.newham.cases[0].householdProgress.action=['course-recheck'];invalid.accounts.newham.cases[0].householdProgress.discountKind='single';assert.equal(isValidState(invalid),false);assert.equal((await save(env,invalid)).status,400);
 assert.deepEqual((await(await handleWorkspace(request('/api/workspace'),env)).json()).workspace,state);
});
test('case pack exports authoritative course end separately from a resident-edited generic note and actual notice',()=>{
 const item=courseCase('southwark','2027-06-30','2027-06-20');item.notes='Resident edited generic notes; no course date here';
 const pack=createCasePack({councilId:'southwark',item,exportedOn:today()});const text=typeof pack==='string'?pack:pack.text;
 assert.match(text,/Student course end date[^\n]*2027-06-30/);assert.match(text,/Personal check date[^\n]*2027-06-20/);assert.match(text,new RegExp('Deadline copied from notice[^\\n]*'+after(8)));assert.match(text,/Resident edited generic notes/);
});
