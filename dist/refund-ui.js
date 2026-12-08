import {escapeHTML as escape, today} from './model.js';
import {
  freshRefund,
  isValidRefund,
  transitionRefund,
  refundStage,
  refundDraft,
  refundSuggestion,
  refundReadingAssessment,
  refundBalanceLabel,
  refundAllocationDraft,
  refundCase,
  REFUND_ROUTE_KINDS
} from './refund-model.js';
const refundAmount = value =>
  value === null ? 'Not recorded' : `£${(value / 100).toFixed(2)}`;
const refundInputMoney = value =>
  value === null ? '' : (value / 100).toFixed(2);
function refundParseMoney(value) {
  if (value === '') return null;
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value))
    throw new Error(
      'Use pounds and up to two decimal places. Leave unknown amounts blank.'
    );
  const [pounds, pence = ''] = value.split('.');
  return Number(pounds) * 100 + Number(pence.padEnd(2, '0'));
}
const refundLink = (url, label) => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return '';
    return `<a class="button secondary" href="${escape(parsed.href)}" target="_blank" rel="noopener noreferrer">${escape(label)}<span class="sr-only"> (opens\
 the council website in a new tab)</span></a>`;
  } catch {
    return '';
  }
};
export function initRefund({
  modal,
  billAutofill,
  council,
  getIdentityScope,
  getReading = () => null,
  hasStorageConsent = () => false,
  onSave,
  toast
}) {
  let active = null;
  const current = context =>
    active === context &&
    context.panel.isConnected &&
    council().id === context.councilId &&
    getIdentityScope() === context.identityScope;
  function open(savedCase = null, seed = null) {
    const selected = council(),
      identityScope = getIdentityScope();
    if (
      (identityScope !== null && !/^[a-f0-9]{64}$/.test(identityScope || '')) ||
      (seed?.councilId && seed.councilId !== selected.id)
    ) {
      toast?.('Open refunds from your current council workspace.');
      return false;
    }
    if (
      savedCase &&
      (!isValidRefund(savedCase.refund) ||
        savedCase.refund.councilId !== selected.id)
    ) {
      toast?.('This refund belongs to another council or needs checking.');
      return false;
    }
    const context = {
      councilId: selected.id,
      identityScope,
      selected,
      originalCase: savedCase ? structuredClone(savedCase) : null,
      id: savedCase?.id || crypto.randomUUID(),
      value: savedCase
        ? structuredClone(savedCase.refund)
        : freshRefund(selected.id),
      busy: false
    };
    active = context;
    modal('Check and track a refund', '<div id="refund-panel"></div>');
    context.panel = document.querySelector('#refund-panel');
    render(context);
    return true;
  }
  function render(context) {
    context.billBinding?.clear();
    if (!current(context)) return;
    const value = context.value,
      config = context.selected.refundGuidance || {},
      locked = Boolean(
        value.sentOn ||
        value.acknowledgedOn ||
        value.chasedOn ||
        value.receivedOn
      );
    const fresh = Boolean(
      config.checkedAt &&
      config.reviewAfter &&
      config.checkedAt <= today() &&
      today() <= config.reviewAfter
    );
    const reading = getReading(),
      assessment = refundReadingAssessment(reading, context.councilId),
      needsAllocation = assessment && assessment.kind !== 'credit-reading';
    const suggestion = !locked
      ? refundSuggestion(reading, context.councilId)
      : null;
    const field = (name, label, type = 'text', extra = '') =>
      `<label class="field">${label}<input name="${name}" type="${type}" ${extra} value="${escape(value[name] || '')}"></label>`;
    const actionOptions = [
      ['save', 'Save details / next check'],
      ...(!locked
        ? [['review', 'Review this request or automatic-refund check']]
        : []),
      ...(value.reviewedOn && value.mode === 'request' && !value.sentOn
        ? [['sent', 'I sent the request myself']]
        : []),
      ...(value.reviewedOn && (value.mode === 'automatic' || value.sentOn)
        ? [
            ...(!value.acknowledgedOn
              ? [['acknowledge', 'I received a council acknowledgement']]
              : []),
            ['chase', 'I followed up with the council myself'],
            ...(!value.receivedOn
              ? [['receive', 'I checked and received the refund']]
              : [])
          ]
        : [])
    ];
    context.panel.innerHTML = `<p class="eyebrow">${escape(context.selected.name)} · ${escape(refundStage(value))}</p>
      <p>A credit is an account entry, not a promise of a refund. Keep each council, account and tax year separate. This tracker never sends a request, moves\
 money or changes your saved bill balance.</p>
      <div class="notice"><p>${escape(context.councilId === 'southwark' ? 'Choose the appropriate refund situation below before opening a form. Standard\
 personal-account rules do not cover every refund.' : config.note || 'Check the current council guidance before requesting a refund.')}</p>\
${context.councilId !== 'southwark' && config.exclusions?.length ? `<p>Check these exceptions first:</p><ul>${config.exclusions.map(item => `<li>\
${escape(item)}</li>`).join('')}</ul>` : ''}<p class="form-hint">${fresh ? `Public guidance checked ${escape(config.checkedAt)}.` : 'The guidance review is due\
 or unavailable. Check the current council page; no council timescale is assumed.'}</p>${refundLink(config.url, 'Read council refund guidance')}\
 ${context.councilId === 'southwark' ? '' : refundLink(config.requestUrl, 'Open council refund / enquiry route')}</div>
      <dl class="metric-list"><dt>Credit recorded for this tax year</dt><dd>${escape(refundAmount(value.creditPence))}</dd><dt>\
${value.mode === 'request' && !value.sentOn ? 'Amount prepared to request — not sent' : 'Amount requested'}</dt><dd>${value.mode === 'automatic' ? 'No request\
 recorded — automatic route' : escape(refundAmount(value.requestedPence))}</dd><dt>Refund received, confirmed by you</dt><dd>\
${escape(refundAmount(value.receivedPence))}${value.receivedOn ? ' on ' + escape(value.receivedOn) : ''}</dd></dl>
      ${value.receivedOn ? '<p class="notice">This receipt is separate from your bill. Councilo has not deducted it from any balance or proved that the account\
 is settled.</p>' : ''}
      ${assessment ? `<section class="notice" aria-label="Separate balances from your saved source"><h3>${needsAllocation ? 'Check allocation before requesting\
 a refund' : 'Balances from your saved source'}</h3><p>Account ${escape(assessment.suggestion.accountReference)}, ${escape(assessment.suggestion.taxYear)} ·\
 source dated ${escape(assessment.suggestion.sourceDate)}. These are saved figures, not a live balance or a confirmed refundable amount.</p><dl\
 class="metric-list"><dt>Selected tax year</dt><dd>${escape(refundBalanceLabel(-assessment.suggestion.creditPence))}</dd><dt>All tax years</dt><dd>\
${escape(refundBalanceLabel(assessment.allYearsBalancePence))}</dd><dt>Arrears recorded separately</dt><dd>\
${escape(refundBalanceLabel(assessment.arrearsPence))}</dd></dl><p>These figures may overlap. Councilo does not add them together, subtract\
 them, or move credit\
 between years or councils.</p>${needsAllocation ? `<p>${assessment.kind === 'total-unknown' ? 'The overall balance is not recorded. A credit in one year does\
 not establish that money is available to refund.' : 'A credit in one tax year appears alongside debt, arrears or a smaller overall credit. Ask the council to\
 explain allocation and confirm any current refundable credit first.'}</p><label class="field">Account review enquiry — editable, not sent or saved as a refund\
 request<textarea id="refund-allocation-draft" rows="8">${escape(refundAllocationDraft(assessment))}</textarea></label><p class="form-hint">Copy this enquiry\
 to the council’s official contact route. Keep a copy if you edit it; this text stays in this open panel only. You can save a tracker with unknown amounts\
 while awaiting a reply. If the council confirms a refundable amount, enter that current amount and its source below.</p>\
${refundLink(context.selected.contact || config.url, 'Open council contact / guidance')}</section>` : '</section>'}` : ''}
      ${suggestion ? `<p class="form-hint">Saved ${suggestion.sourceKind === 'bill' ? 'reviewed bill' : 'manually entered council reading'} suggests a\
 ${escape(refundAmount(suggestion.creditPence))} credit for account ${escape(suggestion.accountReference)}, ${escape(suggestion.taxYear)}, recorded\
 ${escape(suggestion.sourceDate)}. Check it is still current before using it.</p><button type="button" class="button secondary" id="refund-use-reading">Use\
 this suggestion in the draft</button>` : ''}
      ${locked ? '<p class="form-hint">Request and receipt facts are preserved. If they need correction, keep this record and start a separate follow-up\
 case.</p>' : ''}
      ${billAutofill && !locked ? '<div id="refund-bill-fields"></div>' : ''}<form id="refund-form" class="form-grid">
      <fieldset class="full-width" ${locked ? 'disabled' : ''}><legend>Credit and request details</legend><div class="form-grid">${
        context.councilId === 'southwark'
          ? `<label class="field full-width">Which refund situation applies?<select name="routeKind">${Object.entries(
              REFUND_ROUTE_KINDS
            )
              .map(
                ([id, label]) =>
                  `<option value="${escape(id)}" ${id === (value.routeKind || 'unknown') ? 'selected' : ''}>${escape(label)}</option>`
              )
              .join('')}</select></label>`
          : ''
      }
        ${field('accountReference', 'Council tax account reference', 'text', 'maxlength="30" autocomplete="off"')}${field('taxYear', 'Tax year (for example\
 2026/2027)', 'text', 'maxlength="9" pattern="[0-9]{4}/[0-9]{4}"')}
        <label class="field">Credit source<select name="sourceKind">${[
          ['unknown', 'Not known yet'],
          ['resident', 'Credit checked by me'],
          ['bill', 'Reviewed bill'],
          ['reading', 'Saved council reading']
        ]
          .map(
            ([id, label]) =>
              `<option value="${escape(id)}" ${id === value.sourceKind ? 'selected' : ''}>${escape(label)}</option>`
          )
          .join('')}</select></label>
        ${field('sourceReference', 'Source reference or short description — no bank details', 'text', 'maxlength="160"')}${field('sourceDate', 'Date of that\
 credit source', 'date', `max="${today()}"`)}
        <label class="field">Credit amount (£; blank if unknown)<input name="creditPence" inputmode="decimal"\
 value="${escape(refundInputMoney(value.creditPence))}"></label>
        <label class="field">Refund route<select name="mode"><option value="request" ${value.mode === 'request' ? 'selected' : ''}>Prepare a request /\
 enquiry</option>${context.councilId === 'newham' ? `<option value="automatic" ${value.mode === 'automatic' ? 'selected' : ''}>Check Newham automatic moving\
 refund</option>` : ''}</select></label>
        <label class="field">Amount to request (£; leave blank for automatic route)<input name="requestedPence" inputmode="decimal"\
 value="${escape(refundInputMoney(value.requestedPence))}"></label>
      </div></fieldset>
      ${context.councilId === 'southwark' ? '<div id="refund-route-panel" class="full-width notice"></div>' : ''}
      ${context.councilId === 'newham' ? `<label class="checkbox-field full-width"><input name="automaticConfirmed" type="checkbox"> For the automatic route, I\
 checked all these conditions: ${escape((config.automaticConditions || []).join('; '))}. This is my confirmation, not a council decision.</label>` : ''}
      ${needsAllocation && !locked ? `<label class="checkbox-field full-width"><input name="allocationConfirmed" type="checkbox"> Before reviewing or recording\
 a request for the account and tax year shown above, ${assessment.kind === 'total-unknown' ? 'I understand the overall balance is unknown and I separately\
 checked the current refundable amount with the council' : 'I checked allocation and the current refundable amount with the council'}. I entered that amount\
 and the source of this confirmation in credit and request details. This is my record, not Councilo’s verification.</label>` : ''}
      <label class="field full-width">What are you recording?<select name="action">${actionOptions.map(([id, label]) => `<option value="${escape(id)}">\
${escape(label)}</option>`).join('')}</select></label>
      <div id="refund-event-fields" class="full-width form-grid" hidden><label class="field">Date this happened<input name="eventDate" type="date"\
 max="${today()}"></label><label class="field" id="refund-ack-field" hidden>Council acknowledgement reference (optional)<input name="eventReference"\
 maxlength="80" autocomplete="off"></label><label class="field" id="refund-receipt-field" hidden>Actual refund received (£)<input name="eventAmount"\
 inputmode="decimal"></label></div>
      ${field('checkDate', 'My next check date (optional)', 'date')}<p class="form-hint full-width">This is a date you choose to check progress, not a promised\
 council deadline or an enabled notification. Do not add bank account, payment-card, PIN or password details.</p>
      <label class="checkbox-field full-width"><input name="confirmed" type="checkbox" required> I checked these details and confirm that any event I record\
 actually happened.</label><label class="checkbox-field full-width"><input name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked\
 disabled' : ''}> ${hasStorageConsent() ? 'Save in my encrypted workspace using my existing storage permission.' : 'Save this tracker in my encrypted workspace\
 (optional).'}</label><p class="form-hint full-width">If you leave secure saving off, this tracker stays in this tab and will be lost on reload or closing.\
 Sign-in is needed for encrypted saving.</p>
      <div id="refund-error" class="full-width" role="alert"></div><div class="form-actions full-width"><button class="button primary">Save this refund\
 step</button></div></form>
      ${value.reviewedOn ? `<h3>${value.sentOn || value.mode === 'automatic' ? 'Reviewed follow-up text' : 'Reviewed request text — not sent'}</h3><label\
 class="field">Copy and use this only after checking it<textarea readonly rows="7">${escape(refundDraft(value))}</textarea></label><p class="form-hint">Use the\
 council’s secure route for any financial evidence it requests. Councilo does not collect bank details or submit this text.</p>` : ''}`;
    const form = context.panel.querySelector('#refund-form');
    if (billAutofill && !locked) {
      const targets = [
          {
            field: 'accountReference',
            label: 'Council tax account reference',
            source: 'accountReference',
            maxLength: 30
          },
          {field: 'taxYear', label: 'Tax year', source: 'taxYear', maxLength: 9}
        ],
        live = () =>
          current(context) &&
          !context.busy &&
          context.panel.querySelector('#refund-form') === form;
      context.billBinding = billAutofill.bind({
        host: context.panel.querySelector('#refund-bill-fields'),
        councilId: context.councilId,
        label:
          'Copy only the account and tax year. A printed bill amount is not a refundable credit.',
        targets,
        isCurrent: live,
        read: () => ({
          ...Object.fromEntries(
            targets.map(t => [t.field, form.elements[t.field].value])
          ),
          __form: JSON.stringify(
            Array.from(form.querySelectorAll('input,select,textarea')).map(
              n => [n.name, n.value, !!n.checked]
            )
          )
        }),
        apply: updates => {
          if (
            !live() ||
            Object.entries(updates).some(
              ([key, value]) =>
                !targets.some(
                  t =>
                    t.field === key &&
                    typeof value === 'string' &&
                    value.length <= t.maxLength
                )
            )
          )
            return false;
          for (const [key, value] of Object.entries(updates))
            form.elements[key].value = value;
          form.elements.confirmed.checked = false;
          if (form.elements.allocationConfirmed)
            form.elements.allocationConfirmed.checked = false;
          for (const key of Object.keys(updates))
            form.elements[key].dispatchEvent(
              new Event('input', {bubbles: true})
            );
          return true;
        }
      });
    }

    const selectedRoute = () => {
      const key = form.elements.routeKind?.value || 'unknown';
      return config.routes?.[key === 'no-uk-bank' ? 'noUKBank' : key];
    };
    const routeFresh = route =>
      Boolean(
        route?.checked &&
        route.reviewAfter &&
        route.checked <= today() &&
        today() <= route.reviewAfter
      );
    const updateRoute = () => {
      if (context.councilId !== 'southwark') return;
      const route = selectedRoute(),
        node = context.panel.querySelector('#refund-route-panel');
      node.innerHTML = `<h3>Selected refund route</h3><p>${escape(route?.note || 'This route has not been verified. Ask the council which refund process\
 applies.')}</p><p>${routeFresh(route) ? 'Public entry instructions checked ' + escape(route.checked) + '.' : 'Source review is due or unavailable. Recheck the\
 official guidance; a draft can still be saved.'}</p>${refundLink(route?.url || context.selected.contact, route?.label || 'Ask the council about the correct\
 route')}<p>Opening a route does not submit a request, establish an available credit, or record a refund. Provide any bank, company or probate evidence\
 directly to the council; do not put it in Councilo.</p>${locked && !value.routeKind ? '<p>The route used for this older recorded request was not saved. Its\
 history is retained without guessing a route. Use a separate follow-up if it needs correction.</p>' : ''}`;
    };
    updateRoute();
    form.elements.routeKind?.addEventListener('change', () => {
      updateRoute();
      form.elements.confirmed.checked = false;
      if (form.elements.allocationConfirmed)
        form.elements.allocationConfirmed.checked = false;
    });
    const updateEvents = () => {
      const action = form.elements.action.value;
      context.panel.querySelector('#refund-event-fields').hidden = [
        'save',
        'review'
      ].includes(action);
      context.panel.querySelector('#refund-ack-field').hidden =
        action !== 'acknowledge';
      context.panel.querySelector('#refund-receipt-field').hidden =
        action !== 'receive';
    };
    form.elements.action.addEventListener('change', updateEvents);
    for (const name of [
      'accountReference',
      'taxYear',
      'sourceKind',
      'sourceReference',
      'sourceDate',
      'creditPence',
      'requestedPence',
      'mode',
      ...(context.councilId === 'southwark' ? ['routeKind'] : [])
    ])
      form.elements[name].addEventListener('input', () => {
        if (form.elements.allocationConfirmed)
          form.elements.allocationConfirmed.checked = false;
      });
    context.panel
      .querySelector('#refund-use-reading')
      ?.addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        for (const [key, item] of Object.entries(suggestion))
          if (form.elements[key])
            form.elements[key].value =
              key === 'creditPence' ? refundInputMoney(item) : item;
        form.elements.confirmed.checked = false;
      });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(context) || context.busy || !form.reportValidity()) return;
      const error = context.panel.querySelector('#refund-error');
      error.textContent = '';
      try {
        const action = form.elements.action.value;
        const latestAssessment = refundReadingAssessment(
          getReading(),
          context.councilId
        );
        const relevant =
          latestAssessment &&
          latestAssessment.kind !== 'credit-reading' &&
          form.elements.accountReference.value.trim() ===
            latestAssessment.suggestion.accountReference &&
          form.elements.taxYear.value.trim() ===
            latestAssessment.suggestion.taxYear;
        if (['review', 'sent'].includes(action) && relevant) {
          if (JSON.stringify(latestAssessment) !== JSON.stringify(assessment))
            throw new Error(
              'The saved balance changed while this form was open. Save your draft, then reopen it to review the current separate balances.'
            );
          if (!form.elements.allocationConfirmed?.checked)
            throw new Error(
              'Ask the council to check allocation and the current refundable amount first, then confirm that review. You can save details with unknown amounts\
 while waiting.'
            );
        }
        if (!['save', 'review'].includes(action)) {
          const edited =
            (form.elements.routeKind &&
              (form.elements.routeKind.value || 'unknown') !==
                (context.value.routeKind || 'unknown')) ||
            [
              'accountReference',
              'taxYear',
              'sourceKind',
              'sourceReference',
              'sourceDate',
              'mode'
            ].some(
              key => form.elements[key].value.trim() !== context.value[key]
            ) ||
            refundParseMoney(form.elements.creditPence.value.trim()) !==
              context.value.creditPence ||
            refundParseMoney(form.elements.requestedPence.value.trim()) !==
              context.value.requestedPence;
          if (edited)
            throw new Error(
              'Credit or request details changed. Save the edited draft and review it before recording an event.'
            );
        }
        const input = ['save', 'review'].includes(action)
          ? {
              ...Object.fromEntries(
                [
                  'accountReference',
                  'taxYear',
                  'sourceKind',
                  'sourceReference',
                  'sourceDate',
                  'mode',
                  'checkDate'
                ].map(key => [key, form.elements[key].value.trim()])
              ),
              creditPence: refundParseMoney(
                form.elements.creditPence.value.trim()
              ),
              requestedPence: refundParseMoney(
                form.elements.requestedPence.value.trim()
              ),
              automaticConfirmed:
                form.elements.automaticConfirmed?.checked === true,
              ...(context.councilId === 'southwark' &&
              (Object.hasOwn(context.value, 'routeKind') ||
                form.elements.routeKind.value !== 'unknown')
                ? {routeKind: form.elements.routeKind.value}
                : {})
            }
          : {
              date: form.elements.eventDate.value,
              reference: form.elements.eventReference.value.trim(),
              amountPence: refundParseMoney(
                form.elements.eventAmount.value.trim()
              ),
              checkDate: form.elements.checkDate.value
            };
        if (
          action === 'review' &&
          context.councilId === 'southwark' &&
          !routeFresh(selectedRoute())
        )
          throw new Error(
            'The selected refund route needs its source review refreshed. Check the official guidance or contact the council; you can save a draft.'
          );
        if (action === 'review' && !fresh)
          throw new Error(
            'Check the council guidance and ask for its source review to be refreshed before marking this request reviewed. You can save a draft.'
          );
        const next = transitionRefund(context.value, action, input),
          nextCase = refundCase(
            next,
            context.originalCase,
            context.id,
            today(),
            action
          );
        context.busy = true;
        const controls = Array.from(
          form.querySelectorAll('button,input,select,textarea')
        );
        controls.forEach(control => {
          control.disabled = true;
        });
        let saved;
        try {
          saved = await onSave(nextCase, {
            councilId: context.councilId,
            identityScope: context.identityScope,
            originalCase: context.originalCase
              ? structuredClone(context.originalCase)
              : null,
            storageConsent: form.elements.storageConsent.checked === true
          });
        } finally {
          context.busy = false;
          if (current(context))
            controls.forEach(control => {
              control.disabled =
                control.name === 'storageConsent' && hasStorageConsent();
            });
        }
        if (!current(context)) return;
        if (!saved)
          throw new Error(
            'This step was not saved. Your entered details are still here; try again after checking your connection.'
          );
        context.originalCase = structuredClone(nextCase);
        context.value = next;
        render(context);
        toast?.(
          form.elements.storageConsent.checked
            ? 'Refund step saved securely. No council contact or payment was made.'
            : 'Refund step kept in this tab only. It will be lost on reload.'
        );
      } catch (exception) {
        if (current(context))
          error.textContent =
            exception.message || 'The refund step could not be saved.';
      }
    });
  }
  return {
    open,
    clear() {
      active?.billBinding?.clear();
      active?.panel.replaceChildren();
      active = null;
    }
  };
}
