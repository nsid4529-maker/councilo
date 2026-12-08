import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {handleVault} from '../worker/vault.js';
import {handleDocuments} from '../worker/documents.js';
class R2{
 objects=new Map();serial=0;writes=[];
 async get(key){const item=this.objects.get(key);return item?{etag:item.etag,size:Buffer.byteLength(item.value),text:async()=>item.value}:null;}
 async put(key,value,{onlyIf}){const prior=this.objects.get(key);if(onlyIf.etagDoesNotMatch==='*'&&prior||onlyIf.etagMatches!==undefined&&prior?.etag!==onlyIf.etagMatches)return null;const etag='capture-'+(++this.serial);this.objects.set(key,{value,etag});this.writes.push({key,value});return {etag};}
}
const environment=()=>({VAULT_BUCKET:new R2(),VAULT_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64')}),scope=user=>createHash('sha256').update(user).digest('hex'),userA='synthetic-capture-a',userB='synthetic-capture-b';
async function call(env,path,method='GET',body,user=userA,origin='https://borough.test'){
 const headers={...(user?{'oai-authenticated-user-id':user}:{}),...(method!=='GET'?{origin}:{}),...(body?{'content-type':'application/json'}:{})};const request=new Request('https://borough.test'+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})}),response=path.startsWith('/api/documents')?await handleDocuments(request,env):await handleVault(request,env);return {status:response.status,data:await response.json()};
}
const snapshot=()=>{const retrievedAt=new Date().toISOString();return {council:'newham',accountReference:'SYNTHETIC-CAPTURE',taxYear:'2026/2027',currentYearBalancePence:10000,allYearsBalancePence:null,arrearsPence:null,nextPayment:{date:'2027-01-01',amountPence:5000},lastPayment:null,instalments:[{date:'2027-01-01',amountPence:5000}],source:'newham-portal',retrievedAt,capture:{method:'resident-reviewed-capture',capturedAt:retrievedAt}};};
const payload=(record=snapshot(),revision=null,user=userA)=>({snapshot:record,revision,storageConsent:true,identityScope:scope(user)}),snapshotPath='/api/council-snapshot?council=newham';
function chunk(type,data){const result=Buffer.alloc(data.length+12);result.writeUInt32BE(data.length);result.write(type,4);data.copy(result,8);let crc=0xffffffff;for(const byte of result.subarray(4,-4)){crc^=byte;for(let bit=0;bit<8;bit++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;}result.writeUInt32BE((crc^0xffffffff)>>>0,result.length-4);return result;}
const header=Buffer.alloc(13);header.writeUInt32BE(1);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,0,0,0,255]))),chunk('IEND',Buffer.alloc(0))]);
const document=()=>({id:crypto.randomUUID(),council:'newham',metadata:{documentType:'bill',accountReference:'SYNTHETIC-CAPTURE',taxYear:'2026/2027',noticeDate:'2026-12-01',deadline:'',hearingDate:'',totalPence:10000},caseId:'',sourceKind:'pdf',redactionConfirmed:true,pages:[{png:png.toString('base64'),width:1,height:1,reviewed:true}]});
const documentPayload=(value=document(),revision=null,user=userA)=>({identityScope:scope(user),storageConsent:true,revision,document:value});

