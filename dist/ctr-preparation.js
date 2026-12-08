// Administrative preparation only. Never collect claim evidence or calculate entitlement.
export const CTR_STAGES = {
  unsure: 'I do not know whether a claim already exists',
  new: 'I want to prepare a new claim',
  saved: 'I started a council form and want to continue it',
  submitted: 'I already applied and want to check progress',
  receiving: 'I already receive a reduction and need to report a change'
};
export const CTR_TOPICS = {
  identity: {
    title: 'Identity and National Insurance',
    question: 'What does the form mean by proof of identity?',
    body: 'This helps the council check who is claiming. Check its document list. Enter numbers and provide documents only through the council’s secure\
 process; do not copy them here.'
  },
  household: {
    title: 'Other people in your home',
    question: 'Who are “household members” or “non-dependants”?',
    body: 'The council may ask about a partner and other people living with you. A non-dependant is an adult whose circumstances the council may need to\
 consider separately from yours and your partner’s. Follow the exact question and ask the council if you are unsure. Do not assume every flatmate has the same\
 treatment.'
  },
  income: {
    title: 'Money coming in',
    question: 'What is meant by income?',
    body: 'Income means money coming in, for example earnings, pensions or benefits. Follow the council’s question about whose income and which period it\
 wants. Keep weekly and monthly figures separate. Councilo does not ask for amounts or evidence.'
  },
  savings: {
    title: 'Savings and capital',
    question: 'What are savings or capital?',
    body: 'These questions concern money or assets you or a partner hold, rather than only money coming in. The council’s guidance determines what it needs and\
 any exclusions. Keep account details and statements for the council; Councilo does not assess a limit.'
  },
  evidence: {
    title: 'Supporting documents',
    question: 'What does “provide proof” mean?',
    body: 'The council may ask for documents supporting an answer. Use its own checklist for your circumstances and its secure upload or evidence channel. Keep\
 your own copy of what you sent. A tick here does not mean the council has received or accepted proof.'
  },
  benefits: {
    title: 'Council Tax Reduction and rent help',
    question: 'Is this the same as Universal Credit or help with rent?',
    body: 'A Universal Credit award is not confirmation of a Council Tax Reduction award. Check whether the council already has a CTR claim before starting\
 another. A combined form can ask about help with rent too; follow its instructions and ask for help if you cannot tell which part applies.'
  }
};
export const CTR_READY = {
  claimCheck: 'I checked whether the council already has a claim',
  account: 'I know where to find my council tax reference',
  identity:
    'I know where to find the identity information the council requests',
  household: 'I can check who lives in my home',
  financial:
    'I know where to find the financial information the council requests',
  evidence: 'I read the council’s evidence instructions'
};
const ctrObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const ctrKeys = (v, keys) =>
  ctrObject(v) &&
  Object.keys(v).length === keys.length &&
  keys.every(k => Object.hasOwn(v, k));
const ctrDay = v =>
  typeof v === 'string' &&
  /^20\d{2}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v + 'T12:00:00Z')) &&
  new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) === v;
const ctrChoice = (v, options) =>
  typeof v === 'string' && Object.hasOwn(options, v);
const ctrList = (v, options) =>
  Array.isArray(v) &&
  v.length <= Object.keys(options).length &&
  new Set(v).size === v.length &&
  v.every(item => ctrChoice(item, options));
