export const MOVING_DETAIL_LIMITS = {
  oldAddress: 300,
  newAddress: 300,
  forwardingAddress: 300,
  oldPostcode: 12,
  newPostcode: 12,
  fullName: 120,
  email: 254,
  phone: 32,
  otherAdults: 600,
  landlordName: 120,
  landlordAddress: 300,
  oldAccountReference: 30,
  newAccountReference: 30
};
export const MOVING_REFERENCE_FIELDS = [
  'oldAccountReference',
  'newAccountReference'
];
export const MOVING_DATE_FIELDS = [
  'moveOutDate',
  'moveInDate',
  'oldTenancyEndDate',
  'newTenancyStartDate',
  'oldOwnershipEndDate',
  'newOwnershipStartDate'
];
export const MOVING_CASE_SIDES = {
  outgoing: 'outgoing',
  incoming: 'incoming',
  'correction-outgoing': 'outgoing',
  'correction-incoming': 'incoming',
  'final-bill': 'outgoing',
  'first-bill': 'incoming',
  'refund-review': 'outgoing',
  ebilling: 'incoming',
  benefits: 'benefits'
};
const movingExact = (value, keys) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const movingText = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value.replaceAll('\n', ''));
const movingUUID = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    value
  );
const movingDate = value =>
  typeof value === 'string' &&
  /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const movingOptionalDate = value => value === '' || movingDate(value);
const movingCanonical = value =>
  JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map(key => [key, item[key]])
        )
      : item
  );
