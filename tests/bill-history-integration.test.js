import {installCasePreparationSaves} from './helpers/preparation-saves.js';
import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {freshBillHistory,appendBill,billHistoryCase} from '../dist/bill-history-model.js';
import {validWorkspace} from '../worker/workspace.js';
import {createCasePack} from '../dist/case-pack.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8'),owner='a'.repeat(64);
const record=()=>appendBill({...freshBillHistory('newham'),accountReference:'SYNTHETIC',taxYear:'2026/2027'},{id:'10000000-0000-4000-8000-000000000001',kind:'provisional',issueDate:'2026-12-01',amountPence:120000,reference:'SYNTHETIC-BILL',band:'',replacesId:''});
const candidate=()=>billHistoryCase(record(),null,'synthetic-bill',{checkDate:'2026-12-08'});
const meta={councilId:'newham',identityScope:owner,originalCase:null,storageConsent:true,finish:false};
function harness(save){const calls=[],state=freshState(false),store={identityScope:owner,revision:'r1',async save(candidate){calls.push(candidate);return save?save(candidate):{workspace:structuredClone(candidate),identityScope:owner};}};const runtime=vm.createContext({state,storageConsent:true,privateLocked:false,storageLoading:false,storageBusy:false,pendingWorkspaceWrite:null,storageWarning:'',workspaceStore:store,workspaceFormSignature:()=> 'synthetic-form',structuredClone,isValidState,isValidStateTransition,billHistoryCase,toast(){},render(){},$:()=>({disabled:false})});installCasePreparationSaves(runtime);
 vm.runInContext('const account=()=>state.accounts[state.council];'+source.slice(codeIndex(source,'async function saveBillHistory('),codeIndex(source,'async function saveRefundJourney(')),runtime);vm.runInContext(source.slice(codeIndex(source,'async function commitJourneyWorkspace('),codeIndex(source,'async function saveMovingJourney(')),runtime);return{runtime,store,calls};}
test('bill history persists existing workspace schema and selected case export includes the recorded printed totals',async()=>{const h=harness(),item=candidate();assert(await h.runtime.saveBillHistory(item,meta));assert(isValidState(h.runtime.state));assert(validWorkspace(h.runtime.state));const pack=createCasePack({councilId:'newham',item,exportedOn:'2026-12-04'});assert(pack.includes(item.notes));assert.equal(h.runtime.state.accounts.southwark.cases.length,0);});
test('bill-history save rejects stale scopes and unrelated case mutations',async()=>{for(const metadata of [{...meta,identityScope:'other'},{...meta,councilId:'southwark'},{...meta,finish:undefined}]){const h=harness();assert.equal(await h.runtime.saveBillHistory(candidate(),metadata),false);assert.equal(h.calls.length,0);}const h=harness(),item=candidate();item.logs=[{date:'2026-12-04',text:'Unreviewed injected log'}];assert.equal(await h.runtime.saveBillHistory(item,meta),false);assert.equal(h.calls.length,0);});
test('interrupted bill-history save leaves original state and exact recoverable candidate',async()=>{const h=harness(async()=>{throw new Error('Synthetic interrupted save');}),before=structuredClone(h.runtime.state);assert.equal(await h.runtime.saveBillHistory(candidate(),meta),false);assert.deepEqual(h.runtime.state,before);assert.equal(h.runtime.pendingWorkspaceWrite.workspace.accounts.newham.cases[0].id,'synthetic-bill');});
