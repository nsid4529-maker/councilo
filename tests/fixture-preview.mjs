// Local browser QA only: switchable synthetic identities, ephemeral encryption key and in-memory records.
// No production credentials, council requests, planner or notification dispatcher are available.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {ASSET_TYPES} from '../scripts/assets.mjs';
import {handleWorkspace} from '../worker/workspace.js';
import {handleVault} from '../worker/vault.js';
import {handleDocuments} from '../worker/documents.js';
import {handleDocumentSuggestions} from '../worker/document-suggestions.js';
import {handleCallImport} from '../worker/call-import.js';
import {handlePaymentReminders} from '../worker/payment-reminders.js';
import {freshState} from '../dist/model.js';

const objects=new Map();
let serial=0,fixtureIdentity='synthetic-sprint1-resident';
const legacy=freshState(false);legacy.accounts.newham.payments.push({id:'synthetic-legacy-payment',date:'2027-01-01',amount:12300,paid:false,year:'2026/27',note:'Synthetic legacy instalment'});
const env={VAULT_ENCRYPTION_KEY:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),VAULT_BUCKET:{
  async get(key){const item=objects.get(key);return item?{etag:item.etag,size:Buffer.byteLength(item.value),text:async()=>item.value}:null;},
  async put(key,value,{onlyIf}){
    const current=objects.get(key);
    if(onlyIf.etagDoesNotMatch==='*'&&current)return null;
    if(onlyIf.etagMatches!==undefined&&current?.etag!==onlyIf.etagMatches)return null;
    const etag=`fixture-${++serial}`;objects.set(key,{value,etag});return {etag};
  },
}};

createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://127.0.0.1:4321');
    if(url.pathname==='/__fixture/bill.pdf'){
      res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'no-store'});res.end(await readFile(new URL('./fixtures/synthetic-bill.pdf',import.meta.url)));return;
    }
    if(url.pathname==='/__fixture/actions.js'){
      res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});
      res.end(`new MutationObserver(()=>{const input=document.querySelector('#document-file');if(!input||document.querySelector('#fixture-pdf'))return;const button=document.createElement('button');button.id='fixture-pdf';button.type='button';button.textContent='Load synthetic PDF test file';button.addEventListener('click',async()=>{const bytes=await(await fetch('/__fixture/bill.pdf')).arrayBuffer();const data=new DataTransfer();data.items.add(new File([bytes],'synthetic-test-bill.pdf',{type:'application/pdf'}));input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));});input.after(button);}).observe(document.body,{childList:true,subtree:true});`);return;
    }
    if(url.pathname==='/__fixture/legacy'){
      res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});
      res.end('<!doctype html><title>Synthetic legacy fixture</title><script>localStorage.setItem("borough-prototype-v1",'+JSON.stringify(JSON.stringify(legacy))+');location.replace("/")</script>');return;
    }
    if(url.pathname==='/__fixture/autofill'){
      fixtureIdentity='synthetic-sprint1-resident';
      const syntheticRequest=(method,path,body)=>new Request('http://127.0.0.1:4321'+path,{method,headers:{'content-type':'application/json',origin:'http://127.0.0.1:4321','oai-authenticated-user-id':fixtureIdentity},...(body?{body:JSON.stringify(body)}:{})});
      for(const council of ['newham','southwark']){
        const index=await(await handleDocuments(syntheticRequest('GET','/api/documents'),env)).json();
        if(index.documents.some(item=>item.council===council))continue;
        const png=(await readFile(new URL('./fixtures/synthetic-autofill-'+council+'.png',import.meta.url))).toString('base64'),postcode=council==='newham'?'E16 1AA':'SE1 1AA';
        const document={id:crypto.randomUUID(),council,metadata:{documentType:'bill',accountReference:'SYNTHETIC-'+council.toUpperCase()+'-26',taxYear:'2026/2027',noticeDate:'2026-12-01',deadline:'',hearingDate:'',totalPence:12300},caseId:'',sourceKind:'image',redactionConfirmed:true,pages:[{png,width:800,height:1000,reviewed:true}],billFacts:{version:1,reviewed:true,printedNames:[{name:'Synthetic Alex',kind:'individual'},{name:'Synthetic Morgan and Riley',kind:'joint-or-unclear'},{name:'Example Test Ltd',kind:'organisation'}],propertyAddress:'Flat 2, 10 Synthetic Street, London',propertyPostcode:postcode,correspondenceAddress:'Test PO Box 99, London',correspondencePostcode:'SE1 2ZZ'}};
        const result=await handleDocuments(syntheticRequest('POST','/api/documents',{identityScope:index.identityScope,revision:index.revision,storageConsent:true,document}),env);if(!result.ok)throw new Error('Synthetic bill seed failed');
      }
      res.writeHead(302,{Location:'/'});res.end();return;
    }
    if(url.pathname==='/__fixture/signed-out'){fixtureIdentity=null;res.writeHead(302,{Location:'/'});res.end();return;}
    if(url.pathname==='/__fixture/resident-b'){fixtureIdentity='synthetic-resident-b';res.writeHead(302,{Location:'/'});res.end();return;}
    if(url.pathname==='/__fixture/resident-a'){fixtureIdentity='synthetic-sprint1-resident';res.writeHead(302,{Location:'/'});res.end();return;}
    if(url.pathname.startsWith('/api/')){
      const headers=new Headers(req.headers);
      headers.delete('oai-authenticated-user-id');headers.delete('oai-authenticated-user-email');
      if(fixtureIdentity){headers.set('oai-authenticated-user-id',fixtureIdentity);headers.set('oai-authenticated-user-email','resident@example.test');}
      const chunks=[];let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>10*1024*1024){res.writeHead(413);res.end();return;}chunks.push(chunk);}
      const body=chunks.length?Buffer.concat(chunks):undefined;
      const request=new Request(url,{method:req.method,headers,...(body?{body}: {})});
      const result=await handleCallImport(request,env)||await handleDocumentSuggestions(request,env)||await handleDocuments(request,env)||await handlePaymentReminders(request,env)||await handleWorkspace(request,env)||await handleVault(request,env);
      if(!result){res.writeHead(404);res.end('Unavailable in synthetic QA');return;}
      res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));return;
    }
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
    const file=url.pathname==='/'?'index.html':url.pathname.slice(1);
    if(!Object.hasOwn(ASSET_TYPES,file)){res.writeHead(404);res.end();return;}
    let data=await readFile(new URL('../dist/'+file,import.meta.url));if(file==='index.html')data=Buffer.from(data.toString().replace('</body>','<script src="/__fixture/actions.js"></script></body>'));
    res.writeHead(200,{'Content-Type':ASSET_TYPES[file],'Cache-Control':'no-store','X-Borough-Test-Mode':'synthetic-only'});
    res.end(req.method==='HEAD'?undefined:data);
  }catch{res.writeHead(500);res.end('Synthetic preview error');}
}).listen(4321,'127.0.0.1',()=>console.log('Synthetic-only browser QA at http://127.0.0.1:4321; all records vanish when stopped.'));
