// Shared import-free validation: these are resident records, never council decisions.
export const PREVIOUS_OCCUPIER_EVIDENCE = {
  tenancy: 'My tenancy agreement showing its start date',
  ownership: 'My purchase or completion record showing its date',
  occupancy: 'My own record showing when I actually moved in'
};
export function freshPreviousOccupier(councilId) {
  if (!['newham', 'southwark'].includes(councilId)) throw new Error('Choose Newham or Southwark.');
  return {version: 1, councilId, addressee: 'unknown', address: '', ownAccountReference: '',
    moveInDate: '', tenancyStartDate: '', ownershipStartDate: '', evidence: []};
}
export function validPreviousOccupier(value) {
  return Boolean(recoveryExact(value, ['version', 'councilId', 'addressee', 'address', 'ownAccountReference',
    'moveInDate', 'tenancyStartDate', 'ownershipStartDate', 'evidence']) &&
    value.version === 1 && ['newham', 'southwark'].includes(value.councilId) &&
    ['unknown', 'me', 'previous', 'occupier'].includes(value.addressee) &&
    recoveryText(value.address, 300) && recoveryText(value.ownAccountReference, 30) &&
    ['moveInDate', 'tenancyStartDate', 'ownershipStartDate'].every(key => recoveryOptionalDate(value[key])) &&
    Array.isArray(value.evidence) && value.evidence.length <= 3 && new Set(value.evidence).size === value.evidence.length &&
    value.evidence.every(key => Object.hasOwn(PREVIOUS_OCCUPIER_EVIDENCE, key)));
}
export function previousOccupierDraft(value, now = recoveryToday()) {
  if (!validPreviousOccupier(value) || !recoveryDate(now) ||
      ['moveInDate', 'tenancyStartDate', 'ownershipStartDate'].some(key => value[key] && value[key] > now))
    throw new Error('Check your own dates and evidence labels. Actual start dates cannot be in the future; leave unknown facts blank.');
  const addressee = {
    unknown: 'I have not confirmed who the letter is addressed to. Please help me check the addressee and the relevant account.',
    me: 'The letter is addressed to me. Please check the dates and explain the basis of any charges in my name; ' +
      'I am not assuming they belong to someone else.',
    previous: 'I believe the letter is addressed to a previous occupier, not to me. Please check the addressee and keep ' +
      'that account separate from my own circumstances. I am not asking for the other person’s account information.',
    occupier: 'The letter says occupier or has no clear personal addressee. Please confirm whom it concerns; ' +
      'I am not treating that wording as proof of who owes the charges.'
  };
  return [
    'Subject: Clarify Council Tax letter addressee and my start dates',
    `Dear ${value.councilId === 'newham' ? 'Newham' : 'Southwark'} Council Tax team,`,
    `Property: ${value.address || '[add my property address]'}. My own account reference: ${value.ownAccountReference || 'not recorded'}.`,
    addressee[value.addressee],
    `My actual move-in date: ${value.moveInDate || 'not recorded'}. My tenancy start: ${value.tenancyStartDate || 'not recorded'}. ` +
      `My ownership/purchase start: ${value.ownershipStartDate || 'not recorded'}. These dates may differ; please confirm the correct liability period.`,
    'Please check your records, explain which dates and account any charges concern, and correct the correspondence or bill if appropriate. ' +
      'I am not accepting another person’s debt or asserting that I have no Council Tax liability.',
    `Evidence labels I have selected for my own dates: ${value.evidence.map(key => PREVIOUS_OCCUPIER_EVIDENCE[key]).join('; ') || 'not yet checked'}. ` +
      'No evidence is attached. Please tell me what relevant start-date proof you need and how to provide it securely.',
    'Please confirm the next step in writing. This request is not a confirmed recovery hold or a change to my payment requirements. ' +
      'I will check my own bill and notices. Prepared for review; not sent from Councilo.'
  ].join('\n\n');
}
export function previousOccupierCase(item, value, draft, preparedOn = recoveryToday(), caseId = item?.id) {
  previousOccupierDraft(value, preparedOn);
  if (!recoveryDate(preparedOn) || preparedOn > recoveryToday() || !recoveryText(caseId, 100) || !caseId.trim() ||
      (item && (item.id !== caseId || !Array.isArray(item.logs))) || !recoveryText(draft, 1800, true) || !draft.trim())
    throw new Error('Review the current case, preparation date and exact wording before keeping this request.');
  const note = `Letter addressee and start-date clarification — reviewed, not sent\n${draft}`;
  const next = item ? structuredClone(item) : {
    id: caseId, type: 'query', title: 'Check letter addressee and my start dates', status: 'Draft', due: '', urgent: false,
    notes: 'Manual clarification only. No evidence sent, liability decided, payment change or recovery hold confirmed.', logs: []
  };
  if (!next.logs.some(log => log.text === note)) {
    if (next.logs.length >= 200) throw new Error('This case history is full. Keep a copy; nothing was discarded.');
    next.logs.push({date: preparedOn, text: note});
  }
  return next;
}
export const MOVE_RECOVERY_EVIDENCE = {
  bill: 'Bill or statement showing the disputed period',
  tenancy: 'Tenancy agreement or end-date evidence',
  handover: 'Handover, completion or moving-out evidence',
  'new-occupancy':
    'Evidence of later occupancy, with other people’s details removed',
  'prior-report': 'Earlier moving report or acknowledgement',
  'council-reply': 'Council reply',
  'referral-notice': 'Referral or collection correspondence',
  payment: 'Relevant payment confirmation with unrelated details removed'
};
export const MOVE_RECOVERY_EVENTS = {
  reported: 'I sent the correction or review request myself',
  'council-reply': 'I received a council reply',
  'referral-contact': 'I contacted the named referral organisation',
  'final-bill-review': 'I reviewed a final or revised bill',
  resolution: 'I confirm an actual resolution',
  'liability-confirmed':
    'I received the council’s written liability-end decision',
  'conduct-request': 'I sent an agent-conduct complaint myself',
  'conduct-reply': 'I received an agent-conduct response',
  'hold-request': 'I asked for a recovery hold',
  'hold-confirmed': 'I received explicit written hold confirmation',
  'hold-ended': 'I received confirmation that a particular hold ended'
};
const recoveryLimits = {
  accountReference: 30,
  oldAddress: 300,
  oldPostcode: 12,
  referralOrganisation: 120,
  referralReference: 80,
  priorReportReference: 80
};
const recoveryDates = [
  'moveOutDate',
  'tenancyEndDate',
  'ownershipEndDate',
  'newOccupancyDate',
  'disputedFrom',
  'disputedTo',
  'noticeDate',
  'deadline',
  'priorReportDate'
];
const recoveryFactKeys = [
  'version',
  'oldCouncil',
  ...Object.keys(recoveryLimits),
  ...recoveryDates,
  'disputedPence',
  'priorReport',
  'evidence'
];
const recoveryKeys = [
  ...recoveryFactKeys,
  'checkDate',
  'draft',
  'reviewed',
  'events'
];
const recoveryExact = (value, keys) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const recoveryText = (value, max, multiline = false) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(
    multiline ? value.replace(/[\r\n]/g, '') : value
  );
