export const ARREARS_KINDS = {
  demand: 'Amount demanded on a notice',
  'resident-payment': 'Payment I record making',
  'council-receipt': 'Receipt recorded by the council',
  balance: 'Outstanding balance stated as at this date'
};
const arKeys = (v, keys) =>
  v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).sort().join(',') === [...keys].sort().join(',');
const arText = (v, max) =>
  typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const arDate = v =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v + 'T12:00:00Z')) &&
  new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) === v;
const arYear = v =>
  typeof v === 'string' &&
  /^\d{4}\/\d{4}$/.test(v) &&
  Number(v.slice(0, 4)) + 1 === Number(v.slice(5));
const arId = v =>
  typeof v === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    v
  );
const arSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const arToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
export function freshArrearsTimeline(councilId) {
  if (!['newham', 'southwark'].includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    accountReference: '',
    checkDate: '',
    entries: []
  };
}
export function validArrearsTimeline(v) {
  if (
    !arKeys(v, [
      'version',
      'councilId',
      'accountReference',
      'checkDate',
      'entries'
    ]) ||
    v.version !== 1 ||
    !['newham', 'southwark'].includes(v.councilId) ||
    !arText(v.accountReference, 30) ||
    !(v.checkDate === '' || arDate(v.checkDate)) ||
    !Array.isArray(v.entries) ||
    v.entries.length > 40 ||
    (v.entries.length && !v.accountReference.trim())
  )
    return false;
  const seen = new Map();
  for (const e of v.entries) {
    if (
      !arKeys(e, [
        'id',
        'kind',
        'taxYear',
        'date',
        'amountPence',
        'reference',
        'note',
        'documentId',
        'correctsId'
      ]) ||
      !arId(e.id) ||
      seen.has(e.id) ||
      typeof e.kind !== 'string' ||
      !Object.hasOwn(ARREARS_KINDS, e.kind) ||
      !arDate(e.date) ||
      !(
        arYear(e.taxYear) ||
        (e.taxYear === '' &&
          ['resident-payment', 'council-receipt'].includes(e.kind))
      ) ||
      !(
        e.amountPence === null ||
        (Number.isSafeInteger(e.amountPence) &&
          Math.abs(e.amountPence) <= 1e9 &&
          (e.kind === 'balance' ||
            (e.kind === 'demand' && e.amountPence >= 0) ||
            (['resident-payment', 'council-receipt'].includes(e.kind) &&
              e.amountPence > 0)))
      ) ||
      !arText(e.reference, 80) ||
      !arText(e.note, 240) ||
      !(
        e.documentId === '' ||
        (arId(e.documentId) &&
          ['resident-payment', 'council-receipt'].includes(e.kind))
      ) ||
      typeof e.correctsId !== 'string'
    )
      return false;
    if (e.correctsId) {
      const original = seen.get(e.correctsId);
      if (
        !original ||
        original.correctsId ||
        original.kind !== e.kind ||
        !e.note.trim()
      )
        return false;
    }
    seen.set(e.id, e);
  }
  return true;
}
export function validArrearsTimelineUpdate(previous, next, now = arToday()) {
  if (!arDate(now)) return false;
  if (previous === undefined || previous === null)
    return (
      next === undefined ||
      (validArrearsTimeline(next) && next.entries.every(e => e.date <= now))
    );
  if (!validArrearsTimeline(previous)) return false;
  if (next === undefined) return previous.entries.length === 0;
  if (
    !validArrearsTimeline(next) ||
    previous.councilId !== next.councilId ||
    (previous.entries.length &&
      previous.accountReference !== next.accountReference)
  )
    return false;
  return (
    next.entries.length >= previous.entries.length &&
    previous.entries.every((e, i) => arSame(e, next.entries[i])) &&
    next.entries.slice(previous.entries.length).every(e => e.date <= now)
  );
}
export function appendArrearsEntry(
  record,
  entry,
  now = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date())
) {
  const next = {
    ...structuredClone(record),
    entries: [...structuredClone(record.entries), structuredClone(entry)]
  };
  if (!validArrearsTimeline(next) || !arDate(now) || entry.date > now)
    throw new Error(
      'Check the source date, amount, account, tax year and correction. Dates cannot be in the future; keep at most 40 entries.'
    );
  return next;
}
export function arrearsMoney(value) {
  return value === null
    ? 'Not recorded'
    : `${value < 0 ? '−' : ''}£${(Math.abs(value) / 100).toFixed(2)}`;
}
export function parseArrearsMoney(raw, kind) {
  const value = String(raw).trim();
  if (!value) return null;
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(value))
    throw new Error(
      'Use pounds and at most two decimal places. Leave unknown amounts blank.'
    );
  const negative = value.startsWith('-'),
    [whole, fraction = ''] = value.replace(/^-/, '').split('.'),
    pence = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (
    pence > 1000000000n ||
    (negative && kind !== 'balance') ||
    (pence === 0n && ['resident-payment', 'council-receipt'].includes(kind))
  )
    throw new Error(
      'Check the copied amount. Only a stated balance can be negative; payments and receipts must be positive.'
    );
  return Number(negative ? -pence : pence);
}
export function arrearsTimelineGroups(record) {
  if (!validArrearsTimeline(record))
    throw new Error('The timeline cannot be read safely.');
  const replacements = new Map();
  for (const e of record.entries)
    if (e.correctsId) replacements.set(e.correctsId, e.id);
  const groups = new Map();
  record.entries.forEach((e, index) => {
    const key = e.taxYear || 'Allocation not recorded',
      isSuperseded = e.correctsId
        ? replacements.get(e.correctsId) !== e.id
        : replacements.has(e.id);
    if (!groups.has(key)) groups.set(key, []);
    groups
      .get(key)
      .push({...structuredClone(e), isSuperseded, recordedOrder: index});
  });
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([taxYear, entries]) => ({
      taxYear,
      entries: entries.sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.recordedOrder - b.recordedOrder
      )
    }));
}
export function arrearsNewDocumentLinks(previous, next) {
  if (!next) return [];
  return next.entries
    .slice(previous?.entries.length || 0)
    .filter(e => e.documentId)
    .map(e => ({
      id: e.documentId,
      accountReference: next.accountReference,
      taxYear: e.taxYear
    }));
}
export function arrearsStatementDraft(record, councilName) {
  if (!validArrearsTimeline(record))
    throw new Error('Check this account timeline first.');
  const years = [
    ...new Set(record.entries.map(e => e.taxYear).filter(Boolean))
  ].sort();
  return [
    `Dear ${councilName} Council Tax team,`,
    `Please provide a dated, year-by-year statement for Council Tax account ${record.accountReference || '[account reference not yet recorded]'}.`,
    years.length
      ? `Years appearing in my records: ${years.join(', ')}. Please also identify any other year included in your current demand.`
      : 'Please identify each tax year included in the arrears or demand.',
    'For each year, please show the original charge, amendments, discounts or reductions, added costs, payments and credits received, transfers or refunds, and\
 the outstanding balance as at the statement date. Please distinguish pending or unallocated payments and explain their allocation.',
    'Please identify the account and tax year against each receipt, explain any duplicate or revised demands, and clarify whether the figures include recovery\
 costs. Please explain how the current instalment schedule relates to earlier-year arrears.',
    'My timeline contains copied demands, my own payment notes, council receipts and dated balances as separate records. I have not added different snapshots\
 together or deducted payments again. Please reconcile them against your records rather than treating my notes as proof of allocation.',
    'This request does not assume the debt is correct or incorrect, that a payment was received, that recovery is paused, or that a legal deadline has changed.\
 No documents are automatically attached and nothing has been sent by Councilo.'
  ].join('\n\n');
}
export function arrearsTimelineCase(
  record,
  draft,
  existing,
  id,
  {reopen = false} = {}
) {
  if (
    !validArrearsTimeline(record) ||
    typeof draft !== 'string' ||
    !draft.trim() ||
    draft.length > 4000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft) ||
    typeof reopen !== 'boolean'
  )
    throw new Error('Review the timeline and statement request before saving.');
  if (
    !validArrearsTimelineUpdate(existing?.arrearsTimeline, record) ||
    (existing && (existing.type !== 'arrears-timeline' || existing.id !== id))
  )
    throw new Error(
      'Keep the original timeline. Another account needs its own case; newly recorded source dates cannot be in the future.'
    );
  if (
    existing?.status === 'Done' &&
    !reopen &&
    (record.checkDate ||
      record.entries.length > (existing.arrearsTimeline?.entries.length || 0))
  )
    throw new Error(
      'Explicitly reopen the completed case before adding entries or a follow-up date.'
    );
  const deadline = existing?.deadline || '',
    hearingDate = existing?.hearingDate || '',
    due = [deadline, hearingDate].filter(Boolean).sort()[0] || record.checkDate;
  const facts = {
    kind: 'bill-error',
    intent: 'inquiry',
    what: 'I need to understand the year-by-year charges, receipts and outstanding position on this account.',
    outcome:
      'A dated itemised statement and explanation of payment allocation.',
    contactDate: '',
    reference: '',
    confirmation: 'unsure',
    followUp: false,
    evidence: [],
    noticeStage: '',
    ...existing?.issue?.facts,
    deadline,
    hearingDate,
    checkDate: record.checkDate
  };
  return {
    ...existing,
    id,
    type: 'arrears-timeline',
    title:
      existing?.title || 'Review multi-year arrears and request a statement',
    status:
      existing?.status === 'Done' && reopen
        ? 'Needs you'
        : existing?.status || 'Draft',
    due,
    urgent: existing?.urgent === true || Boolean(deadline || hearingDate),
    notes:
      existing?.notes ||
      'Resident account timeline. Demands, payment notes, council receipts and dated balances are kept separate. No net total or payment allocation is\
 inferred.',
    logs: existing?.logs || [],
    deadline,
    hearingDate,
    checkDate: record.checkDate,
    dateKind:
      due === hearingDate && due
        ? 'hearing'
        : due === deadline && due
          ? 'notice'
          : due
            ? 'check'
            : 'unknown',
    issue: {facts, draft},
    arrearsTimeline: structuredClone(record)
  };
}
