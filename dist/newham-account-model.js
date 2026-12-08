const captureObject = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const captureKeys = (value, keys) =>
  captureObject(value) &&
  Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const captureText = (value, max) =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);
const captureDay = value =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const captureYear = value =>
  typeof value === 'string' &&
  /^\d{4}\/\d{4}$/.test(value) &&
  Number(value.slice(0, 4)) + 1 === Number(value.slice(5));
const captureAmount = value =>
  value === null || (Number.isSafeInteger(value) && Math.abs(value) <= 1e9);
const capturePayment = value =>
  value === null ||
  (captureKeys(value, ['date', 'amountPence']) &&
    captureDay(value.date) &&
    Number.isSafeInteger(value.amountPence) &&
    value.amountPence > 0 &&
    value.amountPence <= 1e9);
export function validNewhamProposal(value, now = Date.now()) {
  if (
    !captureKeys(value, [
      'accountReference',
      'address',
      'taxYear',
      'overall',
      'annual',
      'details',
      'instalments',
      'payments',
      'capturedAt'
    ]) ||
    !captureText(value.accountReference, 30) ||
    !captureText(value.address, 300) ||
    !captureYear(value.taxYear) ||
    typeof value.capturedAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(
      value.capturedAt
    ) ||
    !Number.isFinite(Date.parse(value.capturedAt)) ||
    Date.parse(value.capturedAt) > now + 5 * 60 * 1000 ||
    Date.parse(value.capturedAt) < now - 30 * 60 * 1000
  )
    return false;
  for (const [field, keys] of [
    [
      'overall',
      ['instalmentsDuePence', 'currentArrearsPence', 'outstandingPence']
    ],
    [
      'annual',
      [
        'broughtForwardPence',
        'liabilitiesPence',
        'paymentsPence',
        'balancePence'
      ]
    ]
  ])
    if (
      !captureKeys(value[field], keys) ||
      !Object.values(value[field]).every(captureAmount)
    )
      return false;
  if (
    !captureKeys(value.details, [
      'currentYearBalancePence',
      'allYearsBalancePence',
      'arrearsPence',
      'nextPayment',
      'lastPayment'
    ]) ||
    !['currentYearBalancePence', 'allYearsBalancePence', 'arrearsPence'].every(
      key => captureAmount(value.details[key])
    ) ||
    !capturePayment(value.details.nextPayment) ||
    !capturePayment(value.details.lastPayment)
  )
    return false;
  return (
    Array.isArray(value.instalments) &&
    value.instalments.length <= 24 &&
    value.instalments.every(v => v !== null && capturePayment(v)) &&
    new Set(value.instalments.map(v => v.date)).size ===
      value.instalments.length &&
    Array.isArray(value.payments) &&
    value.payments.length <= 200 &&
    value.payments.every(
      v =>
        captureKeys(v, ['date', 'description', 'amountPence']) &&
        captureDay(v.date) &&
        typeof v.description === 'string' &&
        v.description.length <= 160 &&
        !/[\u0000-\u001f\u007f]/.test(v.description) &&
        v.amountPence !== null &&
        captureAmount(v.amountPence)
    )
  );
}
export function newhamProposalToReading(
  proposal,
  {
    expectedAccountReference = null,
    expectedTaxYear = null,
    now = Date.now()
  } = {}
) {
  if (
    !validNewhamProposal(proposal, now) ||
    (expectedAccountReference !== null &&
      proposal.accountReference !== expectedAccountReference) ||
    (expectedTaxYear !== null && proposal.taxYear !== expectedTaxYear)
  )
    throw new Error(
      'The account reading is incomplete, stale or differs from the selected account/year. Read it again.'
    );
  const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(proposal.capturedAt)),
    y = Number(day.slice(0, 4)) - (day.slice(5, 10) < '04-01' ? 1 : 0),
    isCurrent = proposal.taxYear === `${y}/${y + 1}`,
    retrievedAt = new Date(proposal.capturedAt)
      .toISOString()
      .replace(/\.\d{3}Z$/, 'Z');
  return {
    council: 'newham',
    accountReference: proposal.accountReference,
    taxYear: proposal.taxYear,
    currentYearBalancePence:
      proposal.annual.balancePence ??
      (isCurrent ? proposal.details.currentYearBalancePence : null),
    allYearsBalancePence: proposal.details.allYearsBalancePence,
    arrearsPence: isCurrent
      ? (proposal.details.arrearsPence ?? proposal.overall.currentArrearsPence)
      : null,
    nextPayment: isCurrent
      ? structuredClone(proposal.details.nextPayment)
      : null,
    lastPayment: isCurrent
      ? structuredClone(proposal.details.lastPayment)
      : null,
    instalments: structuredClone(proposal.instalments),
    retrievedAt,
    source: 'newham-portal',
    capture: {method: 'resident-reviewed-capture', capturedAt: retrievedAt}
  };
}
export function capturedPdfFile(base64) {
  if (
    typeof base64 !== 'string' ||
    !base64.length ||
    base64.length > 13981016 ||
    base64.length % 4 !== 0 ||
    /[^A-Za-z0-9+/=]/.test(base64) ||
    !/^JVBERi0/.test(base64)
  )
    throw new Error(
      'The captured file was not a supported PDF. Download it manually and import the saved file.'
    );
  let binary;
  try {
    binary = atob(base64);
  } catch {
    throw new Error(
      'The captured PDF could not be decoded. Download it manually.'
    );
  }
  if (
    binary.length > 10 * 1024 * 1024 ||
    !binary.startsWith('%PDF-') ||
    btoa(binary) !== base64
  )
    throw new Error('The PDF is too large or invalid. Download it manually.');
  return new File(
    [Uint8Array.from(binary, char => char.charCodeAt(0))],
    'newham-captured-bill.pdf',
    {type: 'application/pdf'}
  );
}