const recoveryDate = value =>
  typeof value === 'string' &&
  /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const recoveryOptionalDate = value => value === '' || recoveryDate(value);
const recoveryUUID = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    value
  );
const recoveryCanonical = value =>
  JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map(key => [key, item[key]])
        )
      : item
  );
const recoverySame = (a, b) => recoveryCanonical(a) === recoveryCanonical(b);
const recoveryToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
const recoverySnapshot = value =>
  Object.fromEntries(
    [...recoveryFactKeys, 'draft'].map(key => [
      key,
      structuredClone(value[key])
    ])
  );
function recoveryFactsValid(value) {
  return (
    value.version === 1 &&
    ['newham', 'southwark'].includes(value.oldCouncil) &&
    Object.entries(recoveryLimits).every(([key, max]) =>
      recoveryText(value[key], max, key === 'oldAddress')
    ) &&
    recoveryDates.every(key => recoveryOptionalDate(value[key])) &&
    (value.disputedPence === null ||
      (Number.isSafeInteger(value.disputedPence) &&
        value.disputedPence > 0 &&
        value.disputedPence <= 1e9)) &&
    ['unknown', 'not-reported', 'reported'].includes(value.priorReport) &&
    (value.priorReport === 'reported' ||
      (!value.priorReportDate && !value.priorReportReference)) &&
    (!value.disputedFrom ||
      !value.disputedTo ||
      value.disputedFrom <= value.disputedTo) &&
    Array.isArray(value.evidence) &&
    value.evidence.length <= Object.keys(MOVE_RECOVERY_EVIDENCE).length &&
    new Set(value.evidence).size === value.evidence.length &&
    value.evidence.every(key => Object.hasOwn(MOVE_RECOVERY_EVIDENCE, key))
  );
}
const recoveryComplete = value =>
  Boolean(value.oldAddress.trim() && value.moveOutDate && value.draft.trim());
