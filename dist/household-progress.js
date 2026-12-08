// Resident-recorded progress only. No council submission, eligibility or legal deadline calculation.
export const HOUSEHOLD_PROGRESS_KINDS = {
  'ctr-review': 'CTR reconsideration and appeal',
  'discount-maintenance': 'Discount maintenance'
};
export const HOUSEHOLD_PROGRESS_ACTIONS = {
  'course-recheck': 'Recheck after a student course ends',
  'household-change': 'Report other adults joining or leaving while I stay',
  reconsideration: 'Ask the council to reconsider a CTR decision',
  new: 'Prepare a new discount application',
  review: 'Respond to a discount review',
  cancel: 'Ask to cancel an existing discount',
  renew: 'Renew an existing discount',
  'missing-award': 'Check an award missing from the bill'
};
export const HOUSEHOLD_PROGRESS_DISCOUNTS = {
  unknown: 'Not sure / another route',
  single: 'Single person',
  student: 'Student discount or exemption',
  foster: 'Foster carer',
  'care-leaver': 'Care leaver',
  bereavement: 'Bereavement or estate',
  'disabled-band': 'Disabled band reduction',
  other: 'Other discount or exemption'
};
export const HOUSEHOLD_PROGRESS_EVENTS = {
  decision: 'I received the original CTR decision',
  'review-request': 'I sent the council a CTR review request',
  'council-reply': 'I received the council’s reply to that review',
  'no-reply': 'I checked and still have no reply to that review',
  'tribunal-submitted': 'I submitted an appeal myself',
  'tribunal-reply': 'I received tribunal correspondence',
  report: 'I sent the discount application or report',
  acknowledgement: 'I received acknowledgement of that report',
  'council-decision': 'I received a discount decision',
  'bill-checked': 'I checked the actual revised bill',
  completed: 'I confirm this follow-up is complete',
  reopened: 'I reopened this follow-up'
};
const hpObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const hpKeys = (v, keys) =>
  hpObject(v) &&
  Object.keys(v).length === keys.length &&
  keys.every(k => Object.hasOwn(v, k));
const hpText = (v, max) =>
  typeof v === 'string' &&
  v.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
const hpDate = v =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  v >= '2000-01-01' &&
  v <= '2100-12-31' &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const hpOptionalDate = v => v === '' || hpDate(v);
const hpUUID = v =>
  typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    v
  );
const hpSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hpToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
const hpHeader = [
  'version',
  'councilId',
  'kind',
  'action',
  'discountKind',
  'awardStatus',
  'decisionDate',
  'decisionReference',
  'noticeDeadline',
  'changeDate',
  'householdStaying',
  'notes'
];
const hpEventKeys = ['id', 'kind', 'date', 'reference', 'note', 'relatedId'];
const hpAllowed = kind =>
  kind === 'ctr-review'
    ? [
        'decision',
        'review-request',
        'council-reply',
        'no-reply',
        'tribunal-submitted',
        'tribunal-reply',
        'bill-checked',
        'completed',
        'reopened'
      ]
    : [
        'report',
        'acknowledgement',
        'council-decision',
        'bill-checked',
        'completed',
        'reopened'
      ];
