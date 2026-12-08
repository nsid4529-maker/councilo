// Printed bill totals are separate from account balances and payment records.
export const BILL_KINDS = {
  provisional: 'Council provisional bill',
  final: 'Council final bill',
  revised: 'Council revised bill'
};
const billExact = (v, keys) =>
  v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every(k => Object.hasOwn(v, k));
const billText = (v, max) =>
  typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const billDay = v =>
  typeof v === 'string' &&
  /^20\d{2}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const billYear = v =>
  typeof v === 'string' &&
  /^20\d{2}\/20\d{2}$/.test(v) &&
  Number(v.slice(5)) === Number(v.slice(0, 4)) + 1;
const billUUID = v =>
  typeof v === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    v
  );
const billSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function freshBillHistory(councilId) {
  if (!['newham', 'southwark'].includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    accountReference: '',
    taxYear: '',
    entries: [],
    reviewedThrough: ''
  };
}
export function validBillHistory(value) {
  if (
    !billExact(value, [
      'version',
      'councilId',
      'accountReference',
      'taxYear',
      'entries',
      'reviewedThrough'
    ]) ||
    value.version !== 1 ||
    !['newham', 'southwark'].includes(value.councilId) ||
    !billText(value.accountReference, 30) ||
    !(value.taxYear === '' || billYear(value.taxYear)) ||
    !Array.isArray(value.entries) ||
    value.entries.length > 12
  )
    return false;
  if (
    value.entries.length &&
    (!value.accountReference.trim() || !billYear(value.taxYear))
  )
    return false;
  const seen = new Set();
  for (const entry of value.entries) {
    if (
      !billExact(entry, [
        'id',
        'kind',
        'issueDate',
        'amountPence',
        'reference',
        'band',
        'replacesId'
      ]) ||
      !billUUID(entry.id) ||
      seen.has(entry.id) ||
      typeof entry.kind !== 'string' ||
      !Object.hasOwn(BILL_KINDS, entry.kind) ||
      !billDay(entry.issueDate) ||
      !(
        entry.amountPence === null ||
        (Number.isSafeInteger(entry.amountPence) &&
          Math.abs(entry.amountPence) <= 1e9)
      ) ||
      !billText(entry.reference, 80) ||
      !entry.reference.trim() ||
      !['', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].includes(entry.band) ||
      !(entry.replacesId === '' || seen.has(entry.replacesId))
    )
      return false;
    seen.add(entry.id);
  }
  return (
    value.reviewedThrough === '' ||
    value.reviewedThrough === value.entries.at(-1)?.id
  );
}
export function validBillHistoryUpdate(previous, next) {
  if (!previous) return next === undefined || validBillHistory(next);
  if (!validBillHistory(previous) || !validBillHistory(next)) return false;
  if (
    previous.councilId !== next.councilId ||
    (previous.entries.length &&
      ['accountReference', 'taxYear'].some(k => previous[k] !== next[k]))
  )
    return false;
  return (
    next.entries.length >= previous.entries.length &&
    previous.entries.every((entry, i) => billSame(entry, next.entries[i]))
  );
}
export function appendBill(history, entry) {
  if (!validBillHistory(history))
    throw new Error('The saved bill history needs checking.');
  const next = {
    ...structuredClone(history),
    entries: [...structuredClone(history.entries), structuredClone(entry)],
    reviewedThrough: ''
  };
  if (!validBillHistory(next))
    throw new Error(
      'Check the account, tax year and bill details. Keep at most 12 bills in one comparison case.'
    );
  return next;
}
export function billComparison(history) {
  if (!validBillHistory(history))
    throw new Error('The bill history cannot be read safely.');
  const latest = history.entries.at(-1);
  if (!latest) return null;
  const earlier = history.entries.find(e => e.id === latest.replacesId);
  return {
    latest: structuredClone(latest),
    earlier: earlier ? structuredClone(earlier) : null,
    changePence:
      earlier && earlier.amountPence !== null && latest.amountPence !== null
        ? latest.amountPence - earlier.amountPence
        : null
  };
}
export function billHistoryCanFinish(history) {
  return (
    validBillHistory(history) &&
    history.entries.length > 0 &&
    history.reviewedThrough === history.entries.at(-1).id &&
    history.entries.at(-1).kind !== 'provisional'
  );
}
function billHistoryNotes(history) {
  const amount = v =>
    v === null
      ? 'Not recorded'
      : `${v < 0 ? '-' : ''}£${(Math.abs(v) / 100).toFixed(2)}`;
  return [
    `Council bill history — ${history.accountReference} · ${history.taxYear}`,
    ...history.entries.map(
      e =>
        `${BILL_KINDS[e.kind]} · ${e.issueDate} · ${amount(e.amountPence)} · Band ${e.band || 'not recorded'} · ${e.reference}`
    ),
    'Printed bill totals are not added together or treated as today’s outstanding balance. No payment or council correction has been made.'
  ].join('\n');
}
export function billHistoryCase(
  history,
  existing,
  id,
  {checkDate = '', finish = false} = {}
) {
  if (
    !validBillHistory(history) ||
    !history.entries.length ||
    !(checkDate === '' || billDay(checkDate)) ||
    (finish && !billHistoryCanFinish(history))
  )
    throw new Error('Review the council bill history before finishing.');
  if (
    existing &&
    (existing.type !== 'bill-history' ||
      existing.id !== id ||
      !validBillHistoryUpdate(existing.billHistory, history))
  )
    throw new Error(
      'Keep the original bill history. Start a separate case for another account or year.'
    );
  const notes =
    existing && existing.notes !== billHistoryNotes(existing.billHistory)
      ? existing.notes
      : billHistoryNotes(history);
  return {
    ...existing,
    id,
    type: 'bill-history',
    title: existing?.title || 'Compare provisional and revised council bills',
    status: finish ? 'Done' : 'Needs you',
    due: checkDate,
    urgent: existing?.urgent || false,
    notes,
    logs: existing?.logs || [],
    checkDate,
    dateKind: checkDate ? 'check' : 'unknown',
    billHistory: structuredClone(history)
  };
}
