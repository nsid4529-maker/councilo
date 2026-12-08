import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState} from '../dist/model.js';
import {planLegacyImport,createLegacyMigration} from '../dist/legacy-migration.js';

const id='10000000-0000-4000-8000-000000000001';
const ledger=()=>({version:1,id,label:'Synthetic resident ledger',taxYear:'2026/27',sourceKind:'copied-bill',sourceLabel:'Synthetic bill amount copied by resident',sourceDate:'2026-12-01',totalPence:10000,agreementConfirmed:true,members:[{alias:'A',sharePence:5000},{alias:'B',sharePence:5000}],entries:[{id:'20000000-0000-4000-8000-000000000002',kind:'contribution',alias:'B',date:'2026-12-02',amountPence:1000,reversesId:''}]});
const state=()=>{const s=freshState(false);s.accounts.newham.ledgers=[ledger()];return s;};

test('legacy ledger imports preserve contributions, skip exact duplicates and block ID collisions',()=>{
 const source=state(),raw=JSON.stringify(source),plan=planLegacyImport(freshState(false),source);
 assert.deepEqual(plan.workspace.accounts.newham.ledgers,source.accounts.newham.ledgers);assert.equal(plan.changes[0].ledgersAdded,1);assert.equal(plan.changes[1].ledgersAdded,0);assert.equal(JSON.stringify(source),raw);
 const repeat=planLegacyImport(plan.workspace,source);assert.equal(repeat.changes[0].ledgersAdded,0);assert.equal(repeat.changes[0].duplicates,1);assert.deepEqual(repeat.workspace,plan.workspace);
 for(const edit of [l=>l.label='Different agreement',l=>l.entries[0].amountPence=2000,l=>l.entries=[]]){const other=structuredClone(source);edit(other.accounts.newham.ledgers[0]);const conflict=planLegacyImport(source,other);assert.equal(conflict.workspace,null);assert(conflict.conflicts.some(item=>item.kind==='ledgers'));}
 const otherCouncil=freshState(false);otherCouncil.accounts.southwark.ledgers=[ledger()];const rebound=planLegacyImport(source,otherCouncil);assert.equal(rebound.workspace,null);assert(rebound.conflicts.some(item=>item.kind==='ledgers'));
 const old=planLegacyImport(freshState(false),freshState(false));assert(!Object.hasOwn(old.workspace.accounts.newham,'ledgers'));
});

test('ledger-only destinations count as existing data when older household details conflict',()=>{
 const current=state(),legacy=freshState(false);legacy.accounts.newham.profile.tenure='tenant';legacy.accounts.newham.cases=[{id:'synthetic-case',type:'query',title:'Synthetic query',status:'Draft',due:'',urgent:false,notes:'',logs:[]}];
 const plan=planLegacyImport(current,legacy);assert.equal(plan.workspace,null);assert(plan.conflicts.some(item=>item.kind==='household'));
});

test('legacy review cannot drop or replace saved ledgers, including through ordinary workspace save',async()=>{
 for(const changed of ['missing','different']){
  const server=state(),current=changed==='missing'?freshState(false):state();if(changed==='different')current.accounts.newham.ledgers[0].label='Unsaved replacement';
  let saves=0;const raw=JSON.stringify(freshState(false)),store={ready:true,identityScope:'synthetic-scope',revision:'synthetic-revision',async load(){return{workspace:server,identityScope:this.identityScope,revision:this.revision};},async save(){saves++;throw new Error('Must not write');}};
  const controller=createLegacyMigration({workspaceStore:store,getWorkspace:()=>current,getStorage:()=>({getItem:()=>raw})});
  const review=await controller.read({ownershipConfirmed:true});assert(review.conflicts.some(item=>item.kind==='history-target'));
  await assert.rejects(controller.commit({storageConsent:true,recipientConfirmed:true}),{code:'CONFLICT'});assert.equal(saves,0);
 }
});

test('explicit legacy import keeps resident contribution history and source bytes unchanged',async()=>{
 const source=state(),raw=JSON.stringify(source),initial=freshState(false);let saved=null,adopted=null,pending=null,reads=0;
 const store={ready:true,identityScope:'synthetic-scope',revision:'synthetic-revision',async load(){return{workspace:null,identityScope:this.identityScope,revision:this.revision};},async save(workspace){assert.deepEqual(pending.workspace,workspace);assert.equal(pending.identityScope,this.identityScope);saved=structuredClone(workspace);return{workspace:structuredClone(workspace),identityScope:this.identityScope,revision:'saved',storageConsent:true};}};
 const controller=createLegacyMigration({workspaceStore:store,getWorkspace:()=>initial,getStorage:()=>({getItem:()=>{reads++;return raw;}}),onImported:workspace=>adopted=workspace,onImportPending:value=>pending=value});
 assert.equal(reads,0);const review=await controller.read({ownershipConfirmed:true});assert.equal(review.changes[0].ledgersAdded,1);assert.equal(review.historyMoves.length,0);
 assert.equal((await controller.commit({storageConsent:true,recipientConfirmed:true})).imported,true);assert.deepEqual(saved,source);assert.deepEqual(adopted,source);assert.equal(controller.original(),raw);
});
