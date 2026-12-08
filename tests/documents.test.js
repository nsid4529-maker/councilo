import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {handleDocuments,getReviewedDocument} from '../worker/documents.js';
import {validDocumentPage,validDocumentInput,sanitiseRasterPng,DOCUMENT_MAX_BYTES} from '../dist/documents-model.js';

function chunk(type,data){const result=Buffer.alloc(data.length+12);result.writeUInt32BE(data.length);result.write(type,4);data.copy(result,8);let crc=0xffffffff;for(const byte of result.subarray(4,-4)){crc^=byte;for(let bit=0;bit<8;bit++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;}result.writeUInt32BE((crc^0xffffffff)>>>0,result.length-4);return result;}
const header=Buffer.alloc(13);header.writeUInt32BE(1);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,0,0,0,255]))),chunk('IEND',Buffer.alloc(0))]);
const scope=user=>createHash('sha256').update(user).digest('hex');
class FakeR2{
 objects=new Map();serial=0;writes=[];beforePut=null;
 async get(key){const saved=this.objects.get(key);return saved?{etag:saved.etag,size:Buffer.byteLength(saved.value),text:async()=>saved.value}:null;}
 async put(key,value,options){if(this.beforePut)await this.beforePut(key,value,options);const prior=this.objects.get(key),condition=options.onlyIf;if(condition.etagDoesNotMatch==='*'&&prior||condition.etagMatches!==undefined&&prior?.etag!==condition.etagMatches)return null;const etag=`etag-${++this.serial}`;this.objects.set(key,{value,etag});this.writes.push({key,value});return {etag};}
}
const environment=()=>({VAULT_BUCKET:new FakeR2(),VAULT_ENCRYPTION_KEY:Buffer.alloc(32,5).toString('base64')});
const metadata=()=>({documentType:'bill',accountReference:'SYNTHETIC-1',taxYear:'2026/2027',noticeDate:'2026-12-01',deadline:'',hearingDate:'',totalPence:12300});
const document=()=>({id:crypto.randomUUID(),council:'newham',metadata:metadata(),caseId:'',sourceKind:'image',redactionConfirmed:true,pages:[{png:png.toString('base64'),width:1,height:1,reviewed:true}]});
async function call(env,method='GET',body,path='/api/documents',user='synthetic-a'){
 const headers={'content-type':'application/json',origin:'https://borough.test'};if(user)headers['oai-authenticated-user-id']=user;
 const response=await handleDocuments(new Request('https://borough.test'+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})}),env);return {status:response.status,value:await response.json()};
}
const payload=(doc,revision=null,user='synthetic-a')=>({document:doc,revision,identityScope:scope(user),storageConsent:true});

test('documents require authentication, encryption, explicit redaction/metadata/storage and matching identity',async()=>{
 const env=environment(),doc=document();assert.equal((await call(env,'GET',undefined,'/api/documents',null)).status,401);assert.equal((await call({})).status,503);
 assert.equal((await call(env,'POST',{...payload(doc),storageConsent:false})).status,400);
 assert.equal((await call(env,'POST',{...payload(doc),identityScope:scope('other')})).status,409);
 for(const change of [{redactionConfirmed:false},{original:'private original bytes'},{pages:[{...doc.pages[0],reviewed:false}]}])assert.equal((await call(env,'POST',payload({...doc,...change}))).status,400);
 assert.equal((await call(env,'POST',payload({...doc,metadata:{...metadata(),pin:'synthetic-secret'}}))).status,400);
 assert.equal(env.VAULT_BUCKET.objects.size,0);
});

test('PNG derivatives exclude ancillary metadata and huge base64 validation never overflows the stack',()=>{
 const tagged=Buffer.concat([png.subarray(0,-12),chunk('tEXt',Buffer.from('PIN\0synthetic-secret')),png.subarray(-12)]);
 assert.equal(validDocumentPage({png:tagged.toString('base64'),width:1,height:1,reviewed:true}),false);
 const cleaned=sanitiseRasterPng(new Uint8Array(tagged));assert.equal(Buffer.from(cleaned).includes(Buffer.from('synthetic-secret')),false);
 assert.equal(validDocumentPage({png:Buffer.from(cleaned).toString('base64'),width:1,height:1,reviewed:true}),true);
 assert.doesNotThrow(()=>assert.equal(validDocumentPage({png:'A'.repeat(8000000),width:1,height:1,reviewed:true}),false));
 assert.equal(validDocumentInput({...document(),pages:[{png:'x'.repeat(DOCUMENT_MAX_BYTES*2),width:1,height:1,reviewed:true}]}),false);
});

