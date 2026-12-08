import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extensionOriginFiles} from '../scripts/generate-extension-origin.mjs';
import {APP_ORIGIN} from '../extension/policy.js';
const manifest=JSON.parse(await readFile(new URL('../extension/manifest.json',import.meta.url),'utf8'));
const bridge=await readFile(new URL('../extension/bridge.js',import.meta.url),'utf8');

test('extension origin copies match the single policy constant',()=>{
 const generated=extensionOriginFiles(APP_ORIGIN,manifest,bridge);
 assert.deepEqual(generated.manifest,manifest);assert.equal(generated.bridge,bridge);
});
test('changing the app origin regenerates only app access and preserves council restrictions',()=>{
 const origin='https://synthetic-borough.test';
 const generated=extensionOriginFiles(origin,manifest,bridge);
 assert(generated.bridge.includes(`const origin = '${origin}';`));
 assert.deepEqual(generated.manifest.content_scripts[0].matches,[origin+'/*']);
 const before=structuredClone(manifest),after=structuredClone(generated.manifest);
 before.host_permissions.shift();after.host_permissions.shift();before.content_scripts.shift();after.content_scripts.shift();
 assert.deepEqual(after,before);
 assert.equal(generated.bridge.replace(origin,APP_ORIGIN),bridge);
});
test('invalid or ambiguous origins fail without broadening extension permissions',()=>{
 for(const origin of ['http://borough.test','https://borough.test/','https://user:password@borough.test','https://borough.test/path','https://borough.test?x=1','https://borough.test/#x','https://*.test'])
  assert.throws(()=>extensionOriginFiles(origin,manifest,bridge));
 assert.throws(()=>extensionOriginFiles(APP_ORIGIN,{...manifest,host_permissions:[]},bridge));
 assert.throws(()=>extensionOriginFiles(APP_ORIGIN,manifest,bridge+"const origin = 'https://second.test';"));
});
