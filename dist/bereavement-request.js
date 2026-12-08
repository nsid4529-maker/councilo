import {BEREAVEMENT_GUIDANCE} from './bereavement-guidance.js';
import {guidanceStatus} from './guidance-status.js';

const bereavementKeys = (value, keys) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const bereavementText = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const bereavementDay = value =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export function isBereavementRequest(value) {
  return (
    bereavementKeys(value, ['version', 'mentionBereavement', 'draft']) &&
    value.version === 1 &&
    typeof value.mentionBereavement === 'boolean' &&
    bereavementText(value.draft, 4000) &&
    Boolean(value.draft.trim())
  );
}
export function prepareBereavementRequest(
  item,
  councilId,
  options = {mentionBereavement: false}
) {
  if (
    !['newham', 'southwark'].includes(councilId) ||
    !item ||
    !bereavementText(item.id, 100) ||
    !item.id.trim() ||
    !bereavementKeys(options, ['mentionBereavement']) ||
    typeof options.mentionBereavement !== 'boolean'
  )
    throw new Error(
      'Open the current Newham or Southwark case before preparing this request.'
    );
  for (const field of ['deadline', 'hearingDate'])
    if (
      item[field] !== undefined &&
      item[field] !== '' &&
      !bereavementDay(item[field])
    )
      throw new Error(
        'Check the saved notice or hearing date before preparing this request.'
      );
  const name = councilId === 'newham' ? 'Newham' : 'Southwark';
  const lines = [
    'Subject: Request to review Council Tax recovery contact',
    `To the ${name} Council Tax team,`,
    ...(options.mentionBereavement ? ['I am dealing with a bereavement.'] : []),
    'Please consider how you contact me about this council tax case and whether you can give me time to deal with it.',
    'Please explain what practical contact support or arrangement you can offer.',
    `Recorded notice deadline: ${item.deadline || 'Not recorded'}.`,
    `Recorded hearing date: ${item.hearingDate || 'Not recorded'}.`,
    'Please confirm in writing any agreed action, the account or notice it covers, its scope and when it ends.',
    'Until you confirm, I am not treating this request as a recovery pause or a change to payment requirements.',
    'If a household or property change also needs reporting, please direct me to the correct official reporting route.',
    'This request does not decide liability or entitlement to an exemption.',
    'Prepared for review; not sent from Councilo.'
  ];
  return {
    version: 1,
    mentionBereavement: options.mentionBereavement,
    draft: lines.join('\n\n')
  };
}
export function bereavementRequestCase(record, existing) {
  if (
    !isBereavementRequest(record) ||
    !existing ||
    !bereavementText(existing.id, 100) ||
    !existing.id.trim()
  )
    throw new Error(
      'Keep the current case and review the request before saving.'
    );
  return {
    ...structuredClone(existing),
    bereavementRequest: structuredClone(record)
  };
}

// These choices guide a manual checklist only; they never become saved case facts.
export function bereavementChecklist(
  councilId,
  choices = {home: 'unknown', authority: 'unknown'},
  {asOf} = {}
) {
  if (
    !['newham', 'southwark'].includes(councilId) ||
    !bereavementKeys(choices, ['home', 'authority']) ||
    !['unknown', 'occupied', 'empty'].includes(choices.home) ||
    !['unknown', 'resident', 'representative', 'helper'].includes(choices.authority)
  ) throw new Error('Choose the current council, home situation and capacity before using the checklist.');
  const guidance = BEREAVEMENT_GUIDANCE[councilId];
  const status = guidanceStatus(guidance, {asOf});
  const current = status.current && status.availability === 'guidance-only';
  const authority = {
    unknown: 'You do not need to decide your authority here. Ask the council who can notify it and what authority it needs before ' +
      'discussing the estate or a refund.',
    resident: 'You can explain that you still live in the home. Living there does not by itself establish authority to act for the estate ' +
      'or receive its refund; ask the council to check.',
    representative: 'You have selected executor or estate representative. Councilo has not verified that authority. Ask the council what ' +
      'proof it needs before it discusses the estate or pays any refund.',
    helper: 'You have selected helping someone else. Do not claim to be the executor or refund recipient. Ask the council how the ' +
      'authorised person can report the change or give permission.'
  };
  return {
    current,
    checked: guidance.checked,
    notification: current ? guidance.notification[choices.home] :
      'Source review is due or unavailable. Check the council’s current instructions before reporting a death or requesting an estate refund.',
    authority: authority[choices.authority],
    refund: current ? [...guidance.refund] : [],
    documents: current ? [...guidance.documents] : [],
    sources: guidance.sources.map(source => ({...source}))
  };
}
