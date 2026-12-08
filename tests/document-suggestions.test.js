import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {handleDocumentSuggestions} from '../worker/document-suggestions.js';
class R2{objects=new Map();n=0;async get(key){const x=this.objects.get(key);return x?{etag:x.etag,size:Buffer.byteLength(x.text),text:async()=>x.text}:null;}async put(key,text,{onlyIf}){const x=this.objects.get(key);if(onlyIf.etagDoesNotMatch==='*'&&x||onlyIf.etagMatches!==undefined&&x?.etag!==onlyIf.etagMatches)return null;const etag=String(++this.n);this.objects.set(key,{text,etag});return{etag};}}
const env=()=>({VAULT_BUCKET:new R2(),VAULT_ENCRYPTION_KEY:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),OPENAI_API_KEY:'synthetic-not-a-key'});
const identity=user=>createHash('sha256').update(user).digest('hex');
const input=(user='synthetic-a')=>({council:'newham',pages:[{png:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC',width:1,height:1,reviewed:true}],redactionConfirmed:true,aiConsent:true,identityScope:identity(user)});
const proposal=()=>({proposals:{documentType:'bill',accountReference:'SYNTHETIC-001',taxYear:'2026/2027',noticeDate:'2026-12-04',deadline:null,hearingDate:null,totalPence:36000},confidence:{documentType:'clear',accountReference:'clear',taxYear:'clear',noticeDate:'clear',deadline:'missing',hearingDate:'missing',totalPence:'uncertain'}});
const provider=value=>new Response(JSON.stringify({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(value)}]}]}),{headers:{'Content-Type':'application/json'}});
async function call(environment,body=input(),fetchImpl=async()=>provider(proposal()),{user='synthetic-a',origin='https://borough.test'}={}){const req=new Request('https://borough.test/api/documents/suggest',{method:'POST',headers:{'Content-Type':'application/json',origin,...(user?{'oai-authenticated-user-id':user}:{})},body:JSON.stringify(body)});const r=await handleDocumentSuggestions(req,environment,fetchImpl);return {status:r.status,data:await r.json()};}

test('suggestions require signed-in same-origin identity, explicit AI sharing and reviewed redacted pages before any provider call',async()=>{
 let calls=0;const fetchImpl=async()=>{calls++;return provider(proposal());};
 assert.equal((await call(env(),input(),fetchImpl,{user:null})).status,401);
 assert.equal((await call(env(),input(),fetchImpl,{origin:'https://other.test'})).status,403);
 assert.equal((await call(env(),input(),fetchImpl,{user:'synthetic-b'})).status,409);
 for(const mutate of [b=>b.aiConsent=false,b=>b.redactionConfirmed=false,b=>b.pages[0].reviewed=false,b=>b.pages=Array(5).fill(b.pages[0]),b=>b.secret='forbidden',b=>b.council='other']){const b=input();mutate(b);assert.equal((await call(env(),b,fetchImpl)).status,400);}
 const e=env();delete e.OPENAI_API_KEY;assert.equal((await call(e,input(),fetchImpl)).status,503);assert.equal(calls,0);
});
test('only approved redacted raster pages go to OpenAI; suggestions remain unsaved and require review',async()=>{
 const e=env(),b=input();const result=await call(e,b,async(url,options)=>{assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(options.redirect,'error');const sent=JSON.parse(options.body);assert.equal(sent.store,false);assert(sent.max_output_tokens<=3000);assert.equal(sent.input[0].content[1].image_url,'data:image/png;base64,'+b.pages[0].png);assert(!options.body.includes(b.identityScope));return provider(proposal());});
 assert.equal(result.status,200);assert.equal(result.data.reviewRequired,true);assert.equal(result.data.proposals.totalPence,36000);assert.equal(result.data.confidence.totalPence,'uncertain');
 assert.equal(e.VAULT_BUCKET.objects.size,1);assert([...e.VAULT_BUCKET.objects.keys()][0].startsWith('document-suggestions-limit/'));
 for(const x of e.VAULT_BUCKET.objects.values()){assert(!x.text.includes('SYNTHETIC-001'));assert(!x.text.includes(b.pages[0].png));}
});
test('bad dates, unexpected facts, incomplete results and provider failures never become saved metadata',async()=>{
 for(const bad of [()=>{const p=proposal();p.proposals.deadline='2026-02-30';p.confidence.deadline='clear';return provider(p);},()=>{const p=proposal();p.proposals.pin='1234';return provider(p);},()=>{const p=proposal();p.confidence.totalPence='missing';return provider(p);},()=>new Response('private provider details',{status:500}),()=>new Response('x'.repeat(70000),{headers:{'Content-Type':'application/json'}}),()=>new Response(JSON.stringify({status:'incomplete',output:[]}),{headers:{'Content-Type':'application/json'}})]){
  const r=await call(env(),input(),async()=>bad());assert.equal(r.status,502);assert(!JSON.stringify(r.data).includes('private provider details'));
 }
});
test('durable per-user claims limit concurrent or repeated paid API requests without crossing residents',async()=>{
 const e=env();let calls=0;const fetchImpl=async()=>{calls++;return provider(proposal());};
 const results=await Promise.all([call(e,input(),fetchImpl),call(e,input(),fetchImpl)]);
 assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(calls,1);
 assert.equal((await call(e,input(),fetchImpl)).status,429);
 assert.equal((await call(e,input('synthetic-b'),fetchImpl,{user:'synthetic-b'})).status,200);assert.equal(calls,2);
});

