import {validDate, today} from './model.js';

export const ISSUE_KINDS = {
  'no-reply': {label: 'No reply to an enquiry', type: 'query', task: 'billing'},
  'bill-error': {label: 'A bill looks wrong', type: 'query', task: 'billing'},
  'missing-payment': {
    label: 'A payment is missing',
    type: 'query',
    task: 'payment-query'
  },
  'refund-delay': {
    label: 'A refund request is delayed',
    type: 'refund',
    task: 'billing'
  },
  'discount-status': {
    label: 'A discount application is unresolved',
    type: 'discount',
    task: 'billing'
  },
  'unaffordable-plan': {
    label: 'The offered payment plan is unaffordable',
    type: 'support',
    task: 'billing'
  },
  'support-delay': {
    label: 'My Council Tax Reduction claim is delayed',
    type: 'support',
    task: 'billing'
  },
  'urgent-notice': {
    label: 'A reminder, summons or enforcement notice',
    type: 'reminder',
    task: 'billing'
  }
};
export const ISSUE_INTENTS = {
  inquiry: 'Ask or follow up',
  complaint: 'Complain about service',
  challenge: 'Challenge a decision'
};
export const EVIDENCE_LABELS = {
  bill: 'Bill showing the disputed entry',
  payment: 'Payment confirmation with unrelated details removed',
  application: 'Copy of my earlier application or enquiry',
  reply: 'Council reply or acknowledgement',
  notice: 'Reminder, summons or enforcement letter',
  contacts: 'Dated notes of previous contact'
};
const object = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, max, required = false) =>
  typeof value === 'string' &&
  value.length <= max &&
  (!required || value.trim().length > 0) &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);

export function createIssuePack(input, council, now = today()) {
  if (
    !object(input) ||
    !object(council) ||
    !['newham', 'southwark'].includes(council.id) ||
    !text(council.name, 100, true) ||
    !Object.hasOwn(ISSUE_KINDS, input.kind) ||
    !Object.hasOwn(ISSUE_INTENTS, input.intent) ||
    !text(input.what, 1000, true) ||
    !text(input.outcome, 500, true) ||
    !text(input.reference, 80) ||
    /[\r\n\t]/.test(input.reference) ||
    !['yes', 'no', 'unsure'].includes(input.confirmation) ||
    typeof input.followUp !== 'boolean' ||
    !Array.isArray(input.evidence) ||
    input.evidence.length > Object.keys(EVIDENCE_LABELS).length ||
    input.evidence.some(key => !Object.hasOwn(EVIDENCE_LABELS, key)) ||
    new Set(input.evidence).size !== input.evidence.length ||
    typeof input.contactDate !== 'string' ||
    typeof input.deadline !== 'string' ||
    typeof input.checkDate !== 'string' ||
    (input.contactDate &&
      (!validDate(input.contactDate) || input.contactDate > now)) ||
    (input.deadline && !validDate(input.deadline)) ||
    (input.checkDate && !validDate(input.checkDate))
  )
    throw new Error(
      'Check the issue details, dates and selected evidence before continuing.'
    );
  if (
    (input.noticeStage !== undefined &&
      !['', 'reminder', 'final-notice', 'summons', 'enforcement'].includes(
        input.noticeStage
      )) ||
    (input.hearingDate !== undefined &&
      !(input.hearingDate === '' || validDate(input.hearingDate)))
  )
    throw new Error('Check the notice stage and hearing date.');
  const kind = ISSUE_KINDS[input.kind];
  const supportDelay = input.kind === 'support-delay';
  if (supportDelay && !input.followUp)
    throw new Error(
      'Confirm that this follows an existing Council Tax Reduction claim. Use the council application route if you have not applied yet.'
    );
  const noticeIssue = input.kind === 'urgent-notice';
  const urgent =
    noticeIssue ||
    (supportDelay && Boolean(input.deadline || input.hearingDate));
  const stage = noticeIssue ? input.noticeStage || 'urgent-notice' : '';
  const hearingDate = input.hearingDate || '';
  if (
    ![
      '',
      'urgent-notice',
      'reminder',
      'final-notice',
      'summons',
      'enforcement'
    ].includes(stage) ||
    (hearingDate && !validDate(hearingDate))
  )
    throw new Error('Check the notice stage and hearing date.');
  const title =
    {
      reminder: 'Council tax reminder',
      'final-notice': 'Council tax final notice',
      summons: 'Council tax summons',
      enforcement: 'Council tax enforcement / liability order'
    }[stage] || kind.label;
  const evidence = input.evidence.map(key => EVIDENCE_LABELS[key]);
  const opening =
    input.intent === 'complaint'
      ? 'I would like to complain about the handling of my council tax matter.'
      : input.intent === 'challenge'
        ? 'I would like to challenge the council tax decision described below.'
        : input.followUp
          ? 'I am following up an existing council tax enquiry or application.'
          : 'I am asking for help with the council tax matter described below.';
  const paragraphs = [
    `Subject: ${title}`,
    `Dear ${council.name} Council Tax team,`,
    opening,
    `What happened:\n${input.what.trim()}`,
    `The outcome I am asking for:\n${input.outcome.trim()}`
  ];
  if (input.contactDate)
    paragraphs.push(
      `${supportDelay ? 'Original Council Tax Reduction claim date' : 'My previous contact date'}: ${input.contactDate}`
    );
  if (input.reference.trim())
    paragraphs.push(
      `${supportDelay ? 'Original claim or acknowledgement reference' : 'Previous enquiry or application confirmation reference'}: ${input.reference.trim()}`
    );
  if (input.confirmation !== 'unsure')
    paragraphs.push(
      supportDelay
        ? input.confirmation === 'yes'
          ? 'I have received a written acknowledgement of my claim. This is not confirmation of an award or a recovery hold.'
          : 'I have not received a written acknowledgement of my claim.'
        : input.confirmation === 'yes'
          ? 'I have received written confirmation of my earlier contact.'
          : 'I have not received written confirmation of my earlier contact.'
    );
  if (supportDelay)
    paragraphs.push(
      'Please confirm the progress of my existing Council Tax Reduction claim, whether anything further is needed from me, and the next step. Please confirm in\
 writing whether a recovery hold has actually been agreed, what it covers and any end date, and what I should do about current notices while the claim is\
 pending. I am requesting clarification; I am not assuming that my claim or this enquiry pauses recovery.'
    );
  if (hearingDate)
    paragraphs.push(`Hearing date stated on my notice: ${hearingDate}`);
  if (input.deadline)
    paragraphs.push(
      `The exact date stated in my notice or correspondence: ${input.deadline}`
    );
  if (evidence.length)
    paragraphs.push(
      `Evidence I can provide:\n${evidence.map(label => `• ${label}`).join('\n')}\nNo documents are attached to this draft.`
    );
  paragraphs.push(
    'Please confirm receipt in writing and explain the next steps and any further information you need.'
  );
  const draft = paragraphs.join('\n\n');
  const due = urgent
    ? [input.deadline, hearingDate].filter(Boolean).sort()[0] || input.checkDate
    : input.checkDate || input.deadline;
  const dateKind =
    due && due === hearingDate
      ? 'hearing'
      : due && due === input.deadline
        ? 'notice'
        : due
          ? 'check'
          : 'unknown';
  const dateSource =
    dateKind === 'hearing'
      ? 'Hearing date copied from notice'
      : dateKind === 'notice'
        ? 'Date copied from notice or correspondence'
        : dateKind === 'check'
          ? 'Personal next check date, not a council deadline'
          : 'No date entered';
  const notes = [
    `Issue: ${title}`,
    `Chosen route: ${ISSUE_INTENTS[input.intent]}`,
    `Written confirmation: ${input.confirmation === 'yes' ? 'received' : input.confirmation === 'no' ? 'not received' : 'unsure'}`,
    `Tracker date: ${dateSource}`,
    ...(input.deadline ? [`Notice date: ${input.deadline}`] : []),
    ...(input.checkDate ? [`Your next check: ${input.checkDate}`] : []),
    ...(evidence.length ? [`Evidence labels: ${evidence.join('; ')}`] : []),
    'Draft prepared, not submitted. Evidence labels are not attached documents.'
  ].join('\n');
  return {
    title,
    draft,
    urgent,
    intent: input.intent,
    route:
      noticeIssue && input.intent === 'inquiry'
        ? 'support'
        : input.intent === 'inquiry'
          ? 'contact'
          : input.intent,
    canUseAgent: input.intent === 'inquiry',
    seed: {
      task: kind.task,
      goal: `${input.followUp ? 'Follow up my existing' : 'Prepare my'} ${council.name} council tax enquiry: ${title}. Enter only my reviewed message; do not\
 start a new application or submit it.`,
      message: draft
    },
    track: {
      type: stage || kind.type,
      title,
      notes,
      due,
      urgent,
      deadline: input.deadline,
      checkDate: input.checkDate,
      hearingDate,
      dateKind
    }
  };
}

