// Shared, import-free validation for the encrypted workspace and resident UI.
export const REFUND_ROUTE_KINDS = {
  unknown: 'Not sure — ask about the right route',
  standard: 'Personal account with available credit',
  overpaid: 'Overpaid instalments / credit allocated to another bill',
  deceased: 'Refund for a taxpayer who has died',
  company: 'Company account',
  'no-uk-bank': 'No UK bank account'
};
const refundKeys = [
  'version',
  'councilId',
  'mode',
  'accountReference',
  'taxYear',
  'creditPence',
  'sourceKind',
  'sourceReference',
  'sourceDate',
  'requestedPence',
  'reviewedOn',
  'sentOn',
  'acknowledgedOn',
  'acknowledgementReference',
  'chasedOn',
  'receivedPence',
  'receivedOn',
  'checkDate'
];
const refundContextKeys = [
  'councilId',
  'mode',
  'accountReference',
  'taxYear',
  'creditPence',
  'sourceKind',
  'sourceReference',
  'sourceDate',
  'requestedPence',
  'routeKind'
];
const refundDate = value =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const refundOptionalDate = value => value === '' || refundDate(value);
const refundText = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);
const refundMoney = value =>
  value === null || (Number.isSafeInteger(value) && value > 0 && value <= 1e9);
const refundYear = value =>
  value === '' ||
  (typeof value === 'string' &&
    /^\d{4}\/\d{4}$/.test(value) &&
    Number(value.slice(5)) === Number(value.slice(0, 4)) + 1);
const refundToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
const refundProgress = value =>
  Boolean(
    value.sentOn || value.acknowledgedOn || value.chasedOn || value.receivedOn
  );
