import {
  configuredKey,
  context,
  readRecord,
  writeRecord,
  readJSON,
  reply,
  fail,
  RequestError,
  exact,
  validRevision,
  readCouncilSnapshot,
  validDay
} from './vault.js';
import {validWorkspace} from './workspace.js';

const REMINDER_VERSION = '2026-12-04';
const REMINDER_LIMIT = 128 * 1024;
const REMINDER_CATEGORIES = ['payments', 'cases', 'post'];
const REMINDER_COUNCILS = ['newham', 'southwark'];
const BACKGROUND_CONSENT = '2026-12-04-pilot1';
const PILOT_CAPACITY = 20,
  OPERATOR_ATTEMPTS = 8,
  OPERATOR_DAILY_ATTEMPTS = 150;
const reminderAddDays = (day, offset) =>
  new Date(Date.parse(day + 'T12:00:00Z') + offset * 86400000)
    .toISOString()
    .slice(0, 10);
const reminderSelection = (value, allowed) =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= allowed.length &&
  new Set(value).size === value.length &&
  value.every(item => allowed.includes(item));
const reminderKeys = (value, required, optional = []) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  required.every(key => Object.hasOwn(value, key)) &&
  Object.keys(value).every(
    key => required.includes(key) || optional.includes(key)
  );
const reminderEncoder = new TextEncoder();
const reminderB64 = bytes =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const reminderUnb64 = text =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), char =>
    char.charCodeAt(0)
  );
const reminderDay = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);
const reminderId = async endpoint =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', reminderEncoder.encode(endpoint))
    ),
    byte => byte.toString(16).padStart(2, '0')
  ).join('');
const validDeviceId = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
const backgroundDevice = device =>
  device.backgroundConsentVersion === BACKGROUND_CONSENT;
const operatorScopes = env =>
  typeof env.REMINDER_OPERATOR_SCOPES === 'string' &&
  env.REMINDER_OPERATOR_SCOPES.split(',').length <= 5 &&
  env.REMINDER_OPERATOR_SCOPES.split(',').every(validDeviceId)
    ? env.REMINDER_OPERATOR_SCOPES.split(',')
    : [];
const backgroundAvailable = env =>
  env.REMINDERS_OPERATOR_ACTIVE === 'true' &&
  operatorScopes(env).length > 0 &&
  env.REMINDERS_SCHEDULE_ACTIVE === 'true' &&
  Boolean(pushConfig(env));
const emptyDirectory = () => ({
  members: [],
  cursor: '',
  lease: '',
  leaseUntil: 0,
  day: '',
  attempts: 0,
  lastRunAt: ''
});
const validDirectory = value =>
  exact(value, [
    'members',
    'cursor',
    'lease',
    'leaseUntil',
    'day',
    'attempts',
    'lastRunAt'
  ]) &&
  Array.isArray(value.members) &&
  value.members.length <= PILOT_CAPACITY &&
  value.members.every(
    member =>
      exact(member, ['userId', 'scope', 'token', 'pendingUntil']) &&
      typeof member.userId === 'string' &&
      member.userId.length > 0 &&
      member.userId.length <= 256 &&
      validDeviceId(member.scope) &&
      typeof member.token === 'string' &&
      member.token.length <= 80 &&
      Number.isFinite(member.pendingUntil)
  ) &&
  new Set(value.members.map(member => member.scope)).size ===
    value.members.length &&
  (value.cursor === '' || validDeviceId(value.cursor)) &&
  typeof value.lease === 'string' &&
  value.lease.length <= 80 &&
  Number.isFinite(value.leaseUntil) &&
  (value.day === '' || validDay(value.day)) &&
  Number.isSafeInteger(value.attempts) &&
  value.attempts >= 0 &&
  value.attempts <= OPERATOR_DAILY_ATTEMPTS &&
  typeof value.lastRunAt === 'string';
