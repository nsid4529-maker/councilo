import {escapeHTML as escape} from './model.js';
import {CTR_STAGES, CTR_TOPICS} from './ctr-preparation.js';
import {FORM_DETAILS, savedFormDetails, prepareFormAnswers, formGuidanceCurrent} from './form-preparation.js';

const safeRoute = route => {
  try {
    const url = new URL(route?.url);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
};

export function initFormPreparation({
  modal, council, getIdentityScope, getSessionEpoch = () => 0,
  getSavedDetails = async () => null
}) {
  let active = null;
  function clear() {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  }
  const current = c => active === c && c.panel?.isConnected &&
    c.scope === getIdentityScope() && c.epoch === getSessionEpoch() &&
    c.councilId === council().id;
  function guard(c) {
    if (current(c)) return true;
    if (active === c) clear();
    return false;
  }
  function open() {
    clear();
    const selected = council(), scope = getIdentityScope();
    if (!['newham', 'southwark'].includes(selected.id) ||
      (scope !== null && !/^[a-f0-9]{64}$/.test(scope || ''))) return false;
    const c = {councilId: selected.id, scope, epoch: getSessionEpoch(),
      guide: selected.ctrPreparationGuidance || {}, busy: false, prepared: null};
    active = c;
    modal('Prepare answers for the council form', '<div id="form-preparation-panel"></div>');
    c.panel = document.querySelector('#form-preparation-panel');
    if (!c.panel) { active = null; return false; }
    c.panel.innerHTML = `<p>${escape(selected.name)} · Council Tax Reduction</p>
      <p>Prepare basic answers once, check them, then copy the sheet to keep for your council form. You can leave anything you do not know blank.</p>
      <p class="notice">Temporary only: nothing here is saved or sent. Closing this panel loses the sheet. Do not enter National Insurance numbers, income\
 or savings amounts, bank details, health information or benefit evidence here.</p>
      <form id="form-answers" class="form-grid">
      <label class="field full-width">What do you want to do?<select id="form-stage">${Object.entries(CTR_STAGES).map(([key, label]) =>
        `<option value="${escape(key)}">${escape(label)}</option>`).join('')}</select></label>
      <button type="button" id="form-reuse" class="button secondary">Use my saved details for this sheet</button>
      <p class="form-hint full-width">Optional. Use details from this council workspace for this task only. Check them below; existing answers are kept.</p>
      ${Object.entries(FORM_DETAILS).map(([key, {label, max}]) =>
        `<label class="field ${key === 'address' ? 'full-width' : ''}">${escape(label)} (optional)${key === 'address'
          ? `<textarea id="form-address" maxlength="${escape(max)}" rows="3" autocomplete="off"></textarea>`
          : `<input id="form-${escape(key)}" maxlength="${escape(max)}" autocomplete="off">`}</label>`).join('')}
      <details class="full-width"><summary>Explain the council’s wording</summary>${Object.values(CTR_TOPICS).map(item =>
        `<h3>${escape(item.question)}</h3><p>${escape(item.body)}</p>`).join('')}</details>
      <label class="checkbox-field full-width"><input type="checkbox" id="form-replace">Replace my current sheet when I prepare again.</label>
      <button class="button primary" type="submit" id="form-prepare">Prepare my answer sheet</button>
      <div id="form-next-step" class="full-width" aria-live="polite"></div>
      <label class="field full-width">My editable answer sheet<textarea id="form-sheet" rows="16" maxlength="8000"></textarea></label>
      <label class="checkbox-field full-width"><input type="checkbox" id="form-reviewed">I checked these answers against my records. I understand this\
 is preparation, not a completed or submitted claim.</label>
      <button class="button secondary" type="button" id="form-copy">Copy my reviewed sheet</button>
      <p id="form-error" class="full-width" role="status"></p></form>
      <details><summary>Official sources and limits</summary><p>Checked: ${escape(c.guide.checked || 'Not recorded')}.${!formGuidanceCurrent(c.guide)
        ? ' Due for rechecking or unavailable; read the current council instructions.' : ''}</p><p>${escape(
          c.guide.inspectionNote || 'Later application pages have not been verified here.')}</p>${(c.guide.sources || []).filter(safeRoute).map(route =>
            `<a class="button secondary" href="${escape(route.url)}" target="_blank" rel="noopener noreferrer">${escape(
              route.label || 'Read council instructions')}<span class="sr-only"> (opens council website)</span></a>`).join('')}</details>`;
    const q = id => c.panel.querySelector('#form-' + id),
      form = c.panel.querySelector('#form-answers');
    const inputs = () => ({stage: q('stage').value,
      details: Object.fromEntries(Object.keys(FORM_DETAILS).map(key => [key, q(key).value]))});
    const signature = () => JSON.stringify(inputs());
    const changed = event => {
      if (!guard(c)) return;
      if (event.target !== q('reviewed')) q('reviewed').checked = false;
    };
    form.addEventListener('input', changed);
    form.addEventListener('change', changed);
    q('reuse').addEventListener('click', async () => {
      if (!guard(c) || c.busy) return;
      const before = inputs().details;
      c.busy = true;
      q('reuse').disabled = true;
      try {
        if (!c.scope) throw new Error('Saved details are unavailable in this session. You can enter the basic details yourself.');
        const source = await getSavedDetails({councilId: c.councilId, identityScope: c.scope});
        if (!guard(c)) return;
        if (!source) throw new Error('No saved details are available for this council. You can enter them yourself or leave them blank.');
        const details = savedFormDetails(source, c.councilId, c.scope);
        if (!details) throw new Error('No saved details are available for this council. You can enter them yourself or leave them blank.');
        let count = 0;
        for (const key of Object.keys(FORM_DETAILS)) {
          if (!before[key].trim() && q(key).value === before[key] && details[key].trim()) {
            q(key).value = details[key];
            count++;
          }
        }
        q('reviewed').checked = false;
        q('error').textContent = count
          ? 'Saved details added. Check them and prepare the sheet again if needed.'
          : 'Existing answers kept. No empty fields could be filled from your saved details.';
      } catch (error) {
        if (guard(c)) q('error').textContent = error.message;
      } finally {
        if (current(c)) { c.busy = false; q('reuse').disabled = false; }
      }
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!guard(c) || c.busy) return;
      try {
        if (q('sheet').value && !q('replace').checked)
          throw new Error('Your sheet is kept. Confirm replacement before preparing it again.');
        const result = prepareFormAnswers(c.councilId, inputs(), c.guide);
        q('sheet').value = result.text;
        q('reviewed').checked = false;
        q('replace').checked = false;
        c.prepared = signature();
        q('next-step').innerHTML = `<h3>${escape(result.plan.title)}</h3><p>${escape(result.plan.body)}</p>${safeRoute(result.plan.route)
          ? `<a class="button secondary" href="${escape(result.plan.route.url)}" target="_blank" rel="noopener noreferrer">Read current council\
 instructions<span class="sr-only"> (opens council website)</span></a>` : ''}<p>Opening council instructions does not transfer these answers or submit\
 a claim.</p><p>${result.missing.length
          ? `Not provided: ${escape(result.missing.join(', '))}. Check these before answering the council form.`
          : 'Basic details entered. This does not mean the council application is complete.'}</p>`;
        q('error').textContent = 'Your answer sheet is ready to review and edit. Nothing has been submitted.';
      } catch (error) { q('error').textContent = error.message; }
    });
    q('copy').addEventListener('click', async () => {
      if (!guard(c) || c.busy) return;
      const text = q('sheet').value;
      if (!c.prepared || c.prepared !== signature()) {
        q('error').textContent = 'Prepare a sheet from your current answers before copying.';
        return;
      }
      if (!text.trim() || text.length > 8000 || !q('reviewed').checked) {
        q('error').textContent = 'Check the sheet and confirm your review before copying.';
        return;
      }
      c.busy = true;
      q('copy').disabled = true;
      try {
        await navigator.clipboard.writeText(text);
        if (!guard(c)) return;
        q('error').textContent = text === q('sheet').value && q('reviewed').checked && c.prepared === signature()
          ? 'Reviewed sheet copied. Nothing was sent to the council or saved in Councilo.'
          : 'Your earlier reviewed sheet was copied. Review and copy again to include your newer edits.';
      } catch {
        if (guard(c)) q('error').textContent = 'Automatic copying failed. Your sheet is still here; review it, then select and copy it manually.';
      } finally {
        if (current(c)) { c.busy = false; q('copy').disabled = false; }
      }
    });
    return true;
  }
  return {open, clear};
}
