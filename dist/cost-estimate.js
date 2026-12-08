export const COST_ESTIMATE_BANDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const costDay = value =>
  typeof value === 'string' &&
  /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const costDayNumber = value => Date.parse(value + 'T00:00:00.000Z') / 86400000;
const costToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
const costSource = (value, id) => {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      [id + '.gov.uk', 'www.' + id + '.gov.uk'].includes(url.hostname)
    );
  } catch {
    return false;
  }
};
export function costEstimateRates(council, taxYear, asOf) {
  if (
    !council ||
    !['newham', 'southwark'].includes(council.id) ||
    typeof taxYear !== 'string' ||
    !/^20\d{2}\/\d{2}$/.test(taxYear) ||
    Number(taxYear.slice(-2)) !== (Number(taxYear.slice(0, 4)) + 1) % 100 ||
    !costDay(asOf)
  )
    throw new Error('Choose Newham or Southwark and a published tax year.');
  const config = council.annualCharges,
    year = config?.years?.[taxYear],
    start = Number(taxYear.slice(0, 4));
  if (
    !config ||
    !costDay(config.checked) ||
    !costDay(config.reviewAfter) ||
    config.checked > asOf ||
    config.reviewAfter < asOf
  )
    throw new Error(
      'The published-rate check is overdue or unavailable. Check the official council rates; no estimate has been calculated.'
    );
  if (
    !year ||
    year.from !== `${start}-04-01` ||
    year.to !== `${start + 1}-03-31` ||
    !costDay(year.from) ||
    !costDay(year.to) ||
    !year.bands ||
    Object.keys(year.bands).length !== 8 ||
    !COST_ESTIMATE_BANDS.every(
      band =>
        Number.isSafeInteger(year.bands[band]) &&
        year.bands[band] > 0 &&
        year.bands[band] <= 1e9
    ) ||
    !costSource(year.source?.url, council.id) ||
    typeof year.source?.label !== 'string' ||
    !year.source.label.trim()
  )
    throw new Error(
      'Verified rates for this tax year are not available. Do not reuse another year’s figures.'
    );
  const yearDays = costDayNumber(year.to) - costDayNumber(year.from) + 1;
  if (![365, 366].includes(yearDays))
    throw new Error('The published tax-year dates could not be checked.');
  return {
    year,
    yearDays,
    checked: config.checked,
    reviewAfter: config.reviewAfter
  };
}
export function estimateCouncilTax(input, council, asOf) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).length !== 5 ||
    !['councilId', 'taxYear', 'band', 'from', 'to'].every(key =>
      Object.hasOwn(input, key)
    ) ||
    input.councilId !== council?.id ||
    typeof input.band !== 'string' ||
    !COST_ESTIMATE_BANDS.includes(input.band)
  )
    throw new Error(
      'Choose your council and a known property band. An unknown band cannot be estimated safely.'
    );
  const {year, yearDays, checked, reviewAfter} = costEstimateRates(
    council,
    input.taxYear,
    asOf
  );
  if (!costDay(input.from) || !costDay(input.to) || input.from > input.to)
    throw new Error(
      'Enter a valid first and last day to include. The last day cannot be earlier than the first.'
    );
  if (input.from < year.from || input.to > year.to)
    throw new Error(
      'Keep both dates inside the selected tax year. Calculate each published year separately; no future or past rate is guessed.'
    );
  const days = costDayNumber(input.to) - costDayNumber(input.from) + 1,
    annualPence = year.bands[input.band],
    amountPence = Math.floor((annualPence * days + yearDays / 2) / yearDays);
  return {
    kind: 'budget-estimate',
    councilId: input.councilId,
    taxYear: input.taxYear,
    band: input.band,
    from: input.from,
    to: input.to,
    days,
    yearDays,
    annualPence,
    amountPence,
    checked,
    reviewAfter,
    source: {...year.source},
    includesBothDates: true,
    rounding:
      'Annual charge × included days ÷ days in tax year; rounded once to the nearest penny.'
  };
}

