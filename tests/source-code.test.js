import test from 'node:test';
import assert from 'node:assert/strict';
import {codeIndex,codeIncludes,stripImports} from './helpers/source-code.js';
test('source matching ignores layout but preserves quoted data and fails missing handler boundaries',()=>{
 const text="const snapshot = init(\n  'Keep spaces here'\n);";
 assert.equal(codeIndex(text,'const snapshot='),0);
 assert(codeIncludes(text,"init('Keep spaces here')"));
 assert(!codeIncludes(text,"init('Keepspaceshere')"));
 assert.throws(()=>codeIndex(text,'function wrongHandler()'),/boundary not found/);
});
test('VM harness import removal accepts multiline named imports without changing handler strings',()=>{
 const source="import {\n one,\n two\n} from './dependency.js';\nfunction handler(){ return 'import never removed'; }";
 assert.equal(stripImports(source),"function handler(){ return 'import never removed'; }");
});
