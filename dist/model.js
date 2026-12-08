import {CASE_EXTENSION_KEYS, validCaseExtensions, validCaseExtensionUpdates} from './case-extensions.js';
import {
  validPaymentReceipt,
  paymentReceiptTaxYear
} from './payment-receipts.js';
import {isValidFormDrafts} from './form-drafts.js';
import {validStoredIssue} from './issues.js';
import {isValidHousehold} from './household.js';
import {
  isValidMovingWorkspace,
  isValidMovingTransition,
  movingReportTracks
} from './moving-model.js';
import {
  isValidFlatmateLedgers,
  validFlatmateLedgerUpdate,
  validFlatmateDepartureLink
} from './flatmate-ledger.js';
export const STATUSES = [
  'Draft',
  'Needs you',
  'Submitted',
  'Awaiting council',
  'Done'
];
export const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
export const escapeHTML = value =>
  String(value ?? '').replace(
    /[&<>"']/g,
    c =>
      ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]
  );
export const validDate = s =>
  typeof s === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;
export function addDays(date, days) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const dayDifference = (a, b) =>
  Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
export function moveTiming(date, rules, now = today()) {
  if (!validDate(date)) throw new Error('Enter a valid move date.');
  const available =
    rules.moveEarliestDaysBefore == null
      ? null
      : addDays(date, -rules.moveEarliestDaysBefore);
  const deadline =
    rules.moveReportWithinDays == null
      ? null
      : addDays(date, rules.moveReportWithinDays);
  return {
    available,
    deadline,
    wait: Boolean(available && now < available),
    overdue: Boolean(deadline && now > deadline)
  };
}
export function splitPennies(total, people) {
  if (
    !Number.isInteger(total) ||
    total < 0 ||
    !Number.isInteger(people) ||
    people < 1 ||
    people > 20
  )
    throw new Error('Invalid split.');
  return Array.from(
    {length: people},
    (_, i) => Math.floor(total / people) + (i < total % people ? 1 : 0)
  );
}
export const casePriority = c =>
  c.status === 'Done'
    ? 9
    : ['summons', 'enforcement'].includes(c.type)
      ? 0
      : c.urgent
        ? 1
        : c.deadline
          ? 2
          : c.type === 'refund'
            ? 3
            : 4;
export const orderedCases = items =>
  [...items].sort(
    (a, b) =>
      casePriority(a) - casePriority(b) ||
      (a.due || '9999').localeCompare(b.due || '9999')
  );
export const caseDateLabel = c =>
  c.dateKind === 'hearing'
    ? 'Hearing date'
    : c.dateKind === 'notice'
      ? 'Deadline on notice'
      : c.dateKind === 'check'
        ? 'Your next check'
        : 'Date to verify';
export function freshState(demo = true) {
  const date = today();
  return {
    version: 1,
    demo,
    council: 'newham',
    accounts: Object.fromEntries(
      ['newham', 'southwark'].map(id => [
        id,
        {
          profile: {
            adults: 1,
            tenure: demo ? 'tenant' : 'unknown',
            referenceReady: false,
            paperless: 'Not requested'
          },
          cases: demo
            ? [
                {
                  id: id + '-paperless',
                  type: 'paperless',
                  title: 'Switch to email bills',
                  status: 'Needs you',
                  due: '',
                  urgent: false,
                  notes: '',
                  logs: []
                },
                {
                  id: id + '-discount',
                  type: 'discount',
                  title: 'Check single person discount',
                  status: 'Draft',
                  due: addDays(date, 5),
                  urgent: false,
                  notes:
                    'Sample case: check whether only one adult is counted for council tax.',
                  logs: []
                }
              ]
            : [],
          payments: demo
            ? [
                {
                  id: id + '-pay-1',
                  date: addDays(date, -26),
                  amount: 16800,
                  paid: true,
                  year: '2026/27',
                  note: 'Sample instalment'
                },
                {
                  id: id + '-pay-2',
                  date: addDays(date, 4),
                  amount: 16800,
                  paid: false,
                  year: '2026/27',
                  note: 'Sample instalment'
                },
                {
                  id: id + '-pay-3',
                  date: addDays(date, 35),
                  amount: 16800,
                  paid: false,
                  year: '2026/27',
                  note: 'Sample instalment'
                }
              ]
            : []
        }
      ])
    )
  };
}
const exactKeys = (value, required, optional = []) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  required.every(key => Object.hasOwn(value, key)) &&
  Object.keys(value).every(
    key => required.includes(key) || optional.includes(key)
  );
const bounded = (value, max, required = false) =>
  typeof value === 'string' &&
  value.length <= max &&
  (!required || value.trim().length > 0) &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const optionalDate = value => value === '' || validDate(value);
