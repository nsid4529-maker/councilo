import {escapeHTML as escape, today} from './model.js';
import {
  CTR_STAGES,
  CTR_TOPICS,
  CTR_READY,
  freshCtrPreparation,
  isValidCtrPreparation,
  updateCtrPreparation,
  ctrPreparationPlan,
  ctrPreparationCase
} from './ctr-preparation.js';
const ctrLink = route => {
  try {
    const url = new URL(route?.url);
    return url.protocol === 'https:'
      ? `<a class="button secondary" href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">${escape(route.label || 'Open official\
 instructions')}<span class="sr-only"> (opens council website)</span></a>`
      : '';
  } catch {
    return '';
  }
};
export function initCtrPreparation({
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
    c.councilId === council().id &&
    c.scope === getIdentityScope();
  function clear() {
    active?.panel?.replaceChildren();
    active = null;
  }
  function open(existing = null) {
    const selected = council(),
      scope = getIdentityScope();
    if (
      !['newham', 'southwark'].includes(selected.id) ||
      (scope !== null && !/^[a-f0-9]{64}$/.test(scope || ''))
    )
      return false;
    if (
      existing &&
      (existing.type !== 'ctr-preparation' ||
        (existing.ctrPreparation &&
          (!isValidCtrPreparation(existing.ctrPreparation) ||
            existing.ctrPreparation.councilId !== selected.id)))
    ) {
      toast?.('Open this preparation in its original council workspace.');
      return false;
    }
    const support = selected.supportGuidance || {},
      guide = selected.ctrPreparationGuidance || {
        checked: support.checked,
        reviewAfter: support.reviewAfter,
        routes: {guidance: {url: support.url, label: support.label}},
        sources: support.sources
      };
    clear();
    const c = {
      selected,
      councilId: selected.id,
      scope,
      guide,
      value: existing?.ctrPreparation
        ? structuredClone(existing.ctrPreparation)
        : freshCtrPreparation(selected.id),
      existing: existing ? structuredClone(existing) : null,
      id: existing?.id || crypto.randomUUID(),
      busy: false
    };
    active = c;
    modal(
      'Council Tax Reduction: prepare common questions',
      '<div id="ctr-preparation-panel"></div>'
    );
    c.panel = document.querySelector('#ctr-preparation-panel');
    render(c);
    return true;
  }
  function render(c) {
    if (!current(c)) return;
    const value = c.value;
    c.panel.innerHTML = `<p>${escape(c.selected.name)} · Preparation only</p><p>Use plain-English explanations to get ready for the council form. These are\
 selected common questions, not a translation of every page, an eligibility assessment or a completed claim.</p><p class="notice">Do not enter National\
 Insurance numbers, income or savings amounts, bank details, health information or supporting evidence here. Keep them for the council’s secure process.\
 Councilo records only your preparation choices.</p>
 ${c.existing?.status === 'Done' ? '<p class="notice">This case is marked Done. Saving preparation does not reopen it. A personal date here cannot trigger case\
 reminders while it remains Done; reopen the case for follow-up and check your device reminder settings.</p>' : ''}
 ${c.existing?.deadline || c.existing?.hearingDate ? `<p class="notice danger">Existing notice deadline: ${escape(c.existing.deadline || 'Not recorded')}.\
 Hearing: ${escape(c.existing.hearingDate || 'Not recorded')}. Preparing or applying for CTR does not itself pause collection. These dates are unchanged.</p>\
` : ''}
 <form id="ctr-preparation-form" class="form-grid"><label class="field full-width">What would you like to do?<select name="stage">${Object.entries(
   CTR_STAGES
 )
   .map(
     ([key, label]) =>
       `<option value="${escape(key)}" ${value.stage === key ? 'selected' : ''}>${escape(label)}</option>`
   )
   .join('')}</select></label>
 <label class="field full-width">Do you have your council tax account reference? Do not enter the number here.<select name="accountReady">${[
   ['unsure', 'I am not sure'],
   ['yes', 'Yes, I can find it'],
   ['no', 'No, I need to find or request it']
 ]
   .map(
     ([key, label]) =>
       `<option value="${escape(key)}" ${value.accountReady === key ? 'selected' : ''}>${escape(label)}</option>`
   )
   .join('')}</select></label>
 <fieldset class="full-width"><legend>Which wording would you like explained?</legend>${Object.entries(
   CTR_TOPICS
 )
   .map(
     ([key, item]) =>
       `<label class="checkbox-field"><input name="topic-${escape(key)}" type="checkbox" ${value.topics.includes(key) ? 'checked' : ''}>\
 ${escape(item.question)}</label>`
   )
   .join('')}</fieldset>
 <div id="ctr-preparation-plan" class="full-width" aria-live="polite"></div>
 <fieldset class="full-width"><legend>What have you got ready? Optional — not a claim or evidence checklist accepted by the council</legend>${Object.entries(
   CTR_READY
 )
   .map(
     ([key, label]) =>
       `<label class="checkbox-field"><input name="ready-${escape(key)}" type="checkbox" ${value.ready.includes(key) ? 'checked' : ''}>\
 ${escape(label)}</label>`
   )
   .join('')}</fieldset>
 <label class="field">My next date to work on this<input name="checkDate" type="date" value="${escape(value.checkDate)}"></label><p class="form-hint\
 full-width">This is your personal check date, not a council deadline. Separate device reminder consent is needed for alerts.</p>
 <label class="checkbox-field full-width"><input name="reviewed" type="checkbox"> I checked these preparation choices. Ticks here do not mean the council\
 received a claim or evidence.</label><label class="checkbox-field full-width"><input name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked\
 disabled' : ''}> ${hasStorageConsent() ? 'Save using my existing encrypted workspace consent.' : 'Save in my encrypted workspace (optional). Otherwise keep\
 this tab only; reload or closing loses it.'}</label><div id="ctr-preparation-error" class="full-width" role="alert"></div><button class="button primary">Save\
 my preparation</button></form>
 <details><summary>Official sources and what was checked</summary><p>Checked: ${escape(c.guide.checked || 'Not\
 recorded')}.${c.guide.reviewAfter && today() > c.guide.reviewAfter ? ' This guidance is due for rechecking; read the current council instructions.' : ''}</p>\
<p>${escape(c.guide.inspectionNote || 'Public instructions only; later application pages have not been verified here.')}</p>\
${(c.guide.sources || []).map(ctrLink).join('')}</details>`;
    const form = c.panel.querySelector('#ctr-preparation-form'),
      error = c.panel.querySelector('#ctr-preparation-error'),
      planNode = c.panel.querySelector('#ctr-preparation-plan');
    const changes = () => ({
      stage: form.elements.stage.value,
      accountReady: form.elements.accountReady.value,
      topics: Object.keys(CTR_TOPICS).filter(
        key => form.elements['topic-' + key].checked
      ),
      ready: Object.keys(CTR_READY).filter(
        key => form.elements['ready-' + key].checked
      ),
      checkDate: form.elements.checkDate.value
    });
    function preview() {
      try {
        const next = updateCtrPreparation(c.value, changes()),
          plan = ctrPreparationPlan(next, c.guide);
        planNode.innerHTML = `<h3>Your next step: ${escape(plan.title)}</h3><p>${escape(plan.body)}</p>${ctrLink(plan.route)}<p>Opening this link does not\
 submit a claim, report a change or save a council form.</p>${c.guide.universalCreditNote ? `<p>${escape(c.guide.universalCreditNote)}</p>\
` : ''}${plan.explanations.map(item => `<article><h4>${escape(item.question)}</h4><p>${escape(item.body)}</p></article>`).join('')}<p>\
${escape(plan.readyCount)} of ${escape(Object.keys(CTR_READY).length)} preparation items ticked. You may save with items unticked; this count does not\
 establish eligibility or completeness.</p>`;
      } catch (failure) {
        error.textContent = failure.message;
      }
    }
    const changed = event => {
      if (!current(c) || c.busy) return;
      if (!['reviewed', 'storageConsent'].includes(event.target.name)) {
        form.elements.reviewed.checked = false;
        error.textContent = '';
        preview();
      }
    };
    form.addEventListener('input', changed);
    form.addEventListener('change', changed);
    preview();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(c) || c.busy) return;
      error.textContent = '';
      try {
        if (!form.elements.reviewed.checked)
          throw new Error('Review your preparation choices before saving.');
        const next = updateCtrPreparation(c.value, changes()),
          nextCase = ctrPreparationCase(next, c.existing, c.id),
          metadata = {
            councilId: c.councilId,
            identityScope: c.scope,
            originalCase: c.existing ? structuredClone(c.existing) : null,
            storageConsent:
              hasStorageConsent() || form.elements.storageConsent.checked
          };
        c.busy = true;
        form
          .querySelectorAll('button,input,select,textarea')
          .forEach(node => (node.disabled = true));
        const saved = await onSave(nextCase, metadata);
        if (!current(c)) return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your preparation choices remain here for retry.'
          );
        c.value = next;
        c.existing = structuredClone(nextCase);
        render(c);
        toast?.(
          metadata.storageConsent
            ? 'Preparation saved securely. No claim was submitted.'
            : 'Preparation kept in this tab only; reload or closing loses it.'
        );
      } catch (failure) {
        if (current(c)) error.textContent = failure.message;
      } finally {
        c.busy = false;
        if (current(c))
          form
            .querySelectorAll('button,input,select,textarea')
            .forEach(
              node =>
                (node.disabled =
                  node.name === 'storageConsent' && hasStorageConsent())
            );
      }
    });
  }
  return {open, clear};
}
