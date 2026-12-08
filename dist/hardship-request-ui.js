import {escapeHTML as escape} from './model.js';
import {guidanceStatus} from './guidance-status.js';
import {arrangementToday} from './arrangement-comparison.js';
import {freshHardshipRequest, validHardshipRequest, hardshipRequestDraft, hardshipRequestCase} from './hardship-request.js';

export function initHardshipRequest({modal, council, getIdentityScope, getSessionEpoch,
  getCurrentCase, getStorageConsent, onSave, loadProfile, toast = () => {}}) {
  let active = null;
  function clear() {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  }
  const current = c => active === c && c.panel?.isConnected && c.scope &&
    c.scope === getIdentityScope() && c.epoch === getSessionEpoch() && c.councilId === council().id;
  function guard(c) {
    if (!current(c)) {
      if (active === c) clear();
      return false;
    }
    if (c.expectedStorageConsent !== getStorageConsent() || JSON.stringify(getCurrentCase(c.item.id)) !== c.signature) {
      c.error.textContent = 'This case or its saving choice changed. Your wording is kept here; reopen the current case before continuing.';
      return false;
    }
    return true;
  }
  function open(item) {
    clear();
    const selected = council();
    if (!getIdentityScope() || !['newham', 'southwark'].includes(selected.id) || !item ||
      JSON.stringify(item) !== JSON.stringify(getCurrentCase(item.id))) {
      toast('Open the current case before preparing a hardship request.');
      return false;
    }
    const c = {item: structuredClone(item), signature: JSON.stringify(item), councilId: selected.id,
      scope: getIdentityScope(), epoch: getSessionEpoch(), expectedStorageConsent: getStorageConsent(), prepared: null, busy: false};
    active = c;
    modal('Prepare a discretionary Council Tax reduction request', '<div id="hardship-panel"></div>');
    c.panel = document.querySelector('#hardship-panel');
    if (!c.panel) { active = null; return false; }
    const guidance = selected.hardshipRequestGuidance;
    const status = guidanceStatus(guidance);
    const routes = (guidance?.routes || []).filter(route => {
      try {
        const url = new URL(route.url);
        const hosts = selected.id === 'newham' ? ['www.newham.gov.uk'] : ['www.southwark.gov.uk', 'services.southwark.gov.uk'];
        return typeof route.label === 'string' && url.protocol === 'https:' && hosts.includes(url.hostname) && !url.username && !url.password && !url.port;
      } catch { return false; }
    });
    c.panel.innerHTML = `<p>${escape(selected.name)} · ${escape(item.title)}</p>
      <p>Answer only what you know. These temporary questions prepare a request for your review; they do not assess eligibility.</p>
      <p>Do not enter health details, benefit evidence, financial statements, passwords or PINs. Provide any evidence directly through the\
 council’s official service.</p>
      <p class="notice">Nothing is sent here. No reduction, debt cancellation, payment change or recovery hold is confirmed. Keep checking your\
 current bill and notices.</p>
      <p>${escape(status.current && status.availability === 'guidance-only' ? guidance.note :
        'Source review is due or unavailable. Check the council’s current requirements before acting. You can still prepare a factual enquiry.')}</p>
      <p>${escape(status.current && status.availability === 'guidance-only' && guidance.distinction ? guidance.distinction :
        'Emergency support is separate from discretionary Council Tax reduction. Check current availability directly; neither route confirms an award.')}</p>
      <p>Sources checked ${escape(guidance?.checked || 'not recorded')}; review due ${escape(guidance?.reviewAfter || 'not recorded')}. These\
 are source review dates, not your deadlines.</p>
      ${!status.current ? '<p>These links are sources to recheck, not confirmation that an application route is currently available.</p>' : ''}
      ${routes.map(route => `<p><a href="${escape(route.url)}" target="_blank" rel="noopener noreferrer">${escape(route.label)}</a></p>`).join('')}
      <form id="hardship-form" class="form-grid">
      <label class="field">Council Tax account reference (optional)<input id="hardship-accountReference" maxlength="30"></label>
      <label class="field">Name (optional)<input id="hardship-fullName" maxlength="120"></label>
      <label class="field">Property address (optional)<input id="hardship-address" maxlength="300"></label>
      <label class="field">Postcode (optional)<input id="hardship-postcode" maxlength="12"></label>
      ${loadProfile ? '<button type="button" class="button secondary" id="hardship-profile">Use my saved details for this council</button>' : ''}
      <label class="field">Period starts (if known)<input type="date" id="hardship-periodStart"></label>
      <label class="field">Period ends (if known)<input type="date" id="hardship-periodEnd"></label>
      <label class="field">What makes payment difficult?<select id="hardship-reason"><option value="">Not answered</option><option\
 value="income">Reduced income</option><option value="costs">Higher essential costs</option><option value="both">Both</option><option\
 value="unknown">Unsure / prefer not to say</option></select></label>
      <label class="field">Have you checked other Council Tax help?<select id="hardship-otherHelp"><option value="">Not answered</option><option\
 value="checked">I have checked</option><option value="pending">Waiting for a response</option><option value="not-checked">Not\
 yet</option><option value="unknown">Unsure</option></select></label>
      <label class="checkbox-field full-width"><input type="checkbox" id="hardship-replace">Replace my wording when I prepare again.</label>
      <button type="submit" class="button" id="hardship-prepare">Prepare request</button>
      <label class="field full-width">Editable unsent request<textarea id="hardship-draft" maxlength="1900" rows="14"></textarea></label>
      <label class="checkbox-field full-width"><input type="checkbox" id="hardship-reviewed">I checked the facts and exact wording. Nothing has\
 been sent and no reduction or recovery hold is confirmed.</label>
      <label class="checkbox-field full-width"><input type="checkbox" id="hardship-storage">Save this reviewed request in my encrypted workspace.</label>
      <p class="form-hint full-width">Only the reviewed wording is kept in this case history when you choose to keep it. Without saving consent\
 it stays in this tab only. Preparing or copying saves nothing.</p>
      <button type="button" class="button secondary" id="hardship-copy">Copy reviewed request</button>
      <button type="button" class="button" id="hardship-save">Keep reviewed request in this case</button>
      <p role="status" class="full-width" id="hardship-error"></p></form>`;
    const q = id => c.panel.querySelector('#hardship-' + id);
    c.error = q('error');
    const read = () => {
      const value = freshHardshipRequest(c.councilId);
      for (const key of Object.keys(value).filter(key => !['version', 'councilId'].includes(key))) value[key] = q(key).value;
      return value;
    };
    q('storage').checked = c.expectedStorageConsent;
    q('storage').disabled = c.expectedStorageConsent;
    q('form').addEventListener('input', event => {
      if (event.target !== q('reviewed') && event.target !== q('storage')) q('reviewed').checked = false;
    });
    c.panel.querySelectorAll('a').forEach(link => link.addEventListener('click', event => { if (!guard(c)) event.preventDefault(); }));
    if (loadProfile) q('profile').addEventListener('click', async () => {
      if (!guard(c) || c.busy) return;
      const original = read();
      c.busy = true;
      try {
        const profile = await loadProfile({councilId: c.councilId, identityScope: c.scope});
        if (!guard(c)) return;
        if (!profile) throw new Error('No saved details were found for this council. Continue with optional details blank.');
        if (profile.identityScope !== c.scope || profile.councilId !== c.councilId || !profile.fields ||
          typeof profile.fields !== 'object' || Array.isArray(profile.fields))
          throw new Error('Saved details could not be checked for this account and council. Nothing was copied.');
        if (profile.revision === null && Object.keys(profile.fields).length === 0)
          throw new Error('No saved details were found for this council. Continue with optional details blank.');
        if (typeof profile.revision !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(profile.revision))
          throw new Error('Saved details could not be checked for this account and council. Nothing was copied.');
        const candidate = freshHardshipRequest(c.councilId);
        for (const key of ['fullName', 'address', 'postcode', 'accountReference']) {
          const field = profile.fields[key] ?? '';
          if (typeof field !== 'string') throw new Error('Saved details could not be read. Nothing was copied.');
          candidate[key] = key === 'address' ? field.replace(/\r\n?|\n/g, ', ') : field;
        }
        if (!validHardshipRequest(candidate)) throw new Error('Saved details could not be checked. Nothing was copied.');
        let copied = 0;
        for (const key of ['fullName', 'address', 'postcode', 'accountReference']) {
          if (!original[key].trim() && q(key).value === original[key] && candidate[key].trim()) {
            q(key).value = candidate[key];
            copied++;
          }
        }
        q('reviewed').checked = false;
        c.error.textContent = copied ? 'Saved details filled into empty answers. Existing answers were kept. Check them and prepare the request again.' :
          'Existing answers kept. No empty fields could be filled from saved details.';
      } catch (error) { if (current(c)) c.error.textContent = error.message; }
      finally { if (current(c)) c.busy = false; }
    });
    q('form').addEventListener('submit', event => {
      event.preventDefault();
      if (!guard(c) || c.busy) return;
      try {
        if (q('draft').value && !q('replace').checked) throw new Error('Your wording is kept. Confirm replacement before preparing again.');
        const value = read();
        q('draft').value = hardshipRequestDraft(value);
        c.prepared = JSON.stringify(value);
        q('replace').checked = false;
        q('reviewed').checked = false;
        c.error.textContent = 'Prepared for review. Nothing has been saved or sent.';
      } catch (error) { c.error.textContent = error.message; }
    });
    async function act(save) {
      if (!guard(c) || c.busy) return;
      try {
        const value = read(), draft = q('draft').value, preparedOn = arrangementToday();
        if (!validHardshipRequest(value) || c.prepared !== JSON.stringify(value) || !q('reviewed').checked || !draft.trim())
          throw new Error('Prepare the current answers and review the exact wording before copying or saving.');
        if (draft.length > 1900 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft))
          throw new Error('Check the request wording and keep it within 1900 characters.');
        c.busy = true;
        q('copy').disabled = q('save').disabled = true;
        if (save) {
          const next = hardshipRequestCase(c.item, value, draft, preparedOn);
          const requestedStorage = q('storage').checked;
          const result = await onSave(value, draft, {councilId: c.councilId, identityScope: c.scope, sessionEpoch: c.epoch,
            originalCase: structuredClone(c.item), expectedStorageConsent: c.expectedStorageConsent, storageConsent: requestedStorage, preparedOn});
          if (!current(c)) return;
          if (!result) throw new Error('The request was not kept. Your wording is still here; check the workspace and try again.');
          if (JSON.stringify(getCurrentCase(c.item.id)) !== JSON.stringify(next) || getStorageConsent() !== requestedStorage)
            throw new Error('The saved result could not be confirmed. Reopen the current case before retrying.');
          c.item = structuredClone(next);
          c.signature = JSON.stringify(next);
          c.expectedStorageConsent = getStorageConsent();
          q('storage').checked = q('storage').disabled = c.expectedStorageConsent;
          c.error.textContent = (c.expectedStorageConsent ? 'Reviewed request saved securely. It has not been sent.' :
            'Reviewed request kept in this tab only. It will not survive a refresh and has not been sent.') +
            (q('draft').value !== draft || JSON.stringify(read()) !== JSON.stringify(value) ? ' Your newer edits are still here and have not been kept.' : '');
        } else {
          await navigator.clipboard.writeText(draft);
          if (!guard(c)) return;
          c.error.textContent = q('draft').value === draft && q('reviewed').checked ?
            'Reviewed request copied. Nothing has been sent or saved by copying.' :
            'The earlier reviewed request was copied. Review your newer wording before copying again.';
        }
      } catch (error) { if (current(c)) c.error.textContent = error.message; }
      finally { if (current(c)) { c.busy = false; q('copy').disabled = q('save').disabled = false; } }
    }
    q('copy').addEventListener('click', () => act(false));
    q('save').addEventListener('click', () => act(true));
    return true;
  }
  return {open, clear};
}