const movingSame = (a, b) => movingCanonical(a) === movingCanonical(b);
export const movingToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
const movingAddDays = (value, days) => {
  const date = new Date(value + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
function movingDetailsValid(details) {
  return (
    movingExact(details, [
      ...Object.keys(MOVING_DETAIL_LIMITS).filter(
        key =>
          !MOVING_REFERENCE_FIELDS.includes(key) ||
          Object.hasOwn(details || {}, key)
      ),
      ...MOVING_DATE_FIELDS,
      'tenure'
    ]) &&
    Object.entries(MOVING_DETAIL_LIMITS).every(([key, max]) =>
      MOVING_REFERENCE_FIELDS.includes(key)
        ? !Object.hasOwn(details, key) ||
          (movingText(details[key], max) &&
            !/[\u0000-\u001f\u007f]/.test(details[key]))
        : movingText(details[key], max)
    ) &&
    MOVING_DATE_FIELDS.every(key => movingOptionalDate(details[key])) &&
    ['unknown', 'tenant', 'owner', 'individual'].includes(details.tenure)
  );
}
function movingComplete(details) {
  return Boolean(
    details.oldAddress.trim() &&
    details.newAddress.trim() &&
    movingDate(details.moveOutDate) &&
    movingDate(details.moveInDate)
  );
}
function movingEntryValid(entry, record, now) {
  return (
    movingExact(entry, [
      'id',
      'kind',
      'recordedOn',
      'reference',
      'note',
      'detailsRevision',
      'details'
    ]) &&
    movingUUID(entry.id) &&
    ['reported', 'acknowledged', 'correction-reported'].includes(entry.kind) &&
    movingDate(entry.recordedOn) &&
    entry.recordedOn <= now &&
    movingText(entry.reference, 80) &&
    movingText(entry.note, 1000) &&
    (entry.kind !== 'acknowledged' ||
      Boolean(entry.reference.trim() || entry.note.trim())) &&
    Number.isInteger(entry.detailsRevision) &&
    entry.detailsRevision >= 1 &&
    entry.detailsRevision <= record.revision &&
    movingDetailsValid(entry.details)
  );
}
export function movingReportTracks(record) {
  return {
    ...record.legs,
    ...(record.followUps?.benefits ? {benefits: record.followUps.benefits} : {})
  };
}
export function isValidMovingRecord(record, now = movingToday()) {
  if (
    !movingExact(record, [
      'version',
      'id',
      'fromCouncil',
      'toCouncil',
      'revision',
      'details',
      'reviewed',
      'legs',
      'followUps'
    ]) ||
    record.version !== 1 ||
    !movingUUID(record.id) ||
    !['newham', 'southwark'].includes(record.fromCouncil) ||
    !['newham', 'southwark'].includes(record.toCouncil) ||
    !Number.isInteger(record.revision) ||
    record.revision < 1 ||
    record.revision > 100 ||
    !movingDetailsValid(record.details) ||
    typeof record.reviewed !== 'boolean' ||
    (record.reviewed && !movingComplete(record.details)) ||
    !movingExact(record.legs, ['outgoing', 'incoming'])
  )
    return false;
  if (
    record.followUps?.benefits &&
    ![record.fromCouncil, record.toCouncil].includes('newham')
  )
    return false;
  for (const [side, leg] of Object.entries(movingReportTracks(record))) {
    if (
      !movingExact(leg, ['checkDate', 'entries']) ||
      !movingOptionalDate(leg.checkDate) ||
      !Array.isArray(leg.entries) ||
      leg.entries.length > 10 ||
      new Set(leg.entries.map(entry => entry?.id)).size !== leg.entries.length
    )
      return false;
    for (let index = 0; index < leg.entries.length; index++) {
      const entry = leg.entries[index],
        prior = leg.entries[index - 1];
      if (
        !movingEntryValid(entry, record, now) ||
        (!prior && entry.kind !== 'reported') ||
        (prior &&
          (entry.detailsRevision < prior.detailsRevision ||
            entry.recordedOn < prior.recordedOn))
      )
        return false;
      if (
        entry.kind === 'acknowledged' &&
        (!prior ||
          entry.detailsRevision !== prior.detailsRevision ||
          !movingSame(entry.details, prior.details))
      )
        return false;
    }
  }
  const follow = record.followUps;
  return (
    movingExact(follow, [
      'finalBillReceived',
      'firstBillReceived',
      'emailBilling',
      'refundReview',
      'notes',
      ...(Object.hasOwn(follow || {}, 'benefits') ? ['benefits'] : [])
    ]) &&
    (!Object.hasOwn(follow, 'benefits') || Boolean(follow.benefits)) &&
    typeof follow.finalBillReceived === 'boolean' &&
    typeof follow.firstBillReceived === 'boolean' &&
    ['not-requested', 'requested', 'confirmed'].includes(follow.emailBilling) &&
    ['not-checked', 'check-needed', 'not-needed'].includes(
      follow.refundReview
    ) &&
    movingText(follow.notes, 1000)
  );
}
export function isValidMovingTransition(previous, next, now = movingToday()) {
  if (!isValidMovingRecord(next, now)) return false;
  if (!previous)
    return (
      next.revision === 1 &&
      Object.values(movingReportTracks(next)).every(leg => !leg.entries.length)
    );
  if (
    !isValidMovingRecord(previous, now) ||
    previous.id !== next.id ||
    previous.fromCouncil !== next.fromCouncil ||
    previous.toCouncil !== next.toCouncil
  )
    return false;
  const changed = !movingSame(previous.details, next.details);
  if (
    next.revision !== previous.revision + (changed ? 1 : 0) ||
    (changed && next.reviewed)
  )
    return false;
  if (previous.followUps.benefits && !next.followUps.benefits) return false;
  for (const side of Object.keys(movingReportTracks(next))) {
    const before = movingReportTracks(previous)[side]?.entries || [],
      after = movingReportTracks(next)[side].entries;
    if (
      after.length < before.length ||
      after.length > before.length + 1 ||
      before.some((entry, index) => !movingSame(entry, after[index]))
    )
      return false;
    if (after.length > before.length) {
      if (changed) return false;
      const entry = after.at(-1),
        last = before.at(-1);
      if (entry.kind === 'acknowledged') {
        if (!last || !movingSame(entry.details, last.details)) return false;
      } else if (
        !next.reviewed ||
        !movingSame(entry.details, next.details) ||
        entry.detailsRevision !== next.revision ||
        (entry.kind === 'correction-reported' && !last) ||
        (entry.kind === 'reported' &&
          last &&
          !movingReportedDetailsSame(last.details, next.details, next, side))
      )
        return false;
    }
  }
  return true;
}
export function isValidMovingWorkspace(moves, accounts) {
  if (moves === undefined) moves = [];
  if (
    !Array.isArray(moves) ||
    moves.length > 20 ||
    new Set(moves.map(record => record?.id)).size !== moves.length ||
    moves.some(record => !isValidMovingRecord(record))
  )
    return false;
  const byId = new Map(moves.map(record => [record.id, record]));
  for (const councilId of ['newham', 'southwark']) {
    if (!Array.isArray(accounts?.[councilId]?.cases)) return false;
    for (const item of accounts[councilId].cases) {
      if (typeof item?.id !== 'string') return false;
      if (!item.id.startsWith('move:')) continue;
      const match = /^move:([^:]+):([^:]+)$/.exec(item.id),
        record = match && byId.get(match[1]),
        side = match && MOVING_CASE_SIDES[match[2]];
      if (
        !record ||
        !side ||
        councilId !==
          (side === 'benefits'
            ? 'newham'
            : side === 'outgoing'
              ? record.fromCouncil
              : record.toCouncil) ||
        (side === 'benefits' && !record.followUps.benefits)
      )
        return false;
    }
  }
  return moves.every(record =>
    [
      'outgoing',
      'incoming',
      ...(record.followUps.benefits ? ['benefits'] : [])
    ].every(
      side =>
        accounts[
          side === 'benefits'
            ? 'newham'
            : side === 'outgoing'
              ? record.fromCouncil
              : record.toCouncil
        ].cases.filter(item => item.id === `move:${record.id}:${side}`)
          .length === 1
    )
  );
}
export function createMovingRecord(
  {id, fromCouncil, toCouncil, details = {}},
  profile = {}
) {
  const blank = Object.fromEntries(
    [...Object.keys(MOVING_DETAIL_LIMITS), ...MOVING_DATE_FIELDS].map(key => [
      key,
      ''
    ])
  );
  const record = {
    version: 1,
    id,
    fromCouncil,
    toCouncil,
    revision: 1,
    details: {
      ...blank,
      tenure: ['tenant', 'owner', 'individual'].includes(profile.tenure)
        ? profile.tenure
        : 'unknown',
      ...details
    },
    reviewed: false,
    legs: {
      outgoing: {checkDate: '', entries: []},
      incoming: {checkDate: '', entries: []}
    },
    followUps: {
      finalBillReceived: false,
      firstBillReceived: false,
      emailBilling: 'not-requested',
      refundReview: 'not-checked',
      notes: ''
    }
  };
  if (!isValidMovingRecord(record))
    throw new Error(
      'Check the move details. Only Newham and Southwark are supported.'
    );
  return record;
}
export function updateMovingDetails(record, details) {
  const next = structuredClone(record);
  if (!movingSame(record.details, details)) {
    next.details = structuredClone(details);
    next.revision++;
    next.reviewed = false;
  }
  if (!isValidMovingTransition(record, next))
    throw new Error(
      'Check the move details and date formats. Existing reports have not been changed.'
    );
  return next;
}
export function reviewMovingDetails(record) {
  if (
    !record.details.oldAddress.trim() ||
    !record.details.newAddress.trim() ||
    !movingDate(record.details.moveOutDate) ||
    !movingDate(record.details.moveInDate)
  )
    throw new Error(
      'Add both addresses and the move-out and move-in dates before confirming this review. Leave unknown tenancy or ownership dates blank; check them with\
 your documents.'
    );
  const next = structuredClone(record);
  next.reviewed = true;
  return next;
}
export function enableMovingBenefits(record) {
  if (![record.fromCouncil, record.toCouncil].includes('newham'))
    throw new Error('This separate Benefits tracker is for a Newham move.');
  const next = structuredClone(record);
  next.followUps.benefits ??= {checkDate: '', entries: []};
  if (!isValidMovingTransition(record, next))
    throw new Error('The moving plan needs checking.');
  return next;
}
export function recordMovingOutcome(record, side, input, now = movingToday()) {
  if (
    !['outgoing', 'incoming', 'benefits'].includes(side) ||
    (side === 'benefits' && !record.followUps.benefits)
  )
    throw new Error('Choose the council side.');
  const next = structuredClone(record),
    last = movingReportTracks(record)[side].entries.at(-1),
    ack = input.kind === 'acknowledged';
  if (!ack && !record.reviewed)
    throw new Error(
      'Review the current move details before recording a report.'
    );
  if (ack && !last)
    throw new Error(
      'Record your report first. An acknowledgement must refer to that report.'
    );
  const entry = {
    id: input.id,
    kind: input.kind,
    recordedOn: input.recordedOn,
    reference: input.reference || '',
    note: input.note || '',
    detailsRevision: ack ? last.detailsRevision : record.revision,
    details: structuredClone(ack ? last.details : record.details)
  };
  movingReportTracks(next)[side].entries.push(entry);
  if (!isValidMovingTransition(record, next, now))
    throw new Error(
      'Check the report date, reference and notes. For an acknowledgement, record a reference or what the council confirmed. If details changed, record a\
 correction report. Each side keeps up to ten immutable entries.'
    );
  return next;
}
export function movingReportedDetailsSame(a, b, record, side) {
  const normalise = details => {
    const value = {...details};
    for (const key of MOVING_REFERENCE_FIELDS) value[key] = value[key] || '';
    if (
      record.fromCouncil !== record.toCouncil &&
      ['outgoing', 'incoming'].includes(side)
    )
      delete value[
        side === 'outgoing' ? 'newAccountReference' : 'oldAccountReference'
      ];
    return value;
  };
  return movingSame(normalise(a), normalise(b));
}
export function movingLegState(record, side, config, now = movingToday()) {
  const councilId = side === 'outgoing' ? record.fromCouncil : record.toCouncil,
    date = record.details[side === 'outgoing' ? 'moveOutDate' : 'moveInDate'],
    last = movingReportTracks(record)[side].entries.at(-1),
    rules = config[councilId]?.verifiedRules || {},
    available =
      date && Number.isInteger(rules.moveEarliestDaysBefore)
        ? movingAddDays(date, -rules.moveEarliestDaysBefore)
        : '',
    deadline =
      date && Number.isInteger(rules.moveReportWithinDays)
        ? movingAddDays(date, rules.moveReportWithinDays)
        : '';
  return {
    councilId,
    date,
    last,
    correctionRequired: Boolean(
      last &&
      !movingReportedDetailsSame(last.details, record.details, record, side)
    ),
    available,
    deadline,
    waiting: Boolean(available && now < available),
    overdue: Boolean(deadline && now > deadline),
    acknowledged: last?.kind === 'acknowledged',
    reported: Boolean(last)
  };
}
export function movingCaseUpdates(
  record,
  accounts,
  config,
  now = movingToday()
) {
  if (!isValidMovingRecord(record, now))
    throw new Error('The linked move is invalid.');
  const updates = [];
  const put = (
    suffix,
    side,
    title,
    status,
    description,
    due = '',
    dateKind = 'unknown'
  ) => {
    const councilId =
        side === 'benefits'
          ? 'newham'
          : side === 'outgoing'
            ? record.fromCouncil
            : record.toCouncil,
      id = `move:${record.id}:${suffix}`,
      existing = accounts[councilId].cases.find(item => item.id === id),
      start = '[Councilo linked move]\n',
      end = '\n[/Councilo linked move]',
      generated = `${start}Linked move: ${record.id}\n${description}\nOpen the linked moving plan for reviewed details and independent council outcomes.\
 Nothing is sent to either council by saving this task.${end}`;
    let notes = generated;
    if (existing?.notes) {
      const a = existing.notes.indexOf(start),
        b = a < 0 ? -1 : existing.notes.indexOf(end, a);
      notes =
        a >= 0 && b >= 0
          ? existing.notes.slice(0, a) +
            generated +
            existing.notes.slice(b + end.length)
          : existing.notes + '\n\n' + generated;
    }
    if (notes.length > 4000)
      throw new Error(
        'A linked case has no room for its updated checklist. Keep a copy and shorten its notes before saving; nothing has been truncated.'
      );
    if (
      status === 'Done' &&
      existing?.status === 'Needs you' &&
      (existing.correspondence?.nextAction?.trim() ||
        existing.correspondence?.checkDate)
    )
      status = 'Needs you';
    const item = {
      ...existing,
      id,
      type: 'move',
      title,
      status,
      notes,
      due,
      dateKind,
      checkDate: dateKind === 'check' ? due : '',
      urgent: existing?.urgent || false,
      logs: existing?.logs || []
    };
    updates.push({councilId, case: item});
  };
  for (const side of ['outgoing', 'incoming']) {
    const leg = movingLegState(record, side, config, now),
      name = config[leg.councilId]?.name || leg.councilId,
      ownCheck = record.legs[side].checkDate,
      due = ownCheck || (!leg.reported && leg.waiting ? leg.available : ''),
      status = leg.correctionRequired
        ? 'Needs you'
        : leg.acknowledged
          ? 'Done'
          : leg.reported
            ? 'Awaiting council'
            : record.reviewed
              ? 'Needs you'
              : 'Draft';
    put(
      side,
      side,
      `${side === 'outgoing' ? 'Moving out of' : 'Moving into'} ${name}`,
      status,
      `${leg.correctionRequired ? 'Correction needed: current details differ from your recorded report.' : leg.acknowledged ? 'You recorded a council\
 acknowledgement. Liability has not been inferred.' : leg.reported ? 'You recorded that you reported this move; council acknowledgement is still\
 needed.' : record.reviewed ? 'Details reviewed; report through the official council route when available.' : 'Complete and review the shared move\
 details.'}${leg.deadline ? ` Published reporting window ends ${leg.deadline}; check the current council page.` : ''}`,
      due,
      due ? 'check' : 'unknown'
    );
    const correctionId = `move:${record.id}:correction-${side}`;
    if (
      leg.correctionRequired ||
      accounts[leg.councilId].cases.some(item => item.id === correctionId)
    )
      put(
        `correction-${side}`,
        side,
        `Correct the move details with ${name}`,
        leg.correctionRequired ? 'Needs you' : 'Done',
        leg.correctionRequired
          ? 'The original reported answers remain in the move history. Review the changes and contact this council; only record a correction after doing so.'
          : 'Current details match the latest report you recorded. Check its council acknowledgement separately.'
      );
  }
  put(
    'final-bill',
    'outgoing',
    'Check the final bill from the old council',
    record.followUps.finalBillReceived ? 'Done' : 'Needs you',
    'Only mark received after you actually receive and review the final bill. Moving out does not prove your liability ended.'
  );
  put(
    'first-bill',
    'incoming',
    'Check the first bill from the new council',
    record.followUps.firstBillReceived ? 'Done' : 'Needs you',
    'Check the address, dates and account reference on the first bill. A moving report is not a bill or automatic account transfer.'
  );
  put(
    'refund-review',
    'outgoing',
    'Check whether the old council owes a refund',
    record.followUps.refundReview === 'not-needed' ? 'Done' : 'Needs you',
    'Use a separately reviewed final bill or council account to identify any credit. No refund or credit is assumed from this move; do not make a duplicate\
 request.'
  );
  put(
    'ebilling',
    'incoming',
    'Review email billing for the new council',
    record.followUps.emailBilling === 'confirmed'
      ? 'Done'
      : record.followUps.emailBilling === 'requested'
        ? 'Awaiting council'
        : 'Needs you',
    'Record your own request/confirmation separately. Keep checking your post for important notices.'
  );
  if (record.followUps.benefits) {
    const follow = record.followUps.benefits,
      last = follow.entries.at(-1),
      changed =
        last &&
        !movingReportedDetailsSame(
          last.details,
          record.details,
          record,
          'benefits'
        ),
      ack = last?.kind === 'acknowledged';
    put(
      'benefits',
      'benefits',
      'Report the move separately to Newham Benefits',
      changed
        ? 'Needs you'
        : ack
          ? 'Done'
          : last
            ? 'Awaiting council'
            : 'Needs you',
      changed
        ? 'Current moving answers differ from the Benefits report. Check whether a correction is needed; original history is retained.'
        : ack
          ? 'You recorded Benefits acknowledgement of your separate report. This completes only acknowledgement tracking, not a benefit award, payment,\
 liability decision or Council Tax account closure.'
          : last
            ? 'You recorded a separate Benefits report; acknowledgement is not recorded. Council Tax confirmation does not complete this task.'
            : 'If you receive Housing Benefit or CTR, check Newham Benefits reporting separately. No report is sent by saving or opening guidance.',
      follow.checkDate,
      follow.checkDate ? 'check' : 'unknown'
    );
  }
  return updates;
}
