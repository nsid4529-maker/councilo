// Import-free so the browser and encrypted workspace use the same money/history rules.
export const FLATMATE_MAX_LEDGERS = 10;
export const FLATMATE_MAX_CONTRIBUTIONS = 50;
export const FLATMATE_MAX_ENTRIES = 100;
export const FLATMATE_ALIASES = Object.freeze('ABCDEFGHIJKL'.split(''));
const flatmateHeaderKeys = [
  'label',
  'taxYear',
  'sourceKind',
  'sourceLabel',
  'sourceDate',
  'totalPence',
  'members'
];
const flatmateKeys = [
  'version',
  'id',
  ...flatmateHeaderKeys,
  'agreementConfirmed',
  'entries'
];
const flatmateExact = (value, required, optional = []) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  required.every(key => Object.hasOwn(value, key)) &&
  Object.keys(value).every(
    key => required.includes(key) || optional.includes(key)
  );
const flatmateText = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);
const flatmateUUID = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    value
  );
const flatmateDate = value =>
  typeof value === 'string' &&
  /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const flatmateYear = value =>
  typeof value === 'string' &&
  /^20\d{2}\/\d{2}$/.test(value) &&
  Number(value.slice(5)) === (Number(value.slice(0, 4)) + 1) % 100;
const flatmateMoney = value =>
  Number.isSafeInteger(value) && value >= 0 && value <= 1e9;
const flatmateCanonical = value =>
  JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map(key => [key, item[key]])
        )
      : item
  );
const flatmateSame = (a, b) => flatmateCanonical(a) === flatmateCanonical(b);
const flatmateToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

