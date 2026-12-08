import {
  arrangementToday,
  validArrangementPreparedOn
} from './arrangement-comparison.js';

const text = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);
const day = (value) =>
  typeof value === 'string' &&
  /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const taxYear = (value) =>
  typeof value === 'string' &&
  /^20\d{2}\/\d{2}$/.test(value) &&
  Number(value.slice(5)) === (Number(value.slice(0, 4)) + 1) % 100;
export function nextBillTaxYear(now = arrangementToday()) {
  if (!day(now)) throw new Error('Check the preparation date.');
  const year = Number(now.slice(0, 4)) + (now.slice(5) >= '04-01' ? 1 : 0);
  return `${year}/${String((year + 1) % 100).padStart(2, '0')}`;
}
export function billRequestPrompt(year, now = arrangementToday()) {
  if (!taxYear(year) || !day(now))
    throw new Error('Use a Council Tax year such as 2027/28.');
  const start = year.slice(0, 4) + '-04-01',
    before = now < start,
    planningYear = before ? year : nextBillTaxYear(now),
    suggested = planningYear.slice(0, 4) + '-03-01';
  return {
    suggestedCheckDate: suggested < now ? now : suggested,
    text: before
      ? `Council Tax year ${year} starts on ${start}. Ask about twelve instalments before it starts. The suggested personal check date is a\
 Councilo planning prompt, not a council deadline or confirmation of availability.`
      : `Council Tax year ${year} has already started. Ask what remaining schedule is available. For twelve instalments in ${planningYear},\
 review the request before ${planningYear.slice(0, 4)}-04-01. The suggested personal check date is a Councilo planning prompt, not a council deadline.`
  };
}
export function freshBillRequest(councilId, now = arrangementToday()) {
  if (!['newham', 'southwark'].includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    fullName: '',
    address: '',
    postcode: '',
    accountReference: '',
    taxYear: nextBillTaxYear(now),
    preferredDay: '',
    paymentMethod: '',
    paymentStatus: '',
    checkDate: ''
  };
}
export function validBillRequest(value) {
  const keys = [
    'version',
    'councilId',
    'fullName',
    'address',
    'postcode',
    'accountReference',
    'taxYear',
    'preferredDay',
    'paymentMethod',
    'paymentStatus',
    'checkDate'
  ];
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key)) &&
    value.version === 1 &&
    ['newham', 'southwark'].includes(value.councilId) &&
    text(value.fullName, 120) &&
    text(value.address, 300) &&
    text(value.postcode, 12) &&
    text(value.accountReference, 30) &&
    taxYear(value.taxYear) &&
    typeof value.preferredDay === 'string' &&
    (value.preferredDay === '' ||
      /^(?:[1-9]|[12]\d|3[01])$/.test(value.preferredDay)) &&
    ['', 'direct-debit', 'other', 'unknown'].includes(value.paymentMethod) &&
    ['', 'up-to-date', 'behind', 'unknown'].includes(value.paymentStatus) &&
    (value.checkDate === '' || day(value.checkDate))
  );
}
export function billRequestDraft(value) {
  if (!validBillRequest(value))
    throw new Error(
      'Check the tax year, preferred day and optional details.'
    );
  const method =
      {
        'direct-debit': 'I currently pay by Direct Debit.',
        other: 'I currently use another payment method.'
      }[value.paymentMethod] ||
      'My current payment method is not confirmed here.',
    status =
      {
        'up-to-date':
          'My records indicate my payments are up to date; please check your records.',
        behind:
          'I am behind with payments; please explain the available options.'
      }[value.paymentStatus] ||
      'I have not confirmed whether my payments are up to date.';
  return [
    'Subject: Request for twelve Council Tax instalments',
    `Dear ${value.councilId === 'newham' ? 'Newham' : 'Southwark'} Council Tax team,`,
    ...(value.fullName ? [`Name: ${value.fullName}`] : []),
    `Property: ${[value.address, value.postcode].filter(Boolean).join(', ') || '[add the property address]'}.`,
    `Council Tax account: ${value.accountReference || 'not yet provided'}. Council Tax year: ${value.taxYear}.`,
    'Please arrange twelve monthly instalments for this Council Tax year if available. If the timing or status of my account prevents twelve\
 payments, please explain the remaining instalments and other options.',
    method,
    status,
    value.preferredDay
      ? `My preferred payment day is ${value.preferredDay} of the month, if available. Please confirm the dates you can offer.`
      : 'Please confirm the available payment dates.',
    'Please confirm the schedule, amounts and start date in writing, and any action I must take. I am not treating this request as an agreed\
 plan, reduced bill, payment change or recovery hold. I will check my current bill and notices.',
    'Prepared for my review; not sent from Councilo. No bank details or payment authority are included.'
  ].join('\n\n');
}
export function billRequestCase(
  item,
  value,
  draft,
  preparedOn = arrangementToday(),
  caseId = item?.id
) {
  if (
    !validBillRequest(value) ||
    !validArrangementPreparedOn(preparedOn) ||
    !text(caseId, 100) ||
    !caseId.trim() ||
    (item && (item.id !== caseId || !Array.isArray(item.logs))) ||
    typeof draft !== 'string' ||
    !draft.trim() ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft)
  )
    throw new Error(
      'Keep the original case and review the instalment request before saving.'
    );
  const note = `Twelve-instalment request — reviewed, not sent\n${draft}${value.checkDate ? `\nPersonal planning check: ${value.checkDate}; not a\
 council deadline.` : ''}`;
  if (note.length > 2000)
    throw new Error(
      'This request is too long for a case note. Shorten it or keep a copy; nothing was discarded.'
    );
  const next = item
    ? structuredClone(item)
    : {
        id: caseId,
        type: 'payment-request',
        title: 'Request twelve Council Tax instalments',
        status: 'Draft',
        due: value.checkDate,
        urgent: false,
        notes:
          'Review and send the request yourself through the official council route. No payment arrangement is confirmed.',
        logs: [],
        checkDate: value.checkDate,
        dateKind: value.checkDate ? 'check' : 'unknown'
      };
  if (!next.logs.some((log) => log.text === note)) {
    if (next.logs.length >= 200)
      throw new Error(
        'This case history is full. Keep a copy; nothing was discarded.'
      );
    next.logs.push({date: preparedOn, text: note});
  }
  return next;
}
