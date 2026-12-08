// Import-free shared rules. Reply text and draft snapshots are resident records, not sending proof.
export const CORRESPONDENCE_CHANNELS = {
  post: 'Post',
  email: 'Email',
  portal: 'Council portal',
  'phone-note': 'Telephone note recorded by me',
  other: 'Other'
};
export const CORRESPONDENCE_MAX_ENTRIES = 30;
const correspondenceKeys = ['version', 'nextAction', 'checkDate', 'entries'];
const correspondenceEntryKeys = [
  'id',
  'kind',
  'correctsId',
  'receivedOn',
  'recordedOn',
  'channel',
  'text',
  'reference',
  'documentId',
  'outgoingDraft'
];
const correspondenceExact = (value, keys) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const correspondenceText = (value, max, multiline = false) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(
    multiline ? value.replace(/[\r\n]/g, '') : value
  );
const correspondenceDate = value =>
  typeof value === 'string' &&
  /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const correspondenceUUID = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    value
  );
const correspondenceCanonical = value =>
  JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map(key => [key, item[key]])
        )
      : item
  );
const correspondenceSame = (a, b) =>
  correspondenceCanonical(a) === correspondenceCanonical(b);
const correspondenceToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
export function freshCorrespondence() {
  return {version: 1, nextAction: '', checkDate: '', entries: []};
}

