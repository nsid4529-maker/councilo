import {validDate, today, dayDifference} from './model.js';

// Council tax financial years start on 1 April, not the income-tax year boundary.
export function taxYearForDate(date = today()) {
  if (!validDate(date)) throw new Error('Enter a valid date for the tax year.');
  const year = Number(date.slice(0, 4)) - (date.slice(5) < '04-01' ? 1 : 0);
  return `${year}/${String(year + 1).slice(-2)}`;
}

export function councilReadingSummary(record, now = new Date()) {
  const londonDate = value =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(value);
  const readingDay = londonDate(new Date(record.retrievedAt));
  const currentDay = londonDate(now);
  // A receipt amount cannot establish which scheduled instalment it settled.
  const upcoming = record.instalments
    .filter(row => row.date >= readingDay)
    .map(row => ({...row, settlement: 'unknown'}));
  const past = record.instalments
    .filter(row => row.date < readingDay)
    .map(row => ({...row, settlement: 'unknown'}));
  const listedTotal =
    Math.max(0, record.arrearsPence) +
    upcoming.reduce((sum, row) => sum + row.amountPence, 0);
  return {
    readingDay,
    currentDay,
    upcoming,
    past,
    listedTotal,
    reconciles:
      record.arrearsPence !== null &&
      record.allYearsBalancePence !== null &&
      listedTotal === record.allYearsBalancePence,
    ageDays: Math.max(0, dayDifference(currentDay, readingDay)),
    hasPassedDates:
      upcoming.some(row => row.date < currentDay) ||
      Boolean(
        record.nextPayment &&
        record.nextPayment.date >= readingDay &&
        record.nextPayment.date < currentDay
      ),
    sourceMethod: 'manually-supplied',
    receipt: record.lastPayment,
    balancePence: record.allYearsBalancePence
  };
}
