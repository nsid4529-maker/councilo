import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {billChargePence, billComparisonFacts, buildComparisonLetter} from '../dist/bill-check-ui.js';
import {compareCouncilTaxBill} from '../dist/bill-check.js';
import {COUNCILS} from '../dist/councils.js';
import {billComparisonSuggestions} from '../dist/free-check-bill.js';
import {councilLetterDelivery} from '../dist/council-letter-delivery.js';
const source = await readFile(new URL('../dist/bill-check-ui.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../dist/free-check.html', import.meta.url), 'utf8');
function harness({confirm = () => true, read = async () => ({text:'Newham Council Tax\nTax year: 2026/27\nBand: C\nCouncil Tax charge: £1800.00\n' +
  'Charged from: 01/04/2026\nCharged to: 31/03/2027\nAccount reference: SYNTHETIC-123'})} = {}) {
  const nodes = new Map(), copied = [];
  class Node {
    constructor(tag='div') {this.tag=tag; this.value=''; this.checked=false; this.children=[]; this.listeners={};}
    set id(value) {this._id=value; nodes.set('#'+value,this);} get id() {return this._id;}
    addEventListener(type, fn) {this.listeners[type]=fn;}
    replaceChildren(...items) {this.children=items;}
    append(...items) {this.children.push(...items);}
    focus() {this.focused=true;} scrollIntoView() {} select() {this.selected=true;}
    reset() {for(const n of nodes.values()){n.value='';n.checked=false;}}
  }
  for (const [,id] of html.matchAll(/\bid="(bill-[^"]+)"/g)) nodes.set('#'+id,new Node());
  for (const id of ['bill-import-controls','bill-letter-controls']) if(!nodes.has('#'+id)) nodes.set('#'+id,new Node());
  const root={querySelector:selector=>nodes.get(selector)};
  const context={COUNCILS,readLocalBill:read,billComparisonSuggestions,councilLetterDelivery,
    compareCouncilTaxBill:input=>compareCouncilTaxBill(JSON.parse(JSON.stringify(input)),COUNCILS[input.councilId],'2026-12-07'),
    document:{createElement:tag=>new Node(tag)}, window:{confirm}, navigator:{clipboard:{writeText:async value=>copied.push(value)}}, root};
  vm.runInNewContext(source.replace(/^import .*?;\n/gm,'').replaceAll('export function','function')+'\nvar controller=initBillCheck({root});',context);
  const n=id=>nodes.get('#'+id), fire=(id,type)=>n(id).listeners[type]({preventDefault(){}});
  const fill=(changes={})=>{
    const defaults={'bill-council':'newham','bill-year':'2026/27','bill-band':'D','bill-charge':'1944.23',
      'bill-from':'2026-04-01','bill-to':'2027-03-31','bill-adjustment':'none'};
    for(const [id,value] of Object.entries({...defaults,...changes})) n(id).value=value;
    n('bill-scope').checked=true;
  };
  return {n,fire,fill,copied,controller:context.controller};
}
test('pound inputs parse strictly without silently dropping pennies, signs or separators',()=>{
  for (const [raw,pence] of [['0',0],['£ 1,234.56',123456],[' 42.5 ',4250],['10000000',1e9]]) assert.equal(billChargePence(raw),pence);
  for(const raw of ['', '-1','1e3','1,23','1.234','NaN','Infinity','1 234','0.001','10000000.01','<script>1</script>']) assert.throws(()=>billChargePence(raw));
});
test('comparison displays pounds and arithmetic, with council routes usable before entering figures',()=>{
  const h=harness(); h.controller.open({councilId:'newham',household:'one-adult'});
  assert.equal(h.n('bill-single-scenario').checked,true);
  const routes=h.n('bill-council-actions').children.filter(x=>x.tag==='a');
  assert.equal(routes.length,2); assert(routes.every(x=>x.href.startsWith('https://')));
  assert.equal(routes[0].href,COUNCILS.newham.householdGuidance.sources.single.url);
  h.fill(); h.fire('bill-check-form','submit');
  assert.equal(h.n('bill-check-result').hidden,false);
  assert.match(h.n('bill-result-title').textContent,/arithmetic matches/);
  const text=h.n('bill-result-lines').children.map(x=>x.textContent).join(' ');
  assert.match(text,/£1,944.23 × 365 ÷ 365/); assert.match(text,/£486.06 less/);
  assert.match(text,/not an award/); assert.match(h.n('bill-query').value,/not a confirmed overpayment or refund/);
  assert.equal(h.n('bill-result-source').children[0].href,COUNCILS.newham.annualCharges.years['2026/27'].source.url);
});
test('explicit council switch clears the old bill, result and private letter after confirmation',()=>{
  let confirmations = 0;
  const h = harness({confirm:() => {confirmations++; return true;}});
  h.controller.open({councilId:'newham',household:'one-adult'});
  h.fill(); h.fire('bill-check-form','submit');
  h.n('bill-letter-name').value = 'Synthetic Resident'; h.n('bill-letter-reference').value = 'SYNTHETIC-123';
  h.fire('bill-letter-prepare','click'); assert(h.n('bill-letter-output').value.includes('Newham'));
  assert.equal(h.controller.open({councilId:'southwark',household:'multiple-adults'}),true);
  assert.equal(confirmations,1); assert.equal(h.n('bill-council').value,'southwark');
  assert.equal(h.n('bill-single-scenario').checked,false);
  for (const id of ['bill-year','bill-band','bill-charge','bill-from','bill-to','bill-query','bill-letter-name','bill-letter-reference','bill-letter-output'])
    assert.equal(h.n(id).value,'',id);
  assert.equal(h.n('bill-check-result').hidden,true); assert.equal(h.n('bill-letter-copy').disabled,true);
  assert(h.n('bill-council-actions').children.some(item => item.href === COUNCILS.southwark.contact));
  h.fill({'bill-council':'southwark','bill-charge':'1967.26'}); h.fire('bill-check-form','submit');
  assert.match(h.n('bill-query').value,/Southwark/); assert.match(h.n('bill-result-title').textContent,/arithmetic matches/);
});
test('cancelled council switch preserves the existing comparison and history resume never resets it',()=>{
  let confirmations = 0;
  const h = harness({confirm:() => {confirmations++; return false;}});
  h.controller.open({councilId:'newham',household:'one-adult'}); h.fill(); h.fire('bill-check-form','submit');
  const query = h.n('bill-query').value;
  assert.equal(h.controller.open({councilId:'southwark',household:'multiple-adults'}),false);
  assert.equal(confirmations,1); assert.equal(h.n('bill-council').value,'newham');
  assert.equal(h.n('bill-charge').value,'1944.23'); assert.equal(h.n('bill-query').value,query);
  assert.equal(h.n('bill-single-scenario').checked,true); assert.equal(h.n('bill-check-result').hidden,false);
  assert.equal(h.controller.open(),true);
  assert.equal(h.controller.open({councilId:'newham',household:'one-adult'}),true);
  assert.equal(confirmations,1); assert.equal(h.n('bill-query').value,query);
});
test('a changed household invalidates the old illustration without throwing away the bill',()=>{
  const h = harness({confirm:() => {throw new Error('No council change needs confirming');}});
  h.controller.open({councilId:'newham',household:'one-adult'}); h.fill(); h.fire('bill-check-form','submit');
  h.controller.open({councilId:'newham',household:'multiple-adults'});
  assert.equal(h.n('bill-single-scenario').checked,false); assert.equal(h.n('bill-check-result').hidden,true);
  assert.equal(h.n('bill-charge').value,'1944.23'); assert.equal(h.n('bill-year').value,'2026/27');
  assert.equal(h.n('bill-query').value,'');
  h.fire('bill-check-form','submit');
  assert(!h.n('bill-result-lines').children.some(item => item.textContent.includes('separate illustration')));
  h.n('bill-single-scenario').checked = true;
  h.controller.open(); h.controller.open({councilId:'newham',household:'multiple-adults'});
  assert.equal(h.n('bill-single-scenario').checked,true, 'same-context navigation preserves a manual scenario choice');
});
test('confirmed council switch rejects late PDF proposals and errors from the former council',async()=>{
  for (const fail of [false,true]) {
    let resolve, reject;
    const h = harness({read:() => new Promise((ok,no) => {resolve=ok; reject=no;})});
    h.controller.open({councilId:'newham'}); h.n('bill-import-file').files = [{}];
    const pending = h.fire('bill-import-file','change');
    assert.equal(h.controller.open({councilId:'southwark'}),true);
    if (fail) reject(new Error('Synthetic old council PDF error'));
    else resolve({text:'Newham Council Tax\nTax year: 2026/27\nBand: C\nCouncil Tax charge: £1800.00'});
    await pending;
    assert.equal(h.n('bill-council').value,'southwark'); assert.equal(h.n('bill-import-status').textContent,'');
    assert.equal(h.n('bill-import-review').children.length,0); assert.equal(h.n('bill-import-use').disabled,true);
  }
});
test('mismatch and alternative dates are separate comparisons and not a refund promise',()=>{
  const h=harness(); h.controller.open({councilId:'southwark'});
  h.fill({'bill-council':'southwark','bill-charge':'2200','bill-proposed-from':'2026-05-01','bill-proposed-to':'2027-03-31'});
  h.fire('bill-check-form','submit'); assert.equal(h.n('bill-check-result').hidden,false);
  assert.match(h.n('bill-result-title').textContent,/£232.74 above/);
  const text=h.n('bill-result-lines').children.map(x=>x.textContent).join(' ');
  assert.match(text,/Alternative period/); assert.match(text,/moving dates alone do not establish liability/);
  assert(!text.includes('single-person discount applies'));
});
test('existing discount is applied once and conditional scenario is never shown as another saving',()=>{
  const h=harness(); h.controller.open({councilId:'newham',household:'one-adult'});
  h.fill({'bill-charge':'1458.17','bill-adjustment':'single-person'}); h.fire('bill-check-form','submit');
  assert.match(h.n('bill-result-title').textContent,/arithmetic matches/);
  const text=h.n('bill-result-lines').children.map(x=>x.textContent).join(' ');
  assert.match(text,/× 0.75/); assert.match(text,/not been subtracted again/); assert(!text.includes('less. This is'));
  assert.match(html,/25% single-person discount for the whole billed period/);
});
test('unknown adjustments, refused comparable scope, one missing alternative date and malformed values refuse comparison',()=>{
  for(const kind of ['unknown','scope','date','amount','council']) {
    const h=harness(); h.controller.open({councilId:'newham'}); h.fill();
    if(kind==='unknown')h.n('bill-adjustment').value='unknown';
    if(kind==='scope')h.n('bill-scope').checked=false;
    if(kind==='date')h.n('bill-proposed-from').value='2026-05-01';
    if(kind==='amount')h.n('bill-charge').value='1e3';
    if(kind==='council')h.n('bill-council').value='lambeth';
    h.fire('bill-check-form','submit'); assert.equal(h.n('bill-check-result').hidden,true,kind);
    assert(h.n('bill-check-error').textContent.length>0,kind); assert.equal(h.n('bill-query').value,'');
  }
});
test('editing invalidates old calculations and copying requires an explicit click on a current result',async()=>{
  const h=harness(); h.controller.open({councilId:'newham'}); h.fill(); h.fire('bill-check-form','submit');
  assert.equal(h.copied.length,0); await h.fire('bill-copy-query','click'); assert.equal(h.copied.length,1);
  h.n('bill-charge').value='2100'; h.fire('bill-check-form','input');
  assert.equal(h.n('bill-check-result').hidden,true); assert.equal(h.n('bill-query').value,'');
  assert.equal(h.n('bill-result-lines').children.length,0);
  await h.fire('bill-copy-query','click'); assert.equal(h.copied.length,1);
  h.controller.clear(); assert.equal(h.n('bill-charge').value,'');
});
test('facts retain an exact matched comparison without asserting the bill is correct',()=>{
  const result=compareCouncilTaxBill({councilId:'newham',taxYear:'2026/27',band:'D',from:'2026-04-01',to:'2027-03-31',chargePence:194423,adjustment:'none',comparisonConfirmed:true},COUNCILS.newham,'2026-12-07');
  const facts=billComparisonFacts(result,'Newham'); assert.match(facts.title,/for these inputs/);
  assert(!facts.query.includes('bill is correct')); assert.match(facts.query,/not liability or entitlement/);
});

