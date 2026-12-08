import {escapeHTML as escape, today} from './model.js';
import {isValidMovingRecord} from './moving-model.js';
import {guidanceStatus} from './guidance-status.js';
import {PREVIOUS_OCCUPIER_GUIDANCE} from './council-previous-occupier-guidance.js';
import {
  freshPreviousOccupier,
  validPreviousOccupier,
  previousOccupierDraft,
  previousOccupierCase,
  PREVIOUS_OCCUPIER_EVIDENCE,
  freshMoveRecovery,
  isValidMoveRecovery,
  updateMoveRecovery,
  reviewMoveRecovery,
  recordMoveRecoveryEvent,
  moveRecoveryDraft,
  moveRecoveryCase,
  moveRecoveryStage,
  moveRecoveryProgress,
  MOVE_RECOVERY_EVIDENCE,
  MOVE_RECOVERY_EVENTS
} from './move-recovery-model.js';

export function initPreviousOccupier({
  modal, council, getIdentityScope, getSessionEpoch, getCurrentCase, getStorageConsent, onSave, toast = () => {}
}) {
  let active = null;
  function clear() {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  }
  const current = c => active === c && c.panel?.isConnected && c.scope && c.scope === getIdentityScope() &&
    c.epoch === getSessionEpoch() && c.councilId === council().id;
  function guard(c) {
    if (!current(c)) {
      if (active === c) clear();
      return false;
    }
    if (c.consent !== getStorageConsent() || JSON.stringify(getCurrentCase(c.id) || null) !== c.signature) {
      c.error.textContent = 'This case or saving choice changed. Your wording is kept; reopen the current case before continuing.';
      return false;
    }
    return true;
  }
  function open(item = null) {
    clear();
    const selected = council();
    if (!getIdentityScope() || !['newham', 'southwark'].includes(selected.id) ||
        (item && JSON.stringify(getCurrentCase(item.id)) !== JSON.stringify(item))) {
      toast('Open the current council workspace before preparing a letter clarification.');
      return false;
    }
    const c = {item: item ? structuredClone(item) : null, id: item?.id || crypto.randomUUID(),
      signature: JSON.stringify(item), scope: getIdentityScope(), epoch: getSessionEpoch(), councilId: selected.id,
      consent: getStorageConsent(), prepared: null, busy: false};
    active = c;
    modal('Check who a Council Tax letter concerns', '<div id="previous-occupier-panel"></div>');
    c.panel = document.querySelector('#previous-occupier-panel');
    if (!c.panel) {active = null; return false;}
    const guidance = PREVIOUS_OCCUPIER_GUIDANCE[c.councilId], status = guidanceStatus(guidance);
    c.panel.innerHTML = `<p>${escape(selected.name)}${item ? ' · ' + escape(item.title) : ''}</p>
      <p class="notice">A name or date alone does not decide liability. Keep your own bill and notices separate from letters for someone else.</p>
      <p>Use only the addressee you can already see. Do not open someone else’s post to use this tool. Keep original letters and evidence;
      this preparation does not delete or alter them. Do not copy another person’s name, account reference or debt details here.</p>
      <p>${escape(status.current ? guidance.note : 'Source review is due. Check the council’s current instructions before acting.')}</p>
      <p>Sources checked ${escape(guidance.checked)}; review due ${escape(guidance.reviewAfter)}. These are not your deadlines.</p>
      ${guidance.routes.map(route => `<p><a href="${escape(route.url)}" target="_blank" rel="noopener noreferrer">${escape(route.label)}</a></p>`).join('')}
      <form id="previous-occupier-form" class="form-grid">
      <label class="field full-width">Who is the letter addressed to?<select id="previous-occupier-addressee">
      <option value="unknown">Unsure / not checked</option><option value="me">Me</option>
      <option value="previous">Someone I believe is a previous occupier</option>
      <option value="occupier">The occupier / no clear personal name</option></select></label>
      <label class="field full-width">My property address (optional)<input id="previous-occupier-address" maxlength="300"></label>
      <label class="field full-width">My own account reference, if known (not the other person’s)
      <input id="previous-occupier-ownAccountReference" maxlength="30"></label>
      <label class="field">Date I actually moved in (optional)<input id="previous-occupier-moveInDate" type="date" max="${escape(today())}"></label>
      <label class="field">My tenancy start (optional)<input id="previous-occupier-tenancyStartDate" type="date" max="${escape(today())}"></label>
      <label class="field">My purchase/completion date (optional)
      <input id="previous-occupier-ownershipStartDate" type="date" max="${escape(today())}"></label>
      <p class="full-width">These can be different dates. Leave unknown facts blank; ask the council to confirm which dates matter.</p>
      <fieldset class="full-width"><legend>My own start-date evidence to prepare</legend>
      <p>Tick only records you have checked. These are labels, not uploads or a confirmed council requirement. No documents are sent.</p>
      ${Object.entries(PREVIOUS_OCCUPIER_EVIDENCE).map(([key, label]) => `<label class="checkbox-field">\
<input type="checkbox" id="previous-occupier-evidence-${escape(key)}">${escape(label)}</label>`).join('')}
      <p>Ask the council what proof it needs. Review a copy and remove unrelated third-party details before using its official route.</p></fieldset>
      <label class="checkbox-field full-width"><input id="previous-occupier-replace" type="checkbox">Replace my wording when preparing again.</label>
      <button class="button" type="submit">Prepare clarification</button>
      <label class="field full-width">Editable unsent clarification<textarea id="previous-occupier-draft" rows="12" maxlength="1800"></textarea></label>
      <label class="checkbox-field full-width"><input id="previous-occupier-reviewed" type="checkbox">
      I checked the addressee choice, my own dates, evidence labels and exact wording. Nothing has been sent or agreed.</label>
      <label class="checkbox-field full-width"><input id="previous-occupier-storage" type="checkbox">Save in my encrypted workspace.</label>
      <p class="form-hint full-width">Preparing and copying save nothing. Keeping a request without saving consent stores it in this tab only.
      A saved case note preserves the reviewed wording; it does not prove delivery, liability or a recovery hold.</p>
      <button class="button secondary" type="button" id="previous-occupier-copy">Copy reviewed clarification</button>
      <button class="button" type="button" id="previous-occupier-save">Keep reviewed clarification</button>
      <p id="previous-occupier-error" class="full-width" role="status"></p></form>`;
    const q = id => c.panel.querySelector('#previous-occupier-' + id);
    c.error = q('error');
    q('addressee').value = 'unknown';
    q('storage').checked = q('storage').disabled = c.consent;
    const read = () => {
      const value = freshPreviousOccupier(c.councilId);
      for (const key of ['addressee', 'address', 'ownAccountReference', 'moveInDate', 'tenancyStartDate', 'ownershipStartDate'])
        value[key] = q(key).value;
      value.evidence = Object.keys(PREVIOUS_OCCUPIER_EVIDENCE).filter(key => q('evidence-' + key).checked);
      return value;
    };
    const edit = event => {
      if (!guard(c)) return;
      if (event.target !== q('reviewed') && event.target !== q('storage')) q('reviewed').checked = false;
    };
    q('form').addEventListener('input', edit);
    q('form').addEventListener('change', edit);
    c.panel.querySelectorAll('a').forEach(link => link.addEventListener('click', event => {
      if (!guard(c)) event.preventDefault();
    }));
    q('form').addEventListener('submit', event => {
      event.preventDefault();
      if (!guard(c) || c.busy) return;
      try {
        if (q('draft').value && !q('replace').checked) throw new Error('Your wording is kept. Confirm replacement before preparing again.');
        const value = read();
        c.preparedOn = today();
        q('draft').value = previousOccupierDraft(value, c.preparedOn);
        c.prepared = JSON.stringify(value);
        q('replace').checked = q('reviewed').checked = false;
        c.error.textContent = 'Prepared for review. Nothing was sent or saved; no evidence is attached.';
      } catch (error) {c.error.textContent = error.message;}
    });
    async function act(save) {
      if (!guard(c) || c.busy) return;
      try {
        const value = read(), draft = q('draft').value;
        if (!validPreviousOccupier(value) || c.prepared !== JSON.stringify(value) || !q('reviewed').checked)
          throw new Error('Prepare the current choices and review the exact wording before copying or keeping it.');
        if (!draft.trim() || draft.length > 1800 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft))
          throw new Error('Keep the reviewed wording within 1800 characters and remove unsupported control characters.');
        c.busy = true;
        q('copy').disabled = q('save').disabled = true;
        if (save) {
          const next = previousOccupierCase(c.item, value, draft, c.preparedOn, c.id);
          const requestedConsent = q('storage').checked;
          const saved = await onSave(value, draft, {caseId: c.id, councilId: c.councilId, identityScope: c.scope,
            sessionEpoch: c.epoch, expectedStorageConsent: c.consent, storageConsent: requestedConsent,
            originalCase: c.item ? structuredClone(c.item) : null, preparedOn: c.preparedOn});
          if (!current(c)) return;
          if (!saved) throw new Error('Not kept. Your exact wording is still here; check the workspace and try again.');
          if (JSON.stringify(getCurrentCase(c.id)) !== JSON.stringify(next) || getStorageConsent() !== requestedConsent)
            throw new Error('The saved result could not be confirmed. Reopen the current case; your wording is kept here.');
          c.item = structuredClone(next);
          c.signature = JSON.stringify(next);
          c.consent = getStorageConsent();
          q('storage').checked = q('storage').disabled = c.consent;
          c.error.textContent = (c.consent ? 'Reviewed clarification saved securely.' : 'Reviewed clarification kept in this tab only.') +
            ' Nothing has been sent; no evidence was attached.' +
            (draft !== q('draft').value || c.prepared !== JSON.stringify(read()) ? ' Your newer edits have not been kept.' : '');
        } else {
          await navigator.clipboard.writeText(draft);
          if (!guard(c)) return;
          c.error.textContent = 'Reviewed clarification copied; nothing sent or saved by copying.' +
            (draft !== q('draft').value || !q('reviewed').checked ? ' Review newer wording before copying again.' : '');
        }
      } catch (error) {
        if (current(c)) c.error.textContent = error.message;
      } finally {
        if (current(c)) {c.busy = false; q('copy').disabled = q('save').disabled = false;}
      }
    }
    q('copy').addEventListener('click', () => act(false));
    q('save').addEventListener('click', () => act(true));
    return true;
  }
  return {open, clear};
}
const recoveryFields = {
  accountReference: [
    'Old-property council tax account reference (optional)',
    30
  ],
  oldAddress: ['Address you left', 300],
  oldPostcode: ['Old postcode (optional)', 12],
  referralOrganisation: [
    'Organisation named on the referral or recovery letter (optional)',
    120
  ],
  referralReference: ['Referral reference (optional)', 80],
  priorReportReference: [
    'Earlier report acknowledgement/reference (optional)',
    80
  ]
};
const recoveryDates = {
  moveOutDate: 'Date you actually moved out',
  tenancyEndDate: 'Old tenancy end date (if known)',
  ownershipEndDate: 'Old ownership/sale end date (if known)',
  newOccupancyDate:
    'Later occupancy at the old property, if known — not a liability decision',
  disputedFrom: 'Disputed charge period starts (if known)',
  disputedTo: 'Disputed charge period ends (if known)',
  noticeDate: 'Date on the letter (if known)',
  deadline: 'Exact deadline you checked on the letter (optional)',
  priorReportDate: 'Date of your earlier report (if known)',
  checkDate: 'Your next check date (optional)'
};
const recoveryFactKeys = [
  ...Object.keys(recoveryFields),
  ...Object.keys(recoveryDates),
  'priorReport',
  'disputedPence',
  'evidence',
  'draft'
];
function recoveryAmount(value) {
  const text = String(value).trim();
  if (!text) return null;
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(text))
    throw new Error(
      'Enter the disputed amount in pounds and up to two decimal places, or leave it unknown.'
    );
  const [pounds, pence = ''] = text.split('.'),
    amount = Number(pounds) * 100 + Number(pence.padEnd(2, '0'));
  if (amount <= 0 || amount > 1e9)
    throw new Error(
      'Enter a positive disputed amount up to £10,000,000, or leave it unknown.'
    );
  return amount;
}
const recoveryLink = route => {
  try {
    const url = new URL(route?.url);
    return url.protocol === 'https:'
      ? `<a class="button secondary" href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">${escape(route.label)}<span class="sr-only"> (opens a\
 new tab)</span></a>`
      : '';
  } catch {
    return '';
  }
};
const recoveryLabel = value =>
  typeof value === 'string' ? value : value?.label || '';
