import {escapeHTML as escape} from './model.js';
import {guidanceStatus} from './guidance-status.js';
import {
  isBereavementRequest,
  prepareBereavementRequest,
  bereavementRequestCase,
  bereavementChecklist
} from './bereavement-request.js';

export function initBereavementRequest({
  modal,
  council,
  getIdentityScope,
  getSessionEpoch = () => 0,
  getCurrentCase,
  getStorageConsent,
  onSave,
  toast
}) {
  let active = null;
  function clear() {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  }
  const sameContext = c =>
    active === c &&
    c.panel?.isConnected &&
    c.scope === getIdentityScope() &&
    c.epoch === getSessionEpoch() &&
    c.councilId === council().id;
  function guard(c) {
    if (!sameContext(c)) {
      if (active === c) clear();
      return false;
    }
    if (
      getStorageConsent() !== c.expectedStorageConsent ||
      JSON.stringify(getCurrentCase(c.item.id)) !== c.signature
    ) {
      c.error.textContent =
        'This case or its saving choice changed. Your wording is kept here; reopen the current case before continuing.';
      return false;
    }
    return true;
  }
  function open(item) {
    clear();
    if (
      !['newham', 'southwark'].includes(council().id) ||
      !item ||
      JSON.stringify(getCurrentCase(item.id)) !== JSON.stringify(item)
    ) {
      toast('Open the current case before preparing a contact request.');
      return false;
    }
    const saved = item.bereavementRequest;
    if (saved !== undefined && !isBereavementRequest(saved)) {
      toast(
        'The saved preparation could not be read. Keep the original case; it has not been replaced.'
      );
      return false;
    }
    const c = {
      item: structuredClone(item),
      signature: JSON.stringify(item),
      scope: getIdentityScope(),
      epoch: getSessionEpoch(),
      councilId: council().id,
      expectedStorageConsent: getStorageConsent(),
      busy: false,
      preparedMention: saved ? saved.mentionBereavement : null
    };
    active = c;
    modal(
      'Support after a bereavement',
      '<div id="bereavement-panel"></div>'
    );
    c.panel = document.querySelector('#bereavement-panel');
    if (!c.panel) {
      active = null;
      return false;
    }
    const guidance = council().bereavementGuidance;
    const status = guidanceStatus(guidance);
    const routes = (guidance?.routes || []).filter(route => {
      try {
        const url = new URL(route.url);
        const hosts =
          c.councilId === 'newham'
            ? ['www.newham.gov.uk']
            : ['www.southwark.gov.uk'];
        return (
          typeof route.label === 'string' &&
          url.protocol === 'https:' &&
          hosts.includes(url.hostname) &&
          !url.username &&
          !url.password &&
          !url.port
        );
      } catch {
        return false;
      }
    });
    const checklist = bereavementChecklist(c.councilId);
    c.panel.innerHTML = `<p>${escape(council().name)} · ${escape(item.title)}</p>
      <p>Take this one step at a time. You can leave any choice as unsure and come back when you are ready.</p>
      <p>You can ask for contact support without explaining the circumstances. Mentioning bereavement is optional.</p>
      <p>Do not enter names or other details about the person who died, medical details, or death or benefit evidence. No upload is needed here.</p>
      <p class="notice">This preparation is not a death report, liability decision, exemption, recovery hold or council submission.</p>
      <p>Current recorded notice deadline: ${escape(item.deadline || 'Not recorded')}.
      Current recorded hearing date: ${escape(item.hearingDate || 'Not recorded')}. These dates stay unchanged.</p>
      <p>${escape(status.current ? guidance.note : 'Source review is due or unavailable. Check the council’s current instructions before acting.')}</p>
      <p>Guidance checked ${escape(guidance?.checked || 'date not recorded')}.</p>
      <div>${routes.map(route => `<p><a href="${escape(route.url)}" target="_blank" rel="noopener noreferrer">${escape(route.label)}</a></p>`).join('')}</div>
      <form id="bereavement-form" class="form-grid">
      <fieldset class="full-width"><legend>Manual notification and estate-refund checklist</legend>
      <p>These choices and ticks are temporary and are not saved or included in your support request. They do not establish authority to act.</p>
      <label class="field">What is the home situation?
      <select id="bereavement-home"><option value="unknown">Unsure / prefer not to say</option>\
<option value="occupied">Someone still lives in the home</option><option value="empty">The home is empty and part of the estate</option></select></label>
      <label class="field">In what capacity are you preparing?
      <select id="bereavement-authority"><option value="unknown">Unsure / prefer not to say</option>\
<option value="resident">I still live in the home</option><option value="representative">Executor or estate representative</option>\
<option value="helper">Helping someone else</option></select></label>
      <div id="bereavement-checklist" aria-live="polite"></div>
      <p>Checklist sources checked ${escape(checklist.checked)}. Open the official guidance yourself when ready; nothing is sent by Councilo.</p>
      ${checklist.sources.map(route => `<p><a href="${escape(route.url)}" target="_blank" rel="noopener noreferrer">${escape(route.label)}</a></p>`).join('')}
      </fieldset>
      <h3 class="full-width">Optional contact-support request</h3>
      <label class="checkbox-field full-width"><input type="checkbox" id="bereavement-mention">Include only “I am dealing with a bereavement”.</label>
      <label class="checkbox-field full-width"><input type="checkbox" id="bereavement-replace">Replace my current wording when I prepare again.</label>
      <button type="submit" class="button" id="bereavement-prepare">Prepare request</button>
      <label class="field full-width">Editable unsent request<textarea id="bereavement-draft" maxlength="4000" rows="14"></textarea></label>
      <label class="checkbox-field full-width"><input type="checkbox" id="bereavement-reviewed">I checked this request and the recorded dates.
      I understand nothing has been sent and no recovery hold is confirmed.</label>
      <label class="checkbox-field full-width"><input type="checkbox" id="bereavement-storage">Save this preparation in my encrypted workspace.</label>
      <p class="form-hint full-width">Saving keeps your optional mention and exact wording. Without saving consent it stays in this tab only.
      Preparing or copying does not save the request.</p>
      <button type="button" class="button secondary" id="bereavement-copy">Copy reviewed request</button>
      <button type="button" class="button" id="bereavement-save">Keep reviewed request in this case</button>
      <p id="bereavement-error" class="full-width" role="status"></p></form>`;
    const q = name => c.panel.querySelector('#bereavement-' + name);
    c.error = q('error');
    q('home').value = 'unknown';
    q('authority').value = 'unknown';
    function renderChecklist() {
      if (!guard(c)) return;
      try {
        const guide = bereavementChecklist(c.councilId, {
          home: q('home').value,
          authority: q('authority').value
        });
        q('checklist').innerHTML = `<h3>Notify the council manually</h3><p>${escape(guide.notification)}</p>
          <p>${escape(guide.authority)}</p>
          <p>Ask the council to confirm the updated account, who it considers liable and any exemption separately. Do not treat a notification as a bill \
change or recovery hold.</p>
          ${guide.current ? `<h3>Estate refund: questions to work through</h3>
          ${[...guide.refund, ...guide.documents].map(text => `<label class="checkbox-field"><input type="checkbox">${escape(text)}</label>`).join('')}` : ''}`;
      } catch (error) {
        q('checklist').textContent = error.message;
      }
    }
    renderChecklist();
    q('home').addEventListener('change', renderChecklist);
    q('authority').addEventListener('change', renderChecklist);
    q('mention').checked = saved?.mentionBereavement === true;
    q('draft').value = saved?.draft || '';
    q('storage').checked = c.expectedStorageConsent;
    q('storage').disabled = c.expectedStorageConsent;
    q('form').addEventListener('input', event => {
      if (event.target !== q('reviewed') && event.target !== q('storage'))
        q('reviewed').checked = false;
    });
    c.panel.querySelectorAll('a').forEach(anchor =>
      anchor.addEventListener('click', event => {
        if (!guard(c)) event.preventDefault();
      })
    );
    q('form').addEventListener('submit', event => {
      event.preventDefault();
      if (!guard(c) || c.busy) return;
      try {
        if (q('draft').value && !q('replace').checked)
          throw new Error(
            'Your wording is kept. Confirm replacement before preparing again.'
          );
        const record = prepareBereavementRequest(c.item, c.councilId, {
          mentionBereavement: q('mention').checked
        });
        q('draft').value = record.draft;
        c.preparedMention = record.mentionBereavement;
        q('replace').checked = false;
        q('reviewed').checked = false;
        c.error.textContent =
          'Request prepared for review. It has not been saved or sent.';
      } catch (error) {
        c.error.textContent = error.message;
      }
    });
    function reviewed() {
      const record = {
        version: 1,
        mentionBereavement: q('mention').checked,
        draft: q('draft').value
      };
      if (
        !isBereavementRequest(record) ||
        !q('reviewed').checked ||
        c.preparedMention !== record.mentionBereavement
      )
        throw new Error(
          'Prepare the current choice and review the exact wording before copying or saving.'
        );
      return record;
    }
    async function act(save) {
      if (!guard(c) || c.busy) return;
      try {
        const record = reviewed(),
          requestedStorage = q('storage').checked;
        c.busy = true;
        q('copy').disabled = true;
        q('save').disabled = true;
        if (save) {
          const nextCase = bereavementRequestCase(record, c.item);
          const result = await onSave(nextCase, {
            councilId: c.councilId,
            identityScope: c.scope,
            sessionEpoch: c.epoch,
            originalCase: structuredClone(c.item),
            expectedStorageConsent: c.expectedStorageConsent,
            storageConsent: requestedStorage
          });
          if (!sameContext(c)) return;
          if (!result)
            throw new Error(
              'The request was not kept. Your wording is still here; check the workspace and try again.'
            );
          if (
            JSON.stringify(getCurrentCase(c.item.id)) !==
              JSON.stringify(nextCase) ||
            getStorageConsent() !== requestedStorage
          )
            throw new Error(
              'The saved result could not be confirmed. Your wording is kept; reopen the current case before retrying.'
            );
          c.item = structuredClone(nextCase);
          c.signature = JSON.stringify(c.item);
          c.expectedStorageConsent = getStorageConsent();
          q('storage').checked = c.expectedStorageConsent;
          q('storage').disabled = c.expectedStorageConsent;
          const unchanged =
            q('draft').value === record.draft &&
            q('mention').checked === record.mentionBereavement;
          c.error.textContent =
            (c.expectedStorageConsent
              ? 'Reviewed request saved securely. It has not been sent.'
              : 'Reviewed request kept in this tab only. It will not survive a refresh and has not been sent.') +
            (unchanged
              ? ''
              : ' Your newer edits are still here and have not been kept.');
        } else {
          await navigator.clipboard.writeText(record.draft);
          if (!guard(c)) return;
          c.error.textContent =
            q('draft').value === record.draft && q('reviewed').checked
              ? 'Reviewed request copied. It has not been sent or saved by copying.'
              : 'The earlier reviewed request was copied. Review your newer wording before copying again.';
        }
      } catch (error) {
        if (sameContext(c)) c.error.textContent = error.message;
      } finally {
        if (sameContext(c)) {
          c.busy = false;
          q('copy').disabled = false;
          q('save').disabled = false;
        }
      }
    }
    q('copy').addEventListener('click', () => act(false));
    q('save').addEventListener('click', () => act(true));
    return true;
  }
  return {open, clear};
}