async function directoryContext(env) {
  const key = configuredKey(env);
  if (!key) fail(503, 'Encrypted reminder storage is unavailable.');
  return context(
    'background-reminder-pilot-v1',
    env,
    key,
    'reminder-directory'
  );
}
async function readDirectory(env) {
  const ctx = await directoryContext(env);
  return {ctx, ...(await readRecord(ctx, validDirectory, 64 * 1024))};
}
async function changeDirectory(env, change) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const {ctx, record: saved, revision} = await readDirectory(env),
      record = saved || emptyDirectory(),
      result = change(record);
    if (result === false) return false;
    try {
      await writeRecord(ctx, record, revision);
      return result;
    } catch (error) {
      if (!(error instanceof RequestError && error.status === 409)) throw error;
    }
  }
  fail(409, 'Background reminders are busy. Reopen settings and try again.');
}
async function reserveResident(env, userId, scope) {
  const token = crypto.randomUUID();
  await changeDirectory(env, record => {
    let member = record.members.find(item => item.scope === scope);
    if (!member) {
      if (record.members.length >= PILOT_CAPACITY)
        fail(
          409,
          'The background reminder pilot is full. This device was not added.'
        );
      member = {userId, scope, token, pendingUntil: 0};
      record.members.push(member);
    }
    member.token = token;
    member.pendingUntil = Date.now() + 60000;
    return true;
  });
  return token;
}
async function removeResident(env, scope, token) {
  if (!token) return;
  await changeDirectory(env, record => {
    const member = record.members.find(item => item.scope === scope);
    if (!member || member.token !== token) return false;
    record.members = record.members.filter(item => item.scope !== scope);
    return true;
  });
}
async function backgroundStatus(env, userId, record) {
  const available = backgroundAvailable(env),
    scope = await reminderId(userId);
  // Do not read the shared index on legacy installations with no pilot configuration.
  let directory = null;
  try {
    directory = operatorScopes(env).length
      ? (await readDirectory(env)).record
      : null;
  } catch {
    return {
      available: false,
      registered: false,
      consentVersion: BACKGROUND_CONSENT,
      capacity: PILOT_CAPACITY,
      lastRunAt: null
    };
  }
  return {
    available,
    registered: Boolean(
      record?.devices.some(backgroundDevice) &&
      directory?.members.some(
        member => member.scope === scope && member.userId === userId
      )
    ),
    consentVersion: BACKGROUND_CONSENT,
    capacity: PILOT_CAPACITY,
    lastRunAt: directory?.lastRunAt || null
  };
}
export function validPushEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      url.hash
    )
      return false;
    if (url.hostname === 'fcm.googleapis.com')
      return /^\/(fcm\/send|wp)\/[^/]+/.test(url.pathname);
    if (url.hostname === 'updates.push.services.mozilla.com')
      return /^\/wpush\/v[12]\/[^/]+/.test(url.pathname);
    if (url.hostname === 'web.push.apple.com') return url.pathname.length > 1;
    return (
      /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname) &&
      url.pathname.length > 1
    );
  } catch {
    return false;
  }
}
function pushConfig(env) {
  try {
    const jwk = JSON.parse(env.PUSH_VAPID_PRIVATE_JWK);
    if (
      jwk.kty !== 'EC' ||
      jwk.crv !== 'P-256' ||
      ![jwk.x, jwk.y, jwk.d].every(
        x => typeof x === 'string' && /^[A-Za-z0-9_-]{43}$/.test(x)
      )
    )
      return null;
    const raw = new Uint8Array(65);
    raw[0] = 4;
    raw.set(reminderUnb64(jwk.x), 1);
    raw.set(reminderUnb64(jwk.y), 33);
    return {jwk, publicKey: reminderB64(raw)};
  } catch {
    return null;
  }
}
const validReminderRecord = value =>
  reminderKeys(
    value,
    ['devices', 'consentVersion', 'lastDispatchAt'],
    ['rowSettings']
  ) &&
  value.consentVersion === REMINDER_VERSION &&
  typeof value.lastDispatchAt === 'string' &&
  Array.isArray(value.devices) &&
  value.devices.length <= 5 &&
  value.devices.every(
    device =>
      reminderKeys(
        device,
        [
          'id',
          'endpoint',
          'createdAt',
          'lastSentDay',
          'lastTestAt',
          'claim',
          'claimUntil'
        ],
        [
          'label',
          'councils',
          'categories',
          'sentWindows',
          'lastOutcome',
          'backgroundConsentVersion'
        ]
      ) &&
      validDeviceId(device.id) &&
      validPushEndpoint(device.endpoint) &&
      typeof device.createdAt === 'string' &&
      (device.lastSentDay === '' || validDay(device.lastSentDay)) &&
      Number.isFinite(device.lastTestAt) &&
      Number.isFinite(device.claimUntil) &&
      typeof device.claim === 'string' &&
      (!Object.hasOwn(device, 'label') ||
        (typeof device.label === 'string' &&
          device.label.length <= 60 &&
          !/[\u0000-\u001f]/.test(device.label))) &&
      (!Object.hasOwn(device, 'councils') ||
        reminderSelection(device.councils, REMINDER_COUNCILS)) &&
      (!Object.hasOwn(device, 'categories') ||
        reminderSelection(device.categories, REMINDER_CATEGORIES)) &&
      (!Object.hasOwn(device, 'sentWindows') ||
        (Array.isArray(device.sentWindows) &&
          device.sentWindows.length <= 64 &&
          device.sentWindows.every(
            window =>
              exact(window, ['key', 'day']) &&
              typeof window.key === 'string' &&
              window.key.length <= 100 &&
              validDay(window.day)
          ))) &&
      (!Object.hasOwn(device, 'lastOutcome') ||
        ['', 'sent', 'retryable', 'failed', 'uncertain'].includes(
          device.lastOutcome
        )) &&
      (!Object.hasOwn(device, 'backgroundConsentVersion') ||
        device.backgroundConsentVersion === BACKGROUND_CONSENT)
  ) &&
  (!Object.hasOwn(value, 'rowSettings') ||
    (Array.isArray(value.rowSettings) &&
      value.rowSettings.length <= 48 &&
      value.rowSettings.every(
        row =>
          exact(row, [
            'key',
            'council',
            'readingRevision',
            'status',
            'changedAt'
          ]) &&
          validDeviceId(row.key) &&
          REMINDER_COUNCILS.includes(row.council) &&
          validRevision(row.readingRevision) &&
          ['paid', 'outstanding', 'check'].includes(row.status) &&
          typeof row.changedAt === 'string'
      )));
