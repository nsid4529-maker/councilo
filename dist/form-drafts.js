import {MOVING_DETAIL_LIMITS, MOVING_DATE_FIELDS} from './moving-model.js';

// Recovery copies are unfinished input, never consent, a council report or confirmed case facts.
const formDraftExact = (value, keys) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const formDraftText = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const formDraftCanonical = value =>
  JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map(key => [key, item[key]])
        )
      : item
  );
const formDraftCouncil = value =>
  typeof value === 'string' && ['newham', 'southwark'].includes(value);
const formDraftMovingLimits = {
  ...MOVING_DETAIL_LIMITS,
  ...Object.fromEntries(MOVING_DATE_FIELDS.map(key => [key, 10]))
};
const formDraftIssueLimits = {
  kind: 40,
  intent: 20,
  what: 1000,
  outcome: 500,
  contactDate: 10,
  deadline: 10,
  checkDate: 10,
  reference: 80,
  confirmation: 10,
  noticeStage: 20,
  hearingDate: 10,
  draft: 4000,
  contactNote: 2000,
  mode: 10
};
export function isValidFormDraft(value, councilId) {
  if (councilId !== undefined && value?.councilId !== councilId) return false;
  if (
    !formDraftExact(value, [
      'version',
      'kind',
      'councilId',
      'recordId',
      'baseSignature',
      'updatedAt',
      'fields'
    ]) ||
    value.version !== 1 ||
    !['moving', 'issue'].includes(value.kind) ||
    !formDraftCouncil(value.councilId) ||
    !formDraftText(value.recordId, 100) ||
    /[\r\n\t]/.test(value.recordId) ||
    typeof value.baseSignature !== 'string' ||
    (value.recordId === ''
      ? value.baseSignature !== 'new'
      : !value.recordId.trim() ||
        !/^[a-f0-9]{64}$/.test(value.baseSignature)) ||
    typeof value.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(value.updatedAt)) ||
    new Date(value.updatedAt).toISOString() !== value.updatedAt
  )
    return false;
  const fields = value.fields;
  if (value.kind === 'moving')
    return (
      formDraftExact(fields, [
        ...Object.keys(formDraftMovingLimits),
        'fromCouncil',
        'toCouncil',
        'tenure'
      ]) &&
      formDraftCouncil(fields.fromCouncil) &&
      formDraftCouncil(fields.toCouncil) &&
      ['unknown', 'tenant', 'owner', 'individual'].includes(fields.tenure) &&
      Object.entries(formDraftMovingLimits).every(([key, max]) =>
        formDraftText(fields[key], max)
      )
    );
  return (
    formDraftExact(fields, [
      ...Object.keys(formDraftIssueLimits),
      'followUp',
      'evidence'
    ]) &&
    Object.entries(formDraftIssueLimits).every(([key, max]) =>
      formDraftText(fields[key], max)
    ) &&
    [
      '',
      'no-reply',
      'bill-error',
      'missing-payment',
      'refund-delay',
      'discount-status',
      'urgent-notice',
      'support-delay',
      'unaffordable-plan'
    ].includes(fields.kind) &&
    ['', 'inquiry', 'complaint', 'challenge'].includes(fields.intent) &&
    ['', 'yes', 'no', 'unsure'].includes(fields.confirmation) &&
    ['', 'reminder', 'final-notice', 'summons', 'enforcement'].includes(
      fields.noticeStage
    ) &&
    ['facts', 'message'].includes(fields.mode) &&
    typeof fields.followUp === 'boolean' &&
    Array.isArray(fields.evidence) &&
    fields.evidence.length <= 6 &&
    new Set(fields.evidence).size === fields.evidence.length &&
    fields.evidence.every(
      item =>
        typeof item === 'string' &&
        [
          'bill',
          'payment',
          'application',
          'reply',
          'notice',
          'contacts'
        ].includes(item)
    )
  );
}
export function isValidFormDrafts(value, councilId) {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.length <= 2 &&
      value.every(
        item => isValidFormDraft(item) && item.councilId === councilId
      ) &&
      new Set(value.map(item => item.kind)).size === value.length)
  );
}
export async function formDraftBaseSignature(record) {
  if (record === null || record === undefined) return 'new';
  const bytes = new TextEncoder().encode(formDraftCanonical(record));
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    byte => byte.toString(16).padStart(2, '0')
  ).join('');
}
export function findFormDraft(account, kind) {
  const draft = account?.formDrafts?.find(item => item.kind === kind);
  return draft ? structuredClone(draft) : null;
}
export function putFormDraft(account, draft) {
  if (
    !isValidFormDraft(draft) ||
    !isValidFormDrafts(account?.formDrafts, draft.councilId) ||
    !account
  )
    throw new Error(
      'This unfinished form could not be kept. Check its fields and council.'
    );
  const next = structuredClone(account);
  next.formDrafts = [
    ...(next.formDrafts || []).filter(item => item.kind !== draft.kind),
    structuredClone(draft)
  ];
  return next;
}
export function removeFormDraft(account, expectedDraft) {
  const next = structuredClone(account);
  if (!isValidFormDraft(expectedDraft) || !Array.isArray(next?.formDrafts))
    return next;
  next.formDrafts = next.formDrafts.filter(
    item => formDraftCanonical(item) !== formDraftCanonical(expectedDraft)
  );
  if (!next.formDrafts.length) delete next.formDrafts;
  return next;
}
