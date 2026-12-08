import {
  isValidMovingRecord,
  movingLegState,
  movingToday
} from './moving-model.js';

const manualLabels = {
  newAccountReference:
    'New-address account reference — enter only for the new property',
  forwardingAddress: 'Forwarding address',
  phone: 'Telephone — choose the correct telephone field yourself',
  tenure: 'Housing arrangement — confirm which address the question concerns',
  otherAdults: 'Other adults / joint tenants',
  landlordName: 'Landlord name',
  landlordAddress: 'Landlord address',
  moveOutDate: 'Actual move-out date',
  moveInDate: 'Actual move-in date',
  oldTenancyEndDate: 'Old tenancy end date',
  newTenancyStartDate: 'New tenancy start date',
  oldOwnershipEndDate: 'Old ownership / sale end date',
  newOwnershipStartDate: 'New ownership / purchase start date'
};
export function movingHelperSeed(record, side, workspaceRevision) {
  if (
    !isValidMovingRecord(record) ||
    !record.reviewed ||
    !['outgoing', 'incoming'].includes(side)
  )
    throw new Error(
      'Save and review the current moving answers before using them with the helper.'
    );
  if (
    typeof workspaceRevision !== 'string' ||
    !/^[A-Za-z0-9._:-]{1,128}$/.test(workspaceRevision)
  )
    throw new Error(
      'Save this plan in your encrypted workspace before using the linked helper. Tab-only preparation has not been saved; saving remains optional.'
    );
  const within = record.fromCouncil === record.toCouncil,
    d = record.details,
    council = side === 'outgoing' ? record.fromCouncil : record.toCouncil;
  const facts = {};
  const accountReference =
    side === 'outgoing' || within
      ? d.oldAccountReference
      : d.newAccountReference;
  if (accountReference) facts.accountReference = accountReference;
  for (const key of [
    'fullName',
    'email',
    'oldAddress',
    'oldPostcode',
    'newAddress',
    'newPostcode'
  ])
    if (d[key]) facts[key] = d[key];
  // A within-borough form may ask for both dates; never collapse different dates into one.
  if (!within || d.moveInDate === d.moveOutDate)
    facts.moveDate = side === 'outgoing' ? d.moveOutDate : d.moveInDate;
  if (side === 'outgoing' || within) {
    if (d.oldTenancyEndDate) facts.tenancyEndDate = d.oldTenancyEndDate;
  }
  const mapped = new Set(facts.tenancyEndDate ? ['oldTenancyEndDate'] : []);
  if (!within && side === 'incoming' && facts.accountReference)
    mapped.add('newAccountReference');
  if (facts.moveDate) {
    if (within) {
      mapped.add('moveOutDate');
      mapped.add('moveInDate');
    } else mapped.add(side === 'outgoing' ? 'moveOutDate' : 'moveInDate');
  }
  const manual = Object.entries(manualLabels)
    .filter(([key]) => !mapped.has(key) && d[key] && d[key] !== 'unknown')
    .map(([key, label]) => ({key, label, value: d[key]}));
  return {
    task: 'moving',
    direction: within ? 'within' : side === 'outgoing' ? 'out' : 'in',
    facts,
    manual,
    timingDate: within
      ? [d.moveInDate, d.moveOutDate].sort().at(-1)
      : side === 'outgoing'
        ? d.moveOutDate
        : d.moveInDate,
    moveContext: {
      moveId: record.id,
      revision: record.revision,
      side,
      council,
      workspaceRevision
    }
  };
}
export function movingHelperCurrent(record, original, moveContext) {
  return Boolean(
    record &&
    record.reviewed &&
    record.id === moveContext?.moveId &&
    record.revision === moveContext.revision &&
    JSON.stringify(record) === JSON.stringify(original)
  );
}

// Combined forms may wait for a later arrival; that must not hide an earlier departure duty.
export function movingHelperTiming(record, side, rules, now = movingToday()) {
  if (
    !isValidMovingRecord(record, now) ||
    !['outgoing', 'incoming'].includes(side)
  )
    throw new Error(
      'Check the saved moving dates before preparing the helper.'
    );
  const within = record.fromCouncil === record.toCouncil,
    config = Object.fromEntries(
      [record.fromCouncil, record.toCouncil].map(id => [
        id,
        {verifiedRules: rules}
      ])
    );
  const outgoing = movingLegState(record, 'outgoing', config, now),
    incoming = movingLegState(record, 'incoming', config, now),
    selected = side === 'outgoing' ? outgoing : incoming;
  const gate = within
      ? outgoing.date > incoming.date
        ? outgoing
        : incoming
      : selected,
    deadlines = (within ? [outgoing, incoming] : [selected])
      .map(leg => leg.deadline)
      .filter(Boolean)
      .sort();
  const oldStep =
    within &&
    outgoing.date &&
    incoming.date &&
    outgoing.date < incoming.date &&
    incoming.waiting &&
    (!outgoing.reported || outgoing.correctionRequired)
      ? outgoing
      : null;
  return {
    available: gate.available || null,
    deadline: deadlines[0] || null,
    wait: gate.waiting,
    overdue: (within ? [outgoing, incoming] : [selected]).some(
      leg => leg.overdue
    ),
    within,
    outgoing: within ? outgoing : null,
    incoming: within ? incoming : null,
    oldStep
  };
}
