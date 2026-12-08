export const OVERLAP_DATE_LABELS = {
  moveOutDate: 'Actual departure from the old property',
  moveInDate: 'Actual move into the new property',
  oldTenancyEndDate: 'Old tenancy end',
  newTenancyStartDate: 'New tenancy start',
  oldOwnershipEndDate: 'Old ownership end',
  newOwnershipStartDate: 'New ownership start'
};
const overlapCouncils = ['newham', 'southwark'];
const overlapExact = (value, keys) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const overlapText = (value, maximum) =>
  typeof value === 'string' &&
  value.length <= maximum &&
  !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value);
const overlapDay = value =>
  typeof value === 'string' &&
  /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const overlapOptionalDay = value => value === '' || overlapDay(value);
const overlapYear = value =>
  value === '' ||
  (typeof value === 'string' &&
    /^20\d{2}\/20\d{2}$/.test(value) &&
    Number(value.slice(5)) === Number(value.slice(0, 4)) + 1);
const overlapBillKeys = [
  'councilId',
  'address',
  'accountReference',
  'taxYear',
  'periodFrom',
  'periodTo',
  'sourceLabel',
  'reviewed'
];

export function freshOverlapBills(councilId) {
  if (!overlapCouncils.includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    bills: [0, 1].map(() => ({
      councilId,
      address: '',
      accountReference: '',
      taxYear: '',
      periodFrom: '',
      periodTo: '',
      sourceLabel: '',
      reviewed: false
    })),
    dates: Object.fromEntries(
      Object.keys(OVERLAP_DATE_LABELS).map(key => [key, ''])
    ),
    draft: '',
    reviewed: false
  };
}

export function isOverlapBills(value, councilId) {
  return Boolean(
    overlapExact(value, ['version', 'bills', 'dates', 'draft', 'reviewed']) &&
    value.version === 1 &&
    Array.isArray(value.bills) &&
    value.bills.length === 2 &&
    value.bills.every(
      bill =>
        overlapExact(bill, overlapBillKeys) &&
        overlapCouncils.includes(bill.councilId) &&
        overlapText(bill.address, 300) &&
        overlapText(bill.accountReference, 30) &&
        !/[\r\n]/.test(bill.accountReference) &&
        overlapText(bill.sourceLabel, 160) &&
        overlapYear(bill.taxYear) &&
        overlapOptionalDay(bill.periodFrom) &&
        overlapOptionalDay(bill.periodTo) &&
        (!bill.periodFrom ||
          !bill.periodTo ||
          bill.periodFrom <= bill.periodTo) &&
        typeof bill.reviewed === 'boolean'
    ) &&
    overlapExact(value.dates, Object.keys(OVERLAP_DATE_LABELS)) &&
    Object.values(value.dates).every(overlapOptionalDay) &&
    overlapText(value.draft, 5000) &&
    typeof value.reviewed === 'boolean' &&
    (!value.reviewed ||
      (value.draft.trim() &&
        value.bills.every(bill => bill.reviewed && bill.address.trim()))) &&
    (councilId === undefined ||
      (overlapCouncils.includes(councilId) &&
        value.bills.some(bill => bill.councilId === councilId)))
  );
}

