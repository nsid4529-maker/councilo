import test from 'node:test';
import assert from 'node:assert/strict';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {MOMENTS, buildResidentPlan} from '../dist/resident-plan.js';
import {createPlanPDF} from '../dist/resident-plan-return.js';
const make = (moment = 'settled', council = 'newham') => buildResidentPlan({moment, council,
  household:'one-adult', moneyTight:'yes'}, {asOf:'2026-12-07'});
async function inspect(bytes) {
  const task = getDocument({data:bytes, useSystemFonts:true, isEvalSupported:false});
  const pdf = await task.promise;
  let text = '', links = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber), content = await page.getTextContent();
    for (const item of content.items) {
      text += item.str + '\n';
      assert(item.transform[4] >= 49 && item.transform[4] + item.width <= 546, `horizontal overflow: ${item.str}`);
      assert(item.transform[5] >= 34 && item.transform[5] <= 791, `vertical overflow: ${item.str}`);
    }
    links.push(...(await page.getAnnotations()).map(annotation => annotation.url));
  }
  const count = pdf.numPages; await task.destroy(); return {text, links, count};
}
test('all resident plans produce readable PDFs with real links and no private extra fields', async () => {
  for (const {id} of MOMENTS) for (const council of ['newham','southwark','']) {
    const plan = make(id,council), bytes = createPlanPDF({...plan,fullName:'PRIVATE NAME',oldAddress:'PRIVATE ADDRESS'});
    assert(bytes instanceof Uint8Array); assert(new TextDecoder().decode(bytes.slice(0,8)).startsWith('%PDF-1.4'));
    const {text,links,count} = await inspect(bytes);
    assert.match(text,/Councilo — Council Tax steps/); assert.match(text,/ordinary file, not an encrypted case file/);
    assert(!text.includes('PRIVATE')); assert(count >= 1);
    for (const step of plan.steps) {
      assert(text.replaceAll('\n',' ').includes(step.title));
      if (step.action.url) assert(links.includes(new URL(step.action.url).href));
    }
    if (plan.caveats?.length) assert.match(text,/Important details/);
    if (plan.sources?.length) for (const source of plan.sources) assert(links.includes(new URL(source.url).href));
  }
});
test('PDF escapes syntax, retains pounds and punctuation, paginates extreme valid fields, and preserves exact URLs', async () => {
  const plan=make();
  plan.steps=Array.from({length:5},(_,index)=>({title:`${index} (test) \\ £486 — “quote”`,
    detail:'W'.repeat(600),action:{label:'Open council',url:'https://example.test/'+('w'.repeat(1500))+'?q=(value)'}}));
  const {text,links,count}=await inspect(createPlanPDF(plan));
  assert(count>2); assert.match(text,/\\ £486 — “quote”/);
  assert(links.includes(plan.steps[0].action.url)); assert.equal((text.match(/W{2,}/g)||[]).join('').length,3000);
  assert.match(text,new RegExp(`Page ${count} of ${count}`));
});
test('invalid data and unsupported glyphs fail explicitly rather than creating a partial or active PDF', () => {
  for(const change of [{steps:[]},{caveats:['bad\ntext']},{sources:[{label:'Bad',url:'javascript:alert(1)'}]},
    {sources:[{label:'Bad',url:'https://password@example.test'}]},{context:['বাংলা']},{context:['\u0080']}])
    assert.throws(()=>createPlanPDF({...make(),...change}));
  const text=new TextDecoder().decode(createPlanPDF(make()));
  assert(!text.includes('/JavaScript')); assert(!text.includes('/OpenAction')); assert(!text.includes('/Launch'));
});
test('bereavement PDFs preserve the reporting link and separate account-free support instructions', async () => {
  for (const council of ['newham','southwark']) {
    const plan=buildResidentPlan({moment:'death-care',careKind:'bereavement',council},{asOf:'2026-12-07'});
    const {text,links}=await inspect(createPlanPDF({...plan,deceasedName:'PRIVATE',accountReference:'SECRET'}));
    const joined=text.replaceAll('\n',' ');
    assert(links.includes(plan.steps[0].action.url));
    assert.match(joined,/choose More problems, then Support after a death/);
    assert.match(joined,/not a death report and does not pause recovery/);
    assert.doesNotMatch(text,/PRIVATE|SECRET/);
  }
});
