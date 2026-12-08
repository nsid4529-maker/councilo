import {escapeHTML as escape, today} from './model.js';
import {
  PROPERTY_DISCOUNT_FIELDS,
  propertyDiscountResult,
  propertyDiscountLinks
} from './property-discount.js';

export function initPropertyDiscount({modal, council, getIdentityScope}) {
  let active = null;
  function clear() {
    active?.panel?.replaceChildren();
    active = null;
  }
  function open() {
    const selected = council();
    if (!['newham', 'southwark'].includes(selected?.id)) return false;
    clear();
    const context = {
      councilId: selected.id,
      scope: getIdentityScope(),
      panel: null
    };
    active = context;
    modal(
      'Property adaptation check',
      '<div id="property-discount-panel"></div>'
    );
    context.panel = document.querySelector('#property-discount-panel');
    const panel = context.panel;
    const guidance = selected.propertyDiscountGuidance || {};
    const configuredRoutes = propertyDiscountLinks(
      selected.id,
      guidance.routes
    );
    const routes = configuredRoutes.length
      ? configuredRoutes
      : propertyDiscountLinks(selected.id, [
          {
            label: `Contact ${selected.name} about Council Tax`,
            url: selected.contact
          }
        ]);
    const ready = PROPERTY_DISCOUNT_FIELDS.every(
      key =>
        typeof guidance.questions?.[key] === 'string' &&
        guidance.questions[key].trim()
    );
    panel.innerHTML = `<h3>${escape(guidance.title || 'Disabled band reduction')}</h3><p>${escape(selected.name)}</p><p>${escape(guidance.note || 'Ask the\
 council about its current property requirements.')}</p><p class="notice">Optional and private: no names, diagnoses, medical documents or benefit information.\
 Answers stay on this page only and disappear when it closes. Nothing is saved, sent to an agent or submitted to a council.</p><form\
 id="property-discount-form">${ready ? PROPERTY_DISCOUNT_FIELDS.map(key => `<label class="field">${escape(guidance.questions[key])}<select\
 name="${escape(key)}" data-ephemeral-property><option value="unknown">Not sure / prefer not to answer</option><option value="yes">Yes</option><option\
 value="no">No</option></select></label>`).join('') : '<p class="notice warning">The property questions are unavailable. Check the current requirements with\
 your council.</p>'}<button type="submit" class="button primary" ${ready ? '' : 'disabled'}>Check this route</button></form><p id="property-discount-result"\
 role="status" aria-live="polite"></p><p class="notice warning">${escape(guidance.paymentNote || 'This check does not change your bill or pause a payment\
 deadline.')}</p><div class="button-row">${routes
      .map(
        link =>
          `<a class="button secondary" href="${escape(link.url)}" target="_blank" rel="noopener noreferrer">${escape(link.label)}<span class="sr-only"> (opens\
 council website)</span></a>`
      )
      .join(
        ''
      )}</div><details><summary>Sources and limits</summary><p>Sources checked ${escape(guidance.checked || 'not recorded')}; review due\
 ${escape(guidance.reviewAfter || 'not recorded')}. These are guidance review dates, not application deadlines. No reduction amount or award is calculated.</p>\
${propertyDiscountLinks(
      selected.id,
      guidance.sources
    )
      .map(
        link =>
          `<p><a href="${escape(link.url)}" target="_blank" rel="noopener noreferrer">${escape(link.label)}</a></p>`
      )
      .join('')}</details>`;
    const current = event => {
      if (
        active === context &&
        panel.isConnected &&
        context.councilId === council().id &&
        context.scope === getIdentityScope()
      )
        return true;
      event?.preventDefault?.();
      if (active === context) clear();
      return false;
    };
    const form = panel.querySelector('#property-discount-form');
    const result = panel.querySelector('#property-discount-result');
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!current(event) || !ready) return;
      const answers = Object.fromEntries(
        PROPERTY_DISCOUNT_FIELDS.map(key => [key, form.elements[key].value])
      );
      try {
        result.textContent = propertyDiscountResult(
          answers,
          guidance,
          today()
        ).message;
      } catch (error) {
        result.textContent = error.message;
      }
    });
    form.addEventListener('change', event => {
      if (current(event)) result.textContent = '';
    });
    for (const link of panel.querySelectorAll('a'))
      link.addEventListener('click', current);
    return true;
  }
  return {open, clear};
}