test('saved redacted pages and reviewed provenance are encrypted and isolated by resident',async()=>{
 const env=environment(),doc=document(),saved=await call(env,'POST',payload(doc));assert.equal(saved.status,201);
 assert.equal(saved.value.document.pageCount,1);assert.equal(saved.value.document.redactionConfirmed,true);assert.match(saved.value.document.reviewedAt,/Z$/);
 const recovered=await call(env,'GET',undefined,`/api/documents?id=${doc.id}`);assert.deepEqual(recovered.value.record.pages,doc.pages);
 assert.equal((await call(env,'GET',undefined,`/api/documents?id=${doc.id}`,'synthetic-b')).status,404);
 assert.deepEqual((await call(env,'GET',undefined,'/api/documents','synthetic-b')).value.documents,[]);
 assert.equal(await getReviewedDocument('synthetic-b',doc.id,env),null);assert.equal((await getReviewedDocument('synthetic-a',doc.id,env)).metadata.accountReference,'SYNTHETIC-1');
 for(const {value} of env.VAULT_BUCKET.writes){assert(!value.includes('SYNTHETIC-1'));assert(!value.includes(doc.pages[0].png));}
});

test('archive capacity is reserved before page storage and rejects the 51st document without orphan content',async()=>{
 const env=environment();let revision=null;
 for(let i=0;i<50;i++){const result=await call(env,'POST',payload(document(),revision));assert.equal(result.status,201);revision=result.value.revision;}
 const before=env.VAULT_BUCKET.objects.size,doc=document(),result=await call(env,'POST',payload(doc,revision));assert.equal(result.status,409);assert.equal(env.VAULT_BUCKET.objects.size,before);assert(![...env.VAULT_BUCKET.objects.keys()].some(key=>key.includes(doc.id)));
});

test('competing imports cannot create invisible content from the same index revision',async()=>{
 const env=environment(),first=document(),second=document();const results=await Promise.all([call(env,'POST',payload(first)),call(env,'POST',payload(second))]);
 assert.deepEqual(results.map(result=>result.status).sort(),[201,409]);
 const archive=await call(env);assert.equal(archive.value.documents.length,1);
 const loser=results[0].status===409?first:second;assert(![...env.VAULT_BUCKET.objects.keys()].some(key=>key.includes(loser.id)));
});

test('failed page save leaves a visible pending entry that can be removed without a readable document',async()=>{
 const env=environment(),doc=document();env.VAULT_BUCKET.beforePut=key=>{if(key.startsWith('documents/'))throw new Error('synthetic disk failure');};
 assert.equal((await call(env,'POST',payload(doc))).status,500);env.VAULT_BUCKET.beforePut=null;
 const archive=await call(env);assert.equal(archive.value.documents[0].status,'pending');assert.equal(await getReviewedDocument('synthetic-a',doc.id,env),null);
 const pending=await call(env,'GET',undefined,`/api/documents?id=${doc.id}`);assert.equal(pending.value.pending,true);assert.equal(pending.value.revision,null);
 const removed=await call(env,'DELETE',{identityScope:scope('synthetic-a'),revision:null,indexRevision:pending.value.indexRevision},`/api/documents?id=${doc.id}`);assert.equal(removed.status,200);assert.deepEqual(removed.value.documents,[]);
});

test('delete prunes only its own tombstoned entry after a concurrent import changes the archive',async()=>{
 const env=environment(),first=document(),second=document(),saved=await call(env,'POST',payload(first));
 const record=await call(env,'GET',undefined,`/api/documents?id=${first.id}`);let interleaved=false;
 env.VAULT_BUCKET.beforePut=async key=>{if(!interleaved&&key===`documents/${first.id}/${scope('synthetic-a')}`){interleaved=true;const added=await call(env,'POST',payload(second,saved.value.revision));assert.equal(added.status,201);}};
 const removed=await call(env,'DELETE',{identityScope:scope('synthetic-a'),revision:record.value.revision,indexRevision:record.value.indexRevision},`/api/documents?id=${first.id}`);assert.equal(removed.status,200);assert.deepEqual(removed.value.documents.map(item=>item.id),[second.id]);assert.equal(await getReviewedDocument('synthetic-a',first.id,env),null);
});
