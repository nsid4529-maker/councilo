import {isValidMovingRecord} from './moving-model.js';

// Resident-recorded registration history; no council submission or delivery-time calculation.
export const REGISTRATION_EVENTS = {
  registered: 'I registered with Council Tax',
  'post-checked': 'I checked my post / online bill messages',
  chased: 'I sent a chase myself',
  reply: 'I received a council reply',
  'reference-received': 'I received my council tax account reference'
};
const rpKeys = (v, keys) =>
  v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const rpText = (v, max) =>
  typeof v === 'string' &&
  v.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
const rpDay = (v) =>
  typeof v === 'string' &&
  /^20\d{2}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const rpOptionalDay = (v) => v === '' || rpDay(v);
const rpUUID = (v) =>
  typeof v === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    v
  );
const rpSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rpToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
const rpFacts = (value) => ({
  address: value.address,
  postcode: value.postcode,
  moveDate: value.moveDate,
  draft: value.draft
});
const rpValidFacts = (v) =>
  rpKeys(v, ['address', 'postcode', 'moveDate', 'draft']) &&
  rpText(v.address, 300) &&
  rpText(v.postcode, 12) &&
  !/[\r\n\t]/.test(v.postcode) &&
  rpOptionalDay(v.moveDate) &&
  rpText(v.draft, 5000);
