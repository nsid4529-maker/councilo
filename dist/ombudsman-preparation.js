import {COUNCILS} from './councils.js';
import {guidanceStatus} from './guidance-status.js';

const realDay = (value) =>
  typeof value === 'string' &&
  /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) &&
  value < '9999-01-01' &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export const ombudsmanToday = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type) => parts.find((part) => part.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};
export function isOmbudsmanPreparation(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === 2 &&
    value.version === 1 &&
    realDay(value.awarenessDate),
  );
}
export function validOmbudsmanPreparationUpdate(
  previous,
  next,
  {asOf = ombudsmanToday()} = {},
) {
  if (next === undefined) return true;
  if (!isOmbudsmanPreparation(next)) return false;
  if (JSON.stringify(previous) === JSON.stringify(next)) return true;
  return realDay(asOf) && next.awarenessDate <= asOf;
}
export function isOmbudsmanCheckDate(
  value,
  {asOf = ombudsmanToday()} = {},
) {
  return (
    realDay(asOf) &&
    realDay(value) &&
    value >= asOf &&
    value >= '2000-01-01' &&
    value <= '2100-12-31'
  );
}
export function ombudsmanTiming(
  councilId,
  awarenessDate,
  {asOf = ombudsmanToday()} = {},
) {
  const config = ['newham', 'southwark'].includes(councilId)
    ? COUNCILS[councilId].ombudsmanTiming
    : null;
  const status = guidanceStatus(config, {asOf});
  const result = {
    milestone: null,
    state: 'unknown',
    source: config?.source || null,
    checked: config?.checked || '',
    message:
      'Record when you first knew about the service problem; do not use today or the council reply date unless that is correct.',
    guidance:
      config?.note ||
      'Check the official Ombudsman guidance before relying on a time limit.',
  };
  if (
    !realDay(asOf) ||
    !status.current ||
    status.availability !== 'guidance-only' ||
    config?.months !== 12
  )
    return {
      ...result,
      state: 'needs-review',
      message:
        'Timing guidance needs a fresh check. Read the official guidance before relying on it.',
    };
  if (!awarenessDate) return result;
  if (!realDay(awarenessDate) || awarenessDate > asOf)
    return {
      ...result,
      state: 'invalid',
      message:
        'Enter a real date in the past or today, when you first knew about this problem.',
    };
  const [year, month, day] = awarenessDate.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year + 1, month, 0)).getUTCDate();
  const milestone = `${year + 1}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
  const passed = asOf >= milestone;
  return {
    ...result,
    milestone,
    state: passed ? 'at-or-beyond' : 'approaching',
    message: passed
      ? 'You are at or beyond the 12-month marker. Ask the Ombudsman promptly about your circumstances; late complaints may be considered.'
      : 'Act promptly and before this marker. It is a planning warning, not a guaranteed last day to complain.',
  };
}
