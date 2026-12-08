const pcCouncils = ['newham', 'southwark'];
const pcKeys = (v, keys) =>
  v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).sort().join(',') === [...keys].sort().join(',');
const pcText = (v, max) =>
  typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const pcDate = v =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v + 'T12:00:00Z')) &&
  new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) === v;
const pcDay = v => v === null || (Number.isInteger(v) && v >= 1 && v <= 31);
const pcYear = v =>
  v === '' ||
  (typeof v === 'string' &&
    /^\d{4}\/\d{4}$/.test(v) &&
    Number(v.slice(0, 4)) + 1 === Number(v.slice(5)));
const pcRecordKeys = [
  'version',
  'councilId',
  'accountReference',
  'taxYear',
  'currentDay',
  'preferredDay',
  'payday',
  'reason',
  'checkDate'
];
export function freshPaymentChange(councilId) {
  if (!pcCouncils.includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    accountReference: '',
    taxYear: '',
    currentDay: null,
    preferredDay: null,
    payday: '',
    reason: '',
    checkDate: ''
  };
}
export function validPaymentChange(v) {
  return (
    pcKeys(v, pcRecordKeys) &&
    v.version === 1 &&
    pcCouncils.includes(v.councilId) &&
    pcText(v.accountReference, 30) &&
    pcYear(v.taxYear) &&
    pcDay(v.currentDay) &&
    pcDay(v.preferredDay) &&
    pcText(v.payday, 80) &&
    pcText(v.reason, 300) &&
    (v.checkDate === '' || pcDate(v.checkDate))
  );
}
export function paymentChangeNotes(v) {
  if (!validPaymentChange(v))
    throw new Error('Check the account, requested day and dates.');
  return [
    'DIRECT DEBIT DATE REQUEST — resident preparation v1',
    `Council: ${v.councilId}`,
    `Council tax account: ${v.accountReference}`,
    `Tax year: ${v.taxYear}`,
    `Current monthly day: ${v.currentDay ?? 'Unknown'}`,
    `Requested monthly day: ${v.preferredDay ?? 'Unknown'}`,
    `Payday description: ${v.payday}`,
    `Reason: ${v.reason}`,
    `Personal check date: ${v.checkDate}`,
    'This is a request, not a confirmed change. No bank details, mandate or payment is recorded here.',
    'Record the council response separately; check its effective date and revised schedule before changing reminders.'
  ].join('\n');
}
function pcStoredBlock(item) {
  if (
    item?.type !== 'payment-date' ||
    typeof item.notes !== 'string' ||
    typeof item.issue?.draft !== 'string'
  )
    return null;
  try {
    const all = item.notes.split('\n'),
      marker = 'DIRECT DEBIT DATE REQUEST — resident preparation v1',
      positions = all.flatMap((line, i) => (line === marker ? [i] : []));
    if (positions.length !== 1) return null;
    const start = positions[0],
      lines = all.slice(start, start + 11),
      v = freshPaymentChange(lines[1]?.slice(9));
    const take = (n, p) => {
      if (!lines[n]?.startsWith(p)) throw new Error();
      return lines[n].slice(p.length);
    };
    v.accountReference = take(2, 'Council tax account: ');
    v.taxYear = take(3, 'Tax year: ');
    const day = (n, p) => {
      const s = take(n, p);
      return s === 'Unknown'
        ? null
        : /^(?:[1-9]|[12]\d|3[01])$/.test(s)
          ? Number(s)
          : NaN;
    };
    v.currentDay = day(4, 'Current monthly day: ');
    v.preferredDay = day(5, 'Requested monthly day: ');
    v.payday = take(6, 'Payday description: ');
    v.reason = take(7, 'Reason: ');
    v.checkDate = take(8, 'Personal check date: ');
    if (!validPaymentChange(v) || paymentChangeNotes(v) !== lines.join('\n'))
      return null;
    return {
      value: v,
      prefix: start ? all.slice(0, start).join('\n') + '\n' : '',
      suffix:
        all.length > start + 11 ? '\n' + all.slice(start + 11).join('\n') : ''
    };
  } catch {
    return null;
  }
}
export function paymentChangeFromCase(item) {
  return pcStoredBlock(item)?.value || null;
}
export function paymentChangeDraft(v, councilName) {
  if (!validPaymentChange(v) || v.preferredDay === null)
    throw new Error('Choose the monthly day you want to request.');
  return [
    `Dear ${councilName} Council Tax team,`,
    `Please consider changing the collection date of my existing Council Tax Direct Debit to day ${v.preferredDay} of the month.`,
    `Council tax account: ${v.accountReference || 'not recorded'}. Tax year: ${v.taxYear || 'not recorded'}. Current collection day: ${v.currentDay ?? 'not\
 recorded'}.`,
    v.payday ? `My usual payday: ${v.payday}.` : '',
    v.reason ? `Reason for this request: ${v.reason}` : '',
    'Please confirm whether this date is available for my account, when any change would take effect, the next collection amount and date, and whether an\
 existing scheduled collection will still be taken. Please send the revised instalment schedule.',
    'This request does not authorise a new bank mandate or assume a payment date has changed, payment has been made, or recovery has paused. I will check the\
 council’s confirmation before updating my saved schedule. No bank details or evidence are attached.'
  ]
    .filter(Boolean)
    .join('\n\n');
}
export function paymentChangeCase(
  v,
  draft,
  existing,
  id,
  {reopen = false} = {}
) {
  if (
    !validPaymentChange(v) ||
    v.preferredDay === null ||
    typeof draft !== 'string' ||
    !draft.trim() ||
    draft.length > 4000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft) ||
    typeof reopen !== 'boolean'
  )
    throw new Error('Review the request before saving.');
  if (existing && paymentChangeFromCase(existing)?.councilId !== v.councilId)
    throw new Error(
      'The saved preparation cannot be safely resumed. Keep its original notes.'
    );
  if (existing?.status === 'Done' && v.checkDate && !reopen)
    throw new Error(
      'Reopen the completed case for a follow-up date, or leave that date blank.'
    );
  const deadline = existing?.deadline || '',
    hearingDate = existing?.hearingDate || '',
    due = [deadline, hearingDate].filter(Boolean).sort()[0] || v.checkDate;
  const stored = existing ? pcStoredBlock(existing) : null,
    notes =
      (stored?.prefix || '') + paymentChangeNotes(v) + (stored?.suffix || '');
  if (notes.length > 4000)
    throw new Error(
      'The preparation and existing evidence notes exceed the case limit. Keep or export the original; nothing was truncated.'
    );
  const facts = {
    kind: 'bill-error',
    intent: 'inquiry',
    what: 'My existing Direct Debit collection date does not fit my payday.',
    outcome:
      'Written confirmation of the available date, effective date and revised instalment schedule.',
    contactDate: '',
    reference: '',
    confirmation: 'unsure',
    followUp: false,
    evidence: [],
    noticeStage: '',
    ...existing?.issue?.facts,
    deadline,
    checkDate: v.checkDate,
    hearingDate
  };
  return {
    ...existing,
    id: existing?.id || id,
    type: 'payment-date',
    title: 'Request a Direct Debit date that fits payday',
    status:
      existing?.status === 'Done' && reopen
        ? 'Needs you'
        : existing?.status || 'Draft',
    due,
    urgent: existing?.urgent === true || Boolean(deadline || hearingDate),
    notes,
    logs: existing?.logs || [],
    deadline,
    hearingDate,
    checkDate: v.checkDate,
    dateKind:
      due === hearingDate && due
        ? 'hearing'
        : due === deadline && due
          ? 'notice'
          : due
            ? 'check'
            : 'unknown',
    issue: {facts, draft}
  };
}
function pcSchedule(v) {
  return (
    v &&
    pcCouncils.includes(v.council) &&
    pcText(v.accountReference, 30) &&
    v.accountReference.trim() &&
    pcYear(v.taxYear) &&
    v.taxYear &&
    Array.isArray(v.instalments) &&
    v.instalments.length <= 24 &&
    new Set(v.instalments.map(r => r?.date)).size === v.instalments.length &&
    v.instalments.every(
      r =>
        pcKeys(r, ['date', 'amountPence']) &&
        pcDate(r.date) &&
        Number.isSafeInteger(r.amountPence) &&
        r.amountPence >= 0 &&
        r.amountPence <= 1e9
    )
  );
}
export function compareInstalmentSchedules(previous, next) {
  if (!pcSchedule(next) || (previous !== null && !pcSchedule(previous)))
    throw new Error(
      'Check every instalment date and amount before comparing. Each date must appear once.'
    );
  if (previous === null)
    return {
      kind: 'first',
      changed: false,
      rows: [],
      oldEmpty: true,
      newEmpty: !next.instalments.length
    };
  const kind =
    previous.council !== next.council ||
    previous.accountReference !== next.accountReference
      ? 'different-account'
      : previous.taxYear !== next.taxYear
        ? 'different-year'
        : 'same';
  if (kind !== 'same')
    return {
      kind,
      changed: true,
      rows: [],
      oldEmpty: !previous.instalments.length,
      newEmpty: !next.instalments.length
    };
  const old = new Map(previous.instalments.map(r => [r.date, r.amountPence])),
    updated = new Map(next.instalments.map(r => [r.date, r.amountPence]));
  const rows = [...new Set([...old.keys(), ...updated.keys()])]
    .sort()
    .map(date => ({
      date,
      previous: old.has(date) ? old.get(date) : null,
      next: updated.has(date) ? updated.get(date) : null,
      change: !old.has(date)
        ? 'added'
        : !updated.has(date)
          ? 'removed'
          : old.get(date) !== updated.get(date)
            ? 'amount-changed'
            : 'unchanged'
    }));
  return {
    kind,
    changed: rows.some(r => r.change !== 'unchanged'),
    rows,
    oldEmpty: !old.size,
    newEmpty: !updated.size
  };
}
