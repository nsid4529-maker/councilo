import {escapeHTML as escape, today} from './model.js';
import {CARE_LEAVER_FIELDS, careLeaverResult, careLeaverLinks} from './care-leaver.js';

export function initCareLeaver({modal, council, getIdentityScope, getSessionEpoch = () => 0}) {
  let active = null;
  function clear() {
    for (const field of active?.panel?.querySelectorAll('select') || []) field.value = 'unknown';
    active?.panel?.replaceChildren();
    active = null;
  }
  function open() {
    clear();
    const selected = council(), scope = getIdentityScope();
    if (!['newham', 'southwark'].includes(selected?.id) ||
      (scope !== null && !/^[a-f0-9]{64}$/.test(scope || ''))) return false;
    modal('Care-leaver support check', '<div id="care-leaver-panel"></div>');
    const context = {councilId: selected.id, scope, epoch: getSessionEpoch(), panel: document.querySelector('#care-leaver-panel')};
    if (!context.panel) return false;
    active = context;
    const panel = context.panel, guidance = selected.careLeaverGuidance || {};
    const initial = careLeaverResult({ageBand: 'unknown', careLeaver: 'unknown'}, selected, today());
    const ready = initial.kind !== 'source-due' && CARE_LEAVER_FIELDS.every(key =>
      typeof guidance.questions?.[key] === 'string' && guidance.questions[key].trim());
    const note = ready ? guidance.note :
      'Current care-leaver guidance is unavailable or needs review. Ask your council about its current requirements using the official contact route.';
    const links = careLeaverLinks(selected.id, [
      ...(Array.isArray(guidance.routes) ? guidance.routes : []),
      {label: `Contact ${selected.name} about Council Tax`, url: selected.contact}
    ]);
    panel.innerHTML = `<p>${escape(selected.name)}</p><p>${escape(note)}</p><p class="notice">Optional and private:\
 no date of birth, names, care records or documents. Answers stay in this check only and disappear when it closes. Nothing is saved, sent to an agent\
 or submitted to a council.</p>${ready ? `<form id="care-leaver-form"><label class="field">${escape(guidance.questions.ageBand)}<select name="ageBand"\
 data-ephemeral-care-leaver autocomplete="off">${guidance.ageBands.map(([value, label]) => `<option value="${escape(value)}">${escape(label)}</option>`)
      .join('')}</select></label><label class="field">${escape(guidance.questions.careLeaver)}<select name="careLeaver" data-ephemeral-care-leaver\
 autocomplete="off"><option value="unknown">Not sure / prefer not to answer</option><option value="yes">Yes</option><option value="no">No</option>\
</select></label><button type="submit" class="button primary">Check possible support</button></form>` : ''}<p id="care-leaver-result" role="status"\
 aria-live="polite"></p><p class="notice warning">This check cannot confirm eligibility, change your bill or pause a payment deadline. Ask the council\
 if a discount is missing.</p>${(guidance.conflicts || []).map(item => `<p class="notice warning">${escape(item.summary)}</p>`).join('')}<div\
 class="button-row">${links.map(link => `<a class="button secondary" href="${escape(link.url)}" target="_blank" rel="noopener noreferrer">\
${escape(link.label)}<span class="sr-only"> (opens council website)</span></a>`).join('')}</div><details><summary>Sources and limits</summary><p>Sources\
 checked ${escape(guidance.checked || 'not recorded')}; review due ${escape(guidance.reviewAfter || 'not recorded')}. These are source-review dates,\
 not application deadlines.</p>${careLeaverLinks(selected.id, guidance.sources).map(link => `<p><a href="${escape(link.url)}" target="_blank"\
 rel="noopener noreferrer">${escape(link.label)}</a></p>`).join('')}</details>`;
    const current = event => {
      if (active === context && panel.isConnected && document.querySelector('#care-leaver-panel') === panel && context.councilId === council()?.id &&
        context.scope === getIdentityScope() && context.epoch === getSessionEpoch()) return true;
      event?.preventDefault?.();
      if (active === context) clear();
      return false;
    };
    const form = panel.querySelector('#care-leaver-form'), result = panel.querySelector('#care-leaver-result');
    form?.addEventListener('submit', event => {
      event.preventDefault();
      if (!current(event) || !ready) return;
      try {
        const answers = Object.fromEntries(CARE_LEAVER_FIELDS.map(key => [key, form.elements[key].value]));
        result.textContent = careLeaverResult(answers, council(), today()).message;
      } catch (error) {
        result.textContent = error.message;
      }
    });
    form?.addEventListener('change', event => {if (current(event)) result.textContent = '';});
    for (const link of panel.querySelectorAll('a')) {
      link.addEventListener('click', current);
      link.addEventListener('auxclick', current);
    }
    return true;
  }
  return {open, clear};
}
