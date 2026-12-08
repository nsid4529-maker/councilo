import {COUNCILS} from './councils.js';
import {assessHousehold, householdSignature} from './household.js';
import {HARDSHIP_REQUEST_GUIDANCE} from './council-hardship-guidance.js';
import {BILL_REQUEST_GUIDANCE} from './council-bill-request-guidance.js';
import {arrangementToday} from './arrangement-comparison.js';
import {lookupCouncil} from './council-postcode.js';
import {councilLetterDelivery, LETTER_DELIVERY_REVIEW} from './council-letter-delivery.js';

export const FREE_CHECK_TOPICS = Object.freeze([
  {id: 'wrong-start', label: 'My bill starts on the wrong date'},
  {id: 'move-out', label: 'I forgot to report moving out'},
  {id: 'recovery', label: 'I am being chased after moving out'},
  {id: 'hardship', label: 'I cannot afford the bill'},
  {id: 'instalments', label: 'I want twelve monthly instalments'},
  {id: 'discount-removal', label: 'A discount was removed or backdated'},
  {id: 'discounts', label: 'Could I pay less?'}
]);
const dateField = (key, label) => ({key, label, type: 'date'});
const select = (key, label, options) => ({key, label, type: 'select', options});
const fieldsByTopic = {
  'wrong-start': [dateField('billedFrom', 'What start date is printed on the bill?'),
    dateField('actualStart', 'When did you actually move in?')],
  'move-out': [dateField('moveOutDate', 'When did you actually move out?'),
    dateField('tenancyEndDate', 'When did your tenancy end, if known?')],
  recovery: [dateField('moveOutDate', 'When did you actually move out?'),
    dateField('tenancyEndDate', 'When did your tenancy end, if known?')],
  hardship: [select('reason', 'What has made paying difficult?', [
    ['income', 'My income has reduced'], ['costs', 'Essential costs have increased'], ['both', 'Both'], ['unknown', 'Not sure']]),
  select('otherHelp', 'Have you checked other Council Tax help?', [
    ['checked', 'I have checked'], ['pending', 'I am waiting for a reply'], ['not-checked', 'Not yet'], ['unknown', 'Not sure']])],
  instalments: [{key: 'taxYear', label: 'Which tax year, if known? For example 2026/27', type: 'text'},
    select('paymentStatus', 'Are payments up to date?', [
      ['up-to-date', 'According to my records'], ['behind', 'I am behind'], ['unknown', 'Not sure']])],
  'discount-removal': [dateField('removedFrom', 'From what date was the discount removed?'),
    select('discountType', 'Which discount was removed?', [
      ['single', 'Single-person discount'], ['student', 'Student discount or exemption'], ['other', 'Another discount or not sure']])],
  discounts: [select('household', 'Which description fits the adults living here?', [
    ['one-adult', 'One adult, not a full-time student'], ['all-students', 'All adults are full-time students'],
    ['two-one-student', 'Two adults, one a full-time student'], ['other', 'Another household'], ['unknown', 'Not sure']]),
  select('tenure', 'What is your housing arrangement?', [
    ['tenant', 'Joint or sole tenant'], ['owner', 'Owner or occupier'],
    ['individual', 'Individual room tenancy'], ['unknown', 'Not sure']])]
};
export function freeCheckFields(topic) {
  if (!Object.hasOwn(fieldsByTopic, topic)) throw new Error('Choose one of the listed problems.');
  return structuredClone(fieldsByTopic[topic]);
}
const contactLimits = {fullName: 120, address: 300, postcode: 12, accountReference: 30};
const plain = value => value && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const day = value => typeof value === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const safeText = (value, max) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const validYear = value => /^20\d{2}\/\d{2}$/.test(value) && Number(value.slice(5)) === (Number(value.slice(0, 4)) + 1) % 100;

