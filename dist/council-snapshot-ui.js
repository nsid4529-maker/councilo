import {escapeHTML as escape, validDate} from './model.js';
import {validReviewedBillSchedule} from './documents-model.js';
import {councilReadingSummary} from './payment-model.js';
import {compareInstalmentSchedules} from './payment-change-model.js';

function pence(raw, signed = false) {
  const text = String(raw).trim();
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text))
    throw new Error(
      'Enter pounds with no currency symbol or commas, using at most two decimal places.'
    );
  const negative = text.startsWith('-'),
    [whole, fraction = ''] = text.replace(/^-/, '').split('.');
  const value = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if ((negative && !signed) || value > 1000000000n)
    throw new Error('Check the amount. Only balance fields can be negative.');
  return Number(negative ? -value : value);
}
function decimal(value) {
  const n = BigInt(value),
    absolute = n < 0n ? -n : n;
  return `${n < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}
function money(value) {
  const n = BigInt(value),
    absolute = n < 0n ? -n : n;
  return `${n < 0n ? '−' : ''}£${new Intl.NumberFormat('en-GB').format(absolute / 100n)}.${String(absolute % 100n).padStart(2, '0')}`;
}
function balance(value) {
  if (value === null) return 'Not recorded';
  return `${money(Math.abs(value))}${value < 0 ? ' in credit' : value > 0 ? ' owed' : ''}`;
}
const readableDate = value =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(value + 'T12:00:00Z'));
const readableTime = value =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London'
  }).format(new Date(value));
const button = (action, label, style = 'secondary') =>
  `<button type="button" class="button ${style}" data-action="${action}">${label}</button>`;
const paymentValid = value =>
  value === null ||
  (value &&
    validDate(value.date) &&
    Number.isSafeInteger(value.amountPence) &&
    value.amountPence >= 0 &&
    value.amountPence <= 1000000000);
function validRecord(record) {
  return (
    record &&
    (record.capture === undefined ||
      (record.council === 'newham' &&
        record.source === 'newham-portal' &&
        record.capture?.method === 'resident-reviewed-capture' &&
        record.capture.capturedAt === record.retrievedAt &&
        Object.keys(record.capture).sort().join(',') ===
          'capturedAt,method')) &&
    ['newham', 'southwark'].includes(record.council) &&
    typeof record.accountReference === 'string' &&
    record.accountReference.length <= 30 &&
    /^\d{4}\/\d{4}$/.test(record.taxYear) &&
    ['currentYearBalancePence', 'allYearsBalancePence', 'arrearsPence'].every(
      key =>
        record[key] === null ||
        (Number.isSafeInteger(record[key]) &&
          Math.abs(record[key]) <= 1000000000)
    ) &&
    paymentValid(record.nextPayment) &&
    paymentValid(record.lastPayment) &&
    Array.isArray(record.instalments) &&
    record.instalments.length <= 24 &&
    record.instalments.every(item => item !== null && paymentValid(item)) &&
    Number.isFinite(Date.parse(record.retrievedAt)) &&
    Number.isFinite(Date.parse(record.savedAt)) &&
    (record.source === `${record.council}-portal` ||
      (record.source === 'reviewed-bill' &&
        record.provenance?.method === 'reviewed-bill'))
  );
}

export function initCouncilSnapshot({
  modal,
  close,
  toast,
  council,
  onChange,
  onSessionInvalid,
  getIdentityScope,
  onPlanArchivedCheck
}) {
  let record = null,
    history = [],
    revision = null,
    loadedCouncil = null,
    state = 'idle',
    error = '',
    generation = 0,
    active = null,
    mutationPending = false,
    identityEpoch = 0,
    identityScope = null;
  const changed = () => onChange?.();
  const endpoint = id =>
    `/api/council-snapshot?council=${encodeURIComponent(id)}`;
  async function request(id, options = {}) {
    const epoch = identityEpoch;
    const response = await fetch(endpoint(id), {
      credentials: 'same-origin',
      cache: 'no-store',
      ...options
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      const invalidSession =
        response.status === 401 || body?.code === 'IDENTITY_CHANGED';
      if (invalidSession && epoch === identityEpoch) {
        clear();
        onSessionInvalid?.();
      }
      const failure = new Error(
        invalidSession
          ? 'Your Councilo session changed. Reload your workspace before accessing saved figures.'
          : response.status === 409
            ? 'This reading changed in another session. Keep your entered values, close this panel and reload the saved reading before replacing it.'
            : response.status === 404 || response.status === 503
              ? 'Encrypted council readings are not available here yet.'
              : 'The server could not complete this reading request. Your entered values have not been cleared.'
      );
      failure.status = response.status;
      failure.code = body?.code;
      throw failure;
    }
    if (!response.headers.get('content-type')?.includes('application/json'))
      throw new Error('The server did not return a council reading.');
    return response.json();
  }
  function accept(value, expectedScope = null) {
    if (expectedScope !== null && value?.identityScope !== expectedScope) {
      clear();
      onSessionInvalid?.();
      throw new Error(
        'Your Councilo session changed. Reload your workspace before accessing saved figures.'
      );
    }
    if (
      !value ||
      !/^[a-f0-9]{64}$/.test(value.identityScope) ||
      (expectedScope !== null && value.identityScope !== expectedScope) ||
      !(value.revision === null || typeof value.revision === 'string') ||
      !(value.record === null || validRecord(value.record))
    )
      throw new Error(
        'The saved reading could not be understood. No balance is shown.'
      );
    if (value.record && value.record.council !== council().id)
      throw new Error('The reading belongs to a different council.');
    if (
      value.history !== undefined &&
      (!Array.isArray(value.history) ||
        value.history.length > 10 ||
        !value.history.every(
          item => validRecord(item) && item.council === council().id
        ))
    )
      throw new Error('The reading archive could not be understood.');
    record = value.record;
    history = value.history || [];
    revision = value.revision;
    identityScope = value.identityScope;
    state = 'ready';
    error = '';
    loadedCouncil = council().id;
  }
  async function load() {
    const selected = council().id,
      run = ++generation,
      expectedScope = getIdentityScope?.() || identityScope;
    record = null;
    history = [];
    revision = null;
    loadedCouncil = selected;
    state = 'loading';
    error = '';
    changed();
    if (!['newham', 'southwark'].includes(selected) || mutationPending)
      return false;
    try {
      const value = await request(selected);
      if (run !== generation || council().id !== selected) return false;
      accept(value, expectedScope);
      changed();
      return true;
    } catch (failure) {
      if (run !== generation || council().id !== selected) return false;
      state = 'error';
      error = failure.message;
      changed();
      return false;
    }
  }
  function render() {
    const selected = council();
    const head =
      '<section class="card" aria-label="Saved council account reading"><div class="card-body"><div class="section-heading"><h2>Your saved bill and\
 balance</h2></div>';
    if (loadedCouncil !== selected.id || state === 'idle')
      return `${head}<p>No saved council reading has been loaded.</p>${button('reload-council-reading', 'Load saved\
 reading')}${button('import-council-reading', 'Import a council reading')}</div></section>`;
    if (state === 'loading')
      return `${head}<p role="status">Loading your encrypted saved reading…</p></div></section>`;
    if (state === 'error')
      return `${head}<div class="notice warning">${escape(error)}</div>${button('reload-council-reading', 'Try loading again')}</div></section>`;
    if (!record)
      return `${head}<p>No bill details saved yet. Add a bill to review, or copy figures from your council account.</p><div class="button-row">\
${button('documents', 'Add or view a bill')}${button('import-council-reading', 'Enter checked figures')}</div></div></section>`;
    const official = selected.account;
    const payLink = (date = '') =>
      `<a class="button secondary small" href="${escape(selected.payment)}" target="_blank" rel="noopener noreferrer">Pay council tax<span class="sr-only">\
${date ? ' for the ' + readableDate(date) + ' instalment' : ''} (opens ${escape(selected.name)}’s payment website in a new tab)</span></a>`;
    const next = record.nextPayment,
      last = record.lastPayment;
    const yearOnly =
      record.allYearsBalancePence === null &&
      record.currentYearBalancePence !== null;
    const summary = councilReadingSummary(record);
    const {readingDay, upcoming, past, listedTotal} = summary;
    const paymentAction = (amount, date = '') =>
      record.allYearsBalancePence > 0 && amount > 0
        ? payLink(date)
        : 'Check latest account';
    const arrearsNote =
      record.arrearsPence === null
        ? 'This source did not show arrears; no amount is assumed.'
        : record.arrearsPence > 0 &&
            record.allYearsBalancePence >= record.arrearsPence
          ? 'Included in the total remaining balance.'
          : record.arrearsPence < 0
            ? 'The council reported a credit.'
            : 'As recorded by the council.';
    return `${head}<p class="muted">Account •••• ${escape(record.accountReference.slice(-4))} · Tax year ${escape(record.taxYear)}<br>\
${record.source === 'reviewed-bill' ? `Bill dated ${readableDate(record.retrievedAt.slice(0, 10))}` : `Figures checked on ${readableTime(record.retrievedAt)}\
 (London time)`}. Saved figures do not update automatically.</p>
      <p class="notice ${summary.hasPassedDates ? 'warning' : ''}"><strong>${record.source === 'reviewed-bill' ? 'Figures reviewed against your archived\
 bill' : record.capture ? 'Browser-helper reading, reviewed by you' : 'Manually supplied figures'} — payment status is unverified.</strong> This is a saved\
 account reading, not a live balance. Downloaded archives contain readable private details. A matching payment amount does not prove which instalment was\
 settled.${summary.hasPassedDates ? ' Some dates shown as upcoming in this reading have since passed. Refresh the reading before deciding what to\
 pay.' : ''}</p>
      <div class="stats-grid"><div class="stat-card"><span class="stat-label">${yearOnly ? `Tax year ${escape(record.taxYear)} balance` : 'Total remaining\
 balance'}</span><strong class="stat-value">${balance(yearOnly ? record.currentYearBalancePence : record.allYearsBalancePence)}</strong><span\
 class="form-hint">${yearOnly ? 'For this tax year only. All-years balance not recorded.' : 'Across all tax years, including future instalments.'}</span></div>\
<div class="stat-card"><span class="stat-label">${record.arrearsPence === null ? 'Arrears not recorded' : record.arrearsPence < 0 ? 'Council credit' : 'Already\
 overdue (arrears)'}</span><strong class="stat-value">${balance(record.arrearsPence)}</strong><span class="form-hint">${arrearsNote}</span></div><div\
 class="stat-card"><span class="stat-label">Next scheduled instalment</span><strong class="stat-value">${next ? money(next.amountPence) : 'Not\
 recorded'}</strong><span>${next ? 'Due ' + readableDate(next.date) : 'No next payment was captured.'}</span></div></div>
      ${record.arrearsPence > 0 ? '<p class="notice warning">The next scheduled instalment is separate from the arrears already due. Check your latest council\
 account before choosing how much to pay.</p>' : ''}
      <section aria-label="Arrears and upcoming instalments"><h3>Arrears and upcoming instalments</h3><p class="form-hint">As recorded on\
 ${readableDate(readingDay)}. Past bill dates are kept separately below.</p>
      ${record.arrearsPence > 0 || upcoming.length ? `<p class="form-hint">On a small screen, scroll sideways in the table to see every column.</p><div\
 class="table-wrap" role="region" aria-label="Instalment schedule — scroll for all columns" tabindex="0"><table class="reading-schedule"><thead><tr><th>\
Payment</th><th>Amount</th><th>Due</th><th>Action</th></tr></thead><tbody>${record.arrearsPence > 0 ? `<tr><td>Arrears</td><td>\
${money(record.arrearsPence)}</td><td>Already overdue</td><td>${paymentAction(record.arrearsPence)}</td></tr>` : ''}${upcoming.map(row => `<tr><td>Scheduled\
 instalment</td><td>${money(row.amountPence)}</td><td>${readableDate(row.date)}</td><td>${paymentAction(row.amountPence, row.date)}</td></tr>\
`).join('')}</tbody></table></div><p class="form-hint">${summary.reconciles ? `These amounts total ${money(listedTotal)}, matching the remaining balance in\
 this reading.` : 'These entries do not reconcile to the remaining balance. Check the latest council account for a full breakdown before paying.'} Payment\
 links open the council website; check for newer payments before choosing an amount.</p>` : '<p>No arrears or upcoming instalments were captured in this\
 reading.</p>'}</section>
      <section class="notice" aria-label="Payment history"><h3>Payment history</h3><strong>Last payment received by ${escape(selected.name)}</strong><p>\
${last ? `${money(last.amountPence)} received on ${readableDate(last.date)}.` : 'No received payment was captured in this reading.'}</p>${last ? '<p\
 class="form-hint">Already received. It is not added to the remaining balance or listed as a payment to make.</p>' : ''}</section>
      ${past.length ? `<details><summary>Past scheduled dates — reference only (${past.length})</summary><p class="form-hint">Original bill dates, not a list\
 of amounts still owed. The reading does not show which receipt paid which instalment. Any remaining arrears are shown above.</p><div class="table-wrap">\
<table><thead><tr><th>Original scheduled date</th><th>Original amount</th></tr></thead><tbody>${past.map(row => `<tr><td>${readableDate(row.date)}</td><td>\
${money(row.amountPence)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
      ${history.length ? `<details id="council-reading-archive" tabindex="-1"><summary>Earlier account and tax-year readings (${history.length})</summary><p>\
Historical readings only. These balances are not added to the current total above. Payment reminders use only the current reading; these archived schedules are\
 not monitored. A past scheduled date is not proof that money is unpaid.</p>${history.map((item, index) => `<article><h4>Account ••••\
 ${escape(item.accountReference.slice(-4))} · ${escape(item.taxYear)}</h4><p>Recorded tax-year balance: ${balance(item.currentYearBalancePence)}. Read\
 ${readableTime(item.retrievedAt)}. Check the latest council position before paying.</p>${item.instalments.length ? `<div class="table-wrap"><table><thead><tr>\
<th>Original scheduled date</th><th>Original amount — not confirmed outstanding</th></tr></thead><tbody>${item.instalments.map(row => `<tr><td>\
${readableDate(row.date)}</td><td>${money(row.amountPence)}</td></tr>`).join('')}</tbody></table></div>` : '<p>No instalment schedule was captured in this\
 reading.</p>'}${typeof onPlanArchivedCheck === 'function' ? `<button type="button" class="button secondary" data-action="plan-archived-account-check"\
 data-index="${index}" data-scope="${escape(identityScope)}" data-revision="${escape(revision)}">Plan a check of this older account</button>` : ''}<button\
 type="button" class="button danger" data-action="remove-archived-reading" data-index="${escape(index)}" data-scope="${escape(identityScope)}"\
 data-revision="${escape(revision)}">Remove this earlier reading</button></article>`).join('')}<p>Planning a check opens a case form for you to review. Nothing\
 is saved and no reminder is enabled until you choose those steps.</p></details>` : ''}
      ${record.provenance ? `<p class="form-hint">Source: reviewed archived bill · Reviewed ${readableTime(record.provenance.reviewedAt)}.</p><button\
 type="button" class="button secondary" data-action="view-document" data-id="${escape(record.provenance.documentId)}">View source bill</button>` : ''}
      <details><summary>About these figures</summary><p>Selected tax year ${escape(record.taxYear)} balance: ${balance(record.currentYearBalancePence)}.</p><p>\
${record.source === 'reviewed-bill' ? 'Reviewed against your archived bill.' : 'Copied from the council page.'} Councilo does not automatically verify payments\
 or refresh this reading after you pay.</p><p class="form-hint">Saved to Councilo on ${readableTime(record.savedAt)} (London time).</p></details>
      <div class="button-row"><a class="button secondary" href="${escape(official)}" target="_blank" rel="noopener noreferrer">Check latest council account</a>\
${selected.id === 'newham' ? button('refresh-newham-account', 'Refresh from signed-in Newham') + button('capture-newham-bills', 'Read Newham\
 bills') : ''}${button('payment-reminders', 'Payment reminders')}${button('import-council-reading', 'Update saved\
 figures')}${button('export-council-readings', 'Download readings archive')}${button('delete-council-reading', 'Delete all saved readings', 'danger')}</div>\
</div></section>`;
  }

  const amount = (name, label, value = '', signed = false) =>
    `<label class="field">${label} (£)<input name="${name}" type="text" inputmode="decimal" maxlength="20" value="${escape(value)}">${signed ? '<span\
 class="form-hint">A debit is positive; enter a credit as a negative amount, for example -25.50.</span>' : ''}</label>`;
  const pair = (name, label, value) =>
    `<fieldset class="full-width"><legend>${label} (optional)</legend><div class="form-grid"><label class="field">Date<input name="${name}Date" type="date"\
 value="${escape(value?.date || '')}"></label><label class="field">Amount (£)<input name="${name}Amount" inputmode="decimal" maxlength="20"\
 value="${value ? decimal(value.amountPence) : ''}"></label></div><p class="form-hint">Leave both blank if the source does not show this payment.</p>\
</fieldset>`;
  const row = (value = {}) =>
    `<div class="form-grid snapshot-instalment" style="margin-bottom:14px"><label class="field">Scheduled date<input type="date" data-reading-date\
 value="${escape(value.date || '')}"></label><label class="field">Amount (£)<input inputmode="decimal" maxlength="20" data-reading-amount\
 value="${Number.isSafeInteger(value.amountPence) ? decimal(value.amountPence) : ''}"></label><button type="button" class="button ghost" data-reading-remove>\
Remove instalment</button></div>`;
  async function openImport({
    document: sourceDocument,
    capturedReading,
    capturedScope,
    reviewedSchedule
  } = {}) {
    const selected = council();
    if (
      reviewedSchedule &&
      (!sourceDocument ||
        capturedReading ||
        !validReviewedBillSchedule(
          reviewedSchedule,
          sourceDocument,
          getIdentityScope?.()
        ) ||
        reviewedSchedule.council !== selected.id)
    ) {
      toast(
        'This reviewed schedule belongs to another bill, account or session. Reopen the bill and review it again.'
      );
      return false;
    }
    if (
      capturedReading &&
      (sourceDocument ||
        selected.id !== 'newham' ||
        capturedReading.council !== 'newham' ||
        capturedReading.source !== 'newham-portal' ||
        capturedReading.capture?.method !== 'resident-reviewed-capture' ||
        capturedScope !== getIdentityScope?.() ||
        !capturedScope ||
        !validRecord({
          ...capturedReading,
          savedAt: capturedReading.retrievedAt
        }))
    ) {
      toast(
        'This captured reading belongs to a different session or could not be understood. Read the account again.'
      );
      return false;
    }
    if (
      sourceDocument &&
      (sourceDocument.council !== selected.id ||
        sourceDocument.metadata?.documentType !== 'bill')
    ) {
      toast('Choose a reviewed bill for this council.');
      return false;
    }
    if (mutationPending) {
      toast(
        'A reading change is still being saved. Please wait before opening another import.'
      );
      return false;
    }
    const priorDialog = document.querySelector('#dialog-content')?.innerHTML;
    if (loadedCouncil !== selected.id || state !== 'ready') {
      if (
        !(await load()) ||
        document.querySelector('#dialog-content')?.innerHTML !== priorDialog
      )
        return false;
    }
    if (
      council().id !== selected.id ||
      (capturedReading && capturedScope !== getIdentityScope?.()) ||
      (reviewedSchedule &&
        !validReviewedBillSchedule(
          reviewedSchedule,
          sourceDocument,
          getIdentityScope?.()
        ))
    )
      return false;
    const context = {
      revision,
      busy: false,
      identityEpoch,
      identityScope,
      councilId: council().id,
      previous: record ? structuredClone(record) : null
    };
    active = context;
    const saved =
      capturedReading ||
      (sourceDocument
        ? {
            accountReference: sourceDocument.metadata.accountReference,
            taxYear: sourceDocument.metadata.taxYear,
            retrievedAt: sourceDocument.metadata.noticeDate
              ? sourceDocument.metadata.noticeDate + 'T00:00:00.000Z'
              : '',
            instalments: reviewedSchedule
              ? structuredClone(reviewedSchedule.instalments)
              : []
          }
        : record);
    modal(
      `${capturedReading ? 'Review captured' : 'Enter checked'} ${selected.name} bill figures`,
      `<div id="council-reading-panel"><p>${capturedReading ? 'These figures were read from your signed-in Newham account by the browser helper. Check the\
 account, tax year and amounts before saving. No payment or council form was submitted.' : sourceDocument ? 'Enter the figures you reviewed on the archived\
 bill. The printed total is not assumed to be today’s outstanding balance.' : 'Read the figures on the authenticated council page and enter them below. This\
 does not log in or fetch data from the council.'}</p><p>Leave a balance blank if the source does not show it. Blank means unknown, not zero.</p><form\
 id="council-reading-form" class="form-grid">
      <label class="field">Council tax account reference<input name="accountReference" maxlength="30" value="${escape(saved?.accountReference || '')}" required\
 autocomplete="off"></label><label class="field">Tax year<input name="taxYear" maxlength="9" placeholder="2026/2027" value="${escape(saved?.taxYear || '')}"\
 required></label>
      ${amount('currentYearBalance', 'Balance for the selected tax\
 year', Number.isSafeInteger(saved?.currentYearBalancePence) ? decimal(saved.currentYearBalancePence) : '', true)}${amount('allYearsBalance', 'All-years\
 balance', Number.isSafeInteger(saved?.allYearsBalancePence) ? decimal(saved.allYearsBalancePence) : '', true)}${amount('arrears', 'Arrears /\
 credit', Number.isSafeInteger(saved?.arrearsPence) ? decimal(saved.arrearsPence) : '', true)}
      ${pair('next', 'Next payment shown', saved?.nextPayment)}${pair('last', 'Last received payment shown', saved?.lastPayment)}
      <label class="field full-width">Figures as at (UTC)<input name="retrievedAt" type="datetime-local" step="1"\
 value="${escape((sourceDocument ? saved.retrievedAt : saved?.retrievedAt || new Date().toISOString()).slice(0, 19))}" required><span class="form-hint">Use the\
 bill’s issue date for an imported bill, or the time the live portal was checked. Enter UTC. Reading an old bill today does not make its figures\
 current.</span></label>
      <fieldset class="full-width"><legend>Instalment schedule (optional, up to 24 rows)</legend><div id="reading-rows">\
${(saved?.instalments.length ? saved.instalments : Array.from({length: 4}, () => ({}))).map(row).join('')}</div><button type="button" class="button secondary"\
 id="reading-add-row">Add instalment</button><p class="form-hint">Leave unused rows blank. No rows means no schedule captured, not that nothing is owed.</p>\
</fieldset>
      <section class="full-width" aria-label="Review schedule changes"><h3>Compare with your saved schedule</h3><div id="reading-comparison"></div>\
${context.previous ? '<label class="checkbox-field"><input name="changeReviewed" type="checkbox"> I reviewed the changed schedule or account/year replacement.\
 No date or amount here proves an instalment unpaid. I will review reminder coverage separately.</label>' : ''}</section>
      ${reviewedSchedule ? '<label class="checkbox-field full-width"><input name="scheduleReviewed" type="checkbox" required> I checked the copied schedule\
 against this bill. These dates are not confirmed unpaid amounts; balances left blank stay unknown.</label>' : ''}<label class="checkbox-field full-width">\
<input name="storageConsent" type="checkbox" required> Save this council reading on Councilo’s encrypted server so it can be displayed when I’m signed\
 in.</label><p class="form-hint full-width">The server can decrypt the reading. Financial figures are not put in the browser’s local storage or manual\
 tracker.</p>
      <div id="reading-error" class="full-width" role="alert"></div><div class="form-actions full-width"><button class="button primary" type="submit">Save\
 council reading securely</button><button class="button secondary" id="reading-cancel" type="button">Cancel</button></div></form></div>`
    );
    const panel = document.querySelector('#council-reading-panel'),
      form = panel.querySelector('#council-reading-form'),
      rows = panel.querySelector('#reading-rows');
    const comparison = () => {
      const data = new FormData(form),
        instalments = Array.from(rows.children)
          .map(element => {
            const date = element.querySelector('[data-reading-date]').value,
              raw = element.querySelector('[data-reading-amount]').value.trim();
            if (!date && !raw) return null;
            if (!date || !raw)
              throw new Error('Complete each schedule row before comparing.');
            return {date, amountPence: pence(raw)};
          })
          .filter(Boolean);
      return compareInstalmentSchedules(context.previous, {
        council: context.councilId,
        accountReference: String(data.get('accountReference') || '').trim(),
        taxYear: String(data.get('taxYear') || '').trim(),
        instalments
      });
    };
    const showComparison = () => {
      const target = panel.querySelector('#reading-comparison');
      try {
        const diff = comparison();
        target.innerHTML =
          diff.kind === 'first'
            ? '<p>No previous schedule is saved to compare. Saving does not verify payment status.</p>'
            : diff.kind !== 'same'
              ? '<p class="notice warning">This is a different account or tax year. Its rows cannot be compared or merged with the saved schedule. Replacing\
 the current reading changes which account/year payment reminders can use. Review older-account follow-ups separately.</p>'
              : `<p>${diff.changed ? 'The schedule differs from your saved reading.' : 'The dated instalment rows are unchanged.'} These are scheduled amounts,\
 not a balance or payment allocation.</p>${diff.newEmpty ? '<p class="notice warning">The new reading has no schedule. This means no schedule captured, not\
 that instalments were paid or cancelled. Scheduled payment reminders cannot use missing dates.</p>' : ''}${diff.oldEmpty ? '<p>The previous reading had no\
 captured schedule; newly listed rows do not prove a new debt.</p>' : ''}<div class="table-wrap"><table><thead><tr><th>Date</th><th>Previously listed</th><th>\
Newly listed</th><th>Change</th></tr></thead><tbody>${diff.rows.map(r => `<tr><td>${readableDate(r.date)}</td><td>${escape(r.previous === null ? 'Not\
 listed' : money(r.previous))}</td><td>${escape(r.next === null ? 'Not listed' : money(r.next))}</td><td>${escape({added: 'Newly listed', removed: 'No longer\
 listed', 'amount-changed': 'Amount changed', unchanged: 'Unchanged'}[r.change])}</td></tr>`).join('')}</tbody></table></div><p>Missing rows are not treated as\
 paid. Review your reminders after saving; previous row confirmations may need renewed review.</p>`;
      } catch (e) {
        target.textContent = e.message;
      }
    };
    const invalidateComparison = () => {
      if (form.elements.changeReviewed)
        form.elements.changeReviewed.checked = false;
      showComparison();
    };
    form.addEventListener('input', event => {
      if (
        !['scheduleReviewed', 'storageConsent', 'changeReviewed'].includes(
          event.target.name
        )
      )
        invalidateComparison();
    });
    if (reviewedSchedule)
      form.addEventListener('input', event => {
        if (
          !['scheduleReviewed', 'storageConsent', 'changeReviewed'].includes(
            event.target.name
          )
        )
          form.elements.scheduleReviewed.checked = false;
      });
    const refreshAdd = () => {
      panel.querySelector('#reading-add-row').disabled =
        rows.children.length >= 24 || context.busy;
    };
    rows.addEventListener('click', event => {
      const remove = event.target.closest('[data-reading-remove]');
      if (remove && !context.busy) {
        remove.closest('.snapshot-instalment').remove();
        if (reviewedSchedule) form.elements.scheduleReviewed.checked = false;
        invalidateComparison();
        refreshAdd();
      }
    });
    panel.querySelector('#reading-add-row').addEventListener('click', () => {
      if (rows.children.length < 24 && !context.busy) {
        rows.insertAdjacentHTML('beforeend', row());
        if (reviewedSchedule) form.elements.scheduleReviewed.checked = false;
        invalidateComparison();
        refreshAdd();
      }
    });
    panel.querySelector('#reading-cancel').addEventListener('click', close);
    refreshAdd();
    showComparison();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (context.busy || !form.reportValidity()) return;
      const errorNode = panel.querySelector('#reading-error');
      try {
        const data = new FormData(form),
          accountReference = String(data.get('accountReference') || '').trim(),
          taxYear = String(data.get('taxYear') || '').trim();
        if (
          reviewedSchedule &&
          (!validReviewedBillSchedule(
            reviewedSchedule,
            sourceDocument,
            getIdentityScope?.()
          ) ||
            accountReference !== reviewedSchedule.accountReference ||
            taxYear !== reviewedSchedule.taxYear)
        )
          throw new Error(
            'This schedule is bound to the reviewed bill account and tax year. Reopen the correct bill to change them.'
          );
        if (reviewedSchedule && !data.has('scheduleReviewed'))
          throw new Error(
            'Confirm that you checked the copied schedule against this bill.'
          );
        if (
          !accountReference ||
          accountReference.length > 30 ||
          /[\u0000-\u001f\u007f]/.test(accountReference)
        )
          throw new Error(
            'Enter the account reference exactly as shown on the council page.'
          );
        if (
          !/^\d{4}\/\d{4}$/.test(taxYear) ||
          Number(taxYear.slice(0, 4)) + 1 !== Number(taxYear.slice(5))
        )
          throw new Error(
            'Enter a consecutive tax year, for example 2026/2027.'
          );
        const payment = (date, value) => {
          if (!date && !value.trim()) return null;
          if (!validDate(date) || !value.trim())
            throw new Error(
              'Each payment needs both a valid date and an amount, or leave both blank.'
            );
          return {date, amountPence: pence(value)};
        };
        const instalments = Array.from(rows.children)
          .map(element =>
            payment(
              element.querySelector('[data-reading-date]').value,
              element.querySelector('[data-reading-amount]').value
            )
          )
          .filter(Boolean)
          .sort((a, b) => a.date.localeCompare(b.date));
        if (reviewedSchedule && !instalments.length)
          throw new Error(
            'Keep at least one reviewed instalment, or cancel this schedule import.'
          );
        if (reviewedSchedule && instalments.some(row => row.amountPence <= 0))
          throw new Error('Each copied instalment needs a positive amount.');
        if (instalments.length > 24)
          throw new Error('Use at most 24 instalment rows.');
        if (
          new Set(instalments.map(item => item.date)).size !==
          instalments.length
        )
          throw new Error(
            'Each scheduled date must appear once. Check the duplicated instalment dates.'
          );
        const scheduleDiff = compareInstalmentSchedules(context.previous, {
          council: selected.id,
          accountReference,
          taxYear,
          instalments
        });
        if (scheduleDiff.changed && !data.has('changeReviewed'))
          throw new Error(
            'Review the schedule comparison and confirm the change before replacing this reading.'
          );
        if (
          getIdentityScope?.() !== context.identityScope ||
          council().id !== context.councilId ||
          context.identityEpoch !== identityEpoch
        )
          throw new Error(
            'Your signed-in workspace or council changed. Reopen this reading; nothing was saved.'
          );
        const timestamp = String(data.get('retrievedAt') || '');
        if (
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(timestamp) ||
          !validDate(timestamp.slice(0, 10)) ||
          !Number.isFinite(Date.parse(timestamp + 'Z'))
        )
          throw new Error('Enter a valid retrieval date and time in UTC.');
        const retrievedAt = new Date(timestamp + 'Z').toISOString();
        if (retrievedAt.slice(0, timestamp.length) !== timestamp)
          throw new Error('Check the retrieval time in UTC.');
        if (Date.parse(retrievedAt) > Date.now() + 5 * 60 * 1000)
          throw new Error(
            'The figures-as-at time is in the future. Use the bill’s issue date or the time you checked the council account, in UTC.'
          );
        if (!data.has('storageConsent'))
          throw new Error(
            'Choose storage consent before saving, or cancel without saving.'
          );
        const snapshot = {
          council: selected.id,
          accountReference,
          taxYear,
          currentYearBalancePence: String(data.get('currentYearBalance')).trim()
            ? pence(data.get('currentYearBalance'), true)
            : null,
          allYearsBalancePence: String(data.get('allYearsBalance')).trim()
            ? pence(data.get('allYearsBalance'), true)
            : null,
          arrearsPence: String(data.get('arrears')).trim()
            ? pence(data.get('arrears'), true)
            : null,
          nextPayment: payment(
            String(data.get('nextDate') || ''),
            String(data.get('nextAmount') || '')
          ),
          lastPayment: payment(
            String(data.get('lastDate') || ''),
            String(data.get('lastAmount') || '')
          ),
          instalments,
          retrievedAt,
          source: sourceDocument ? 'reviewed-bill' : `${selected.id}-portal`,
          ...(sourceDocument
            ? {
                provenance: {
                  documentId: sourceDocument.id,
                  reviewedAt: sourceDocument.reviewedAt,
                  method: 'reviewed-bill'
                }
              }
            : {})
        };
        if (capturedReading) {
          const comparable = value =>
            JSON.stringify(
              Object.fromEntries(
                [
                  'council',
                  'accountReference',
                  'taxYear',
                  'currentYearBalancePence',
                  'allYearsBalancePence',
                  'arrearsPence',
                  'nextPayment',
                  'lastPayment',
                  'instalments',
                  'retrievedAt',
                  'source'
                ].map(key => [key, value[key]])
              )
            );
          const original = {
            ...capturedReading,
            retrievedAt: new Date(
              capturedReading.retrievedAt.slice(0, 19) + 'Z'
            ).toISOString()
          };
          if (comparable(snapshot) === comparable(original))
            snapshot.capture = {
              method: 'resident-reviewed-capture',
              capturedAt: retrievedAt
            };
        }
        context.busy = true;
        mutationPending = true;
        ++generation;
        form.querySelectorAll('button,input').forEach(control => {
          control.disabled = true;
        });
        const result = await request(context.councilId, {
          method: 'PUT',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            snapshot,
            storageConsent: true,
            revision: context.revision,
            identityScope: context.identityScope
          })
        });
        if (context.identityEpoch !== identityEpoch) return;
        mutationPending = false;
        ++generation;
        if (council().id === context.councilId) {
          accept(result, context.identityScope);
          changed();
        } else await load();
        if (
          active === context &&
          document.querySelector('#council-reading-panel') === panel
        ) {
          close();
          if (
            (reviewedSchedule || scheduleDiff.changed) &&
            council().id === context.councilId &&
            getIdentityScope?.() === context.identityScope
          )
            modal(
              'Bill schedule saved',
              `<p>Your reviewed instalment dates are saved with this account reading. Payment status remains unverified; no bill total was used as a\
 balance.</p><p>Review reminders separately. Existing permissions still apply, but previous row confirmations may need renewed review. This import does not\
 enrol a device or confirm notification delivery.</p>${button('payment-reminders', 'Review payment reminders')}${button('close-panel', 'Done')}`
            );
        }
        toast(
          'Council reading saved securely. This is not automatic live sync.'
        );
      } catch (failure) {
        if (context.identityEpoch !== identityEpoch) return;
        mutationPending = false;
        ++generation;
        if (state === 'loading') load();
        if (active === context) {
          errorNode.textContent = failure.message;
          context.busy = false;
          form.querySelectorAll('button,input').forEach(control => {
            control.disabled = false;
          });
          refreshAdd();
        } else
          toast(
            'The save could not be confirmed. Reload the council reading to check.'
          );
      }
    });
    return true;
  }
  function remove(archivedReading = null) {
    if (mutationPending || !record || state !== 'ready') return;
    const context = {
      revision,
      busy: false,
      identityEpoch,
      identityScope,
      councilId: council().id
    };
    active = context;
    const selected = archivedReading
      ? {
          accountReference: archivedReading.accountReference,
          taxYear: archivedReading.taxYear
        }
      : null;
    const expected = selected
      ? JSON.stringify({
          record,
          history: history.filter(
            item =>
              item.accountReference !== selected.accountReference ||
              item.taxYear !== selected.taxYear
          )
        })
      : null;
    modal(
      selected
        ? 'Remove this earlier reading?'
        : `Delete all ${council().name} readings?`,
      `<div id="council-reading-panel">${selected ? `<p>Remove the earlier reading for account •••• ${escape(selected.accountReference.slice(-4))}, tax year\
 ${escape(selected.taxYear)}? Your current reading and other years will stay. Download the readings archive first if you want a copy. This removes only\
 Councilo’s saved copy, not the council record or your cases.</p>` : `<p>This deletes all ${escape(history.length + 1)} saved readings for\
 ${escape(council().name)}, including every archived account and tax year. Download the readings archive first if you want a copy. It does not change your\
 council account or manual payment tracker.</p>`}<div id="reading-error" role="alert"></div><div class="button-row"><button type="button" class="button danger"\
 id="reading-delete-confirm">${selected ? 'Remove earlier reading' : 'Delete all saved readings'}</button><button type="button" class="button secondary"\
 id="reading-delete-cancel">Keep reading</button></div></div>`
    );
    const panel = document.querySelector('#council-reading-panel');
    panel
      .querySelector('#reading-delete-cancel')
      .addEventListener('click', close);
    panel
      .querySelector('#reading-delete-confirm')
      .addEventListener('click', async () => {
        if (
          context.busy ||
          active !== context ||
          context.identityEpoch !== identityEpoch ||
          (getIdentityScope && context.identityScope !== getIdentityScope()) ||
          context.councilId !== council().id ||
          context.revision !== revision
        )
          return;
        context.busy = true;
        mutationPending = true;
        ++generation;
        const confirm = panel.querySelector('#reading-delete-confirm');
        confirm.disabled = true;
        try {
          const result = await request(context.councilId, {
            method: 'DELETE',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              revision: context.revision,
              identityScope: context.identityScope,
              ...(selected ? {archivedReading: selected} : {})
            })
          });
          if (
            selected
              ? result.removedArchive !== true ||
                JSON.stringify({
                  record: result.record,
                  history: result.history
                }) !== expected
              : result.removed !== true || result.record !== null
          )
            throw new Error(
              'Deletion was not confirmed. Reload the saved reading before trying again.'
            );
          if (context.identityEpoch !== identityEpoch) return;
          mutationPending = false;
          ++generation;
          if (council().id === context.councilId) {
            accept(result, context.identityScope);
            changed();
          } else await load();
          if (
            active === context &&
            document.querySelector('#council-reading-panel') === panel
          )
            close();
          toast(
            selected
              ? 'Earlier reading removed. Your current reading is unchanged.'
              : 'All saved readings for this council were deleted.'
          );
        } catch (failure) {
          if (context.identityEpoch !== identityEpoch) return;
          mutationPending = false;
          ++generation;
          if (state === 'loading') load();
          if (active === context) {
            panel.querySelector('#reading-error').textContent = failure.message;
            context.busy = false;
            confirm.disabled = false;
          } else
            toast(
              'Deletion could not be confirmed. Reload the council reading to check.'
            );
        }
      });
  }
  document.querySelector('#dialog').addEventListener('close', () => {
    active = null;
    document.querySelector('#council-reading-panel')?.remove();
  });
  document.addEventListener('click', event => {
    const target = event.target.closest('[data-action]'),
      action = target?.dataset.action;
    if (
      action === 'plan-archived-account-check' ||
      action === 'remove-archived-reading'
    ) {
      const item = history[Number(target.dataset.index)];
      if (
        state !== 'ready' ||
        mutationPending ||
        !/^(0|[1-9]\d*)$/.test(target.dataset.index) ||
        !item ||
        loadedCouncil !== council().id ||
        item.council !== council().id ||
        identityScope !== getIdentityScope?.() ||
        target.dataset.scope !== identityScope ||
        target.dataset.revision !== revision
      )
        return;
      if (action === 'remove-archived-reading') {
        remove(item);
        return;
      }
      onPlanArchivedCheck?.({
        council: item.council,
        identityScope,
        accountSuffix: item.accountReference.slice(-4),
        taxYear: item.taxYear,
        retrievedAt: item.retrievedAt,
        scheduledDates: item.instalments.map(row => row.date)
      });
      return;
    }
    if (action === 'import-council-reading') openImport();
    else if (action === 'reload-council-reading') load();
    else if (action === 'delete-council-reading') remove();
    else if (action === 'export-council-readings' && record) {
      const url = URL.createObjectURL(
          new Blob([JSON.stringify({record, history}, null, 2)], {
            type: 'application/json'
          })
        ),
        link = document.createElement('a');
      link.href = url;
      link.download = `councilo-${council().id}-readings.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });
  async function openArchive() {
    const selected = council().id,
      scope = getIdentityScope?.();
    if (!scope) return false;
    if (state !== 'ready' || loadedCouncil !== selected) {
      if (!(await load())) return false;
    }
    if (
      council().id !== selected ||
      getIdentityScope?.() !== scope ||
      identityScope !== scope
    )
      return false;
    const archive = document.querySelector('#council-reading-archive');
    if (!archive) {
      toast('No earlier readings are saved for this council.');
      return false;
    }
    archive.open = true;
    archive.focus?.();
    archive.scrollIntoView?.({block: 'start'});
    return true;
  }
  function clear() {
    identityEpoch++;
    generation++;
    record = null;
    history = [];
    revision = null;
    identityScope = null;
    loadedCouncil = null;
    state = 'idle';
    error = '';
    active = null;
    mutationPending = false;
    changed();
  }
  return {
    load,
    render,
    openImport,
    openArchive,
    clear,
    get currentReading() {
      return record &&
        record.council === council().id &&
        identityScope === getIdentityScope?.()
        ? structuredClone(record)
        : null;
    },
    get hasReading() {
      return Boolean(record && record.council === council().id);
    }
  };
}
