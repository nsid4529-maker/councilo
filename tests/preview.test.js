import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createPreviewServer } from '../scripts/preview.mjs';
import { ASSET_TYPES } from '../scripts/assets.mjs';

test('normal preview serves the actual browser module graph and notification assets',async()=>{
 const server=createPreviewServer();server.listen(0,'127.0.0.1');await once(server,'listening');
 const base=`http://127.0.0.1:${server.address().port}`;
 try{
  const seen=new Set(),pending=['/app.js'];
  while(pending.length){const path=pending.pop();if(seen.has(path))continue;seen.add(path);const response=await fetch(base+path);assert.equal(response.status,200,path);assert.match(response.headers.get('content-type'),/javascript/);const source=await response.text();for(const match of source.matchAll(/(?:from\s*|import\s*)['"]\.\/([^'"]+)['"]/g))pending.push('/'+match[1]);}
  for(const path of ['/','/payment-reminders-sw.js','/manifest.webmanifest','/borough-icon.svg'])assert.equal((await fetch(base+path)).status,200,path);
  assert(seen.has('/payment-reminders-ui.js'));assert(Object.hasOwn(ASSET_TYPES,'workspace-store.js'));
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test('preview blocks private paths and mutations and never supplies real identity or storage',async()=>{
 const server=createPreviewServer();server.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`;
 try{
  for(const path of ['/.env','/server/index.js','/.openai/hosting.json','/../worker/vault.js','/%2e%2e%2fworker%2fvault.js','/constructor','/toString'])assert.equal((await fetch(base+path)).status,404,path);
  assert.equal((await fetch(base+'/app.js',{method:'POST'})).status,405);
  const head=await fetch(base+'/app.js',{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
  const session=await(await fetch(base+'/api/session')).json();assert.equal(session.authenticated,false);assert.equal(session.storageAvailable,false);
  assert.equal(session.authAvailable,false);assert.equal(session.authMode,'unconfigured');
  assert.equal((await fetch(base+'/auth/start')).status,503);
  assert.equal((await fetch(base+'/auth/logout')).status,405);
  for(const path of ['/api/workspace','/api/vault','/api/payment-reminders','/api/agent/plan','/mcp']){const response=await fetch(base+path);assert.equal(response.status,503,path);assert.equal((await response.json()).available,false);}
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
