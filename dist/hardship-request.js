import {arrangementToday, validArrangementPreparedOn} from './arrangement-comparison.js';
import {HARDSHIP_REQUEST_GUIDANCE} from './council-hardship-guidance.js';

const text = (value, max) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export function freshHardshipRequest(councilId) {
  if (!['newham', 'southwark'].includes(councilId)) throw new Error('Choose Newham or Southwark.');
  return {version: 1, councilId, fullName: '', address: '', postcode: '', accountReference: '', periodStart: '', periodEnd: '', reason: '', otherHelp: ''};
}
export function validHardshipRequest(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === 10 && Object.keys(freshHardshipRequest('newham')).every(key => Object.hasOwn(value, key)) &&
    value.version === 1 && ['newham', 'southwark'].includes(value.councilId) &&
    text(value.fullName, 120) && text(value.address, 300) && text(value.postcode, 12) && text(value.accountReference, 30) &&
    ['', 'income', 'costs', 'both', 'unknown'].includes(value.reason) &&
    ['', 'checked', 'pending', 'not-checked', 'unknown'].includes(value.otherHelp) &&
    [value.periodStart, value.periodEnd].every(value => value === '' || day(value)) &&
    (!value.periodStart || !value.periodEnd || value.periodStart <= value.periodEnd));
}
export function hardshipRequestDraft(value) {
  if (!validHardshipRequest(value)) throw new Error('Check the period and optional details; leave anything unknown blank.');
  const reason = {
    income: 'My income has reduced and I am struggling to pay Council Tax.',
    costs: 'My essential costs have increased and I am struggling to pay Council Tax.',
    both: 'My income has reduced and my essential costs have increased; I am struggling to pay Council Tax.'
  }[value.reason] || 'I would like help explaining my financial difficulty; the reason has not yet been recorded.';
  const otherHelp = {
    checked: 'I have checked other Council Tax help; please confirm any further options available to me.',
    pending: 'I am waiting for a response about other Council Tax help.',
    'not-checked': 'I have not yet checked other Council Tax help; please explain my options.'
  }[value.otherHelp] || 'I have not confirmed whether other Council Tax help has been checked.';
  return [
    `Subject: ${HARDSHIP_REQUEST_GUIDANCE[value.councilId].subject}`,
    `To the ${value.councilId === 'newham' ? 'Newham' : 'Southwark'} Council Tax team,`,
    ...(value.fullName ? [`Name: ${value.fullName}`] : []),
    ...(value.address || value.postcode ? [`Property: ${[value.address, value.postcode].filter(Boolean).join(', ')}`] : []),
    `Council Tax account: ${value.accountReference || 'not yet provided'}.`,
    `Requested period: ${value.periodStart || 'start not confirmed'} to ${value.periodEnd || 'end not confirmed'}. Please confirm which periods\
 can be considered.`,
    'Please consider my circumstances for a discretionary Council Tax reduction under section 13A(1)(c).',
    reason, otherHelp,
    'Please explain the current application process and how to provide any necessary financial evidence securely through your official service.\
 No evidence is attached to this draft.',
    'Please confirm your decision and reasons in writing. I am not treating this request as an award, debt cancellation, payment change or recovery hold.',
    'Prepared for my review; not sent from Councilo.'
  ].join('\n\n');
}
export function hardshipRequestCase(item, value, draft, preparedOn = arrangementToday()) {
  if (!validHardshipRequest(value) || !validArrangementPreparedOn(preparedOn) || !item || !Array.isArray(item.logs) ||
    typeof draft !== 'string' || !draft.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft))
    throw new Error('Keep the original case and review the hardship request before saving.');
  const note = `Discretionary Council Tax reduction request — reviewed, not sent\n${draft}`;
  if (note.length > 2000) throw new Error('This request is too long for a case note. Shorten it or keep a copy; nothing was discarded.');
  const next = structuredClone(item);
  if (!next.logs.some(log => log.text === note)) {
    if (next.logs.length >= 200) throw new Error('This case history is full. Keep a copy; nothing was discarded.');
    next.logs.push({date: preparedOn, text: note});
  }
  return next;
}
