import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createMovingRecord} from '../dist/moving-model.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const context=vm.createContext({today:()=> '2026-12-04'});
vm.runInContext(source.slice(codeIndex(source,'function unreportedMoveOuts('),codeIndex(source,'function overview(')),context);
const make=(from='newham',to='southwark')=>createMovingRecord({id:'99999999-9999-4999-8999-999999999999',fromCouncil:from,toCouncil:to,details:{moveOutDate:'2026-12-01'}});
test('missed move-out warning finds old-council tasks in either direction without inventing a report',()=>{
 for(const pair of [['newham','southwark'],['southwark','newham']]){
  const move=make(...pair),before=structuredClone(move);
  assert.equal(context.unreportedMoveOuts([move]).length,1);assert.deepEqual(move,before);
  move.legs.outgoing.entries.push({kind:'reported'});assert.equal(context.unreportedMoveOuts([move]).length,0);
 }
});
test('future and unknown move dates do not claim a missed report; report due today stays actionable',()=>{
 const move=make();move.details.moveOutDate='2026-12-05';assert.equal(context.unreportedMoveOuts([move]).length,0);
 move.details.moveOutDate='';assert.equal(context.unreportedMoveOuts([move]).length,0);
 move.details.moveOutDate='2026-12-04';assert.equal(context.unreportedMoveOuts([move]).length,1);
 assert.equal(context.unreportedMoveOuts(undefined).length,0);
});
