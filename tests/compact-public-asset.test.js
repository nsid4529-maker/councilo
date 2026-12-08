import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {compactPublicAsset} from '../scripts/compact-public-asset.mjs';
const load = code => import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('generated module keeps exports, names, side effects, template whitespace and literal data', async () => {
  const source = `/*! Synthetic licence notice — retain me */
    const events = [];
    events.push('before');
    function namedValue(value) {
      events.push(value);
      return value + ' £';
    }
    const multiline = 'first\\nsecond';
    const raw = String.raw\`first\\nsecond\`;
    const spaced = \` first
        second \`;
    const match = /a  b/.test('a  b');
    const greeting = 'Hello, <resident> & "friend"';
    events.push('after');
    export {events, namedValue, multiline, raw, spaced, match, greeting};
    export default () => namedValue('default');
  `;
  const compact = await compactPublicAsset('synthetic.js', 'text/javascript', source);
  assert(Buffer.byteLength(compact) < Buffer.byteLength(source));
  assert.match(compact, /Synthetic licence notice — retain me/);
  const original = await load(source), packed = await load(compact);
  assert.deepEqual(Object.keys(packed), Object.keys(original));
  assert.equal(packed.namedValue.name, original.namedValue.name);
  assert.equal(packed.default(), original.default());
  assert.equal(packed.namedValue('sample'), original.namedValue('sample'));
  for (const key of ['events','multiline','raw','spaced','match','greeting']) assert.deepEqual(packed[key], original[key], key);
});

test('classic worker scripts retain strict mode, globals, registration effects and named callbacks', async () => {
  const source = `"use strict";
    globalThis.events = [];
    function listener() {
      events.push(this === undefined ? 'strict' : 'sloppy');
    }
    listener();
    globalThis.addEventListener('message', function namedMessage(event) {
      events.push(event.data);
    });
  `;
  function run(code) {
    const callbacks = [], context = vm.createContext({addEventListener: (kind, listener) => callbacks.push({kind, listener})});
    vm.runInContext(code, context);
    callbacks[0].listener({data:'synthetic'});
    return {events:Array.from(context.events),kind:callbacks[0].kind,name:callbacks[0].listener.name};
  }
  const compact = await compactPublicAsset('service-worker.js', 'text/javascript', source);
  assert.deepEqual(run(compact), run(source));
  assert.deepEqual(run(compact).events, ['strict','synthetic']);
});

test('vendor and non-JavaScript assets remain byte-for-byte unchanged, including licences', async () => {
  for (const [name,type] of [['vendor/pdf.worker.mjs','text/javascript'],['vendor/pdf.mjs','text/javascript'],
    ['vendor/pdf.LICENSE','text/plain'],['styles.css','text/css'],['index.html','text/html'],['manifest.webmanifest','application/manifest+json']]) {
    const source = await readFile(new URL('../dist/'+name,import.meta.url),'utf8');
    assert.equal(await compactPublicAsset(name,type,source),source,name);
  }
  assert.equal(await compactPublicAsset('tiny.js','text/javascript','let a=1;'),'let a=1;');
});

test('relative module specifiers and import.meta remain local, malformed JS stops packaging',async()=>{
  const code = `
    import {name} from './child.js';
    export {name};
    export const workerURL = new URL('./vendor/pdf.worker.mjs', import.meta.url).href;
    export const load = () => import('./child.js');
  `;
  const compact = await compactPublicAsset('parent.js','text/javascript',code);
  assert.match(compact,/import\.meta\.url/);assert.match(compact,/\.\/vendor\/pdf\.worker\.mjs/);assert.match(compact,/\.\/child\.js/);
  await assert.rejects(compactPublicAsset('broken.js','text/javascript','export const = broken'),/Transform failed/);
});
