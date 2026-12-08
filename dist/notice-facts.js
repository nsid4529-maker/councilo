import {noticeCountdown} from './notice-countdown.js';
import {documentIdValid, validDocumentMetadata} from './documents-model.js';

export const NOTICE_TYPES = ['reminder', 'final-notice', 'summons', 'enforcement'];
const noticeKeys = value => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === [
    'version', 'documentId', 'documentReviewedAt', 'council', 'documentType',
    'accountReference', 'taxYear', 'noticeDate', 'deadline', 'hearingDate',
    'demandPence', 'printedCostsPence'
  ].sort().join(',');
const noticeInstant = value => typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
export function validNoticeFact(value) {
  if (!noticeKeys(value) || value.version !== 1 || !documentIdValid(value.documentId) ||
      !noticeInstant(value.documentReviewedAt) || !['newham', 'southwark'].includes(value.council) ||
      !NOTICE_TYPES.includes(value.documentType)) return false;
  return validDocumentMetadata({
    documentType: value.documentType, accountReference: value.accountReference,
    taxYear: value.taxYear, noticeDate: value.noticeDate, deadline: value.deadline,
    hearingDate: value.hearingDate, totalPence: value.demandPence
  }) && (value.printedCostsPence === null ||
    (value.documentType === 'summons' && Number.isSafeInteger(value.printedCostsPence) &&
      value.printedCostsPence >= 0 && value.printedCostsPence <= 1e9));
}
export function validNoticeFacts(value, council) {
  return value === undefined || (Array.isArray(value) && value.length <= 10 &&
    value.every(item => validNoticeFact(item) && (!council || item.council === council)) &&
    new Set(value.map(item => item.documentId.toLowerCase())).size === value.length);
}
export function validNoticeFactsUpdate(previous, next) {
  return validNoticeFacts(previous) && validNoticeFacts(next) &&
    (previous || []).every((item, index) => JSON.stringify(item) === JSON.stringify(next?.[index]));
}
export function noticeFactFromDocument(document) {
  if (!document || document.redactionConfirmed !== true || !document.reviewedAt ||
      !validDocumentMetadata(document.metadata)) return null;
  const meta = document.metadata;
  const value = {
    version: 1, documentId: document.id, documentReviewedAt: document.reviewedAt,
    council: document.council, documentType: meta.documentType,
    accountReference: meta.accountReference, taxYear: meta.taxYear,
    noticeDate: meta.noticeDate, deadline: meta.deadline, hearingDate: meta.hearingDate,
    demandPence: meta.totalPence, printedCostsPence: meta.printedCostsPence ?? null
  };
  return validNoticeFact(value) ? value : null;
}
export function noticeFactMatchesDocument(fact, document, council, caseId) {
  const actual = noticeFactFromDocument(document);
  return Boolean(actual && fact.council === council &&
    (!document.caseId || document.caseId === caseId) &&
    Object.keys(actual).every(key => actual[key] === fact[key]));
}
export function appendNoticeFact(item, document) {
  const fact = noticeFactFromDocument(document);
  if (!fact || !validNoticeFacts(item.noticeFacts, document.council))
    throw new Error('Review the exact notice metadata before linking its summary.');
  const existing = item.noticeFacts?.find(value => value.documentId === fact.documentId);
  if (existing) {
    if (!noticeFactMatchesDocument(existing, document, document.council, item.id))
      throw new Error('This notice source changed. Keep the original case and review a separate copy.');
    return item;
  }
  if ((item.noticeFacts?.length || 0) >= 10)
    throw new Error('This case already has ten notice summaries. Keep the originals and use a separate case.');
  return {...item, noticeFacts: [...(item.noticeFacts || []), fact]};
}
const noticeMoney = value => value === null ? 'Not recorded' :
  new Intl.NumberFormat('en-GB', {style: 'currency', currency: 'GBP'}).format(value / 100);
export function noticeFactLines(fact) {
  if (!validNoticeFact(fact)) return [];
  return [
    `Reviewed ${fact.documentType.replaceAll('-', ' ')} · ${fact.council === 'newham' ? 'Newham' : 'Southwark'}`,
    `Printed notice amount: ${noticeMoney(fact.demandPence)}`,
    ...(fact.documentType === 'summons' ? [`Separately printed costs: ${noticeMoney(fact.printedCostsPence)}`,
      'Costs are shown separately. They are not added to or subtracted from the printed notice amount.'] : []),
    ...(fact.demandPence !== null && fact.demandPence < 0 ?
      ['The printed amount is negative. It is not treated as a payable balance; check its meaning with the council.'] : []),
    `Account reference: ${fact.accountReference || 'Not recorded'} · Tax year: ${fact.taxYear || 'Not recorded'}`,
    `Date printed on notice: ${fact.noticeDate || 'Not recorded'}`,
    `Deadline printed on notice: ${fact.deadline || 'Not recorded'}`,
    `Hearing date printed on notice: ${fact.hearingDate || 'Not recorded'}`,
    `Source: archived reviewed copy; reviewed ${fact.documentReviewedAt.slice(0, 10)}.`,
    'These are original printed facts, not a current balance or proof of payment. Later case dates stay separate. Archive availability is not rechecked here.'
  ];
}

export function noticeCaseSummary(item, {councilId, now = new Date()} = {}) {
  const facts = item.noticeFacts || [];
  if (!validNoticeFacts(facts, councilId)) return '';
  if (!facts.length) {
    if (!NOTICE_TYPES.includes(item.type) && !item.issue?.facts?.noticeStage) return '';
    const result = noticeCountdown({
      deadline: item.deadline || '', deadlineReviewed: false,
      noticeDate: '', conflictingDeadline: ''
    }, {councilId, now, source: 'Resident case date; archived notice review not recorded'});
    return [result.label, result.source, result.context, ...result.warnings].join('\n');
  }
  return facts.map(fact => {
    const alternatives = [item.deadline || '',
      item.dateKind === 'notice' ? item.due : '', ...facts.map(value => value.deadline)];
    const result = noticeCountdown({
      deadline: fact.deadline, deadlineReviewed: true, noticeDate: fact.noticeDate,
      conflictingDeadline: alternatives.find(value => value && value !== fact.deadline) || ''
    }, {councilId, now, source: `Reviewed ${fact.documentType.replaceAll('-', ' ')} copy`});
    return [...noticeFactLines(fact), result.label, result.context, ...result.warnings].join('\n');
  }).join('\n\n');
}
