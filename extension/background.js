import {
  isAppURL,
  isCouncilURL,
  jobAvailable,
  validPayload,
  startURL,
  TTL_MS,
  FACT_LIMITS
} from './policy.js';
const key = tabId => `move:${tabId}`;
const appEpochs = new Map(),
  captureTabEpochs = new Map(),
  appCaptureTabs = new Map();
const appEpoch = tabId => appEpochs.get(tabId) || 0;
const validContextId = value =>
  typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
async function contextCurrent(job) {
  job.contextFailure = 'CONTEXT_CHANGED';
  if (!validContextId(job.contextId) || job.appEpoch !== appEpoch(job.appTabId))
    return false;
  try {
    const tab = await chrome.tabs.get(job.appTabId);
    if (!isAppURL(tab.url)) return false;
    const current = await chrome.tabs.sendMessage(job.appTabId, {
      type: 'BOROUGH_CONTEXT_CHECK',
      identityScope: job.payload.identityScope,
      profileRevision: job.payload.profileRevision,
      ...(job.payload.moveContext ? {moveContext: job.payload.moveContext} : {})
    });
    if (current?.code) job.contextFailure = current.code;
    return (
      current?.contextId === job.contextId &&
      current.council === job.payload.council &&
      current.identityScope === job.payload.identityScope &&
      (job.payload.profileRevision === null ||
        current.profileRevision === job.payload.profileRevision) &&
      (!job.payload.moveContext ||
        JSON.stringify(current.moveContext) ===
          JSON.stringify(job.payload.moveContext)) &&
      job.appEpoch === appEpoch(job.appTabId)
    );
  } catch {
    return false;
  }
}
async function forget(tabId) {
  await chrome.storage.session.remove(key(tabId));
  await chrome.alarms.clear(key(tabId));
  await chrome.tabs
    .sendMessage(tabId, {type: 'BOROUGH_JOB_REVOKED'})
    .catch(() => {});
}
chrome.storage.session
  .setAccessLevel({accessLevel: 'TRUSTED_CONTEXTS'})
  .catch(() => {});
