import {
  arrangementToday,
  validArrangementPreparedOn,
  arrangementMoney,
} from './arrangement-comparison.js';

const day = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const keys = (value, names) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === names.length &&
  names.every((name) => Object.hasOwn(value, name));
const money = (value) =>
  value === null || (Number.isSafeInteger(value) && value >= 0 && value <= 1e9);
const period = (value) =>
  keys(value, ['start', 'end']) &&
  [value.start, value.end].every((date) => date === '' || day(date)) &&
  (!value.start || !value.end || value.start <= value.end);
const award = (value) =>
  keys(value, ['amountPence', 'period']) && money(value.amountPence) && period(value.period);
export function freshSupportOverpayment(councilId) {
  if (!['newham', 'southwark'].includes(councilId)) throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    accountReference: '',
    letterDate: '',
    previous: {amountPence: null, period: {start: '', end: ''}},
    revised: {amountPence: null, period: {start: '', end: ''}},
    liability: {start: '', end: ''},
    printedIncreasePence: null,
  };
}
export function validSupportOverpayment(value) {
  return Boolean(
    keys(value, [
      'version',
      'councilId',
      'accountReference',
      'letterDate',
      'previous',
      'revised',
      'liability',
      'printedIncreasePence',
    ]) &&
    value.version === 1 &&
    ['newham', 'southwark'].includes(value.councilId) &&
    typeof value.accountReference === 'string' &&
    value.accountReference.length <= 30 &&
    !/[\u0000-\u001f\u007f]/.test(value.accountReference) &&
    (value.letterDate === '' || day(value.letterDate)) &&
    award(value.previous) &&
    award(value.revised) &&
    period(value.liability) &&
    money(value.printedIncreasePence),
  );
}
const shownPeriod = (p) => `${p.start || 'start unknown'} to ${p.end || 'end unknown'}`;
export function compareSupportOverpayment(value) {
  if (!validSupportOverpayment(value))
    throw new Error('Check the copied amounts and dates; leave unknown facts blank.');
  const {previous, revised, liability} = value;
  const samePeriod = Boolean(
    previous.period.start &&
    previous.period.end &&
    previous.period.start === revised.period.start &&
    previous.period.end === revised.period.end,
  );
  const reductionPence =
    samePeriod && previous.amountPence !== null && revised.amountPence !== null
      ? previous.amountPence - revised.amountPence
      : null;
  const unexplainedPence =
    reductionPence !== null && value.printedIncreasePence !== null
      ? value.printedIncreasePence - reductionPence
      : null;
  const outsideLiability = Boolean(
    liability.start &&
    liability.end &&
    [previous.period, revised.period].some(
      (p) => p.start && p.end && (p.start < liability.start || p.end > liability.end),
    ),
  );
  return {samePeriod, reductionPence, unexplainedPence, outsideLiability};
}
export function supportOverpaymentDraft(value) {
  const result = compareSupportOverpayment(value);
  return [
    `Please explain and review the Council Tax Reduction change for ${value.councilId === 'newham' ? 'Newham' : 'Southwark'}.`,
    `Account: ${value.accountReference || 'not known'}; decision letter: ${value.letterDate || 'date unknown'}.`,
    `Previous support: ${arrangementMoney(value.previous.amountPence)} for ${shownPeriod(value.previous.period)}.`,
    `Revised support: ${arrangementMoney(value.revised.amountPence)} for ${shownPeriod(value.revised.period)}.`,
    `Liability period printed on my bill: ${shownPeriod(value.liability)}.`,
    `Extra charge printed in the letter: ${arrangementMoney(value.printedIncreasePence)}. This is not my outstanding balance.`,
    result.reductionPence === null
      ? 'A support difference cannot be calculated: amounts or identical covered periods are missing. Please give a period-by-period breakdown.'
      : `For the same copied period, previous minus revised support = ${arrangementMoney(result.reductionPence)}. ` +
        'A negative difference means more support, not an extra charge.',
    result.unexplainedPence === null
      ? 'The printed extra charge cannot yet be reconciled.'
      : `Printed extra charge minus that support difference = ${arrangementMoney(result.unexplainedPence)}. ` +
        (result.unexplainedPence === 0
          ? 'The arithmetic matches; entitlement and council allocation remain unverified.'
          : 'Please explain this difference and any other adjustments.'),
    result.outsideLiability
      ? 'A support period extends outside my copied bill liability period. Please check the dates; I have not assumed which is correct.'
      : '',
    'These are my copied figures, not a benefit calculation or proof of liability. Please explain the reason for the change, ' +
      'check the affected periods and tell me the review/appeal route and actual deadline. Nothing here confirms a collection hold.',
  ]
    .filter(Boolean)
    .join('\n');
}
export function supportOverpaymentCase(item, value, draft, preparedOn = arrangementToday()) {
  if (
    !validArrangementPreparedOn(preparedOn) ||
    !validSupportOverpayment(value) ||
    (value.letterDate && value.letterDate > preparedOn)
  )
    throw new Error('Check the comparison date and the copied decision date.');
  if (
    !item ||
    !Array.isArray(item.logs) ||
    typeof draft !== 'string' ||
    !draft.trim() ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft)
  )
    throw new Error('Keep the original case and review the query before saving.');
  const generated = supportOverpaymentDraft(value);
  const text =
    `Support change checked — not sent\n${generated}` +
    (draft === generated ? '' : `\nResident-edited query:\n${draft}`);
  if (text.length > 2000)
    throw new Error(
      'This preparation is too long for a case note. Keep a copy and shorten the edited query; nothing was discarded.',
    );
  const next = structuredClone(item);
  if (!next.logs.some((log) => log.text === text)) {
    if (next.logs.length >= 200)
      throw new Error('This case history is full. Keep a copy; nothing was discarded.');
    next.logs.push({date: preparedOn, text});
  }
  return next;
}
