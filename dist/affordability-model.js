// Import-free preparation only. These are resident records, not affordability advice or an agreed arrangement.
export const AFFORDABILITY_FREQUENCIES = {
  unknown: 'Not recorded',
  weekly: 'Weekly',
  fortnightly: 'Every two weeks',
  monthly: 'Monthly',
  'one-off': 'One-off payment'
};
export const AFFORDABILITY_ADVISER_STEPS = {
  'not-contacted': 'Not contacted yet',
  contacted: 'Contacted an adviser',
  'appointment-booked': 'Appointment booked'
};
export const AFFORDABILITY_EVIDENCE = {
  offer: 'The council payment offer or refusal',
  bill: 'Current council tax bill or statement',
  notice: 'Any reminder, summons or enforcement notice',
  payments: 'Relevant payment confirmations, with unrelated details removed',
  adviser:
    'Adviser correspondence or a redacted summary — keep the full budget with the adviser'
};
const affordabilityFields = [
  'version',
  'councilId',
  'accountReference',
  'offerReference',
  'offerDate',
  'offeredPence',
  'offeredFrequency',
  'firstPaymentDate',
  'proposalPence',
  'proposalFrequency',
  'adviserStep',
  'adviserDate',
  'evidence',
  'deadline',
  'hearingDate',
  'checkDate'
];
const affordabilityText = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);
const affordabilityDate = value =>
  value === '' ||
  (typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + 'T12:00:00Z')) &&
    new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value);
const affordabilityMoney = value =>
  value === null ||
  (Number.isSafeInteger(value) && value >= 0 && value <= 1000000000);
