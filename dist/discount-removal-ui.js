import {escapeHTML as escape} from './model.js';
import {paymentReviewGuidance} from './guidance-status.js';
import {
  DISCOUNT_REMOVAL_EVIDENCE,
  freshDiscountRemoval,
  discountRemovalToday,
  discountRemovalDraft,
  discountRemovalCase,
} from './discount-removal.js';

export function initDiscountRemoval({
  modal,
  council,
  getCurrentCase,
  getIdentityScope,
  getSessionEpoch,
  hasStorageConsent,
  onSave,
  onOpenEvidence,
  toast = () => {},
}) {
  let active = null;
  const current = (c) =>
    active === c &&
    c.panel?.isConnected &&
    c.councilId === council().id &&
    c.scope === getIdentityScope() &&
    c.epoch === getSessionEpoch();
  function clear() {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  }
  function unchanged(c) {
    if (!current(c) || JSON.stringify(getCurrentCase(c.item.id)) !== c.signature)
      throw new Error(
        'Your account, council or case changed. Reopen the current case before continuing.',
      );
    if (hasStorageConsent() !== c.expectedStorageConsent)
      throw new Error('Your saving choice changed. Reopen this case before saving.');
  }
  function read(c) {
    const f = c.form.elements;
    return {
      ...freshDiscountRemoval(c.councilId),
      ...Object.fromEntries(
        [
          'discountType',
          'decisionDate',
          'removedFrom',
          'removedTo',
          'evidenceFrom',
          'evidenceTo',
          'evidenceLabel',
          'reason',
        ].map((key) => [key, f[key].value]),
      ),
      evidence: Object.keys(DISCOUNT_REMOVAL_EVIDENCE).filter(
        (key) => f['evidence_' + key].checked,
      ),
    };
  }
  function reviewed(c) {
    unchanged(c);
    const value = read(c);
    if (
      !c.prepared ||
      c.prepared.signature !== JSON.stringify(value) ||
      !c.form.elements.factsReviewed.checked ||
      !c.form.elements.draftReviewed.checked ||
      !c.form.elements.draft.value.trim()
    )
      throw new Error('Review the current dates, evidence checklist and query before continuing.');
    return value;
  }
  function open(item) {
    clear();
    const selected = council();
    if (
      !item ||
      !getIdentityScope() ||
      !['newham', 'southwark'].includes(selected.id) ||
      JSON.stringify(item) !== JSON.stringify(getCurrentCase(item.id))
    )
      return false;
    const c = {
      item: structuredClone(item),
      signature: JSON.stringify(item),
      councilId: selected.id,
      scope: getIdentityScope(),
      epoch: getSessionEpoch(),
      expectedStorageConsent: hasStorageConsent(),
      prepared: null,
      busy: false,
    };
    active = c;
    modal('Check a backdated discount removal', '<div id="discount-removal-panel"></div>');
    c.panel = document.querySelector('#discount-removal-panel');
    if (!c.panel) {
      active = null;
      return false;
    }
    const payment = paymentReviewGuidance(selected, {asOf: discountRemovalToday()});
    const challenge = selected.issueRoutes?.challenge;
    c.panel.innerHTML = `<p>${escape(selected.name)} · ${escape(item.title)}</p>
      <p>Compare the period on the removal letter with the dates your evidence covers. Leave unknown dates blank.
      This does not decide whether the discount was correct. For Council Tax Reduction overpayments, use the separate support review.</p>
      <form id="discount-removal-form"><div class="form-grid">
      <label class="field">Discount removed<select name="discountType"><option value="single">Single-person discount</option>
      <option value="student">Student discount or exemption</option><option value="other">Other discount</option></select></label>
      <label class="field">Date on the removal letter<input name="decisionDate" type="date"></label>
      <label class="field">Discount removed from<input name="removedFrom" type="date"></label>
      <label class="field">Discount removed through<input name="removedTo" type="date"></label>
      </div><details open><summary>Evidence for the disputed period</summary>
      <p>Identify copies to gather yourself. Do not enter medical information or upload evidence here. A checked box is not proof or an attachment.
      Keep relevant non-sensitive copies in your document archive, review them and link them to this case before using them.</p>
      ${onOpenEvidence
        ? '<button type="button" id="discount-removal-evidence" class="button secondary">Open my saved case evidence</button>' +
          '<p>Opening evidence leaves this unsaved preparation. Copy your reviewed query first if you need to keep it.</p>'
        : ''}
      <div class="form-grid"><label class="field">Evidence covers from<input name="evidenceFrom" type="date"></label>
      <label class="field">Evidence covers through<input name="evidenceTo" type="date"></label>
      <label class="field">Your evidence label (for example: course dates or household timeline)
      <input name="evidenceLabel" type="text" maxlength="100"></label></div>
      ${Object.entries(DISCOUNT_REMOVAL_EVIDENCE)
        .map(
          ([key, label]) =>
            `<label class="checkbox-field"><input name="evidence_${escape(key)}" type="checkbox">${escape(label)}</label>`
        )
        .join('')}
      <label class="field">What should the council check?<input name="reason" maxlength="240"></label></details>
      <label class="checkbox-field"><input name="factsReviewed" type="checkbox">I checked these dates and evidence labels against my records.</label>
      <label class="checkbox-field"><input name="replaceDraft" type="checkbox">Replace my edited query when I rebuild it.</label>
      <button type="button" id="discount-removal-build" class="button">Prepare my review query</button>
      <section id="discount-removal-review" hidden><h3>Prepared query — not sent</h3>
      <pre id="discount-removal-result"></pre><label class="field">Your query<textarea name="draft" rows="10" maxlength="2000"></textarea></label>
      <label class="checkbox-field"><input name="draftReviewed" type="checkbox">I reviewed this query.</label>
      <label class="checkbox-field"><input name="storageConsent" type="checkbox">Save this preparation in my encrypted workspace.</label>
      <p>Without saving permission it stays in this tab and is lost on reload.</p>
      <div class="button-row"><button type="submit" class="button">Keep this preparation in my case</button>
      <button type="button" id="discount-removal-copy" class="button secondary">Copy reviewed query</button></div></section>
      <p id="discount-removal-status" role="status"></p></form>
      <aside class="notice"><strong>Next step: use the council’s review route</strong>
      <p>Check the removal letter and official instructions. A service complaint does not replace a review or appeal. Nothing here is submitted.</p>
      <div class="button-row">${typeof challenge === 'string' && /^https:\/\//.test(challenge)
        ? `<a class="button secondary" href="${escape(challenge)}" target="_blank" rel="noopener noreferrer">Official review and appeal guidance</a>`
        : ''}${payment.routes
        .map(
          (link) =>
            `<a class="button secondary" href="${escape(link.url)}" target="_blank" rel="noopener noreferrer">${escape(link.label)}</a>`
        )
        .join('')}</div>
      <details><summary>Payments and source details</summary>${payment.paragraphs.map((p) => `<p>${escape(p)}</p>`).join('')}</details></aside>`;
    c.form = c.panel.querySelector('#discount-removal-form');
    c.status = c.panel.querySelector('#discount-removal-status');
    c.form.elements.discountType.value = 'single';
    c.form.elements.storageConsent.checked = c.expectedStorageConsent;
    if (onOpenEvidence)
      c.panel.querySelector('#discount-removal-evidence').addEventListener('click', () => {
        if (!current(c) || c.busy) return;
        try {
          unchanged(c);
          onOpenEvidence(structuredClone(c.item));
        } catch (error) {
          if (current(c)) c.status.textContent = error.message;
        }
      });
    c.form.addEventListener('input', (event) => {
      if (!current(c)) return;
      const key = event.target.name;
      if (!['draftReviewed', 'storageConsent', 'replaceDraft', 'factsReviewed'].includes(key)) {
        c.form.elements.draftReviewed.checked = false;
        if (key !== 'draft') {
          c.form.elements.factsReviewed.checked = false;
          c.prepared = null;
        }
      }
    });
    c.panel.querySelector('#discount-removal-build').addEventListener('click', () => {
      if (!current(c) || c.busy) return;
      try {
        unchanged(c);
        if (!c.form.elements.factsReviewed.checked)
          throw new Error('Check the dates and evidence labels first.');
        if (
          c.form.elements.draft.value &&
          c.form.elements.draft.value !== c.prepared?.draft &&
          !c.form.elements.replaceDraft.checked
        )
          throw new Error('Your edited query is kept. Confirm replacing it before rebuilding.');
        const value = read(c),
          preparedOn = discountRemovalToday(),
          draft = discountRemovalDraft(value, preparedOn);
        c.prepared = {signature: JSON.stringify(value), preparedOn, draft};
        c.form.elements.draft.value = draft;
        c.form.elements.draftReviewed.checked = false;
        c.form.elements.replaceDraft.checked = false;
        c.panel.querySelector('#discount-removal-result').textContent = draft;
        c.panel.querySelector('#discount-removal-review').hidden = false;
        c.status.textContent =
          'Review the query and evidence gaps. Nothing has been sent or changed on your council account.';
      } catch (error) {
        if (current(c)) c.status.textContent = error.message;
      }
    });
    c.panel.querySelector('#discount-removal-copy').addEventListener('click', async () => {
      if (!current(c) || c.busy) return;
      try {
        reviewed(c);
        const draft = c.form.elements.draft.value;
        await navigator.clipboard.writeText(draft);
        if (current(c) && draft === c.form.elements.draft.value)
          c.status.textContent = 'Query copied. Nothing has been sent.';
      } catch (error) {
        if (current(c))
          c.status.textContent =
            error.message || 'Copy failed. Select the query and copy it yourself.';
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
          throw new Error('Confirm saving, or keep this query unsaved in the tab.');
        const expected = discountRemovalCase(c.item, value, draft, c.prepared.preparedOn);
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
          throw new Error('Not saved. Your query is still here; reopen the case if it changed.');
        if (
          hasStorageConsent() !== consent ||
          JSON.stringify(saved) !== JSON.stringify(expected) ||
          JSON.stringify(getCurrentCase(c.item.id)) !== JSON.stringify(expected)
        )
          throw new Error(
            'The saved result could not be confirmed. Keep your draft and reopen the case.',
          );
        c.expectedStorageConsent = consent;
        c.item = structuredClone(saved);
        c.signature = JSON.stringify(saved);
        c.status.textContent = consent
          ? 'Preparation saved, not sent. No discount or recovery hold is confirmed.'
          : 'Preparation kept in this tab, not sent. It will be lost on reload.';
        toast('Discount review prepared — nothing sent');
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
  return {open, clear};
}