export function freshHouseholdProgress(councilId, kind = 'ctr-review') {
  if (
    !['newham', 'southwark'].includes(councilId) ||
    typeof kind !== 'string' ||
    !Object.hasOwn(HOUSEHOLD_PROGRESS_KINDS, kind)
  )
    throw new Error('Choose a supported council and progress record.');
  return {
    version: 1,
    councilId,
    kind,
    action: kind === 'ctr-review' ? 'reconsideration' : 'review',
    discountKind: 'unknown',
    awardStatus: 'unknown',
    decisionDate: '',
    decisionReference: '',
    noticeDeadline: '',
    changeDate: '',
    householdStaying: false,
    checkDate: '',
    notes: '',
    events: []
  };
}
export function isValidHouseholdProgress(value) {
  if (
    !hpKeys(value, [
      ...hpHeader,
      'checkDate',
      'events',
      ...(Object.hasOwn(value || {}, 'courseEndDate') ? ['courseEndDate'] : [])
    ]) ||
    value.version !== 1 ||
    !['newham', 'southwark'].includes(value.councilId) ||
    typeof value.kind !== 'string' ||
    !Object.hasOwn(HOUSEHOLD_PROGRESS_KINDS, value.kind) ||
    typeof value.action !== 'string' ||
    !Object.hasOwn(HOUSEHOLD_PROGRESS_ACTIONS, value.action) ||
    typeof value.discountKind !== 'string' ||
    !Object.hasOwn(HOUSEHOLD_PROGRESS_DISCOUNTS, value.discountKind) ||
    !['unknown', 'not-on-bill', 'on-bill'].includes(value.awardStatus) ||
    !hpOptionalDate(value.decisionDate) ||
    !hpOptionalDate(value.noticeDeadline) ||
    !hpOptionalDate(value.changeDate) ||
    typeof value.householdStaying !== 'boolean' ||
    !hpOptionalDate(value.checkDate) ||
    !hpText(value.decisionReference, 80) ||
    !hpText(value.notes, 500) ||
    !Array.isArray(value.events) ||
    value.events.length > 50
  )
    return false;
  if (
    value.kind === 'ctr-review' &&
    (value.action !== 'reconsideration' ||
      value.discountKind !== 'unknown' ||
      value.awardStatus !== 'unknown' ||
      value.changeDate !== '' ||
      value.householdStaying)
  )
    return false;
  if (
    value.kind === 'discount-maintenance' &&
    (value.action === 'reconsideration' ||
      (value.action === 'cancel' &&
        (value.awardStatus !== 'on-bill' || value.discountKind === 'unknown')))
  )
    return false;
  if (
    Object.hasOwn(value, 'courseEndDate') &&
    (!hpOptionalDate(value.courseEndDate) ||
      value.kind !== 'discount-maintenance' ||
      value.discountKind !== 'student')
  )
    return false;
  if (
    value.action === 'course-recheck' &&
    (value.kind !== 'discount-maintenance' || value.discountKind !== 'student')
  )
    return false;
  const prior = new Map();
  let completed = false;
  for (const event of value.events) {
    if (
      (completed && event.kind !== 'reopened') ||
      !hpKeys(event, hpEventKeys) ||
      !hpUUID(event.id) ||
      prior.has(event.id) ||
      typeof event.kind !== 'string' ||
      !hpAllowed(value.kind).includes(event.kind) ||
      !hpDate(event.date) ||
      !hpText(event.reference, 80) ||
      !hpText(event.note, 500) ||
      !(event.relatedId === '' || hpUUID(event.relatedId))
    )
      return false;
    const related = prior.get(event.relatedId);
    const expected = {
      'council-reply': 'review-request',
      'no-reply': 'review-request',
      'tribunal-reply': 'tribunal-submitted',
      acknowledgement: 'report',
      completed: 'bill-checked',
      reopened: 'completed'
    }[event.kind];
    if (
      expected &&
      (!related || related.kind !== expected || event.date < related.date)
    )
      return false;
    if (!expected && event.relatedId !== '') return false;
    if (
      event.kind === 'no-reply' &&
      [...prior.values()].some(
        p => p.kind === 'council-reply' && p.relatedId === event.relatedId
      )
    )
      return false;
    if (
      event.kind === 'tribunal-submitted' &&
      ![...prior.values()].some(p => p.kind === 'review-request')
    )
      return false;
    if (['completed', 'reopened'].includes(event.kind) && !event.note.trim())
      return false;
    if (
      event.kind === 'reopened' &&
      (!completed || related !== [...prior.values()].at(-1))
    )
      return false;
    if (event.kind === 'completed') {
      const history = [...prior.values()];
      if (
        history.findLastIndex(item => item.kind === 'reopened') >
        history.indexOf(related)
      )
        return false;
    }
    completed = event.kind === 'completed';
    prior.set(event.id, event);
  }
  return !completed || value.checkDate === '';
}
export function validHouseholdProgressUpdate(previous, next) {
  if (previous === undefined && next === undefined) return true;
  if (next === undefined)
    return Boolean(
      previous &&
      isValidHouseholdProgress(previous) &&
      previous.events.length === 0
    );
  if (!isValidHouseholdProgress(next)) return false;
  if (previous === undefined || previous === null) return true;
  if (
    !isValidHouseholdProgress(previous) ||
    previous.councilId !== next.councilId ||
    previous.kind !== next.kind ||
    next.events.length < previous.events.length ||
    previous.events.some((event, index) => !hpSame(event, next.events[index]))
  )
    return false;
  if (
    previous.events.length &&
    [...hpHeader, 'courseEndDate'].some(
      key => !hpSame(previous[key], next[key])
    )
  )
    return false;
  return true;
}
export function updateHouseholdProgress(previous, changes) {
  if (
    !hpObject(changes) ||
    Object.keys(changes).some(
      key =>
        ![
          'action',
          'discountKind',
          'awardStatus',
          'decisionDate',
          'decisionReference',
          'noticeDeadline',
          'changeDate',
          'householdStaying',
          'checkDate',
          'notes',
          'courseEndDate'
        ].includes(key)
    )
  )
    throw new Error('Unexpected progress fields.');
  const next = {...structuredClone(previous), ...changes};
  if (!validHouseholdProgressUpdate(previous, next))
    throw new Error(
      'Check these details. After an actual event is recorded, its context stays unchanged; prepare a separate case for a correction.'
    );
  return next;
}
export function appendHouseholdProgressEvent(previous, input, now = hpToday()) {
  if (
    !hpDate(now) ||
    !hpObject(input) ||
    !hpDate(input.date) ||
    input.date > now
  )
    throw new Error('Record the actual event date, not a future date.');
  const next = {
    ...structuredClone(previous),
    events: [...previous.events, structuredClone(input)]
  };
  if (!validHouseholdProgressUpdate(previous, next))
    throw new Error(
      'Check the event and its related request. A reply or no-reply check needs the actual council review request; completion needs an actual bill check and no\
 outstanding personal check date.'
    );
  return next;
}
export function householdProgressCanComplete(value) {
  return (
    isValidHouseholdProgress(value) && value.events.at(-1)?.kind === 'completed'
  );
}
export function householdProgressStage(value) {
  if (!isValidHouseholdProgress(value))
    throw new Error('Invalid progress record.');
  const last = value.events.at(-1);
  if (!last) return 'Prepared only — no council action recorded';
  return HOUSEHOLD_PROGRESS_EVENTS[last.kind];
}
export function householdProgressCase(
  value,
  existing,
  id,
  {guidance = null, reopen = false} = {}
) {
  if (
    !isValidHouseholdProgress(value) ||
    !hpText(id, 100) ||
    !id.trim() ||
    typeof reopen !== 'boolean' ||
    (existing &&
      (existing.type !== 'household-progress' ||
        existing.id !== id ||
        !validHouseholdProgressUpdate(existing.householdProgress, value)))
  )
    throw new Error(
      'The saved progress record changed or contains invalid details.'
    );
  if (existing?.status === 'Done' && value.checkDate && !reopen)
    throw new Error('Reopen this case before adding a follow-up check date.');
  const appended = value.events.slice(
      existing?.householdProgress?.events.length || 0
    ),
    done = householdProgressCanComplete(value),
    last = value.events.at(-1),
    waiting = [
      'review-request',
      'report',
      'tribunal-submitted',
      'acknowledgement'
    ].includes(last?.kind);
  const activeReply =
    existing?.status === 'Needs you' &&
    Boolean(
      existing.correspondence?.nextAction || existing.correspondence?.checkDate
    );
  const status =
    done && !activeReply
      ? 'Done'
      : reopen || activeReply
        ? 'Needs you'
        : waiting
          ? 'Awaiting council'
          : 'Needs you';
  const notes = [
    `${HOUSEHOLD_PROGRESS_KINDS[value.kind]} — resident-recorded progress only.`,
    HOUSEHOLD_PROGRESS_ACTIONS[value.action],
    value.kind === 'discount-maintenance'
      ? `Discount route: ${HOUSEHOLD_PROGRESS_DISCOUNTS[value.discountKind]}. Existing bill position: ${value.awardStatus}.`
      : 'CTR review is separate from Housing Benefit and service complaints.',
    `Original decision date: ${value.decisionDate || 'Unknown — confirm from the decision'}. Reference: ${value.decisionReference || 'Not recorded'}.`,
    `Actual/planned household change date: ${value.changeDate || 'Unknown'}. Staying at the address: ${value.householdStaying ? 'Confirmed by resident' : 'Not\
 confirmed'}.`,
    `Exact deadline copied from a notice: ${value.noticeDeadline || 'Not recorded — no deadline calculated'}.`,
    `Personal check date: ${value.checkDate || 'Not set'}.`,
    ...(Object.hasOwn(value, 'courseEndDate')
      ? [
          `Student course end date recorded by resident: ${value.courseEndDate || 'Unknown'}. Recheck the current council guidance and bill; this date does not\
 decide liability or prove a report was sent.`
        ]
      : []),
    value.notes,
    'No report, appeal or payment has been sent by Councilo. Requests and acknowledgements do not confirm an award, extension or recovery hold.',
    ...(guidance
      ? [
          `Guidance: ${guidance.url} (checked ${guidance.checked}; review due ${guidance.reviewAfter}).`
        ]
      : [])
  ].join('\n');
  const logs = [
    ...(existing?.logs || []),
    ...appended.map(event => ({
      date: event.date,
      text: `${HOUSEHOLD_PROGRESS_EVENTS[event.kind]}\nReference: ${event.reference || 'Not recorded'}\n${event.note}`
    }))
  ];
  if (logs.length > 200)
    throw new Error(
      'This case has reached its history limit. Keep its export and start a separate follow-up.'
    );
  return {
    ...existing,
    id,
    type: 'household-progress',
    title: `${value.kind === 'ctr-review' ? 'CTR review progress' : HOUSEHOLD_PROGRESS_ACTIONS[value.action]} —\
 ${value.councilId === 'newham' ? 'Newham' : 'Southwark'}`,
    status,
    due: value.noticeDeadline || value.checkDate,
    urgent: Boolean(value.noticeDeadline),
    notes,
    logs,
    deadline: value.noticeDeadline,
    checkDate: value.checkDate,
    dateKind: value.noticeDeadline
      ? 'notice'
      : value.checkDate
        ? 'check'
        : 'unknown',
    householdProgress: structuredClone(value)
  };
}