const affordabilityDecimal = value =>
  value === null
    ? 'Not recorded'
    : `${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;
export const affordabilityMoneyLabel = value =>
  value === null ? 'Not recorded' : `£${affordabilityDecimal(value)}`;
export function affordabilityParseMoney(value) {
  const text = String(value).trim();
  if (!text) return null;
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(text))
    throw new Error(
      'Enter pounds and up to two decimal places, or leave an unknown amount blank.'
    );
  const [whole, fraction = ''] = text.split('.'),
    pence = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!affordabilityMoney(pence))
    throw new Error('Check the amount; the supported maximum is £10,000,000.');
  return pence;
}
export function freshAffordability(councilId) {
  if (!['newham', 'southwark'].includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    accountReference: '',
    offerReference: '',
    offerDate: '',
    offeredPence: null,
    offeredFrequency: 'unknown',
    firstPaymentDate: '',
    proposalPence: null,
    proposalFrequency: 'unknown',
    adviserStep: 'not-contacted',
    adviserDate: '',
    evidence: [],
    deadline: '',
    hearingDate: '',
    checkDate: ''
  };
}
export function validAffordability(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).sort().join(',') ===
      [...affordabilityFields].sort().join(',') &&
    value.version === 1 &&
    ['newham', 'southwark'].includes(value.councilId) &&
    affordabilityText(value.accountReference, 30) &&
    affordabilityText(value.offerReference, 80) &&
    [
      'offerDate',
      'firstPaymentDate',
      'adviserDate',
      'deadline',
      'hearingDate',
      'checkDate'
    ].every(key => affordabilityDate(value[key])) &&
    affordabilityMoney(value.offeredPence) &&
    affordabilityMoney(value.proposalPence) &&
    Object.hasOwn(AFFORDABILITY_FREQUENCIES, value.offeredFrequency) &&
    Object.hasOwn(AFFORDABILITY_FREQUENCIES, value.proposalFrequency) &&
    (value.proposalPence === null
      ? value.proposalFrequency === 'unknown'
      : value.proposalFrequency !== 'unknown') &&
    Object.hasOwn(AFFORDABILITY_ADVISER_STEPS, value.adviserStep) &&
    (value.adviserStep !== 'not-contacted' || value.adviserDate === '') &&
    Array.isArray(value.evidence) &&
    value.evidence.length <= Object.keys(AFFORDABILITY_EVIDENCE).length &&
    new Set(value.evidence).size === value.evidence.length &&
    value.evidence.every(key => Object.hasOwn(AFFORDABILITY_EVIDENCE, key))
  );
}
export function affordabilityNotes(value) {
  if (!validAffordability(value))
    throw new Error(
      'Check the offer, your optional proposal, adviser step and dates.'
    );
  return [
    'PAYMENT OFFER REVIEW — resident record v1',
    `Council: ${value.councilId}`,
    `Account reference: ${value.accountReference}`,
    `Offer reference: ${value.offerReference}`,
    `Offer date: ${value.offerDate}`,
    `Council offered payment (GBP): ${affordabilityDecimal(value.offeredPence)}`,
    `Council offered frequency: ${value.offeredFrequency}`,
    `First payment date on offer: ${value.firstPaymentDate}`,
    `My optional proposal (GBP): ${affordabilityDecimal(value.proposalPence)}`,
    `My proposal frequency: ${value.proposalFrequency}`,
    `Adviser step: ${value.adviserStep}`,
    `Adviser contact or appointment date: ${value.adviserDate}`,
    `Evidence labels: ${value.evidence.join(',')}`,
    `Notice deadline: ${value.deadline}`,
    `Hearing date: ${value.hearingDate}`,
    `Personal check date: ${value.checkDate}`,
    'This is my preparation record, not an affordability calculation, accepted arrangement, recovery hold or proof of sending.',
    'This preparation does not ask for a full budget, income, savings, health, benefit, bank or payment-card details. Keep the full budget with a qualified\
 adviser.'
  ].join('\n');
}
export function affordabilityFromCase(item) {
  if (
    item?.type !== 'affordability' ||
    typeof item.notes !== 'string' ||
    !item.issue?.draft
  )
    return null;
  try {
    const lines = item.notes.split('\n');
    let i = 0;
    const take = label => {
      const line = lines[i++];
      if (!line?.startsWith(label)) throw new Error();
      return line.slice(label.length);
    };
    if (lines[i++] !== 'PAYMENT OFFER REVIEW — resident record v1') return null;
    const value = freshAffordability(take('Council: '));
    value.accountReference = take('Account reference: ');
    value.offerReference = take('Offer reference: ');
    value.offerDate = take('Offer date: ');
    const amount = label => {
      const text = take(label);
      return text === 'Not recorded' ? null : affordabilityParseMoney(text);
    };
    value.offeredPence = amount('Council offered payment (GBP): ');
    value.offeredFrequency = take('Council offered frequency: ');
    value.firstPaymentDate = take('First payment date on offer: ');
    value.proposalPence = amount('My optional proposal (GBP): ');
    value.proposalFrequency = take('My proposal frequency: ');
    value.adviserStep = take('Adviser step: ');
    value.adviserDate = take('Adviser contact or appointment date: ');
    const evidence = take('Evidence labels: ');
    value.evidence = evidence ? evidence.split(',') : [];
    value.deadline = take('Notice deadline: ');
    value.hearingDate = take('Hearing date: ');
    value.checkDate = take('Personal check date: ');
    return validAffordability(value) && affordabilityNotes(value) === item.notes
      ? value
      : null;
  } catch {
    return null;
  }
}
export function affordabilityDraft(value, councilName) {
  if (!validAffordability(value) || !affordabilityText(councilName, 100))
    throw new Error(
      'Check your payment offer and proposal before preparing a request.'
    );
  const lines = [
    `Dear ${councilName} Council Tax team,`,
    'I cannot manage the payment offer as it stands. Please explain the options for reviewing it and how I can provide an adviser-prepared budget through an\
 appropriate secure route.',
    `Council tax account: ${value.accountReference || 'not recorded'}. Offer reference: ${value.offerReference || 'not recorded'}; offer date:\
 ${value.offerDate || 'not recorded'}.`,
    `Payment shown in the offer: ${affordabilityMoneyLabel(value.offeredPence)}. Frequency: ${AFFORDABILITY_FREQUENCIES[value.offeredFrequency]}. First payment\
 date shown: ${value.firstPaymentDate || 'not recorded'}.`,
    value.proposalPence === null
      ? 'I have not entered an alternative amount. Please explain the options and what information you need; no affordable amount has been calculated here.'
      : `My own proposal for discussion is ${affordabilityMoneyLabel(value.proposalPence)} — ${AFFORDABILITY_FREQUENCIES[value.proposalFrequency]}. This is my\
 suggestion, not an affordability recommendation or an agreed arrangement. Please confirm whether you can accept it or what alternatives and information are\
 needed.`,
    `Debt-advice step recorded by me: ${AFFORDABILITY_ADVISER_STEPS[value.adviserStep]}${value.adviserDate ? '; date ' + value.adviserDate : ''}.`,
    'Please confirm in writing whether any recovery hold has actually been agreed, what it covers, its start/end dates and what I must do about the current\
 notice and payments. An enquiry, adviser appointment or acknowledgement does not confirm a hold or change an existing payment requirement.'
  ];
  if (value.deadline)
    lines.push(`Exact deadline copied from my notice: ${value.deadline}.`);
  if (value.hearingDate)
    lines.push(`Hearing date copied from my notice: ${value.hearingDate}.`);
  lines.push(
    `Records I can check with an adviser:\n${value.evidence.length ? value.evidence.map(key => '• ' + AFFORDABILITY_EVIDENCE[key]).join('\n') : 'No evidence\
 labels selected yet.'}\nNo documents or budget are attached to this draft.`,
    `Please confirm receipt and the next steps. Councilo has not assessed my finances, negotiated, paid or submitted this request.`
  );
  return lines.join('\n\n');
}
export function affordabilityCase(
  value,
  draft,
  existing,
  id,
  {reopen = false, event = null} = {}
) {
  if (
    !validAffordability(value) ||
    typeof draft !== 'string' ||
    !draft.trim() ||
    draft.length > 4000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft) ||
    typeof id !== 'string' ||
    !id ||
    id.length > 100 ||
    typeof reopen !== 'boolean'
  )
    throw new Error(
      'Review the payment offer and exact request before saving.'
    );
  if (
    existing &&
    (!affordabilityFromCase(existing) ||
      affordabilityFromCase(existing).councilId !== value.councilId ||
      existing.id !== id)
  )
    throw new Error(
      'The original preparation record changed or cannot be read safely. Keep its original notes before preparing a new case.'
    );
  if (existing?.status === 'Done' && value.checkDate && !reopen)
    throw new Error(
      'Reopen this completed case for follow-up, or clear the personal check date.'
    );
  const due =
    [value.deadline, value.hearingDate].filter(Boolean).sort()[0] ||
    value.checkDate;
  const facts = {
    kind: 'unaffordable-plan',
    intent: 'inquiry',
    what: 'I cannot manage the offered council tax payment plan. I need the options explained and a debt-advice handoff.',
    outcome:
      'Review the payment offer and confirm options and any actual recovery hold in writing.',
    contactDate: '',
    deadline: value.deadline,
    checkDate: value.checkDate,
    reference: '',
    confirmation: 'unsure',
    followUp: false,
    evidence: [],
    noticeStage: '',
    hearingDate: value.hearingDate
  };
  const result = {
    ...existing,
    id,
    type: 'affordability',
    title:
      existing?.title || 'Review an unaffordable council tax payment offer',
    status:
      existing?.status === 'Done' && reopen
        ? 'Needs you'
        : existing?.status || 'Draft',
    due,
    urgent:
      Boolean(value.deadline || value.hearingDate) || existing?.urgent === true,
    notes: affordabilityNotes(value),
    logs: existing?.logs || [],
    deadline: value.deadline,
    hearingDate: value.hearingDate,
    checkDate: value.checkDate,
    dateKind:
      due && due === value.hearingDate
        ? 'hearing'
        : due && due === value.deadline
          ? 'notice'
          : due
            ? 'check'
            : 'unknown',
    issue: {facts, draft}
  };
  return event ? affordabilityAppendEvent(result, event) : result;
}

export const AFFORDABILITY_EVENTS = {
  request: 'I sent a request for support',
  acknowledgement: 'I received an acknowledgement',
  decision: 'I received a council decision',
  arrangement: 'I received written agreement to an arrangement',
  hold: 'I received written confirmation of a recovery hold',
  'hold-ended': 'I received confirmation that a recorded hold ended',
  'benefit-request': 'I requested deductions from benefits',
  'benefit-confirmed': 'I received written confirmation of deductions'
};
const affordabilityEventPrefix = 'RECOVERY SUPPORT — resident event v1';
const affordabilityEventFields = [
  'id',
  'kind',
  'date',
  'accountReference',
  'recipient',
  'reference',
  'note',
  'amountPence',
  'frequency',
  'startDate',
  'endDate',
  'scope',
  'orderReference',
  'relatedId',
  'writtenConfirmed',
  'namedOrderConfirmed'
];
const affordabilityUUID = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
    value
  );
export function freshAffordabilityEvent(kind, date) {
  return {
    id: crypto.randomUUID(),
    kind,
    date,
    accountReference: '',
    recipient: '',
    reference: '',
    note: '',
    amountPence: null,
    frequency: 'unknown',
    startDate: '',
    endDate: '',
    scope: '',
    orderReference: '',
    relatedId: '',
    writtenConfirmed: false,
    namedOrderConfirmed: false
  };
}
function affordabilityEventValid(value) {
  if (
    !value ||
    Object.keys(value).sort().join(',') !==
      [...affordabilityEventFields].sort().join(',') ||
    !affordabilityUUID(value.id) ||
    !Object.hasOwn(AFFORDABILITY_EVENTS, value.kind) ||
    !value.date ||
    !affordabilityDate(value.date) ||
    !affordabilityText(value.accountReference, 30) ||
    !affordabilityText(value.recipient, 100) ||
    !value.recipient.trim() ||
    !affordabilityText(value.reference, 80) ||
    !affordabilityText(value.note, 400) ||
    !value.note.trim() ||
    !affordabilityText(value.scope, 240) ||
    !affordabilityText(value.orderReference, 80) ||
    !['startDate', 'endDate'].every(key => affordabilityDate(value[key])) ||
    !affordabilityMoney(value.amountPence) ||
    !Object.hasOwn(AFFORDABILITY_FREQUENCIES, value.frequency) ||
    typeof value.writtenConfirmed !== 'boolean' ||
    typeof value.namedOrderConfirmed !== 'boolean' ||
    !(value.relatedId === '' || affordabilityUUID(value.relatedId))
  )
    return false;
  if (
    ['arrangement', 'hold', 'benefit-confirmed', 'hold-ended'].includes(
      value.kind
    ) &&
    !value.writtenConfirmed
  )
    return false;
  if (
    value.kind !== 'arrangement' &&
    (value.amountPence !== null ||
      value.frequency !== 'unknown' ||
      value.startDate !== '')
  )
    return false;
  if (
    value.kind === 'arrangement' &&
    (value.amountPence === null) !== (value.frequency === 'unknown')
  )
    return false;
  if (value.kind !== 'hold' && (value.scope !== '' || value.endDate !== ''))
    return false;
  if (
    value.kind === 'benefit-request' &&
    (!value.namedOrderConfirmed ||
      !value.orderReference.trim() ||
      value.relatedId !== '')
  )
    return false;
  if (
    value.kind === 'benefit-confirmed' &&
    (!value.relatedId || !value.orderReference.trim())
  )
    return false;
  if (
    !['benefit-request', 'benefit-confirmed'].includes(value.kind) &&
    (value.orderReference !== '' || value.namedOrderConfirmed)
  )
    return false;
  if (value.kind !== 'benefit-request' && value.namedOrderConfirmed)
    return false;
  if (value.kind === 'hold-ended' && !value.relatedId) return false;
  if (
    !['benefit-confirmed', 'hold-ended'].includes(value.kind) &&
    value.relatedId !== ''
  )
    return false;
  return true;
}
function affordabilityEventLog(value) {
  if (!affordabilityEventValid(value))
    throw new Error(
      'Check the event details, the recipient and the actual confirmation. Do not turn a request or acknowledgement into an agreed arrangement or hold.'
    );
  const text = [
    affordabilityEventPrefix,
    `Event ID: ${value.id}`,
    `Event kind: ${value.kind}`,
    `Account at this event: ${value.accountReference}`,
    `Recipient / confirmer: ${value.recipient}`,
    `Reference: ${value.reference}`,
    `Actual event note: ${value.note}`,
    `Agreed amount (GBP): ${affordabilityDecimal(value.amountPence)}`,
    `Agreed frequency: ${value.frequency}`,
    `Agreed first payment date: ${value.startDate}`,
    `Confirmed hold scope: ${value.scope}`,
    `Confirmed hold end date: ${value.endDate}`,
    `Named liability order reference: ${value.orderReference}`,
    `Related event ID: ${value.relatedId}`,
    `Written confirmation checked: ${value.writtenConfirmed ? 'Yes' : 'No'}`,
    `Order names me — checked: ${value.namedOrderConfirmed ? 'Yes' : 'No'}`
  ].join('\n');
  if (text.length > 2000)
    throw new Error(
      'This event note is too long. Keep the original correspondence and shorten the note.'
    );
  return {date: value.date, text};
}
function affordabilityParseEvent(log) {
  if (!log?.text?.startsWith(affordabilityEventPrefix)) return null;
  try {
    const lines = log.text.split('\n');
    let index = 1;
    const take = label => {
      const line = lines[index++];
      if (!line?.startsWith(label)) throw new Error();
      return line.slice(label.length);
    };
    const id = take('Event ID: '),
      kind = take('Event kind: '),
      accountReference = take('Account at this event: '),
      recipient = take('Recipient / confirmer: '),
      reference = take('Reference: '),
      note = take('Actual event note: '),
      money = take('Agreed amount (GBP): '),
      frequency = take('Agreed frequency: '),
      startDate = take('Agreed first payment date: '),
      scope = take('Confirmed hold scope: '),
      endDate = take('Confirmed hold end date: '),
      orderReference = take('Named liability order reference: '),
      relatedId = take('Related event ID: '),
      written = take('Written confirmation checked: '),
      named = take('Order names me — checked: ');
    if (!['Yes', 'No'].includes(written) || !['Yes', 'No'].includes(named))
      return null;
    const value = {
      id,
      kind,
      date: log.date,
      accountReference,
      recipient,
      reference,
      note,
      amountPence:
        money === 'Not recorded' ? null : affordabilityParseMoney(money),
      frequency,
      startDate,
      endDate,
      scope,
      orderReference,
      relatedId,
      writtenConfirmed: written === 'Yes',
      namedOrderConfirmed: named === 'Yes'
    };
    return affordabilityEventValid(value) &&
      JSON.stringify(affordabilityEventLog(value)) === JSON.stringify(log)
      ? value
      : null;
  } catch {
    return null;
  }
}
export function affordabilityHistory(item) {
  return (item?.logs || [])
    .filter(log => log?.text?.startsWith(affordabilityEventPrefix))
    .map(affordabilityParseEvent);
}
export function validAffordabilityHistoryCase(item) {
  if (
    !item ||
    item.type !== 'affordability' ||
    !affordabilityFromCase(item) ||
    !Array.isArray(item.logs) ||
    item.logs.length > 200
  )
    return false;
  const events = affordabilityHistory(item);
  if (
    events.length > 20 ||
    events.some(event => !event) ||
    new Set(events.map(event => event.id)).size !== events.length
  )
    return false;
  const previous = new Map(),
    closed = new Set();
  for (const event of events) {
    if (
      event.kind.startsWith('benefit-') &&
      affordabilityFromCase(item).councilId !== 'southwark'
    )
      return false;
    if (event.relatedId) {
      const source = previous.get(event.relatedId),
        kind = event.kind === 'hold-ended' ? 'hold' : 'benefit-request';
      if (
        !source ||
        source.kind !== kind ||
        closed.has(source.id) ||
        event.date < source.date ||
        (kind === 'hold' && event.recipient !== source.recipient) ||
        event.accountReference !== source.accountReference ||
        (kind === 'benefit-request' &&
          event.orderReference !== source.orderReference)
      )
        return false;
      closed.add(source.id);
    }
    previous.set(event.id, event);
  }
  return true;
}
export function validAffordabilityHistoryUpdate(previous, next) {
  const before = affordabilityHistory(previous),
    after = affordabilityHistory(next);
  if (!before.length && !after.length) return true;
  if (
    !next ||
    !validAffordabilityHistoryCase(next) ||
    (previous && previous.type !== 'affordability')
  )
    return false;
  if (previous) {
    const old = affordabilityFromCase(previous),
      value = affordabilityFromCase(next);
    if (
      !old ||
      old.councilId !== value.councilId ||
      previous.id !== next.id ||
      next.logs.length < previous.logs.length ||
      previous.logs.some(
        (log, index) => JSON.stringify(log) !== JSON.stringify(next.logs[index])
      )
    )
      return false;
    if (
      after
        .slice(before.length)
        .some(event => event.accountReference !== value.accountReference)
    )
      return false;
  }
  return true;
}
export function affordabilityAppendEvent(
  item,
  event,
  now = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date())
) {
  if (event.accountReference !== affordabilityFromCase(item)?.accountReference)
    throw new Error(
      'The account reference changed. Review this case before recording an event.'
    );
  if (affordabilityHistory(item).length >= 20 || item.logs.length >= 200)
    throw new Error(
      'This case has reached its event or contact-history limit. Export it and start a separate follow-up; original history is retained.'
    );
  if (event.date > now)
    throw new Error(
      'Record the date this actually happened, not a future confirmation.'
    );
  const next = {...item, logs: [...item.logs, affordabilityEventLog(event)]};
  if (!validAffordabilityHistoryUpdate(item, next))
    throw new Error(
      'This event conflicts with recorded history, the named order or its recipient. Choose the exact earlier request or hold.'
    );
  return next;
}

export const AFFORDABILITY_PREPARATION = {
  offer: 'Council payment offer or refusal',
  bill: 'Current Council Tax bill',
  notices: 'Exact reminder, summons or recovery notices',
  'priority-debts':
    'List of priority debts to discuss privately with the adviser',
  'income-spending':
    'Income and spending information prepared privately for the adviser'
};
export const AFFORDABILITY_ADVICE_OUTCOMES = {
  'no-proposal': 'Reviewed together; no proposal recorded',
  'proposal-discussed': 'A proposal was discussed with the adviser',
  'more-work': 'More work or information is needed with the adviser'
};
const adviceUUID = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    value
  );
const adviceExact = (value, keys) =>
  Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key))
  );
const adviceSame = (a, b) =>
  JSON.stringify(a, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map(key => [key, value[key]])
        )
      : value
  ) ===
  JSON.stringify(b, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map(key => [key, value[key]])
        )
      : value
  );
const adviceEventKeys = [
  'id',
  'kind',
  'date',
  'accountReference',
  'organisation',
  'reference',
  'note',
  'outcome',
  'proposalPence',
  'proposalFrequency',
  'documentIds',
  'relatedReviewId'
];
export function freshAffordabilityAdvice() {
  return {version: 1, preparation: [], events: []};
}
export function validAffordabilityAdvice(value) {
  if (
    !adviceExact(value, ['version', 'preparation', 'events']) ||
    value.version !== 1 ||
    !Array.isArray(value.preparation) ||
    value.preparation.length > 5 ||
    new Set(value.preparation).size !== value.preparation.length ||
    value.preparation.some(
      key =>
        typeof key !== 'string' ||
        !Object.hasOwn(AFFORDABILITY_PREPARATION, key)
    ) ||
    !Array.isArray(value.events) ||
    value.events.length > 20
  )
    return false;
  const seen = new Map();
  for (const event of value.events) {
    if (
      !adviceExact(event, adviceEventKeys) ||
      !adviceUUID(event.id) ||
      seen.has(event.id) ||
      !['budget-reviewed', 'evidence-sent'].includes(event.kind) ||
      !event.date ||
      !affordabilityDate(event.date) ||
      !affordabilityText(event.accountReference, 30) ||
      !affordabilityText(event.organisation, 100) ||
      !event.organisation.trim() ||
      !affordabilityText(event.reference, 80) ||
      !affordabilityText(event.note, 800) ||
      !event.note.trim() ||
      typeof event.outcome !== 'string' ||
      !Object.hasOwn(AFFORDABILITY_ADVICE_OUTCOMES, event.outcome) ||
      !affordabilityMoney(event.proposalPence) ||
      typeof event.proposalFrequency !== 'string' ||
      !Object.hasOwn(AFFORDABILITY_FREQUENCIES, event.proposalFrequency) ||
      !Array.isArray(event.documentIds) ||
      event.documentIds.length > 3 ||
      new Set(event.documentIds).size !== event.documentIds.length ||
      event.documentIds.some(id => !adviceUUID(id))
    )
      return false;
    if (
      event.outcome === 'proposal-discussed'
        ? event.proposalPence === null || event.proposalFrequency === 'unknown'
        : event.proposalPence !== null || event.proposalFrequency !== 'unknown'
    )
      return false;
    if (event.kind === 'budget-reviewed') {
      if (event.relatedReviewId !== '') return false;
    } else {
      const original = seen.get(event.relatedReviewId);
      if (
        !original ||
        original.kind !== 'budget-reviewed' ||
        event.date < original.date ||
        event.accountReference !== original.accountReference ||
        event.outcome !== original.outcome ||
        event.proposalPence !== original.proposalPence ||
        event.proposalFrequency !== original.proposalFrequency ||
        !adviceSame(event.documentIds, original.documentIds) ||
        !event.documentIds.length
      )
        return false;
    }
    seen.set(event.id, event);
  }
  return true;
}
export function validAffordabilityAdviceUpdate(
  previous,
  next,
  accountReference,
  {allowInitialHistory = false} = {}
) {
  if (previous === undefined && next === undefined) return true;
  if (next === undefined)
    return Boolean(
      previous && validAffordabilityAdvice(previous) && !previous.events.length
    );
  if (
    !validAffordabilityAdvice(next) ||
    (previous !== undefined && !validAffordabilityAdvice(previous))
  )
    return false;
  if (previous === undefined && allowInitialHistory === true) return true;
  const before = previous?.events || [];
  if (
    next.events.length < before.length ||
    before.some((event, index) => !adviceSame(event, next.events[index]))
  )
    return false;
  return next.events
    .slice(before.length)
    .every(
      event =>
        typeof accountReference === 'string' &&
        event.accountReference === accountReference
    );
}
export function affordabilityAdviceDocumentRefs(previous, next) {
  return [
    ...new Set(
      (next?.events || [])
        .slice(previous?.events.length || 0)
        .flatMap(event => event.documentIds)
    )
  ];
}
export function appendAffordabilityAdviceEvent(
  record,
  event,
  accountReference,
  now = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date())
) {
  if (
    !validAffordabilityAdvice(record) ||
    !now ||
    !affordabilityDate(now) ||
    !event?.date ||
    !affordabilityDate(event.date) ||
    event.date > now
  )
    throw new Error(
      'Enter the actual past adviser-review or sending date. No review, agreement or sending is inferred.'
    );
  const next = {
    ...structuredClone(record),
    events: [...record.events, structuredClone(event)]
  };
  if (!validAffordabilityAdviceUpdate(record, next, accountReference))
    throw new Error(
      'Check the adviser outcome, current account and exact earlier review. Use at most three reviewed adviser-summary references. Existing history cannot be\
 replaced.'
    );
  return next;
}
export function affordabilityAdviceCase(value, existing) {
  const current = affordabilityFromCase(existing);
  if (
    !current ||
    !validAffordabilityAdviceUpdate(
      existing.affordabilityAdvice,
      value,
      current.accountReference
    )
  )
    throw new Error(
      'Open the current saved affordability case and keep its original adviser history.'
    );
  const logs = structuredClone(existing.logs || []);
  for (const event of value.events.slice(
    existing.affordabilityAdvice?.events.length || 0
  ))
    logs.push({
      date: event.date,
      text:
        event.kind === 'budget-reviewed'
          ? `Adviser budget review recorded by resident with ${event.organisation}. ${AFFORDABILITY_ADVICE_OUTCOMES[event.outcome]}. A proposal discussed is\
 not an accepted arrangement or a confirmed recovery hold. Adviser-summary references: ${event.documentIds.length}; no full budget stored.`
          : `Resident recorded sending ${event.documentIds.length} adviser-summary reference(s) to ${event.organisation}, linked to review\
 ${event.relatedReviewId}. Councilo did not send or verify receipt.`
    });
  if (logs.length > 200)
    throw new Error(
      'The case contact-history limit is reached. Nothing has been truncated.'
    );
  return {
    ...structuredClone(existing),
    logs,
    affordabilityAdvice: structuredClone(value)
  };
}