test('PDF proposals require review and never confirm a discount or comparable charge automatically',async()=>{
  const h=harness(); h.controller.open({councilId:'newham'}); h.fill();
  h.n('bill-import-file').files=[{name:'synthetic.pdf'}]; await h.fire('bill-import-file','change');
  assert.equal(h.n('bill-band').value,'D'); assert.equal(h.n('bill-charge').value,'1944.23');
  h.fire('bill-import-use','click'); assert.match(h.n('bill-import-status').textContent,/tick the review box/);
  h.n('bill-import-reviewed').checked=true; h.fire('bill-import-use','click');
  assert.equal(h.n('bill-band').value,'C'); assert.equal(h.n('bill-charge').value,'1800.00');
  assert.equal(h.n('bill-from').value,'2026-04-01'); assert.equal(h.n('bill-to').value,'2027-03-31');
  assert.equal(h.n('bill-letter-reference').value,'SYNTHETIC-123');
  assert.equal(h.n('bill-scope').checked,false); assert.equal(h.n('bill-adjustment').value,'unknown');
  assert.equal(h.n('bill-check-result').hidden,true);
});
test('late PDF proposals cannot overwrite edits, a council switch, or a restarted comparison',async()=>{
  for(const change of ['edit','council','clear']) {
    let finish; const h=harness({read:()=>new Promise(resolve=>{finish=resolve;})});
    h.controller.open({councilId:'newham'}); h.fill(); h.n('bill-import-file').files=[{}];
    const pending=h.fire('bill-import-file','change');
    if(change==='edit'){h.n('bill-charge').value='77';h.fire('bill-check-form','input');}
    if(change==='council'){h.n('bill-council').value='southwark';h.fire('bill-council','change');}
    if(change==='clear')h.controller.clear();
    finish({text:'Newham Council Tax\nBand: H'}); await pending;
    assert.equal(h.n('bill-import-review').children.length,0,change);
    assert.equal(h.n('bill-import-use').disabled,true,change);
  }
});
test('letter requires identifying details, includes current comparison and council route, and edits revoke its output',async()=>{
  const h=harness(); h.controller.open({councilId:'newham'}); h.fill({'bill-charge':'2000'});h.fire('bill-check-form','submit');
  h.fire('bill-letter-prepare','click'); assert.match(h.n('bill-letter-status').textContent,/Letter not ready/);
  assert.equal(h.n('bill-letter-copy').disabled,true);assert.equal(h.n('bill-letter-output').value,'');
  h.n('bill-letter-name').value='Synthetic Resident';h.n('bill-letter-reference').value='SYNTHETIC-123';h.fire('bill-letter-prepare','click');
  assert.match(h.n('bill-letter-output').value,/£55.77 above/);assert.match(h.n('bill-letter-output').value,/Synthetic Resident/);
  assert.match(h.n('bill-letter-output').value,/Where to send this:/);
  assert(h.n('bill-letter-output').value.includes(COUNCILS.newham.contact));
  await h.fire('bill-letter-copy','click'); assert.equal(h.copied.length,1);
  h.n('bill-letter-name').value='Changed';h.fire('bill-letter-name','input');
  assert.equal(h.n('bill-letter-output').value,'');assert.equal(h.n('bill-letter-download').disabled,true);
  h.fire('bill-letter-prepare','click');h.n('bill-charge').value='2100';h.fire('bill-check-form','input');
  assert.equal(h.n('bill-letter-output').value,'');assert.equal(h.n('bill-letter-destination').children.length,0);
  h.n('bill-council').value='southwark';h.fire('bill-council','change');assert.equal(h.n('bill-letter-reference').value,'');
});
test('letter refuses stale council context and injected or overlong identity fields',()=>{
  const result=compareCouncilTaxBill({councilId:'newham',taxYear:'2026/27',band:'D',from:'2026-04-01',to:'2027-03-31',
    chargePence:194423,adjustment:'none',comparisonConfirmed:true},COUNCILS.newham,'2026-12-07');
  assert.throws(()=>buildComparisonLetter(result,'southwark',{}));
  for(const details of [{fullName:'x\nInjected'}, {fullName:'x'.repeat(121)}, {secret:'private'}, []])
    assert.throws(()=>buildComparisonLetter(result,'newham',details));
  const letter=buildComparisonLetter(result,'newham',{fullName:'Synthetic',address:'1 Synthetic Street',postcode:'E16 1AA'});
  assert.equal(letter.ready,true);assert(!letter.text.includes('not confirmed'));assert(!letter.text.includes('[add'));
});
test('applying a partial or unsupported-year PDF clears old values instead of mixing different bills',async()=>{
  for(const text of ['Newham Council Tax\nBand: C','Newham Council Tax\nTax year: 2025/26\nBand: C\nTotal charge: £100.00']) {
    const h=harness({read:async()=>({text})});h.controller.open({councilId:'newham'});h.fill();
    h.n('bill-letter-name').value='Previous person';h.n('bill-letter-reference').value='OLD-123';
    h.n('bill-proposed-from').value='2026-09-01';h.n('bill-proposed-to').value='2027-03-31';
    h.n('bill-import-file').files=[{}];await h.fire('bill-import-file','change');
    h.n('bill-import-reviewed').checked=true;h.fire('bill-import-use','click');
    for(const id of ['bill-year','bill-from','bill-to','bill-proposed-from','bill-proposed-to','bill-letter-name','bill-letter-reference'])
      assert.equal(h.n(id).value,'',id);
    assert.equal(h.n('bill-band').value,'C');assert.equal(h.n('bill-scope').checked,false);
    h.fire('bill-check-form','submit');assert.equal(h.n('bill-check-result').hidden,true);
  }
});
