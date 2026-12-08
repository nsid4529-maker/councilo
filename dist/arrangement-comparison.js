import {affordabilityHistory, affordabilityFromCase} from './affordability-model.js';
import {paymentReceiptTaxYear} from './payment-receipts.js';
import {documentIdValid} from './documents-model.js';

const keys = (v, names) =>
  Boolean(
    v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === names.length &&
    names.every((k) => Object.hasOwn(v, k)),
  );
const text = (v, max) =>
  typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const date = (v) =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const money = (v) => v === null || (Number.isSafeInteger(v) && v >= 0 && v <= 1e9);
const id = (v) => text(v, 120) && v.trim().length > 0;
export const arrangementToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
// A reviewed comparison keeps its original London calendar day when saved later.
export const validArrangementPreparedOn = (preparedOn, today = arrangementToday()) =>
  date(preparedOn) && date(today) && preparedOn <= today;
export const arrangementMoney = (v) => (v === null ? 'unknown' : '£' + (v / 100).toFixed(2));
export function arrangementParseMoney(raw) {
  if (raw === '') return null;
  if (typeof raw !== 'string' || !/^\d{1,8}(?:\.\d{1,2})?$/.test(raw))
    throw new Error('Enter pounds and up to two decimal places.');
  const [whole, fraction = ''] = raw.split('.'),
    value = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!money(value)) throw new Error('Check the amount; the supported maximum is £10,000,000.');
  return value;
}
export function freshArrangementComparison(councilId) {
  if (!['newham', 'southwark'].includes(councilId)) throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    accountReference: '',
    taxYear: '',
    arrangementReference: '',
    obligations: [],
    payments: [],
  };
}
export function validArrangementComparison(v, today = arrangementToday()) {
  if (
    !keys(v, [
      'version',
      'councilId',
      'accountReference',
      'taxYear',
      'arrangementReference',
      'obligations',
      'payments',
    ]) ||
    v.version !== 1 ||
    !['newham', 'southwark'].includes(v.councilId) ||
    !text(v.accountReference, 30) ||
    !v.accountReference.trim() ||
    !paymentReceiptTaxYear(v.taxYear) ||
    !text(v.arrangementReference, 80) ||
    !v.arrangementReference.trim() ||
    !date(today) ||
    !Array.isArray(v.obligations) ||
    !v.obligations.length ||
    v.obligations.length > 6 ||
    !Array.isArray(v.payments) ||
    v.payments.length > 12
  )
    return false;
  const obligations = new Set(),
    payments = new Set(),
    sources = new Set(),
    descriptions = new Set();
  for (const o of v.obligations) {
    if (
      !keys(o, ['id', 'dueDate', 'amountPence']) ||
      !id(o.id) ||
      obligations.has(o.id) ||
      !(o.dueDate === '' || date(o.dueDate)) ||
      !money(o.amountPence)
    )
      return false;
    obligations.add(o.id);
  }
  for (const p of v.payments) {
    if (
      !keys(p, [
        'id',
        'sourceId',
        'date',
        'amountPence',
        'reference',
        'proofReference',
        'allocations',
        ...(Object.hasOwn(p || {}, 'proofDocumentId') ? ['proofDocumentId'] : []),
      ]) ||
      !id(p.id) ||
      payments.has(p.id) ||
      !text(p.sourceId, 120) ||
      !(p.date === '' || (date(p.date) && p.date <= today)) ||
      !money(p.amountPence) ||
      !text(p.reference, 80) ||
      !text(p.proofReference, 120) ||
      (Object.hasOwn(p, 'proofDocumentId') &&
        !(p.proofDocumentId === '' || (p.sourceId && documentIdValid(p.proofDocumentId)))) ||
      !Array.isArray(p.allocations) ||
      p.allocations.length > 6 ||
      (p.sourceId && sources.has(p.sourceId))
    )
      return false;
    const description = JSON.stringify([p.date, p.amountPence, p.reference.trim()]);
    if (descriptions.has(description)) return false;
    descriptions.add(description);
    payments.add(p.id);
    if (p.sourceId) sources.add(p.sourceId);
    let allocated = 0;
    const used = new Set();
    for (const a of p.allocations) {
      if (
        !keys(a, ['obligationId', 'amountPence']) ||
        !obligations.has(a.obligationId) ||
        used.has(a.obligationId) ||
        !Number.isSafeInteger(a.amountPence) ||
        a.amountPence <= 0 ||
        a.amountPence > 1e9
      )
        return false;
      used.add(a.obligationId);
      allocated += a.amountPence;
    }
    if (p.amountPence === null ? allocated !== 0 : allocated > p.amountPence) return false;
  }
  return true;
}
export function compareArrangement(value, today = arrangementToday()) {
  if (!validArrangementComparison(value, today))
    throw new Error(
      'Check the account, year, arrangement reference, dates and amounts. Use each payment once; allocated parts must not exceed it.',
    );
  return {
    obligations: value.obligations.map((o) => {
      const parts = value.payments.flatMap((p) =>
        p.allocations.filter((a) => a.obligationId === o.id).map((a) => ({...a, date: p.date})),
      );
      const allocated = parts.reduce((sum, a) => sum + a.amountPence, 0);
      return {
        ...o,
        allocatedPence: allocated,
        differencePence: o.amountPence === null ? null : allocated - o.amountPence,
        latePence: o.dueDate
          ? parts
              .filter((a) => a.date && a.date > o.dueDate)
              .reduce((sum, a) => sum + a.amountPence, 0)
          : null,
        timingUnknown: !o.dueDate || parts.some((a) => !a.date),
      };
    }),
    payments: value.payments.map((p) => ({
      ...p,
      unallocatedPence:
        p.amountPence === null
          ? null
          : p.amountPence - p.allocations.reduce((sum, a) => sum + a.amountPence, 0),
    })),
  };
}
export function arrangementSources(item, payments, councilId) {
  if (!['newham', 'southwark'].includes(councilId)) return {arrangements: [], payments: []};
  return {
    arrangements: (affordabilityFromCase(item)?.councilId === councilId
      ? affordabilityHistory(item)
      : []
    ).filter((e) => e?.kind === 'arrangement' && e.writtenConfirmed),
    payments: (payments || []).filter(
      (p) =>
        p.paid === true &&
        paymentReceiptTaxYear(p.year) &&
        Number.isFinite(p.amount) &&
        p.amount >= 0,
    ),
  };
}
export function arrangementComparisonSourcesMatch(value, payments, councilId) {
  if (value?.councilId !== councilId || !Array.isArray(payments) || !Array.isArray(value?.payments))
    return false;
  return value.payments.every((p) => {
    if (!p.sourceId) return true;
    const source = payments.find((candidate) => candidate.id === p.sourceId);
    try {
      const suggestion = arrangementPaymentSuggestion(source, value);
      return (
        suggestion.amountPence === p.amountPence &&
        suggestion.proofReference === p.proofReference &&
        (suggestion.proofDocumentId || '') === (p.proofDocumentId || '')
      );
    } catch {
      return false;
    }
  });
}
export function arrangementPaymentSuggestion(payment, value) {
  if (
    !payment ||
    payment.paid !== true ||
    paymentReceiptTaxYear(payment.year) !== paymentReceiptTaxYear(value.taxYear) ||
    (payment.receipt &&
      (payment.receipt.accountReference !== value.accountReference ||
        !documentIdValid(payment.receipt.documentId)))
  )
    throw new Error('Choose a payment for this account and tax year.');
  const amountPence = Math.round(payment.amount * 100);
  if (!money(amountPence) || Math.abs(payment.amount * 100 - amountPence) > 0.000001)
    throw new Error('Check the recorded payment amount.');
  return {
    id: crypto.randomUUID(),
    sourceId: payment.id,
    date: '',
    amountPence,
    reference: '',
    proofDocumentId: payment.receipt?.documentId || '',
    proofReference: payment.receipt ? `Archived copy ${payment.receipt.documentId}` : '',
    allocations: [],
  };
}
export function arrangementComparisonDraft(value, today = arrangementToday()) {
  const result = compareArrangement(value, today);
  const lines = [
    `Please review recovery activity against my recorded arrangement for ${value.councilId === 'newham' ? 'Newham' : 'Southwark'}.`,
    `Account ${value.accountReference}; year ${value.taxYear}; arrangement ${value.arrangementReference}.`,
    'These are my records and proposed matching, not confirmed council allocations. Please correct any differences.',
    'Difference means matched minus expected, not council debt or credit. Unlinked proof references have not been checked.',
    ...result.obligations.map(
      (o, i) =>
        `Instalment ${i + 1}: due ${o.dueDate || 'unknown'}, expected ${arrangementMoney(o.amountPence)}, ` +
        `matched ${arrangementMoney(o.allocatedPence)}; difference ${arrangementMoney(o.differencePence)}; ` +
        `late-matched ${arrangementMoney(o.latePence)}${o.timingUnknown ? '; timing uncertain' : ''}.`,
    ),
    ...result.payments.map(
      (p, i) =>
        `Payment ${i + 1}: ${p.date || 'date unknown'}, ${arrangementMoney(p.amountPence)}; ` +
        `ref ${p.reference || 'unknown'}; proof ${p.proofReference || 'not linked'}; ` +
        `matches ${
          p.allocations
            .map(
              (a) =>
                `${value.obligations.findIndex((o) => o.id === a.obligationId) + 1}:${arrangementMoney(a.amountPence)}`,
            )
            .join(', ') || 'none'
        }; ` +
        `unmatched ${arrangementMoney(p.unallocatedPence)}.`,
    ),
    'Please confirm receipt and allocation of each payment, the arrangement terms and why recovery continues. ' +
      'Please give a written decision on my request to pause recovery while you check. I do not assume a pause or cancellation.',
  ];
  return lines.join('\n');
}
const multiline = (value) =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  value.length <= 2000 &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);

