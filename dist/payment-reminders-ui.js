import {escapeHTML as escape, validDate, addDays} from './model.js';

const endpoint = '/api/payment-reminders';
const backgroundConsentVersion = '2026-12-04-pilot1';
const date = value =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(value + 'T12:00:00Z'));
const deviceId = async subscription =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(subscription.endpoint)
      )
    ),
    byte => byte.toString(16).padStart(2, '0')
  ).join('');
const keyBytes = key =>
  Uint8Array.from(
    atob(key.replaceAll('-', '+').replaceAll('_', '/')),
    character => character.charCodeAt(0)
  );
const sameChoices = (a, b) =>
  Array.isArray(a) &&
  a.length === b.length &&
  b.every(value => a.includes(value));
const enrolledAs = (status, id, label, categories, councils) =>
  status.background?.registered === true &&
  status.devices?.some(
    device =>
      device.id === id &&
      device.label === label &&
      device.backgroundConsent === true &&
      sameChoices(device.categories, categories) &&
      sameChoices(device.councils, councils)
  );
function validBackground(value) {
  return (
    value === undefined ||
    (value &&
      typeof value.available === 'boolean' &&
      typeof value.registered === 'boolean' &&
      value.consentVersion === backgroundConsentVersion &&
      value.capacity === 20 &&
      (value.lastRunAt === null ||
        (typeof value.lastRunAt === 'string' &&
          Number.isFinite(Date.parse(value.lastRunAt)))))
  );
}
function validCoverage(value) {
  return (
    value === undefined ||
    (value &&
      value.mode === 'current-reading-only' &&
      Array.isArray(value.archivedAccounts) &&
      value.archivedAccounts.length <= 20 &&
      value.archivedAccounts.every(
        item =>
          /^[a-f0-9]{64}$/.test(item.key) &&
          ['newham', 'southwark'].includes(item.council) &&
          typeof item.accountSuffix === 'string' &&
          item.accountSuffix.length <= 4 &&
          /^\d{4}\/\d{4}$/.test(item.taxYear) &&
          typeof item.retrievedAt === 'string' &&
          Number.isFinite(Date.parse(item.retrievedAt)) &&
          typeof item.hasFutureDates === 'boolean' &&
          Array.isArray(item.scheduledDates) &&
          item.scheduledDates.length <= 24 &&
          item.scheduledDates.every(validDate)
      ))
  );
}
function validStatus(value) {
  return (
    value &&
    typeof value.available === 'boolean' &&
    typeof value.scheduleActive === 'boolean' &&
    validBackground(value.background) &&
    validCoverage(value.coverage) &&
    /^[a-f0-9]{64}$/.test(value.identityScope) &&
    (value.publicKey === null || typeof value.publicKey === 'string') &&
    Array.isArray(value.deviceIds) &&
    value.deviceIds.length <= 5 &&
    value.deviceIds.every(id => /^[a-f0-9]{64}$/.test(id)) &&
    Array.isArray(value.devices) &&
    value.devices.length <= 5 &&
    value.devices.every(
      device =>
        value.deviceIds.includes(device.id) &&
        typeof device.label === 'string' &&
        (device.backgroundConsent === undefined ||
          typeof device.backgroundConsent === 'boolean') &&
        Array.isArray(device.categories) &&
        Array.isArray(device.councils)
    ) &&
    Array.isArray(value.instalments) &&
    value.instalments.length <= 48 &&
    value.instalments.every(
      row =>
        /^[a-f0-9]{64}$/.test(row.key) &&
        ['newham', 'southwark'].includes(row.council) &&
        validDate(row.date) &&
        Number.isSafeInteger(row.amountPence) &&
        ['paid', 'outstanding', 'check'].includes(row.status)
    ) &&
    Array.isArray(value.futureDates) &&
    value.futureDates.length <= 48 &&
    value.futureDates.every(validDate) &&
    (value.revision === null || typeof value.revision === 'string') &&
    validDate(value.londonToday)
  );
}
async function request(method = 'GET', body, path = endpoint) {
  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      ...(body
        ? {
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body)
          }
        : {})
    });
  } catch {
    throw new Error(
      'The reminder server could not be reached. Reopen this panel to check the saved settings.'
    );
  }
  if (!response.ok) {
    let detail = {};
    try {
      detail = await response.json();
    } catch {}
    const error = new Error(
      {
        401: 'Sign in to Councilo, then reopen reminders.',
        403: 'This account cannot change these reminders.',
        404: 'This device is not enrolled, or reminders are unavailable in this version.',
        409: 'The reminder settings or bill changed. Reopen this panel to load the latest details. The pilot supports up to 20 residents and five devices each;\
 capacity or another change may have prevented saving.',
        410: 'This browser subscription has expired. Enable reminders again.',
        429: 'Wait one minute before sending another test.',
        503: 'Reminders are not available right now. No successful delivery has been confirmed.'
      }[response.status] ||
        'The reminder request could not be completed. Reopen this panel to check the saved settings.'
    );
    error.status = response.status;
    error.code = detail.code;
    throw error;
  }
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error(
      'The server did not return reminder settings. Reopen this panel before trying again.'
    );
  return response.json();
}
function supportMessage() {
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (
    ios &&
    !navigator.standalone &&
    !window.matchMedia('(display-mode: standalone)').matches
  )
    return 'On iPhone or iPad, open Councilo in Safari, choose Share → Add to Home Screen, then open Councilo from its Home Screen icon to\
 enable notifications.';
  if (
    !window.isSecureContext ||
    !('Notification' in window) ||
    !('PushManager' in window) ||
    !navigator.serviceWorker
  )
    return 'This browser cannot receive Councilo notifications. Open Councilo in a browser that supports web notifications, using its normal browser window.';
  if (Notification.permission === 'denied')
    return 'Notifications are blocked for Councilo. Allow notifications in this browser’s site settings, then reopen this panel.';
  return '';
}

