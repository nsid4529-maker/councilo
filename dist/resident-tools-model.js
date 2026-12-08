import {SOUTHWARK_OTHER_SUPPORT} from './council-other-support-guidance.js';
import {COUNCILS} from './councils.js';
import {disputeStages, resolveDisputeRoute} from './dispute-route.js';
import {prepareServiceComplaint} from './complaint-draft.js';
import {freshPaymentChange, paymentChangeDraft} from './payment-change-model.js';
import {freshPremium, premiumAssessment, premiumDraft, PREMIUM_USES} from './premium-model.js';
import {PENDING_BAND_GUIDANCE} from './council-pending-band-guidance.js';
import {jointLiabilityGuidance} from './council-liability-guidance.js';
import {propertyDiscountResult, propertyDiscountLinks} from './property-discount.js';
import {checkCouncilMessage} from './message-check.js';
import {bereavementChecklist, prepareBereavementRequest} from './bereavement-request.js';
import {careLeaverResult, careLeaverLinks} from './care-leaver.js';
import {NEWHAM_RESIDENT_PLAN_GUIDANCE as newhamPlan, SOUTHWARK_RESIDENT_PLAN_GUIDANCE as southwarkPlan} from './council-resident-plan-guidance.js';

export const RESIDENT_TOOLS = [
  ['payment', 'Missing payment or Direct Debit'], ['band', 'Wrong band or no band yet'],
  ['complaint', 'Complaint or unanswered contact'], ['property', 'Empty home, landlord or who should pay'],
  ['disability', 'Disability-related reductions'], ['message', 'Suspicious text or email link'],
  ['bereavement', 'Support after a death'], ['care-leaver', 'Care-leaver Council Tax support'],
  ['other-support', 'Other council support and refund forms']
];
const modes = {
  payment: [['missing','A payment is missing'],['direct-debit','Request a different Direct Debit date']],
  band: [['challenge','I disagree with the band'],['pending','The property has no confirmed band']],
  property: [['premium','Empty-home or second-home charge'],['liability','Who should pay: tenant, landlord or flatmates']],
  disability: [['property','Disabled Band Reduction Scheme'],['smi','Severe mental impairment (SMI) checklist']]
};
const select = (key,label,options) => ({key,label,type:'select',options});
const field = (key,label,type='text',maxLength=300) => ({key,label,type,maxLength});
const choices = [['unknown','Not sure'],['yes','Yes'],['no','No']];
const councilFor = id => {
  if (!['newham','southwark'].includes(id)) throw new Error('Choose Newham or Southwark.');
  return COUNCILS[id];
};
export function residentToolFields(councilId, topic, mode) {
  const council = councilFor(councilId);
  if (!RESIDENT_TOOLS.some(([id])=>id===topic)) throw new Error('Choose a tool.');
  const result = modes[topic] ? [select('mode','What do you need help with?',modes[topic])] : [];
  mode ||= modes[topic]?.[0][0];
  if (modes[topic] && !modes[topic].some(([id])=>id===mode)) throw new Error('Choose a listed situation.');
  if (topic === 'payment') result.push(...(mode==='direct-debit' ? [
    field('preferredDay','Which day of the month would you like to request?','number',2),
    field('reason','Why would that day help? (optional)')
  ] : [field('date','Date you made the payment','date'),field('amount','Amount you paid (£)','text',20),
    field('reference','Payment or receipt reference (optional; no bank or card details)', 'text',80)]));
  if (topic === 'band' && mode==='challenge') result.push(select('stage','Have you already challenged the band?',
    disputeStages('banding',council.disputeRouteGuidance)));
  if (topic === 'complaint') result.push(select('stage','Where have you got to?',disputeStages('service',council.disputeRouteGuidance)),
    field('reason','What went wrong with the service? Do not include private evidence.','textarea',1000),
    field('outcome','What would you like the council to do? (optional)','textarea',500));
  if (topic === 'property') result.push(...(mode==='premium' ? [select('use','How is the property used?',Object.entries(PREMIUM_USES)),
    field('emptySince','When did it become empty and unfurnished? (optional)','date')]
    : [select('tenure','Which arrangement best describes the home?',[
      ['unknown','Not sure'],['joint','Tenants share one tenancy'],['room','Separate room tenancies'],['owner','I am the owner or landlord']])]));
  if (topic==='disability' && mode==='property') result.push(...Object.entries(council.propertyDiscountGuidance.questions)
    .map(([key,label])=>select(key,label,choices)));
  if (topic==='care-leaver') result.push(select('ageBand',council.careLeaverGuidance.questions.ageBand,council.careLeaverGuidance.ageBands),
    select('careLeaver',council.careLeaverGuidance.questions.careLeaver,choices));
  if (topic==='message') result.push(field('link','Paste only the link or domain (no message, codes or personal details)','text',2000));
  if (topic==='bereavement') result.push(
    select('home','Does anyone still live in the home?',[
      ['unknown','Not sure / prefer not to say'],['occupied','Someone still lives there'],['empty','The home is empty']]),
    select('authority','How are you helping? (Councilo does not verify authority)',[
      ['unknown','Not sure / prefer not to say'],['resident','I still live there'],
      ['representative','I am the executor or estate representative'],['helper','I am helping someone else']]),
    select('mentionBereavement','Mention the bereavement in the support request?',[
      ['no','No — ask for contact support without giving a reason'],['yes','Yes — mention the bereavement']])
  );
  return result;
}
const day = value => typeof value==='string' && /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
const current = (g,date) => day(g?.checked) && day(g?.reviewAfter) && g.checked<=date && date<g.reviewAfter;
const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const boundary = 'Nothing has been sent. This preparation does not change a bill, payment, notice date or recovery action.';
const finish = result => ({...result,paragraphs:[...result.paragraphs,boundary],
  checklist:result.checklist || [],draft:result.draft || '',links:result.links || []});
