const feeCouncils = ['newham', 'southwark'];
const feeText = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);
const feeDate = value =>
  value === '' ||
  (typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + 'T12:00:00Z')) &&
    new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value);
const feeAmount = value =>
  value === null ||
  (Number.isSafeInteger(value) && value >= 0 && value <= 1000000000);
const feeKeys = (value, keys) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const feeRecordKeys = [
  'version',
  'councilId',
  'accountReference',
  'sourceLabel',
  'sourceDate',
  'principalPence',
  'statedTotalPence',
  'paymentsPence',
  'fees',
  'context',
  'deadline',
  'hearingDate',
  'checkDate'
];
const feeDecimal = value =>
  value === null
    ? 'Not recorded'
    : `${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;
export const feeReviewMoney = value =>
  value === null ? 'Not recorded' : `£${feeDecimal(value)}`;
export function feeReviewParseMoney(value) {
  const text = String(value).trim();
  if (text === '') return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(text))
    throw new Error(
      'Use pounds and up to two decimal places, with no currency symbol, commas or minus sign. Leave an unknown amount blank.'
    );
  const [whole, fraction = ''] = text.split('.'),
    pence = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (pence > 1000000000n)
    throw new Error(
      'Each amount must be £10,000,000 or less. Check the copied figure.'
    );
  return Number(pence);
}
export function freshFeeReview(councilId) {
  if (!feeCouncils.includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    accountReference: '',
    sourceLabel: '',
    sourceDate: '',
    principalPence: null,
    statedTotalPence: null,
    paymentsPence: null,
    fees: [],
    context: '',
    deadline: '',
    hearingDate: '',
    checkDate: ''
  };
}
export function validFeeReview(value) {
  return (
    feeKeys(value, feeRecordKeys) &&
    value.version === 1 &&
    feeCouncils.includes(value.councilId) &&
    feeText(value.accountReference, 30) &&
    feeText(value.sourceLabel, 160) &&
    feeText(value.context, 400) &&
    ['sourceDate', 'deadline', 'hearingDate', 'checkDate'].every(key =>
      feeDate(value[key])
    ) &&
    ['principalPence', 'statedTotalPence', 'paymentsPence'].every(key =>
      feeAmount(value[key])
    ) &&
    Array.isArray(value.fees) &&
    value.fees.length <= 6 &&
    value.fees.every(
      row =>
        feeKeys(row, ['label', 'amountPence', 'disputed', 'reason']) &&
        feeText(row.label, 80) &&
        row.label.trim() &&
        feeAmount(row.amountPence) &&
        typeof row.disputed === 'boolean' &&
        feeText(row.reason, 160) &&
        (!row.disputed || row.reason.trim())
    )
  );
}
export function feeReviewTotals(value) {
  if (!validFeeReview(value))
    throw new Error(
      'Check the fee labels, disputed reasons, amounts and dates.'
    );
  const knownFeeTotalPence = value.fees.reduce(
      (sum, row) => sum + (row.amountPence ?? 0),
      0
    ),
    unknownFeeCount = value.fees.filter(row => row.amountPence === null).length;
  const feeTotalPence =
      value.fees.length && !unknownFeeCount ? knownFeeTotalPence : null,
    listedTotalPence =
      feeTotalPence !== null && value.principalPence !== null
        ? feeTotalPence + value.principalPence
        : null;
  return {
    knownFeeTotalPence,
    unknownFeeCount,
    feeTotalPence,
    listedTotalPence,
    matchesCopiedTotal:
      listedTotalPence !== null && value.statedTotalPence !== null
        ? listedTotalPence === value.statedTotalPence
        : null,
    feesExceedPrincipal:
      feeTotalPence !== null && value.principalPence !== null
        ? feeTotalPence > value.principalPence
        : null
  };
}
export function feeReviewNotes(value) {
  if (!validFeeReview(value)) throw new Error('Check the fee review details.');
  const lines = [
    'FEE REVIEW — resident record v1',
    `Council: ${value.councilId}`,
    `Account reference: ${value.accountReference}`,
    `Source description: ${value.sourceLabel}`,
    `Source date: ${value.sourceDate}`,
    `Principal copied (GBP): ${feeDecimal(value.principalPence)}`,
    `Total demanded copied (GBP): ${feeDecimal(value.statedTotalPence)}`,
    `Payments recorded separately (GBP): ${feeDecimal(value.paymentsPence)}`,
    `Context recorded by me: ${value.context}`,
    `Notice deadline: ${value.deadline}`,
    `Hearing date: ${value.hearingDate}`,
    `Personal check date: ${value.checkDate}`,
    `Itemised charges: ${value.fees.length}`
  ];
  value.fees.forEach((row, index) =>
    lines.push(
      `Charge ${index + 1}: ${row.label}`,
      `Amount copied (GBP): ${feeDecimal(row.amountPence)}`,
      `Disputed by me: ${row.disputed ? 'Yes' : 'No'}`,
      `Reason / note: ${row.reason}`
    )
  );
  lines.push(
    'Payments may already be reflected in the copied figures and have not been subtracted.',
    'This is my itemisation, not a verified bill, legal fee assessment, recovery hold or proof of sending.'
  );
  const result = lines.join('\n');
  if (result.length > 4000)
    throw new Error(
      'These itemisation notes are too long to save. Shorten the descriptions without removing your original evidence.'
    );
  return result;
}
export function feeReviewFromCase(item) {
  if (
    item?.type !== 'fee-review' ||
    typeof item.notes !== 'string' ||
    !item.issue?.draft
  )
    return null;
  try {
    const lines = item.notes.split('\n');
    let index = 0;
    const take = label => {
      const line = lines[index++];
      if (!line?.startsWith(label)) throw new Error();
      return line.slice(label.length);
    };
    if (lines[index++] !== 'FEE REVIEW — resident record v1') return null;
    const value = freshFeeReview(take('Council: '));
    value.accountReference = take('Account reference: ');
    value.sourceLabel = take('Source description: ');
    value.sourceDate = take('Source date: ');
    const amount = label => {
      const text = take(label);
      return text === 'Not recorded' ? null : feeReviewParseMoney(text);
    };
    value.principalPence = amount('Principal copied (GBP): ');
    value.statedTotalPence = amount('Total demanded copied (GBP): ');
    value.paymentsPence = amount('Payments recorded separately (GBP): ');
    value.context = take('Context recorded by me: ');
    value.deadline = take('Notice deadline: ');
    value.hearingDate = take('Hearing date: ');
    value.checkDate = take('Personal check date: ');
    const count = take('Itemised charges: ');
    if (!/^[0-6]$/.test(count)) return null;
    for (let n = 1; n <= Number(count); n++) {
      const label = take(`Charge ${n}: `),
        amountPence = amount('Amount copied (GBP): '),
        disputed = take('Disputed by me: '),
        reason = take('Reason / note: ');
      if (!['Yes', 'No'].includes(disputed)) return null;
      value.fees.push({
        label,
        amountPence,
        disputed: disputed === 'Yes',
        reason
      });
    }
    return validFeeReview(value) && feeReviewNotes(value) === item.notes
      ? value
      : null;
  } catch {
    return null;
  }
}
export function feeReviewDraft(value, councilName) {
  const totals = feeReviewTotals(value),
    disputed = value.fees.some(row => row.disputed),
    lines = [
      `Dear ${councilName} Council Tax team,`,
      disputed
        ? 'Please review the added charges I dispute below and correct any error you identify.'
        : 'Please provide an itemised breakdown and explain the added charges on this council tax account.',
      `Account reference: ${value.accountReference || 'not recorded'}. Source: ${value.sourceLabel || 'not recorded'}; source date: ${value.sourceDate || 'not\
 recorded'}.`,
      `Principal debt copied from this source: ${feeReviewMoney(value.principalPence)}. Total demanded copied: ${feeReviewMoney(value.statedTotalPence)}.`,
      value.fees.length
        ? 'Added charges copied by me:\n' +
          value.fees
            .map(
              (row, index) =>
                `${index + 1}. ${row.label}: ${feeReviewMoney(row.amountPence)}.${row.disputed ? ' I dispute this entry.' : ''}${row.reason ? '\
 ' + row.reason : ''}`
            )
            .join('\n')
        : 'No added charges have been itemised in my record. Please provide their labels, amounts, dates and basis.',
      `Recorded payments, separate from the copied figures: ${feeReviewMoney(value.paymentsPence)}. Please explain how payments have been allocated and whether\
 they are already reflected. I have not deducted them again.`,
      totals.listedTotalPence === null
        ? 'The information I have recorded is incomplete, so I cannot reconcile the copied total.'
        : `The copied principal plus all itemised charges total ${feeReviewMoney(totals.listedTotalPence)}.${totals.matchesCopiedTotal === false ? ' This\
 differs from the copied total demanded; please explain any missing entries, allocation or error.' : ''}`
    ];
  if (value.context) lines.push(`My reason for asking: ${value.context}`);
  if (value.deadline)
    lines.push(`Exact deadline copied from my notice: ${value.deadline}.`);
  if (value.hearingDate)
    lines.push(`Hearing date copied from my notice: ${value.hearingDate}.`);
  lines.push(
    'Please explain each added charge and its basis, check the disputed entries and provide an updated breakdown in writing. This request does not assume any\
 charge is unlawful, that recovery has paused or that a payment requirement has changed. No evidence is attached to this draft.'
  );
  const draft = lines.join('\n\n');
  if (draft.length > 4000)
    throw new Error(
      'The request is too long. Shorten the item descriptions before preparing it.'
    );
  return draft;
}
export function feeReviewCase(
  value,
  draft,
  existing,
  id,
  {reopen = false} = {}
) {
  if (
    !validFeeReview(value) ||
    typeof draft !== 'string' ||
    !draft.trim() ||
    draft.length > 4000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft) ||
    typeof reopen !== 'boolean'
  )
    throw new Error('Review the itemisation and request before saving.');
  if (
    existing &&
    (!feeReviewFromCase(existing) ||
      feeReviewFromCase(existing).councilId !== value.councilId)
  )
    throw new Error(
      'The original fee record could not be read safely. Keep its notes and export it before making a separate review.'
    );
  if (existing?.status === 'Done' && value.checkDate && !reopen)
    throw new Error(
      'Reopen this completed case for follow-up, or leave the personal check date blank.'
    );
  const due =
      [value.deadline, value.hearingDate].filter(Boolean).sort()[0] ||
      value.checkDate,
    disputed = value.fees.some(row => row.disputed),
    notes = feeReviewNotes(value);
  const facts = {
    kind: 'bill-error',
    intent: disputed ? 'challenge' : 'inquiry',
    what: `I am reviewing itemised added charges separately from the principal council tax debt. ${value.context}`.trim(),
    outcome:
      'An itemised explanation, payment allocation and correction of any identified error.',
    contactDate: '',
    deadline: value.deadline,
    checkDate: value.checkDate,
    reference: '',
    confirmation: 'unsure',
    followUp: false,
    evidence: [],
    noticeStage: '',
    hearingDate: value.hearingDate
  };
  return {
    ...existing,
    id: existing?.id || id,
    type: 'fee-review',
    title: disputed
      ? 'Review disputed council tax fees'
      : 'Request council tax fee itemisation',
    status:
      existing?.status === 'Done' && reopen
        ? 'Needs you'
        : existing?.status || 'Draft',
    due,
    urgent:
      Boolean(value.deadline || value.hearingDate) || existing?.urgent === true,
    notes,
    logs: existing?.logs || [],
    deadline: value.deadline,
    hearingDate: value.hearingDate,
    checkDate: value.checkDate,
    dateKind:
      due === value.hearingDate && due
        ? 'hearing'
        : due === value.deadline && due
          ? 'notice'
          : due
            ? 'check'
            : 'unknown',
    issue: {facts, draft}
  };
}