// Shared with encrypted-file import: structural validation must not expire an old resident draft.
export function validFreeCheckInput(input) {
  if (!plain(input) || Object.keys(input).length !== 3 || !['council', 'topic', 'fields'].every(key => Object.hasOwn(input, key)) ||
      !['newham', 'southwark'].includes(input.council) || !Object.hasOwn(fieldsByTopic, input.topic) || !plain(input.fields)) return false;
  const descriptors = fieldsByTopic[input.topic];
  return Object.entries(input.fields).every(([key, value]) => {
    if (Object.hasOwn(contactLimits, key)) return safeText(value, contactLimits[key]);
    const field = descriptors.find(item => item.key === key);
    if (!field || !safeText(value, 300)) return false;
    if (!value) return true;
    if (field.type === 'date') return day(value);
    if (field.type === 'select') return field.options.some(([option]) => option === value);
    return key === 'taxYear' && validYear(value);
  });
}
const sourceList = routes => routes.map(source => ({label: source.label || source.title, url: source.url}));
const identity = fields => Object.fromEntries(Object.keys(contactLimits).map(key => [key, (fields[key] || '').trim()]));
function missingLetterDetails(topic, fields, contacts) {
  const missing = [];
  if (!contacts.fullName) missing.push('Your full name');
  if (!contacts.accountReference && (!contacts.address || lookupCouncil(contacts.postcode).status === 'invalid'))
    missing.push('Your Council Tax account reference, or the property address and a full postcode');
  const required = topic === 'wrong-start' ? ['billedFrom', 'actualStart'] :
    ['move-out', 'recovery'].includes(topic) ? ['moveOutDate'] : [];
  for (const key of required) if (!fields[key]) missing.push(fieldsByTopic[topic].find(field => field.key === key).label);
  return missing;
}
const finalChecks = [
  'Check the wording and add any missing facts before using the letter. Nothing has been sent.',
  'Keep the council’s reply and a copy of what you send. This draft does not change a bill, deadline or recovery action.'
];
const contactLine = fields => [fields.fullName && `Name: ${fields.fullName}`,
  (fields.address || fields.postcode) && `Property: ${[fields.address, fields.postcode].filter(Boolean).join(', ')}`,
  fields.accountReference && `Council Tax account: ${fields.accountReference}`].filter(Boolean).join('\n');