// Pending-band tracking never feeds a guessed band or amount into the estimator.
export function freshPendingBand(councilId) {
  if (!['newham', 'southwark'].includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    address: '',
    postcode: '',
    bandState: 'unknown',
    reportedOn: '',
    reference: '',
    checkDate: ''
  };
}
export function validPendingBand(value, asOf) {
  const keys = [
      'version',
      'councilId',
      'address',
      'postcode',
      'bandState',
      'reportedOn',
      'reference',
      'checkDate'
    ],
    text = (value, max) =>
      typeof value === 'string' &&
      value.length <= max &&
      !/[\u0000-\u001f\u007f]/.test(value);
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    costDay(asOf) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key)) &&
    value.version === 1 &&
    ['newham', 'southwark'].includes(value.councilId) &&
    text(value.address, 300) &&
    text(value.postcode, 12) &&
    text(value.reference, 80) &&
    ['unknown', 'not-listed', 'council-pending', 'provisional'].includes(
      value.bandState
    ) &&
    (value.reportedOn === '' ||
      (costDay(value.reportedOn) && value.reportedOn <= asOf)) &&
    (value.checkDate === '' || costDay(value.checkDate))
  );
}
export function pendingBandDraft(value, asOf) {
  if (!validPendingBand(value, asOf))
    throw new Error(
      'Check the recorded contact date and optional property details. Leave unknown facts blank.'
    );
  const observation = {
    unknown:
      'I have not confirmed whether my property has an official Council Tax band.',
    'not-listed':
      'I could not find my property on the official band list; this may need checking.',
    'council-pending':
      'My records say the council told me the official band is pending. Please confirm the current position.',
    provisional:
      'I have a provisional band or notice but have not confirmed an official band. Please explain the notice and any later adjustment.'
  }[value.bandState];
  return [
    'Subject: New-build Council Tax band and first bill',
    `Dear ${value.councilId === 'newham' ? 'Newham' : 'Southwark'} Council Tax team,`,
    `Property: ${[value.address, value.postcode].filter(Boolean).join(', ') || '[add the property address]'}.`,
    observation,
    value.reportedOn
      ? `My recorded contact date is ${value.reportedOn}; reference ${value.reference || 'not provided'}. These are my records, not independent\
 proof of receipt.`
      : `I have no contact date recorded. Reference, if relevant: ${value.reference || 'not provided'}. Please check whether registration is complete.`,
    'Please confirm whether the property has been referred to the Valuation Office, what information is still needed and how I should follow up.',
    'Please explain the eventual billing period, any provisional notice and the payment options. I have not assumed an official band, amount,\
 liability start date, due date or a tax-free period.',
    'If I can afford to set money aside, please explain any budgeting guidance you can offer. Money I keep aside is not a council payment. I will\
 check any bill or notice and ask about its instructions.',
    'Prepared for review only; not sent by Councilo. No band, payment, bill or recovery hold is confirmed.'
  ].join('\n\n');
}
export function pendingBandCase(
  item,
  value,
  draft,
  preparedOn,
  caseId = item?.id,
  asOf = costToday()
) {
  if (
    !validPendingBand(value, preparedOn) ||
    !costDay(asOf) ||
    preparedOn > asOf ||
    typeof caseId !== 'string' ||
    !caseId.trim() ||
    caseId.length > 100 ||
    /[\u0000-\u001f\u007f]/.test(caseId) ||
    (item && (item.id !== caseId || !Array.isArray(item.logs))) ||
    typeof draft !== 'string' ||
    !draft.trim() ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft)
  )
    throw new Error(
      'Review the pending-band facts and keep the original case.'
    );
  const note = `Pending official band — resident record, not a bill or sent enquiry\n${draft}${value.checkDate ? `\nPersonal check date:\
 ${value.checkDate}; not a council deadline.` : ''}`;
  if (note.length > 2000)
    throw new Error(
      'This note is too long. Shorten the wording or keep a copy; nothing was discarded.'
    );
  const next = item
    ? structuredClone(item)
    : {
        id: caseId,
        type: 'pending-band',
        title: 'New build: check the pending official band',
        status: 'Needs you',
        due: value.checkDate,
        checkDate: value.checkDate,
        dateKind: value.checkDate ? 'check' : 'unknown',
        urgent: false,
        notes:
          'Official band, amount, liability dates and payment schedule remain unconfirmed. Follow up with the council; no bill or payment was created.',
        logs: []
      };
  if (!next.logs.some(log => log.text === note)) {
    if (next.logs.length >= 200)
      throw new Error(
        'This case history is full. Keep a copy; nothing was discarded.'
      );
    next.logs.push({date: preparedOn, text: note});
  }
  return next;
}