export function validateAgentSeed(seed) {
  const tasks = [
    'discount',
    'refund',
    'billing',
    'payment-query',
    'account',
    'complaint',
    'other'
  ];
  if (
    !object(seed) ||
    Object.keys(seed).length !== 3 ||
    !['task', 'goal', 'message'].every(key => Object.hasOwn(seed, key)) ||
    !tasks.includes(seed.task) ||
    !text(seed.goal, 2000, true) ||
    !text(seed.message, 4000, true)
  )
    throw new Error(
      'The task draft could not be opened. Check its goal and message, then try again.'
    );
  return {task: seed.task, goal: seed.goal, message: seed.message};
}

export function validStoredIssue(value) {
  if (
    !object(value) ||
    Object.keys(value).sort().join(',') !== 'draft,facts' ||
    !text(value.draft, 4000, true) ||
    !object(value.facts)
  )
    return false;
  const keys = [
    'kind',
    'intent',
    'what',
    'outcome',
    'contactDate',
    'deadline',
    'checkDate',
    'reference',
    'confirmation',
    'followUp',
    'evidence',
    'noticeStage',
    'hearingDate'
  ];
  if (Object.keys(value.facts).some(key => !keys.includes(key))) return false;
  try {
    createIssuePack(value.facts, {id: 'newham', name: 'Newham'});
    return true;
  } catch {
    return false;
  }
}
export function caseFromIssue(pack, facts, draft, existing = null, id = '') {
  const issue = {facts: {...facts, evidence: [...facts.evidence]}, draft};
  if (!validStoredIssue(issue))
    throw new Error('The case facts or draft are invalid.');
  let notes = pack.track.notes;
  if (existing?.issue && existing.notes) {
    const previous = createIssuePack(existing.issue.facts, {
      id: 'newham',
      name: 'Newham'
    }).track.notes;
    notes = existing.notes.includes(previous)
      ? existing.notes.replace(previous, notes)
      : `${notes}\n\nPrevious case notes:\n${existing.notes}`;
  }
  if (notes.length > 4000)
    throw new Error(
      'The case notes are full. Keep a copy and shorten older notes before saving more details.'
    );
  return {
    ...existing,
    id: existing?.id || id,
    ...pack.track,
    notes,
    status: existing?.status || 'Draft',
    logs: existing?.logs || [],
    issue
  };
}