export function householdReportingReadiness(value, guide, asOf = hpToday()) {
  if (value?.action !== 'household-change')
    return {
      state: 'not-applicable',
      canOpenForm: false,
      message: 'This is not a household-change report.'
    };
  if (!value.householdStaying)
    return {
      state: 'confirm-residence',
      canOpenForm: false,
      message:
        'Confirm that you are staying at the property. Your own move, a death or a landlord change uses a different council route.'
    };
  if (!hpDate(value.changeDate))
    return {
      state: 'unknown-date',
      canOpenForm: false,
      message:
        'Confirm the household change date before checking when the form can be used. No deadline has been calculated.'
    };
  if (!guide)
    return {
      state: 'manual',
      canOpenForm: false,
      message:
        'Check the household reporting process with the council. No reporting window has been assumed.'
    };
  if (
    !hpDate(asOf) ||
    !hpDate(guide.checked) ||
    !hpDate(guide.reviewAfter) ||
    guide.checked > asOf ||
    asOf >= guide.reviewAfter ||
    !Number.isInteger(guide.earliestDaysBefore) ||
    guide.earliestDaysBefore < 0 ||
    guide.earliestDaysBefore > 90
  )
    return {
      state: 'needs-review',
      canOpenForm: false,
      message:
        'The household reporting guidance needs a source review. Check current council instructions before using the form.'
    };
  const days = (Date.parse(value.changeDate) - Date.parse(asOf)) / 86400000;
  if (days > guide.earliestDaysBefore)
    return {
      state: 'too-early',
      canOpenForm: false,
      message: `This household change is more than ${guide.earliestDaysBefore} days ahead. Save your preparation and return nearer the time; this is not the\
 moving-home reporting window.`
    };
  return {
    state: 'ready',
    canOpenForm: true,
    message:
      'The recorded household change is within the council’s public form window or has already happened. Check the official instructions and any actual notice;\
 Councilo has not reported it or calculated a deadline.'
  };
}

// A personal recheck suggestion only; never a calculated reporting or liability date.
export function studentCourseRecheckDate(courseEndDate, asOf = hpToday()) {
  if (!hpOptionalDate(courseEndDate) || !hpDate(asOf))
    throw new Error('Enter a valid course end date or leave it unknown.');
  return courseEndDate ? (courseEndDate < asOf ? asOf : courseEndDate) : '';
}
