import {arrangementToday, validArrangementPreparedOn} from './arrangement-comparison.js';

export const discountRemovalToday = arrangementToday;
export const validDiscountRemovalPreparedOn = validArrangementPreparedOn;
export const DISCOUNT_REMOVAL_EVIDENCE = Object.freeze({
  award: 'Earlier discount decision',
  oldBill: 'Bill showing the earlier discount',
  newBill: 'Revised bill or removal letter',
  datedFacts: 'Dated household or course evidence',
  report: 'Earlier change report or council reply',
});
const labels = {
  single: 'single-person discount',
  student: 'student discount or exemption',
  other: 'other discount',
};
const date = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const text = (value, max) =>
  typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const optionalDate = (value) => value === '' || date(value);
const period = (from, to) => optionalDate(from) && optionalDate(to) && (!from || !to || from <= to);
const fields = [
  'version',
  'councilId',
  'discountType',
  'decisionDate',
  'removedFrom',
  'removedTo',
  'evidenceFrom',
  'evidenceTo',
  'evidenceLabel',
  'reason',
  'evidence',
];

export function freshDiscountRemoval(councilId) {
  if (!['newham', 'southwark'].includes(councilId)) throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    discountType: 'single',
    decisionDate: '',
    removedFrom: '',
    removedTo: '',
    evidenceFrom: '',
    evidenceTo: '',
    evidenceLabel: '',
    reason: '',
    evidence: [],
  };
}
export function validDiscountRemoval(value, today = discountRemovalToday()) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((key) => Object.hasOwn(value, key)) &&
    value.version === 1 &&
    ['newham', 'southwark'].includes(value.councilId) &&
    Object.hasOwn(labels, value.discountType) &&
    date(today) &&
    optionalDate(value.decisionDate) &&
    (!value.decisionDate || value.decisionDate <= today) &&
    period(value.removedFrom, value.removedTo) &&
    period(value.evidenceFrom, value.evidenceTo) &&
    text(value.evidenceLabel, 100) &&
    text(value.reason, 240) &&
    Array.isArray(value.evidence) &&
    value.evidence.length <= 5 &&
    new Set(value.evidence).size === value.evidence.length &&
    value.evidence.every((key) => Object.hasOwn(DISCOUNT_REMOVAL_EVIDENCE, key)),
  );
}
export function compareDiscountRemoval(value, today = discountRemovalToday()) {
  if (!validDiscountRemoval(value, today))
    throw new Error(
      'Check the council, dates and evidence labels; start dates must not follow end dates.',
    );
  const complete = value.removedFrom && value.removedTo && value.evidenceFrom && value.evidenceTo;
  if (!complete)
    return {
      relation: 'unknown',
      overlapDays: null,
      explanation:
        'The dates are incomplete. Ask the council to identify the removed period and check which dates your evidence covers.',
    };
  const start = value.removedFrom > value.evidenceFrom ? value.removedFrom : value.evidenceFrom;
  const end = value.removedTo < value.evidenceTo ? value.removedTo : value.evidenceTo;
  const overlapDays = start > end ? 0 : (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  return {
    relation:
      overlapDays === 0
        ? 'none'
        : value.evidenceFrom <= value.removedFrom && value.evidenceTo >= value.removedTo
          ? 'covers'
          : 'partial',
    overlapDays,
    explanation:
      overlapDays === 0
        ? 'The evidence dates do not overlap the removed period. Find evidence for that period or ask the council to explain its dates.'
        : `The entered evidence dates overlap ${overlapDays} day(s) of the removed period. Date overlap alone does not establish entitlement.`,
  };
}
export function discountRemovalDraft(value, today = discountRemovalToday()) {
  const compared = compareDiscountRemoval(value, today);
  const range = (from, to) => `${from || 'start unknown'} to ${to || 'end unknown'}`;
  return [
    `Please review the removal of my ${labels[value.discountType]}.`,
    `Decision letter: ${value.decisionDate || 'date unknown'}. Removed period: ${range(value.removedFrom, value.removedTo)}.`,
    `My evidence: ${value.evidenceLabel || 'source not yet identified'}; dates ${range(value.evidenceFrom, value.evidenceTo)}.`,
    compared.explanation,
    `Copies I have identified (not attached): ${value.evidence.map((key) => DISCOUNT_REMOVAL_EVIDENCE[key]).join('; ') || 'none yet'}.`,
    `Why I ask for a review: ${value.reason || 'Please explain the reason and effective date used to remove the discount.'}`,
    'Please explain the facts, period and calculation used, check the evidence I provide, and confirm the appropriate review or appeal route.',
    'This preparation is not sent. No discount, changed bill, deadline extension or recovery hold is confirmed.',
  ].join('\n');
}
export function discountRemovalCase(
  item,
  value,
  draft,
  preparedOn = discountRemovalToday(),
  today = discountRemovalToday(),
) {
  if (!validDiscountRemovalPreparedOn(preparedOn, today))
    throw new Error('Check the preparation date before saving.');
  const generated = discountRemovalDraft(value, preparedOn);
  if (
    !item ||
    !Array.isArray(item.logs) ||
    typeof draft !== 'string' ||
    !draft.trim() ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft)
  )
    throw new Error('Keep the original case and review your query before saving.');
  const note =
    `Discount removal review prepared — not sent\n${generated}` +
    (draft === generated ? '' : `\n\nResident-edited query:\n${draft}`);
  if (note.length > 2000)
    throw new Error(
      'This preparation is too long for one case note. Keep a copy and shorten your query; nothing was discarded.',
    );
  const next = structuredClone(item);
  if (!next.logs.some((log) => log.text === note)) {
    if (next.logs.length >= 200)
      throw new Error('This case history is full. Keep a copy; nothing was discarded.');
    next.logs.push({date: preparedOn, text: note});
  }
  return next;
}
