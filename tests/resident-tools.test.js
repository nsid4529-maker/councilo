import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {RESIDENT_TOOLS,residentToolFields,prepareResidentTool} from '../dist/resident-tools-model.js';
const asOf='2026-12-07';
const prepare=(council,topic,input)=>prepareResidentTool(council,topic,input,{asOf});

test('all nine specialist groups work without an account for both checked councils',()=>{
  assert.equal(RESIDENT_TOOLS.length,9);
  for(const council of ['newham','southwark'])for(const [topic,input] of [
    ['payment',{mode:'missing',date:'2026-12-01',amount:'252.50',reference:'SYNTHETIC'}],
    ['payment',{mode:'direct-debit',preferredDay:'15'}],['band',{mode:'pending'}],
    ['band',{mode:'challenge',stage:'formal-decision'}],['complaint',{stage:'not-contacted',reason:'Synthetic unanswered enquiry'}],
    ['property',{mode:'premium',use:'empty-unfurnished'}],['property',{mode:'liability',tenure:'room'}],
    ['disability',{mode:'smi'}],['disability',{mode:'property',extraRoom:'yes'}],['message',{link:'https://example.test'}],
    ['bereavement',{}],['care-leaver',{ageBand:'18-24',careLeaver:'yes'}],['other-support',{}]
  ]){
    const value=prepare(council,topic,input);assert(value.title);assert(value.paragraphs.length>=2);assert(value.links.length);
    assert(value.paragraphs.includes('Nothing has been sent. This preparation does not change a bill, payment, notice date or recovery action.'));
    for(const route of value.links)assert(['https:','tel:'].includes(new URL(route.url).protocol));
  }
});
test('bereavement support reuses the reviewed request without implying a death report or estate authority',()=>{
  for(const council of ['newham','southwark']){
    const plain=prepare(council,'bereavement',{});
    assert(plain.paragraphs.some(text=>text.includes('not a death report')));
    assert(plain.paragraphs.some(text=>text.includes('Ask the council who can notify')));
    assert.doesNotMatch(plain.draft,/I am dealing with a bereavement/);
    assert.match(plain.draft,/not treating this request as a recovery pause/);
    const disclosed=prepare(council,'bereavement',{home:'empty',authority:'helper',mentionBereavement:'yes'});
    assert.match(disclosed.draft,/I am dealing with a bereavement/);
    assert(disclosed.paragraphs.some(text=>text.includes('Do not claim to be the executor')));
    assert(disclosed.links.some(link=>link.url.startsWith('https://www.'+council+'.gov.uk/')));
    assert(residentToolFields(council,'bereavement').every(field=>field.type==='select'));
    assert.throws(()=>prepare(council,'bereavement',{deceasedName:'PRIVATE'}));
    assert.throws(()=>prepare(council,'bereavement',{authority:'verified-executor'}));
    const stale=prepareResidentTool(council,'bereavement',{}, {asOf:'2028-01-01'});
    assert.equal(stale.draft,'');assert(stale.paragraphs.some(text=>text.includes('Source review is due')));
  }
});
test('missing payments produce exact trace facts while DD requests never pretend to change a mandate',()=>{
  const missing=prepare('newham','payment',{mode:'missing',date:'2026-12-01',amount:'252.50',reference:'SYNTHETIC-REF'});
  assert.match(missing.draft,/2026-12-01 for £252.50/);assert.match(missing.draft,/SYNTHETIC-REF/);
  assert.match(missing.draft,/No payment evidence is attached/);assert(missing.checklist.some(t=>t.includes('redacted payment proof')));
  const dd=prepare('southwark','payment',{mode:'direct-debit',preferredDay:'31',reason:'Synthetic payday'});
  assert.match(dd.draft,/day 31/);assert.match(dd.draft,/does not authorise a new bank mandate/);
  for(const input of [{date:'2026-02-30',amount:'1'},{date:'2027-01-01',amount:'1'},{date:'2026-12-01',amount:'1e3'},
    {date:'2026-12-01',amount:'-10'},{date:'2026-12-01',amount:'0'},{date:'2026-12-01',amount:'1.999'}])
    assert.throws(()=>prepare('newham','payment',{mode:'missing',...input}));
  for(const preferredDay of ['0','32','1.5','1e1',''])assert.throws(()=>prepare('newham','payment',{mode:'direct-debit',preferredDay}));
});
test('band and complaint stages reuse distinct reviewed routes rather than promising an award',()=>{
  const unknownBand=prepare('newham','band',{mode:'challenge'});
  assert(!unknownBand.title.includes('Use the Valuation Office band challenge route'));
  const unknownComplaint=prepare('newham','complaint',{reason:'Synthetic delay'});
  assert.match(unknownComplaint.draft,/unsure which complaint stage/);
  assert(!unknownComplaint.draft.includes('Please treat this as a complaint'));
  const early=prepare('newham','band',{mode:'challenge',stage:'not-requested'});
  const decision=prepare('newham','band',{mode:'challenge',stage:'formal-decision'});
  assert.notDeepEqual(early.links,decision.links);assert(decision.links.some(x=>x.url.includes('valuationtribunal')));
  const pending=prepare('newham','band',{mode:'pending'});assert(pending.paragraphs.some(t=>t.includes('provisional')));
  const south=prepare('southwark','band',{mode:'pending'});assert(south.paragraphs.some(t=>t.includes('No provisional-band scheme')));
  const complaint=prepare('southwark','complaint',{stage:'not-contacted',reason:'Synthetic delay',outcome:'Explain the delay'});
  assert.match(complaint.draft,/Synthetic delay/);assert.match(complaint.draft,/Explain the delay/);
  const final=prepare('southwark','complaint',{stage:'final-response',reason:'Synthetic unresolved handling'});
  assert(final.links.some(x=>x.url.includes('lgo.org.uk')));assert.match(final.draft,/does not establish the complaint history/);
});
test('liability, premium and disability preparation preserve limits and do not request sensitive evidence',()=>{
  const liability=prepare('newham','property',{mode:'liability',tenure:'room'});
  assert(liability.paragraphs.some(t=>t.includes('whole unpaid Council Tax bill')));assert.match(liability.draft,/Separate room tenancies/);
  const premium=prepare('newham','property',{mode:'premium',use:'empty-unfurnished',emptySince:'2025-12-01'});
  assert.match(premium.draft,/rather than treating my purchase as a fresh empty period/);
  assert(premium.paragraphs.some(t=>t.includes('no premium date has been calculated')));
  const smi=prepare('newham','disability',{mode:'smi'});assert.match(smi.draft,/No medical or benefit evidence is attached/);
  assert(smi.paragraphs.some(t=>t.includes('diagnosis alone does not establish entitlement')));
  const feature=prepare('southwark','disability',{mode:'property',extraRoom:'yes',extraFacility:'no',wheelchairSpace:'unknown'});
  assert(feature.paragraphs.some(t=>t.includes('not a decision that you qualify')));
  assert(residentToolFields('newham','disability','smi').every(f=>f.type==='select'));
});
test('unknown councils, hidden private fields, malformed dates and stale sources fail closed',()=>{
  assert.throws(()=>prepare('lambeth','band',{mode:'pending'}));assert.throws(()=>prepare('newham','unknown',{}));
  assert.throws(()=>prepare('newham','disability',{mode:'smi',diagnosis:'PRIVATE'}));
  assert.throws(()=>prepare('newham','property',{mode:'premium',emptySince:'2026-02-30'}));
  assert.throws(()=>prepare('newham','complaint',{stage:'not-contacted',reason:'x'.repeat(1001)}));
  for(const [topic,input] of [['payment',{mode:'direct-debit',preferredDay:'5'}],['band',{mode:'pending'}],
    ['property',{mode:'premium'}],['disability',{mode:'smi'}]]){
    const value=prepareResidentTool('newham',topic,input,{asOf:'2028-01-01'});assert.equal(value.draft,'');
    assert(value.paragraphs.some(t=>/fresh review/.test(t)));
  }
});
test('message check never returns the incoming URL as a route or a guarantee of safety',()=>{
  for(const link of ['https://www.newham.gov.uk/pay','https://newham.gov.uk.example.test/pay','https://newham.gov.uk@evil.test',
    'javascript:alert(1)','https://short.example.test/abc']){
    const result=prepare('newham','message',{link});assert(result.links.every(x=>x.url!==link));
    assert(result.paragraphs.some(x=>x.includes('does not prove')));assert.equal(result.draft,'');
  }
});

