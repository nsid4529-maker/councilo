import {codeIndex,codePattern} from './helpers/source-code.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../dist/documents-ui.js',import.meta.url),'utf8');
const loader=source.slice(codeIndex(source,' async function readFile('),codeIndex(source,' function paint(')).replace("await import('./vendor/pdf.mjs')",'pdfjsFake').replace(codePattern("new URL('./vendor/pdf.worker.mjs',import.meta.url).href"),"'synthetic-worker'");
function harness(fails=false,{pages=1,failPage=1,imageError=false,loadPromise,renderPromise,bitmapPromise,destroyPromise}={}){
 let destroyed=0,rendered=0,cleaned=0,shown=0,closed=0,cancelled=0,timer;
 const page=number=>({getViewport:({scale})=>({width:100*scale,height:120*scale}),
  render:()=>({promise:renderPromise || (fails&&number===failPage?Promise.reject(new Error('Synthetic render failure')):Promise.resolve().then(()=>rendered++)),cancel:()=>cancelled++}),cleanup:()=>cleaned++});
 const proxy={numPages:pages,getPage:async number=>page(number)}; // Current PDF.js proxy has no destroy method.
 const task={promise:loadPromise || Promise.resolve(proxy),destroy:()=>{destroyed++;return destroyPromise || Promise.resolve();}};
 const nodes=new Map(['#document-pages','#document-metadata'].map(id=>[id,{cleared:0,replaceChildren(){this.cleared++;},hidden:false}]));
 const context={pages:[],panel:{querySelector:id=>nodes.get(id)}};
 const runtime=vm.createContext({context,DOCUMENT_MAX_PAGES:8,crypto:{randomUUID:()=> 'synthetic-id'},Uint8Array,
  setTimeout:fn=>{timer=fn;return 1;},clearTimeout:()=>{timer=null;},
  pdfjsFake:{GlobalWorkerOptions:{},AnnotationMode:{DISABLE:0},getDocument:()=>task},document:{createElement:()=>({getContext:()=>({})})},
  createImageBitmap:async()=>{if(imageError)throw new Error('Synthetic image decode failure');return bitmapPromise || {width:100,height:120,close(){closed++;}};},
  renderPages:()=>shown++,renderMetadata:()=>shown++,error(){},setBusy(){}});
 const reset=source.slice(codeIndex(source,' function reset('),codeIndex(source," document.querySelector('#dialog')"));
 vm.runInContext('let active=context,epoch=0,busyOwner=null;const current=value=>active===value;'+reset+loader,runtime);
 return {read:(file={type:'application/pdf',size:50,arrayBuffer:async()=>new ArrayBuffer(50)})=>runtime.readFile(context,file),context,nodes,
  reset:()=>runtime.reset(),timeout:()=>timer?.(),cancelled:()=>cancelled,hasTimer:()=>!!timer,
  closed:()=>closed,counts:()=>({destroyed,rendered,cleaned,shown})};
}
test('a rendered PDF survives loading-task cleanup and opens page review without requiring a proxy destroy API',async()=>{
 const h=harness();await h.read();assert.equal(h.context.pages.length,1);assert.equal(h.context.sourceKind,'pdf');assert.deepEqual(h.counts(),{destroyed:1,rendered:1,cleaned:1,shown:2});
});
test('a failed PDF render still releases its loading task and does not claim pages are ready for review',async()=>{
 const h=harness(true);await assert.rejects(h.read(),/Synthetic render failure/);assert.deepEqual(h.counts(),{destroyed:1,rendered:0,cleaned:1,shown:0});
});


test('page review progress changes after checking and re-reviewing a page',()=>{
 const progress={textContent:''},context={pages:[{reviewed:false},{reviewed:true}],panel:{querySelector:()=>progress}};
 const runtime=vm.createContext({});
 vm.runInContext(source.slice(codeIndex(source,' function updatePageReviewStatus('),codeIndex(source,' function renderMetadata(')),runtime);
 runtime.updatePageReviewStatus(context);assert.match(progress.textContent,/1 of 2 pages checked/);
 context.pages[0].reviewed=true;runtime.updatePageReviewStatus(context);assert.match(progress.textContent,/All 2 pages checked.*review the details/);
 context.pages[1].reviewed=false;runtime.updatePageReviewStatus(context);assert.match(progress.textContent,/1 of 2 pages checked/);
});