export function createFreeCheck(input, {asOf = arrangementToday()} = {}) {
  if (!validFreeCheckInput(input) || !day(asOf)) throw new Error('Check the council, problem and answers. Leave unknown details blank.');
  const {council: councilId, topic, fields} = input, council = COUNCILS[councilId];
  if (['actualStart', 'moveOutDate'].some(key => fields[key] && fields[key] > asOf))
    throw new Error('An actual moving date cannot be in the future. Leave it blank if you are unsure.');
  const contacts = identity(fields), recovery = council.moveRecoveryGuidance;
  let config = recovery, summary, draft, estimate = null, nextSteps = [],
    sources = sourceList([recovery.routes.challenge, recovery.routes.council]);
  if (topic === 'wrong-start') {
    draft = ['Subject: Please review the start date on my Council Tax bill',
      `Dear ${council.name} Council Tax team,`, contactLine(contacts),
      `The start date printed on my bill is ${fields.billedFrom || 'not yet confirmed'}. ` +
        `My actual move-in date is ${fields.actualStart || 'not yet confirmed'}.`,
      'My tenancy start and ownership or purchase dates are not recorded in this draft. Please tell me which dates and evidence you need.',
      'Please explain the date used to start my Council Tax liability, check it against my circumstances, and issue a corrected bill if appropriate. ' +
        'I am not assuming that the moving date alone decides when liability starts.',
      'Please confirm your decision and the next steps in writing, including the review or appeal route if I disagree.',
      'This draft does not change the bill, payment requirements, notice dates or recovery action. No evidence is attached. ' +
        'Prepared for my review; not sent from Councilo.'].filter(Boolean).join('\n\n');
    summary = 'Ask the council to check the dates and explain who is liable. Moving in and tenancy or ownership dates can differ.';
    nextSteps = ['Have your own tenancy or purchase dates and bill ready. Do not assume the moving date alone decides liability.'];
  } else if (topic === 'move-out' || topic === 'recovery') {
    draft = ['Subject: Please review my Council Tax account after moving out',
      `Dear ${council.name} Council Tax team,`, contactLine(contacts),
      fields.moveOutDate && `I moved out on ${fields.moveOutDate}.`,
      fields.tenancyEndDate && `My tenancy ended on ${fields.tenancyEndDate}.`,
      topic === 'move-out'
        ? 'I did not report the move at the time. Please tell me what is needed to correct the account.'
        : 'I am being chased for Council Tax after moving out. Please check whether an earlier moving report was recorded.',
      'Please review the billed period and provide an itemised statement, explaining the dates used to decide my liability. ' +
        'Moving out does not by itself establish when liability ended; please tell me which tenancy or ownership dates and evidence you need.',
      'Please issue a corrected final bill if appropriate and explain the next steps and review route in writing. ' +
        'Please confirm whether recovery can be paused during your review and whether you will notify any organisation you instructed. ' +
        'This request does not mean a pause has been agreed.',
      'No evidence is attached. I will continue following my current bill and notices until a change is confirmed. ' +
        'Prepared for my review; not sent from Councilo.'
    ].filter(Boolean).join('\n\n');
    summary = topic === 'recovery'
      ? 'Challenge the disputed period and ask for written confirmation of any hold. A dispute does not itself stop recovery.'
      : 'Prepare the missed moving report and ask for a corrected final bill if appropriate. Liability may continue beyond your moving date.';
    sources = sourceList([recovery.routes.moving, recovery.routes.challenge, recovery.routes.recovery]);
    nextSteps = [recovery.liabilityNote, recovery.recoveryNote, recovery.paymentNote];
  } else if (topic === 'hardship') {
    config = HARDSHIP_REQUEST_GUIDANCE[councilId]; sources = sourceList(config.routes);
    draft = ['Subject: Enquiry about discretionary Council Tax reduction',
      `Dear ${council.name} Council Tax team,`, contactLine(contacts),
      'I am struggling to pay my Council Tax. Please explain how to ask for discretionary reduction under section 13A(1)(c), ' +
        'which periods can be considered and what other help may be available.',
      {income: 'My income has reduced.', costs: 'My essential costs have increased.',
        both: 'My income has reduced and my essential costs have increased.'}[fields.reason],
      {checked: 'I have checked other Council Tax help; please confirm any further options.',
        pending: 'I am waiting for a response about other Council Tax help.',
        'not-checked': 'I have not yet checked other Council Tax help.'}[fields.otherHelp],
      'Please explain the current application process and how to provide any financial evidence securely through your official service. ' +
        'No evidence is attached; this enquiry is not a complete application.',
      'Please confirm your advice and any decision in writing. This request is not an award, debt cancellation, payment change or recovery hold. ' +
        'I will continue following my current bill and notices until a change is confirmed.',
      'Prepared for my review; not sent from Councilo.'
    ].filter(Boolean).join('\n\n');
    summary = 'Ask about discretionary Council Tax help. This is an enquiry draft, not an eligibility decision or a complete application.';
    nextSteps = [config.note, config.distinction, 'Provide financial evidence directly through the council’s official process, not in this check.'];
  } else if (topic === 'instalments') {
    config = BILL_REQUEST_GUIDANCE[councilId]; sources = sourceList(config.routes);
    draft = ['Subject: Request for twelve Council Tax instalments',
      `Dear ${council.name} Council Tax team,`, contactLine(contacts),
      `Please arrange twelve monthly instalments${fields.taxYear ? ` for ${fields.taxYear}` : ''}, if available for my account. ` +
        'If twelve payments are not available, please explain the remaining instalment schedule you can offer.',
      { 'up-to-date': 'My records indicate my payments are up to date; please check your records.',
        behind: 'I am behind with payments; please explain the available options.' }[fields.paymentStatus],
      'Please confirm the payment dates, amounts and start date in writing, and any action I need to take.',
      'I will continue following my current bill and notices until a change is confirmed. ' +
        'This request is not an agreed arrangement, reduced bill, payment change or recovery hold.',
      'Prepared for my review; not sent from Councilo. No bank details or payment authority are included.'
    ].filter(Boolean).join('\n\n');
    summary = 'Ask for twelve instalments or the remaining schedule available to your account. Keep following your current bill until confirmed.';
    nextSteps = [config.note, 'Compare the council’s written schedule with your request before changing any payment arrangement.'];
  } else if (topic === 'discount-removal') {
    const discount = {single: 'single-person discount', student: 'student discount or exemption'}[fields.discountType] || 'discount or exemption';
    draft = ['Subject: Please review the removal of my Council Tax discount',
      `Dear ${council.name} Council Tax team,`, contactLine(contacts),
      `Please review the removal of my ${discount}${fields.removedFrom ? ` from ${fields.removedFrom}` : ''}.`,
      'Please explain the reason, effective dates, facts and calculation used for the decision. ' +
        'Tell me which evidence and dates you need to check whether the discount should apply, and how to provide it securely.',
      'Please confirm your decision and the appropriate review or appeal route in writing. No evidence is attached.',
      'This request does not confirm reinstatement, a refund, a changed bill, a deadline extension or a recovery hold. ' +
        'I will continue following my current bill and notices until a change is confirmed.',
      'Prepared for my review; not sent from Councilo.'
    ].filter(Boolean).join('\n\n');
    summary = 'Ask why the discount was removed and which dates and evidence the council used. No refund or reinstatement is assumed.';
    nextSteps = ['Compare the old bill, revised bill and decision letter. Ask which review or appeal route and notice dates apply.'];
  } else {
    const members = { 'one-adult': ['adult'], 'all-students': ['student'], 'two-one-student': ['adult', 'student'] }[fields.household] || ['unknown'];
    const tenure = fields.tenure || 'unknown';
    const assessment = assessHousehold(councilId, {adults: members.length, tenure,
      household: {version: 1, members, tenure, reviewedSignature: householdSignature(tenure, members)}}, {asOf});
    config = assessment.freshness; sources = sourceList(assessment.sources);
    summary = assessment.body;
    draft = [`Dear ${council.name} Council Tax team,`, contactLine(contacts),
      'Please help me check which Council Tax discounts, exemptions or low-income support may apply to my household.',
      fields.household && fields.household !== 'unknown' &&
        `Household description: ${fieldsByTopic.discounts[0].options.find(([id]) => id === fields.household)[1]}.`,
      'Please explain the evidence and application steps through your official process, and check whether support is already included on my bill.',
      'I am not treating this enquiry as a discount, exemption, repayment or change to my payment requirements.',
      'Prepared for review; not sent from Councilo.'].filter(Boolean).join('\n\n');
    nextSteps = [...assessment.checklist, assessment.note];
    if (assessment.savingExample) estimate = {pence: assessment.savingExample.savingPence,
      label: `Illustrative annual saving at ${assessment.savingExample.council} Band D for ${assessment.savingExample.taxYear}; ` +
        'not your bill, an award or money owed. Check whether a discount is already included.'};
  }
  const delivery = councilLetterDelivery(councilId, topic);
  if (!sources.some(source => source.url === delivery.url)) sources.push({label: delivery.label, url: delivery.url});
  const current = config.checked <= asOf && asOf < config.reviewAfter &&
    LETTER_DELIVERY_REVIEW.checked <= asOf && asOf < LETTER_DELIVERY_REVIEW.reviewAfter;
  if (!current) {
    summary = 'This guidance needs a fresh source check. Use the draft to ask the council for the current position; no entitlement is confirmed.';
    estimate = null;
    nextSteps = ['Check the official sources below or speak to an adviser before relying on older guidance.'];
  }
  return {title: FREE_CHECK_TOPICS.find(item => item.id === topic).label, summary, draft,
    delivery, missingDetails: missingLetterDetails(topic, fields, contacts),
    nextSteps: [...nextSteps, ...finalChecks], sources, checked: config.checked, reviewAfter: config.reviewAfter,
    current, estimate, urgent: topic === 'recovery'};
}
