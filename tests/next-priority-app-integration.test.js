import {installCasePreparationSaves} from './helpers/preparation-saves.js';
import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {deflateSync} from 'node:zlib';
import {freshState,isValidState,isValidStateTransition} from '../dist/model.js';
import {freshRegistrationProgress,appendRegistrationEvent,registrationProgressCase,registrationProgressCanFinish} from '../dist/registration-progress.js';
import {freshAffordability,affordabilityDraft,affordabilityFromCase,affordabilityCase,affordabilityAdviceCase,freshAffordabilityAdvice,appendAffordabilityAdviceEvent} from '../dist/affordability-model.js';
import {validDocumentInput} from '../dist/documents-model.js';
import {createCasePack} from '../dist/case-pack.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8'),owner='a'.repeat(64),other='b'.repeat(64),id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const slice=(a,b)=>source.slice(codeIndex(source,a),codeIndex(source,b));
function harness({save,fetcher}={}){
 const calls=[],state=freshState(false),store={identityScope:owner,revision:'r1',reset(){this.identityScope=null;},async save(candidate){calls.push(structuredClone(candidate));return save?save(candidate):{workspace:structuredClone(candidate),identityScope:this.identityScope};}};
 const runtime=vm.createContext({state,storageConsent:true,privateLocked:false,storageLoading:false,storageBusy:false,pendingWorkspaceWrite:null,storageWarning:'',workspaceStore:store,workspaceFormSignature:()=> 'reviewed-form',structuredClone,isValidState,isValidStateTransition,registrationProgressCase,registrationProgressCanFinish,affordabilityFromCase,affordabilityCase,affordabilityAdviceCase,validDocumentInput,fetch:fetcher,toast(){},render(){},$:()=>({disabled:false})});
 installCasePreparationSaves(runtime);
 vm.runInContext('const account=()=>state.accounts[state.council];'+slice('async function saveAffordability(','async function saveHouseholdProgress(')+slice('async function commitJourneyWorkspace(','async function saveMovingJourney(')+slice('async function getCorrespondenceDocuments(','async function getSavedMovingReference('),runtime);return {runtime,store,calls};
}
const registration=()=>registrationProgressCase({...freshRegistrationProgress('newham'),address:'Synthetic property',checkDate:'2026-12-12'},null,'synthetic-registration');
const offer=()=>{const value={...freshAffordability('newham'),accountReference:'SYNTHETIC',deadline:'2026-12-12'};return affordabilityCase(value,affordabilityDraft(value,'Newham'),null,'synthetic-adviser');};
const meta=item=>({identityScope:owner,councilId:'newham',storageConsent:true,originalCase:item});
const review=(patch={})=>({id:id(1),kind:'budget-reviewed',date:'2026-12-04',accountReference:'SYNTHETIC',organisation:'Synthetic adviser',reference:'REVIEW',note:'Administrative summary only',outcome:'more-work',proposalPence:null,proposalFrequency:'unknown',documentIds:[],relatedReviewId:'',...patch});
test('registration callback atomically persists provenance, requires received reference, and retains interrupted candidate',async()=>{
 const h=harness(),first=registration();assert(await h.runtime.saveRegistrationProgress(first,meta(null)));assert(isValidState(h.runtime.state));
 let progress=appendRegistrationEvent({...first.registrationProgress,checkDate:''},{id:id(2),kind:'registered',date:'2026-12-01',reference:'REPORT',note:''},'2026-12-04');let next=registrationProgressCase(progress,first,first.id);assert(await h.runtime.saveRegistrationProgress(next,meta(first)));assert.equal(h.runtime.state.accounts.newham.profile.referenceReady,false);assert.equal(h.runtime.state.accounts.newham.profile.registrationStatus,'waiting-for-bill');
 const prior=next;progress=appendRegistrationEvent(progress,{id:id(3),kind:'reference-received',date:'2026-12-04',reference:'SYNTHETIC',note:''},'2026-12-04');next=registrationProgressCase(progress,prior,prior.id);assert(await h.runtime.saveRegistrationProgress(next,meta(prior)));assert.equal(h.runtime.state.accounts.newham.profile.referenceReady,true);assert.equal(next.status,'Done');assert.match(createCasePack({councilId:'newham',item:next,exportedOn:'2026-12-04'}),/REPORT/);
 const failed=harness({save:async()=>{throw new Error('Interrupted');}});assert.equal(await failed.runtime.saveRegistrationProgress(first,meta(null)),false);assert.equal(failed.runtime.state.accounts.newham.cases.length,0);assert.equal(failed.runtime.pendingWorkspaceWrite.workspace.accounts.newham.cases[0].id,first.id);
});
test('registration and adviser callbacks reject stale council, scope, original and unreviewed mutations',async()=>{
 for(const m of [{...meta(null),identityScope:other},{...meta(null),councilId:'southwark'},{...meta(null),originalCase:{id:'changed'}}]){const h=harness();assert.equal(await h.runtime.saveRegistrationProgress(registration(),m),false);assert.equal(h.calls.length,0);}
 const h=harness(),base=offer();h.runtime.state.accounts.newham.cases.push(base);const advice=appendAffordabilityAdviceEvent(freshAffordabilityAdvice(),review(),'SYNTHETIC','2026-12-04'),next=affordabilityAdviceCase(advice,base);const tampered=structuredClone(next);tampered.deadline='';assert.equal(await h.runtime.saveAffordability(tampered,{...meta(base),adviserAdvice:true}),false);assert.equal(h.calls.length,0);assert(await h.runtime.saveAffordability(next,{...meta(base),adviserAdvice:true}));assert.equal(h.runtime.state.accounts.newham.cases[0].deadline,base.deadline);assert.equal(h.runtime.state.accounts.newham.cases[0].issue.draft,base.issue.draft);assert.match(createCasePack({councilId:'newham',item:next,exportedOn:'2026-12-04'}),/ADVISER PREPARATION/);
});
test('late registration success cannot adopt another identity or lose the pending candidate',async()=>{
 let release,started;const begun=new Promise(resolve=>started=resolve),h=harness({save:c=>{started();return new Promise(resolve=>release=()=>resolve({workspace:c,identityScope:owner}));}}),item=registration(),saving=h.runtime.saveRegistrationProgress(item,meta(null));await begun;const b=freshState(false);b.council='southwark';h.runtime.state=b;h.store.identityScope=other;release();assert.equal(await saving,false);assert.strictEqual(h.runtime.state,b);
});
function png(){const chunk=(type,data)=>{const b=Buffer.alloc(data.length+12);b.writeUInt32BE(data.length);b.write(type,4);data.copy(b,8);let crc=0xffffffff;for(const byte of b.subarray(4,-4)){crc^=byte;for(let i=0;i<8;i++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;}b.writeUInt32BE((crc^0xffffffff)>>>0,b.length-4);return b;};const h=Buffer.alloc(13);h.writeUInt32BE(1);h.writeUInt32BE(1,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.from([0,0,0,0,255]))),chunk('IEND',Buffer.alloc(0))]).toString('base64');}
const document=()=>({id:id(20),council:'newham',caseId:'synthetic-adviser',sourceKind:'image',redactionConfirmed:true,metadata:{documentType:'confirmation',accountReference:'SYNTHETIC',taxYear:'2026/2027',noticeDate:'2026-12-04',deadline:'',hearingDate:'',totalPence:null},pages:[{png:png(),width:1,height:1,reviewed:true}],reviewedAt:'2026-12-04T12:00:00.000Z',createdAt:'2026-12-04T12:00:00.000Z'});
const json=v=>new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'}});
test('actual adviser copy is read-only, strict same-case/account and identity checked after each request',async()=>{
 for(const mode of ['ok','foreign-case','wrong-account','foreign-user','pending','invalid-png','late-identity']){
  const doc=document();let reads=0;const h=harness({fetcher:async(url,options)=>{assert.equal(options.method,undefined);reads++;if(url==='/api/documents')return json({identityScope:owner,documents:[{...doc,status:'ready'}]});const record=structuredClone(doc);if(mode==='foreign-case')record.caseId='another';if(mode==='wrong-account')record.metadata.accountReference='OTHER';if(mode==='invalid-png')record.pages[0].png='not-png';if(mode==='late-identity')h.store.identityScope=other;return json({identityScope:mode==='foreign-user'?other:owner,pending:mode==='pending',record});}});h.runtime.state.accounts.newham.cases.push(offer());const input={documentId:doc.id,councilId:'newham',identityScope:owner,caseId:doc.caseId};if(mode==='ok'){const value=await h.runtime.getAdviserDocument(input);assert.equal(value.document.pages[0].png,doc.pages[0].png);}else await assert.rejects(h.runtime.getAdviserDocument(input));assert.equal(reads,2);assert.equal(h.calls.length,0);
 }
});
