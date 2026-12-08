import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {COUNCILS} from '../dist/councils.js';
import * as household from '../dist/household.js';
import {escapeHTML} from '../dist/model.js';
const profile={adults:2,tenure:'tenant',referenceReady:false,paperless:'Not requested',household:{version:1,members:['adult','student'],tenure:'tenant',reviewedSignature:household.householdSignature('tenant',['adult','student'])}};
test('Newham student application, private-rent evidence and halls distinction render without determining entitlement',()=>{
 const source=fs.readFileSync(new URL('../dist/household-ui.js',import.meta.url),'utf8').replace(/^import\s[\s\S]*?;\s*/gm,'').replace('export function initHousehold','function initHousehold'),target={innerHTML:''},panel={querySelector:()=>target};const context=vm.createContext({...household,escape:escapeHTML,panel});vm.runInContext(source,context);
 for(const council of ['newham','southwark']){context.result=household.assessHousehold(council,profile,{asOf:'2026-12-04'});context.support=household.councilTaxReductionGuidance(council,'2026-12-04');vm.runInContext('renderResult(panel,result,support,false)',context);if(council==='newham'){assert.match(target.innerHTML,/completed student form and a valid student certificate/);assert.match(target.innerHTML,/student halls/);assert.match(target.innerHTML,/Council_Tax_claim_form_for_students/);assert.match(target.innerHTML,/not a council decision/);assert.match(target.innerHTML,/disputes-appeals\/5/);}else{assert.doesNotMatch(target.innerHTML,/Council_Tax_claim_form_for_students|Newham says|disputes-appeals\/5/);}}
});
test('Newham CTR routes distinguish student/claim/changes/in-payment portal/evidence/appeal/award and keep sensitive data on council site',()=>{
 const support=household.councilTaxReductionGuidance('newham','2026-12-04'),byId=Object.fromEntries(support.sections.map(item=>[item.id,item]));assert.match(byId.student.url,/exemptions\/6$/);assert.match(byId.appeal.url,/disputes-appeals\/5$/);assert.match(byId.appeal.body,/before a Valuation Tribunal/);assert.match(byId.appeal.body,/keep paying/);assert.match(byId.manage.body,/only while a claim is in payment/);assert.match(byId.evidence.body,/no ZIP/);assert.match(byId.evidence.body,/does not collect/);assert.match(byId.award.body,/not treated as a cash refund/);assert.match(byId.scheme.url,/scheme-2026$/);assert.match(support.universalCredit,/before|already/);
 const task=household.prepareHouseholdTask('newham',profile,{purpose:'ctr',reviewed:true,asOf:'2026-12-04'});assert(task.notes.length<=4000);assert.match(task.notes,/not submitted or awarded/);assert.match(task.notes,/scheme-2026/);
});
test('recovery cost disagreement is disclosed in Newham guidance without numeric fee defaults or Southwark rule leakage',()=>{
 const guide=COUNCILS.newham.paymentHelpGuidance;assert.match(guide.warning,/£66.50 and £65.00/);assert.match(guide.warning,/actual notice/);assert.equal(guide.telephone,'020 8430 2000');assert.equal(guide.sections.find(item=>item.id==='summons').defaultPayment,undefined);assert.match(guide.sections.find(item=>item.id==='summons').body,/not a recommendation or an accepted arrangement/);assert.equal(COUNCILS.southwark.paymentHelpGuidance,undefined);
});
test('Newham moving checklist appears only for involved Newham and distinguishes electoral registration and Benefits reports',()=>{
 const source=fs.readFileSync(new URL('../dist/moving-ui.js',import.meta.url),'utf8'),chunk=source.slice(codeIndex(source,'const movingLink='),codeIndex(source,'export function initMoving'));const context=vm.createContext({COUNCILS,escape:escapeHTML});vm.runInContext(chunk+';globalThis.markup=movingGuidanceMarkup;',context);assert.equal(context.markup(['southwark','southwark']),'');const html=context.markup(['newham','newham']);assert.equal((html.match(/<summary>/g)||[]).length,1);assert.match(html,/Registering to vote does not report/);assert.match(html,/report the move separately to Benefits/);assert.match(html,/Solicitor details/);assert.match(html,/do not report a move or notify Benefits/);
});
test('Southwark hub navigation covers the requested main routes without promising implemented specialist features',()=>{
 const guide=COUNCILS.southwark.officialRouteDirectory;for(const id of ['pay','band','moving','help','discounts','students','ctr','ctr-appeal','changes','refund','appeal','notices','messages'])assert(guide.items.some(item=>item.id===id));assert(guide.items.every(item=>item.url.startsWith('https://')&&['app-assisted','manual','navigation-only'].includes(item.coverage)));assert.match(guide.items.find(item=>item.id==='changes').note,/track an unanswered landlord report/);assert.match(guide.items.find(item=>item.id==='changes').note,/does not submit tenancy changes or handle bereavement reports/);assert.match(guide.items.find(item=>item.id==='messages').note,/does not authenticate/);assert.equal(guide.checked,'2026-12-04');
});
