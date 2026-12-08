import {escapeHTML as escape} from './model.js';
import {
  freshPaymentChange,
  paymentChangeFromCase,
  paymentChangeDraft,
  paymentChangeCase
} from './payment-change-model.js';
const pcLink = (url, label) =>
  typeof url === 'string' && url.startsWith('https://')
    ? `<a class="button secondary" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`
    : '';
export function initPaymentChange({
  modal,
  toast,
  council,
  getIdentityScope = () => null,
  hasStorageConsent = () => false,
  onSave
}) {
  let active = null;
  const current = c =>
    active === c &&
    c.panel.isConnected &&
    getIdentityScope() === c.identityScope &&
    council().id === c.councilId;
  function clear() {
    const prior = active;
    active = null;
    prior?.panel.replaceChildren();
  }
  function open(existing = null) {
    const selected = council(),
      value = existing
        ? paymentChangeFromCase(existing)
        : freshPaymentChange(selected.id);
    clear();
    if (!value || value.councilId !== selected.id) {
      modal(
        'Keep the original payment request',
        `<p>This preparation cannot be read safely. Export its notes before creating a separate request.</p><textarea readonly>\
${escape(existing?.notes || '')}</textarea>`
      );
      return false;
    }
    const c = {
      selected,
      councilId: selected.id,
      identityScope: getIdentityScope(),
      originalCase: existing ? structuredClone(existing) : null,
      id: existing?.id || crypto.randomUUID(),
      busy: false
    };
    active = c;
    modal(
      'Ask for a Direct Debit date that fits payday',
      '<div id="payment-change-panel"></div>'
    );
    c.panel = document.querySelector('#payment-change-panel');
    const g = selected.paymentDateGuidance,
      days = Array.isArray(g?.options)
        ? g.options.filter(n => Number.isInteger(n) && n >= 1 && n <= 31)
        : [],
      field = (key, label, max) =>
        `<label class="field">${label}<input name="${key}" maxlength="${max}" value="${escape(value[key])}"></label>`;
    c.panel.innerHTML = `<p>Prepare a request about an existing Direct Debit. Councilo does not collect bank details, set up a mandate, send this request or\
 change your current payment dates.</p><p>${escape(g?.note || 'Ask your council which collection dates are available for your account.')}</p>${g ? `<p>\
Published days: ${days.length ? escape(days.join(', ')) : 'check with the council'}. Guidance checked ${escape(g.checked)}; review due\
 ${escape(g.reviewAfter)}.</p>${g.reviewAfter < new Date().toISOString().slice(0, 10) ? '<p class="notice warning">These options need a fresh source check.\
 Confirm availability with the council.</p>' : ''}` : ''}<div class="button-row">${pcLink(g?.route?.url, g?.route?.label || 'Check official payment\
 options')}${pcLink(selected.contact, 'Open council contact route')}</div><p>A request or acknowledgement is not confirmation. Ask what happens to the next\
 scheduled collection and check the effective date in the council’s written response. Record that response in this case; update your saved schedule only after\
 reviewing it.</p>
   <form id="payment-change-form" class="form-grid">${field('accountReference', 'Council tax account reference (optional)', 30)}${field('taxYear', 'Tax year,\
 such as 2026/2027 (optional)', 9)}<label class="field">Current monthly collection day (blank if unknown)<input name="currentDay" type="number" min="1"\
 max="31" value="${escape(value.currentDay ?? '')}"></label><label class="field">Preferred monthly day to request<input name="preferredDay" type="number"\
 min="1" max="31" value="${escape(value.preferredDay ?? '')}" required><span class="form-hint">A preference is not an available or agreed date. Use the\
 official options above as a starting point.</span></label>${field('payday', 'Usual payday (optional, no salary or bank details)', 80)}${field('reason', 'Why\
 this would help (optional)', 300)}<label class="field">Personal date to check for a response (optional)<input name="checkDate" type="date"\
 value="${escape(value.checkDate)}"></label><button id="payment-change-prepare" type="button" class="button secondary full-width">${existing ? 'Replace draft\
 with a fresh request' : 'Prepare request'}</button><p class="form-hint full-width">Preparing replaces the editable request below. Copy any wording you want to\
 keep first.</p><label class="field full-width">Reviewable request<textarea name="draft" rows="12" maxlength="4000">\
${escape(existing?.issue?.draft || '')}</textarea></label><label class="checkbox-field full-width"><input name="reviewed" type="checkbox" required> I reviewed\
 these details and the request. This does not confirm a payment-date change.</label>${existing?.status === 'Done' ? '<label class="checkbox-field full-width">\
<input name="reopen" type="checkbox">Reopen this completed case for follow-up</label>' : ''}<label class="checkbox-field full-width"><input\
 name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked disabled' : ''}> Save this preparation encrypted in my signed-in workspace. If\
 unchecked, keep it in this tab only.</label><div id="payment-change-error" role="alert" class="full-width"></div><button type="submit" class="button primary">\
Save my reviewed request</button></form>`;
    const form = c.panel.querySelector('#payment-change-form'),
      error = c.panel.querySelector('#payment-change-error'),
      read = () => {
        const day = key =>
          form.elements[key].value.trim() === ''
            ? null
            : /^\d{1,2}$/.test(form.elements[key].value)
              ? Number(form.elements[key].value)
              : NaN;
        return {
          version: 1,
          councilId: c.councilId,
          accountReference: form.elements.accountReference.value.trim(),
          taxYear: form.elements.taxYear.value.trim(),
          currentDay: day('currentDay'),
          preferredDay: day('preferredDay'),
          payday: form.elements.payday.value.trim(),
          reason: form.elements.reason.value.trim(),
          checkDate: form.elements.checkDate.value
        };
      };
    form.addEventListener('input', event => {
      if (!['reviewed', 'storageConsent', 'reopen'].includes(event.target.name))
        form.elements.reviewed.checked = false;
    });
    c.panel
      .querySelector('#payment-change-prepare')
      .addEventListener('click', () => {
        if (!current(c) || c.busy) return;
        try {
          form.elements.draft.value = paymentChangeDraft(read(), selected.name);
          form.elements.reviewed.checked = false;
          error.textContent =
            'Request prepared locally. Review it before saving; nothing has been sent.';
        } catch (e) {
          error.textContent = e.message;
        }
      });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(c) || c.busy) return;
      try {
        if (!form.reportValidity() || !form.elements.reviewed.checked)
          throw new Error(
            'Review the request and choose the confirmation before saving.'
          );
        const reopen = form.elements.reopen?.checked === true,
          next = paymentChangeCase(
            read(),
            form.elements.draft.value,
            c.originalCase,
            c.id,
            {reopen}
          ),
          storageConsent =
            hasStorageConsent() || form.elements.storageConsent.checked;
        if (storageConsent && !c.identityScope)
          throw new Error(
            'Sign in before choosing encrypted storage, or keep this preparation in the tab.'
          );
        c.busy = true;
        form
          .querySelectorAll('input,textarea,button')
          .forEach(n => (n.disabled = true));
        const saved = await onSave(next, {
          councilId: c.councilId,
          identityScope: c.identityScope,
          originalCase: c.originalCase,
          storageConsent,
          reopen
        });
        if (!current(c)) return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your request is still here.'
          );
        c.originalCase = structuredClone(next);
        toast(
          storageConsent
            ? 'Request saved securely. Nothing sent or changed at the council.'
            : 'Request kept in this tab. Refreshing may lose it.'
        );
        error.textContent =
          'Next: use the council contact route yourself, then record its response in this case. Check the confirmed schedule before updating reminders.';
      } catch (e) {
        if (current(c)) error.textContent = e.message;
      } finally {
        if (current(c)) {
          c.busy = false;
          form
            .querySelectorAll('input,textarea,button')
            .forEach(
              n =>
                (n.disabled =
                  n.name === 'storageConsent' && hasStorageConsent())
            );
        }
      }
    });
    return true;
  }
  return {open, clear};
}