export function isValidCorrespondence(value) {
  if (
    !correspondenceExact(value, [
      ...correspondenceKeys,
      ...(Object.hasOwn(value || {}, 'complaint') ? ['complaint'] : [])
    ]) ||
    (Object.hasOwn(value || {}, 'complaint') &&
      !isValidComplaint(value.complaint)) ||
    value.version !== 1 ||
    !correspondenceText(value.nextAction, 500, true) ||
    (value.checkDate !== '' && !correspondenceDate(value.checkDate)) ||
    !Array.isArray(value.entries) ||
    value.entries.length > CORRESPONDENCE_MAX_ENTRIES
  )
    return false;
  const seen = new Map();
  let lastRecorded = '';
  for (const entry of value.entries) {
    if (
      !correspondenceExact(entry, correspondenceEntryKeys) ||
      !correspondenceUUID(entry.id) ||
      seen.has(entry.id) ||
      !['received', 'correction'].includes(entry.kind) ||
      !correspondenceDate(entry.receivedOn) ||
      !correspondenceDate(entry.recordedOn) ||
      entry.receivedOn > entry.recordedOn ||
      entry.recordedOn < lastRecorded ||
      !Object.hasOwn(CORRESPONDENCE_CHANNELS, entry.channel) ||
      !correspondenceText(entry.text, 4000, true) ||
      !entry.text.trim() ||
      !correspondenceText(entry.reference, 80) ||
      (entry.documentId !== '' && !correspondenceUUID(entry.documentId)) ||
      !correspondenceText(entry.outgoingDraft, 5000, true)
    )
      return false;
    if (entry.kind === 'received') {
      if (entry.correctsId !== '') return false;
    } else {
      const original = seen.get(entry.correctsId);
      if (
        !original ||
        original.kind !== 'received' ||
        entry.outgoingDraft !== original.outgoingDraft
      )
        return false;
    }
    seen.set(entry.id, entry);
    lastRecorded = entry.recordedOn;
  }
  return true;
}
export function validCorrespondenceUpdate(previous, next) {
  if (previous === undefined && next === undefined) return true;
  if (next === undefined || next === null)
    return Boolean(
      previous &&
      isValidCorrespondence(previous) &&
      !previous.entries.length &&
      !previous.complaint?.events.length
    );
  if (!isValidCorrespondence(next)) return false;
  if (previous === undefined || previous === null) return true;
  return (
    isValidCorrespondence(previous) &&
    validComplaintUpdate(previous.complaint, next.complaint) &&
    next.entries.length >= previous.entries.length &&
    previous.entries.every((entry, index) =>
      correspondenceSame(entry, next.entries[index])
    )
  );
}
export function correspondenceDraftSnapshot(item, refundDraftText = '') {
  let draft = '';
  if (item?.type === 'landlord-report' && item.landlordReport)
    draft = item.landlordReport.draft;
  else if (item?.type === 'move-recovery' && item.moveRecovery)
    draft = item.moveRecovery.draft;
  else if (item?.type === 'refund' && item.refund) draft = refundDraftText;
  else if (item?.issue) draft = item.issue.draft;
  if (!correspondenceText(draft, 5000, true))
    throw new Error(
      'The available outgoing draft could not be copied exactly. No reply has been recorded.'
    );
  return draft;
}
export function recordCorrespondence(
  record,
  input,
  now = correspondenceToday()
) {
  if (
    !isValidCorrespondence(record) ||
    !correspondenceExact(input, [
      'id',
      'receivedOn',
      'channel',
      'text',
      'reference',
      'documentId',
      'outgoingDraft'
    ]) ||
    !correspondenceDate(now) ||
    !correspondenceDate(input.receivedOn) ||
    input.receivedOn > now
  )
    throw new Error(
      'Enter the date you actually received the reply and the exact text you want to retain. A future date cannot be recorded as received.'
    );
  const next = structuredClone(record);
  next.entries.push({
    ...structuredClone(input),
    kind: 'received',
    correctsId: '',
    recordedOn: now
  });
  if (!validCorrespondenceUpdate(record, next))
    throw new Error(
      'Check the reply text, channel, reference and document selection. Text is limited to 4,000 characters and each case to 30 reply/history entries; nothing\
 has been truncated.'
    );
  return next;
}
export function correctCorrespondence(
  record,
  originalId,
  input,
  now = correspondenceToday()
) {
  if (
    !isValidCorrespondence(record) ||
    !correspondenceExact(input, [
      'id',
      'receivedOn',
      'channel',
      'text',
      'reference',
      'documentId'
    ]) ||
    !correspondenceDate(now) ||
    !correspondenceDate(input.receivedOn) ||
    input.receivedOn > now
  )
    throw new Error(
      'Check the corrected reply details and actual date. The original record will stay visible.'
    );
  const original = record.entries.find(
    entry => entry.id === originalId && entry.kind === 'received'
  );
  if (!original)
    throw new Error('Choose the original received reply to correct.');
  const next = structuredClone(record);
  next.entries.push({
    ...structuredClone(input),
    kind: 'correction',
    correctsId: original.id,
    recordedOn: now,
    outgoingDraft: original.outgoingDraft
  });
  if (!validCorrespondenceUpdate(record, next))
    throw new Error(
      'Check the correction and supported limits. The original reply and its draft snapshot cannot be replaced.'
    );
  return next;
}
export function updateCorrespondenceFollowUp(record, input) {
  if (
    !isValidCorrespondence(record) ||
    !correspondenceExact(input, ['nextAction', 'checkDate'])
  )
    throw new Error('Check the personal next action and check date.');
  const next = {...structuredClone(record), ...structuredClone(input)};
  if (!validCorrespondenceUpdate(record, next))
    throw new Error(
      'Use a valid personal check date and a next action of up to 500 characters. No notice deadline is changed.'
    );
  return next;
}
export function correspondenceCase(record, existing, {reopen = false} = {}) {
  if (
    !existing ||
    typeof existing.id !== 'string' ||
    !existing.id ||
    !Array.isArray(existing.logs) ||
    typeof reopen !== 'boolean' ||
    !validCorrespondenceUpdate(existing.correspondence, record)
  )
    throw new Error(
      'Choose the existing case and keep its original correspondence history.'
    );
  if (existing.status === 'Done' && record.checkDate && !reopen)
    throw new Error(
      'Reopen this case for follow-up or clear the personal check date. A completed case does not receive follow-up reminders.'
    );
  const logs = structuredClone(existing.logs),
    count = existing.correspondence?.entries.length || 0;
  for (const entry of record.entries.slice(count))
    logs.push({
      date: entry.kind === 'correction' ? entry.recordedOn : entry.receivedOn,
      text:
        entry.kind === 'correction'
          ? `Correction recorded for a reply received on ${entry.receivedOn}. The original reply and outgoing draft snapshot remain in the correspondence\
 history.`
          : `Reply recorded as received on ${entry.receivedOn} via ${CORRESPONDENCE_CHANNELS[entry.channel]}.${entry.reference ? ' Reference:\
 ' + entry.reference + '.' : ''} Exact text and any outgoing draft snapshot are kept in correspondence; this is not proof of sending, a confirmed hold or a\
 resolution.`
    });
  for (const event of (record.complaint?.events || []).slice(
    existing.correspondence?.complaint?.events.length || 0
  ))
    logs.push({
      date: event.date,
      text: `${COMPLAINT_TRACKS[record.complaint.track]}: ${COMPLAINT_EVENT_KINDS[event.kind]}. Recorded recipient: ${record.complaint.recipient}.\
 ${COMPLAINT_STAGES[event.stage]}.${event.promisedDate ? ' Promised response date: ' + event.promisedDate + '.' : ''} Resident record only; no submission, hold\
 or legal deadline is inferred.`
    });
  if (logs.length > 200)
    throw new Error(
      'This case has reached its contact-history limit. Keep a copy and start a separate follow-up case; nothing has been truncated.'
    );
  return {
    ...structuredClone(existing),
    status:
      existing.status === 'Done' && reopen ? 'Needs you' : existing.status,
    logs,
    correspondence: structuredClone(record)
  };
}