export function compareOverlapBills(value) {
  if (!isOverlapBills(value))
    throw new Error(
      'Check the bill dates, tax years and addresses; a billed period cannot end before it starts.'
    );
  const warnings = [
    'These are resident-reviewed printed periods, not a council liability decision. Overlap does not prove either bill is wrong.',
    'Departure, tenancy and ownership dates are different facts. No exemption, liability end, payment status or corrected balance is inferred.'
  ];
  const result = {
    state: 'unknown',
    from: '',
    to: '',
    days: null,
    warnings,
    timeline: []
  };
  for (const [index, bill] of value.bills.entries()) {
    for (const [field, label] of [
      ['periodFrom', 'billed period starts'],
      ['periodTo', 'billed period ends']
    ])
      if (bill[field])
        result.timeline.push({
          date: bill[field],
          label: `Bill ${index === 0 ? 'A' : 'B'} ${label}`
        });
  }
  for (const [key, label] of Object.entries(OVERLAP_DATE_LABELS))
    if (value.dates[key]) result.timeline.push({date: value.dates[key], label});
  result.timeline.sort((a, b) => a.date.localeCompare(b.date));
  if (value.bills.some(bill => !bill.reviewed))
    return {...result, state: 'needs-review'};
  if (
    value.bills.some(
      bill => !bill.address.trim() || !bill.periodFrom || !bill.periodTo
    )
  )
    return result;
  const [a, b] = value.bills;
  const address = text => text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (address(a.address) === address(b.address)) {
    warnings.push(
      'Both addresses look the same. Check whether these are different properties or revisions of one bill.'
    );
    return {...result, state: 'same-property'};
  }
  for (const bill of value.bills) {
    if (
      bill.taxYear &&
      (bill.periodFrom < bill.taxYear.slice(0, 4) + '-04-01' ||
        bill.periodTo > bill.taxYear.slice(5) + '-03-31')
    ) {
      warnings.push(
        'A billed period falls outside its recorded tax year. Check the actual printed period and year before comparing.'
      );
      return {...result, state: 'date-conflict'};
    }
  }
  if (
    a.councilId === b.councilId &&
    a.accountReference &&
    a.accountReference === b.accountReference
  )
    warnings.push(
      'Both bills use the same council account reference. Confirm that each bill belongs to the property shown.'
    );
  const from = a.periodFrom > b.periodFrom ? a.periodFrom : b.periodFrom;
  const to = a.periodTo < b.periodTo ? a.periodTo : b.periodTo;
  if (from > to) return {...result, state: 'no-overlap'};
  const days =
    (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) /
      86400000 +
    1;
  return {...result, state: 'overlap', from, to, days};
}

export function overlapBillsQuery(value, councilId) {
  if (!isOverlapBills(value, councilId))
    throw new Error(
      'Use a case for one of the councils that issued these bills and check the recorded fields.'
    );
  const comparison = compareOverlapBills(value);
  if (
    comparison.state === 'needs-review' ||
    value.bills.some(bill => !bill.address.trim())
  )
    throw new Error(
      'Check both bill/property associations and confirm the printed dates, leaving any unknown dates blank.'
    );
  const names = {newham: 'Newham', southwark: 'Southwark'};
  const lines = [
    `Subject: Please check the billed periods for two properties`,
    `Dear ${names[councilId]} Council Tax team,`,
    'Please explain the period billed on your account alongside the other bill below. I am not assuming that either bill is wrong.',
    ...value.bills.map(
      (bill, index) =>
        `Bill ${index === 0 ? 'A (old/first property)' : 'B (new/second property)'}:\n` +
        `Council: ${names[bill.councilId]}; property: ${bill.address}; account: ${bill.accountReference || 'not recorded'}; ` +
        `tax year: ${bill.taxYear || 'not recorded'}.\nPrinted billed period: ${bill.periodFrom || 'start unknown'} to ` +
        `${bill.periodTo || 'end unknown'} (both endpoints inclusive). Source I checked: ${bill.sourceLabel || 'not recorded'}.`
    ),
    comparison.state === 'overlap'
      ? `The two recorded periods overlap from ${comparison.from} to ${comparison.to}, inclusive (${comparison.days} calendar days).`
      : comparison.state === 'no-overlap'
        ? 'No calendar-day overlap appears between the two recorded periods; please explain any remaining concern about the billing.'
        : 'I cannot draw a reliable overlap comparison from these records. Please confirm any missing or conflicting billed-period details.',
    'Separately recorded moving facts:\n' +
      Object.entries(OVERLAP_DATE_LABELS)
        .map(([key, label]) => `${label}: ${value.dates[key] || 'unknown'}`)
        .join('\n'),
    'Please confirm the dates for which I am liable on your account, the basis used, and whether a revised or final bill is needed. ' +
      'Please explain how tenancy, ownership and actual occupation dates apply; do not treat my departure date alone as an agreed liability end.',
    'Please tell me what evidence you need and respond in writing. This query does not record a submission, appeal, exemption, payment or recovery hold.'
  ];
  const draft = lines.join('\n\n');
  if (draft.length > 5000)
    throw new Error(
      'The query is too long. Shorten the source descriptions; the original records have not changed.'
    );
  return draft;
}

export function overlapBillsCase(record, existing) {
  if (!existing || typeof existing.id !== 'string' || !isOverlapBills(record))
    throw new Error('Open an existing case and check the comparison first.');
  return {...structuredClone(existing), overlapBills: structuredClone(record)};
}
