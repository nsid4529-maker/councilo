import {documentIdValid} from './documents-model.js';
// Private links to resident-reviewed copies, never council payment confirmation.
const receiptKeys = (value, keys) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const receiptInstant = value =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;
export function paymentReceiptTaxYear(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})\/(\d{2}|\d{4})$/.exec(value);
  if (!match) return null;
  const start = Number(match[1]),
    end = start + 1;
  return match[2] ===
    (match[2].length === 2 ? String(end).slice(-2) : String(end))
    ? `${start}/${end}`
    : null;
}
export function validPaymentReceipt(value) {
  return Boolean(
    receiptKeys(value, [
      'version',
      'documentId',
      'accountReference',
      'documentReviewedAt',
      'linkedAt'
    ]) &&
    value.version === 1 &&
    documentIdValid(value.documentId) &&
    typeof value.accountReference === 'string' &&
    value.accountReference.trim() === value.accountReference &&
    value.accountReference.length > 0 &&
    value.accountReference.length <= 30 &&
    !/[\u0000-\u001f\u007f]/.test(value.accountReference) &&
    receiptInstant(value.documentReviewedAt) &&
    receiptInstant(value.linkedAt)
  );
}
export function paymentReceiptMatchesDocument(
  payment,
  receipt,
  document,
  councilId
) {
  const year = paymentReceiptTaxYear(payment?.year),
    metadata = document?.metadata;
  return Boolean(
    validPaymentReceipt(receipt) &&
    year &&
    ['newham', 'southwark'].includes(councilId) &&
    document?.id === receipt.documentId &&
    document.council === councilId &&
    (document.status === undefined || document.status === 'ready') &&
    document.redactionConfirmed === true &&
    document.reviewedAt === receipt.documentReviewedAt &&
    metadata &&
    ['confirmation', 'other'].includes(metadata.documentType) &&
    typeof metadata.accountReference === 'string' &&
    typeof metadata.taxYear === 'string' &&
    (!metadata.accountReference ||
      metadata.accountReference === receipt.accountReference) &&
    (!metadata.taxYear || paymentReceiptTaxYear(metadata.taxYear) === year)
  );
}
export function paymentWithReceipt(
  payment,
  document,
  accountReference,
  now = new Date().toISOString()
) {
  const receipt = {
    version: 1,
    documentId: document?.id,
    accountReference:
      typeof accountReference === 'string'
        ? accountReference.trim()
        : accountReference,
    documentReviewedAt: document?.reviewedAt,
    linkedAt: now
  };
  if (
    !paymentReceiptMatchesDocument(
      payment,
      receipt,
      document,
      document?.council
    )
  )
    throw new Error(
      'Choose a reviewed confirmation or other receipt copy for this council account and tax year. Missing archive account/year details require your own check.'
    );
  return {...structuredClone(payment), receipt};
}
export function paymentWithoutReceipt(payment) {
  const next = structuredClone(payment);
  delete next.receipt;
  return next;
}
export function paymentReceiptNeedsVerification(previous, next) {
  return Boolean(
    next?.receipt &&
    (!previous?.receipt ||
      JSON.stringify(previous.receipt) !== JSON.stringify(next.receipt) ||
      previous.year !== next.year ||
      previous.date !== next.date ||
      previous.amount !== next.amount)
  );
}
