const countdownDay = value =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

function countdownLondonDay(now) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const day = ['year', 'month', 'day']
    .map(type => parts.find(part => part.type === type).value)
    .join('-');
  return countdownDay(day) ? day : '';
}

// Display only: never derive a legal deadline, change liability, or schedule a notification.
export function noticeCountdown(
  input,
  {councilId, now = new Date(), source = ''} = {}
) {
  const value =
    input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const today = countdownLondonDay(now);
  const deadline = countdownDay(value.deadline) ? value.deadline : '';
  const conflictingDeadline = countdownDay(value.conflictingDeadline)
    ? value.conflictingDeadline
    : '';
  const result = {
    state: 'unknown',
    deadline,
    conflictingDeadline,
    today,
    days: null,
    label: 'Notice deadline not recorded',
    source:
      typeof source === 'string' && source.trim() && source.length <= 500
        ? source
        : 'Notice date source not recorded',
    context:
      `Checked for ${today || 'an unavailable date'} (Europe/London). Check the full notice for the amount, action and any time of day.`,
    warnings: [
      'Calendar dates are counted in Europe/London. This is not a confirmed countdown to loss of instalments.',
      'A passed date does not establish that money is unpaid, instalment rights are lost, or recovery is paused.',
      'This display does not enable desktop or phone notifications.'
    ]
  };
  const conflict = message => ({
    ...result,
    state: 'conflict',
    label: 'Check the notice dates before relying on a countdown',
    warnings: [message, ...result.warnings]
  });
  if (!['newham', 'southwark'].includes(councilId))
    return conflict(
      'Choose the council that issued this notice: Newham or Southwark.'
    );
  if (!today)
    return conflict(
      'The current date could not be checked. Verify the notice date yourself.'
    );
  for (const key of ['deadline', 'noticeDate', 'conflictingDeadline']) {
    if (
      value[key] !== undefined &&
      value[key] !== null &&
      value[key] !== '' &&
      !countdownDay(value[key])
    )
      return conflict(
        'A recorded notice date is invalid. Check the original notice before using it.'
      );
  }
  if (value.noticeDate && value.noticeDate > today)
    return conflict(
      'The notice is dated in the future. Check its date and the current date before using the countdown.'
    );
  if (deadline && value.noticeDate && deadline < value.noticeDate)
    return conflict(
      'The recorded deadline is before the notice date. Check which date and notice apply.'
    );
  if (conflictingDeadline && conflictingDeadline !== deadline)
    return conflict(
      'The notice and another saved record have different deadlines. Confirm which applies; neither has been replaced.'
    );
  if (!deadline) return result;
  if (value.deadlineReviewed !== true)
    return {
      ...result,
      state: 'unreviewed',
      label: 'Review this deadline against the notice',
      warnings: [
        'This date has not been confirmed against a reviewed notice.',
        ...result.warnings
      ]
    };
  const days =
    (Date.parse(deadline + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) /
    86400000;
  const count = Math.abs(days),
    unit = count === 1 ? 'calendar day' : 'calendar days';
  return {
    ...result,
    state: days < 0 ? 'past' : days === 0 ? 'today' : 'upcoming',
    days,
    label:
      days < 0
        ? `Notice deadline passed ${count} ${unit} ago`
        : days === 0
          ? 'Notice deadline is today'
          : `Notice deadline in ${count} ${unit}`
  };
}
