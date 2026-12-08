import test from 'node:test';
import assert from 'node:assert/strict';
import {configuredKey,context,readRecord,writeRecord} from '../worker/vault.js';
import {SyntheticBucket,syntheticEnvironment} from './helpers/synthetic-bucket.js';
const namespaces=['vault','workspace','council-snapshot/newham','council-snapshot/southwark','document-index','documents/10000000-0000-4000-8000-000000000001','payment-reminders','document-suggestions-limit','planner-limit'];
const markerValid=value=>value?.marker==='synthetic-only' && Number.isInteger(value.sequence);
async function populate(env){
 const manifest=[];
 for(const user of ['synthetic-a','synthetic-b'])for(const namespace of namespaces){const ctx=await context(user,env,configuredKey(env),namespace),record={marker:'synthetic-only',sequence:manifest.length};await writeRecord(ctx,record,null);manifest.push({user,namespace,record});}
 const user='background-reminder-pilot-v1',namespace='reminder-directory',record={marker:'synthetic-only',sequence:manifest.length};await writeRecord(await context(user,env,configuredKey(env),namespace),record,null);manifest.push({user,namespace,record});
 return manifest;
}
const snapshot=env=>structuredClone([...env.VAULT_BUCKET.objects]);

test('restoring the original synthetic key recovers every namespace without changing ciphertext',async()=>{
 const env=syntheticEnvironment(),originalKey=env.VAULT_ENCRYPTION_KEY,manifest=await populate(env),backup=snapshot(env);
 env.VAULT_ENCRYPTION_KEY=syntheticEnvironment().VAULT_ENCRYPTION_KEY;
 for(const item of manifest)await assert.rejects(readRecord(await context(item.user,env,configuredKey(env),item.namespace),markerValid));
 assert.deepEqual(snapshot(env),backup);
 env.VAULT_ENCRYPTION_KEY=originalKey;
 for(const item of manifest)assert.deepEqual((await readRecord(await context(item.user,env,configuredKey(env),item.namespace),markerValid)).record,item.record);
 assert.deepEqual(snapshot(env),backup);
});

test('isolated synthetic re-encryption preserves records and tombstones while source remains an intact rollback copy',async()=>{
 const original=syntheticEnvironment(),manifest=await populate(original),deleted={user:'synthetic-a',namespace:'documents/20000000-0000-4000-8000-000000000002'};
 await writeRecord(await context(deleted.user,original,configuredKey(original),deleted.namespace),{deleted:true},null);
 const backup=snapshot(original),staged=syntheticEnvironment();
 for(const item of [...manifest,deleted]){
  const oldCtx=await context(item.user,original,configuredKey(original),item.namespace),value=await readRecord(oldCtx,markerValid);
  const newCtx=await context(item.user,staged,configuredKey(staged),item.namespace);await writeRecord(newCtx,value.record||{deleted:true},null);
  assert.deepEqual((await readRecord(newCtx,markerValid)).record,value.record);
  assert.notEqual(original.VAULT_BUCKET.objects.get(oldCtx.path).value,staged.VAULT_BUCKET.objects.get(newCtx.path).value);
 }
 assert.equal(staged.VAULT_BUCKET.objects.size,original.VAULT_BUCKET.objects.size);assert.deepEqual(snapshot(original),backup);
 for(const item of manifest){const wrongKeyContext=await context(item.user,{...staged,VAULT_ENCRYPTION_KEY:original.VAULT_ENCRYPTION_KEY},configuredKey(original),item.namespace);await assert.rejects(readRecord(wrongKeyContext,markerValid));}
 // A rollback points to the unchanged original store AND original key, never a mixed pair.
 for(const item of manifest)assert.deepEqual((await readRecord(await context(item.user,original,configuredKey(original),item.namespace),markerValid)).record,item.record);
});

test('missing identity or namespace information cannot be recovered by treating a hashed object path as an identity',async()=>{
 const env=syntheticEnvironment(),ctx=await context('synthetic-a',env,configuredKey(env),'workspace');await writeRecord(ctx,{marker:'synthetic-only',sequence:1},null);
 const encrypted=env.VAULT_BUCKET.objects.get(ctx.path),hash=ctx.path.split('/').at(-1);
 for(const wrong of [{user:hash,namespace:'workspace'},{user:'synthetic-a',namespace:'vault'}]){const wrongCtx=await context(wrong.user,env,configuredKey(env),wrong.namespace);env.VAULT_BUCKET.objects.set(wrongCtx.path,encrypted);await assert.rejects(readRecord(wrongCtx,markerValid));}
 assert.deepEqual((await readRecord(ctx,markerValid)).record,{marker:'synthetic-only',sequence:1});
});

test('a tampered backup fails authentication and cannot be declared a verified recovery',async()=>{
 const env=syntheticEnvironment(),manifest=await populate(env),backup=snapshot(env),restored={...env,VAULT_BUCKET:new SyntheticBucket()};restored.VAULT_BUCKET.objects=new Map(structuredClone(backup));
 const first=restored.VAULT_BUCKET.objects.values().next().value,envelope=JSON.parse(first.value),bytes=Buffer.from(envelope.ciphertext,'base64');bytes[0]^=1;envelope.ciphertext=bytes.toString('base64');first.value=JSON.stringify(envelope);
 const item=manifest[0];await assert.rejects(readRecord(await context(item.user,restored,configuredKey(restored),item.namespace),markerValid));assert.deepEqual(snapshot(env),backup);
});

test('conditional writes refuse an in-place rotation racing with a resident update',async()=>{
 const env=syntheticEnvironment(),oldCtx=await context('synthetic-a',env,configuredKey(env),'workspace'),record={marker:'synthetic-only',sequence:1};await writeRecord(oldCtx,record,null);
 const captured=await readRecord(oldCtx,markerValid);await writeRecord(oldCtx,{...record,sequence:2},captured.revision);
 const replacementKey=syntheticEnvironment().VAULT_ENCRYPTION_KEY,newCtx=await context('synthetic-a',env,Buffer.from(replacementKey,'base64'),'workspace');
 await assert.rejects(writeRecord(newCtx,captured.record,captured.revision),error=>error.status===409);assert.equal((await readRecord(oldCtx,markerValid)).record.sequence,2);
});