const recoveryTrackKinds = [
  'liability-confirmed',
  'conduct-request',
  'conduct-reply',
  'hold-request',
  'hold-confirmed',
  'hold-ended'
];
const recoveryCouncilRecipient = council =>
  (council === 'newham' ? 'Newham' : 'Southwark') + ' Council Tax';
function recoveryDetailsValid(event, oldCouncil, previous) {
  const detail = event.details;
  if (event.kind === 'resolution')
    return (
      detail === undefined ||
      (recoveryExact(detail, ['billReviewed', 'referralChecked']) &&
        detail.billReviewed === true &&
        detail.referralChecked === true)
    );
  if (!recoveryTrackKinds.includes(event.kind)) return detail === undefined;
  if (
    !recoveryExact(detail, [
      'recipient',
      'scope',
      'endDate',
      'liabilityEndDate',
      'relatedEventId'
    ]) ||
    !recoveryText(detail.recipient, 120) ||
    !detail.recipient.trim() ||
    !recoveryText(detail.scope, 500, true) ||
    !recoveryOptionalDate(detail.endDate) ||
    !recoveryOptionalDate(detail.liabilityEndDate) ||
    typeof detail.relatedEventId !== 'string' ||
    !event.note.trim()
  )
    return false;
  if (event.kind === 'liability-confirmed')
    return (
      detail.recipient === recoveryCouncilRecipient(oldCouncil) &&
      recoveryDate(detail.liabilityEndDate) &&
      !detail.scope &&
      !detail.endDate &&
      !detail.relatedEventId
    );
  if (detail.liabilityEndDate) return false;
  if (event.kind.startsWith('conduct-'))
    return !detail.scope && !detail.endDate && !detail.relatedEventId;
  if (event.kind === 'hold-ended') {
    const original = previous.find(
      item =>
        item.id === detail.relatedEventId && item.kind === 'hold-confirmed'
    );
    return Boolean(
      original &&
      original.details.recipient === detail.recipient &&
      original.details.scope === detail.scope &&
      original.details.endDate === detail.endDate &&
      event.date >= original.date &&
      !previous.some(
        item =>
          item.kind === 'hold-ended' &&
          item.details.relatedEventId === original.id
      )
    );
  }
  return !detail.relatedEventId;
}
function recoveryEventValid(event, oldCouncil, previous = []) {
  if (
    !(
      recoveryExact(event, [
        'id',
        'kind',
        'date',
        'reference',
        'note',
        'snapshot'
      ]) ||
      recoveryExact(event, [
        'id',
        'kind',
        'date',
        'reference',
        'note',
        'snapshot',
        'details'
      ])
    ) ||
    !recoveryUUID(event.id) ||
    !Object.hasOwn(MOVE_RECOVERY_EVENTS, event.kind) ||
    !recoveryDate(event.date) ||
    !recoveryText(event.reference, 80) ||
    !recoveryText(event.note, 1000, true) ||
    !recoveryDetailsValid(event, oldCouncil, previous)
  )
    return false;
  const snapshot = event.snapshot;
  if (
    !recoveryExact(snapshot, [...recoveryFactKeys, 'draft']) ||
    !recoveryFactsValid(snapshot) ||
    snapshot.oldCouncil !== oldCouncil ||
    !recoveryText(snapshot.draft, 5000, true) ||
    !recoveryComplete(snapshot)
  )
    return false;
  if (
    ['resolution', 'final-bill-review'].includes(event.kind) &&
    !event.note.trim()
  )
    return false;
  if (
    ['council-reply', 'referral-contact'].includes(event.kind) &&
    !event.reference.trim() &&
    !event.note.trim()
  )
    return false;
  if (
    event.kind === 'referral-contact' &&
    !snapshot.referralOrganisation.trim()
  )
    return false;
  return true;
}
export function freshMoveRecovery(oldCouncil) {
  const value = {
    version: 1,
    oldCouncil,
    ...Object.fromEntries(
      [...Object.keys(recoveryLimits), ...recoveryDates].map(key => [key, ''])
    ),
    disputedPence: null,
    priorReport: 'unknown',
    evidence: [],
    checkDate: '',
    draft: '',
    reviewed: false,
    events: []
  };
  if (!isValidMoveRecovery(value))
    throw new Error(
      'Choose Newham or Southwark as the council for the old property.'
    );
  return value;
}
export function isValidMoveRecovery(value) {
  return Boolean(
    recoveryExact(value, recoveryKeys) &&
    recoveryFactsValid(value) &&
    recoveryOptionalDate(value.checkDate) &&
    recoveryText(value.draft, 5000, true) &&
    typeof value.reviewed === 'boolean' &&
    (!value.reviewed || recoveryComplete(value)) &&
    Array.isArray(value.events) &&
    value.events.length <= 30 &&
    value.events.every(
      (event, index) =>
        recoveryEventValid(
          event,
          value.oldCouncil,
          value.events.slice(0, index)
        ) &&
        (event.kind !== 'resolution' ||
          value.events.slice(0, index).every(prior => prior.date <= event.date))
    ) &&
    new Set(value.events.map(event => event.id)).size === value.events.length
  );
}
export function validMoveRecoveryUpdate(previous, next) {
  if (next === undefined || next === null)
    return Boolean(
      previous && isValidMoveRecovery(previous) && !previous.events.length
    );
  if (!isValidMoveRecovery(next)) return false;
  if (previous === undefined || previous === null) return true;
  return (
    isValidMoveRecovery(previous) &&
    previous.oldCouncil === next.oldCouncil &&
    next.events.length >= previous.events.length &&
    previous.events.every((event, index) =>
      recoverySame(event, next.events[index])
    ) &&
    next.events
      .slice(previous.events.length)
      .every(
        event =>
          next.reviewed &&
          recoverySame(event.snapshot, recoverySnapshot(next)) &&
          (event.kind !== 'resolution' ||
            (event.details?.billReviewed === true &&
              event.details?.referralChecked === true))
      )
  );
}
export function updateMoveRecovery(record, changes) {
  const allowed = [
    ...recoveryFactKeys.filter(key => !['version', 'oldCouncil'].includes(key)),
    'draft',
    'checkDate'
  ];
  if (
    !isValidMoveRecovery(record) ||
    !changes ||
    typeof changes !== 'object' ||
    Array.isArray(changes) ||
    Object.keys(changes).some(key => !allowed.includes(key))
  )
    throw new Error(
      'Check the recovery facts. The old council and recorded history cannot be replaced.'
    );
  const next = {...structuredClone(record), ...structuredClone(changes)};
  if (!recoverySame(recoverySnapshot(record), recoverySnapshot(next)))
    next.reviewed = false;
  if (!validMoveRecoveryUpdate(record, next))
    throw new Error(
      'Check the dates, optional amount and evidence labels. Do not replace unknown facts with guesses.'
    );
  return next;
}
export function moveRecoveryDraft(value) {
  if (!isValidMoveRecovery(value))
    throw new Error('Check the recovery facts before preparing a draft.');
  const known = date => date || 'not recorded',
    name = value.oldCouncil === 'newham' ? 'Newham' : 'Southwark';
  return [
    `Subject: Review disputed council tax charges after moving out`,
    `Dear ${name} Council Tax team,`,
    `Please review the council tax account for ${value.oldAddress || '[old property address needed]'}${value.oldPostcode ? ' ' + value.oldPostcode : ''}.\
 Account reference: ${value.accountReference || 'not available; please help identify the account'}.`,
    `Actual move-out date: ${known(value.moveOutDate)}. Tenancy end date: ${known(value.tenancyEndDate)}. Ownership end date: ${known(value.ownershipEndDate)}.\
 These are different dates; I am asking you to confirm the correct liability period rather than assuming liability ended when I moved.`,
    value.newOccupancyDate
      ? `I understand later occupancy at the old property began on ${value.newOccupancyDate}. Please check the relevant records. I am not providing other\
 occupiers’ personal details or treating this date alone as proof that my liability ended.`
      : 'Later occupancy at the old property: not confirmed in this request.',
    `Disputed billed period: ${known(value.disputedFrom)} to ${known(value.disputedTo)}. Amount I am asking you to review:\
 ${value.disputedPence === null ? 'not known; please provide an itemised statement' : '£' + (value.disputedPence / 100).toFixed(2) + ' (disputed amount, not a\
 confirmed amount due or refund)'}.`,
    value.priorReport === 'not-reported'
      ? 'I did not report the move at the time. Please tell me what is needed to correct the account.'
      : value.priorReport === 'reported'
        ? `I previously reported the move. Date: ${known(value.priorReportDate)}. Reference: ${value.priorReportReference || 'not recorded'}.`
        : 'I am not sure whether an earlier moving report was recorded. Please check your records.',
    `Correspondence date: ${known(value.noticeDate)}. Exact deadline copied from correspondence: ${known(value.deadline)}.`,
    value.referralOrganisation
      ? `The correspondence refers to ${value.referralOrganisation}${value.referralReference ? ' under reference ' + value.referralReference : ''}. Please\
 confirm who instructed the referral, its current stage and who I should contact about the disputed amount. I am not assuming that this organisation owns the\
 debt or that a particular enforcement stage applies.`
      : 'No referral organisation or stage has been confirmed in this request.',
    `Please check the billed dates and any evidence, explain the decision, and issue a corrected final bill or itemised statement if appropriate. Please\
 confirm in writing whether recovery or collection action can be paused while this is reviewed, and whether you will notify any organisation you instructed.\
 This request does not mean a pause has been agreed.`,
    `Evidence I can provide:\n${value.evidence.length ? value.evidence.map(key => '• ' + MOVE_RECOVERY_EVIDENCE[key]).join('\n') : 'Evidence still needs\
 checking.'}\nNo documents are attached to this draft.`,
    'Please confirm receipt, the next steps and any further evidence you need.'
  ].join('\n\n');
}
export function reviewMoveRecovery(
  record,
  draft = moveRecoveryDraft(record),
  now = recoveryToday()
) {
  if (
    !isValidMoveRecovery(record) ||
    !recoveryDate(now) ||
    !record.oldAddress.trim() ||
    !record.moveOutDate ||
    record.moveOutDate > now
  )
    throw new Error(
      'Add the old property address and actual past move-out date. Keep unknown dates and charges blank.'
    );
  if (
    ['newOccupancyDate', 'noticeDate', 'priorReportDate'].some(
      key => record[key] && record[key] > now
    )
  )
    throw new Error(
      'A recorded occupancy, correspondence or earlier report date cannot be in the future.'
    );
  const next = {...structuredClone(record), draft, reviewed: true};
  if (!isValidMoveRecovery(next) || !draft.trim())
    throw new Error(
      'Review a nonempty draft of up to 5,000 characters before confirming.'
    );
  return next;
}
export function recordMoveRecoveryEvent(record, input, now = recoveryToday()) {
  if (!isValidMoveRecovery(record) || !record.reviewed)
    throw new Error(
      'Review the current facts and exact draft before recording this event.'
    );
  if (
    !(
      recoveryExact(input, ['id', 'kind', 'date', 'reference', 'note']) ||
      recoveryExact(input, [
        'id',
        'kind',
        'date',
        'reference',
        'note',
        'details'
      ])
    ) ||
    !recoveryDate(now) ||
    !recoveryDate(input.date) ||
    input.date > now
  )
    throw new Error(
      'Record the actual event date; it cannot be in the future.'
    );
  if (
    input.kind === 'resolution' &&
    !(
      input.details?.billReviewed === true &&
      input.details?.referralChecked === true
    )
  )
    throw new Error(
      'Confirm that you checked the old-account final bill or written statement and the actual collection/referral position before recording resolution.'
    );
  const next = structuredClone(record);
  next.events.push({
    ...structuredClone(input),
    snapshot: recoverySnapshot(record)
  });
  if (!validMoveRecoveryUpdate(record, next))
    throw new Error(
      'Check the event, reference and note. Record the actual outcome for a final-bill review or resolution, and name the organisation for referral contact.\
 Keep a separate follow-up after 30 events; original history is retained.'
    );
  return next;
}
export function moveRecoveryCanResolve(value) {
  if (!isValidMoveRecovery(value) || !value.reviewed) return false;
  const last = value.events.at(-1);
  return Boolean(
    last?.kind === 'resolution' &&
    last.note.trim() &&
    recoverySame(last.snapshot, recoverySnapshot(value))
  );
}
export function moveRecoveryStage(value) {
  if (!isValidMoveRecovery(value)) return 'Record needs checking';
  if (moveRecoveryCanResolve(value)) return 'Resolution recorded by you';
  if (!value.reviewed) return 'Draft — review needed';
  const last = value.events.at(-1);
  if (last && !recoverySame(last.snapshot, recoverySnapshot(value)))
    return 'Changed facts — review and follow up';
  return last
    ? {
        reported: 'Request recorded as sent',
        'council-reply': 'Council reply recorded — check the outcome',
        'referral-contact': 'Referral contact recorded — check the response',
        'final-bill-review': 'Final bill reviewed — resolution not confirmed',
        resolution: 'Changed facts — review and follow up',
        'liability-confirmed':
          'Council liability decision recorded — check final bill and collection',
        'conduct-request':
          'Conduct complaint recorded — liability dispute remains separate',
        'conduct-reply': 'Conduct response recorded — check its actual outcome',
        'hold-request': 'Hold requested — not confirmed',
        'hold-confirmed':
          'Written hold confirmation recorded — check its scope and end date',
        'hold-ended': 'Specific hold ending recorded — check remaining work'
      }[last.kind]
    : 'Reviewed draft — not sent';
}
export function moveRecoveryProgress(value, now = recoveryToday()) {
  if (!isValidMoveRecovery(value) || !recoveryDate(now))
    throw new Error('Check this old-account recovery record.');
  const latest = kinds =>
    [...value.events].reverse().find(event => kinds.includes(event.kind)) ||
    null;
  const current = event =>
    Boolean(event && recoverySame(event.snapshot, recoverySnapshot(value)));
  const liability = latest(['liability-confirmed']),
    correction = latest(['reported', 'council-reply']),
    finalBill = latest(['final-bill-review']),
    conduct = latest(['conduct-request', 'conduct-reply']);
  const holds = value.events
    .filter(event => event.kind === 'hold-confirmed')
    .map(event => {
      const ending = value.events.find(
        item =>
          item.kind === 'hold-ended' && item.details.relatedEventId === event.id
      );
      return {
        id: event.id,
        recipient: event.details.recipient,
        scope: event.details.scope,
        endDate: event.details.endDate,
        date: event.date,
        currentFacts: current(event),
        status: ending
          ? 'Ending confirmed by you'
          : event.details.endDate && event.details.endDate < now
            ? 'Recorded end date passed'
            : !event.details.scope || !event.details.endDate
              ? 'Written confirmation recorded — scope or end date unknown'
              : 'Written confirmation recorded — check current position',
        endedOn: ending?.date || ''
      };
    });
  return {
    correction: correction
      ? {
          kind: correction.kind,
          date: correction.date,
          currentFacts: current(correction)
        }
      : null,
    liability: liability
      ? {
          date: liability.date,
          liabilityEndDate: liability.details.liabilityEndDate,
          currentFacts: current(liability)
        }
      : null,
    finalBill: finalBill
      ? {date: finalBill.date, currentFacts: current(finalBill)}
      : null,
    conduct: conduct
      ? {
          kind: conduct.kind,
          recipient: conduct.details.recipient,
          date: conduct.date,
          currentFacts: current(conduct)
        }
      : null,
    holdRequested: Boolean(latest(['hold-request'])),
    holds,
    resolved: moveRecoveryCanResolve(value)
  };
}
export function moveRecoveryCase(value, existing, id, now = recoveryToday()) {
  if (
    !isValidMoveRecovery(value) ||
    !recoveryText(id, 100) ||
    !id ||
    !recoveryDate(now) ||
    (existing && existing.id !== id) ||
    (existing?.moveRecovery &&
      !validMoveRecoveryUpdate(existing.moveRecovery, value))
  )
    throw new Error(
      'The recovery case changed or needs checking. Original records have not been replaced.'
    );
  const logs = structuredClone(existing?.logs || []),
    previousCount = existing?.moveRecovery?.events.length || 0;
  for (const event of value.events.slice(previousCount))
    logs.push({
      date: event.date,
      text: `Post-move charge recovery: ${MOVE_RECOVERY_EVENTS[event.kind]}. ${event.details?.recipient ? 'Recipient: ' + event.details.recipient + '.\
 ' : ''}${event.details?.liabilityEndDate ? 'Council-stated liability end: ' + event.details.liabilityEndDate + '.\
 ' : ''}${event.details?.scope ? 'Written/requested scope: ' + event.details.scope + '. ' : ''}${event.details?.endDate ? 'Recorded hold end:\
 ' + event.details.endDate + '. ' : ''}${event.details?.relatedEventId ? 'Related hold: ' + event.details.relatedEventId + '.\
 ' : ''}${event.reference ? 'Reference: ' + event.reference + '. ' : ''}${event.note}${event.note ? ' ' : ''}Recorded by the resident; Councilo did not send or\
 independently verify this event.`
    });
  if (logs.length > 200)
    throw new Error(
      'This case has reached its contact-history limit. Keep it and start a separate follow-up; nothing has been truncated.'
    );
  const last = value.events.at(-1),
    current = last && recoverySame(last.snapshot, recoverySnapshot(value)),
    derivedStatus = moveRecoveryCanResolve(value)
      ? 'Done'
      : !value.reviewed
        ? 'Draft'
        : current && last.kind === 'reported'
          ? 'Awaiting council'
          : 'Needs you',
    due = [value.deadline, value.checkDate].filter(Boolean).sort()[0] || '';
  const status =
    derivedStatus === 'Done' &&
    existing?.status === 'Needs you' &&
    (existing.correspondence?.nextAction?.trim() ||
      existing.correspondence?.checkDate)
      ? 'Needs you'
      : derivedStatus;
  return {
    ...existing,
    id,
    type: 'move-recovery',
    title: existing?.title || 'Review council tax charged after moving out',
    status,
    due,
    dateKind: due ? (due === value.deadline ? 'notice' : 'check') : 'unknown',
    deadline: value.deadline,
    checkDate: value.checkDate,
    urgent: existing?.urgent || false,
    notes: existing?.notes || '',
    logs,
    moveRecovery: structuredClone(value)
  };
}
