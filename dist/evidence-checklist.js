// Private administrative labels and resident-recorded events only; no evidence documents or eligibility decisions.
export const EVIDENCE_KINDS = {
  'discount-review': 'Evidence requested for a discount review',
  'student-certificates': 'Student certificate requests'
};
export const EVIDENCE_EVENTS = {
  'request-sent': 'I requested this from the issuer',
  received: 'I received this item',
  'sent-to-council': 'I sent this item to the council',
  'council-acknowledged': 'The council acknowledged this item',
  correction: 'Correct a recorded event'
};
const ecObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const ecKeys = (v, keys) =>
  ecObj(v) &&
  Object.keys(v).length === keys.length &&
  keys.every(k => Object.hasOwn(v, k));
const ecText = (v, max) =>
  typeof v === 'string' &&
  v.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
const ecDate = v =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  v >= '2000-01-01' &&
  v <= '2100-12-31' &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const ecOptionalDate = v => v === '' || ecDate(v);
const ecUUID = v =>
  typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    v
  );
const ecSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ecToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
const ecHeader = [
  'version',
  'councilId',
  'kind',
  'requestDate',
  'requestReference',
  'noticeDeadline'
];
function ecActive(events) {
  const removed = new Set(
    events.filter(e => e.kind === 'correction').map(e => e.relatedId)
  );
  return events.filter(
    e =>
      e.kind !== 'correction' &&
      !removed.has(e.id) &&
      !(e.kind === 'council-acknowledged' && removed.has(e.relatedId))
  );
}
export function freshEvidenceChecklist(councilId, kind = 'discount-review') {
  if (
    !['newham', 'southwark'].includes(councilId) ||
    typeof kind !== 'string' ||
    !Object.hasOwn(EVIDENCE_KINDS, kind)
  )
    throw new Error('Choose a supported council and checklist.');
  return {
    version: 1,
    councilId,
    kind,
    requestDate: '',
    requestReference: '',
    noticeDeadline: '',
    checkDate: '',
    items: [],
    events: []
  };
}
export function isValidEvidenceChecklist(v) {
  if (
    !ecKeys(v, [...ecHeader, 'checkDate', 'items', 'events']) ||
    v.version !== 1 ||
    !['newham', 'southwark'].includes(v.councilId) ||
    typeof v.kind !== 'string' ||
    !Object.hasOwn(EVIDENCE_KINDS, v.kind) ||
    !ecOptionalDate(v.requestDate) ||
    !ecOptionalDate(v.noticeDeadline) ||
    !ecOptionalDate(v.checkDate) ||
    !ecText(v.requestReference, 80) ||
    !Array.isArray(v.items) ||
    v.items.length > 12 ||
    !Array.isArray(v.events) ||
    v.events.length > 80
  )
    return false;
  const ids = new Set(),
    aliases = new Set();
  for (const item of v.items) {
    if (
      !ecKeys(item, ['id', 'label', 'studentAlias']) ||
      !ecUUID(item.id) ||
      ids.has(item.id) ||
      !ecText(item.label, 160) ||
      !item.label.trim() ||
      typeof item.studentAlias !== 'string'
    )
      return false;
    if (v.kind === 'student-certificates') {
      if (
        !/^[A-L]$/.test(item.studentAlias) ||
        aliases.has(item.studentAlias) ||
        item.label !== 'Student certificate'
      )
        return false;
      aliases.add(item.studentAlias);
    } else if (item.studentAlias !== '') return false;
    ids.add(item.id);
  }
  const prior = new Map(),
    corrected = new Set();
  for (const event of v.events) {
    if (
      !ecKeys(event, [
        'id',
        'itemId',
        'kind',
        'date',
        'reference',
        'relatedId',
        'note'
      ]) ||
      !ecUUID(event.id) ||
      ids.has(event.id) ||
      prior.has(event.id) ||
      !ids.has(event.itemId) ||
      typeof event.kind !== 'string' ||
      !Object.hasOwn(EVIDENCE_EVENTS, event.kind) ||
      !ecDate(event.date) ||
      !ecText(event.reference, 80) ||
      !ecText(event.note, 200) ||
      !(event.relatedId === '' || ecUUID(event.relatedId))
    )
      return false;
    const related = prior.get(event.relatedId);
    if (['correction', 'council-acknowledged'].includes(event.kind)) {
      if (
        !related ||
        related.itemId !== event.itemId ||
        event.date < related.date ||
        corrected.has(related.id)
      )
        return false;
      if (event.kind === 'correction') {
        if (related.kind === 'correction' || !event.note.trim()) return false;
        corrected.add(related.id);
      } else if (related.kind !== 'sent-to-council') return false;
    } else if (event.relatedId !== '') return false;
    prior.set(event.id, event);
  }
  return true;
}
export function validEvidenceChecklistUpdate(previous, next, now = ecToday()) {
  if (previous === undefined && next === undefined) return true;
  if (next === undefined)
    return Boolean(
      previous &&
      isValidEvidenceChecklist(previous) &&
      previous.events.length === 0
    );
  if (!isValidEvidenceChecklist(next) || !ecDatesAllowed(previous, next, now))
    return false;
  if (previous === undefined || previous === null) return true;
  if (
    !isValidEvidenceChecklist(previous) ||
    previous.councilId !== next.councilId ||
    previous.kind !== next.kind ||
    next.events.length < previous.events.length ||
    previous.events.some((e, i) => !ecSame(e, next.events[i]))
  )
    return false;
  if (
    previous.events.length &&
    (ecHeader.some(k => !ecSame(previous[k], next[k])) ||
      next.items.length < previous.items.length ||
      previous.items.some((item, i) => !ecSame(item, next.items[i])))
  )
    return false;
  return true;
}
// Call at the write boundary with the current London date; stored schema validity remains time-stable.
function ecDatesAllowed(previous, next, now) {
  if (next === undefined) return true;
  if (!ecDate(now) || !isValidEvidenceChecklist(next)) return false;
  if (
    next.requestDate !== previous?.requestDate &&
    next.requestDate &&
    next.requestDate > now
  )
    return false;
  return next.events
    .slice(previous?.events?.length || 0)
    .every(event => event.date <= now);
}
export function appendEvidenceEvent(value, event, now) {
  if (!ecDate(now) || !ecDate(event?.date) || event.date > now)
    throw new Error('Record the actual event date, not a future date.');
  const next = {
    ...structuredClone(value),
    events: [...value.events, structuredClone(event)]
  };
  if (!validEvidenceChecklistUpdate(value, next, now))
    throw new Error(
      'Check the selected item and related event. An acknowledgement needs its actual sent event; a correction must keep the original.'
    );
  return next;
}
export function evidenceItemState(v, itemId) {
  if (!isValidEvidenceChecklist(v) || !v.items.some(i => i.id === itemId))
    throw new Error('Choose an item in this checklist.');
  const active = ecActive(v.events).filter(e => e.itemId === itemId),
    date = kind => active.filter(e => e.kind === kind).at(-1)?.date || '';
  return {
    requestedOn: date('request-sent'),
    receivedOn: date('received'),
    sentOn: date('sent-to-council'),
    acknowledgedOn: date('council-acknowledged')
  };
}
export function evidenceChecklistCase(
  value,
  existing,
  id,
  {reopen = false} = {}
) {
  if (
    !isValidEvidenceChecklist(value) ||
    !validEvidenceChecklistUpdate(existing?.evidenceChecklist, value) ||
    !value.items.length ||
    !ecText(id, 100) ||
    !id.trim() ||
    typeof reopen !== 'boolean' ||
    (existing &&
      (existing.id !== id ||
        existing.type !== 'evidence-checklist' ||
        !validEvidenceChecklistUpdate(existing.evidenceChecklist, value)))
  )
    throw new Error('Check the checklist and keep its saved history.');
  if (existing?.status === 'Done' && !reopen)
    throw new Error(
      'Explicitly reopen this completed case before recording more work.'
    );
  const appended = value.events.slice(
      existing?.evidenceChecklist?.events.length || 0
    ),
    logs = [
      ...(existing?.logs || []),
      ...appended.map(e => ({
        date: e.date,
        text: `${EVIDENCE_EVENTS[e.kind]} — ${value.items.find(i => i.id === e.itemId)?.studentAlias ? 'Student\
 ' + value.items.find(i => i.id === e.itemId).studentAlias : value.items.find(i => i.id === e.itemId)?.label}. Reference: ${e.reference || 'not\
 recorded'}.${e.note ? ' ' + e.note : ''}`
      }))
    ];
  if (logs.length > 200)
    throw new Error(
      'This case has reached its history limit. Keep its export and start a separate checklist.'
    );
  const deadline = existing?.deadline || value.noticeDeadline || '',
    hearing = existing?.hearingDate || '',
    earliest = [deadline, hearing].filter(Boolean).sort()[0] || '';
  return {
    ...existing,
    id,
    type: 'evidence-checklist',
    title: existing?.title || EVIDENCE_KINDS[value.kind],
    status: reopen ? 'Needs you' : existing?.status || 'Needs you',
    due: earliest || value.checkDate,
    urgent: Boolean(existing?.urgent),
    notes:
      existing?.notes ||
      'Resident-recorded checklist only. No evidence was uploaded or sent by Councilo; acknowledgement does not confirm a discount award.',
    logs,
    deadline,
    checkDate: value.checkDate,
    dateKind: earliest
      ? earliest === deadline
        ? 'notice'
        : 'hearing'
      : value.checkDate
        ? 'check'
        : 'unknown',
    evidenceChecklist: structuredClone(value)
  };
}