test('oversized and unsupported replacements remove the previous reviewed pages and metadata before they can be saved',async()=>{
 for(const file of [{type:'application/pdf',size:13*1024*1024},{type:'text/plain',size:10}]){
  const h=harness();await h.read();h.context.pages[0].reviewed=true;assert.equal(h.context.sourceKind,'pdf');
  await assert.rejects(h.read(file),/No pages from this attempt are ready to save/);assert.equal(h.context.pages.length,0);assert.equal(h.context.sourceKind,null);assert.equal(h.closed(),1);assert.equal(h.nodes.get('#document-metadata').hidden,true);assert(h.nodes.get('#document-metadata').cleared>=2);
 }
});
test('a later PDF-page failure releases partial bitmaps and leaves no reviewable partial document',async()=>{
 const h=harness(true,{pages:2,failPage:2});await assert.rejects(h.read(),/Synthetic render failure/);assert.equal(h.context.pages.length,0);assert.equal(h.context.sourceKind,null);assert.equal(h.closed(),1);assert.equal(h.counts().destroyed,1);assert.equal(h.counts().shown,0);assert.equal(h.nodes.get('#document-metadata').hidden,true);
});
test('invalid image decoding leaves no stale pages and asks for another selection',async()=>{
 const h=harness(false,{imageError:true});await assert.rejects(h.read({type:'image/png',size:10}),/Choose the file again or try another copy/);assert.equal(h.context.pages.length,0);assert.equal(h.context.sourceKind,null);assert.equal(h.nodes.get('#document-metadata').hidden,true);
});
test('native input change captures the chosen file then clears the input so the same failed file can be selected again',async()=>{
 let handler,opened=[],pending;
 const file={type:'image/png',size:10},input={files:[file],value:'synthetic.png',addEventListener:(name,fn)=>{handler=fn;}},content={innerHTML:''},back={addEventListener(){}};
 const context={pages:[],panel:{querySelector:selector=>selector==='[data-document-content]'?content:selector==='#document-file'?input:back}};
 const runtime=vm.createContext({crypto:{randomUUID:()=> 'synthetic'},DOCUMENT_MAX_PAGES:8,busy:(_context,work)=>{pending=work();},readFile:async(_context,selected)=>{opened.push(selected);},renderArchive(){}});
 vm.runInContext(source.slice(codeIndex(source,' function renderIntake('),codeIndex(source,' async function readFile(')),runtime);
 runtime.renderIntake(context);handler({target:input});await pending;assert.equal(input.value,'');assert.equal(opened[0],file);input.value='synthetic.png';handler({target:input});await pending;assert.equal(opened.length,2);assert.equal(input.value,'');
});

function keyboardHarness(){
 const events={},undo={},check={checked:true,addEventListener(name,fn){this[name]=fn;}},status={textContent:''},progress={textContent:''};let invalidations=0,paints=0;
 const surface={beginPath(){},moveTo(){},lineTo(){},stroke(){},strokeRect(){}};
 const canvas={addEventListener(name,fn){events[name]=fn;},getContext:()=>surface,getBoundingClientRect:()=>({left:0,top:0,width:100,height:100}),setPointerCapture(){}};
 const nodes=new Map([['[data-document-page="0"]',canvas],['[data-document-reviewed="0"]',check],['[data-document-undo="0"]',undo],['#document-keyboard-status-0',status]]);undo.addEventListener=(name,fn)=>{undo[name]=fn;};
 const page={width:100,height:100,rectangles:[],reviewed:true},node={innerHTML:'',querySelector:selector=>nodes.get(selector)},context={pages:[page],busy:false,panel:{querySelector:selector=>selector==='#document-pages'?node:progress}};
 const runtime=vm.createContext({paint:()=>paints++,clearSuggestions:()=>invalidations++});vm.runInContext(source.slice(codeIndex(source,' function renderPages('),codeIndex(source,' function renderMetadata(')),runtime);runtime.renderPages(context);
 const key=(value,shiftKey=false)=>{let prevented=false;events.keydown({key:value,shiftKey,preventDefault(){prevented=true;}});return prevented;};
 return {page,context,node,events,key,undo,check,status,invalidations:()=>invalidations,paints:()=>paints};
}
test('keyboard redaction uses clamped coordinates, commits a black rectangle and requires fresh page review',()=>{
 const h=keyboardHarness();assert.match(h.node.innerHTML,/tabindex="0" role="application"/);assert.match(h.node.innerHTML,/Space.*Enter.*Escape.*Tab/);h.events.focus();h.key('ArrowLeft');h.key('ArrowUp');h.key(' ');h.key('ArrowRight');h.key('ArrowRight');h.key('ArrowDown');h.key('ArrowDown');h.key('ArrowRight',true);h.key('Enter');
 assert.deepEqual(JSON.parse(JSON.stringify(h.page.rectangles)),[{x:0,y:0,width:5,height:4}]);assert.equal(h.page.reviewed,false);assert.equal(h.check.checked,false);assert.equal(h.invalidations(),1);assert.match(h.status.textContent,/Check the page again/);assert.equal(h.key('Tab'),false);
 h.undo.click();assert.equal(h.page.rectangles.length,0);assert.equal(h.page.reviewed,false);assert.equal(h.invalidations(),2);
});
test('cancelled or interrupted keyboard selections never add redactions and busy work blocks edits',()=>{
 const h=keyboardHarness();h.key(' ');h.key('ArrowRight');h.key('Escape');h.key('Enter');assert.equal(h.page.rectangles.length,0);assert.equal(h.page.reviewed,true);
 h.key(' ');h.key('ArrowRight');h.events.blur();h.key('Enter');assert.equal(h.page.rectangles.length,0);
 h.context.busy=true;h.key(' ');h.key('ArrowRight');h.key('Enter');assert.equal(h.page.rectangles.length,0);assert.equal(h.invalidations(),0);
});
test('pointer and keyboard paths share rectangle validation and neither can silently retain earlier page approval',()=>{
 const h=keyboardHarness();h.events.pointerdown({clientX:10,clientY:20,pointerId:1});h.events.pointerup({clientX:30,clientY:40});assert.deepEqual(JSON.parse(JSON.stringify(h.page.rectangles)),[{x:10,y:20,width:20,height:20}]);assert.equal(h.page.reviewed,false);assert.equal(h.invalidations(),1);
});