export function prepareResidentTool(councilId,topic,input={}, {asOf=today()}={}) {
  const council=councilFor(councilId);
  if (!day(asOf) || !input || typeof input!=='object' || Array.isArray(input) ||
      ![Object.prototype,null].includes(Object.getPrototypeOf(input))) throw new Error('Check your answers.');
  const fields=residentToolFields(councilId,topic,input.mode), values={};
  if (Object.keys(input).some(key=>!fields.some(f=>f.key===key))) throw new Error('Unexpected details were supplied.');
  for(const f of fields) {
    const value=input[f.key] ?? (f.key==='stage'?'unknown':f.type==='select'?f.options[0][0]:'');
    const controls=f.type==='textarea'?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/:/[\x00-\x1f\x7f]/;
    if(typeof value!=='string' || controls.test(value) || value.length>(f.maxLength || 100))
      throw new Error('Shorten the answer and remove unsupported characters.');
    if(f.type==='select' && !f.options.some(([id])=>id===value)) throw new Error('Choose a listed answer.');
    if(f.type==='date' && value && !day(value)) throw new Error('Enter a valid date.');
    values[f.key]=value.trim();
  }
  const contact={label:`Contact ${council.name} Council Tax`,url:council.contact};
  let result={title:RESIDENT_TOOLS.find(([id])=>id===topic)[1],paragraphs:[],links:[contact],checked:''};
  const stale = g => !current(g,asOf);
  const outdated = () => finish({...result,paragraphs:[
    'These sources need a fresh review. Ask the council to confirm its current requirements before acting. No draft has been created.']});
  if(topic==='payment') {
    const route=resolveDisputeRoute({council,issue:'payment',stage:'not-contacted',now:asOf});
    if(route.status==='needs-review') return outdated();
    result.paragraphs=[route.nextStep,'Keep bank and card details out of Councilo. A bank debit does not prove the council allocated the payment correctly.'];
    result.links=route.links.length?route.links:[contact];
    if(values.mode==='direct-debit') {
      if(!/^(?:[1-9]|[12]\d|3[01])$/.test(values.preferredDay)) throw new Error('Choose a day from 1 to 31.');
      const request={...freshPaymentChange(councilId),preferredDay:Number(values.preferredDay),reason:values.reason};
      result.draft=paymentChangeDraft(request,council.name);
      result.checklist=['Check the existing collection date and amount on your bill.',
        'Wait for the council to confirm the new date and revised schedule. Do not cancel a mandate based on this draft.'];
    } else {
      if(!day(values.date) || values.date>asOf) throw new Error('Enter the actual payment date, no later than today.');
      if(!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(values.amount) || Number(values.amount)<=0)
        throw new Error('Enter the positive amount paid, for example 125.50.');
      const money=new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(Number(values.amount));
      result.draft=`Dear ${council.name} Council Tax team,\n\nPlease trace a payment I made on ${values.date} for ${money}. `+
        `Payment or receipt reference: ${values.reference || 'not recorded'}.\n\n`+
        'Please confirm receipt, the Council Tax account and tax year it was allocated to, and any correction needed. '+
        'Please provide a revised statement and explain any recovery activity while this is checked. '+
        'I am not assuming the account is paid or that recovery is paused. No payment evidence is attached.';
      result.checklist=['Find the receipt or bank entry showing the date, amount, payee and payment reference.',
        'Compare the reference used with your Council Tax bill and the tax year.',
        'Send only the relevant redacted payment proof directly through the council’s secure route. Keep a copy and receipt.'];
    }
  } else if(topic==='band') {
    if(values.mode==='pending') {
      const g=PENDING_BAND_GUIDANCE[councilId];if(stale(g))return outdated();
      result.checked=g.checked;result.paragraphs=[g.note,g.councilNote,g.budgeting];result.links=[...g.routes,contact];
      result.draft=`Please confirm whether you have referred my property to the Valuation Office for Council Tax banding, `+
        'what information is missing, and how any provisional notice or later bill will be reconciled. '+
        'Please confirm the registration reference and payment options. I am not assuming a missing band means no tax is due.';
    } else {
      const route=resolveDisputeRoute({council,issue:'banding',stage:values.stage,now:asOf});
      result.title=route.heading;result.paragraphs=[route.nextStep,...route.notes,route.boundary];result.links=route.links;
      const localPlan=councilId==='newham'?newhamPlan:southwarkPlan;
      if (route.status!=='needs-review' && !stale(localPlan)) {
        result.paragraphs.unshift(localPlan.bandPayment);result.links.push(localPlan.bandSource);result.checked=localPlan.checked;
      }
      result.checklist=['Find the official band entry, property address and any Valuation Office decision.',
        'Keep the reasons and comparable-property evidence you want the Valuation Office to consider.',
        'Use the route for your actual stage. Read the dates on the formal decision; Councilo has not calculated an appeal deadline.'];
    }
  } else if(topic==='complaint') {
    const route=resolveDisputeRoute({council,issue:'service',stage:values.stage,now:asOf});
    result.title=route.heading;result.paragraphs=[route.nextStep,...route.notes,route.boundary];result.links=route.links;
    if(route.status==='needs-review') return finish(result);
    if(!values.reason) throw new Error('Describe the service problem before preparing the complaint.');
    if(['not-contacted','enquiry-unresolved'].includes(values.stage)) {
      const draft=prepareServiceComplaint({id:'local-preparation',title:'Council Tax service problem',logs:[]},councilId,
        {reason:values.reason,outcome:values.outcome,asOf});
      result.draft=draft.draft;result.checked=draft.source.checked;result.paragraphs.push(...draft.warnings);
    } else result.draft=`My Council Tax service complaint - preparation for the next stage\n\n`+
      `Stage I selected: ${disputeStages('service',council.disputeRouteGuidance).find(([id])=>id===values.stage)[1]}.\n\n`+
      `What remains unresolved: ${values.reason}\n\nWhat I am asking for: ${values.outcome || 'A response to the unresolved points and the next steps.'}\n\n`+
      'Before using the route shown, add the dates and references of the complaint and replies. This note does not establish the complaint history.';
    result.checklist=['Keep the original enquiry, complaint and replies in date order.',
      'Separate a service complaint from an appeal about liability, a discount, a band or a court order.',
      'Add actual complaint references and dates before sending. Do not infer a deadline or a recovery hold.'];
  } else if(topic==='property') {
    if(values.mode==='liability') {
      const g=jointLiabilityGuidance(councilId,{asOf});result.checked=g.checked;
      result.paragraphs=[g.explanation,g.exceptions,g.nextStep];result.links=g.routes;
      if(g.current) result.draft='Please explain who you hold liable for Council Tax at this property, for which dates and under which rule. '+
        `My arrangement: ${residentToolFields(councilId,topic,'liability')[1].options.find(([id])=>id===values.tenure)[1]}. `+
        'Please explain how the tenancy, any HMO rules and student status affect the decision. I have not assumed a private split limits council liability.';
      result.checklist=['Find the tenancy or ownership documents and the dates each arrangement applied.',
        'Keep student evidence outside Councilo; send it only if requested through the official council route.'];
    } else {
      const g=council.premiumGuidance;if(stale(g))return outdated();result.checked=g.checked;
      const v={...freshPremium(councilId),use:values.use,emptySince:values.emptySince};
      const assessment=premiumAssessment(v,g,asOf);
      result.paragraphs=[g.historyNote,g.exceptionNote,assessment.timing];
      result.checklist=assessment.topics.map(t=>`${t.label}: ${t.note}`);
      result.draft=premiumDraft(v,g);result.links=[...(g.sources || []),contact];
    }
  } else if(topic==='disability') {
    if(values.mode==='smi') {
      const g=council.evidenceChecklistGuidance.specialist;if(stale(g))return outdated();result.checked=g.checked;
      result.title=g.title;result.paragraphs=[g.note,g.paymentNote];result.checklist=g.checklist;result.links=Object.values(g.routes);
      result.draft='Please send the current Council Tax severe mental impairment application and certification instructions. '+
        'Please explain what evidence is required, how to provide it securely, and how the start date is considered. '+
        'No medical or benefit evidence is attached, and no entitlement is assumed.';
    } else {
      const g=council.propertyDiscountGuidance, answers=Object.fromEntries(['extraRoom','extraFacility','wheelchairSpace'].map(k=>[k,values[k]]));
      const assessment=propertyDiscountResult(answers,g,asOf);result.checked=g.checked;
      result.title=g.title;result.paragraphs=[g.note,assessment.message,g.paymentNote];result.links=propertyDiscountLinks(councilId,g.routes);
      if(assessment.kind!=='source-due') result.draft='Please explain whether the Disabled Band Reduction Scheme applies to this property. '+
        'My answers about the property (not an eligibility decision):\n'+Object.entries(answers).map(([key,value])=>`${g.questions[key]} ${value}`).join('\n')+
        '\nPlease send the current requirements, application route and instructions for providing any evidence directly to the council.';
    }
  } else if(topic==='other-support') {
    if(councilId==='southwark'){
      const g=SOUTHWARK_OTHER_SUPPORT;if(stale(g))return outdated();
      result.checked=g.checked;result.paragraphs=[g.note];result.links=[...g.routes,...g.sources];
      result.checklist=['A landlord tenancy-change report is separate from a resident’s own move report.',
        'A death report does not automatically request a refund or establish an exemption.'];
    }else{
      result.paragraphs=['Check Newham’s own discounts and support routes. Southwark’s local schemes are not assumed to apply here.'];
      result.links=[{label:'Newham discounts and support',url:council.discounts},contact];
    }
  } else if(topic==='care-leaver') {
    const g=council.careLeaverGuidance, assessment=careLeaverResult(values,council,asOf);
    result.checked=g.checked;result.links=[...careLeaverLinks(councilId,g.routes),contact];
    result.paragraphs=assessment.kind==='source-due'?[assessment.message]:[assessment.message,g.note,...(g.conflicts||[]).map(x=>x.summary)];
    if(assessment.kind!=='source-due')result.checklist=['Check whether the relief is already on the bill.',
      'Ask the council to confirm current requirements and any missing relief. Give care records only through its official route.'];
  } else if(topic==='bereavement') {
    const guide=bereavementChecklist(councilId,{home:values.home,authority:values.authority},{asOf});
    result.checked=guide.checked;result.links=[...guide.sources,contact];
    result.paragraphs=[guide.notification,guide.authority,
      'This support request is not a death report. Use the council’s official reporting route separately. '+
      'Do not enter details about the person who died, medical information, wills, probate papers or bank details here.'];
    result.checklist=[...guide.refund,...guide.documents];
    if(guide.current)result.draft=prepareBereavementRequest({id:'local-preparation'},councilId,
      {mentionBereavement:values.mentionBereavement==='yes'}).draft;
  } else if(topic==='message') {
    const check=checkCouncilMessage(councilId,values.link,{asOf});result.title='What this link check can tell you';
    result.checked=check.checked;result.paragraphs=[check.message,check.caution,check.guidance];
    result.checklist=['Do not click or pay through the message link.',
      'Open the council website independently using the official link below, then check your account or contact the council.'];
  }
  return finish(result);
}