export function initPaymentReminders({
  modal,
  toast,
  council,
  getIdentityScope = () => null,
  onSessionInvalid = () => {},
  onReviewArchived = null
}) {
  let active = null,
    mutationPending = false;
  document.querySelector('#dialog').addEventListener('close', () => {
    active = null;
  });
  const current = context =>
    active === context &&
    context.panel.isConnected &&
    document.querySelector('#dialog').open &&
    council().id === context.council &&
    (context.hostIdentity === null ||
      getIdentityScope() === context.hostIdentity);
  function render(context) {
    if (!current(context)) return;
    const {status, id} = context,
      enrolled = Boolean(id && status.deviceIds.includes(id)),
      unsupported = supportMessage();
    const own = status.devices.find(device => device.id === id),
      categories = own?.categories || ['payments'],
      councils = own?.councils || [context.council];
    const background = status.background,
      backgroundReady = background?.available === true,
      backgroundEnrolled =
        own?.backgroundConsent === true && background?.registered === true;
    const canEnable =
      status.available &&
      status.scheduleActive &&
      backgroundReady &&
      !unsupported;
    const state = enrolled
      ? `This device is enrolled.${unsupported ? ' Notifications cannot currently be shown here.' : ''} ${backgroundEnrolled ? (backgroundReady ? 'Background\
 checking is configured for this device. Send a test to check delivery.' : 'Background checking is currently unavailable for this\
 device.') : own?.backgroundConsent ? 'Background registration is not confirmed. Review and save again.' : 'This device has not opted into automatic background\
 checks. Review the consent below to join.'}`
      : 'This device is not enrolled.';
    const rows = status.instalments.filter(
      row =>
        row.council === context.council &&
        row.date >= addDays(status.londonToday, -3)
    );
    const archived =
      status.coverage?.archivedAccounts.filter(
        item => item.council === context.council
      ) || [];
    context.panel.innerHTML = `<p>Choose payment, case or post reminders for this device. With your consent, Councilo’s background service checks the selected\
 saved dates while this app is closed. When the service is running, it checks saved dates three days before and on the day, with up to three days to catch up.\
 At most one generic reminder is sent each day.</p><p id="reminder-message" role="status">${escape(context.message || '')}</p><div id="reminder-error"\
 role="alert">${escape(context.error || '')}</div><div class="notice ${enrolled ? 'success' : ''}" role="status">${escape(state)}</div>\
${!status.available || !status.scheduleActive ? '<p class="notice warning">Scheduled reminders are not active on Councilo yet. You cannot enable them until the\
 notification service and schedule are ready. For now, check your saved dates in Councilo and use your phone or calendar for reminders.</p>\
' : ''}${!backgroundReady ? '<p class="notice warning">Automatic background checks are not available for this account. Existing saved devices do not opt in\
 automatically. You can manage saved devices or send a test where supported; use your phone or calendar for scheduled reminders until setup is ready.</p>\
' : ''}${backgroundReady ? `<p class="form-hint">This background pilot supports up to ${escape(background.capacity)} residents.\
 ${background.lastRunAt ? `Service last ran: ${escape(background.lastRunAt)}. A service run does not prove your device received a reminder.` : 'No background\
 service run has been recorded yet. Configuration alone does not confirm scheduled delivery.'}</p>` : ''}${unsupported ? `<p class="notice warning">\
${escape(unsupported)}</p>` : ''}
   <h3>This device</h3><label class="field">Name this device (for example, My phone)<input id="reminder-label" maxlength="60" value="${escape(own?.label || 'My\
 device')}"></label>
   <fieldset><legend>Reminders you want</legend>${[
     ['payments', 'Payment dates — check whether you need to pay'],
     ['cases', 'Case dates — notices, hearings and follow-ups'],
     ['post', 'Check my post — saved dates and every 30 days']
   ]
     .map(
       ([key, label]) =>
         `<label class="checkbox-field"><input type="checkbox" id="reminder-category-${escape(key)}" ${categories.includes(key) ? 'checked' : ''}>\
 ${escape(label)}</label>`
     )
     .join('')}</fieldset>
   <fieldset><legend>Councils</legend>${[
     ['newham', 'Newham'],
     ['southwark', 'Southwark']
   ]
     .map(
       ([key, label]) =>
         `<label class="checkbox-field"><input type="checkbox" id="reminder-council-${escape(key)}" ${councils.includes(key) ? 'checked' : ''}>\
 ${escape(label)}</label>`
     )
     .join('')}</fieldset>
   <label class="checkbox-field"><input id="reminder-consent" type="checkbox"> I agree to encrypted storage of this device subscription and to Councilo\
 automatically checking my selected councils and reminder categories in the background, including future saved dates, and sending generic reminders to this\
 device. I can stop this by removing the device below.</label><div class="button-row"><button class="button primary" type="button" id="reminder-enable"\
 ${canEnable ? '' : 'disabled'}>${enrolled ? 'Save choices and background consent' : 'Enable background reminders on this device'}</button>\
${enrolled ? `<button class="button secondary" type="button" id="reminder-test" ${unsupported || !status.available ? 'disabled' : ''}>Send a test\
 notification</button><button class="button secondary" type="button" id="reminder-disable">Disable on this device</button>` : ''}</div>
   <h3>Which accounts are covered?</h3><p>Payment-date reminders use only the current saved account reading for each selected council. Earlier account and\
 tax-year readings are not monitored. Case follow-up dates are separate.</p>${!status.coverage ? '<p class="notice warning">Archive coverage could not be\
 checked in this version. Review earlier account readings in Payments before relying on reminders.</p>' : ''}${archived.length ? `<section class="notice\
 warning" aria-label="Older accounts are not covered"><strong>Older account dates need your review</strong><p>These archived readings contain scheduled dates,\
 but no payment reminders are running for them. An old date does not mean a payment is unpaid. Check the latest council position before paying.</p>\
${archived.map(item => `<article><h4>Account •••• ${escape(item.accountSuffix)} · ${escape(item.taxYear)}</h4><p>Reading from\
 ${escape(item.retrievedAt.slice(0, 10))}. ${item.hasFutureDates ? 'Includes upcoming scheduled dates.' : 'Only past scheduled dates were recorded; their\
 current payment status is unknown.'}</p><p>Recorded dates: ${item.scheduledDates.map(value => escape(date(value))).join(', ')}.</p></article>\
`).join('')}${typeof onReviewArchived === 'function' ? '<button type="button" class="button secondary" id="reminder-review-archive">Review older readings and\
 plan a follow-up</button>' : '<p>Close this panel, open Payments → Earlier account and tax-year readings, then record a case follow-up date if you need to\
 check the old account. No follow-up is created automatically.</p>'}</section>` : ''}
   <h3>Saved instalment checks</h3><p>A received payment may cover a different instalment. Use “I paid this” only for the exact one you recognise. This records\
 your choice; it is not council confirmation. After you update your account figures, review these choices again. Figures older than 35 days only prompt you to\
 check.</p>${rows.length ? rows.map((row, index) => `<div class="notice"><strong>${row.date < status.londonToday ? 'Past scheduled date ·\
 ' : ''}${escape(date(row.date))} · ${escape(new Intl.NumberFormat('en-GB', {style: 'currency', currency: 'GBP'}).format(row.amountPence / 100))}</strong><p>\
${row.status === 'paid' ? 'You marked this paid: its reminder is stopped.' : row.stale ? 'Account figures are more than 35 days old — check your latest\
 bill.' : row.balanceUnknown ? 'Total outstanding balance is not recorded — review only.' : row.status === 'outstanding' ? 'You confirmed this needs a payment\
 check.' : 'Payment status unknown — review only.'}</p><div class="button-row">${row.status === 'paid' ? `<button type="button"\
 id="reminder-row-check-${escape(index)}">Resume a review reminder</button>` : `<button type="button" id="reminder-row-paid-${escape(index)}">I paid this\
 instalment — stop its reminder</button><button type="button" id="reminder-row-outstanding-${escape(index)}">I confirm this still needs checking</button>\
`}</div></div>`).join('') : '<p>No upcoming or recent instalments are saved for this council. Add or update your account figures from your council bill or\
 account, then return here. Case and post reminders can be chosen separately.</p>'}
   <h3>Enrolled devices</h3>${status.devices.length ? status.devices.map((device, index) => `<div class="notice"><strong>${escape(device.label)}</strong>\
${device.id === id ? ' (this device)' : ''}<p>${device.backgroundConsent ? 'Background checks consented.' : 'Automatic background checks not consented;\
 updating another device does not opt this one in.'}</p><p>${escape(device.councils.join(', '))} · ${escape(device.categories.join(', '))}.\
 ${device.lastSentDay ? `Last accepted by delivery service: ${escape(date(device.lastSentDay))}.` : 'No scheduled notification has been accepted by the\
 delivery service yet.'}</p><button type="button" id="reminder-remove-${escape(index)}">Remove this device</button></div>`).join('') + '<button type="button"\
 id="reminder-remove-all">Disable all enrolled devices</button>' : '<p>No enrolled devices.</p>'}
   <p class="form-hint">The delivery service accepting a notification does not prove it appeared on your screen. Browser/device settings may delay or block\
 alerts. A notification already queued can arrive after removal. No payments are made. Missed alerts older than the catch-up window require checking Councilo\
 directly.</p>`;
    if (context.error || context.message)
      context.panel
        .querySelector(context.error ? '#reminder-error' : '#reminder-message')
        ?.scrollIntoView?.({block: 'nearest'});
    context.panel
      .querySelector('#reminder-review-archive')
      ?.addEventListener('click', () => {
        if (current(context) && !context.busy && !mutationPending)
          onReviewArchived({council: context.council});
      });
    context.panel
      .querySelector('#reminder-enable')
      ?.addEventListener('click', () => run(context, 'enable'));
    context.panel
      .querySelector('#reminder-disable')
      ?.addEventListener('click', () => run(context, 'disable'));
    context.panel
      .querySelector('#reminder-test')
      ?.addEventListener('click', () => run(context, 'test'));
    context.panel
      .querySelector('#reminder-remove-all')
      ?.addEventListener('click', () => run(context, 'remove-all'));
    status.devices.forEach((device, index) =>
      context.panel
        .querySelector(`#reminder-remove-${index}`)
        ?.addEventListener('click', () =>
          run(context, 'remove', {deviceId: device.id})
        )
    );
    rows.forEach((row, index) => {
      for (const status of ['paid', 'outstanding', 'check'])
        context.panel
          .querySelector(`#reminder-row-${status}-${index}`)
          ?.addEventListener('click', () => run(context, 'row', {row, status}));
    });
  }
  function accept(context, status) {
    if (!current(context))
      throw Object.assign(new Error('This reminder panel was replaced.'), {
        code: 'STALE_CONTEXT'
      });
    if (!validStatus(status))
      throw new Error(
        'The reminder settings could not be understood. Reopen this panel before trying again.'
      );
    const expected = context.status?.identityScope || getIdentityScope();
    if (expected && expected !== status.identityScope)
      throw Object.assign(
        new Error('The signed-in account changed. Reopen reminders.'),
        {status: 409, code: 'IDENTITY_CHANGED'}
      );
    context.status = status;
  }
  async function run(context, action, detail = {}) {
    if (!current(context) || mutationPending) return;
    if (
      action === 'enable' &&
      !context.panel.querySelector('#reminder-consent')?.checked
    ) {
      context.panel.querySelector('#reminder-error').textContent =
        'Tick the consent box before enabling or changing automatic background checks for this device.';
      context.panel
        .querySelector('#reminder-error')
        .scrollIntoView?.({block: 'nearest'});
      return;
    }
    const selectedCategories = ['payments', 'cases', 'post'].filter(
        key => context.panel.querySelector('#reminder-category-' + key)?.checked
      ),
      selectedCouncils = ['newham', 'southwark'].filter(
        key => context.panel.querySelector('#reminder-council-' + key)?.checked
      ),
      label =
        context.panel.querySelector('#reminder-label')?.value || 'My device';
    if (
      action === 'enable' &&
      (!selectedCategories.length || !selectedCouncils.length)
    ) {
      context.panel.querySelector('#reminder-error').textContent =
        'Choose at least one category and council.';
      context.panel
        .querySelector('#reminder-error')
        .scrollIntoView?.({block: 'nearest'});
      return;
    }
    mutationPending = true;
    context.error = '';
    context.message = '';
    context.panel.querySelectorAll('button,input').forEach(element => {
      element.disabled = true;
    });
    let created = null;
    try {
      if (action === 'enable') {
        if (
          supportMessage() ||
          !context.status.available ||
          !context.status.scheduleActive ||
          context.status.background?.available !== true
        )
          throw new Error(
            'Notifications cannot be enabled here yet. Reopen this panel to check what is needed.'
          );
        // Ask in the click handler, before other asynchronous work can consume the browser gesture.
        const permission =
          Notification.permission === 'granted'
            ? 'granted'
            : await Notification.requestPermission();
        if (permission !== 'granted')
          throw new Error(
            permission === 'denied'
              ? 'Notifications were blocked. You can allow them later in this browser’s site settings.'
              : 'Notification permission was not granted. Nothing has been enrolled.'
          );
        if (!current(context)) return;
        await navigator.serviceWorker.register('/payment-reminders-sw.js', {
          scope: '/'
        });
        const registration = await navigator.serviceWorker.ready;
        if (!current(context)) return;
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: keyBytes(context.status.publicKey)
          });
          created = subscription;
        }
        const id = await deviceId(subscription);
        if (!current(context)) {
          if (created) await created.unsubscribe();
          return;
        }
        try {
          accept(
            context,
            await request('PUT', {
              endpoint: subscription.endpoint,
              consent: true,
              revision: context.status.revision,
              identityScope: context.status.identityScope,
              label,
              categories: selectedCategories,
              councils: selectedCouncils,
              backgroundConsent: true,
              backgroundConsentVersion
            })
          );
          if (
            !enrolledAs(
              context.status,
              id,
              label,
              selectedCategories,
              selectedCouncils
            )
          )
            throw new Error(
              'The selected reminder choices were not confirmed. Reopen this panel before trying again.'
            );
          created = null;
        } catch (error) {
          if (!current(context)) throw error;
          // A lost response may follow a successful write: read back before undoing a new subscription.
          try {
            const saved = await request();
            if (
              validStatus(saved) &&
              enrolledAs(saved, id, label, selectedCategories, selectedCouncils)
            ) {
              accept(context, saved);
              created = null;
            } else throw error;
          } catch {
            if (created) {
              await created.unsubscribe().catch(() => {});
              created = null;
            }
            throw error;
          }
        }
        context.subscription = subscription;
        context.id = id;
        context.message =
          'This device and its background-check consent were saved. Send a test notification to check this device; saving is not proof of scheduled delivery.';
      } else if (action === 'row') {
        accept(
          context,
          await request(
            'POST',
            {
              key: detail.row.key,
              status: detail.status,
              readingRevision: detail.row.readingRevision,
              confirmed: true,
              revision: context.status.revision,
              identityScope: context.status.identityScope
            },
            endpoint + '/instalment'
          )
        );
        if (
          !context.status.instalments.some(
            row => row.key === detail.row.key && row.status === detail.status
          )
        )
          throw new Error(
            'The council reading changed while saving. Review its latest instalments.'
          );
        context.message =
          'Your reminder choice was saved. This does not alter the council bill or confirm a council receipt.';
      } else if (['disable', 'remove', 'remove-all'].includes(action)) {
        const target = action === 'remove' ? detail.deviceId : context.id;
        accept(
          context,
          await request('DELETE', {
            ...(action === 'remove-all' ? {all: true} : {deviceId: target}),
            revision: context.status.revision,
            identityScope: context.status.identityScope
          })
        );
        if (
          action === 'remove-all'
            ? context.status.deviceIds.length > 0
            : context.status.deviceIds.includes(target)
        )
          throw new Error(
            'Removal was not confirmed. Reopen this panel before trying again.'
          );
        if (action === 'remove' && target !== context.id) {
          context.message = 'The selected device was removed.';
          return;
        }
        if (context.status.deviceIds.includes(context.id))
          throw new Error(
            'Removal was not confirmed. Reopen this panel before trying again.'
          );
        context.message =
          action === 'remove-all'
            ? 'Reminders have been disabled for all your enrolled devices.'
            : 'Reminders have been disabled for this device.';
        try {
          if (context.subscription) await context.subscription.unsubscribe();
          context.subscription = null;
          context.id = null;
        } catch {
          context.message +=
            ' The browser subscription could not be cleared, but Councilo will no longer send reminders to it.';
        }
      } else {
        const result = await request(
          'POST',
          {deviceId: context.id, identityScope: context.status.identityScope},
          endpoint + '/test'
        );
        if (result?.outcome !== 'sent')
          throw new Error('A test delivery could not be confirmed.');
        context.message =
          'Test sent to this device’s notification service. If no alert appears, check your browser and device notification settings.';
      }
    } catch (error) {
      if (!current(context)) return;
      if (error.status === 401 || error.code === 'IDENTITY_CHANGED') {
        active = null;
        onSessionInvalid();
      }
      if (created) await created.unsubscribe().catch(() => {});
      context.error = error.message;
      if (error.status === 410) {
        try {
          await context.subscription?.unsubscribe();
          context.subscription = null;
          context.id = null;
          accept(context, await request());
        } catch {
          context.error += ' Reopen this panel before trying again.';
        }
      }
    } finally {
      mutationPending = false;
      render(context);
    }
  }
  async function open() {
    if (mutationPending) {
      toast(
        'A reminder change is still finishing. Please wait before reopening.'
      );
      return;
    }
    const context = {
      council: council().id,
      hostIdentity: getIdentityScope(),
      subscription: null,
      id: null,
      error: '',
      message: ''
    };
    active = context;
    modal(
      'Reminders',
      '<div id="payment-reminders-panel"><p role="status">Checking reminder settings…</p></div>'
    );
    context.panel = document.querySelector('#payment-reminders-panel');
    try {
      const status = await request();
      if (!current(context)) return;
      accept(context, status);
      if (navigator.serviceWorker) {
        const registration = await navigator.serviceWorker.getRegistration('/');
        context.subscription =
          (await registration?.pushManager?.getSubscription()) || null;
        if (context.subscription)
          context.id = await deviceId(context.subscription);
      }
      render(context);
    } catch (error) {
      if (!current(context)) return;
      if (error.status === 401 || error.code === 'IDENTITY_CHANGED') {
        active = null;
        onSessionInvalid();
      }
      if (current(context))
        context.panel.innerHTML = `<p role="alert">${escape(error.message)}</p>`;
    }
  }
  document.addEventListener('click', event => {
    if (event.target.closest('[data-action="payment-reminders"]')) open();
  });
  return {open};
}