export function isValidFlatmateLedger(value) {
  if (
    !flatmateExact(value, flatmateKeys, ['departure']) ||
    value.version !== 1 ||
    !flatmateUUID(value.id) ||
    !flatmateText(value.label, 80) ||
    !value.label.trim() ||
    !flatmateYear(value.taxYear)
  )
    return false;
  if (
    !['copied-bill', 'estimate'].includes(value.sourceKind) ||
    !flatmateText(value.sourceLabel, 160) ||
    (value.sourceDate !== '' && !flatmateDate(value.sourceDate)) ||
    !flatmateMoney(value.totalPence) ||
    typeof value.agreementConfirmed !== 'boolean'
  )
    return false;
  if (
    value.sourceKind === 'copied-bill' &&
    (!value.sourceLabel.trim() || !value.sourceDate)
  )
    return false;
  if (
    !Array.isArray(value.members) ||
    value.members.length < 1 ||
    value.members.length > FLATMATE_ALIASES.length
  )
    return false;
  const aliases = new Set();
  let shares = 0;
  for (const member of value.members) {
    if (
      !flatmateExact(member, ['alias', 'sharePence']) ||
      !FLATMATE_ALIASES.includes(member.alias) ||
      aliases.has(member.alias) ||
      !flatmateMoney(member.sharePence)
    )
      return false;
    aliases.add(member.alias);
    shares += member.sharePence;
  }
  if (
    shares !== value.totalPence ||
    !Array.isArray(value.entries) ||
    value.entries.length > FLATMATE_MAX_ENTRIES ||
    (value.entries.length && !value.agreementConfirmed)
  )
    return false;
  const entries = new Map(),
    reversed = new Set();
  let contributions = 0;
  for (const entry of value.entries) {
    if (
      !flatmateExact(entry, [
        'id',
        'kind',
        'alias',
        'date',
        'amountPence',
        'reversesId'
      ]) ||
      !flatmateUUID(entry.id) ||
      entries.has(entry.id) ||
      !['contribution', 'reversal'].includes(entry.kind) ||
      !aliases.has(entry.alias) ||
      !flatmateDate(entry.date) ||
      !flatmateMoney(entry.amountPence) ||
      entry.amountPence === 0
    )
      return false;
    if (entry.kind === 'contribution') {
      if (
        entry.reversesId !== '' ||
        ++contributions > FLATMATE_MAX_CONTRIBUTIONS
      )
        return false;
    } else {
      const original = entries.get(entry.reversesId);
      if (
        !original ||
        original.kind !== 'contribution' ||
        reversed.has(original.id) ||
        original.alias !== entry.alias ||
        original.amountPence !== entry.amountPence ||
        entry.date < original.date
      )
        return false;
      reversed.add(original.id);
    }
    entries.set(entry.id, entry);
  }
  return value.departure === undefined || validFlatmateDeparture(value);
}
function validFlatmateDeparture(record) {
  const value = record.departure, year = Number(record.taxYear.slice(0, 4));
  if (
    !flatmateExact(value, ['alias', 'periodStart', 'leaveDate', 'periodEnd', 'beforeMembers', 'afterMembers', 'householdCaseId']) ||
    !record.agreementConfirmed || record.members.length < 2 ||
    !record.members.some(member => member.alias === value.alias) ||
    ![value.periodStart, value.leaveDate, value.periodEnd].every(flatmateDate) ||
    value.periodStart < `${year}-04-01` || value.periodEnd > `${year + 1}-03-31` ||
    value.periodStart >= value.leaveDate || value.leaveDate > value.periodEnd ||
    !(value.householdCaseId === '' || flatmateUUID(value.householdCaseId))
  ) return false;
  let total = 0;
  for (const members of [value.beforeMembers, value.afterMembers]) {
    if (!Array.isArray(members) || members.length !== record.members.length) return false;
    for (let index = 0; index < members.length; index++) {
      const member = members[index];
      if (!flatmateExact(member, ['alias', 'sharePence']) || member.alias !== record.members[index].alias ||
        !flatmateMoney(member.sharePence)) return false;
      total += member.sharePence;
    }
  }
  return total === record.totalPence && value.afterMembers.find(member => member.alias === value.alias).sharePence === 0;
}
export function reviseFlatmateDeparture(record, departure) {
  // shortcut: One departure per ledger; add revision chains when multiple departures need one shared history.
  if (!isValidFlatmateLedger(record) || !record.agreementConfirmed || record.departure)
    throw new Error('Use a confirmed private agreement without an existing departure split. Existing history stays unchanged.');
  const next = {...structuredClone(record), departure: structuredClone(departure)};
  if (!validFlatmateLedgerUpdate(record, next))
    throw new Error('Check the dates within this tax year and all period shares. Together they must match the original total; the leaving alias has £0 after.');
  return next;
}
export function validFlatmateDepartureLink(previous, next, cases, councilId) {
  if (previous?.departure || !next?.departure || next.departure.householdCaseId === '') return true;
  const progress = cases?.find(item => item.id === next.departure.householdCaseId)?.householdProgress;
  return Boolean(progress && ['newham', 'southwark'].includes(councilId) && progress.councilId === councilId &&
    progress.kind === 'discount-maintenance' && progress.action === 'household-change' && progress.householdStaying === true &&
    progress.changeDate === next.departure.leaveDate);
}
export function flatmateDeparturePeriods(record) {
  if (!isValidFlatmateLedger(record) || !record.departure) return [];
  const value = record.departure, end = new Date(`${value.leaveDate}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 1);
  return [
    {start: value.periodStart, end: end.toISOString().slice(0, 10), members: structuredClone(value.beforeMembers)},
    {start: value.leaveDate, end: value.periodEnd, members: structuredClone(value.afterMembers)}
  ];
}

export function isValidFlatmateLedgers(value) {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.length <= FLATMATE_MAX_LEDGERS &&
      value.every(isValidFlatmateLedger) &&
      new Set(value.map(item => item.id)).size === value.length)
  );
}

export function validFlatmateLedgerUpdate(previous, next) {
  if (next === undefined || next === null)
    return Boolean(
      previous && isValidFlatmateLedger(previous) && !previous.entries.length && !previous.departure
    );
  if (!isValidFlatmateLedger(next)) return false;
  if (previous === undefined || previous === null) return true;
  if (!isValidFlatmateLedger(previous) || previous.id !== next.id) return false;
  const changed = flatmateHeaderKeys.some(
    key => !flatmateSame(previous[key], next[key])
  );
  if (
    (previous.entries.length || previous.departure || next.departure) &&
    (changed || previous.agreementConfirmed !== next.agreementConfirmed)
  )
    return false;
  if (previous.departure && !flatmateSame(previous.departure, next.departure)) return false;
  if (
    next.entries.length < previous.entries.length ||
    previous.entries.some(
      (entry, index) => !flatmateSame(entry, next.entries[index])
    )
  )
    return false;
  return true;
}

export function createFlatmateLedger(input) {
  if (
    !flatmateExact(
      input,
      ['id', 'label', 'taxYear', 'sourceKind', 'totalPence', 'members'],
      ['sourceLabel', 'sourceDate', 'agreementConfirmed']
    )
  )
    throw new Error(
      'Check the private ledger details. Do not add names, contact details or account credentials.'
    );
  const value = {
    version: 1,
    sourceLabel: '',
    sourceDate: '',
    agreementConfirmed: false,
    ...structuredClone(input),
    entries: []
  };
  if (!isValidFlatmateLedger(value))
    throw new Error(
      'Use a valid tax year, labelled source, anonymous flatmates and whole-penny shares that add up to the total. A copied bill needs its source label and\
 date.'
    );
  return value;
}

export function updateFlatmateLedger(record, changes) {
  if (
    !isValidFlatmateLedger(record) ||
    !flatmateExact(changes, [], flatmateHeaderKeys)
  )
    throw new Error(
      'Check the ledger details before changing this private agreement.'
    );
  const next = {...structuredClone(record), ...structuredClone(changes)};
  if (flatmateHeaderKeys.some(key => !flatmateSame(record[key], next[key])))
    next.agreementConfirmed = false;
  if (!validFlatmateLedgerUpdate(record, next))
    throw new Error(
      record.entries.length
        ? 'This ledger already has recorded contributions. Keep its original agreement and create a separate ledger for a different period or allocation.'
        : 'The shares must add up exactly to the total, with a valid tax year and source.'
    );
  return next;
}

export function confirmFlatmateAgreement(record) {
  if (!isValidFlatmateLedger(record))
    throw new Error(
      'Check the private ledger before confirming the recorded agreement.'
    );
  return {...structuredClone(record), agreementConfirmed: true};
}

export function addFlatmateContribution(record, input, now = flatmateToday()) {
  if (!isValidFlatmateLedger(record) || !record.agreementConfirmed)
    throw new Error(
      'Review and confirm the private share agreement before recording a contribution.'
    );
  if (
    !flatmateExact(input, ['id', 'alias', 'date', 'amountPence']) ||
    !flatmateDate(now) ||
    !flatmateDate(input.date) ||
    input.date > now
  )
    throw new Error(
      'Enter the date the contribution actually happened; it cannot be in the future.'
    );
  if (
    record.entries.filter(entry => entry.kind === 'contribution').length >=
    FLATMATE_MAX_CONTRIBUTIONS
  )
    throw new Error(
      'This private ledger has reached its 50-contribution limit. Its history is kept and each original entry can still be reversed. Start a separate ledger\
 for further records.'
    );
  const next = structuredClone(record);
  next.entries.push({
    ...structuredClone(input),
    kind: 'contribution',
    reversesId: ''
  });
  if (!validFlatmateLedgerUpdate(record, next))
    throw new Error(
      'Choose a listed flatmate and a positive whole-penny amount. Each entry must have a new identifier.'
    );
  return next;
}

export function reverseFlatmateContribution(
  record,
  input,
  now = flatmateToday()
) {
  if (
    !isValidFlatmateLedger(record) ||
    !flatmateExact(input, ['id', 'entryId', 'date']) ||
    !flatmateDate(now) ||
    !flatmateDate(input.date) ||
    input.date > now
  )
    throw new Error(
      'Enter a valid date for this correction; it cannot be in the future.'
    );
  const original = record.entries.find(
    entry => entry.id === input.entryId && entry.kind === 'contribution'
  );
  if (!original) throw new Error('Choose an original contribution to reverse.');
  const next = structuredClone(record);
  next.entries.push({
    id: input.id,
    kind: 'reversal',
    alias: original.alias,
    date: input.date,
    amountPence: original.amountPence,
    reversesId: original.id
  });
  if (!validFlatmateLedgerUpdate(record, next))
    throw new Error(
      'An original contribution can be reversed once, in full, on or after its recorded date. The original entry stays in the history.'
    );
  return next;
}

export function flatmateBalances(record) {
  if (!isValidFlatmateLedger(record))
    throw new Error('This private ledger could not be checked.');
  const allocation = record.departure ? record.members.map((member, index) => ({
    alias: member.alias,
    sharePence: record.departure.beforeMembers[index].sharePence + record.departure.afterMembers[index].sharePence
  })) : record.members;
  const members = allocation.map(member => {
    const contributedPence = record.entries
      .filter(entry => entry.alias === member.alias)
      .reduce(
        (sum, entry) =>
          sum +
          (entry.kind === 'contribution'
            ? entry.amountPence
            : -entry.amountPence),
        0
      );
    return {
      ...member,
      contributedPence,
      remainingPence: member.sharePence - contributedPence
    };
  });
  const contributedPence = members.reduce(
    (sum, member) => sum + member.contributedPence,
    0
  );
  return {
    totalPence: record.totalPence,
    contributedPence,
    remainingPence: record.totalPence - contributedPence,
    members
  };
}
