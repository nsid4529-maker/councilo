import {codeIndex} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../dist/documents-ui.js',import.meta.url),'utf8'),method=source.slice(codeIndex(source,' async function openCapturedFile('),codeIndex(source,' async function loadArchive(')),guard=source.slice(codeIndex(source,' const current='),codeIndex(source,' function reset(')),reset=source.slice(codeIndex(source,' function reset('),codeIndex(source," document.querySelector('#dialog')")),busy=source.slice(codeIndex(source,' async function busy('),codeIndex(source,' function open('));
const scope='a'.repeat(64),file=()=>new File(['%PDF-1.7\nSynthetic local bill'],'synthetic.pdf',{type:'application/pdf'});
function harness({load=async()=>{},read=async(context)=>{context.pages=[{reviewed:false}];},allowed=true}={}){
 let identity=scope,councilId='newham',panel;const calls=[],errors=[];
 const runtime=vm.createContext({canOpen:()=>allowed,council:()=>({id:councilId}),getIdentityScope:()=>identity,crypto,modal(){panel={isConnected:true,cleared:false,querySelectorAll:()=>[],replaceChildren(){this.cleared=true;}};calls.push('modal');},document:{querySelector:()=>panel},setBusy:value=>calls.push(['busy',value]),error:(_context,message)=>errors.push(message),loadArchive:async context=>{calls.push('archive-metadata');await load(context);},renderIntake:()=>calls.push('local-intake'),readFile:async(context,file)=>{calls.push(['local-read',file]);await read(context,file);}});
 vm.runInContext('let active=null,epoch=0,busyOwner=null;\n'+guard+'\n'+reset+'\n'+busy+'\n'+method,runtime);
 return {run:(f=file(),metadata={councilId:'newham',identityScope:scope})=>runtime.openCapturedFile(f,metadata),setScope:value=>identity=value,setCouncil:value=>councilId=value,calls,errors,get panel(){return panel;}};
}
test('captured PDF reuses local intake after archive metadata, leaves all pages unreviewed and makes no save',async()=>{
 const h=harness(),original=file();assert.equal(await h.run(original),true);assert.deepEqual(h.calls.filter(v=>typeof v==='string'),['modal','archive-metadata','local-intake']);assert.strictEqual(h.calls.find(v=>Array.isArray(v)&&v[0]==='local-read')[1],original);assert.equal(h.calls.some(v=>v==='save'||v==='upload'),false);
});
test('wrong resident/council, unsupported file or size is refused before opening or reading private bytes',async()=>{
 for(const [f,metadata]of [[file(),{councilId:'southwark',identityScope:scope}],[file(),{councilId:'newham',identityScope:'b'.repeat(64)}],[new File(['x'],'x.html',{type:'text/html'}),{councilId:'newham',identityScope:scope}],[{type:'application/pdf',size:11*1024*1024,arrayBuffer(){throw new Error('Must not read');}},{councilId:'newham',identityScope:scope}]]){const h=harness();assert.equal(await h.run(f,metadata),false);assert.equal(h.calls.length,0);}
});
test('identity/council changes while archive loading discard the captured source before local rendering',async()=>{
 for(const mode of ['identity','council']){let release,started;const waiting=new Promise(resolve=>started=resolve),h=harness({load:()=>{started();return new Promise(resolve=>release=resolve);}});const pending=h.run();await waiting;if(mode==='identity')h.setScope('b'.repeat(64));else h.setCouncil('southwark');release();assert.equal(await pending,false);assert.equal(h.calls.includes('local-intake'),false);assert.equal(h.panel.cleared,true);}
});
test('render failure remains an unsaved document error and keeps server saving unavailable',async()=>{
 const h=harness({read:async()=>{throw new Error('Synthetic PDF render failure');}});assert.equal(await h.run(),false);assert.deepEqual(h.errors,['Synthetic PDF render failure']);assert.equal(h.calls.at(-1)[0],'busy');assert.equal(h.calls.at(-1)[1],false);
});