export function freshRefund(councilId) {
  if (!['newham', 'southwark'].includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    mode: 'request',
    accountReference: '',
    taxYear: '',
    creditPence: null,
    sourceKind: 'unknown',
    sourceReference: '',
    sourceDate: '',
    requestedPence: null,
    reviewedOn: '',
    sentOn: '',
    acknowledgedOn: '',
    acknowledgementReference: '',
    chasedOn: '',
    receivedPence: null,
    receivedOn: '',
    checkDate: '',
    ...(councilId === 'southwark' ? {routeKind: 'unknown'} : {})
  };
}
export function isValidRefund(value) {
  if (
    !value ||
    Array.isArray(value) ||
    typeof value !== 'object' ||
    Object.keys(value).length !==
      refundKeys.length + (Object.hasOwn(value, 'routeKind') ? 1 : 0) ||
    !refundKeys.every(key => Object.hasOwn(value, key))
  )
    return false;
  if (
    Object.hasOwn(value, 'routeKind') &&
    (value.councilId !== 'southwark' ||
      typeof value.routeKind !== 'string' ||
      !Object.hasOwn(REFUND_ROUTE_KINDS, value.routeKind) ||
      (value.routeKind === 'unknown' && value.reviewedOn))
  )
    return false;
  if (
    value.version !== 1 ||
    !['newham', 'southwark'].includes(value.councilId) ||
    !['request', 'automatic'].includes(value.mode) ||
    (value.mode === 'automatic' && value.councilId !== 'newham')
  )
    return false;
  if (
    !refundText(value.accountReference, 30) ||
    !refundYear(value.taxYear) ||
    !refundText(value.sourceReference, 160) ||
    !refundText(value.acknowledgementReference, 80) ||
    !['unknown', 'resident', 'bill', 'reading'].includes(value.sourceKind)
  )
    return false;
  if (
    !['creditPence', 'requestedPence', 'receivedPence'].every(key =>
      refundMoney(value[key])
    ) ||
    ![
      'sourceDate',
      'reviewedOn',
      'sentOn',
      'acknowledgedOn',
      'chasedOn',
      'receivedOn',
      'checkDate'
    ].every(key => refundOptionalDate(value[key]))
  )
    return false;
  if (
    (value.sourceKind === 'unknown' &&
      (value.creditPence !== null ||
        value.sourceReference ||
        value.sourceDate)) ||
    (value.creditPence !== null && value.sourceKind === 'unknown')
  )
    return false;
  if (
    (value.requestedPence !== null &&
      (value.creditPence === null ||
        value.requestedPence > value.creditPence)) ||
    (value.mode === 'automatic' &&
      (value.requestedPence !== null || value.sentOn))
  )
    return false;
  if (
    Boolean(value.receivedOn) !== (value.receivedPence !== null) ||
    (value.acknowledgementReference && !value.acknowledgedOn)
  )
    return false;
  if (
    value.reviewedOn &&
    (!value.accountReference.trim() ||
      !value.taxYear ||
      value.creditPence === null ||
      value.sourceKind === 'unknown' ||
      !value.sourceReference.trim() ||
      !value.sourceDate ||
      (value.mode === 'request' && value.requestedPence === null))
  )
    return false;
  if (refundProgress(value) && !value.reviewedOn) return false;
  if (
    value.mode === 'request' &&
    (value.acknowledgedOn || value.chasedOn || value.receivedOn) &&
    !value.sentOn
  )
    return false;
  if (
    value.sentOn &&
    ['acknowledgedOn', 'chasedOn', 'receivedOn'].some(
      key => value[key] && value[key] < value.sentOn
    )
  )
    return false;
  return true;
}
export function validRefundUpdate(previous, next) {
  if (next === undefined || next === null)
    return Boolean(
      previous && isValidRefund(previous) && !refundProgress(previous)
    );
  if (!isValidRefund(next)) return false;
  if (previous === undefined || previous === null) return true;
  if (!isValidRefund(previous) || previous.councilId !== next.councilId)
    return false;
  if (
    refundProgress(previous) &&
    [...refundContextKeys, 'reviewedOn'].some(
      key => previous[key] !== next[key]
    )
  )
    return false;
  for (const key of [
    'sentOn',
    'acknowledgedOn',
    'acknowledgementReference',
    'receivedOn',
    'receivedPence'
  ])
    if (
      previous[key] !== '' &&
      previous[key] !== null &&
      previous[key] !== next[key]
    )
      return false;
  if (
    previous.chasedOn &&
    (!next.chasedOn || next.chasedOn < previous.chasedOn)
  )
    return false;
  if (
    previous.reviewedOn &&
    !refundProgress(previous) &&
    refundContextKeys.some(key => previous[key] !== next[key]) &&
    next.reviewedOn
  )
    return false;
  return true;
}
export function refundStage(value) {
  if (!isValidRefund(value))
    throw new Error('The refund record needs checking.');
  if (value.receivedOn)
    return value.receivedPence ===
      (value.mode === 'automatic' ? value.creditPence : value.requestedPence)
      ? 'Receipt recorded'
      : 'Receipt differs — check with council';
  if (value.chasedOn) return 'Follow-up recorded';
  if (value.acknowledgedOn) return 'Council acknowledgement recorded';
  if (value.sentOn) return 'Request sent — recorded by you';
  if (value.reviewedOn)
    return value.mode === 'automatic'
      ? 'Automatic refund being checked'
      : 'Reviewed request — not sent';
  return value.creditPence === null
    ? 'Check whether there is a credit'
    : 'Credit recorded — review needed';
}
export function transitionRefund(
  previous,
  action,
  input = {},
  now = refundToday()
) {
  if (!isValidRefund(previous) || !refundDate(now))
    throw new Error('The refund record needs checking.');
  if (
    !['save', 'review', 'sent', 'acknowledge', 'chase', 'receive'].includes(
      action
    )
  )
    throw new Error('Choose a refund step.');
  let next = {...previous};
  if (action === 'save' || action === 'review') {
    if (
      Object.keys(input).some(
        key =>
          ![...refundContextKeys, 'checkDate', 'automaticConfirmed'].includes(
            key
          )
      )
    )
      throw new Error('Unexpected refund detail.');
    for (const key of [...refundContextKeys, 'checkDate'])
      if (Object.hasOwn(input, key)) next[key] = input[key];
    const changed = refundContextKeys.some(key => previous[key] !== next[key]);
    if (changed) {
      if (refundProgress(previous))
        throw new Error(
          'Keep the recorded request unchanged. Start a separate case for corrections.'
        );
      next.reviewedOn = '';
    }
    if (action === 'review') {
      if (
        next.councilId === 'southwark' &&
        (!next.routeKind || next.routeKind === 'unknown')
      )
        throw new Error(
          'Choose the correct Southwark refund route before reviewing. You can save an unknown draft while asking the council.'
        );
      if (changed && previous.reviewedOn)
        throw new Error(
          'Save the edited draft first, then review the changed details again.'
        );
      if (next.mode === 'automatic' && input.automaticConfirmed !== true)
        throw new Error(
          'Check the current council conditions for an automatic refund first.'
        );
      if (!isValidRefund({...next, reviewedOn: now}))
        throw new Error(
          'Check the credit, source, account, tax year and requested amount before reviewing.'
        );
      // Validate the edited draft first; reviewing is a separate explicit resident action.
      if (!validRefundUpdate(previous, next))
        throw new Error('Recorded refund events cannot be replaced.');
      next.reviewedOn =
        previous.reviewedOn && !changed ? previous.reviewedOn : now;
    }
  } else {
    if (!previous.reviewedOn)
      throw new Error('Review the credit and account details first.');
    if (
      Object.keys(input).some(
        key => !['date', 'amountPence', 'reference', 'checkDate'].includes(key)
      )
    )
      throw new Error('Unexpected refund event.');
    if (!refundDate(input.date) || input.date > now)
      throw new Error(
        'Enter the date this actually happened, not a future date.'
      );
    if (Object.hasOwn(input, 'checkDate')) next.checkDate = input.checkDate;
    if (action === 'sent') {
      if (next.mode !== 'request')
        throw new Error('An automatic refund is not a sent request.');
      next.sentOn = input.date;
    }
    if (action === 'acknowledge') {
      next.acknowledgedOn = input.date;
      next.acknowledgementReference = input.reference || '';
    }
    if (action === 'chase') next.chasedOn = input.date;
    if (action === 'receive') {
      next.receivedOn = input.date;
      next.receivedPence = input.amountPence;
    }
  }
  if (
    [
      'sourceDate',
      'reviewedOn',
      'sentOn',
      'acknowledgedOn',
      'chasedOn',
      'receivedOn'
    ].some(key => next[key] && next[key] > now)
  )
    throw new Error(
      'Recorded events and credit sources cannot be dated in the future.'
    );
  // The review action authorises a new edited draft; later events cannot amend it.
  const comparison =
    action === 'review' && !refundProgress(previous)
      ? {...next, reviewedOn: ''}
      : next;
  if (!isValidRefund(next) || !validRefundUpdate(previous, comparison))
    throw new Error(
      'Check the dates and amounts. Existing request and receipt facts cannot be overwritten.'
    );
  return next;
}
export function refundReadingAssessment(reading, councilId) {
  if (
    !reading ||
    reading.council !== councilId ||
    !refundYear(reading.taxYear) ||
    !reading.taxYear ||
    !refundText(reading.accountReference, 30) ||
    !reading.accountReference.trim() ||
    !['reviewed-bill', `${councilId}-portal`].includes(reading.source) ||
    !Number.isSafeInteger(reading.currentYearBalancePence) ||
    reading.currentYearBalancePence >= 0 ||
    reading.currentYearBalancePence < -1e9
  )
    return null;
  const date =
    typeof reading.retrievedAt === 'string'
      ? reading.retrievedAt.slice(0, 10)
      : '';
  if (!date || !refundDate(date)) return null;
  const balance = value =>
    Number.isSafeInteger(value) && Math.abs(value) <= 1e9 ? value : null;
  const allYearsBalancePence = balance(reading.allYearsBalancePence),
    arrearsPence = balance(reading.arrearsPence),
    creditPence = -reading.currentYearBalancePence;
  const kind =
    arrearsPence > 0 ||
    (allYearsBalancePence !== null && allYearsBalancePence > -creditPence)
      ? 'allocation-first'
      : allYearsBalancePence === null
        ? 'total-unknown'
        : 'credit-reading';
  return {
    kind,
    allYearsBalancePence,
    arrearsPence,
    suggestion: {
      councilId,
      accountReference: reading.accountReference,
      taxYear: reading.taxYear,
      creditPence,
      sourceKind: reading.source === 'reviewed-bill' ? 'bill' : 'reading',
      sourceReference:
        reading.source === 'reviewed-bill'
          ? `Reviewed bill ${reading.provenance?.documentId || ''}`
          : `Saved council reading ${reading.retrievedAt}`,
      sourceDate: date
    }
  };
}
export function refundSuggestion(reading, councilId) {
  const assessment = refundReadingAssessment(reading, councilId);
  return assessment?.kind === 'credit-reading' ? assessment.suggestion : null;
}
export function refundBalanceLabel(pence) {
  return pence === null
    ? 'Not recorded'
    : pence === 0
      ? '£0.00'
      : `£${(Math.abs(pence) / 100).toFixed(2)} ${pence < 0 ? 'credit' : 'debit'}`;
}
export function refundAllocationDraft(assessment) {
  if (!assessment || assessment.kind === 'credit-reading') return '';
  const source = assessment.suggestion;
  return `Please review council tax account ${source.accountReference}, tax year ${source.taxYear}.\nMy saved source, ${source.sourceReference}, dated\
 ${source.sourceDate}, records:\nSelected tax year: ${refundBalanceLabel(-source.creditPence)}.\nAll tax years:\
 ${refundBalanceLabel(assessment.allYearsBalancePence)}.\nArrears recorded separately: ${refundBalanceLabel(assessment.arrearsPence)}.\nPlease explain how\
 payments and credits have been allocated, check any disputed charges, and confirm the current refundable credit, if any. I have not added or subtracted these\
 figures, which may overlap. This is an account review enquiry, not an instruction to transfer money or a claim that a refund is due.`;
}
export function refundDraft(value) {
  if (!isValidRefund(value) || !value.reviewedOn) return '';
  const amount = pence => `£${(pence / 100).toFixed(2)}`;
  const identity = `Council tax account ${value.accountReference}, tax year ${value.taxYear}.`;
  const credit = `${value.routeKind && value.routeKind !== 'unknown' ? 'Route I checked: ' + REFUND_ROUTE_KINDS[value.routeKind] + '.\n' : ''}I recorded a\
 credit of ${amount(value.creditPence)} from ${value.sourceReference}, dated ${value.sourceDate}. Please check the current account position.`;
  if (value.mode === 'automatic')
    return `${identity}\n${credit}\nPlease confirm the status of the moving-home refund. I have checked the council’s published conditions for an automatic\
 refund. I am checking the existing refund, not requesting a duplicate.`;
  return `${identity}\n${credit}\n${value.sentOn ? `I recorded sending a refund request on ${value.sentOn} for ${amount(value.requestedPence)}. Please confirm\
 its status; this is not a duplicate request.` : `Please review my request for a refund of ${amount(value.requestedPence)} and confirm the amount, if any, that\
 can be refunded.`}${value.acknowledgementReference ? `\nCouncil acknowledgement reference: ${value.acknowledgementReference}.` : ''}`;
}
export function refundCase(
  value,
  existing,
  id,
  now = refundToday(),
  event = 'save'
) {
  if (!isValidRefund(value) || !refundText(id, 100) || !id)
    throw new Error('The refund case needs checking.');
  const stage = refundStage(value),
    received = Boolean(value.receivedOn),
    derivedStatus = received
      ? stage === 'Receipt recorded'
        ? 'Done'
        : 'Needs you'
      : refundProgress(value) ||
          (value.mode === 'automatic' && value.reviewedOn)
        ? 'Awaiting council'
        : value.reviewedOn
          ? 'Needs you'
          : 'Draft';
  const status =
    derivedStatus === 'Done' &&
    existing?.status === 'Needs you' &&
    (existing.correspondence?.nextAction?.trim() ||
      existing.correspondence?.checkDate)
      ? 'Needs you'
      : derivedStatus;
  const logs = [...(existing?.logs || [])];
  const eventDate =
    {
      sent: value.sentOn,
      acknowledge: value.acknowledgedOn,
      chase: value.chasedOn,
      receive: value.receivedOn
    }[event] || now;
  if (event !== 'save')
    logs.push({
      date: eventDate,
      text: `Refund tracking: ${stage} on ${eventDate}. Recorded by the resident; Councilo did not contact the council.`
    });
  if (logs.length > 200)
    throw new Error(
      'This case has reached its event limit. Keep it and start a separate follow-up case.'
    );
  return {
    ...existing,
    id,
    type: 'refund',
    title: existing?.title || 'Check and track a council tax refund',
    status,
    due: value.checkDate,
    urgent: existing?.urgent || false,
    notes: existing?.notes || '',
    logs,
    dateKind: 'check',
    checkDate: value.checkDate,
    refund: structuredClone(value)
  };
}