export function freshCtrPreparation(councilId) {
  if (!['newham', 'southwark'].includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    stage: 'unsure',
    accountReady: 'unsure',
    topics: [],
    ready: [],
    checkDate: ''
  };
}
export function isValidCtrPreparation(v) {
  return (
    ctrKeys(v, [
      'version',
      'councilId',
      'stage',
      'accountReady',
      'topics',
      'ready',
      'checkDate'
    ]) &&
    v.version === 1 &&
    typeof v.councilId === 'string' &&
    ['newham', 'southwark'].includes(v.councilId) &&
    ctrChoice(v.stage, CTR_STAGES) &&
    typeof v.accountReady === 'string' &&
    ['yes', 'no', 'unsure'].includes(v.accountReady) &&
    ctrList(v.topics, CTR_TOPICS) &&
    ctrList(v.ready, CTR_READY) &&
    (v.checkDate === '' || ctrDay(v.checkDate))
  );
}
export function updateCtrPreparation(previous, changes) {
  if (
    !isValidCtrPreparation(previous) ||
    !ctrObject(changes) ||
    Object.keys(changes).some(
      k =>
        !['stage', 'accountReady', 'topics', 'ready', 'checkDate'].includes(k)
    )
  )
    throw new Error('Check the preparation choices and personal check date.');
  const next = {...structuredClone(previous), ...structuredClone(changes)};
  if (!isValidCtrPreparation(next))
    throw new Error('Check the preparation choices and personal check date.');
  return next;
}
export function validCtrPreparationUpdate(previous, next) {
  if (next === undefined) return previous === undefined;
  if (!isValidCtrPreparation(next)) return false;
  return (
    previous === undefined ||
    (isValidCtrPreparation(previous) && previous.councilId === next.councilId)
  );
}
export function ctrPreparationPlan(value, guidance = {}) {
  if (!isValidCtrPreparation(value))
    throw new Error('Check your preparation choices.');
  let route = 'guidance',
    title = 'Check whether a claim already exists',
    body =
      'Ask the council whether it already has a Council Tax Reduction claim for you before making another application.';
  if (value.stage === 'new') {
    route = 'application';
    title = 'Prepare, then use the council application';
    body =
      'Read the eligibility guidance and get the information ready. These preparation choices do not establish eligibility or submit a claim.';
  }
  if (value.stage === 'saved') {
    route = 'resume';
    title = 'Return to your saved council form';
    body =
      guidance.savedFormNote ||
      'Use the council’s saved-form instructions. This Councilo checklist is separate from any form saved on the council website.';
  }
  if (value.stage === 'submitted') {
    route = 'progress';
    title = 'Check the progress of your existing claim';
    body =
      'Keep the actual claim date and acknowledgement. Ask the council what it still needs; do not start another claim solely because you have not had a\
 decision. A pending claim does not itself pause collection.';
  }
  if (value.stage === 'receiving') {
    route = 'changes';
    title = 'Ask about a change to your existing award';
    body =
      'Use the council’s change-reporting instructions. Do not assume a new application is required or that a Council Tax move report also updated Benefits.';
  }
  if (
    value.stage === 'new' &&
    guidance.requiresAccountReference === true &&
    value.accountReady !== 'yes'
  ) {
    route = 'missingAccount';
    title = 'Find or request your council tax reference first';
    body =
      guidance.missingAccountNote ||
      'The council requires a council tax reference for a new claim. If you do not have it, use the registration or missing-account route; do not invent a\
 number.';
  }
  return {
    title,
    body,
    route: guidance.routes?.[route] || guidance.routes?.guidance || null,
    explanations: value.topics.map(key => ({key, ...CTR_TOPICS[key]})),
    remaining: Object.keys(CTR_READY).filter(key => !value.ready.includes(key)),
    readyCount: value.ready.length
  };
}
export function ctrPreparationCase(value, existing, id) {
  if (
    !isValidCtrPreparation(value) ||
    (existing && existing.type !== 'ctr-preparation') ||
    (existing?.ctrPreparation &&
      existing.ctrPreparation.councilId !== value.councilId)
  )
    throw new Error('Open this preparation in its original council workspace.');
  const next = existing
    ? structuredClone(existing)
    : {
        id,
        type: 'ctr-preparation',
        title: 'Prepare Council Tax Reduction questions',
        status: 'Needs you',
        due: '',
        urgent: false,
        notes:
          'Preparation only: no claim, award or collection hold is created.',
        logs: []
      };
  next.ctrPreparation = structuredClone(value);
  if (
    !existing?.deadline &&
    !existing?.hearingDate &&
    !['notice', 'hearing'].includes(existing?.dateKind)
  ) {
    next.checkDate = value.checkDate;
    next.due = value.checkDate;
    next.dateKind = value.checkDate ? 'check' : 'unknown';
  }
  return next;
}