export function freshRegistrationProgress(councilId) {
  if (!['newham', 'southwark'].includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    address: '',
    postcode: '',
    moveDate: '',
    checkDate: '',
    draft: '',
    events: []
  };
}
export function isValidRegistrationProgress(value) {
  if (
    !rpKeys(value, [
      'version',
      'councilId',
      'address',
      'postcode',
      'moveDate',
      'checkDate',
      'draft',
      'events'
    ]) ||
    value.version !== 1 ||
    !['newham', 'southwark'].includes(value.councilId) ||
    !rpValidFacts(rpFacts(value)) ||
    !rpOptionalDay(value.checkDate) ||
    !Array.isArray(value.events) ||
    value.events.length > 30
  )
    return false;
  const ids = new Set();
  for (const event of value.events) {
    if (
      !rpKeys(event, [
        'id',
        'kind',
        'date',
        'reference',
        'note',
        'snapshot'
      ]) ||
      !rpUUID(event.id) ||
      ids.has(event.id) ||
      typeof event.kind !== 'string' ||
      !Object.hasOwn(REGISTRATION_EVENTS, event.kind) ||
      !rpDay(event.date) ||
      !rpText(event.reference, 80) ||
      /[\r\n\t]/.test(event.reference) ||
      !rpText(event.note, 1000) ||
      !rpValidFacts(event.snapshot)
    )
      return false;
    if (
      (['registered', 'chased', 'reference-received'].includes(event.kind) &&
        !event.snapshot.address.trim()) ||
      (event.kind === 'chased' && !event.snapshot.draft.trim()) ||
      (event.kind === 'reply' &&
        !event.reference.trim() &&
        !event.note.trim()) ||
      (event.kind === 'reference-received' &&
        (!event.reference.trim() || event.reference.length > 30))
    )
      return false;
    ids.add(event.id);
  }
  return true;
}
export function validRegistrationProgressUpdate(previous, next) {
  if (previous === undefined && next === undefined) return true;
  if (next === undefined || next === null)
    return Boolean(
      previous &&
      isValidRegistrationProgress(previous) &&
      !previous.events.length
    );
  if (!isValidRegistrationProgress(next)) return false;
  if (previous === undefined || previous === null) return true;
  return (
    isValidRegistrationProgress(previous) &&
    previous.councilId === next.councilId &&
    next.events.length >= previous.events.length &&
    next.events.length <= previous.events.length + 1 &&
    previous.events.every((event, index) =>
      rpSame(event, next.events[index])
    ) &&
    (next.events.length === previous.events.length ||
      rpSame(next.events.at(-1).snapshot, rpFacts(next)))
  );
}
export function updateRegistrationProgress(previous, changes) {
  if (
    !isValidRegistrationProgress(previous) ||
    !changes ||
    typeof changes !== 'object' ||
    Array.isArray(changes) ||
    Object.keys(changes).some(
      (key) =>
        !['address', 'postcode', 'moveDate', 'checkDate', 'draft'].includes(
          key
        )
    )
  )
    throw new Error('Check the registration details.');
  const next = {...structuredClone(previous), ...changes};
  if (!validRegistrationProgressUpdate(previous, next))
    throw new Error(
      'Keep the original registration history and check these dates and details.'
    );
  return next;
}
export function appendRegistrationEvent(previous, input, now = rpToday()) {
  if (
    !rpKeys(input, ['id', 'kind', 'date', 'reference', 'note']) ||
    !rpDay(now) ||
    !rpDay(input.date) ||
    input.date > now
  )
    throw new Error(
      'Use the date this actually happened, no later than today.'
    );
  const next = structuredClone(previous);
  next.events.push({...structuredClone(input), snapshot: rpFacts(previous)});
  if (!validRegistrationProgressUpdate(previous, next))
    throw new Error(
      'Check the event. Registration, a chase and a received account reference need the property address; a chase needs your reviewed text. A reply needs a\
 reference or note. The account reference must be explicitly received, not inferred from a reply.'
    );
  return next;
}
export function registrationMovingSource(record, councilId, now = rpToday()) {
  if (!isValidMovingRecord(record, now) || record.toCouncil !== councilId)
    return null;
  const entries = record.legs.incoming.entries,
    report = entries.filter((entry) => entry.kind !== 'acknowledged').at(-1);
  if (!report) return null;
  const acknowledgement = entries.slice(entries.indexOf(report) + 1).at(-1);
  return {
    id: record.id,
    reportDate: report.recordedOn,
    reportReference: report.reference,
    acknowledgementDate: acknowledgement?.recordedOn || '',
    acknowledgementReference: acknowledgement?.reference || '',
    acknowledgementNote: acknowledgement?.note || '',
    address: report.details.newAddress,
    postcode: report.details.newPostcode,
    moveDate: report.details.moveInDate,
    changed: ['newAddress', 'newPostcode', 'moveInDate'].some(
      (key) => record.details[key] !== report.details[key]
    ),
    firstBillReceived: record.followUps.firstBillReceived
  };
}
export function registrationChaseDraft(
  value,
  {movingRecord = null, now = rpToday()} = {}
) {
  if (!isValidRegistrationProgress(value))
    throw new Error('Check the saved registration details.');
  if (!rpDay(now)) throw new Error('Check the draft preparation date.');
  const move =
    movingRecord &&
    registrationMovingSource(movingRecord, value.councilId, now);
  if (movingRecord && !move)
    throw new Error('Choose a recorded incoming move for this council.');
  if (move?.firstBillReceived)
    throw new Error(
      'This moving plan records the first bill as received. Review that record before preparing a missing-bill chase.'
    );
  const council = value.councilId === 'newham' ? 'Newham' : 'Southwark',
    last = value.events.filter((e) => e.kind === 'registered').at(-1),
    post = value.events.filter((e) => e.kind === 'post-checked').at(-1);
  return [
    `Subject: Council Tax registration — account reference / first bill not received`,
    `Draft prepared: ${now}. Not sent.`,
    `Dear ${council} Council Tax team,`,
    `Please check my Council Tax registration and tell me my account reference and how to obtain my first bill.\nProperty: ${
      value.address.trim() ||
      '[add the\
 property address]'
    }\nPostcode: ${value.postcode || '[not recorded]'}\nActual/planned move-in date: ${value.moveDate || '[not recorded — please confirm]'}.`,
    move
      ? `My saved incoming moving report was recorded on ${move.reportDate}, reference ${move.reportReference || 'not provided'}, for\
 ${move.address}${move.postcode ? ', ' + move.postcode : ''}, with move-in date ${move.moveDate || 'not recorded'}. These are my records, not\
 independent proof of council receipt.${move.acknowledgementDate ? `\nI recorded an acknowledgement on ${move.acknowledgementDate}, reference\
 ${move.acknowledgementReference || 'not provided'}.${move.acknowledgementNote ? ' My acknowledgement note: ' + move.acknowledgementNote : ''} An\
 acknowledgement reference is not necessarily a Council Tax account number.` : '\nNo acknowledgement is recorded for this\
 report.'}${move.changed || ['address', 'postcode', 'moveDate'].some((key) => value[key] && value[key] !== move[key]) ? '\nThe current details\
 differ from that report. Please check whether a correction is needed; the original reported details above have been retained.' : ''}`
      : last
        ? `My recorded registration was on ${last.date}, reference ${last.reference || 'not provided'}. It concerned\
 ${last.snapshot.address}${last.snapshot.postcode ? ', ' + last.snapshot.postcode : ''}, with move-in date ${
   last.snapshot.moveDate ||
   'not\
 recorded'
 }.${
   ['address', 'postcode', 'moveDate'].some(
     (k) => last.snapshot[k] !== value[k]
   )
     ? ' These earlier details differ from the current details above;\
 please check which record needs updating.'
     : ''
 }${last.note ? '\nMy note of that report: ' + last.note : ''}`
        : 'I do not have a confirmed registration date or acknowledgement reference recorded. Please tell me whether registration is complete or what further\
 action is needed.',
    post
      ? `I checked for my bill or bill notification on ${post.date}.${post.note ? ' My recorded result: ' + post.note : ''}`
      : 'I will check my post and any existing online bill messages. I have not recorded a completed post check here.',
    'Please confirm whether you need any further information and explain the next step. I am not assuming an account has been created, a payment deadline has\
 been extended or recovery has been paused.',
    'No documents are attached by Councilo. I will provide any requested proof through your official channel after checking it.'
  ].join('\n\n');
}
export function registrationProgressCanFinish(value) {
  if (!isValidRegistrationProgress(value)) return false;
  const last = value.events.at(-1);
  return (
    last?.kind === 'reference-received' &&
    ['address', 'postcode', 'moveDate'].every(
      (key) => last.snapshot[key] === value[key]
    )
  );
}
export function registrationProgressCase(value, existing, id) {
  if (
    !isValidRegistrationProgress(value) ||
    !rpText(id, 100) ||
    !id.trim() ||
    (existing &&
      (existing.id !== id ||
        existing.type !== 'registration' ||
        !validRegistrationProgressUpdate(
          existing.registrationProgress,
          value
        )))
  )
    throw new Error('Keep this registration case and its original history.');
  const previous = existing?.registrationProgress,
    appended = value.events.slice(previous?.events.length || 0),
    last = value.events.at(-1),
    finished = registrationProgressCanFinish(value),
    activeReply =
      existing?.status === 'Needs you' &&
      (existing.correspondence?.nextAction?.trim() ||
        existing.correspondence?.checkDate),
    waiting =
      ['registered', 'chased'].includes(last?.kind) &&
      ['address', 'postcode', 'moveDate'].every(
        (key) => last.snapshot[key] === value[key]
      ),
    status =
      finished &&
      !value.checkDate &&
      !activeReply &&
      !existing?.deadline &&
      !existing?.hearingDate
        ? 'Done'
        : waiting
          ? 'Awaiting council'
          : 'Needs you';
  const logs = [
    ...(existing?.logs || []),
    ...appended.map((event) => ({
      date: event.date,
      text: `${REGISTRATION_EVENTS[event.kind]}. Reference: ${event.reference || 'Not provided'}. ${event.note}\nResident record only; Councilo made no council\
 contact.`
    }))
  ];
  if (logs.length > 200)
    throw new Error(
      'The case history is full. Export it and start a separate follow-up; nothing has been truncated.'
    );
  const deadline = existing?.deadline || '',
    hearing = existing?.hearingDate || '',
    realDates = [deadline, hearing].filter(Boolean).sort(),
    due = realDates[0] || value.checkDate;
  return {
    ...existing,
    id,
    type: 'registration',
    title:
      existing?.title || 'Register Council Tax / find my account reference',
    status,
    urgent: Boolean(existing?.urgent || realDates.length),
    notes:
      existing?.notes ||
      'Keep your council registration acknowledgement, check post and bill messages, and prepare a chase if the account reference or first bill is missing. No\
 council response time is assumed.',
    logs,
    due,
    checkDate: value.checkDate,
    dateKind: realDates.length
      ? due === hearing
        ? 'hearing'
        : 'notice'
      : due
        ? 'check'
        : 'unknown',
    registrationProgress: structuredClone(value)
  };
}
