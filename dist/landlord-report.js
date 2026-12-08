// Preparation and resident contact records only; no council decision or submission.
export const LANDLORD_REPORT_FIELDS = {
  address: 300,
  postcode: 12,
  accountReference: 30,
  reportReference: 80,
  reportSummary: 1000,
  escalationReason: 1000,
  draft: 5000
};
export const LANDLORD_REPORT_DATES = [
  'tenancyStart',
  'tenancyEnd',
  'moveInDate',
  'moveOutDate',
  'reportDate',
  'checkDate'
];
const lrKeys = value => [
  'version',
  'councilId',
  'role',
  'reportChannel',
  'confirmation',
  'draftStage',
  ...Object.keys(LANDLORD_REPORT_FIELDS),
  ...LANDLORD_REPORT_DATES
];
const lrObject = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const lrText = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const lrDate = value =>
  typeof value === 'string' &&
  /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const lrToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
const lrChoice = (value, choices) =>
  typeof value === 'string' && choices.includes(value);
export function freshLandlordReport(councilId) {
  if (!['newham', 'southwark'].includes(councilId))
    throw new Error('Choose Newham or Southwark.');
  return {
    version: 1,
    councilId,
    role: 'landlord',
    reportChannel: 'unknown',
    confirmation: 'unknown',
    draftStage: 'chase',
    ...Object.fromEntries(
      [...Object.keys(LANDLORD_REPORT_FIELDS), ...LANDLORD_REPORT_DATES].map(
        key => [key, '']
      )
    )
  };
}
export function isValidLandlordReport(value) {
  return Boolean(
    lrObject(value) &&
    Object.keys(value).length === lrKeys().length &&
    lrKeys().every(key => Object.hasOwn(value, key)) &&
    value.version === 1 &&
    lrChoice(value.councilId, ['newham', 'southwark']) &&
    lrChoice(value.role, ['landlord', 'tenant']) &&
    lrChoice(value.reportChannel, [
      'unknown',
      'online',
      'email',
      'post',
      'phone',
      'landlord-told-me'
    ]) &&
    lrChoice(value.confirmation, [
      'unknown',
      'landlord-said-reported',
      'council-acknowledged'
    ]) &&
    lrChoice(value.draftStage, ['chase', 'complaint', 'review']) &&
    Object.entries(LANDLORD_REPORT_FIELDS).every(([key, max]) =>
      lrText(value[key], max)
    ) &&
    ['postcode', 'accountReference', 'reportReference'].every(
      key => !/[\r\n\t]/.test(value[key])
    ) &&
    LANDLORD_REPORT_DATES.every(
      key => value[key] === '' || lrDate(value[key])
    ) &&
    (!value.tenancyStart ||
      !value.tenancyEnd ||
      value.tenancyEnd >= value.tenancyStart) &&
    (!value.moveInDate ||
      !value.moveOutDate ||
      value.moveOutDate >= value.moveInDate)
  );
}
export function validLandlordReportUpdate(previous, next, now = lrToday()) {
  if (previous === undefined && next === undefined) return true;
  if (!isValidLandlordReport(next) || !lrDate(now)) return false;
  if (
    previous !== undefined &&
    (!isValidLandlordReport(previous) || previous.councilId !== next.councilId)
  )
    return false;
  return (
    !next.reportDate ||
    previous?.reportDate === next.reportDate ||
    next.reportDate <= now
  );
}
export function updateLandlordReport(previous, changes, now = lrToday()) {
  if (
    !isValidLandlordReport(previous) ||
    !lrObject(changes) ||
    Object.keys(changes).some(
      key => ['version', 'councilId'].includes(key) || !lrKeys().includes(key)
    )
  )
    throw new Error('Check the tenancy report details.');
  const next = {...structuredClone(previous), ...changes};
  if (!validLandlordReportUpdate(previous, next, now))
    throw new Error(
      'Check the dates and details. The report date must be when the report actually happened or was said to have happened.'
    );
  return next;
}
export function landlordEarlierComplaint(existing) {
  const complaint = existing?.correspondence?.complaint;
  if (complaint?.track !== 'service' || !Array.isArray(complaint.events))
    return null;
  return (
    [...complaint.events]
      .reverse()
      .find(event => event?.kind === 'sent' && event.stage === 'stage-1') ||
    null
  );
}
export function landlordReportDraft(value, existing = null) {
  if (!isValidLandlordReport(value) || !value.address.trim())
    throw new Error('Enter the property address before preparing a draft.');
  const earlier = landlordEarlierComplaint(existing);
  if (
    value.draftStage === 'review' &&
    (!earlier || !value.escalationReason.trim())
  )
    throw new Error(
      'Record the earlier stage-one council service complaint in this case and explain what remains unresolved before preparing a review request.'
    );
  const name = value.councilId === 'newham' ? 'Newham' : 'Southwark';
  const chases = (existing?.logs || []).filter(log =>
    log.text.startsWith('Tenancy report chase recorded by me.')
  );
  const lines = [
    `Subject: ${value.draftStage === 'chase' ? 'Follow up tenancy report' : value.draftStage === 'complaint' ? 'Council Tax service complaint: unanswered\
 tenancy report' : 'Request review of Council Tax service complaint'}`,
    `Dear ${name} Council Tax team,`,
    value.role === 'landlord'
      ? 'I am following up a tenancy report as the landlord.'
      : 'I am the tenant following up a report my landlord said they made.',
    `Property: ${value.address}${value.postcode ? ', ' + value.postcode : ''}.`,
    `Council Tax account: ${value.accountReference || 'not yet known'}.`,
    `Report date recorded by me: ${value.reportDate || 'not known'}. Report reference: ${value.reportReference || 'not known'}.`,
    `Reporting channel recorded by me: ${value.reportChannel === 'landlord-told-me' ? 'the landlord told me; I have not independently verified\
 sending' : value.reportChannel}.`,
    value.confirmation === 'council-acknowledged'
      ? 'I have recorded a council acknowledgement. This does not establish that the account or liability has been updated.'
      : value.confirmation === 'landlord-said-reported'
        ? 'The landlord says the report was made; council receipt has not been confirmed.'
        : 'I have not confirmed council receipt of this report.',
    ...[
      ['tenancyStart', 'Tenancy start'],
      ['tenancyEnd', 'Tenancy end'],
      ['moveInDate', 'Actual move in'],
      ['moveOutDate', 'Actual move out']
    ]
      .filter(([key]) => value[key])
      .map(([key, label]) => `${label}: ${value[key]}.`),
    ...(value.reportSummary.trim()
      ? ['Details recorded by me: ' + value.reportSummary.trim()]
      : []),
    ...(chases.length
      ? [
          `Most recent chase dates recorded by me: ${chases
            .slice(-5)
            .map(log => log.date)
            .join(
              ', '
            )}. Full notes and references for all ${chases.length} recorded chases remain in my contact history.`
        ]
      : []),
    ...(value.draftStage === 'review'
      ? [
          `My earlier stage-one service complaint was sent on ${earlier.date}; reference ${earlier.reference || 'not recorded'}.`,
          `Why I am requesting a review: ${value.escalationReason.trim()}`
        ]
      : []),
    value.draftStage === 'chase'
      ? 'Please confirm whether the report was received, whether any information is missing, and what happens next.'
      : value.draftStage === 'complaint'
        ? 'Please investigate the handling of this report, confirm its progress and explain the next steps under your service complaints process.'
        : 'Please review the handling of my complaint under the process in your response, or explain what I must do next if a review is not yet available.',
    'Please confirm the account and any revised bill in writing. I am not treating the landlord report, an acknowledgement or a complaint as a decision about\
 who is liable or as a pause in payment or recovery.',
    'I will provide any tenant identity details or supporting documents you require directly through your official channel.'
  ];
  const draft = lines.join('\n\n');
  if (draft.length > 5000)
    throw new Error(
      'This history is too long for one draft. Keep the existing history and shorten your summary before trying again.'
    );
  return draft;
}
export function landlordReportCase(
  record,
  existing = null,
  id = '',
  {chase = null, reopen = false, now = lrToday()} = {}
) {
  if (
    !validLandlordReportUpdate(existing?.landlordReport, record, now) ||
    typeof reopen !== 'boolean'
  )
    throw new Error('Check the tenancy report before saving.');
  if (existing && existing.type !== 'landlord-report')
    throw new Error('Use a separate tenancy-report follow-up case.');
  if (record.draftStage === 'review' && !landlordEarlierComplaint(existing))
    throw new Error(
      'Record the earlier stage-one council service complaint before preparing its review.'
    );
  if (existing?.status === 'Done' && record.checkDate && !reopen)
    throw new Error(
      'Reopen this case explicitly before adding a personal follow-up date.'
    );
  const logs = structuredClone(existing?.logs || []);
  if (chase !== null) {
    if (
      !lrObject(chase) ||
      Object.keys(chase).length !== 3 ||
      !['date', 'reference', 'note'].every(key => Object.hasOwn(chase, key)) ||
      !lrDate(chase.date) ||
      chase.date > now ||
      (record.reportDate && chase.date < record.reportDate) ||
      !lrText(chase.reference, 80) ||
      /[\r\n\t]/.test(chase.reference) ||
      !lrText(chase.note, 500) ||
      !record.address.trim() ||
      !record.draft.trim()
    )
      throw new Error(
        'Record a real chase date after the original report and review the saved draft first.'
      );
    const text = `Tenancy report chase recorded by me. Property: ${record.address}. Account: ${record.accountReference || 'unknown'}. Original report:\
 ${record.reportDate || 'unknown date'}; report reference: ${record.reportReference || 'not recorded'}. Tenancy start/end: ${record.tenancyStart || 'unknown'}\
 / ${record.tenancyEnd || 'unknown'}. Actual move in/out: ${record.moveInDate || 'unknown'} / ${record.moveOutDate || 'unknown'}. Confirmation recorded:\
 ${record.confirmation}. Report details: ${record.reportSummary || 'not recorded'}. Chase reference: ${chase.reference || 'not\
 recorded'}.${chase.note ? '\n' + chase.note : ''} No sending or council receipt was verified by Councilo.`;
    if (text.length > 2000)
      throw new Error(
        'This contact entry exceeds the history limit. Keep the original facts and shorten the optional chase note; nothing has been discarded.'
      );
    logs.push({date: chase.date, text});
  }
  return {
    ...structuredClone(existing || {}),
    id: existing?.id || id,
    type: 'landlord-report',
    title: existing?.title || 'Follow up an unanswered tenancy report',
    status: reopen ? 'Needs you' : existing?.status || 'Needs you',
    due:
      existing?.deadline || existing?.hearingDate
        ? existing.due ||
          [existing.deadline, existing.hearingDate].filter(Boolean).sort()[0]
        : record.checkDate,
    dateKind:
      existing?.deadline || existing?.hearingDate
        ? existing.dateKind || 'notice'
        : record.checkDate
          ? 'check'
          : 'unknown',
    checkDate: record.checkDate,
    urgent: Boolean(existing?.urgent),
    notes:
      existing?.notes ||
      'Landlord reporting, council acknowledgement and liability decisions are separate. This case prepares follow-up only; nothing is sent automatically.',
    logs,
    landlordReport: structuredClone(record)
  };
}
