import {RESIDENT_TOOLS, residentToolFields, prepareResidentTool} from './resident-tools-model.js';

export function initResidentTools({root,onBack}) {
  const node=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el;};
  const button=(text,fn)=>{const el=node('button',text);el.type='button';el.className='button secondary';el.addEventListener('click',fn);return el;};
  const select=(id,label,choices)=>{
    const wrapper=node('label',label),el=node('select');el.id=id;wrapper.htmlFor=id;
    for(const [value,text] of choices){const option=node('option',text);option.value=value;el.append(option);}
    wrapper.append(el);return {wrapper,el};
  };
  const heading=node('h2','Help with another Council Tax problem');heading.tabIndex=-1;
  const intro=node('p','Prepare your next step without an account. Answers stay only on this open page.');
  const privacy=node('p','Do not enter medical records, benefit evidence, bank details, passwords or verification codes.');
  privacy.className='form-hint';
  const council=select('tool-council','Council',[['','Choose your council'],['newham','Newham'],['southwark','Southwark']]);
  const topic=select('tool-topic','What is the problem?',[['','Choose a problem'],...RESIDENT_TOOLS]);
  const form=node('form'),fields=node('div'),submit=node('button','Prepare my next step'),error=node('p'),output=node('section');
  submit.type='submit';submit.className='button primary';error.setAttribute('role','alert');output.setAttribute('aria-live','polite');
  const note=node('p','Changing the council or problem clears these tool answers.');note.className='form-hint';
  form.append(fields,submit,error);root.replaceChildren(button('Back',()=>onBack?.()),heading,intro,privacy,council.wrapper,topic.wrapper,note,form,output);
  let inputs=new Map(),mode='',initialised=false,generation=0;
  function invalidate(){generation++;output.replaceChildren();error.textContent='';}
  function renderFields(){
    invalidate();fields.replaceChildren();inputs=new Map();submit.disabled=!council.el.value || !topic.el.value;
    if(submit.disabled)return;
    for(const field of residentToolFields(council.el.value,topic.el.value,mode)) {
      const id='tool-'+field.key;let el,wrapper;
      if(field.type==='select')({el,wrapper}=select(id,field.label,field.options));
      else {wrapper=node('label',field.label);wrapper.htmlFor=id;el=node(field.type==='textarea'?'textarea':'input');
        el.id=id;if(field.type!=='textarea')el.type=field.type;el.maxLength=field.maxLength;wrapper.append(el);}
      if(field.key==='mode' && mode)el.value=mode;
      if(field.key==='stage')el.value='unknown';
      if(field.type==='number'){el.min='1';el.max='31';el.step='1';}
      if(field.key==='amount')el.inputMode='decimal';
      inputs.set(field.key,el);fields.append(wrapper);
      if(field.key==='mode')el.addEventListener('change',()=>{mode=el.value;renderFields();});
    }
  }
  for(const control of [council.el,topic.el])control.addEventListener('change',()=>{mode='';renderFields();});
  form.addEventListener('input',invalidate);form.addEventListener('change',invalidate);
  form.addEventListener('submit',event=>{
    event.preventDefault();invalidate();
    try {
      const input=Object.fromEntries([...inputs].map(([key,el])=>[key,el.value]));
      const result=prepareResidentTool(council.el.value,topic.el.value,input),title=node('h3',result.title);title.tabIndex=-1;
      output.append(title,...result.paragraphs.map(text=>node('p',text)));
      if(result.checklist.length){const list=node('ol');for(const text of result.checklist)list.append(node('li',text));output.append(list);}
      if(result.draft){
        const label=node('label','Your draft — nothing sent'),draft=node('textarea');draft.id='tool-draft';label.htmlFor=draft.id;
        draft.value=result.draft;draft.readOnly=true;draft.rows=10;
        const status=node('p');status.setAttribute('role','status');
        output.append(node('p','Before sending, add your name, property address, account reference and any missing facts in your own document.'),label,draft,
          button('Copy this draft',async()=>{
            const pending=generation;
            try {await navigator.clipboard.writeText(draft.value);if(pending===generation)status.textContent='Copied. Nothing has been sent.';}
            catch {if(pending===generation){draft.select();status.textContent='Select and copy the draft above.';}}
          }),status);
      }
      const routes=node('div');routes.append(node('h3','Where to take this next'));
      for(const source of result.links){
        try {
          const url=new URL(source.url);if(!['https:','tel:'].includes(url.protocol)||url.username||url.password)continue;
          const link=node('a',source.label || 'Official guidance');link.href=url.href;link.className='button secondary';
          if(url.protocol==='https:'){link.target='_blank';link.rel='noopener noreferrer';}routes.append(link);
        } catch { /* A malformed configured link is not offered. */ }
      }
      output.append(routes);if(result.checked)output.append(node('p','Guidance checked: '+result.checked));
      title.focus();title.scrollIntoView({block:'start'});
    } catch(failure){error.textContent=failure.message;}
  });
  renderFields();
  return {
    open({councilId='',topic:requestedTopic=''}={}){
      const targeted=RESIDENT_TOOLS.some(([id])=>id===requestedTopic);
      if(!initialised || (targeted && (topic.el.value!==requestedTopic || council.el.value!==councilId))){
        mode='';council.el.value=['newham','southwark'].includes(councilId)?councilId:'';
        topic.el.value=RESIDENT_TOOLS.some(([id])=>id===requestedTopic)?requestedTopic:'';renderFields();initialised=true;}
      heading.focus();heading.scrollIntoView({block:'start'});
    },
    clear(){council.el.value='';topic.el.value='';mode='';initialised=false;renderFields();}
  };
}
