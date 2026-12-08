import {escapeHTML as escape} from './model.js';
import {documentIdValid, validDocumentInput} from './documents-model.js';
import {paymentReceiptMatchesDocument, paymentReceiptTaxYear} from './payment-receipts.js';
import {arrangementComparisonRecords, arrangementComparisonRecordText} from './arrangement-comparison.js';

export const PAYMENT_PACK_MAX_DOCUMENTS = 6;
export const PAYMENT_PACK_MAX_PAGES = 24;
export const PAYMENT_PACK_MAX_BASE64 = 16 * 1024 * 1024;
const prefix = 'Arrangement comparison prepared — not sent\n';
// Compatibility only: never derive a new structured record from these older notes.
function legacyComparisons(item, councilId, represented) {
  return (item?.logs || []).flatMap((log, index) => {
    if (represented.has(index)) return [];
    if (typeof log.text !== 'string' || log.text.length > 2000 || !log.text.startsWith(prefix))
      return [];
    const lines = log.text.slice(prefix.length).split('\n');
    if (
      lines[0] !==
      `Please review recovery activity against my recorded arrangement for ${councilId === 'newham' ? 'Newham' : 'Southwark'}.`
    )
      return [];
    const match = /^Account (.{1,30}); year (\d{4}\/(?:\d{2}|\d{4})); arrangement .+\.$/.exec(
      lines[1] || '',
    );
    if (!match || !paymentReceiptTaxYear(match[2])) return [];
    return [
      {
        index,
        source: 'legacy-log',
        date: log.date,
        text: log.text,
        accountReference: match[1],
        taxYear: paymentReceiptTaxYear(match[2]),
        referenceIds: [
          ...new Set(
            [...log.text.matchAll(/Archived copy ([a-f0-9-]{36})/gi)]
              .map((value) => value[1])
              .filter(documentIdValid),
          ),
        ],
        unlinkedCount: lines.filter(
          (line) => /^Payment \d+:/.test(line) && /; proof not linked;/.test(line),
        ).length,
      },
    ];
  });
}
export function paymentPackComparisons(item, councilId) {
  if (!['newham', 'southwark'].includes(councilId)) return [];
  let entries;
  // A malformed present field must not downgrade to parsing its generated note.
  try { entries = arrangementComparisonRecords(item, councilId); }
  catch { return []; }
  const structured = entries.map(entry => ({
    index: entry.logIndex,
    source: 'structured',
    date: entry.preparedOn,
    text: arrangementComparisonRecordText(entry),
    accountReference: entry.value.accountReference,
    taxYear: paymentReceiptTaxYear(entry.value.taxYear),
    referenceIds: [...new Set(entry.value.payments.map(payment => payment.proofDocumentId).filter(Boolean))],
    unlinkedCount: entry.value.payments.filter(payment => !payment.proofDocumentId).length
  }));
  return [...structured, ...legacyComparisons(item, councilId, new Set(entries.map(entry => entry.logIndex)))];
}
function matchingPayment(payments, summary, comparison, item, councilId) {
  return (payments || []).find(
    (payment) =>
      payment.paid === true &&
      paymentReceiptTaxYear(payment.year) === comparison.taxYear &&
      payment.receipt?.accountReference === comparison.accountReference &&
      comparison.referenceIds.includes(payment.receipt?.documentId) &&
      (!summary.caseId || summary.caseId === item.id) &&
      summary.metadata?.accountReference === comparison.accountReference &&
      paymentReceiptTaxYear(summary.metadata?.taxYear) === comparison.taxYear &&
      paymentReceiptMatchesDocument(payment, payment.receipt, summary, councilId),
  );
}
export function paymentPackCandidates(documents, payments, comparison, item, councilId) {
  if (!comparison || !item?.id || !Array.isArray(documents)) return [];
  const ids = new Set();
  return documents.filter(
    (summary) =>
      summary?.status === 'ready' &&
      documentIdValid(summary.id) &&
      !ids.has(summary.id) &&
      matchingPayment(payments, summary, comparison, item, councilId) &&
      ids.add(summary.id),
  );
}
export function paymentPackRecordMatches(record, summary, payments, comparison, item, councilId) {
  if (!record || !paymentPackCandidates([summary], payments, comparison, item, councilId).length)
    return false;
  const {createdAt, reviewedAt, ...input} = record;
  return Boolean(
    validDocumentInput(input) &&
    record.id === summary.id &&
    record.council === councilId &&
    record.caseId === summary.caseId &&
    reviewedAt === summary.reviewedAt &&
    JSON.stringify(record.metadata) === JSON.stringify(summary.metadata) &&
    matchingPayment(payments, record, comparison, item, councilId),
  );
}
export function buildPaymentEvidencePack({
  item,
  councilId,
  comparison,
  payments,
  summaries,
  records,
}) {
  const original = paymentPackComparisons(item, councilId).find(
    (value) => value.index === comparison?.index,
  );
  if (!original || JSON.stringify(original) !== JSON.stringify(comparison))
    throw new Error('The saved comparison changed. Reopen it.');
  if (
    !Array.isArray(records) ||
    !records.length ||
    records.length > PAYMENT_PACK_MAX_DOCUMENTS ||
    new Set(records.map((record) => record?.id)).size !== records.length
  )
    throw new Error('Choose one to six different reviewed receipt copies.');
  let pages = 0,
    bytes = 0;
  for (const record of records) {
    const summary = summaries.find((value) => value.id === record?.id);
    if (!paymentPackRecordMatches(record, summary, payments, comparison, item, councilId))
      throw new Error(
        'A receipt is missing, changed or does not match this account, year and case.',
      );
    pages += record.pages.length;
    bytes += record.pages.reduce((sum, page) => sum + page.png.length, 0);
    if (pages > PAYMENT_PACK_MAX_PAGES || bytes > PAYMENT_PACK_MAX_BASE64)
      throw new Error(
        'This pack is too large. Choose fewer copies; keep the remaining evidence separately.',
      );
  }
  const missing = comparison.referenceIds.filter(
    (id) => !records.some((record) => record.id === id),
  );
  const incomplete = missing.length > 0 || comparison.unlinkedCount > 0;
  const manifest = records
    .map(
      (record, index) =>
        `<li>Attachment ${index + 1}: ${escape(record.id)} — ` +
        `${record.pages.length} reviewed redacted page(s), account ${escape(record.metadata.accountReference)}, ` +
        `tax year ${escape(record.metadata.taxYear)}, document date ${escape(record.metadata.noticeDate || 'not recorded')}. ` +
        `Archive review: ${escape(record.reviewedAt)}. These are resident-linked copies; payment allocation is unconfirmed.</li>`,
    )
    .join('');
  const attachments = records
    .map(
      (record, index) =>
        `<section><h2>Attachment ${index + 1}</h2>` +
        record.pages
          .map(
            (page, pageIndex) =>
              `<figure><img alt="Attachment ${index + 1}, redacted page ${pageIndex + 1}" src="data:image/png;base64,${page.png}"></figure>`,
          )
          .join('') +
        '</section>',
    )
    .join('');
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">` +
    `<title>Payment evidence — unsent</title><style>body{font:16px/1.5 system-ui;max-width:850px;margin:2rem auto;padding:0 1rem;color:#111}` +
    `pre{white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%}section{break-before:page}li{overflow-wrap:anywhere}</style></head><body>` +
    `<h1>Payment evidence and recovery query</h1><p><strong>Unsent preparation — ` +
    `${incomplete ? 'some proof is missing' : 'referenced archived copies attached'}.</strong></p>` +
    `<p>${escape(councilId === 'newham' ? 'Newham' : 'Southwark')} · ${escape(item.title || 'Council tax case')} · ` +
    `Account ${escape(comparison.accountReference)} · ${escape(comparison.taxYear)}</p>` +
    `<p>Nothing has been submitted. This pack does not prove council receipt, agreed allocation, a complaint decision or a pause in recovery. ` +
    `Review the query and every page before using your chosen council channel. Keep original receipts. This file contains private information.</p>` +
    (comparison.source === 'legacy-log'
      ? '<p>Older saved comparison: details were read from its original note. Verify its account, tax year and proof links against your records.</p>'
      : '') +
    `<h2>Saved comparison and query</h2><pre>${escape(comparison.text)}</pre><h2>Attachment manifest</h2><ol>${manifest}</ol>` +
    `<h2>Missing or unverified proof</h2><p>${comparison.unlinkedCount} payment line(s) have no linked proof. ` +
    `${missing.length} referenced archived copy/copies were not attached. Other proof references in the query have not been verified.</p>` +
    `<ul>${missing.map((id) => `<li>Not attached: ${escape(id)}</li>`).join('')}</ul>${attachments}</body></html>`
  );
}
