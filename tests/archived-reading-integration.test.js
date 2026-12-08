import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
function harness(){
 const elements=Object.fromEntries(['title','notes','dateKind'].map(key=>[key,{value:''}])),calls=[];
 const runtime=vm.createContext({state:{council:'newham'},workspaceStore:{identityScope:'synthetic-owner'},privateLocked:false,storageLoading:false,storageBusy:false,pendingWorkspaceWrite:null,view:'overview',writeAccountRoute:route=>calls.push('route:'+route.view),council:()=>({name:'Newham'}),close:()=>calls.push('close'),render:()=>calls.push('render'),snapshot:{openArchive:()=>calls.push('archive')},newCase:()=>calls.push('form'),$:()=>({elements})});
 vm.runInContext(source.slice(codeIndex(source,'function openArchivedReadings('),codeIndex(source,'function newCase()')),runtime);return {runtime,calls,elements};
}
const input={council:'newham',identityScope:'synthetic-owner',accountSuffix:'1234',taxYear:'2026/27',retrievedAt:'2026-12-01T10:00:00.000Z',scheduledDates:['2027-01-01']};
test('archived account review routes to Payments and opens archive',()=>{const h=harness();assert.equal(h.runtime.openArchivedReadings({council:'southwark'}),false);assert.deepEqual(h.calls,[]);assert.equal(h.runtime.openArchivedReadings({council:'newham'}),true);assert.equal(h.runtime.view,'payments');assert.deepEqual(h.calls,['close','route:payments','render','archive']);});
test('archived check prepares an unsaved personal case without claiming a debt or enabling notifications',()=>{const h=harness();assert.equal(h.runtime.planArchivedReadingCheck(input),true);assert.deepEqual(h.calls,['form']);assert.equal(h.elements.title.value,'Check old account •••• 1234 · 2026/27');assert.match(h.elements.notes.value,/2027-01-01/);assert.match(h.elements.notes.value,/do not establish an unpaid balance/);assert.match(h.elements.notes.value,/does not enable notifications/);assert.equal(h.elements.dateKind.value,'check');});
test('archived check rejects stale identities, councils and blocked workspace writes',()=>{for(const overrides of [{identityScope:'other'},{council:'southwark'}]){const h=harness();assert.equal(h.runtime.planArchivedReadingCheck({...input,...overrides}),false);assert.deepEqual(h.calls,[]);}for(const key of ['privateLocked','storageLoading','storageBusy','pendingWorkspaceWrite']){const h=harness();h.runtime[key]=true;assert.equal(h.runtime.planArchivedReadingCheck(input),false);assert.deepEqual(h.calls,[]);}});
