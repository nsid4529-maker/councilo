import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {codeIndex} from './helpers/source-code.js';
import {createCasePack} from '../dist/case-pack.js';
import {noticeFactFromDocument} from '../dist/notice-facts.js';
import {receiptDocument} from './helpers/payment-receipt-fixtures.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const part=(a,b)=>source.slice(codeIndex(source,a),codeIndex(source,b));
test('all six case actions resolve the current council case and ignore stale identifiers',()=>{
 const item={id:'synthetic',logs:[]},opened=[];
 const controllers=Object.fromEntries(['caseProofFlow','bereavementFlow','overlapBillsFlow','arrangementFlow','supportOverpaymentFlow','discountRemovalFlow'].map(name=>
  [name,{open:item=>opened.push({name,item})}]));
 const c=vm.createContext({account:()=>({cases:[item]}),el:{dataset:{id:'synthetic'}},...controllers});
 vm.runInContext('globalThis.actions=({'+part("    'case-proof':", "    'ombudsman-timing':")+'});',c);
 for(const action of ['case-proof','bereavement-request','overlap-bills','arrangement-comparison','support-overpayment','discount-removal'])c.actions[action]();
 assert.equal(opened.length,6);assert(opened.every(x=>x.item===item));c.el.dataset.id='deleted';
 for(const action of Object.values(c.actions))action();assert.equal(opened.length,6);
 assert(!part('function openCase(', 'function addCase(').includes("btn('case-proof'"),'No new proof action may discard an edited generic case form');
 assert(part('function openCasePack(', 'function downloadCasePack(').includes("btn('case-proof'"));
});
test('actual initializers share current-case access guards and expose no other residents or locked payments',()=>{
 const configs={},item={id:'synthetic'},payments=[{id:'synthetic-payment'}];
 const c=vm.createContext({residentReady:()=>true,privateLocked:false,storageLoading:false,storageBusy:false,storageConsent:true,
  account:()=>({cases:[item],payments}),workspaceStore:{identityScope:'synthetic-a',reset(){}},authEpoch:1,structuredClone,
  modal(){},council(){},toast(){},saveBereavementRequest(){},saveOverlapBills(){},saveArrangementComparison(){},getOverlapSources(){},getPreparationDetails(){},
  documentArchive:{open(){}},...Object.fromEntries(['MessageCheck','BillRequest','PreviousOccupier','BereavementRequest','OverlapBills','ArrangementComparison','SupportOverpayment','DiscountRemoval','CaseProof'].map(name=>
    ['init'+name,config=>{configs[name]=config;return {};}]))});
 vm.runInContext(part('const currentPreparationCase =','ombudsmanFlow = initOmbudsmanPreparation('),c);
 assert.equal(configs.MessageCheck.getCurrentCase,undefined);
 for(const [name,config] of Object.entries(configs))if(name!=='MessageCheck')assert.equal(config.getCurrentCase('synthetic'),item);
 c.privateLocked=true;for(const [name,config] of Object.entries(configs))if(name!=='MessageCheck')assert.equal(config.getCurrentCase('synthetic'),null);
 assert.deepEqual(Array.from(configs.ArrangementComparison.getPayments()),[]);
 assert.deepEqual(Array.from(configs.CaseProof.getPayments()),[]);
});
test('private pack includes exact original notice facts without confusing signed amounts with current debt',()=>{
 const doc={...receiptDocument(),reviewedAt:'2026-12-05T10:00:00.000Z'};
 doc.metadata.documentType='final-notice';doc.metadata.totalPence=-1200;doc.metadata.deadline='2026-12-10';
 const item={id:'synthetic',title:'Synthetic',notes:'',logs:[],noticeFacts:[noticeFactFromDocument(doc)]};
 const text=createCasePack({councilId:'newham',item,exportedOn:'2026-12-05'});
 assert.match(text,/Printed notice amount: -£12.00/);assert.match(text,/not a current balance/);assert.match(text,/2026-12-10/);
 assert.throws(()=>createCasePack({councilId:'southwark',item,exportedOn:'2026-12-05'}));
});