export const COMPLAINT_TRACKS = {
  service: 'Council service complaint',
  'agent-conduct': 'Agent conduct complaint',
  'statutory-challenge': 'Statutory challenge — separate process'
};
export const COMPLAINT_EVENT_KINDS = {
  sent: 'Sent by me',
  acknowledged: 'Acknowledgement received',
  response: 'Response received',
  extension: 'Changed response date confirmed',
  escalated: 'Next-stage request sent by me'
};
export const COMPLAINT_STAGES = {
  unknown: 'Stage not confirmed',
  'stage-1': 'Stage 1 recorded by me',
  'stage-2': 'Stage 2 recorded by me',
  external: 'External review / appeal recorded by me'
};
function isValidComplaint(value) {
  if (
    !correspondenceExact(value, ['version', 'track', 'recipient', 'events']) ||
    value.version !== 1 ||
    typeof value.track !== 'string' ||
    !Object.hasOwn(COMPLAINT_TRACKS, value.track) ||
    !correspondenceText(value.recipient, 120) ||
    !value.recipient.trim() ||
    !Array.isArray(value.events) ||
    value.events.length > 30
  )
    return false;
  const prior = new Map();
  for (const event of value.events) {
    if (
      !correspondenceExact(event, [
        'id',
        'kind',
        'stage',
        'date',
        'reference',
        'note',
        'relatedId',
        'promisedDate'
      ]) ||
      !correspondenceUUID(event.id) ||
      prior.has(event.id) ||
      typeof event.kind !== 'string' ||
      !Object.hasOwn(COMPLAINT_EVENT_KINDS, event.kind) ||
      typeof event.stage !== 'string' ||
      !Object.hasOwn(COMPLAINT_STAGES, event.stage) ||
      !correspondenceDate(event.date) ||
      !correspondenceText(event.reference, 80) ||
      !correspondenceText(event.note, 1000, true) ||
      !event.note.trim() ||
      (event.promisedDate !== '' && !correspondenceDate(event.promisedDate))
    )
      return false;
    if (['sent', 'escalated'].includes(event.kind)) {
      if (event.relatedId !== '' || event.promisedDate !== '') return false;
    } else {
      const source = prior.get(event.relatedId);
      if (
        !source ||
        !['sent', 'escalated'].includes(source.kind) ||
        source.stage !== event.stage ||
        event.date < source.date
      )
        return false;
    }
    if (event.kind === 'extension' && !event.promisedDate) return false;
    prior.set(event.id, event);
  }
  return true;
}
function validComplaintUpdate(previous, next) {
  if (previous === undefined)
    return next === undefined || isValidComplaint(next);
  if (next === undefined)
    return isValidComplaint(previous) && !previous.events.length;
  if (!isValidComplaint(previous) || !isValidComplaint(next)) return false;
  if (
    previous.events.length &&
    (previous.track !== next.track || previous.recipient !== next.recipient)
  )
    return false;
  return (
    next.events.length >= previous.events.length &&
    previous.events.every((event, index) =>
      correspondenceSame(event, next.events[index])
    )
  );
}
export function appendComplaintEvent(
  record,
  input,
  now = correspondenceToday()
) {
  if (
    !isValidCorrespondence(record) ||
    !correspondenceExact(input, ['track', 'recipient', 'event']) ||
    !correspondenceDate(now) ||
    !correspondenceDate(input.event?.date) ||
    input.event.date > now
  )
    throw new Error(
      'Record the actual past event date and the recipient you checked. Nothing is sent or escalated automatically.'
    );
  const next = structuredClone(record);
  next.complaint = {
    version: 1,
    track: input.track,
    recipient: input.recipient,
    events: [...(record.complaint?.events || []), structuredClone(input.event)]
  };
  if (!validCorrespondenceUpdate(record, next))
    throw new Error(
      'Check the track, stage and exact earlier request. A reply, acknowledgement or extension must refer to a request at that same stage. Existing history is\
 retained; each track is limited to 30 events.'
    );
  return next;
}