async function revokeApp(tabId) {
  appEpochs.set(tabId, appEpoch(tabId) + 1);
  const captured = appCaptureTabs.get(tabId) || new Set();
  appCaptureTabs.delete(tabId);
  await Promise.all(
    [...captured].map(id =>
      chrome.tabs
        .sendMessage(id, {type: 'BOROUGH_ACCOUNT_REVOKED', appTabId: tabId})
        .catch(() => {})
    )
  );
  const stored = await chrome.storage.session.get(null);
  await Promise.all(
    Object.entries(stored)
      .filter(
        ([name, job]) => /^move:\d+$/.test(name) && job.appTabId === tabId
      )
      .map(([name]) => forget(Number(name.slice(5))))
  );
}
chrome.tabs.onRemoved.addListener(tabId => {
  forget(tabId).catch(() => {});
  revokeApp(tabId).catch(() => {});
});
chrome.alarms.onAlarm.addListener(alarm => {
  if (/^move:\d+$/.test(alarm.name))
    forget(Number(alarm.name.slice(5))).catch(() => {});
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading' || change.url)
    captureTabEpochs.set(tabId, (captureTabEpochs.get(tabId) || 0) + 1);
  if (change.status === 'loading') revokeApp(tabId).catch(() => {});
  if (!change.url || change.url === 'about:blank') return;
  if (!isAppURL(change.url)) revokeApp(tabId).catch(() => {});
  chrome.storage.session
    .get(key(tabId))
    .then(async stored => {
      const job = stored[key(tabId)];
      if (job && !isCouncilURL(change.url, job.payload.council))
        await forget(tabId);
    })
    .catch(() => {});
});
const captureTypes = [
  'BOROUGH_ACCOUNT_TABS',
  'BOROUGH_ACCOUNT_READ',
  'BOROUGH_ACCOUNT_BILLS',
  'BOROUGH_ACCOUNT_BILL_READ'
];
const captureURL = raw => {
  try {
    const url = new URL(raw);
    return (
      url.origin === 'https://espws.necsws.com' &&
      url.pathname.startsWith('/ords/pwslive/') &&
      !url.username &&
      !url.password &&
      (!url.searchParams.has('la') ||
        url.searchParams.getAll('la').every(value => value === 'LBNEW'))
    );
  } catch {
    return false;
  }
};
async function handleCapture(message, sender) {
  const payload = message.payload,
    listing = message.type === 'BOROUGH_ACCOUNT_TABS',
    bill = message.type === 'BOROUGH_ACCOUNT_BILL_READ',
    keys = [
      'council',
      'identityScope',
      ...(listing
        ? []
        : ['tabId', 'expectedAccountReference', 'expectedTaxYear']),
      ...(bill ? ['id'] : [])
    ];
  const error = () => ({
    ok: false,
    error:
      'The council account selection or Councilo session changed. Select the account again.',
    code: 'CONTEXT_CHANGED'
  });
  if (
    !isAppURL(sender.url) ||
    !validContextId(message.contextId) ||
    !payload ||
    typeof payload !== 'object' ||
    Object.keys(payload).sort().join(',') !== keys.sort().join(',') ||
    payload.council !== 'newham' ||
    !/^[a-f0-9]{64}$/.test(payload.identityScope) ||
    (!listing &&
      (!Number.isInteger(payload.tabId) ||
        payload.tabId < 0 ||
        !(
          payload.expectedAccountReference === null ||
          (typeof payload.expectedAccountReference === 'string' &&
            /^[A-Za-z0-9 -]{1,30}$/.test(payload.expectedAccountReference))
        ) ||
        !(
          payload.expectedTaxYear === null ||
          (typeof payload.expectedTaxYear === 'string' &&
            /^\d{4}\/\d{4}$/.test(payload.expectedTaxYear))
        ))) ||
    (bill && !validContextId(payload.id))
  )
    return error();
  if (
    ['BOROUGH_ACCOUNT_BILLS', 'BOROUGH_ACCOUNT_BILL_READ'].includes(
      message.type
    ) &&
    !payload.expectedAccountReference
  )
    return error();
  const session = {
    payload: {
      council: 'newham',
      identityScope: payload.identityScope,
      profileRevision: null
    },
    contextId: message.contextId,
    appTabId: sender.tab.id,
    appEpoch: appEpoch(sender.tab.id)
  };
  if (!(await contextCurrent(session))) return error();
  if (listing) {
    const found = await chrome.tabs.query({
      url: 'https://espws.necsws.com/ords/pwslive/*'
    });
    if (!(await contextCurrent(session))) return error();
    return {
      ok: true,
      identityScope: payload.identityScope,
      tabs: found
        .filter(tab => Number.isInteger(tab.id) && captureURL(tab.url))
        .slice(0, 20)
        .map((tab, index) => ({
          tabId: tab.id,
          label: `Council portal tab ${index + 1}`
        }))
    };
  }
  const target = await chrome.tabs.get(payload.tabId);
  if (!target || !captureURL(target.url)) return error();
  const url = target.url,
    epoch = captureTabEpochs.get(target.id) || 0;
  if (!appCaptureTabs.has(sender.tab.id))
    appCaptureTabs.set(sender.tab.id, new Set());
  appCaptureTabs.get(sender.tab.id).add(target.id);
  const type = {
    BOROUGH_ACCOUNT_READ: 'BOROUGH_NEWHAM_READ',
    BOROUGH_ACCOUNT_BILLS: 'BOROUGH_NEWHAM_BILLS',
    BOROUGH_ACCOUNT_BILL_READ: 'BOROUGH_NEWHAM_BILL_READ'
  }[message.type];
  const result = await chrome.tabs.sendMessage(target.id, {
    type,
    payload,
    binding: {
      appTabId: sender.tab.id,
      contextId: message.contextId,
      identityScope: payload.identityScope
    }
  });
  const after = await chrome.tabs.get(target.id);
  if (
    !after ||
    after.url !== url ||
    (captureTabEpochs.get(target.id) || 0) !== epoch ||
    !(await contextCurrent(session))
  )
    return error();
  if (!result?.ok)
    return {
      ok: false,
      error:
        'The council page or bill could not be captured. Open the account view yourself, or download the bill and import the saved file.'
    };
  const allowed =
    message.type === 'BOROUGH_ACCOUNT_READ'
      ? ['ok', 'proposal']
      : message.type === 'BOROUGH_ACCOUNT_BILLS'
        ? ['ok', 'bills']
        : ['ok', 'pdfBase64', 'mime'];
  if (
    Object.keys(result).sort().join(',') !== allowed.sort().join(',') ||
    JSON.stringify(result).length > (bill ? 14000000 : 250000)
  )
    return error();
  return {...result, identityScope: payload.identityScope};
}
async function handle(message, sender) {
  if (
    sender.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    !Number.isInteger(sender.tab?.id) ||
    !message ||
    typeof message !== 'object'
  )
    return {status: 'error', message: 'Request not allowed.'};
  if (captureTypes.includes(message.type))
    return handleCapture(message, sender);
  if (message.type === 'BOROUGH_WORKSPACE_INVALIDATED') {
    if (!isAppURL(sender.url))
      return {status: 'error', message: 'Request not allowed.'};
    await revokeApp(sender.tab.id);
    return {status: 'stopped'};
  }
  if (['BOROUGH_MOVE_START', 'BOROUGH_AGENT_START'].includes(message.type)) {
    if (
      !isAppURL(sender.url) ||
      !validPayload(message.payload) ||
      !validContextId(message.contextId)
    )
      return {
        status: 'error',
        message: 'Check the confirmed moving details before starting.'
      };
    const start = startURL(message.payload);
    if (!start)
      return {
        status: 'unavailable',
        message:
          'This council’s form mapping is not yet verified. Use the official website manually.'
      };
    const epoch = appEpoch(sender.tab.id);
    const session = {
      payload: message.payload,
      appTabId: sender.tab.id,
      appEpoch: epoch,
      contextId: message.contextId
    };
    if (!(await contextCurrent(session)))
      return {
        status: 'unavailable',
        code: session.contextFailure,
        message: 'Councilo details changed. Review them and start again.'
      };
    const tab = await chrome.tabs.create({url: 'about:blank', active: true});
    try {
      if (epoch !== appEpoch(sender.tab.id))
        throw new Error('Workspace changed');
      const expiresAt = Date.now() + TTL_MS;
      await chrome.storage.session.set({
        [key(tab.id)]: {
          ...session,
          expiresAt,
          steps: 0,
          jobId: crypto.randomUUID()
        }
      });
      await chrome.alarms.create(key(tab.id), {when: expiresAt});
      if (epoch !== appEpoch(sender.tab.id) || !(await contextCurrent(session)))
        throw new Error('Workspace changed');
      await chrome.tabs.update(tab.id, {url: start});
      return {
        status: 'opened',
        message:
          'Council tab opened. Use Start in the Councilo panel, then review each step before continuing.'
      };
    } catch {
      await forget(tab.id);
      await chrome.tabs.remove(tab.id);
      return {
        status: 'error',
        code: session.contextFailure,
        message: 'Could not open the council form. No form was submitted.'
      };
    }
  }
  const tabId = sender.tab.id;
  const stored = await chrome.storage.session.get(key(tabId));
  const job = stored[key(tabId)];
  if (!job)
    return {status: 'unavailable', message: 'No active moving session.'};
  if (
    job.appEpoch !== appEpoch(job.appTabId) ||
    typeof job.jobId !== 'string' ||
    !jobAvailable(job, sender.url) ||
    !(await contextCurrent(job))
  ) {
    await forget(tabId);
    return {
      status: 'unavailable',
      code: job.contextFailure,
      message:
        'The moving session expired, changed workspace or left the supported form. Start again from Councilo.'
    };
  }
  const live = (await chrome.storage.session.get(key(tabId)))[key(tabId)];
  if (
    !live ||
    live.jobId !== job.jobId ||
    job.appEpoch !== appEpoch(job.appTabId) ||
    !jobAvailable(live, sender.url)
  )
    return {
      status: 'unavailable',
      message:
        'This helper session stopped or changed. Start again from Councilo.'
    };
  if (message.type === 'BOROUGH_JOB_GET') return {status: 'ready', job};
  if (message.type === 'BOROUGH_JOB_PLAN') {
    if (!job.payload.aiConsent)
      return {
        status: 'unavailable',
        message:
          'AI planning is not enabled. Verified field mapping remains available.'
      };
    if (
      !Array.isArray(message.fields) ||
      message.fields.length > 60 ||
      message.fields.some(
        field =>
          !field ||
          typeof field.id !== 'string' ||
          field.id.length > 80 ||
          typeof field.label !== 'string' ||
          field.label.length > 200 ||
          typeof field.type !== 'string' ||
          field.type.length > 30 ||
          Object.keys(field).some(k => !['id', 'label', 'type'].includes(k))
      )
    )
      return {status: 'error', message: 'This page cannot be planned safely.'};
    const appTab = await chrome.tabs.get(job.appTabId);
    if (!isAppURL(appTab.url))
      return {
        status: 'unavailable',
        message: 'Keep the originating Councilo tab open to use AI planning.'
      };
    const plan = await chrome.tabs.sendMessage(job.appTabId, {
      type: 'BOROUGH_PLAN_REQUEST',
      contextId: job.contextId,
      body: {
        council: job.payload.council,
        task: job.payload.task || 'moving',
        goal: job.payload.goal || '',
        facts: job.payload.facts,
        fields: message.fields,
        aiConsent: true,
        identityScope: job.payload.identityScope,
        profileRevision: job.payload.profileRevision,
        ...(job.payload.moveContext
          ? {moveContext: job.payload.moveContext}
          : {})
      }
    });
    const current = (await chrome.storage.session.get(key(tabId)))[key(tabId)];
    if (
      !current ||
      current.jobId !== job.jobId ||
      job.appEpoch !== appEpoch(job.appTabId) ||
      !jobAvailable(current, sender.url) ||
      !(await contextCurrent(current))
    ) {
      await forget(tabId);
      return {
        status: 'unavailable',
        message: 'The workspace session changed. Start again from Councilo.'
      };
    }
    const final = (await chrome.storage.session.get(key(tabId)))[key(tabId)];
    if (
      !final ||
      final.jobId !== job.jobId ||
      job.appEpoch !== appEpoch(job.appTabId) ||
      !jobAvailable(final, sender.url)
    )
      return {
        status: 'unavailable',
        message:
          'This helper session stopped or expired. Start again from Councilo.'
      };
    if (!plan || plan.status !== 'ready')
      return {
        status: 'unavailable',
        message:
          plan?.message ||
          'AI planning is unavailable. Use verified fields or continue manually.'
      };
    if (
      !Array.isArray(plan.mappings) ||
      plan.mappings.some(
        mapping =>
          !mapping ||
          !message.fields.some(field => field.id === mapping.fieldId) ||
          !Object.hasOwn(FACT_LIMITS, mapping.factKey) ||
          !Object.hasOwn(job.payload.facts, mapping.factKey)
      )
    )
      return {
        status: 'error',
        message: 'The plan contained unsupported field mappings.'
      };
    return {status: 'ready', mappings: plan.mappings};
  }
  if (message.type === 'BOROUGH_JOB_STOP') {
    await forget(tabId);
    return {status: 'stopped'};
  }
  return {status: 'error', message: 'Request not allowed.'};
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  handle(message, sender)
    .then(respond)
    .catch(() =>
      respond({
        status: 'error',
        message:
          'The helper could not complete this step. Nothing was submitted.'
      })
    );
  return true;
});