test('reviewed Newham capture preserves unknowns and capture metadata through encrypted reading and account history',async()=>{
 const env=environment(),input=snapshot(),saved=await call(env,snapshotPath,'PUT',payload(input));assert.equal(saved.status,200);assert.deepEqual(saved.data.record.capture,input.capture);assert.equal(saved.data.record.allYearsBalancePence,null);assert.equal(saved.data.record.arrearsPence,null);
 const raw=env.VAULT_BUCKET.writes.map(item=>item.value).join('');assert(!raw.includes('SYNTHETIC-CAPTURE'));assert(!raw.includes('resident-reviewed-capture'));
 const replacement={...snapshot(),accountReference:'SYNTHETIC-NEXT'};delete replacement.capture;const changed=await call(env,snapshotPath,'PUT',payload(replacement,saved.data.revision));assert.equal(changed.status,200);assert.deepEqual(changed.data.history[0].capture,input.capture);
 const loaded=await call(env,snapshotPath);assert.deepEqual(loaded.data.history,changed.data.history);const other=await call(env,snapshotPath,'GET',undefined,userB);assert.equal(other.data.record,null);assert.deepEqual(other.data.history,[]);
});
test('capture metadata rejects wrong source, council, timestamps, URLs, credentials and unsupported provenance claims',async()=>{
 const base=snapshot(),future=new Date(Date.now()+3600000).toISOString(),cases=[{...base,capture:null},{...base,capture:{...base.capture,method:'council-verified'}},{...base,capture:{...base.capture,capturedAt:'2026-12-01T00:00:00.000Z'}},{...base,retrievedAt:future,capture:{...base.capture,capturedAt:future}},{...base,capture:{...base.capture,url:'https://espws.necsws.com/ords/pwslive/f?synthetic-session'}},{...base,capture:{...base.capture,cookie:'synthetic'}},{...base,source:'reviewed-bill'},{...base,pin:'synthetic'},{...base,council:'southwark',source:'southwark-portal'}];
 for(const record of cases){const env=environment(),path=`/api/council-snapshot?council=${record.council}`;assert.equal((await call(env,path,'PUT',payload(record))).status,400);assert.equal(env.VAULT_BUCKET.writes.length,0);}
});
test('capture does not bypass identity, storage consent, origin or compare-and-swap boundaries',async()=>{
 const env=environment();assert.equal((await call(env,snapshotPath,'PUT',payload(),null)).status,401);assert.equal((await call(env,snapshotPath,'PUT',payload(),userB)).status,409);assert.equal((await call(env,snapshotPath,'PUT',{...payload(),storageConsent:false})).status,400);assert.equal((await call(env,snapshotPath,'PUT',payload(),userA,'https://other.test')).status,403);assert.equal(env.VAULT_BUCKET.writes.length,0);
 const first=await call(env,snapshotPath,'PUT',payload());assert.equal(first.status,200);const race=await Promise.all([call(env,snapshotPath,'PUT',payload({...snapshot(),currentYearBalancePence:11000},first.data.revision)),call(env,snapshotPath,'PUT',payload({...snapshot(),currentYearBalancePence:12000},first.data.revision))]);assert.deepEqual(race.map(value=>value.status).sort(),[200,409]);assert.equal(env.VAULT_BUCKET.writes.length,2);
});
test('bill capture cannot upload an original PDF, login HTML, hidden data or unreviewed pages to the archive',async()=>{
 const source=document(),cases=[{...source,pdf:Buffer.from('%PDF-1.7 synthetic').toString('base64')},{...source,sourceURL:'https://espws.necsws.com/ords/pwslive/f?synthetic-session'},{...source,capture:{method:'resident-reviewed-capture'}},{...source,redactionConfirmed:false},{...source,pages:[{...source.pages[0],reviewed:false}]},{...source,pages:[{...source.pages[0],png:Buffer.from('%PDF-1.7 synthetic').toString('base64')}]},{...source,pages:[{...source.pages[0],png:Buffer.from('<html>Sign in</html>').toString('base64')}]},{...source,metadata:{...source.metadata,pin:'synthetic'}}];
 for(const value of cases){const env=environment();assert.equal((await call(env,'/api/documents','POST',documentPayload(value))).status,400);assert.equal(env.VAULT_BUCKET.writes.length,0);}
 const env=environment();assert.equal((await call(env,'/api/documents','POST',documentPayload(),null)).status,401);assert.equal((await call(env,'/api/documents','POST',documentPayload(),userB)).status,409);assert.equal((await call(env,'/api/documents','POST',{...documentPayload(),storageConsent:false})).status,400);assert.equal(env.VAULT_BUCKET.writes.length,0);
});
test('reviewed raster bill archive remains resident-only and can support only matching reviewed-bill account readings',async()=>{
 const env=environment(),doc=document(),saved=await call(env,'/api/documents','POST',documentPayload(doc));assert.equal(saved.status,201);assert(!env.VAULT_BUCKET.writes.map(item=>item.value).join('').includes('SYNTHETIC-CAPTURE'));
 assert.equal((await call(env,'/api/documents?id='+doc.id,'GET',undefined,userB)).status,404);const loaded=await call(env,'/api/documents?id='+doc.id);assert.deepEqual(loaded.data.record.pages,doc.pages);assert.equal(loaded.data.record.sourceKind,'pdf');assert(!Object.hasOwn(loaded.data.record,'pdf'));
 const record={...snapshot(),source:'reviewed-bill',provenance:{method:'reviewed-bill',documentId:doc.id,reviewedAt:saved.data.document.reviewedAt}};delete record.capture;
 assert.equal((await call(env,snapshotPath,'PUT',payload({...record,accountReference:'WRONG-SYNTHETIC'}))).status,400);
 assert.equal((await call(env,snapshotPath,'PUT',payload(record,null,userB),userB)).status,400);
 assert.equal((await call(env,snapshotPath,'PUT',payload({...record,capture:{method:'resident-reviewed-capture',capturedAt:record.retrievedAt}}))).status,400);
 assert.equal((await call(env,snapshotPath,'PUT',payload(record))).status,200);
});