const correspondenceIdsUnique = accounts => {
  const ids = Object.values(accounts).flatMap(account =>
    account.cases.flatMap(item =>
      [
        ...(item.correspondence?.entries || []),
        ...(item.correspondence?.complaint?.events || []),
        ...(item.arrearsTimeline?.entries || []),
        ...(item.evidenceChecklist?.events || [])
      ].map(entry => entry.id)
    )
  );
  return new Set(ids).size === ids.length;
};
export function isValidState(s) {
  return (
    exactKeys(s, ['version', 'demo', 'council', 'accounts'], ['moves']) &&
    s.version === 1 &&
    typeof s.demo === 'boolean' &&
    ['newham', 'southwark'].includes(s.council) &&
    exactKeys(s.accounts, ['newham', 'southwark']) &&
    ['newham', 'southwark'].every(id => {
      const a = s.accounts[id],
        p = a?.profile;
      return (
        exactKeys(
          a,
          ['profile', 'cases', 'payments'],
          ['ledgers', 'formDrafts']
        ) &&
        isValidFormDrafts(a.formDrafts, id) &&
        isValidFlatmateLedgers(a.ledgers) &&
        exactKeys(
          p,
          ['adults', 'tenure', 'referenceReady', 'paperless'],
          ['household', 'registrationStatus']
        ) &&
        Number.isInteger(p.adults) &&
        p.adults >= 1 &&
        p.adults <= 20 &&
        ['tenant', 'owner', 'individual', 'unknown'].includes(p.tenure) &&
        typeof p.referenceReady === 'boolean' &&
        ['Not requested', 'Requested', 'Confirmed'].includes(p.paperless) &&
        (p.household === undefined || isValidHousehold(p.household)) &&
        (p.registrationStatus === undefined ||
          ['not-started', 'waiting-for-bill', 'reference-ready'].includes(
            p.registrationStatus
          )) &&
        Array.isArray(a.cases) &&
        a.cases.length <= 500 &&
        new Set(a.cases.map(c => c?.id)).size === a.cases.length &&
        a.cases.every(
          c =>
            exactKeys(
              c,
              [
                'id',
                'type',
                'title',
                'status',
                'due',
                'urgent',
                'notes',
                'logs'
              ],
              [
                'issue',
                'deadline',
                'checkDate',
                'hearingDate',
                'dateKind',
                ...CASE_EXTENSION_KEYS
              ]
            ) &&
            bounded(c.id, 100, true) &&
            bounded(c.title, 120, true) &&
            bounded(c.type, 40, true) &&
            STATUSES.includes(c.status) &&
            typeof c.urgent === 'boolean' &&
            optionalDate(c.due) &&
            bounded(c.notes, 4000) &&
            ['deadline', 'checkDate', 'hearingDate'].every(
              key => c[key] === undefined || optionalDate(c[key])
            ) &&
            (c.dateKind === undefined ||
              ['notice', 'check', 'hearing', 'unknown'].includes(c.dateKind)) &&
            (c.issue === undefined || validStoredIssue(c.issue)) &&
            validCaseExtensions(c, id) &&
            Array.isArray(c.logs) &&
            c.logs.length <= 200 &&
            c.logs.every(
              l =>
                exactKeys(l, ['date', 'text']) &&
                bounded(l.text, 2000, true) &&
                validDate(l.date)
            )
        ) &&
        Array.isArray(a.payments) &&
        a.payments.length <= 1000 &&
        new Set(a.payments.map(p => p?.id)).size === a.payments.length &&
        a.payments.every(
          p =>
            exactKeys(
              p,
              ['id', 'date', 'amount', 'paid', 'year', 'note'],
              ['receipt']
            ) &&
            (!Object.hasOwn(p, 'receipt') ||
              (validPaymentReceipt(p.receipt) &&
                paymentReceiptTaxYear(p.year))) &&
            bounded(p.id, 100, true) &&
            validDate(p.date) &&
            Number.isSafeInteger(p.amount) &&
            p.amount > 0 &&
            p.amount <= 1000000000 &&
            typeof p.paid === 'boolean' &&
            bounded(p.year, 9, true) &&
            bounded(p.note, 120)
        )
      );
    }) &&
    correspondenceIdsUnique(s.accounts) &&
    new Set(
      Object.values(s.accounts).flatMap(account =>
        (account.ledgers || []).map(ledger => ledger.id)
      )
    ).size ===
      Object.values(s.accounts).reduce(
        (count, account) => count + (account.ledgers?.length || 0),
        0
      ) &&
    isValidMovingWorkspace(s.moves, s.accounts)
  );
}

// Retain resident-recorded events and private contributions across workspace saves.
// Explicit workspace deletion remains a separate operation.
export function isValidStateTransition(previous, next) {
  if (!isValidState(next) || (previous !== null && !isValidState(previous)))
    return false;
  for (const move of next.moves || []) {
    if (
      !(previous?.moves || []).some(item => item.id === move.id) &&
      !isValidMovingTransition(null, move)
    )
      return false;
  }
  for (const council of ['newham', 'southwark'])
    for (const item of next.accounts[council].cases)
      if (!(previous?.accounts[council].cases || []).some(old => old.id === item.id) &&
          !validCaseExtensionUpdates(undefined, item)) return false;
  for (const council of ['newham', 'southwark'])
    for (const ledger of next.accounts[council].ledgers || []) {
      const original = (previous?.accounts[council].ledgers || []).find(item => item.id === ledger.id);
      if (!validFlatmateDepartureLink(original, ledger, next.accounts[council].cases, council)) return false;
    }
  if (previous === null) return true;
  for (const council of ['newham', 'southwark'])
    for (const ledger of previous.accounts[council].ledgers || []) {
      const replacement = (next.accounts[council].ledgers || []).find(
        item => item.id === ledger.id
      );
      if (!validFlatmateLedgerUpdate(ledger, replacement)) return false;
    }
  for (const move of previous.moves || []) {
    const replacement = (next.moves || []).find(item => item.id === move.id);
    if (!replacement) {
      if (
        Object.values(movingReportTracks(move)).some(
          track => track.entries.length
        )
      )
        return false;
    } else if (!isValidMovingTransition(move, replacement)) return false;
  }
  for (const council of ['newham', 'southwark'])
    for (const item of previous.accounts[council].cases) {
      const nextCase = next.accounts[council].cases.find(
        candidate => candidate.id === item.id
      );
      if (!validCaseExtensionUpdates(item, nextCase)) return false;
    }
  return true;
}