const emptyReminders = () => ({
  devices: [],
  consentVersion: REMINDER_VERSION,
  lastDispatchAt: '',
  rowSettings: []
});
async function reminderRead(ctx) {
  return readRecord(ctx, validReminderRecord, REMINDER_LIMIT * 2);
}
async function reminderContext(userId, env) {
  const bytes = configuredKey(env);
  if (!bytes) fail(503, 'Encrypted reminder storage is unavailable.');
  return context(userId, env, bytes, 'payment-reminders');
}
async function reminderPlan(userId, env, settings, now = new Date()) {
  const today = reminderDay(now),
    rows = [],
    events = [],
    archivedAccounts = [];
  for (const council of REMINDER_COUNCILS) {
    const {record, history, revision} = await readCouncilSnapshot(
      userId,
      env,
      council
    );
    for (const archived of history) {
      if (
        archived.accountReference === record?.accountReference ||
        (Number.isSafeInteger(archived.allYearsBalancePence) &&
          archived.allYearsBalancePence <= 0)
      )
        continue;
      const scheduledDates = [
        ...new Set(
          archived.instalments
            .filter(row => row.amountPence > 0)
            .map(row => row.date)
        )
      ].sort();
      if (!scheduledDates.length) continue;
      archivedAccounts.push({
        key: await reminderId(
          JSON.stringify([
            council,
            archived.accountReference,
            archived.taxYear,
            archived.retrievedAt
          ])
        ),
        council,
        accountSuffix: archived.accountReference.slice(-4),
        taxYear: archived.taxYear,
        retrievedAt: archived.retrievedAt,
        scheduledDates,
        hasFutureDates: scheduledDates.some(date => date >= today)
      });
    }
    if (
      !record ||
      (Number.isSafeInteger(record.allYearsBalancePence) &&
        record.allYearsBalancePence <= 0)
    )
      continue;
    const stale =
      Date.parse(record.retrievedAt) < now.getTime() - 35 * 86400000;
    for (const row of record.instalments) {
      if (row.amountPence <= 0) continue;
      const key = await reminderId(
        JSON.stringify([
          council,
          record.accountReference,
          record.taxYear,
          row.date,
          row.amountPence,
          revision
        ])
      );
      const setting = (settings?.rowSettings || []).find(
        item => item.key === key && item.readingRevision === revision
      );
      const status = setting?.status || 'check';
      rows.push({
        key,
        council,
        date: row.date,
        amountPence: row.amountPence,
        readingRevision: revision,
        status,
        stale,
        balanceUnknown: !Number.isSafeInteger(record.allYearsBalancePence)
      });
      if (status === 'paid') continue;
      // A review prompt is never a claim that an original scheduled amount remains unpaid.
      for (const [kind, eventDate] of [
        ['before', reminderAddDays(row.date, -3)],
        ['due', row.date]
      ])
        events.push({
          council,
          category: 'payments',
          date: eventDate,
          key: `${council}:payments:${kind}:${eventDate}`
        });
    }
  }
  const ctx = await context(userId, env, configuredKey(env), 'workspace');
  const saved = await readRecord(
    ctx,
    value =>
      exact(value, ['workspace', 'consent', 'updatedAt']) &&
      validWorkspace(value.workspace) &&
      value.consent?.storage === true,
    512 * 1024
  );
  for (const council of REMINDER_COUNCILS)
    for (const item of saved.record?.workspace.accounts[council].cases || []) {
      if (item.status === 'Done') continue;
      const category = ['paperless', 'registration', 'post-check'].includes(
        item.type
      )
        ? 'post'
        : 'cases';
      const dates = [
        ...new Set(
          [
            item.deadline,
            item.hearingDate,
            item.due,
            item.checkDate,
            item.correspondence?.checkDate
          ].filter(validDay)
        )
      ];
      for (const due of dates)
        for (const [kind, date] of [
          ['before', reminderAddDays(due, -3)],
          ['due', due]
        ])
          events.push({
            council,
            category,
            date,
            key: `${council}:${category}:${kind}:${date}`
          });
    }
  return {
    rows,
    events: events.filter(
      event => event.date <= today && event.date >= reminderAddDays(today, -3)
    ),
    today,
    coverage: {mode: 'current-reading-only', archivedAccounts}
  };
}
function reminderWindows(plan, device) {
  const councils = device.councils || ['newham'],
    categories = device.categories || ['payments'];
  const events = plan.events.filter(
    event =>
      councils.includes(event.council) && categories.includes(event.category)
  );
  if (categories.includes('post')) {
    const created = reminderDay(new Date(device.createdAt)),
      elapsed = Math.floor(
        (Date.parse(plan.today) - Date.parse(created)) / 86400000
      ),
      cycle = Math.floor(elapsed / 30);
    if (cycle > 0) {
      const date = reminderAddDays(created, cycle * 30);
      if (date >= reminderAddDays(plan.today, -3))
        events.push({key: `post:${date}`, date});
    }
  }
  return [
    ...new Map(
      events.map(event => [event.key, {key: event.key, day: event.date}])
    ).values()
  ].filter(
    event => !(device.sentWindows || []).some(sent => sent.key === event.key)
  );
}
async function reminderStatus(ctx, userId, env) {
  const {record, revision} = await reminderRead(ctx),
    config = pushConfig(env),
    plan = await reminderPlan(userId, env, record);
  return {
    available: Boolean(config),
    scheduleActive: env.REMINDERS_SCHEDULE_ACTIVE === 'true',
    publicKey: config?.publicKey || null,
    identityScope: ctx.path.split('/').at(-1),
    deviceIds: (record?.devices || []).map(device => device.id),
    devices: (record?.devices || []).map(device => ({
      id: device.id,
      label: device.label || 'Previously enrolled device',
      councils: device.councils || ['newham'],
      categories: device.categories || ['payments'],
      lastSentDay: device.lastSentDay,
      lastOutcome: device.lastOutcome || '',
      createdAt: device.createdAt,
      backgroundConsent: backgroundDevice(device)
    })),
    background: await backgroundStatus(env, userId, record),
    coverage: plan.coverage,
    instalments: plan.rows,
    futureDates: [
      ...new Set(
        plan.rows
          .filter(row => row.status !== 'paid' && row.date >= plan.today)
          .map(row => row.date)
      )
    ].sort(),
    revision,
    lastDispatchAt: record?.lastDispatchAt || null,
    londonToday: plan.today,
    catchUpDays: 3,
    staleAfterDays: 35
  };
}
export async function sendEmptyPush(endpoint, env, origin, now = Date.now()) {
  if (!validPushEndpoint(endpoint))
    throw new Error('Unsupported push endpoint');
  const config = pushConfig(env);
  if (!config) throw new Error('Push configuration is unavailable');
  const audience = new URL(endpoint).origin;
  const header = reminderB64(
    reminderEncoder.encode(JSON.stringify({typ: 'JWT', alg: 'ES256'}))
  );
  const claims = reminderB64(
    reminderEncoder.encode(
      JSON.stringify({
        aud: audience,
        exp: Math.floor(now / 1000) + 3600,
        sub: origin
      })
    )
  );
  const key = await crypto.subtle.importKey(
    'jwk',
    config.jwk,
    {name: 'ECDSA', namedCurve: 'P-256'},
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    {name: 'ECDSA', hash: 'SHA-256'},
    key,
    reminderEncoder.encode(`${header}.${claims}`)
  );
  // No payload: the service worker supplies generic text; no tax data leaves Borough.
  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `vapid t=${header}.${claims}.${reminderB64(new Uint8Array(signature))}, k=${config.publicKey}`,
      TTL: '86400',
      Urgency: 'normal',
      Topic: 'borough-payment-reminder',
      'Content-Length': '0'
    }
  });
  return response.status;
}
async function updateReminderDevice(ctx, id, change) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const {record, revision} = await reminderRead(ctx);
    if (!record) return false;
    const device = record.devices.find(item => item.id === id);
    if (!device) return false;
    if (change(device, record) === false) return false;
    try {
      await writeRecord(ctx, record, revision);
      return record;
    } catch (error) {
      if (!(error instanceof RequestError && error.status === 409)) throw error;
    }
  }
  return false;
}
async function deliverToDevice(
  ctx,
  id,
  env,
  origin,
  {
    test = false,
    day = reminderDay(),
    windows = [],
    recheck = null,
    backgroundOnly = false,
    budget = null
  } = {}
) {
  if (budget && (budget.remaining <= 0 || Date.now() >= budget.deadline))
    return 'deferred';
  const now = Date.now(),
    claim = crypto.randomUUID();
  let endpoint = '';
  const claimed = await updateReminderDevice(ctx, id, device => {
    if (backgroundOnly && !backgroundDevice(device)) return false;
    if (
      device.claimUntil > now ||
      (!test && device.lastSentDay === day) ||
      (test && now - device.lastTestAt < 60000)
    )
      return false;
    device.claim = claim;
    device.claimUntil = now + 60000;
    if (test) device.lastTestAt = now;
    endpoint = device.endpoint;
  });
  if (!claimed) return 'skipped';
  // Reuse exactly the successfully claimed CAS snapshot. A final fresh read
  // below still fences revocation, choices and settlements after plan reads.
  const checkedRecord = claimed,
    current = checkedRecord?.devices.find(device => device.id === id);
  if (!current || current.claim !== claim) return 'skipped';
  if (backgroundOnly && !backgroundDevice(current)) {
    await updateReminderDevice(ctx, id, device => {
      if (device.claim === claim) {
        device.claim = '';
        device.claimUntil = 0;
      }
    });
    return 'skipped';
  }
  if (!test && recheck) {
    windows = await recheck(current, checkedRecord);
    if (!windows.length) {
      await updateReminderDevice(ctx, id, device => {
        if (device.claim === claim) {
          device.claim = '';
          device.claimUntil = 0;
        }
      });
      return 'skipped';
    }
  }
  const latestRecord = (await reminderRead(ctx)).record,
    latest = latestRecord?.devices.find(device => device.id === id);
  const choices = device =>
    JSON.stringify([
      device?.endpoint,
      device?.councils,
      device?.categories,
      device?.backgroundConsentVersion
    ]);
  if (
    !latest ||
    latest.claim !== claim ||
    choices(latest) !== choices(current) ||
    JSON.stringify(latestRecord.rowSettings) !==
      JSON.stringify(checkedRecord.rowSettings)
  ) {
    await updateReminderDevice(ctx, id, device => {
      if (device.claim === claim) {
        device.claim = '';
        device.claimUntil = 0;
      }
    });
    return 'skipped';
  }
  if (
    budget &&
    (budget.remaining <= 0 || Date.now() + 10000 > budget.deadline)
  ) {
    await updateReminderDevice(ctx, id, device => {
      if (device.claim === claim) {
        device.claim = '';
        device.claimUntil = 0;
      }
    });
    return 'deferred';
  }
  if (budget) budget.remaining--;
  let status = 0;
  try {
    status = await sendEmptyPush(endpoint, env, origin, now);
  } catch {}
  const sent = status >= 200 && status < 300,
    expired = status === 404 || status === 410;
  const updated = await updateReminderDevice(ctx, id, (device, record) => {
    if (device.claim !== claim) return false;
    if (expired) record.devices = record.devices.filter(item => item.id !== id);
    else {
      device.claim = '';
      device.claimUntil = 0;
      device.lastOutcome = sent
        ? 'sent'
        : status === 0 || status === 429 || status >= 500
          ? 'retryable'
          : 'failed';
      if (sent && !test) {
        device.lastSentDay = day;
        device.sentWindows = [
          ...new Map(
            [...(device.sentWindows || []), ...windows]
              .filter(window => window.day >= reminderAddDays(day, -7))
              .map(window => [window.key, window])
          ).values()
        ].slice(-64);
      }
    }
  });
  // An ambiguous network/storage failure may be retried; the provider topic and notification tag coalesce duplicates.
  return expired
    ? 'expired'
    : sent && updated
      ? 'sent'
      : sent
        ? 'uncertain'
        : status === 0 || status === 429 || status >= 500
          ? 'retryable'
          : 'failed';
}
export const reminderTools = [
  {
    name: 'send_due_payment_reminders',
    description:
      'Send generic council-payment reminders to this signed-in user’s explicitly enrolled devices, for explicitly consented council/payment-review, case and\
 post-check categories, with bounded missed-run recovery. No financial values or subscription endpoints are returned. Does not enrol devices, pay bills, read\
 council credentials or target another user. Safe to retry within delivery limits; daily/window markers reduce duplicates. Hosted scheduling and device receipt\
 must be verified separately.',
    inputSchema: {type: 'object', properties: {}, additionalProperties: false},
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  {
    name: 'reminder_caller_scope',
    description:
      'Return only this authenticated caller’s Site-scoped identity hash and whether it is configured as a background reminder operator. Reads no profile,\
 council account, workspace or document records.',
    inputSchema: {type: 'object', properties: {}, additionalProperties: false},
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  },
  {
    name: 'dispatch_consented_resident_reminders',
    description:
      'Restricted background operator: process a bounded batch of explicitly consenting residents and devices. Accepts no target identity or cursor. Returns\
 aggregate delivery counts and completion only, never resident details. Existing caller-only reminder tool is separate. Repeated calls resume the bounded pilot\
 sweep; do not exceed 20 calls per scheduled run. Configuration and provider acceptance do not prove device receipt.',
    inputSchema: {type: 'object', properties: {}, additionalProperties: false},
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  }
];
export async function dispatchPaymentReminders(
  userId,
  env,
  origin,
  now = new Date(),
  {backgroundOnly = false, budget = null} = {}
) {
  const ctx = await reminderContext(userId, env);
  if (env.REMINDERS_SCHEDULE_ACTIVE !== 'true' || !pushConfig(env))
    return {
      active: false,
      sent: 0,
      reason: 'Reminder scheduling is not active.'
    };
  const {record, revision} = await reminderRead(ctx);
  if (!record) return {active: true, sent: 0, enrolledDevices: 0, due: false};
  const plan = await reminderPlan(userId, env, record, now);
  record.lastDispatchAt = now.toISOString();
  try {
    await writeRecord(ctx, record, revision);
  } catch (error) {
    if (error instanceof RequestError && error.status === 409)
      return {active: true, sent: 0, retryable: 1};
    throw error;
  }
  const result = {
    active: true,
    due: false,
    enrolledDevices: record.devices.length,
    sent: 0,
    skipped: 0,
    expired: 0,
    retryable: 0,
    uncertain: 0,
    failed: 0,
    deferred: 0
  };
  for (const device of record.devices) {
    if (backgroundOnly && !backgroundDevice(device)) continue;
    if (budget && (budget.remaining <= 0 || Date.now() >= budget.deadline)) {
      result.deferred++;
      break;
    }
    const windows = reminderWindows(plan, device);
    if (!windows.length) continue;
    result.due = true;
    const outcome = await deliverToDevice(ctx, device.id, env, origin, {
      day: plan.today,
      windows,
      backgroundOnly,
      budget,
      recheck: async (current, claimedRecord) =>
        reminderWindows(
          await reminderPlan(userId, env, claimedRecord, now),
          current
        )
    });
    result[outcome]++;
  }
  return result;
}
export async function dispatchResidentReminders(operatorId, env, origin) {
  if (!operatorId) fail(401, 'Sign in to run background reminders.');
  const operatorScope = await reminderId(operatorId);
  if (!operatorScopes(env).includes(operatorScope))
    fail(403, 'This account is not a reminder operator.');
  if (!backgroundAvailable(env))
    return {
      active: false,
      complete: false,
      reason: 'Background reminder pilot is not configured.'
    };
  const now = Date.now(),
    day = reminderDay(new Date(now)),
    lease = crypto.randomUUID();
  const claimed = await changeDirectory(env, record => {
    if (record.leaseUntil > now) return false;
    if (record.day !== day) {
      record.day = day;
      record.attempts = 0;
    }
    if (record.attempts >= OPERATOR_DAILY_ATTEMPTS) return {limited: true};
    const allowance = Math.min(
      OPERATOR_ATTEMPTS,
      OPERATOR_DAILY_ATTEMPTS - record.attempts
    );
    record.attempts += allowance;
    record.lease = lease;
    record.leaseUntil = now + 60000;
    record.lastRunAt = new Date(now).toISOString();
    return {
      allowance,
      members: structuredClone(record.members).sort((a, b) =>
        a.scope.localeCompare(b.scope)
      ),
      cursor: record.cursor
    };
  });
  if (!claimed) return {active: true, complete: false, busy: true};
  if (claimed.limited) return {active: true, complete: false, limited: true};
  const result = {
    active: true,
    complete: false,
    processed: 0,
    sent: 0,
    skipped: 0,
    expired: 0,
    retryable: 0,
    uncertain: 0,
    failed: 0,
    deferred: 0
  };
  const budget = {remaining: claimed.allowance, deadline: now + 20000},
    members = claimed.members.filter(
      member => !claimed.cursor || member.scope > claimed.cursor
    );
  let cursor = claimed.cursor,
    finished = true;
  try {
    for (const member of members) {
      if (
        result.processed >= 4 ||
        budget.remaining <= 0 ||
        Date.now() >= budget.deadline
      ) {
        finished = false;
        break;
      }
      try {
        // The index is a discovery list, not consent. The current resident record remains authoritative.
        if ((await reminderId(member.userId)) !== member.scope)
          throw new Error('Invalid directory binding');
        const ctx = await reminderContext(member.userId, env),
          {record, revision} = await reminderRead(ctx);
        if (!record?.devices.some(backgroundDevice)) {
          if (member.pendingUntil <= Date.now()) {
            // Fence delayed enrolment's expected revision before pruning the exact reservation token.
            await writeRecord(ctx, record || emptyReminders(), revision);
            await removeResident(env, member.scope, member.token);
          }
        } else {
          const sent = await dispatchPaymentReminders(
            member.userId,
            env,
            origin,
            new Date(),
            {backgroundOnly: true, budget}
          );
          for (const key of [
            'sent',
            'skipped',
            'expired',
            'retryable',
            'uncertain',
            'failed',
            'deferred'
          ])
            result[key] += sent[key] || 0;
          if (sent.deferred) {
            finished = false;
            break;
          }
        }
      } catch {
        result.failed++;
      }
      cursor = member.scope;
      result.processed++;
    }
    result.complete = finished;
  } finally {
    await changeDirectory(env, record => {
      if (record.lease !== lease) return false;
      record.cursor = finished ? '' : cursor;
      record.lease = '';
      record.leaseUntil = 0;
      if (record.day === day)
        record.attempts = Math.max(0, record.attempts - budget.remaining);
      return true;
    });
  }
  return result;
}
export function reminderMcp(request, env) {
  return {
    tools: reminderTools,
    call: async (name, args) => {
      if (!reminderTools.some(tool => tool.name === name) || !exact(args, []))
        throw new RequestError(400, 'Invalid reminder arguments.');
      const userId = request.headers.get('oai-authenticated-user-id');
      if (!userId) fail(401, 'Sign in to manage reminders.');
      const scope = await reminderId(userId);
      const result =
        name === 'reminder_caller_scope'
          ? {
              identityScope: scope,
              operatorAuthorized: operatorScopes(env).includes(scope)
            }
          : name === 'dispatch_consented_resident_reminders'
            ? await dispatchResidentReminders(
                userId,
                env,
                new URL(request.url).origin
              )
            : await dispatchPaymentReminders(
                userId,
                env,
                new URL(request.url).origin
              );
      return {content: [{type: 'text', text: JSON.stringify(result)}]};
    }
  };
}
export async function handlePaymentReminders(request, env) {
  const url = new URL(request.url);
  if (
    ![
      '/api/payment-reminders',
      '/api/payment-reminders/test',
      '/api/payment-reminders/instalment'
    ].includes(url.pathname)
  )
    return null;
  try {
    const userId = request.headers.get('oai-authenticated-user-id');
    if (!userId) fail(401, 'Sign in to manage reminders.');
    if (url.search) fail(400, 'Unexpected reminder parameters.');
    const ctx = await reminderContext(userId, env),
      identityScope = ctx.path.split('/').at(-1);
    if (url.pathname === '/api/payment-reminders' && request.method === 'GET')
      return reply(await reminderStatus(ctx, userId, env));
    if (request.headers.get('origin') !== url.origin)
      fail(403, 'Request origin is not allowed.');
    const test = url.pathname.endsWith('/test'),
      rowChange = url.pathname.endsWith('/instalment');
    if (
      test || rowChange
        ? request.method !== 'POST'
        : !['PUT', 'DELETE'].includes(request.method)
    )
      fail(405, 'Method not allowed.');
    const body = await readJSON(request);
    if (body?.identityScope !== identityScope)
      return reply(
        {
          error: 'The signed-in account changed. Reopen reminders.',
          code: 'IDENTITY_CHANGED'
        },
        409
      );
    if (test) {
      if (
        !exact(body, ['deviceId', 'identityScope']) ||
        !validDeviceId(body.deviceId)
      )
        fail(400, 'Invalid reminder device.');
      const {record} = await reminderRead(ctx);
      if (!record?.devices.some(device => device.id === body.deviceId))
        fail(404, 'This device is not enrolled.');
      const outcome = await deliverToDevice(
        ctx,
        body.deviceId,
        env,
        url.origin,
        {test: true}
      );
      if (outcome === 'skipped')
        fail(429, 'Wait one minute before another test.');
      return reply(
        {outcome, identityScope},
        outcome === 'sent' ? 200 : outcome === 'expired' ? 410 : 503
      );
    }
    const {record: saved, revision} = await reminderRead(ctx),
      record = saved || emptyReminders();
    if (!validRevision(body?.revision) || body.revision !== revision)
      fail(409, 'Reminder settings changed. Reload and try again.');
    let reservation = null,
      priorMember = null;
    if (request.method === 'DELETE' && operatorScopes(env).length) {
      try {
        priorMember = (await readDirectory(env)).record?.members.find(
          member => member.scope === identityScope
        );
      } catch {
        /* Revocation must not depend on directory availability. */
      }
    }
    if (rowChange) {
      if (
        !exact(body, [
          'key',
          'status',
          'readingRevision',
          'confirmed',
          'revision',
          'identityScope'
        ]) ||
        body.confirmed !== true ||
        !['paid', 'outstanding', 'check'].includes(body.status)
      )
        fail(400, 'Confirm the exact instalment and reminder change.');
      const {rows} = await reminderPlan(userId, env, record),
        row = rows.find(
          row =>
            row.key === body.key && row.readingRevision === body.readingRevision
        );
      if (!row)
        fail(
          409,
          'The council reading changed. Review its latest instalments.'
        );
      const currentKeys = new Set(rows.map(row => row.key));
      record.rowSettings = (record.rowSettings || []).filter(
        item => currentKeys.has(item.key) && item.key !== row.key
      );
      record.rowSettings.push({
        key: row.key,
        council: row.council,
        readingRevision: row.readingRevision,
        status: body.status,
        changedAt: new Date().toISOString()
      });
    } else if (request.method === 'DELETE') {
      if (
        exact(body, ['all', 'revision', 'identityScope']) &&
        body.all === true
      )
        record.devices = [];
      else {
        if (
          !exact(body, ['deviceId', 'revision', 'identityScope']) ||
          !validDeviceId(body.deviceId)
        )
          fail(400, 'Invalid reminder device.');
        record.devices = record.devices.filter(
          device => device.id !== body.deviceId
        );
      }
    } else {
      if (
        !reminderKeys(
          body,
          ['endpoint', 'consent', 'revision', 'identityScope'],
          [
            'label',
            'councils',
            'categories',
            'backgroundConsent',
            'backgroundConsentVersion'
          ]
        ) ||
        body.consent !== true ||
        !validPushEndpoint(body.endpoint)
      )
        fail(
          400,
          'A supported device and explicit reminder consent are required.'
        );
      const joinBackground =
        Object.hasOwn(body, 'backgroundConsent') ||
        Object.hasOwn(body, 'backgroundConsentVersion');
      if (
        joinBackground &&
        (body.backgroundConsent !== true ||
          body.backgroundConsentVersion !== BACKGROUND_CONSENT)
      )
        fail(400, 'Confirm the current background reminder consent.');
      if (joinBackground && !backgroundAvailable(env))
        fail(
          503,
          'Background reminders are not configured. This device was not added.'
        );
      const councils = body.councils || ['newham'],
        categories = body.categories || ['payments'],
        label = body.label || 'My device';
      if (
        !reminderSelection(councils, REMINDER_COUNCILS) ||
        !reminderSelection(categories, REMINDER_CATEGORIES) ||
        typeof label !== 'string' ||
        label.length > 60 ||
        /[\u0000-\u001f]/.test(label)
      )
        fail(
          400,
          'Choose valid reminder categories, councils and device name.'
        );
      if (!pushConfig(env) || env.REMINDERS_SCHEDULE_ACTIVE !== 'true')
        fail(503, 'Reminder scheduling is not active yet.');
      const id = await reminderId(body.endpoint),
        existing = record.devices.find(device => device.id === id);
      if (existing && backgroundDevice(existing) && !joinBackground)
        fail(
          400,
          'Renew background reminder consent before changing this device.'
        );
      if (existing) {
        existing.label = label;
        existing.councils = councils;
        existing.categories = categories;
      } else {
        if (record.devices.length >= 5)
          fail(
            409,
            'Up to five devices can receive reminders. Remove a device first.'
          );
        record.devices.push({
          id,
          endpoint: body.endpoint,
          label,
          councils,
          categories,
          createdAt: new Date().toISOString(),
          lastSentDay: '',
          lastTestAt: 0,
          claim: '',
          claimUntil: 0,
          sentWindows: [],
          lastOutcome: ''
        });
      }
      if (joinBackground) {
        reservation = await reserveResident(env, userId, identityScope);
        record.devices.find(
          device => device.id === id
        ).backgroundConsentVersion = BACKGROUND_CONSENT;
      }
    }
    await writeRecord(ctx, record, revision);
    if (reservation) {
      const confirmed = await changeDirectory(env, directory => {
        const member = directory.members.find(
          item => item.scope === identityScope && item.userId === userId
        );
        if (!member || member.token !== reservation) return false;
        member.pendingUntil = 0;
        return true;
      });
      if (!confirmed)
        fail(
          409,
          'Background enrolment needs checking. Reopen reminder settings before retrying.'
        );
    }
    if (
      request.method === 'DELETE' &&
      !record.devices.some(backgroundDevice) &&
      priorMember
    ) {
      try {
        await removeResident(env, identityScope, priorMember.token);
      } catch {
        /* The dispatcher prunes stale entries; removed device consent remains authoritative. */
      }
    }
    return reply(await reminderStatus(ctx, userId, env));
  } catch (error) {
    return reply(
      {
        error:
          error instanceof RequestError
            ? error.message
            : 'Reminder request failed.'
      },
      error instanceof RequestError ? error.status : 500
    );
  }
}
