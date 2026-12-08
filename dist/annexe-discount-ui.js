import {escapeHTML as escape, today} from './model.js';
import {propertyDiscountLinks} from './property-discount.js';
import {ANNEXE_DISCOUNT_FIELDS, annexeGuidanceCurrent, annexeDiscountResult} from './annexe-discount.js';

export function initAnnexeDiscount({modal, council, getIdentityScope, getSessionEpoch = () => 0}) {
  let active = null;
  function clear() {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  }
  function open() {
    clear();
    const selected = council(), scope = getIdentityScope();
    if (!['newham', 'southwark'].includes(selected?.id) ||
      (scope !== null && !/^[a-f0-9]{64}$/.test(scope || ''))) return false;
    const context = {councilId: selected.id, scope, epoch: getSessionEpoch(), panel: null};
    modal('Annexe discount check', '<div id="annexe-discount-panel"></div>');
    context.panel = document.querySelector('#annexe-discount-panel');
    if (!context.panel) return false;
    active = context;
    const panel = context.panel, guidance = selected.annexeDiscountGuidance || {};
    const ready = annexeGuidanceCurrent(guidance, today(), selected.id);
    const configuredRoutes = propertyDiscountLinks(selected.id, guidance.councilId === selected.id ? guidance.routes : []);
    const routes = configuredRoutes.length ? configuredRoutes : propertyDiscountLinks(selected.id,
      [{label: `Contact ${selected.name} about Council Tax`, url: selected.contact}]);
    panel.innerHTML = `<p>${escape(selected.name)}</p>
      <p class="notice">Optional and temporary: no names, health information, dependency details or documents. Answers disappear when this panel closes.
 Nothing is saved, sent to an agent or submitted to a council.</p>
      ${ready ? `<p>${escape(guidance.note || '')}</p><p>${escape(guidance.distinction || '')}</p>` :
        '<p class="notice warning">The guidance is unavailable or due for review. Check current annexe requirements with your council.</p>'}
      <form id="annexe-discount-form">${ready ? ANNEXE_DISCOUNT_FIELDS.map(key =>
        `<label class="field">${escape(guidance.questions[key])}<select name="${escape(key)}" data-ephemeral-annexe autocomplete="off">
          <option value="unknown">Not sure / prefer not to answer</option><option value="yes">Yes</option><option value="no">No</option>
        </select></label>`).join('') : ''}
      <button type="submit" class="button primary" ${ready ? '' : 'disabled'}>Check this route</button></form>
      <p id="annexe-discount-result" role="status" aria-live="polite"></p>
      <p class="notice warning">${escape(ready ? guidance.paymentNote : 'This check changes no bill or payment deadline.')}</p>
      <div class="button-row">${routes.map(link =>
        `<a class="button secondary" href="${escape(link.url)}" target="_blank" rel="noopener noreferrer">${escape(link.label)}<span
 class="sr-only"> (opens council website)</span></a>`).join('')}</div>
      <details><summary>Sources and limits</summary><p>Sources checked ${escape(guidance.checked || 'not recorded')}; review due
 ${escape(guidance.reviewAfter || 'not recorded')}. These are guidance review dates, not application deadlines. No award or savings are calculated.</p>
      ${propertyDiscountLinks(selected.id, guidance.councilId === selected.id ? guidance.sources : []).map(link =>
        `<p><a href="${escape(link.url)}" target="_blank" rel="noopener noreferrer">${escape(link.label)}</a></p>`).join('')}</details>`;
    const current = event => {
      if (active === context && panel.isConnected && document.querySelector('#annexe-discount-panel') === panel &&
        context.councilId === council()?.id && context.scope === getIdentityScope() && context.epoch === getSessionEpoch()) return true;
      event?.preventDefault?.();
      if (active === context) clear();
      return false;
    };
    const form = panel.querySelector('#annexe-discount-form'), result = panel.querySelector('#annexe-discount-result');
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!current(event) || !ready) return;
      try {
        const answers = Object.fromEntries(ANNEXE_DISCOUNT_FIELDS.map(key => [key, form.elements[key]?.value]));
        result.textContent = annexeDiscountResult(answers, guidance, today(), selected.id).message;
      } catch (error) { result.textContent = error.message; }
    });
    form.addEventListener('change', event => { if (current(event)) result.textContent = ''; });
    for (const link of panel.querySelectorAll('a')) {
      link.addEventListener('click', current);
      link.addEventListener('auxclick', current);
    }
    return true;
  }
  return {open, clear};
}
