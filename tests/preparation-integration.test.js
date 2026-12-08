import {installCasePreparationSaves} from './helpers/preparation-saves.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {codeIndex} from './helpers/source-code.js';
import {freshState,isValidState} from '../dist/model.js';
import {isBereavementRequest,prepareBereavementRequest,bereavementRequestCase} from '../dist/bereavement-request.js';
import {freshOverlapBills,overlapBillsQuery,overlapBillsCase} from '../dist/overlap-bills.js';
import {freshArrangementComparison,arrangementComparisonDraft,arrangementComparisonCase,arrangementComparisonSourcesMatch,arrangementToday} from '../dist/arrangement-comparison.js';
import {handleWorkspace,validWorkspace} from '../worker/workspace.js';
import {syntheticEnvironment} from './helpers/synthetic-bucket.js';
import {createCasePack} from '../dist/case-pack.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const part=(a,b)=>source.slice(codeIndex(source,a),codeIndex(source,b));
const item=()=>({id:'synthetic-case',title:'Synthetic notice',type:'summons',status:'Awaiting council',urgent:true,due:'2026-12-10',
  deadline:'2026-12-10',notes:'Original notes',logs:[{date:'2026-12-01',text:'Original synthetic contact'}]});
function overlap(){const value=freshOverlapBills('newham');value.bills=[
 {councilId:'newham',address:'Old synthetic home',accountReference:'SYN-OLD',taxYear:'2026/2027',periodFrom:'2026-11-01',periodTo:'2026-12-03',sourceLabel:'Old bill',reviewed:true},
 {councilId:'southwark',address:'New synthetic home',accountReference:'SYN-NEW',taxYear:'2026/2027',periodFrom:'2026-12-01',periodTo:'2027-03-31',sourceLabel:'New bill',reviewed:true}];
 value.dates.moveOutDate='2026-12-01';value.draft=overlapBillsQuery(value,'newham');value.reviewed=true;return value;}
const arrangement=()=>({...freshArrangementComparison('newham'),accountReference:'SYN-ACCOUNT',taxYear:'2026/2027',arrangementReference:'SYN-TERMS',
 obligations:[{id:'11111111-1111-4111-8111-111111111111',dueDate:'2026-12-01',amountPence:10000}]});
function harness({day, commit}={}){
 const state=freshState(false);state.accounts.newham.cases=[item()];let writes=0;const messages=[];
 const c=vm.createContext({state,residentReady:()=>true,privateLocked:false,storageLoading:false,storageBusy:false,storageConsent:true,
  toast:message=>messages.push(message),authEpoch:1,workspaceStore:{identityScope:'synthetic-a'},account:()=>state.accounts[state.council],structuredClone,
  bereavementRequestCase,overlapBillsCase,arrangementComparisonCase,arrangementComparisonSourcesMatch,
  commitJourneyWorkspace:async(next)=>{assert.equal(isValidState(next),true);writes++;if(commit)return commit(next);Object.assign(state,next);return true;}});
 installCasePreparationSaves(c, day ? {arrangementDay:day} : {});
 vm.runInContext(part('async function saveCasePreparation(','async function saveOmbudsmanPreparation('),c);
 return {c,state,messages,writes:()=>writes,meta:{identityScope:'synthetic-a',councilId:'newham',sessionEpoch:1,storageConsent:true,
  expectedStorageConsent:true,originalCase:structuredClone(item()),originalPayments:[],preparedOn:arrangementToday()}};
}
test('three preparations preserve original case and expose unsent records in private export',async()=>{
 for(const kind of ['bereavement','overlap','arrangement']){
  const h=harness(),prior=structuredClone(item());let saved;
  if(kind==='bereavement')saved=await h.c.saveBereavementRequest(bereavementRequestCase(prepareBereavementRequest(prior,'newham',{mentionBereavement:true}),prior),h.meta);
  if(kind==='overlap')saved=await h.c.saveOverlapBills(overlapBillsCase(overlap(),prior),h.meta);
  if(kind==='arrangement'){const value=arrangement();saved=await h.c.saveArrangementComparison(value,arrangementComparisonDraft(value),h.meta);}
  assert(saved);assert.equal(h.writes(),1);for(const field of ['id','title','type','status','urgent','due','deadline','notes'])assert.equal(saved[field],prior[field]);
  assert.deepEqual(structuredClone(saved.logs.slice(0,prior.logs.length)),prior.logs);
  const text=createCasePack({councilId:'newham',item:saved,exportedOn:'2026-12-05'});
  assert.match(text,/2026-12-10/);assert.match(text,/Original synthetic contact/);
  assert.match(text,kind==='bereavement'?/UNSENT SUPPORT REQUEST/:kind==='overlap'?/TWO-HOME BILL COMPARISON/:/Arrangement comparison prepared — not sent/);
 }
});
test('shared save boundary rejects tampering and stale owner, epoch, council, case and consent for all preparation callers',async()=>{
 for(const change of [h=>h.meta.identityScope='other',h=>h.meta.councilId='southwark',h=>h.meta.sessionEpoch=2,
  h=>h.meta.originalCase.notes='stale',h=>h.c.privateLocked=true,h=>h.c.storageBusy=true,h=>h.c.storageConsent=false]){
  const h=harness();change(h);const next=bereavementRequestCase(prepareBereavementRequest(item(),'newham'),item());
  assert.equal(await h.c.saveBereavementRequest(next,h.meta),false);assert.equal(h.writes(),0);
 }
 const h=harness(),next=overlapBillsCase(overlap(),item());next.deadline='2027-01-01';
 assert.equal(await h.c.saveOverlapBills(next,h.meta),false);assert.equal(h.writes(),0);
 const value=arrangement();h.meta.originalPayments=[{id:'changed'}];
 assert.equal(await h.c.saveArrangementComparison(value,arrangementComparisonDraft(value),h.meta),false);
});
test('encrypted preparation boundaries reject other residents and malformed fields while legacy cases still load',async()=>{
 const env=syntheticEnvironment();
 const call=async(user,method='GET',body)=>{const response=await handleWorkspace(new Request('https://borough.test/api/workspace',{
  method,headers:{origin:'https://borough.test','content-type':'application/json','oai-authenticated-user-id':user},...(body?{body:JSON.stringify(body)}:{})}),env);
  return{status:response.status,...await response.json()};};
 const state=freshState(false);state.accounts.newham.cases=[item()];assert(isValidState(state));
 state.accounts.newham.cases[0]=overlapBillsCase(overlap(),bereavementRequestCase(prepareBereavementRequest(item(),'newham'),item()));
 assert(validWorkspace(state));const loaded=await call('synthetic-a');
 const body={workspace:state,identityScope:loaded.identityScope,revision:loaded.revision,storageConsent:true};
 assert.equal((await call('synthetic-b','PUT',body)).code,'IDENTITY_CHANGED');
 assert.equal((await call('synthetic-a','PUT',body)).status,200);
 assert.deepEqual((await call('synthetic-a')).workspace,state);assert.notDeepEqual((await call('synthetic-b')).workspace,state);
 for(const change of [v=>v.bereavementRequest.extra='no',v=>v.overlapBills.bills[0].periodFrom='2026-02-30',
  v=>v.overlapBills.bills.forEach(b=>b.councilId='southwark')]){
  const invalid=structuredClone(state);change(invalid.accounts.newham.cases[0]);assert.equal(isValidState(invalid),false);assert.equal(validWorkspace(invalid),false);
 }
 for(const stored of env.VAULT_BUCKET.objects.values())assert(!stored.value.includes('Synthetic notice'));
});
test('source getter includes only chosen allowed moving details, never benefit reports or unrelated private profile data',async()=>{
 const h=harness();h.state.moves=[{id:'move',fromCouncil:'newham',toCouncil:'southwark',details:{oldAddress:'Old synthetic',fullName:'PRIVATE-NAME'},
  benefits:{secret:'PRIVATE-BENEFITS'}}];
 const result=await h.c.getOverlapSources({councilId:'newham',identityScope:'synthetic-a'});
 assert.equal(result.moves[0].details.oldAddress,'Old synthetic');assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
 await assert.rejects(h.c.getOverlapSources({councilId:'southwark',identityScope:'synthetic-a'}));
 await assert.rejects(h.c.getOverlapSources({councilId:'newham',identityScope:'synthetic-b'}));
});

