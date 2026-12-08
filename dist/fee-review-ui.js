import {escapeHTML as escape, today} from './model.js';
import {guidanceStatus, paymentReviewGuidance} from './guidance-status.js';
import {
  freshFeeReview,
  validFeeReview,
  feeReviewParseMoney,
  feeReviewMoney,
  feeReviewTotals,
  feeReviewNotes,
  feeReviewFromCase,
  feeReviewDraft,
  feeReviewCase
} from './fee-review-model.js';
const feeInputMoney = value => (value === null ? '' : (value / 100).toFixed(2));
const feeLink = (url, label) =>
  typeof url === 'string' && url.startsWith('https://')
    ? `<a class="button secondary" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`
    : '';
export function initFeeReview({
  modal,
  billAutofill,
  toast,
  council,
  getIdentityScope = () => null,
  hasStorageConsent = () => false,
  onSave
}) {
  let active = null;
  const current = context =>
    active === context &&
    context.panel?.isConnected &&
    council().id === context.councilId &&
    getIdentityScope() === context.identityScope;
  function clear() {
    const previous = active;
    previous?.billBinding?.clear();
    active = null;
    previous?.panel?.replaceChildren();
  }
  function open(existing = null) {
    const selected = council();
    if (!['newham', 'southwark'].includes(selected.id)) return false;
    const value = existing
      ? feeReviewFromCase(existing)
      : freshFeeReview(selected.id);
    if (!value || value.councilId !== selected.id) {
      clear();
      modal(
        'Keep your original fee record',
        `<p>This saved itemisation was edited or cannot be read safely. It has not been changed. Use the case’s export to keep its original notes and request,\
 then prepare a separate fee review if needed.</p><label class="field">Original notes (read only)<textarea readonly rows="12">\
${escape(existing?.notes || '')}</textarea></label>`
      );
      return false;
    }
    clear();
    const context = {
      councilId: selected.id,
      identityScope: getIdentityScope(),
      selected,
      originalCase: existing ? structuredClone(existing) : null,
      id: existing?.id || crypto.randomUUID(),
      value: structuredClone(value),
      draft: existing?.issue?.draft || '',
      busy: false
    };
    active = context;
    modal('Review council tax fees', '<div id="fee-review-panel"></div>');
    context.panel = document.querySelector('#fee-review-panel');
    render(context);
    return true;
  }
  function render(context) {
    context.billBinding?.clear();
    context.billBinding = null;
    if (!current(context)) return;
    const value = context.value,
      guidance = context.selected.moveRecoveryGuidance,
      routes = guidance?.routes || {},
      disputes = context.selected.disputeGuidance,
      feeStatus = guidanceStatus(context.selected.guidanceTopics?.fees),
      input = (name, label, type = 'text', extra = '') =>
        `<label class="field">${label}<input name="${name}" type="${type}" ${extra} value="${escape(value[name] || '')}"></label>`;
    context.panel.innerHTML = `<p>Copy the principal debt and added charges from the same notice. Blank amounts mean unknown. Councilo can check arithmetic and\
 prepare a request, but cannot decide whether a fee is lawful or whether you owe it.</p><p>Payments you record remain separate: they may already be reflected\
 in the notice. Nothing here changes your saved bill, pays money, sends a challenge or pauses recovery.</p><div class="notice warning">Use the exact dates on\
 your notice. A fee review does not extend a deadline or cancel a hearing. ${guidance?.recoveryNote ? escape(guidance.recoveryNote) : 'Use the council’s\
 official contact route if you need help with a notice.'}</div><div class="button-row">${feeLink(context.selected.contact, 'Open council contact\
 route')}${feeLink(routes.advice?.url, 'Find independent debt advice')}</div>${guidance?.checked ? `<p class="form-hint">Guidance sources checked\
 ${escape(guidance.checked)}; review due ${escape(guidance.reviewAfter)}. Check the linked source before acting. No statutory fee amounts are assumed.</p>\
` : ''}
   <section aria-label="Choose the dispute route"><h3>What are you trying to challenge or change?</h3><p>A payment difficulty, a bill decision, a court charge\
 and an address correction use different routes. Select one subject at a time; keep separate issues separate.</p><label class="field">Subject<select\
 id="fee-dispute-route"><option value="">Choose a subject first</option>${Object.entries(
     {
       earningsHardship: 'Deductions from earnings are causing hardship',
       liability: 'Who is liable / which period is billed',
       discount: 'A discount or exemption decision',
       address: 'Address or moving details',
       courtCosts: 'Court costs added for nonpayment',
       tribunal: 'Prepare for a tribunal route'
     }
   )
     .filter(([key]) => disputes?.routes?.[key])
     .map(
       ([key, label]) =>
         `<option value="${escape(key)}" ${context.route === key ? 'selected' : ''}>${escape(label)}</option>`
     )
     .join(
       ''
     )}</select></label><div id="fee-route-detail"></div><p>${escape(disputes?.feeBoundary || 'Ask the council which route applies to the particular\
 charge.')}</p><p>${escape(disputes?.vtsBoundary || 'Do not assume a tribunal can deal with every payment or recovery dispute.')}</p>\
${feeStatus.messages.map(message => `<p class="notice warning">${escape(message)}</p>`).join('')}<p>Source review date is not an appeal deadline. Copy the\
 actual dates from your decision or notice and check the official instructions.</p></section>
   ${billAutofill ? '<div id="fee-bill-fields"></div>' : ''}<form id="fee-review-form" class="form-grid">
   <h3 class="full-width">1. Copy the notice figures</h3>${input('accountReference', 'Council tax account reference (optional)', 'text', 'maxlength="30"\
 autocomplete="off"')}${input('sourceLabel', 'Notice / bill description (optional)', 'text', 'maxlength="160"')}${input('sourceDate', 'Date on this source\
 (optional)', 'date', `max="${today()}"`)}
   ${[
     ['principalPence', 'Principal council tax debt shown (£)'],
     ['statedTotalPence', 'Total demanded on the same notice (£)'],
     [
       'paymentsPence',
       'Payments you have recorded separately (£; may already be included)'
     ]
   ]
     .map(
       ([key, label]) =>
         `<label class="field">${escape(label)}<input name="${escape(key)}" inputmode="decimal" maxlength="16" value="${escape(feeInputMoney(value[key]))}">\
</label>`
     )
     .join('')}
   <h3 class="full-width">2. Itemise the added charges</h3><p class="form-hint full-width">Use the labels printed on your notice. Leave an unknown amount\
 blank. Mark an entry disputed only if you want to query it, and state your reason. No fee limit or legal test is applied.</p>
   ${value.fees.map((row, index) => `<fieldset class="full-width"><legend>Added charge ${escape(index + 1)}</legend><div class="form-grid"><label\
 class="field">Label on notice<input name="feeLabel${escape(index)}" maxlength="80" value="${escape(row.label)}" required></label><label class="field">Amount\
 (£; blank if unknown)<input name="feeAmount${escape(index)}" inputmode="decimal" maxlength="16" value="${escape(feeInputMoney(row.amountPence))}"></label>\
<label class="checkbox-field"><input name="feeDisputed${escape(index)}" type="checkbox" ${row.disputed ? 'checked' : ''}> I dispute this entry</label><label\
 class="field">My reason / note (required when disputed)<input name="feeReason${escape(index)}" maxlength="160" value="${escape(row.reason)}"></label><button\
 type="button" class="button secondary" id="fee-remove-${escape(index)}">Remove this copied charge</button></div></fieldset>\
`).join('')}${value.fees.length < 6 ? '<button type="button" class="button secondary" id="fee-add">Add a charge (up to 6)</button>' : '<p class="full-width">\
Six-charge limit reached. Keep the original notice; use another review if more entries need checking.</p>'}
   ${input('context', 'What needs checking? (optional, one line)', 'text', 'maxlength="400"')}
   <h3 class="full-width">3. Keep the dates separate</h3>${input('deadline', 'Exact deadline printed on notice\
 (optional)', 'date')}${input('hearingDate', 'Hearing date printed on notice (optional)', 'date')}${input('checkDate', 'My personal next check date\
 (optional)', 'date')}<p class="form-hint full-width">A saved check date does not enable notifications. Case reminders need separate device consent and a\
 running service.</p>${context.originalCase?.status === 'Done' ? '<label class="checkbox-field full-width"><input name="reopen" type="checkbox"> Reopen this\
 completed case for follow-up. No earlier council outcome is changed.</label>' : ''}
   <h3 class="full-width">4. Review your request</h3><button type="button" class="button secondary" id="fee-prepare">${context.draft ? 'Replace request with\
 updated itemisation' : 'Prepare itemisation request'}</button><p class="form-hint full-width">Preparing replaces the request text below using the copied\
 figures. It does not send or save anything. Keep a copy of any edited wording before replacing it.</p><div id="fee-summary" class="full-width" role="status">\
</div><label class="field full-width">Your exact request — editable, not sent<textarea name="draft" maxlength="4000" rows="12">\
${escape(context.draft)}</textarea></label>
   <label class="checkbox-field full-width"><input name="reviewed" type="checkbox"> I checked these figures, any unknowns or disputed entries, and the exact\
 request. This is my record, not council verification.</label><label class="checkbox-field full-width"><input name="storageConsent" type="checkbox"\
 ${hasStorageConsent() ? 'checked disabled' : ''}> ${hasStorageConsent() ? 'Save in my encrypted workspace using my existing permission.' : 'Save in my\
 encrypted workspace (optional).'}</label><p class="form-hint full-width">With secure saving off this stays in the tab and is lost on reload or closing. Do not\
 enter passwords, PINs, card or bank details.</p><button type="button" class="button secondary full-width" id="fee-download-preparation">Download my exact\
 preparation before handoff</button><p class="form-hint full-width">This private copy includes your current itemisation and exact draft. Review it before\
 sharing. Nothing is submitted or attached to an appeal form.</p><div id="fee-error" role="alert" class="full-width"></div><button class="button primary\
 full-width">Save my fee review and request</button></form>`;
    const form = context.panel.querySelector('#fee-review-form'),
      error = context.panel.querySelector('#fee-error'),
      summary = context.panel.querySelector('#fee-summary');
    if (billAutofill) {
      const targets = [
          {
            field: 'accountReference',
            label: 'Council tax account reference',
            source: 'accountReference',
            maxLength: 30
          }
        ],
        live = () =>
          current(context) &&
          !context.busy &&
          context.panel.querySelector('#fee-review-form') === form;
      context.billBinding = billAutofill.bind({
        host: context.panel.querySelector('#fee-bill-fields'),
        councilId: context.councilId,
        label:
          'Copy only the account reference. A bill total is not the principal debt, court costs or amount demanded on a notice.',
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
          for (const key of Object.keys(updates))
            form.elements[key].dispatchEvent?.(
              new Event('input', {bubbles: true})
            );
          return true;
        }
      });
    }
    function showRoute() {
      const key = context.route,
        route = disputes?.routes?.[key],
        node = context.panel.querySelector('#fee-route-detail');
      const payment = paymentReviewGuidance(context.selected, {asOf: today()});
      node.innerHTML = route
        ? `${['liability', 'discount', 'tribunal'].includes(key) ? `<aside class="notice" aria-label="Payments during a challenge"><strong>Payments while a\
 decision is reviewed</strong>${payment.paragraphs.map(text => `<p>${escape(text)}</p>`).join('')}<div class="button-row">\
${payment.routes.map(item => feeLink(item.url, item.label)).join('')}</div></aside>` : ''}<p>${escape(route.note || 'Check the official instructions before\
 proceeding.')}</p>${key === 'tribunal' ? `<p>${escape(disputes.tribunalPreparation)}</p><p>Save your exact preparation securely or download it below before\
 opening the external form. Councilo does not rely on that form saving your progress. Your fee itemisation is not automatically a valid tribunal appeal.</p>\
` : ''}${feeLink(route.url, route.label)}<p>Opening this route does not send the draft, start an appeal or confirm jurisdiction. Any salary or supporting\
 evidence stays with the appropriate official service.</p>`
        : '<p>No appeal route selected. You can still prepare a fee itemisation request below.</p>';
    }
    context.panel
      .querySelector('#fee-dispute-route')
      .addEventListener('change', event => {
        if (!current(context) || context.busy) return;
        context.route = event.target.value;
        showRoute();
      });
    showRoute();
    const capture = () => ({
      ...value,
      ...Object.fromEntries(
        [
          'accountReference',
          'sourceLabel',
          'sourceDate',
          'context',
          'deadline',
          'hearingDate',
          'checkDate'
        ].map(key => [key, form.elements[key].value])
      ),
      ...Object.fromEntries(
        ['principalPence', 'statedTotalPence', 'paymentsPence'].map(key => [
          key,
          feeReviewParseMoney(form.elements[key].value)
        ])
      ),
      fees: value.fees.map((row, index) => ({
        label: form.elements[`feeLabel${index}`].value,
        amountPence: feeReviewParseMoney(
          form.elements[`feeAmount${index}`].value
        ),
        disputed: form.elements[`feeDisputed${index}`].checked,
        reason: form.elements[`feeReason${index}`].value
      }))
    });
    function check(record) {
      if (!validFeeReview(record))
        throw new Error(
          'Check the fee labels and reasons, use one line for each description, and check your dates and amounts. A disputed entry needs a reason.'
        );
      if (record.sourceDate > today())
        throw new Error('The source date cannot be in the future.');
      return record;
    }
    function showTotals(record) {
      const totals = feeReviewTotals(record);
      summary.textContent = `Known itemised charges: ${feeReviewMoney(totals.knownFeeTotalPence)}${totals.unknownFeeCount ? `; ${totals.unknownFeeCount} charge\
 amount(s) unknown` : record.fees.length ? '' : ' (no charges itemised; not a confirmed zero)'}. Principal plus all charges:\
 ${feeReviewMoney(totals.listedTotalPence)}. ${totals.matchesCopiedTotal === false ? 'This differs from the copied total demanded. Check missing entries and\
 payment allocation; no error is assumed.' : totals.matchesCopiedTotal === true ? 'The listed arithmetic matches the copied total; this does not verify the\
 debt or fees.' : 'The total cannot be reconciled from the information recorded.'}${totals.feesExceedPrincipal ? ' Added charges exceed the copied principal\
 debt; this comparison does not establish that they are unlawful.' : ''} Recorded payments are separate and have not been deducted.`;
    }
    function editRows(change) {
      if (!current(context) || context.busy) return;
      try {
        context.value = capture();
        context.draft = form.elements.draft.value;
        change(context.value.fees);
        render(context);
      } catch (failure) {
        error.textContent = failure.message;
      }
    }
    context.panel
      .querySelector('#fee-add')
      ?.addEventListener('click', () =>
        editRows(rows =>
          rows.push({label: '', amountPence: null, disputed: false, reason: ''})
        )
      );
    value.fees.forEach((row, index) =>
      context.panel
        .querySelector(`#fee-remove-${index}`)
        ?.addEventListener('click', () =>
          editRows(rows => rows.splice(index, 1))
        )
    );
    context.panel
      .querySelector('#fee-download-preparation')
      .addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        try {
          const record = check(capture()),
            draft = form.elements.draft.value;
          if (!draft.trim())
            throw new Error(
              'Prepare or write your request before downloading it.'
            );
          const text =
              'PRIVATE PREPARATION — NOT SUBMITTED\n\n' +
              feeReviewNotes(record) +
              '\n\nEXACT DRAFT — NOT SENT\n' +
              draft,
            url = URL.createObjectURL(
              new Blob([text], {type: 'text/plain;charset=utf-8'})
            ),
            link = document.createElement('a');
          link.href = url;
          link.download = 'council-tax-fee-preparation.txt';
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          error.textContent =
            'Preparation downloaded. The council or tribunal has not received it.';
        } catch (failure) {
          error.textContent = failure.message;
        }
      });
    context.panel
      .querySelector('#fee-prepare')
      .addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        try {
          const record = check(capture());
          form.elements.draft.value = feeReviewDraft(
            record,
            context.selected.name
          );
          form.elements.reviewed.checked = false;
          showTotals(record);
          error.textContent = '';
        } catch (failure) {
          error.textContent = failure.message;
        }
      });
    form.addEventListener('input', event => {
      if (!['reviewed', 'storageConsent'].includes(event.target.name))
        form.elements.reviewed.checked = false;
    });
    form.addEventListener('change', event => {
      if (!['reviewed', 'storageConsent'].includes(event.target.name))
        form.elements.reviewed.checked = false;
    });
    if (validFeeReview(value)) showTotals(value);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(context) || context.busy || !form.reportValidity()) return;
      try {
        if (!form.elements.reviewed.checked)
          throw new Error(
            'Review the copied figures and exact request before saving.'
          );
        const record = check(capture());
        showTotals(record);
        const reopen = form.elements.reopen?.checked === true,
          nextCase = feeReviewCase(
            record,
            form.elements.draft.value,
            context.originalCase,
            context.id,
            {reopen}
          ),
          storageConsent =
            hasStorageConsent() || form.elements.storageConsent.checked;
        context.busy = true;
        const controls = [
          ...form.querySelectorAll('button,input,select,textarea')
        ];
        controls.forEach(control => (control.disabled = true));
        let saved;
        try {
          saved = await onSave(nextCase, {
            councilId: context.councilId,
            identityScope: context.identityScope,
            originalCase: context.originalCase
              ? structuredClone(context.originalCase)
              : null,
            storageConsent,
            reopen
          });
        } finally {
          context.busy = false;
          if (current(context))
            controls.forEach(
              control =>
                (control.disabled =
                  control.name === 'storageConsent' && hasStorageConsent())
            );
        }
        if (!current(context)) return;
        if (!saved)
          throw new Error(
            'The save was not confirmed. Your figures and exact request remain here; check the connection and saved case before retrying.'
          );
        context.originalCase = structuredClone(nextCase);
        context.value = record;
        context.draft = nextCase.issue.draft;
        render(context);
        toast?.(
          storageConsent
            ? 'Fee review saved securely. Nothing was sent or paid; no recovery hold was created.'
            : 'Fee review kept in this tab only. It will be lost on reload. Nothing was sent or paid.'
        );
      } catch (failure) {
        if (current(context))
          error.textContent =
            failure.message || 'The fee review could not be saved.';
      }
    });
  }
  return {open, clear};
}
