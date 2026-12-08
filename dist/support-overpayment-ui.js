import {escapeHTML as escape} from './model.js';
import {paymentReviewGuidance} from './guidance-status.js';
import {arrangementToday, arrangementParseMoney} from './arrangement-comparison.js';
import {
  freshSupportOverpayment,
  supportOverpaymentDraft,
  supportOverpaymentCase,
} from './support-overpayment.js';

export function initSupportOverpayment({
  modal,
  council,
  getCurrentCase,
  getIdentityScope,
  getSessionEpoch,
  hasStorageConsent,
  onSave,
  toast = () => {},
}) {
  let active = null;
  const current = (c) =>
    active === c &&
    c.panel?.isConnected &&
    c.scope &&
    c.scope === getIdentityScope() &&
    c.councilId === council().id &&
    c.epoch === getSessionEpoch();
  function clear() {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  }
  function open(item) {
    clear();
    const selected = council(),
      scope = getIdentityScope();
    if (
      !scope ||
      !['newham', 'southwark'].includes(selected.id) ||
      !item ||
      JSON.stringify(item) !== JSON.stringify(getCurrentCase(item.id))
    )
      return false;
    const c = {
      item: structuredClone(item),
      councilId: selected.id,
      scope,
      epoch: getSessionEpoch(),
      expectedStorageConsent: hasStorageConsent(),
      prepared: null,
      busy: false,
    };
    active = c;
    modal(
      'Check why your support change increased the bill',
      '<div id="support-overpayment-panel"></div>',
    );
    c.panel = document.querySelector('#support-overpayment-panel');
    if (!c.panel) {
      active = null;
      return false;
    }
    const payment = paymentReviewGuidance(selected, {context: 'ctr'});
    c.panel.innerHTML = `<p>${escape(selected.name)} · ${escape(item.title)}</p>
      <p>Compare one Council Tax Reduction decision with its revised bill. Copy only the printed totals and covered dates.
      Leave unknowns blank. Do not enter income, savings, health details or benefit evidence.</p>
      <form id="support-overpayment-form"><fieldset><legend>1. Which decision are you checking?</legend><div class="form-grid">
      
      <label class="field">Council tax account reference (optional)<input name="accountReference" type="text" maxlength="30"></label>
      <label class="field">Decision date (if known)<input name="letterDate" type="date"></label>
      </div></fieldset><fieldset><legend>2. What support changed?</legend><p>Use total support for each printed period, not a weekly rate.</p>
      <div class="form-grid">
      <label class="field">Previous support total (£)<input name="previousAmount" type="text" maxlength="30" inputmode="decimal"></label>
      <label class="field">Revised support total (£)<input name="revisedAmount" type="text" maxlength="30" inputmode="decimal"></label>
      
      <label class="field">Previous support starts<input name="previousStart" type="date"></label>
      <label class="field">Previous support ends<input name="previousEnd" type="date"></label>
      
      <label class="field">Revised support starts<input name="revisedStart" type="date"></label>
      <label class="field">Revised support ends<input name="revisedEnd" type="date"></label></div></fieldset>
      <fieldset><legend>3. What extra charge does the letter show?</legend><div class="form-grid">
      
      <label class="field">Extra charge (£), not total balance<input name="printedIncrease" type="text" maxlength="30" inputmode="decimal"></label>
      <label class="field">Bill liability starts (if known)<input name="liabilityStart" type="date"></label>
      
      <label class="field">Bill liability ends (if known)<input name="liabilityEnd" type="date"></label></div></fieldset>
      <label class="checkbox-field"><input name="factsReviewed" type="checkbox">I checked these totals and periods against my own letter and bill.</label>
      <button type="button" id="support-overpayment-build" class="button">Explain the change and prepare a query</button>
      <section id="support-overpayment-review" hidden><h3>Comparison and query — not sent</h3><pre id="support-overpayment-result"></pre>
      <label class="field">Your query<textarea name="draft" rows="12" maxlength="2000"></textarea></label>
      <label class="checkbox-field"><input name="replaceDraft" type="checkbox">Replace my edited query when rebuilding.</label>
      <label class="checkbox-field"><input name="draftReviewed" type="checkbox">I reviewed this comparison and query.</label>
      <label class="checkbox-field"><input name="storageConsent" type="checkbox">Save this preparation in my encrypted workspace.</label>
      <p>Without saving permission it stays only in this tab and is lost on reload.</p><div class="button-row">
      <button type="submit" class="button">Keep preparation in this case</button>
      <button type="button" id="support-overpayment-copy" class="button secondary">Copy reviewed query</button></div></section>
      <p id="support-overpayment-status" role="status"></p></form>
      <details><summary>Review routes and payments</summary><p>A service complaint does not replace a challenge to the support decision.
      Follow the council's CTR review instructions and the deadline on your actual decision. This comparison calculates no appeal deadline.</p>
      ${payment.paragraphs.map((p) => `<p>${escape(p)}</p>`).join('')}
      <div class="button-row">${payment.routes
        .map(
          (route) => `<a class="button secondary" href="${escape(route.url)}"
      target="_blank" rel="noopener noreferrer">${escape(route.label)}</a>`
        )
        .join('')}</div></details>`;
    c.form = c.panel.querySelector('#support-overpayment-form');
    c.status = c.panel.querySelector('#support-overpayment-status');
    c.form.elements.storageConsent.checked = c.expectedStorageConsent;
    c.form.addEventListener('input', (event) => {
      if (
        !current(c) ||
        ['draftReviewed', 'storageConsent', 'replaceDraft'].includes(event.target.name)
      )
        return;
      c.form.elements.draftReviewed.checked = false;
      if (event.target.name !== 'draft') c.prepared = null;
      c.status.textContent =
        'Answers changed. Rebuild and review before saving; your edited query remains below.';
    });
    c.panel.querySelector('#support-overpayment-build').addEventListener('click', () => {
      if (!current(c) || c.busy) return;
      try {
        stable(c);
        if (!c.form.elements.factsReviewed.checked)
          throw new Error('Check the totals and dates against your letter and bill first.');
        const value = read(c),
          preparedOn = arrangementToday(),
          draft = supportOverpaymentDraft(value);
        supportOverpaymentCase(c.item, value, draft, preparedOn);
        if (
          c.form.elements.draft.value &&
          c.form.elements.draft.value !== draft &&
          !c.form.elements.replaceDraft.checked
        )
          throw new Error('Your existing query is kept. Confirm replacement to rebuild it.');
        c.prepared = {signature: JSON.stringify(value), preparedOn};
        c.form.elements.draft.value = draft;
        c.form.elements.draftReviewed.checked = false;
        c.form.elements.replaceDraft.checked = false;
        c.panel.querySelector('#support-overpayment-result').textContent = draft;
        c.panel.querySelector('#support-overpayment-review').hidden = false;
        c.status.textContent =
          'Review this query. Nothing has been sent or changed on your council account.';
      } catch (error) {
        c.status.textContent = error.message;
      }
    });
    c.panel.querySelector('#support-overpayment-copy').addEventListener('click', async () => {
      if (!current(c) || c.busy) return;
      try {
        reviewed(c);
        const draft = c.form.elements.draft.value;
        await navigator.clipboard.writeText(draft);
        if (current(c) && draft === c.form.elements.draft.value)
          c.status.textContent = 'Query copied. Nothing sent.';
      } catch (error) {
        if (current(c))
          c.status.textContent =
            error.message || 'Copy did not finish. Select the draft and copy it yourself.';
      }
    });
    c.form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!current(c) || c.busy) return;
      let controls;
      try {
        const value = reviewed(c),
          draft = c.form.elements.draft.value,
          consent = c.form.elements.storageConsent.checked;
        if (hasStorageConsent() && !consent)
          throw new Error('Confirm saving or keep the query unsaved here.');
        const expected = supportOverpaymentCase(c.item, value, draft, c.prepared.preparedOn);
        c.busy = true;
        controls = [...c.form.elements];
        controls.forEach((node) => {
          node.disabled = true;
        });
        const saved = await onSave(value, draft, {
          councilId: c.councilId,
          identityScope: c.scope,
          sessionEpoch: c.epoch,
          originalCase: structuredClone(c.item),
          preparedOn: c.prepared.preparedOn,
          expectedStorageConsent: c.expectedStorageConsent,
          storageConsent: consent,
        });
        if (!current(c)) return;
        if (!saved)
          throw new Error('Not saved. Your query remains here; reopen the case if it changed.');
        if (
          hasStorageConsent() !== consent ||
          JSON.stringify(saved) !== JSON.stringify(expected) ||
          JSON.stringify(getCurrentCase(c.item.id)) !== JSON.stringify(expected)
        )
          throw new Error('The save could not be confirmed. Keep a copy and reopen the case.');
        c.item = structuredClone(saved);
        c.expectedStorageConsent = consent;
        c.status.textContent = consent
          ? 'Preparation saved, not sent. Your bill and recovery status are unchanged.'
          : 'Preparation kept in this tab, not sent. It will be lost on reload.';
        toast('Support comparison prepared — nothing sent');
      } catch (error) {
        if (current(c)) c.status.textContent = error.message;
      } finally {
        if (current(c)) {
          c.busy = false;
          controls?.forEach((node) => {
            node.disabled = false;
          });
        }
      }
    });
    return true;
  }
  function stable(c) {
    if (JSON.stringify(c.item) !== JSON.stringify(getCurrentCase(c.item.id)))
      throw new Error('This case changed. Reopen it before preparing or saving.');
    if (c.expectedStorageConsent !== hasStorageConsent())
      throw new Error('Your saving choice changed. Reopen this case before continuing.');
  }
  function read(c) {
    const f = c.form.elements,
      value = freshSupportOverpayment(c.councilId);
    value.accountReference = f.accountReference.value;
    value.letterDate = f.letterDate.value;
    for (const name of ['previous', 'revised']) {
      value[name] = {
        amountPence: arrangementParseMoney(f[name + 'Amount'].value),
        period: {start: f[name + 'Start'].value, end: f[name + 'End'].value},
      };
    }
    value.liability = {start: f.liabilityStart.value, end: f.liabilityEnd.value};
    value.printedIncreasePence = arrangementParseMoney(f.printedIncrease.value);
    return value;
  }
  function reviewed(c) {
    stable(c);
    const value = read(c);
    if (
      !c.prepared ||
      c.prepared.signature !== JSON.stringify(value) ||
      !c.form.elements.factsReviewed.checked ||
      !c.form.elements.draftReviewed.checked ||
      !c.form.elements.draft.value.trim()
    )
      throw new Error('Rebuild and review the current comparison and query first.');
    return value;
  }
  return {open, clear};
}