test('save controller retains reviewed comparison day across midnight and rejects invalid or future dates without writing', async()=>{
 const h=harness({day:()=> '2026-12-06'}),value=arrangement();
 h.meta.preparedOn='2026-12-05';
 const draft=arrangementComparisonDraft(value,h.meta.preparedOn);
 const expected=arrangementComparisonCase(item(),value,draft,h.meta.preparedOn);
 assert.deepEqual(await h.c.saveArrangementComparison(value,draft,h.meta),expected);
 assert.equal(h.writes(),1);assert.equal(h.state.accounts.newham.cases[0].logs.at(-1).date,'2026-12-05');
 for(const day of [undefined,'','2026-02-30','2026-12-07','2026-12-05T12:00:00Z']){
  const failed=harness({day:()=> '2026-12-06'});failed.meta.preparedOn=day;
  assert.equal(await failed.c.saveArrangementComparison(value,draft,failed.meta),false);
  assert.equal(failed.writes(),0);assert.match(failed.messages.at(-1),/comparison date/);
 }
});
test('preparation rejection explains stale cases, changed saving choices, full history and interrupted saving', async()=>{
 const build=()=>bereavementRequestCase(prepareBereavementRequest(item(),'newham'),item());
 const stale=harness();stale.meta.originalCase.notes='Changed';
 assert.equal(await stale.c.saveBereavementRequest(build(),stale.meta),false);
 assert.match(stale.messages.at(-1),/case changed/);assert.equal(stale.writes(),0);
 const consent=harness();consent.c.storageConsent=false;
 assert.equal(await consent.c.saveBereavementRequest(build(),consent.meta),false);
 assert.match(consent.messages.at(-1),/saving choice changed/);assert.equal(consent.writes(),0);
 const full=harness(),value=arrangement();full.meta.originalCase.logs=Array.from({length:200},()=>({date:'2026-12-01',text:'Existing synthetic entry'}));
 full.state.accounts.newham.cases[0]=structuredClone(full.meta.originalCase);
 assert.equal(await full.c.saveArrangementComparison(value,arrangementComparisonDraft(value),full.meta),false);
 assert.match(full.messages.at(-1),/history is full/);assert.equal(full.writes(),0);
 const failed=harness({commit:()=>false});failed.c.storageWarning='Connection interrupted. Keep your draft and retry.';
 assert.equal(await failed.c.saveBereavementRequest(build(),failed.meta),false);
 assert.match(failed.messages.at(-1),/Connection interrupted/);
});
test('late failed preparation saves do not show an old resident’s error in a new account', async()=>{
 let finish;const h=harness({commit:()=>new Promise(resolve=>{finish=resolve;})});
 const next=bereavementRequestCase(prepareBereavementRequest(item(),'newham'),item());
 const pending=h.c.saveBereavementRequest(next,h.meta);
 h.c.workspaceStore.identityScope='synthetic-b';finish(false);
 assert.equal(await pending,false);assert.deepEqual(h.messages,[]);
});
