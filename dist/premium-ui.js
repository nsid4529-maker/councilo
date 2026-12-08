import {escapeHTML as escape, today} from './model.js';
import {
  PREMIUM_USES,
  freshPremium,
  validPremium,
  premiumAssessment,
  premiumDraft,
  premiumFromCase,
  premiumCase
} from './premium-model.js';
const premiumLink = route =>
  route && typeof route.url === 'string' && route.url.startsWith('https://')
    ? `<a class="button secondary" href="${escape(route.url)}" target="_blank" rel="noopener noreferrer">${escape(route.label)}<span class="sr-only"> (opens\
 official website)</span></a>`
    : '';
export function initPremium({
  modal,
  council,
  getIdentityScope,
  hasStorageConsent = () => false,
  onSave,
  toast
}) {
  let active = null;
  const current = c =>
    active === c &&
    c.panel.isConnected &&
    c.scope === getIdentityScope() &&
    c.councilId === council().id;
  function clear() {
    active?.panel?.replaceChildren();
    active = null;
  }
  function open(existing = null) {
    const selected = council();
    if (!['newham', 'southwark'].includes(selected.id)) return false;
    const value = existing
      ? premiumFromCase(existing)
      : freshPremium(selected.id);
    if (!value || value.councilId !== selected.id) {
      toast?.(
        'The original property preparation cannot be read safely. Keep its export before starting a separate check.'
      );
      return false;
    }
    clear();
    const c = {
      scope: getIdentityScope(),
      councilId: selected.id,
      selected,
      value,
      existing: existing ? structuredClone(existing) : null,
      id: existing?.id || crypto.randomUUID(),
      busy: false
    };
    active = c;
    modal('Empty property or second home', '<div id="premium-panel"></div>');
    c.panel = document.querySelector('#premium-panel');
    render(c);
    return true;
  }
  function render(c) {
    if (!current(c)) return;
    const g = c.selected.premiumGuidance,
      v = c.value;
    c.panel.innerHTML = `<p>Check a property’s history before assuming a new purchase starts a new empty period. This prepares questions for\
 ${escape(c.selected.name)}; it does not decide liability or award an exception.</p>${!g ? '<p class="notice warning">Current guidance is unavailable. Ask the\
 council directly; no threshold date will be suggested.</p>' : ''}<p>${escape(g?.historyNote || 'Ask the council for the previous empty-property\
 history.')}</p><p>${escape(g?.definition || 'Ask the council whether this is a second home.')}</p>${(g?.conflicts || []).map(text => `<p class="notice\
 warning">${escape(text)}</p>`).join('')}
  <form id="premium-form" class="form-grid"><label class="field full-width">Property address or private label<input name="property" maxlength="160" required\
 value="${escape(v.property)}"></label><label class="field">Council tax account reference, if known<input name="accountReference" maxlength="30"\
 value="${escape(v.accountReference)}"></label><label class="field">How is this property used?<select name="use">${Object.entries(
    PREMIUM_USES
  )
    .map(
      ([key, label]) =>
        `<option value="${escape(key)}" ${v.use === key ? 'selected' : ''}>${escape(label)}</option>`
    )
    .join('')}</select></label>
  <label class="field">Date it first became empty and substantially unfurnished, if known<input name="emptySince" type="date" max="${today()}"\
 value="${escape(v.emptySince)}"></label><label class="field">Your purchase or tenancy start date, if known<input name="acquiredOn" type="date"\
 max="${today()}" value="${escape(v.acquiredOn)}"></label><label class="field">Have you checked the earlier property history with the seller, landlord or\
 council?<select name="historyKnown"><option value="unknown" ${v.historyKnown === 'unknown' ? 'selected' : ''}>Not yet / history unknown</option><option\
 value="confirmed" ${v.historyKnown === 'confirmed' ? 'selected' : ''}>I checked the history, including before I took over</option></select></label><label\
 class="field">Any occupation or substantial furnishing since that empty-since date?<select name="interruption">${[
    ['unknown', 'Not sure'],
    ['yes', 'Yes — the council must check its effect'],
    ['no', 'No — continuous empty and unfurnished period']
  ]
    .map(
      ([key, label]) =>
        `<option value="${escape(key)}" ${v.interruption === key ? 'selected' : ''}>${escape(label)}</option>`
    )
    .join(
      ''
    )}</select></label><p class="form-hint full-width">${escape(g?.breakNote || 'Ask the council to check any interruption; no reset is assumed.')}</p>
  <section class="full-width"><h3>Which exception topics should the council check?</h3><p>${escape(g?.exceptionNote || 'No exception is awarded here.')}</p>\
${(g?.topics || []).map(t => `<label class="checkbox-field"><input name="topic-${escape(t.id)}" type="checkbox" ${v.topics.includes(t.id) ? 'checked' : ''}>\
${escape(t.label)}</label><p class="form-hint">${escape(t.modes.map(mode => PREMIUM_USES[mode]).join(' / '))}: ${escape(t.note)}</p>`).join('')}<p>Leave all\
 unchecked if unsure. A checked topic is a question, not a finding that you qualify. Do not add medical, benefits, probate or financial evidence here; provide\
 requested evidence directly through the council’s official route.</p></section>
  <div id="premium-assessment" class="full-width" role="status"></div><button id="premium-use-date" type="button" class="button secondary">Use the suggested\
 personal review date</button><label class="field">My next date to check this<input name="checkDate" type="date" value="${escape(v.checkDate)}"></label><p\
 class="form-hint full-width">This is a personal check date, not a council deadline. Saving it does not switch on notifications. Device reminders need separate\
 consent and setup.</p>
  <label class="field full-width">My exact enquiry — editable, not sent<textarea name="draft" maxlength="1800" rows="8">${escape(v.draft)}</textarea></label>\
<label class="checkbox-field full-width"><input name="replaceDraft" type="checkbox"> Replace my existing enquiry with a new draft from these answers.</label>\
<button id="premium-prepare" type="button" class="button secondary">Prepare my enquiry</button>
  ${c.existing?.deadline || c.existing?.hearingDate ? `<p class="notice danger full-width">Existing notice deadline: ${escape(c.existing.deadline || 'not\
 recorded')}; hearing: ${escape(c.existing.hearingDate || 'not recorded')}. This preparation does not pause either.</p>\
` : ''}${c.existing?.status === 'Done' ? '<label class="checkbox-field full-width"><input name="reopen" type="checkbox"> Reopen this completed case for my new\
 check.</label>' : ''}
  <label class="checkbox-field full-width"><input name="reviewed" type="checkbox"> I checked these property answers and my exact enquiry. Nothing here confirms\
 an exception, council response or payment.</label><label class="checkbox-field full-width"><input name="storageConsent" type="checkbox"\
 ${hasStorageConsent() ? 'checked disabled' : ''}> ${hasStorageConsent() ? 'Keep this using my existing Councilo saving permission.' : 'Save\
 this in my Councilo\
 account (optional); otherwise it stays in this tab only.'}</label><p id="premium-error" class="full-width" role="alert"></p><button class="button primary">\
Save my property check</button></form>
  <details><summary>Official guidance and manual application routes</summary><p>${escape(g?.emptySummary || '')}</p><p>${escape(g?.secondSummary || '')}</p><p>\
Sources checked ${escape(g?.checked || 'not recorded')}; review due ${escape(g?.reviewAfter || 'not recorded')}. These are source-maintenance dates, not legal\
 deadlines. Ask the council for the applicable decision and revised bill; opening a form submits nothing.</p><div class="button-row">${Object.values(
    g?.routes || {}
  )
    .map(premiumLink)
    .join('')}</div></details>`;
    const form = c.panel.querySelector('#premium-form'),
      error = c.panel.querySelector('#premium-error');
    const read = () => ({
      ...v,
      ...Object.fromEntries(
        [
          'property',
          'accountReference',
          'use',
          'emptySince',
          'acquiredOn',
          'historyKnown',
          'interruption',
          'checkDate',
          'draft'
        ].map(key => [key, form.elements[key].value])
      ),
      topics: (g?.topics || [])
        .filter(t => form.elements['topic-' + t.id].checked)
        .map(t => t.id)
    });
    const assess = () => {
      const result = premiumAssessment(read(), g, today());
      c.panel.querySelector('#premium-assessment').textContent =
        (!result.fresh
          ? 'Source check is overdue or unavailable. Confirm current guidance with the council. '
          : '') + result.timing;
      c.panel.querySelector('#premium-use-date').disabled =
        !result.warningDate || result.warningDate < today();
      return result;
    };
    const changed = e => {
      if (
        !['reviewed', 'storageConsent', 'replaceDraft', 'reopen'].includes(
          e.target.name
        )
      )
        form.elements.reviewed.checked = false;
      try {
        assess();
      } catch {
        c.panel.querySelector('#premium-assessment').textContent =
          'Check the property fields; no date has been calculated.';
        c.panel.querySelector('#premium-use-date').disabled = true;
      }
    };
    form.addEventListener('input', changed);
    form.addEventListener('change', changed);
    assess();
    c.panel.querySelector('#premium-use-date').addEventListener('click', () => {
      if (!current(c) || c.busy) return;
      const result = assess();
      if (result.warningDate && result.warningDate >= today()) {
        form.elements.checkDate.value = result.warningDate;
        form.elements.reviewed.checked = false;
      }
    });
    c.panel.querySelector('#premium-prepare').addEventListener('click', () => {
      if (!current(c) || c.busy) return;
      try {
        if (
          form.elements.draft.value.trim() &&
          !form.elements.replaceDraft.checked
        )
          throw new Error(
            'Your enquiry already contains text. Confirm replacement or keep editing it.'
          );
        form.elements.draft.value = premiumDraft(read(), g);
        form.elements.reviewed.checked = false;
        form.elements.replaceDraft.checked = false;
        error.textContent =
          'Draft prepared only. Use an official route yourself after reviewing.';
      } catch (e) {
        error.textContent = e.message;
      }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(c) || c.busy || !form.reportValidity()) return;
      try {
        if (!form.elements.reviewed.checked)
          throw new Error(
            'Review your current answers and enquiry before saving.'
          );
        const next = read();
        if (
          !validPremium(next) ||
          [next.emptySince, next.acquiredOn].some(day => day && day > today())
        )
          throw new Error(
            'Check actual property dates; leave unknown dates blank rather than guessing.'
          );
        const reopen = form.elements.reopen?.checked === true,
          item = premiumCase(next, c.existing, c.id, {reopen}),
          metadata = {
            councilId: c.councilId,
            identityScope: c.scope,
            originalCase: c.existing ? structuredClone(c.existing) : null,
            storageConsent:
              hasStorageConsent() || form.elements.storageConsent.checked,
            reopen
          };
        c.busy = true;
        form
          .querySelectorAll('button,input,select,textarea')
          .forEach(n => (n.disabled = true));
        const saved = await onSave(item, metadata);
        if (!current(c)) return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your preparation is still here.'
          );
        c.value = next;
        c.existing = structuredClone(item);
        render(c);
        toast?.(
          metadata.storageConsent
            ? 'Property check saved. Nothing was sent to the council.'
            : 'Property check kept in this tab only; closing or reload loses it.'
        );
      } catch (e) {
        if (current(c)) error.textContent = e.message;
      } finally {
        c.busy = false;
        if (current(c)) {
          form
            .querySelectorAll('button,input,select,textarea')
            .forEach(
              n =>
                (n.disabled =
                  n.name === 'storageConsent' && hasStorageConsent())
            );
          assess();
        }
      }
    });
  }
  return {open, clear};
}