function recoveryHistory(snapshot) {
  const labels = {
    accountReference: 'Old council tax reference',
    oldAddress: 'Old property',
    oldPostcode: 'Old postcode',
    ...recoveryDates,
    referralOrganisation: 'Referral organisation',
    referralReference: 'Referral reference',
    priorReportReference: 'Earlier report reference'
  };
  const fields = Object.entries(labels)
    .filter(([key]) => Object.hasOwn(snapshot, key))
    .map(
      ([key, label]) =>
        `<dt>${escape(label)}</dt><dd>${escape(snapshot[key] || 'Not recorded')}</dd>`
    )
    .join('');
  const prior =
    {
      unknown: 'Not sure',
      'not-reported': 'Resident had not reported it',
      reported: 'Resident reported an earlier submission'
    }[snapshot.priorReport] || 'Not recorded';
  return `<dl class="metric-list">${fields}<dt>Disputed amount</dt><dd>${snapshot.disputedPence === null ? 'Not\
 recorded' : `£${(snapshot.disputedPence / 100).toFixed(2)}`}</dd><dt>Earlier report</dt><dd>${escape(prior)}</dd><dt>Evidence labels — files not included</dt>\
<dd>${escape((snapshot.evidence || []).map(key => recoveryLabel(MOVE_RECOVERY_EVIDENCE[key])).join('; ') || 'None recorded')}</dd></dl><label class="field">\
Exact reviewed draft retained with this event<textarea readonly rows="7">${escape(snapshot.draft || 'No draft recorded')}</textarea></label>`;
}
function recoveryProgressHTML(record, config) {
  const progress = moveRecoveryProgress(record, today()),
    stale = item =>
      item && !item.currentFacts
        ? ' Current facts differ; check the earlier record.'
        : '';
  return `<section aria-label="Old account closure checks"><h3>Old account closure checks</h3><p>Opening or acknowledging a new council account does not\
 complete these old-account checks.</p><dl class="metric-list"><dt>Outgoing correction</dt><dd>\
${progress.correction ? escape(progress.correction.kind === 'reported' ? 'Request recorded as sent' : 'Council reply recorded — not\
 closure') + escape(stale(progress.correction)) : record.priorReport === 'reported' ? 'Earlier report recorded by you — check its outcome' : 'No correction or\
 council reply recorded'}</dd><dt>Council-confirmed liability end</dt><dd>\
${progress.liability ? escape(progress.liability.liabilityEndDate) + escape(stale(progress.liability)) : 'Not recorded; departure and tenancy end are not\
 substituted'}</dd><dt>Final or revised bill</dt><dd>${progress.finalBill ? 'Review recorded on\
 ' + escape(progress.finalBill.date) + escape(stale(progress.finalBill)) : 'No bill review recorded'}</dd><dt>Collection referral</dt><dd>\
${escape(record.referralOrganisation || 'Not confirmed')}${record.referralReference ? ' · ' + escape(record.referralReference) : ''}</dd><dt>Agent conduct</dt>\
<dd>${progress.conduct ? escape(progress.conduct.recipient) + ' · ' + escape(progress.conduct.kind === 'conduct-request' ? 'Complaint recorded as\
 sent' : 'Response recorded') + escape(stale(progress.conduct)) : 'No separate conduct complaint or response recorded'}</dd><dt>Recovery hold</dt><dd>\
${progress.holds.length ? progress.holds.map(hold => `${escape(hold.recipient)}: ${escape(hold.status)}. Scope: ${escape(hold.scope || 'Unknown — ask for\
 written clarification')}. End date: ${escape(hold.endDate || 'Unknown — not an open-ended hold')}.${hold.endedOn ? ' Ending recorded:\
 ' + escape(hold.endedOn) + '.' : ''}${!hold.currentFacts ? ' Facts have since changed; check applicability.' : ''}`).join('<br>\
') : progress.holdRequested ? 'Requested only — no written confirmation recorded' : 'No written hold confirmation recorded'}</dd></dl><p>These are your\
 records, not a live council decision. A hold record does not clear deadlines, stop reminders, settle liability or resolve this case.</p><h4>Keep the routes\
 separate</h4><p>${escape(config.reportTracks?.liability || 'Ask the old council to correct liability dates and the bill.')}</p><p>\
${escape(config.reportTracks?.agentConduct || 'Agent conduct concerns need the relevant complaint route; a complaint does not decide council tax\
 liability.')}</p><p>${escape(config.reportTracks?.hold || 'Ask for explicit written confirmation of any hold, its scope and end date. Acknowledgement is not\
 agreement.')}</p>${recoveryLink(config.routes?.councilComplaint)}${recoveryLink(config.routes?.tribunal)}${recoveryLink(config.routes?.ECB)}</section>`;
}
function recoveryEventDetailsHTML(event) {
  if (!event.details) return '';
  const labels = {
    recipient: 'Recipient recorded by you',
    scope: 'Hold scope — unknown if blank',
    endDate: 'Hold end date — unknown if blank',
    liabilityEndDate: 'Liability end stated by old council',
    relatedEventId: 'Specific confirmed hold',
    billReviewed: 'Old bill or statement checked',
    referralChecked: 'Collection/referral position checked'
  };
  return `<dl>${Object.entries(event.details)
    .map(
      ([key, value]) =>
        `<dt>${escape(labels[key] || key)}</dt><dd>${escape(typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value || 'Not recorded')}</dd>`
    )
    .join('')}</dl>`;
}
export function initMoveRecovery({
  modal,
  billAutofill,
  council,
  getIdentityScope,
  hasStorageConsent = () => false,
  getMoves = () => [],
  onSave,
  toast
}) {
  let active = null;
  const current = context =>
    active === context &&
    context.panel.isConnected &&
    council().id === context.councilId &&
    getIdentityScope() === context.identityScope;
  function clear() {
    active?.billBinding?.clear();
    active?.panel.replaceChildren();
    active = null;
  }
  function open(savedCase = null) {
    const selected = council(),
      identityScope = getIdentityScope();
    if (
      !['newham', 'southwark'].includes(selected.id) ||
      (identityScope !== null && !/^[a-f0-9]{64}$/.test(identityScope || ''))
    ) {
      toast?.('Open this recovery record from your current council workspace.');
      return false;
    }
    if (
      savedCase &&
      (!isValidMoveRecovery(savedCase.moveRecovery) ||
        savedCase.moveRecovery.oldCouncil !== selected.id)
    ) {
      toast?.(
        'This recovery record belongs to another council or needs checking.'
      );
      return false;
    }
    const context = {
      selected,
      councilId: selected.id,
      identityScope,
      id: savedCase?.id || crypto.randomUUID(),
      originalCase: savedCase ? structuredClone(savedCase) : null,
      record: savedCase
        ? structuredClone(savedCase.moveRecovery)
        : freshMoveRecovery(selected.id),
      busy: false
    };
    active = context;
    modal(
      'Check charges after moving out',
      '<div id="move-recovery-panel"></div>'
    );
    context.panel = document.querySelector('#move-recovery-panel');
    render(context);
    return true;
  }
  async function save(context, next) {
    if (!current(context) || context.busy) return false;
    const form = context.panel.querySelector('#move-recovery-form'),
      error = context.panel.querySelector('#move-recovery-error'),
      storageConsent =
        hasStorageConsent() || form.elements.storageConsent.checked,
      controls = Array.from(
        context.panel.querySelectorAll('button,input,select,textarea')
      ),
      disabled = controls.map(item => item.disabled);
    context.busy = true;
    controls.forEach(item => {
      item.disabled = true;
    });
    error.textContent = '';
    try {
      const nextCase = moveRecoveryCase(
        next,
        context.originalCase,
        context.id,
        today()
      );
      const saved = await onSave(nextCase, {
        councilId: context.councilId,
        identityScope: context.identityScope,
        originalCase: context.originalCase
          ? structuredClone(context.originalCase)
          : null,
        storageConsent
      });
      if (!current(context)) return false;
      if (!saved)
        throw new Error(
          'Not saved. Your entered facts, draft and event are still here; check your connection and try again.'
        );
      context.originalCase = structuredClone(nextCase);
      context.record = structuredClone(next);
      render(context);
      toast?.(
        storageConsent
          ? 'Recovery record saved securely. Councilo sent nothing and has not paused recovery.'
          : 'Recovery record kept in this tab only; it will be lost on reload. Councilo sent nothing.'
      );
      return true;
    } catch (failure) {
      if (current(context))
        error.textContent =
          failure.message || 'Not saved. Your entered details remain here.';
      return false;
    } finally {
      context.busy = false;
      if (current(context))
        controls.forEach((control, index) => {
          control.disabled = disabled[index];
        });
    }
  }
  function render(context) {
    context.billBinding?.clear();
    context.billBinding = null;
    if (!current(context)) return;
    const record = context.record,
      config = context.selected.moveRecoveryGuidance || {},
      fresh = Boolean(
        config.checked &&
        config.reviewAfter &&
        config.checked <= today() &&
        today() < config.reviewAfter
      ),
      moves = getMoves()
        .filter(
          move =>
            isValidMovingRecord(move) && move.fromCouncil === context.councilId
        )
        .map(move => structuredClone(move));
    const field = name => {
      const [label, max] = recoveryFields[name];
      return name === 'oldAddress'
        ? `<label class="field">${label}<textarea name="${name}" maxlength="${max}" rows="3">${escape(record[name])}</textarea></label>`
        : `<label class="field">${label}<input name="${name}" maxlength="${max}" value="${escape(record[name])}" autocomplete="off"></label>`;
    };
    const date = name =>
      `<label class="field">${recoveryDates[name]}<input name="${name}" type="date" value="${escape(record[name])}"></label>`;
    context.panel.innerHTML = `<p class="eyebrow">${escape(context.selected.name)} · ${escape(moveRecoveryStage(record))}</p><p class="notice warning">Ask the\
 council to check the charges and the date your liability ended. Moving out alone does not decide liability, and a later occupier does not automatically owe\
 your disputed charges. A request for a hold is not a confirmed hold. Follow any real letter deadline and get debt advice if needed.</p>
   ${recoveryProgressHTML(record, config)}<details><summary>Official routes and limits</summary><p>${escape(config.liabilityNote || 'Ask the council to review\
 your circumstances and evidence.')}</p><p>${escape(config.paymentNote || 'Check the council instructions before changing payments.')}</p><p>\
${escape(config.recoveryNote || 'Check the notice and ask for written confirmation of any hold.')}</p><p>${fresh ? `Public guidance checked\
 ${escape(config.checked)}.` : 'The guidance review is due or unavailable. Check the current official pages before acting.'}</p><div class="button-row">\
${['moving', 'council', 'challenge', 'recovery', 'advice'].map(key => recoveryLink(config.routes?.[key])).join('')}</div><div id="recovery-referral-routes">\
</div><ul>${(config.sources || []).map(source => `<li>${recoveryLink({label: source.title, url: source.url})} · Checked\
 ${escape(source.checked || config.checked || 'not recorded')}</li>`).join('')}</ul></details>
   ${moves.length ? `<details><summary>Reuse an old property from my moving plans</summary><p>Choose the property you left. Only old-property details and dates\
 are copied; no new address, names or contacts are copied. This does not prove the council closed the old account. Incoming reports and acknowledgements are\
 never copied as old-account confirmation.</p><label class="field">Saved moving plan<select id="recovery-move"><option value="">Choose an old property</option>\
${moves.map(move => `<option value="${escape(move.id)}">${escape(move.details.oldAddress || 'Address not recorded')} · move-out\
 ${escape(move.details.moveOutDate || 'unknown')}</option>`).join('')}</select></label><label class="checkbox-field"><input id="recovery-use-confirm"\
 type="checkbox"> I checked the selected old property and want to replace the old-property fields with these saved details.</label><label\
 class="checkbox-field"><input id="recovery-use-report" type="checkbox"> Also copy the latest outgoing report date/reference I recorded in this plan (not an\
 acknowledgement or closure).</label><button type="button" class="button secondary" id="recovery-use-move">Use selected old-property details</button></details>\
` : ''}
   ${billAutofill ? '<div id="recovery-bill-fields"></div>' : ''}<form id="move-recovery-form" class="form-grid"><fieldset class="full-width"><legend>Check the\
 old-property facts</legend><div class="form-grid">\
${field('oldAddress')}${field('oldPostcode')}${field('accountReference')}${date('moveOutDate')}${date('tenancyEndDate')}${date('ownershipEndDate')}${date('newO\
ccupancyDate')}</div><p class="form-hint">Keep actual moving, tenancy and ownership dates separate. Leave unknown dates blank. Do not enter another occupier’s\
 name or contact details.</p></fieldset>
   <fieldset class="full-width"><legend>The charge and notice</legend><div class="form-grid">${date('disputedFrom')}${date('disputedTo')}<label class="field">\
Amount disputed (£; blank if unknown)<input name="disputedPence" inputmode="decimal"\
 value="${record.disputedPence === null ? '' : escape((record.disputedPence / 100).toFixed(2))}"></label>\
${date('noticeDate')}${date('deadline')}${field('referralOrganisation')}${field('referralReference')}</div><p class="form-hint">Use the exact date you\
 personally checked on the letter; Councilo does not calculate a legal deadline, classify a referral as a liability order or invent fees. Saving\
 a date does not\
 enable notifications.</p></fieldset>
   <fieldset class="full-width"><legend>Earlier report and evidence</legend><div class="form-grid"><label class="field">Did you report the move earlier?<select\
 name="priorReport"><option value="unknown" ${record.priorReport === 'unknown' ? 'selected' : ''}>Not sure</option><option value="not-reported"\
 ${record.priorReport === 'not-reported' ? 'selected' : ''}>I did not report it</option><option value="reported"\
 ${record.priorReport === 'reported' ? 'selected' : ''}>I reported it myself</option></select></label>\
${date('priorReportDate')}${field('priorReportReference')}</div><p>Choose evidence you actually have. These are checklist labels, not attached files. Keep\
 reviewed copies in Letters and bills, then attach them to this case if useful.</p>${Object.entries(
     MOVE_RECOVERY_EVIDENCE
   )
     .map(
       ([key, label]) =>
         `<label class="checkbox-field"><input name="evidence-${escape(key)}" type="checkbox" ${record.evidence.includes(key) ? 'checked' : ''}>\
 ${escape(recoveryLabel(label))}</label>`
     )
     .join('')}</fieldset>
   <section class="full-width"><h3>Correction and request-for-hold draft — not sent</h3><p>Check every statement. Ask for a review and written confirmation; do\
 not claim another occupier is liable or that recovery has stopped.</p><label class="field">Editable draft<textarea name="draft" maxlength="5000" rows="12">\
${escape(record.draft)}</textarea></label><label class="checkbox-field"><input name="replaceDraft" type="checkbox"> If text is already present, I agree to\
 replace it with a fresh suggestion from the facts above.</label><button type="button" class="button secondary" id="recovery-build-draft">Prepare a draft from\
 these facts</button><p class="form-hint">Copy or use this text manually only after reviewing it. No request, email or form is sent here.</p></section>
   <label class="checkbox-field full-width"><input name="reviewed" type="checkbox" ${record.reviewed ? 'checked' : ''}> I personally checked the facts, any\
 letter deadline, evidence labels and this exact draft.</label>${date('checkDate')}
   <label class="field full-width">What do you want to save?<select name="action"><option value="save">Save facts and draft</option>${Object.entries(
     MOVE_RECOVERY_EVENTS
   )
     .map(
       ([key, label]) =>
         `<option value="${escape(key)}">${escape(recoveryLabel(label))}</option>`
     )
     .join('')}</select></label>
   <div id="recovery-event-fields" class="full-width form-grid" hidden><label class="field">Date this actually happened<input name="eventDate" type="date"\
 max="${today()}"></label><label class="field">Reply/contact reference (optional)<input name="eventReference" maxlength="80"></label><label class="field\
 full-width">What happened or what outcome did you verify?<textarea name="eventNote" maxlength="1000" rows="3"></textarea></label><div\
 id="recovery-track-details" class="full-width" hidden><label class="field">Recipient of this request or response<input name="eventRecipient" maxlength="120"\
 autocomplete="off"></label><label class="field">Council-stated liability end (only a written old-council decision)<input name="eventLiabilityEnd" type="date">\
</label><label class="field">Written or requested hold scope (leave blank if unknown)<textarea name="eventScope" maxlength="500" rows="2"></textarea></label>\
<label class="field">Hold end date stated in writing (leave blank if unknown)<input name="eventHoldEnd" type="date"></label><label class="field">Specific\
 written hold that ended<select name="eventRelatedHold"><option value="">Choose the actual earlier hold</option>${record.events
     .filter(
       event =>
         event.kind === 'hold-confirmed' &&
         !record.events.some(
           item =>
             item.kind === 'hold-ended' &&
             item.details.relatedEventId === event.id
         )
     )
     .map(
       event =>
         `<option value="${escape(event.id)}">${escape(event.details.recipient)} · ${escape(event.date)} · ${escape(event.reference || 'No\
 reference')}</option>`
     )
     .join(
       ''
     )}</select></label><label class="checkbox-field"><input name="holdWritten" type="checkbox"> I checked an explicit written hold decision. This is not\
 merely an acknowledgement, request or conduct complaint.</label></div><div id="recovery-close-checks" class="full-width" hidden><label class="checkbox-field">\
<input name="billReviewed" type="checkbox"> I checked the old-account final/revised bill or written statement and the actual disputed outcome.</label><label\
 class="checkbox-field"><input name="referralChecked" type="checkbox"> I checked the collection/referral position, including any named organisation, or\
 confirmed there is no referral to resolve.</label><p>Opening an incoming account or receiving an acknowledgement is not enough to close this old-account\
 case.</p></div><label class="checkbox-field full-width"><input name="eventConfirmed" type="checkbox"> I confirm this event happened outside Councilo. If\
 recording resolution, my note states the outcome I actually checked; a reply alone is not resolution.</label><p class="form-hint full-width">Original events\
 and their reviewed facts/draft remain in history. No event here proves the council agreed or that money was paid, waived or refunded.</p></div>
   <label class="checkbox-field full-width"><input name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked disabled' : ''}>\
 ${hasStorageConsent() ? 'Save in my encrypted workspace using my existing permission.' : 'Save in my encrypted workspace (optional; requires\
 sign-in).'}</label><p class="form-hint full-width">With secure saving off, this record stays in this tab and is lost on reload or closing. Changing current\
 facts never replaces earlier event records.</p><div id="move-recovery-error" class="full-width" role="alert"></div><button class="button primary full-width">\
Save this recovery step</button></form>
   ${record.events.length ? `<h3>History recorded by you</h3>${record.events.map(event => `<details><summary>${escape(event.date)} ·\
 ${escape(recoveryLabel(MOVE_RECOVERY_EVENTS[event.kind]) || event.kind)}</summary><p>Reference: ${escape(event.reference || 'Not recorded')}</p><p>\
${escape(event.note || 'No event note')}</p>${recoveryEventDetailsHTML(event)}${recoveryHistory(event.snapshot)}</details>`).join('')}` : ''}`;
    const form = context.panel.querySelector('#move-recovery-form'),
      error = context.panel.querySelector('#move-recovery-error');
    if (billAutofill) {
      const targets = [
          {
            field: 'oldAddress',
            label: 'Old property address',
            source: 'propertyAddress',
            maxLength: 300
          },
          {
            field: 'oldPostcode',
            label: 'Old property postcode',
            source: 'propertyPostcode',
            maxLength: 12
          },
          {
            field: 'accountReference',
            label: 'Old-property council tax account reference',
            source: 'accountReference',
            maxLength: 30
          }
        ],
        live = () =>
          current(context) &&
          !context.busy &&
          context.panel.querySelector('#move-recovery-form') === form;
      context.billBinding = billAutofill.bind({
        host: context.panel.querySelector('#recovery-bill-fields'),
        councilId: context.councilId,
        label:
          'Choose a bill for the property you left in this council. Moving and liability dates remain your own records.',
        targets,
        isCurrent: live,
        read: () => ({
          ...Object.fromEntries(
            targets.map(target => [
              target.field,
              form.elements[target.field].value
            ])
          ),
          __form: JSON.stringify(
            Array.from(form.querySelectorAll('input,select,textarea')).map(
              node => [node.name, node.value, !!node.checked]
            )
          )
        }),
        apply: updates => {
          if (
            !live() ||
            !updates ||
            Object.entries(updates).some(
              ([key, value]) =>
                !targets.some(
                  target =>
                    target.field === key &&
                    typeof value === 'string' &&
                    value.length <= target.maxLength
                )
            )
          )
            return false;
          for (const [key, value] of Object.entries(updates))
            form.elements[key].value = value;
          form.elements.reviewed.checked = false;
          form.elements.eventConfirmed.checked = false;
          form.elements.billReviewed.checked = false;
          form.elements.referralChecked.checked = false;
          form.elements.replaceDraft.checked = false;
          for (const key of Object.keys(updates))
            form.elements[key].dispatchEvent?.(
              new Event('input', {bubbles: true})
            );
          return true;
        }
      });
    }
    const read = () => {
      if (
        form.elements.priorReport.value !== 'reported' &&
        (form.elements.priorReportDate.value ||
          form.elements.priorReportReference.value.trim())
      )
        throw new Error(
          'Choose “I reported it myself” for an earlier report date/reference, or clear those two fields if the earlier report is unknown or was not made.'
        );
      return {
        ...Object.fromEntries(
          [...Object.keys(recoveryFields), ...Object.keys(recoveryDates)].map(
            key => [key, form.elements[key].value.trim()]
          )
        ),
        priorReport: form.elements.priorReport.value,
        disputedPence: recoveryAmount(form.elements.disputedPence.value),
        evidence: Object.keys(MOVE_RECOVERY_EVIDENCE).filter(
          key => form.elements['evidence-' + key].checked
        ),
        draft: form.elements.draft.value
      };
    };
    const changed = event => {
      if (
        recoveryFactKeys.includes(event.target.name) ||
        event.target.name?.startsWith('evidence-')
      )
        form.elements.reviewed.checked = false;
    };
    form.addEventListener('input', changed);
    form.addEventListener('change', changed);
    const referralRoutes = () => {
      const name = form.elements.referralOrganisation.value.trim(),
        node = context.panel.querySelector('#recovery-referral-routes');
      node.innerHTML =
        /^one\s*source(?: enforcement(?: services)?| debt resolution(?: services)?)?$/i.test(
          name
        )
          ? `<p>${escape(config.oneSourceNote || 'Verify the organisation independently before contacting it. A referral does not establish that the charges\
 are correct.')}</p>${recoveryLink(config.routes?.oneSource)}${recoveryLink(config.routes?.oneSourceFAQ)}${recoveryLink(config.routes?.agentComplaint)}`
          : '';
    };
    form.elements.referralOrganisation.addEventListener(
      'input',
      referralRoutes
    );
    referralRoutes();
    const eventFields = () => {
      const action = form.elements.action.value,
        track = [
          'liability-confirmed',
          'conduct-request',
          'conduct-reply',
          'hold-request',
          'hold-confirmed',
          'hold-ended'
        ].includes(action);
      context.panel.querySelector('#recovery-event-fields').hidden =
        action === 'save';
      context.panel.querySelector('#recovery-track-details').hidden = !track;
      context.panel.querySelector('#recovery-close-checks').hidden =
        action !== 'resolution';
      form.elements.eventConfirmed.checked = false;
      form.elements.holdWritten.checked = false;
      form.elements.billReviewed.checked = false;
      form.elements.referralChecked.checked = false;
      for (const [name, show] of Object.entries({
        eventRecipient: track,
        eventLiabilityEnd: action === 'liability-confirmed',
        eventScope: ['hold-request', 'hold-confirmed'].includes(action),
        eventHoldEnd: ['hold-request', 'hold-confirmed'].includes(action),
        eventRelatedHold: action === 'hold-ended',
        holdWritten: action === 'hold-confirmed'
      })) {
        form.elements[name]
          .closest?.('label')
          ?.toggleAttribute('hidden', !show);
      }
      form.elements.eventRecipient.readOnly =
        action === 'liability-confirmed' || action === 'hold-ended';
      if (action === 'liability-confirmed')
        form.elements.eventRecipient.value =
          context.selected.name + ' Council Tax';
      else if (!form.elements.eventRecipient.value)
        form.elements.eventRecipient.value =
          record.referralOrganisation || context.selected.name + ' Council Tax';
    };
    form.elements.action.addEventListener('change', eventFields);
    form.elements.eventRelatedHold.addEventListener('change', () => {
      const hold = record.events.find(
        event =>
          event.id === form.elements.eventRelatedHold.value &&
          event.kind === 'hold-confirmed'
      );
      form.elements.eventRecipient.value = hold?.details.recipient || '';
      form.elements.eventConfirmed.checked = false;
    });
    context.panel
      .querySelector('#recovery-move')
      ?.addEventListener('change', () => {
        context.panel.querySelector('#recovery-use-confirm').checked = false;
        context.panel.querySelector('#recovery-use-report').checked = false;
      });
    context.panel
      .querySelector('#recovery-use-move')
      ?.addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        try {
          const id = context.panel.querySelector('#recovery-move').value,
            selected = moves.find(move => move.id === id),
            latest = getMoves().find(move => move.id === id);
          if (!context.panel.querySelector('#recovery-use-confirm').checked)
            throw new Error(
              'Check the old property and confirm copying its details first.'
            );
          if (
            !selected ||
            !latest ||
            JSON.stringify(selected) !== JSON.stringify(latest) ||
            latest.fromCouncil !== context.councilId
          )
            throw new Error(
              'That moving plan changed or is unavailable. Reopen this record to review the latest plan. Your entered details remain here.'
            );
          const outgoing = [...latest.legs.outgoing.entries]
            .reverse()
            .find(entry =>
              ['reported', 'correction-reported'].includes(entry.kind)
            );
          if (
            context.panel.querySelector('#recovery-use-report').checked &&
            !outgoing
          )
            throw new Error(
              'This plan has no outgoing report recorded. An incoming report or acknowledgement cannot supply it.'
            );
          for (const [key, source] of Object.entries({
            oldAddress: 'oldAddress',
            oldPostcode: 'oldPostcode',
            accountReference: 'oldAccountReference',
            moveOutDate: 'moveOutDate',
            tenancyEndDate: 'oldTenancyEndDate',
            ownershipEndDate: 'oldOwnershipEndDate'
          }))
            form.elements[key].value = latest.details[source] || '';
          if (context.panel.querySelector('#recovery-use-report').checked) {
            form.elements.priorReport.value = 'reported';
            form.elements.priorReportDate.value = outgoing.recordedOn;
            form.elements.priorReportReference.value = outgoing.reference;
            context.panel.querySelector('#recovery-use-report').checked = false;
          }
          form.elements.reviewed.checked = false;
          context.panel.querySelector('#recovery-use-confirm').checked = false;
          error.textContent =
            'Old-property details copied for review. Any existing draft is unchanged; check or rebuild it before saving.';
        } catch (failure) {
          error.textContent = failure.message;
        }
      });
    context.panel
      .querySelector('#recovery-build-draft')
      .addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        try {
          if (
            form.elements.draft.value.trim() &&
            !form.elements.replaceDraft.checked
          )
            throw new Error(
              'Your existing draft is kept. Tick the replacement permission only if you want a fresh suggestion.'
            );
          const next = updateMoveRecovery(record, read());
          form.elements.draft.value = moveRecoveryDraft(next);
          form.elements.reviewed.checked = false;
          form.elements.replaceDraft.checked = false;
          error.textContent =
            'Draft prepared for your review; nothing has been sent.';
        } catch (failure) {
          error.textContent = failure.message;
        }
      });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(context) || context.busy || !form.reportValidity()) return;
      try {
        const changes = read();
        let next = updateMoveRecovery(record, changes);
        if (form.elements.action.value === 'save') {
          if (form.elements.reviewed.checked)
            next = reviewMoveRecovery(next, changes.draft);
          else next = {...next, reviewed: false};
        } else {
          if (
            recoveryFactKeys.some(
              key =>
                JSON.stringify(record[key]) !== JSON.stringify(changes[key])
            )
          )
            throw new Error(
              'Your facts or draft changed. Save and review them before recording an event.'
            );
          if (!record.reviewed || !form.elements.reviewed.checked)
            throw new Error(
              'Review and save these facts and this draft before recording an event.'
            );
          if (!form.elements.eventConfirmed.checked)
            throw new Error(
              'Confirm the event actually happened outside Councilo.'
            );
          const kind = form.elements.action.value,
            input = {
              id: crypto.randomUUID(),
              kind,
              date: form.elements.eventDate.value,
              reference: form.elements.eventReference.value.trim(),
              note: form.elements.eventNote.value.trim()
            };
          if (kind === 'resolution')
            input.details = {
              billReviewed: form.elements.billReviewed.checked,
              referralChecked: form.elements.referralChecked.checked
            };
          if (
            [
              'liability-confirmed',
              'conduct-request',
              'conduct-reply',
              'hold-request',
              'hold-confirmed',
              'hold-ended'
            ].includes(kind)
          ) {
            if (kind === 'hold-confirmed' && !form.elements.holdWritten.checked)
              throw new Error(
                'Check explicit written hold confirmation first. A request or acknowledgement is not a confirmed hold.'
              );
            input.details = {
              recipient: form.elements.eventRecipient.value.trim(),
              scope: ['hold-request', 'hold-confirmed'].includes(kind)
                ? form.elements.eventScope.value
                : '',
              endDate: ['hold-request', 'hold-confirmed'].includes(kind)
                ? form.elements.eventHoldEnd.value
                : '',
              liabilityEndDate:
                kind === 'liability-confirmed'
                  ? form.elements.eventLiabilityEnd.value
                  : '',
              relatedEventId: ''
            };
            if (kind === 'hold-ended') {
              const hold = record.events.find(
                event =>
                  event.id === form.elements.eventRelatedHold.value &&
                  event.kind === 'hold-confirmed'
              );
              if (!hold)
                throw new Error(
                  'Choose the particular written hold whose ending you checked.'
                );
              input.details = {...hold.details, relatedEventId: hold.id};
            }
          }
          next = recordMoveRecoveryEvent(record, input, today());
        }
        await save(context, next);
      } catch (failure) {
        if (current(context))
          error.textContent = failure.message || 'Check the recovery details.';
      }
    });
  }
  return {open, clear};
}