const source=await readFile(new URL('../dist/resident-tools.js',import.meta.url),'utf8');
function harness(){
  class Node{
    constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.value='';this.textContent='';}
    append(...items){this.children.push(...items);if(this.tag==='select' && !this.value)this.value=this.children[0]?.value || '';}
    replaceChildren(...items){this.children=items;}
    setAttribute(key,value){this[key]=value;}
    addEventListener(kind,fn){this.listeners[kind]=fn;}
    focus(){} scrollIntoView(){} select(){}
  }
  const root=new Node('section'),copied=[];let backs=0;
  const context={RESIDENT_TOOLS,residentToolFields,prepareResidentTool:(c,t,v)=>prepare(c,t,JSON.parse(JSON.stringify(v))),
    document:{createElement:tag=>new Node(tag)},navigator:{clipboard:{writeText:async value=>copied.push(value)}},URL,root,
    back:()=>backs++};
  vm.runInNewContext(source.replace(/^import .*?;\n/gm,'').replace('export function','function')+
    '\nvar tool=initResidentTools({root,onBack:back});',context);
  const all=()=>{const output=[];const visit=n=>{output.push(n);n.children.forEach(visit);};visit(root);return output;};
  const get=id=>all().find(n=>n.id===id);
  const fire=(el,kind)=>el.listeners[kind]?.({preventDefault(){}});
  const choose=(id,value)=>{get(id).value=value;fire(get(id),'change');};
  return {root,all,get,fire,choose,controller:context.tool,copied,backs:()=>backs};
}
test('anonymous tool UI prepares, copies only on request, clears stale results and retains answers on reopen',async()=>{
  const h=harness();h.controller.open({councilId:'newham',topic:'payment'});
  h.get('tool-date').value='2026-12-01';h.get('tool-amount').value='252';
  const form=h.all().find(n=>n.tag==='form');h.fire(form,'submit');assert(h.get('tool-draft').value.includes('£252.00'));
  assert.equal(h.copied.length,0);await h.fire(h.all().find(n=>n.textContent==='Copy this draft'),'click');assert.equal(h.copied.length,1);
  h.controller.open({councilId:'southwark'});assert.equal(h.get('tool-council').value,'newham');assert.equal(h.get('tool-amount').value,'252');
  h.fire(form,'input');assert.equal(h.get('tool-draft'),undefined);
  h.fire(h.all().find(n=>n.textContent==='Back'),'click');assert.equal(h.backs(),1);
  h.controller.clear();assert.equal(h.get('tool-council').value,'');assert.equal(h.get('tool-amount'),undefined);
});
test('anonymous UI changes mode and council without retaining another case draft',()=>{
  const h=harness();h.controller.open({councilId:'newham',topic:'payment'});
  h.choose('tool-mode','direct-debit');assert(h.get('tool-preferredDay'));assert.equal(h.get('tool-date'),undefined);
  h.get('tool-preferredDay').value='15';h.fire(h.all().find(n=>n.tag==='form'),'submit');assert(h.get('tool-draft'));
  h.choose('tool-council','southwark');assert.equal(h.get('tool-draft'),undefined);assert(h.get('tool-date'));
  assert(!/fetch\(|localStorage|sessionStorage|innerHTML|postMessage/.test(source));
  h.choose('tool-topic','complaint');assert.equal(h.get('tool-stage').value,'unknown');
});
test('a direct bereavement plan action opens the requested tool after another preparation',()=>{
  const h=harness();h.controller.open({councilId:'newham',topic:'payment'});
  h.get('tool-date').value='2026-12-01';h.get('tool-amount').value='252';
  h.fire(h.all().find(n=>n.tag==='form'),'submit');assert(h.get('tool-draft'));
  h.controller.open({councilId:'southwark',topic:'bereavement'});
  assert.equal(h.get('tool-council').value,'southwark');assert.equal(h.get('tool-topic').value,'bereavement');
  assert.equal(h.get('tool-draft'),undefined);assert.equal(h.get('tool-amount'),undefined);
  assert.equal(h.get('tool-mentionBereavement').value,'no');
  h.fire(h.all().find(n=>n.tag==='form'),'submit');assert.match(h.get('tool-draft').value,/Southwark/);
  h.choose('tool-home','occupied');h.controller.open({councilId:'southwark',topic:'bereavement'});
  assert.equal(h.get('tool-home').value,'occupied');
});

test('Newham band challenge plainly retains payment obligations with its own reviewed source',()=>{
  const result=prepare('newham','band',{mode:'challenge',stage:'not-requested'});
  assert.match(result.paragraphs[0],/^Keep paying your Council Tax bill while the band challenge/);
  assert(result.links.some(link=>link.url==='https://www.newham.gov.uk/council-tax/council-tax-bands-charges-appeals/2'));
  assert.equal(result.checked,'2026-12-07');
  const south=prepare('southwark','band',{mode:'challenge',stage:'not-requested'});
  assert(south.paragraphs.some(text=>text===result.paragraphs[0]));
  assert(south.links.some(link=>link.url==='https://www.southwark.gov.uk/council-tax/how-much/bands-and-charges'));
  assert(!south.links.some(link=>link.url.includes('newham.gov.uk')));
  const stale=prepareResidentTool('newham','band',{mode:'challenge',stage:'not-requested'},{asOf:'2027-02-01'});
  assert(!stale.paragraphs.includes(result.paragraphs[0]));
});

test('care-leaver tool reuses reviewed scope without care records or automatic awards',()=>{
  for(const council of ['newham','southwark']){
    assert(residentToolFields(council,'care-leaver').every(f=>f.type==='select'));
    const value=prepare(council,'care-leaver',{ageBand:'18-24',careLeaver:'yes'});
    assert.equal(value.draft,'');assert(value.paragraphs.some(p=>/not confirmation|does not confirm/.test(p)));
    assert(value.links.some(l=>l.url.includes(council+'.gov.uk')));
    assert.throws(()=>prepare(council,'care-leaver',{ageBand:'18-24',careLeaver:'yes',careRecords:'PRIVATE'}));
    const stale=prepareResidentTool(council,'care-leaver',{ageBand:'18-24',careLeaver:'yes'},{asOf:'2027-02-01'});
    assert(stale.paragraphs.some(p=>/needs review/.test(p)));assert.equal(stale.checklist.length,0);
  }
  const south=prepare('southwark','care-leaver',{ageBand:'18-24',careLeaver:'yes'});
  assert(south.paragraphs.some(p=>p.includes('100%')));assert(south.paragraphs.some(p=>p.includes('scope is not resolved')));
  assert(prepare('southwark','care-leaver',{}).paragraphs.some(p=>p.includes('skip either question')));
});

test('other Southwark support separates refund and death routes without collecting documents',()=>{
  assert.deepEqual(residentToolFields('southwark','other-support'),[]);
  const value=prepare('southwark','other-support',{});
  assert.equal(value.draft,'');assert(value.paragraphs.some(p=>p.includes('do not confirm eligibility')));
  assert.equal(value.links.filter(l=>l.label.startsWith('Refund:')).length,3);
  assert.equal(value.links.filter(l=>l.label.startsWith('Death:')).length,2);
  assert(value.links.some(l=>l.label.includes('Landlord or managing agent')));
  assert.throws(()=>prepare('southwark','other-support',{bankAccount:'PRIVATE'}));
  assert(prepare('newham','other-support',{}).links.every(l=>!l.url.includes('southwark')));
  const stale=prepareResidentTool('southwark','other-support',{}, {asOf:'2027-01-07'});
  assert.equal(stale.links.length,1);assert(stale.paragraphs.some(p=>p.includes('fresh review')));
});