test('a disposed file operation cannot unlock a newer document operation; reset releases only the old owner',async()=>{
 let locked=false;const states=[],runtime=vm.createContext({setBusy:value=>{locked=value;states.push(value);},error(){}});
 const reset=source.slice(codeIndex(source,' function reset('),codeIndex(source," document.querySelector('#dialog')"));
 const busy=source.slice(codeIndex(source,' async function busy('),codeIndex(source,' function open('));
 vm.runInContext('let active=null,epoch=0,busyOwner=null;const current=context=>active===context&&context.epoch===epoch&&context.panel.isConnected;'+reset+busy+';function select(context){active=context;context.epoch=epoch;}',runtime);
 const panel=()=>({isConnected:true,querySelectorAll:()=>[{disabled:false}]}),a={panel:panel(),pages:[]},b={panel:panel(),pages:[]};let finishA,finishB;
 runtime.select(a);const first=runtime.busy(a,()=>new Promise(resolve=>{finishA=resolve;}));assert.equal(locked,true);
 runtime.reset();assert.equal(locked,false);runtime.select(b);const second=runtime.busy(b,()=>new Promise(resolve=>{finishB=resolve;}));assert.equal(locked,true);
 finishA();await first;assert.equal(locked,true);assert.equal(b.busy,true);assert.deepEqual(states,[true,false,true]);
 finishB();await second;assert.equal(locked,false);assert.deepEqual(states,[true,false,true,false]);
 let staleRan=false;await runtime.busy(a,async()=>{staleRan=true;});assert.equal(staleRan,false);assert.equal(locked,false);
});

const tick=()=>new Promise(setImmediate);
test('a stalled PDF load times out and releases its task without awaiting stalled destruction',async()=>{
 const h=harness(false,{loadPromise:new Promise(()=>{}),destroyPromise:new Promise(()=>{})});
 const pending=h.read(), rejected=assert.rejects(pending,/took too long/);await tick();h.timeout();await rejected;
 assert.equal(h.counts().destroyed,1);assert.equal(h.counts().shown,0);assert.equal(h.context.pages.length,0);assert(!h.hasTimer());
});
test('a stalled PDF render times out, cancels rendering and destroys loading resources',async()=>{
 let failRender;const h=harness(false,{renderPromise:new Promise((_,reject)=>{failRender=reject;})});
 const pending=h.read(),rejected=assert.rejects(pending,/took too long/);await tick();h.timeout();await rejected;
 assert.equal(h.cancelled(),1);assert.equal(h.counts().destroyed,1);assert.equal(h.counts().shown,0);
 failRender(new Error('Synthetic late rendering cancellation'));await tick();assert.equal(h.counts().cleaned,1);assert(!h.hasTimer());
});
test('session or modal reset cancels parsing and cannot restore pages when the old loading task settles',async()=>{
 let finish;const h=harness(false,{loadPromise:new Promise(resolve=>{finish=resolve;})});
 const pending=h.read(),rejected=assert.rejects(pending,/cancelled/);await tick();h.reset();await rejected;
 assert.equal(h.counts().destroyed,1);finish({numPages:1,getPage(){throw new Error('Disposed PDF must not render');}});await tick();
 assert.equal(h.counts().shown,0);assert.equal(h.context.pages.length,0);assert(!h.hasTimer());
});
test('a bitmap completing after reset is closed and never displayed',async()=>{
 let finish,closed=0;const h=harness(false,{bitmapPromise:new Promise(resolve=>{finish=resolve;})});
 const pending=h.read(),rejected=assert.rejects(pending,/cancelled/);await tick();h.reset();await rejected;
 finish({width:100,height:120,close(){closed++;}});await tick();
 assert.equal(closed,1);assert.equal(h.counts().shown,0);assert.equal(h.context.pages.length,0);
});
test('a replaced PDF cannot erase the newer image even if the old parser rejects later',async()=>{
 let reject;const h=harness(false,{loadPromise:new Promise((_,fail)=>{reject=fail;})});
 const old=h.read(),oldRejected=assert.rejects(old,/cancelled/);await tick();
 await h.read({type:'image/png',size:10});await oldRejected;
 assert.equal(h.context.pages.length,1);assert.equal(h.context.sourceKind,'image');assert.equal(h.counts().shown,2);
 reject(new Error('Synthetic late parser failure'));await tick();
 assert.equal(h.context.pages.length,1);assert.equal(h.context.sourceKind,'image');assert.equal(h.closed(),0);
});