test('ten daily attempts stop calls, the next London day resets the quota, and provider failures consume an attempt',async()=>{
 const {context,configuredKey,readRecord,writeRecord}=await import('../worker/vault.js');
 const e=env(),ctx=await context('synthetic-a',e,configuredKey(e),'document-suggestions-limit');
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const revision=await writeRecord(ctx,{day,count:10,lastAt:Date.now()-120000},null);
 let calls=0;const fetchImpl=async()=>{calls++;return provider(proposal());};
 assert.equal((await call(e,input(),fetchImpl)).status,429);assert.equal(calls,0);
 const previous=new Date(day+'T12:00:00Z');previous.setUTCDate(previous.getUTCDate()-1);
 await writeRecord(ctx,{day:previous.toISOString().slice(0,10),count:10,lastAt:Date.now()-120000},revision);
 assert.equal((await call(e,input(),fetchImpl)).status,200);assert.equal(calls,1);
 const next=await readRecord(ctx,()=>true);assert.equal(next.record.count,1);assert.equal(next.record.day,day);
 await writeRecord(ctx,{...next.record,lastAt:Date.now()-120000},next.revision);
 assert.equal((await call(e,input(),async()=>new Response(null,{status:503}))).status,502);
 assert.equal((await readRecord(ctx,()=>true)).record.count,2);
});

test('bill schedule proposals stay bounded, uncertain and unsaved; duplicates or invented paid status fail closed',async()=>{
 const rows=[{date:'2026-12-01',amountPence:12000,confidence:'uncertain'},{date:'2027-01-01',amountPence:12000,confidence:'clear'}];
 const good={...proposal(),instalments:rows};const e=env();const result=await call(e,input(),async(_url,options)=>{const sent=JSON.parse(options.body);assert.equal(sent.max_output_tokens,3000);assert.equal(sent.text.format.schema.properties.instalments.anyOf[1].maxItems,24);assert.match(sent.instructions,/Never derive dates/);return provider(good);});
 assert.equal(result.status,200);assert.deepEqual(result.data.instalments,rows);assert.equal(e.VAULT_BUCKET.objects.size,1);assert(![...e.VAULT_BUCKET.objects.values()].some(x=>x.text.includes('2027-01-01')));
 for(const instalments of [[rows[0],rows[0]],[{...rows[0],date:'2026-02-30'}],[{...rows[0],amountPence:0}],[{...rows[0],amountPence:-1}],[{...rows[0],amountPence:1e9+1}],[{...rows[0],paid:true}],[{...rows[0],confidence:['clear']}],Array.from({length:25},(_,i)=>({...rows[0],date:`2026-12-${String(i+1).padStart(2,'0')}`}))])assert.equal((await call(env(),input(),async()=>provider({...good,instalments}))).status,502);
 const nonBill={...good,proposals:{...good.proposals,documentType:'reminder'}};assert.equal((await call(env(),input(),async()=>provider(nonBill))).status,502);
 assert.equal((await call(env(),input(),async()=>provider({...good,instalments:null}))).status,200);
});

test('bill name/address suggestions require separate purpose consent and preserve joint/organisation classifications',async()=>{
 const billFacts={printedNames:[{name:'Synthetic A and B',kind:'joint-or-unclear'},{name:'Synthetic Organisation',kind:'organisation'},{name:'Synthetic Person',kind:'individual'}],propertyAddress:'Synthetic taxable property',propertyPostcode:'E0 0AA',correspondenceAddress:'Different synthetic postal address',correspondencePostcode:''};
 const confidence={printedNames:'uncertain',propertyAddress:'clear',propertyPostcode:'clear',correspondenceAddress:'uncertain',correspondencePostcode:'missing'};
 const suggested={...proposal(),billFacts,billFactsConfidence:confidence};
 let calls=0;assert.equal((await call(env(),{...input(),billFactsConsent:false},async()=>{calls++;return provider(suggested);})).status,400);assert.equal(calls,0);
 assert.equal((await call(env(),input(),async(_url,options)=>{const sent=JSON.parse(options.body);assert.deepEqual(sent.text.format.schema.properties.billFacts,{type:'null'});assert.match(sent.instructions,/did not consent to bill identity/);return provider(suggested);})).status,502);
 const allowed=await call(env(),{...input(),billFactsConsent:true},async(_url,options)=>{const sent=JSON.parse(options.body);assert.match(sent.instructions,/joint or unclear name line intact/);assert.match(sent.instructions,/do not copy one into the other/);assert.equal(sent.store,false);assert.equal(sent.max_output_tokens,3000);return provider(suggested);});
 assert.equal(allowed.status,200);assert.deepEqual(allowed.data.billFacts,billFacts);assert.equal(allowed.data.reviewRequired,true);assert.equal(allowed.data.billFacts.reviewed,undefined);
 for(const bad of [{...suggested,billFacts:{...billFacts,birthDate:'1990-01-01'}},{...suggested,billFacts:{...billFacts,printedNames:[{name:'Synthetic',kind:['individual']}]}},{...suggested,billFactsConfidence:{...confidence,correspondencePostcode:'clear'}},{...suggested,proposals:{...suggested.proposals,documentType:'other'}}])assert.equal((await call(env(),{...input(),billFactsConsent:true},async()=>provider(bad))).status,502);
 const missing=Object.fromEntries(Object.keys(confidence).map(key=>[key,'missing']));assert.equal((await call(env(),input(),async()=>provider({...proposal(),billFacts:null,billFactsConfidence:missing}))).status,200);
});
