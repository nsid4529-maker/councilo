import test from 'node:test';
import assert from 'node:assert/strict';
import {fieldValue} from '../extension/policy.js';
const field=label=>({visible:true,disabled:false,readOnly:false,type:'text',label,value:''});
const facts={accountReference:'SYNTHETIC-REF',fullName:'Synthetic Person'};
const value=(label,direction,{council='newham',planned='accountReference',...other}={})=>fieldValue(council,field(label),facts,planned,{task:'moving',direction,...other});

test('cross-borough moving references only fill their own explicitly labelled address side',()=>{
 for(const council of ['newham','southwark']){
  for(const label of ['Old council tax account number','Previous account reference','Council tax reference for the address you are leaving']){assert.equal(value(label,'out',{council}).kind,'fill');assert.equal(value(label,'in',{council}).kind,'unsupported');}
  for(const label of ['New council tax account number','Incoming account reference','Council tax reference for the address you are moving to']){assert.equal(value(label,'in',{council}).kind,'fill');assert.equal(value(label,'out',{council}).kind,'unsupported');}
 }
});

test('generic explicit council-tax reference is usable cross-borough but ambiguous within-borough fields stay manual',()=>{
 for(const council of ['newham','southwark'])for(const label of ['Council tax account number','Council Tax Reference','Council-tax account reference (required)']){
  for(const direction of ['in','out'])assert.equal(value(label,direction,{council}).kind,'fill');
  assert.equal(value(label,'within',{council}).kind,'unsupported');
 }
 assert.equal(value('Previous council tax account number','within').kind,'fill');
 assert.equal(value('New council tax account number','within').kind,'unsupported');
 for(const direction of ['in','out','within'])assert.equal(value('Account reference',direction).kind,'unsupported');
});

test('AI cannot map moving references to opposite, mixed, unrelated or sensitive questions',()=>{
 for(const direction of ['in','out','within'])for(const label of ['Old or new council tax account number','Previous/new account reference','Full name','Previous address','Date you moved','Payment reference','Council tax payment reference','Council tax case reference','Council tax report reference','Council tax acknowledgement reference','Council tax acknowledgment reference','Council tax confirmation number','Council tax request reference','Council tax notice reference','Council tax bill reference','Bank account number','Landlord account reference'])assert.equal(value(label,direction).kind,'unsupported',`${direction}: ${label}`);
 for(const direction of ['in','out','within'])assert.equal(value('Old council tax account number',direction,{planned:'fullName'}).kind,'unsupported');
 assert.equal(value('Council tax account number',undefined).kind,'unsupported');
});

test('deterministic Southwark reference mapping respects the same direction guard and never overwrites differences',()=>{
 assert.equal(value('Council tax account number','within',{council:'southwark',planned:undefined}).kind,'unsupported');
 for(const direction of ['in','out'])assert.equal(value('Council tax account number',direction,{council:'southwark',planned:undefined}).kind,'fill');
 const context={task:'moving',direction:'out'},prompt=field('Old council tax account reference');
 assert.equal(fieldValue('newham',{...prompt,value:'OTHER'},facts,'accountReference',context).kind,'conflict');
 assert.equal(fieldValue('newham',prompt,{accountReference:''},'accountReference',context).kind,'missing');
});

test('moving reference guard covers manual and linked jobs without changing non-moving account lookup',()=>{
 for(const context of [{direction:'within'},{task:'moving',direction:'within',moveContext:{}}])assert.equal(fieldValue('southwark',field('Council tax account number'),facts,undefined,context).kind,'unsupported');
 assert.equal(fieldValue('southwark',field('Council tax account number'),facts,undefined,{task:'billing'}).kind,'fill');
 assert.equal(fieldValue('southwark',field('Council tax account number'),facts,undefined,{}).kind,'fill');
});
