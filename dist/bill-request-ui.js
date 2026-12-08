import {escapeHTML as escape} from './model.js';
import {guidanceStatus} from './guidance-status.js';
import {arrangementToday} from './arrangement-comparison.js';
import {BILL_REQUEST_GUIDANCE} from './council-bill-request-guidance.js';
import {
  freshBillRequest,
  validBillRequest,
  billRequestDraft,
  billRequestCase,
  billRequestPrompt
} from './bill-request.js';

export function initBillRequest({
  modal,
  council,
  getIdentityScope,
  getSessionEpoch,
  getSavedDetails,
  getCurrentCase,
  getStorageConsent,
  onSave,
  toast = () => {}
}) {
  let active = null;
  function clear() {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  }
  const current = (c) =>
    active === c &&
    c.panel?.isConnected &&
    c.scope &&
    c.scope === getIdentityScope() &&
    c.epoch === getSessionEpoch() &&
    c.councilId === council().id;
  function guard(c) {
    if (!current(c)) {
      if (active === c) clear();
      return false;
    }
    if (
      c.expectedStorageConsent !== getStorageConsent() ||
      JSON.stringify(getCurrentCase(c.id) || null) !== c.signature
    ) {
      c.error.textContent =
        'This case or saving choice changed. Your wording is kept; reopen the current case before continuing.';
      return false;
    }
    return true;
  }
  function open(item = null) {
    clear();
    const selected = council();
    if (
      !getIdentityScope() ||
      !['newham', 'southwark'].includes(selected.id) ||
      (item &&
        JSON.stringify(item) !== JSON.stringify(getCurrentCase(item.id)))
    ) {
      toast(
        'Open the current council workspace before preparing an instalment request.'
      );
      return false;
    }
    const initial = freshBillRequest(selected.id, arrangementToday()),
      c = {
        item: item ? structuredClone(item) : null,
        id: item?.id || crypto.randomUUID(),
        signature: JSON.stringify(item),
        councilId: selected.id,
        scope: getIdentityScope(),
        epoch: getSessionEpoch(),
        expectedStorageConsent: getStorageConsent(),
        prepared: null,
        busy: false
      };
    active = c;
    modal(
      'Request twelve Council Tax instalments',
      '<div id="bill-request-panel"></div>'
    );
    c.panel = document.querySelector('#bill-request-panel');
    if (!c.panel) {
      active = null;
      return false;
    }
    const guidance = BILL_REQUEST_GUIDANCE[selected.id],
      status = guidanceStatus(guidance);
    c.panel.innerHTML = `<p>${escape(selected.name)}${item ? ' · ' + escape(item.title) : ''}</p>
      <p class="notice">Prepare a request for your review. Nothing is sent and no payment plan, reduced bill or recovery hold is confirmed. Keep\
 checking your current bill and notices.</p>
      <p>${escape(status.current ? guidance.note : 'This guidance needs a source review. Check current instalment options with the council before\
 relying on them. You can still prepare an enquiry.')}</p>
      <p>Sources checked ${escape(guidance.checked)}; review due ${escape(guidance.reviewAfter)}. These are source review dates, not your deadlines.</p>
      ${guidance.routes.map((route) => `<p><a href="${escape(route.url)}" target="_blank" rel="noopener noreferrer">${escape(route.label)}</a></p>`).join('')}
      <form id="bill-request-form" class="form-grid">
      <label class="field">Council Tax account reference (optional)<input id="bill-request-accountReference" maxlength="30"></label>
      <label class="field">Name (optional)<input id="bill-request-fullName" maxlength="120"></label>
      <label class="field">Property address (optional)<input id="bill-request-address" maxlength="300"></label>
      <label class="field">Postcode (optional)<input id="bill-request-postcode" maxlength="12"></label>
      ${getSavedDetails ? '<button type="button" class="button secondary" id="bill-request-profile">Use my saved details for this council</button>' : ''}
      <label class="field">Council Tax year, for example 2027/28<input id="bill-request-taxYear" maxlength="7" required></label>
      <label class="field">Preferred payment day (optional, 1–31)<input id="bill-request-preferredDay" inputmode="numeric" maxlength="2"></label>
      <label class="field">Current payment method<select id="bill-request-paymentMethod"><option value="">Not recorded</option><option\
 value="direct-debit">Direct Debit</option><option value="other">Another method</option><option value="unknown">Unsure</option></select></label>
      <label class="field">Are payments up to date?<select id="bill-request-paymentStatus"><option value="">Not recorded</option><option\
 value="up-to-date">Up to date according to my records</option><option value="behind">Behind with payments</option><option\
 value="unknown">Unsure</option></select></label>
      <p id="bill-request-prompt" class="notice full-width" role="status"></p>
      <label class="field">My personal date to check this request (optional)<input id="bill-request-checkDate" type="date"></label>
      <button type="button" class="button secondary" id="bill-request-use-date">Use suggested planning date</button>
      <p class="form-hint full-width">The suggestion is 1 March before the relevant Council Tax year, or today if that date has passed. It is\
 your planning choice. ${item ? 'For this existing case, it is kept in the note only; existing dates remain unchanged.' : 'Saving a new request\
 adds this date as a personal check date.'} Device reminders need separate consent and setup.</p>
      <label class="checkbox-field full-width"><input type="checkbox" id="bill-request-replace">Replace my wording when I prepare again.</label>
      <button type="submit" class="button" id="bill-request-prepare">Prepare request</button>
      <label class="field full-width">Editable unsent request<textarea id="bill-request-draft" maxlength="1800" rows="14"></textarea></label>
      <label class="checkbox-field full-width"><input type="checkbox" id="bill-request-reviewed">I checked the facts and exact wording. This\
 request has not been sent or agreed.</label>
      <label class="checkbox-field full-width"><input type="checkbox" id="bill-request-storage">Save this reviewed request in my encrypted workspace.</label>
      <p class="form-hint full-width">Without saving consent, it stays in this tab only. Preparing or copying saves nothing. Do not enter bank\
 details, payment-card details, passwords or PINs.</p>
      <button type="button" class="button secondary" id="bill-request-copy">Copy reviewed request</button>
      <button type="button" class="button" id="bill-request-save">Keep reviewed request</button>
      <p role="status" class="full-width" id="bill-request-error"></p></form>`;
    const q = (id) => c.panel.querySelector('#bill-request-' + id);
    c.error = q('error');
    q('taxYear').value = initial.taxYear;
    q('storage').checked = q('storage').disabled = c.expectedStorageConsent;
    const read = () => {
      const value = freshBillRequest(c.councilId, arrangementToday());
      for (const key of Object.keys(value).filter(
        (key) => !['version', 'councilId'].includes(key)
      ))
        value[key] = q(key).value;
      return value;
    };
    function prompt() {
      try {
        q('prompt').textContent = billRequestPrompt(
          q('taxYear').value,
          arrangementToday()
        ).text;
      } catch (error) {
        q('prompt').textContent = error.message;
      }
    }
    prompt();
    q('form').addEventListener('input', (event) => {
      if (event.target !== q('reviewed') && event.target !== q('storage'))
        q('reviewed').checked = false;
      if (event.target === q('taxYear')) prompt();
    });
    q('form').addEventListener('change', (event) => {
      if (event.target !== q('reviewed') && event.target !== q('storage'))
        q('reviewed').checked = false;
    });
    c.panel.querySelectorAll('a').forEach((link) =>
      link.addEventListener('click', (event) => {
        if (!guard(c)) event.preventDefault();
      })
    );
    q('use-date').addEventListener('click', () => {
      if (!guard(c) || c.busy) return;
      try {
        q('checkDate').value = billRequestPrompt(
          q('taxYear').value,
          arrangementToday()
        ).suggestedCheckDate;
        q('reviewed').checked = false;
      } catch (error) {
        c.error.textContent = error.message;
      }
    });
    if (getSavedDetails)
      q('profile').addEventListener('click', async () => {
        if (!guard(c) || c.busy) return;
        const original = read();
        c.busy = true;
        try {
          const saved = await getSavedDetails({
            councilId: c.councilId,
            identityScope: c.scope
          });
          if (!guard(c)) return;
          if (
            !saved ||
            saved.identityScope !== c.scope ||
            saved.councilId !== c.councilId ||
            !saved.fields ||
            typeof saved.fields !== 'object' ||
            Array.isArray(saved.fields) ||
            typeof saved.revision !== 'string' ||
            !/^[A-Za-z0-9._:-]{1,128}$/.test(saved.revision)
          )
            throw new Error(
              'Saved details could not be checked for this council. Continue with unknown details blank.'
            );
          const candidate = freshBillRequest(c.councilId, arrangementToday());
          for (const key of [
            'fullName',
            'address',
            'postcode',
            'accountReference'
          ]) {
            const value = saved.fields[key] ?? '';
            if (typeof value !== 'string')
              throw new Error(
                'Saved details could not be read. Nothing was copied.'
              );
            candidate[key] =
              key === 'address' ? value.replace(/\r\n?|\n/g, ', ') : value;
          }
          if (!validBillRequest(candidate))
            throw new Error(
              'Saved details could not be checked. Nothing was copied.'
            );
          for (const key of [
            'fullName',
            'address',
            'postcode',
            'accountReference'
          ])
            if (!original[key].trim() && q(key).value === original[key])
              q(key).value = candidate[key];
          q('reviewed').checked = false;
          c.error.textContent =
            'Saved details filled only into empty answers. Check them and prepare the request again.';
        } catch (error) {
          if (current(c)) c.error.textContent = error.message;
        } finally {
          if (current(c)) c.busy = false;
        }
      });
    q('form').addEventListener('submit', (event) => {
      event.preventDefault();
      if (!guard(c) || c.busy) return;
      try {
        if (q('draft').value && !q('replace').checked)
          throw new Error(
            'Your wording is kept. Confirm replacement before preparing again.'
          );
        const value = read();
        q('draft').value = billRequestDraft(value);
        c.prepared = JSON.stringify(value);
        c.preparedOn = arrangementToday();
        q('replace').checked = q('reviewed').checked = false;
        c.error.textContent =
          'Prepared for review. Nothing has been saved or sent.';
      } catch (error) {
        c.error.textContent = error.message;
      }
    });
    async function act(save) {
      if (!guard(c) || c.busy) return;
      try {
        const value = read(),
          draft = q('draft').value;
        if (
          !validBillRequest(value) ||
          c.prepared !== JSON.stringify(value) ||
          !q('reviewed').checked ||
          !draft.trim()
        )
          throw new Error(
            'Prepare the current answers and review the exact wording before copying or saving.'
          );
        if (
          draft.length > 1800 ||
          /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft)
        )
          throw new Error(
            'Keep the reviewed request within 1800 characters.'
          );
        c.busy = true;
        q('copy').disabled = q('save').disabled = true;
        if (save) {
          const next = billRequestCase(
              c.item,
              value,
              draft,
              c.preparedOn,
              c.id
            ),
            requestedStorage = q('storage').checked;
          const result = await onSave(value, draft, {
            councilId: c.councilId,
            identityScope: c.scope,
            sessionEpoch: c.epoch,
            caseId: c.id,
            originalCase: c.item ? structuredClone(c.item) : null,
            expectedStorageConsent: c.expectedStorageConsent,
            storageConsent: requestedStorage,
            preparedOn: c.preparedOn
          });
          if (!current(c)) return;
          if (!result)
            throw new Error(
              'The request was not kept. Your wording is still here; check the workspace and try again.'
            );
          if (
            JSON.stringify(getCurrentCase(c.id)) !== JSON.stringify(next) ||
            getStorageConsent() !== requestedStorage
          )
            throw new Error(
              'The saved result could not be confirmed. Reopen the current case before retrying.'
            );
          c.item = structuredClone(next);
          c.signature = JSON.stringify(next);
          c.expectedStorageConsent = getStorageConsent();
          q('storage').checked = q('storage').disabled =
            c.expectedStorageConsent;
          c.error.textContent =
            (c.expectedStorageConsent
              ? 'Reviewed request saved securely. It has not been sent.'
              : 'Reviewed request kept in this tab only; refresh or closing loses it. It has not been sent.') +
            (q('draft').value !== draft ||
            JSON.stringify(read()) !== JSON.stringify(value)
              ? ' Your newer edits are still here and have not been kept.'
              : '');
        } else {
          await navigator.clipboard.writeText(draft);
          if (!guard(c)) return;
          c.error.textContent =
            q('draft').value === draft && q('reviewed').checked
              ? 'Reviewed request copied. Nothing was sent or saved by copying.'
              : 'The earlier reviewed request was copied. Review newer wording before copying again.';
        }
      } catch (error) {
        if (current(c)) c.error.textContent = error.message;
      } finally {
        if (current(c)) {
          c.busy = false;
          q('copy').disabled = q('save').disabled = false;
        }
      }
    }
    q('copy').addEventListener('click', () => act(false));
    q('save').addEventListener('click', () => act(true));
    return true;
  }
  return {open, clear};
}