// Stored wording is a reviewed snapshot. Changing generated copy must not invalidate old records.
export function validArrangementComparisonHistory(history, item, councilId) {
  if (history === undefined) return true;
  if (
    !keys(history, ['version', 'councilId', 'entries']) ||
    history.version !== 1 ||
    !['newham', 'southwark'].includes(history.councilId) ||
    history.councilId !== councilId ||
    !Array.isArray(history.entries) ||
    !history.entries.length ||
    history.entries.length > 200 ||
    !Array.isArray(item?.logs)
  )
    return false;
  let previousIndex = -1;
  return history.entries.every((entry) => {
    if (
      !keys(entry, ['preparedOn', 'value', 'draft', 'logIndex', 'text']) ||
      !date(entry.preparedOn) ||
      !validArrangementComparison(entry.value, entry.preparedOn) ||
      entry.value.councilId !== councilId ||
      !multiline(entry.draft) ||
      !multiline(entry.text) ||
      !Number.isInteger(entry.logIndex) ||
      entry.logIndex <= previousIndex ||
      entry.logIndex < 0 ||
      entry.logIndex >= 200 ||
      item.logs[entry.logIndex]?.date !== entry.preparedOn ||
      item.logs[entry.logIndex]?.text !== entry.text
    )
      return false;
    previousIndex = entry.logIndex;
    return true;
  });
}
export function validArrangementComparisonUpdate(previous, next) {
  const old = previous?.arrangementComparison,
    history = next?.arrangementComparison;
  if (!old && !history) return true;
  const councilId = old?.councilId || history?.councilId;
  if (!validArrangementComparisonHistory(history, next, councilId) || !history) return false;
  if (
    old &&
    (!validArrangementComparisonHistory(old, previous, councilId) ||
      history.entries.length < old.entries.length ||
      old.entries.some(
        (entry, index) => JSON.stringify(entry) !== JSON.stringify(history.entries[index]),
      ))
  )
    return false;
  if (
    previous &&
    !previous.logs.every(
      (log, index) => log.date === next.logs[index]?.date && log.text === next.logs[index]?.text,
    )
  )
    return false;
  return history.entries
    .slice(old?.entries.length || 0)
    .every(
      (entry) =>
        validArrangementPreparedOn(entry.preparedOn) &&
        entry.logIndex >= (previous?.logs.length || 0),
    );
}
export function arrangementComparisonRecords(item, councilId) {
  if (!validArrangementComparisonHistory(item?.arrangementComparison, item, councilId))
    throw new Error(
      'The saved comparison could not be checked. Reopen the case; do not infer its proof from the notes.',
    );
  return structuredClone(item?.arrangementComparison?.entries || []);
}
export function arrangementComparisonRecordText(entry) {
  if (!multiline(entry?.text)) throw new Error('The saved comparison text could not be checked.');
  return entry.text;
}
export function arrangementComparisonCase(item, value, draft, today = arrangementToday()) {
  compareArrangement(value, today);
  if (!validArrangementPreparedOn(today) || !item || !Array.isArray(item.logs) || !multiline(draft))
    throw new Error(
      'Keep the original case; check the draft, preparation date and available contact-history space.',
    );
  const entries = arrangementComparisonRecords(item, value.councilId);
  if (
    entries.some(
      (entry) =>
        entry.preparedOn === today &&
        JSON.stringify(entry.value) === JSON.stringify(value) &&
        entry.draft === draft,
    )
  )
    return structuredClone(item);
  const generated = arrangementComparisonDraft(value, today);
  const text =
    `Arrangement comparison prepared — not sent\n${generated}` +
    (draft === generated ? '' : `\n\nResident-edited query:\n${draft}`);
  if (text.length > 2000)
    throw new Error(
      'This comparison is too long for a case note. Keep a copy and review a smaller batch; nothing was discarded.',
    );
  if (item.logs.length >= 200 || entries.length >= 200)
    throw new Error('This case history is full. Keep a copy; nothing was discarded.');
  const next = structuredClone(item);
  const entry = {
    preparedOn: today,
    value: structuredClone(value),
    draft,
    logIndex: next.logs.length,
    text,
  };
  next.logs.push({date: today, text});
  next.arrangementComparison = {
    version: 1,
    councilId: value.councilId,
    entries: [...entries, entry],
  };
  return next;
}
