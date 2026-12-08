import {escapeHTML as escape, today} from './model.js';
import {guidanceStatus} from './guidance-status.js';
import {PENDING_BAND_GUIDANCE} from './council-pending-band-guidance.js';
import {
  COST_ESTIMATE_BANDS,
  costEstimateRates,
  estimateCouncilTax,
  freshPendingBand,
  validPendingBand,
  pendingBandDraft,
  pendingBandCase
} from './cost-estimate.js';
const costMoney = pence =>
  new Intl.NumberFormat('en-GB', {style: 'currency', currency: 'GBP'}).format(
    pence / 100
  );
const costLink = route => {
  try {
    const url = new URL(route?.url);
    if (url.protocol !== 'https:') return '';
    return `<a class="button secondary" href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">${escape(route.label)}<span class="sr-only">\
 (opens official website)</span></a>`;
  } catch {
    return '';
  }
};
export function initCostEstimate({
  modal,
  council,
  getIdentityScope = () => null,
  getSessionEpoch = () => 0,
  getCurrentCase = () => null,
  getStorageConsent = () => false,
  onSavePending
}) {
  let active = null;
  const current = c =>
    active === c &&
    c.panel.isConnected &&
    c.councilId === council().id &&
    c.scope === getIdentityScope() &&
    c.epoch === getSessionEpoch();
  function clear() {
    active?.panel?.replaceChildren();
    active = null;
  }
  function open() {
    clear();
    const selected = council();
    if (!['newham', 'southwark'].includes(selected?.id)) return false;
    const c = {
      councilId: selected.id,
      scope: getIdentityScope(),
      epoch: getSessionEpoch(),
      selected
    };
    active = c;
    modal(
      'Estimate council tax before a bill arrives',
      '<div id="cost-estimate-panel"></div>'
    );
    c.panel = document.querySelector('#cost-estimate-panel');
    const years = Object.keys(selected.annualCharges?.years || {});
    c.panel.innerHTML = `<p>${escape(selected.name)} · budgeting only</p><button type="button" class="button secondary"\
 id="cost-pending-open">New build: no official band yet</button><p class="notice warning">This estimate is not a bill, amount due or payment\
 instruction. It uses the full published band charge, including the GLA share, without discounts, reductions, exemptions or premiums. The council decides who\
 is liable and for which dates.</p><form id="cost-estimate-form" class="form-grid"><label class="field">Published tax year<select name="taxYear"><option\
 value="">Choose the tax year</option>${years.map(year => `<option value="${escape(year)}">${escape(year)}</option>`).join('')}</select></label><label\
 class="field">Property band<select name="band"><option value="">Unknown / choose the band</option>${COST_ESTIMATE_BANDS.map(
   band => `<option\
 value="${escape(band)}">Band ${escape(band)}</option>`
 ).join(
   ''
 )}</select></label><p class="form-hint full-width">Use the actual property band. Do not infer\
 it from the rent, purchase price or a neighbouring property.</p><label class="field">First day to include<input name="from" type="date"></label><label\
 class="field">Last day to include<input name="to" type="date"></label><p class="form-hint full-width">Both dates are included. These are dates you want to\
 budget for, not a decision about your liability. Moving dates and tenancy or ownership dates may differ. For a period across 1 April, calculate each published\
 tax year separately.</p><button class="button primary" type="submit">Calculate a budget estimate</button><p id="cost-estimate-error" class="full-width"\
 role="alert"></p></form><div id="cost-estimate-result" aria-live="polite"></div><div class="button-row">\
${costLink(selected.annualCharges?.bandLookup)}${costLink({
      url: selected.annualCharges?.years?.[years[0]]?.source?.url,
      label:
        'Check the council’s published\
 charges'
    })}</div><p class="form-hint">The result stays in this window. It is never added to your bills, balance, instalments, reminders or payments.</p>`;
    const form = c.panel.querySelector('#cost-estimate-form'),
      error = c.panel.querySelector('#cost-estimate-error'),
      result = c.panel.querySelector('#cost-estimate-result');
    c.panel
      .querySelector('#cost-pending-open')
      .addEventListener('click', () => {
        if (current(c)) openPending();
      });
    const reset = () => {
      result.replaceChildren();
      error.textContent = '';
    };
    form.addEventListener('input', reset);
    form.addEventListener('change', reset);
    form.elements.taxYear.addEventListener('change', () => {
      if (!current(c)) return;
      reset();
      try {
        const rates = costEstimateRates(
          council(),
          form.elements.taxYear.value,
          today()
        );
        for (const key of ['from', 'to']) {
          form.elements[key].min = rates.year.from;
          form.elements[key].max = rates.year.to;
        }
        if (!form.elements.from.value && !form.elements.to.value) {
          form.elements.from.value = rates.year.from;
          form.elements.to.value = rates.year.to;
        }
      } catch (failure) {
        error.textContent = failure.message;
      }
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      reset();
      if (!current(c)) {
        error.textContent =
          'Your council workspace or session changed. Reopen the estimator.';
        return;
      }
      try {
        const input = {
            councilId: c.councilId,
            ...Object.fromEntries(
              ['taxYear', 'band', 'from', 'to'].map(key => [
                key,
                form.elements[key].value
              ])
            )
          },
          value = estimateCouncilTax(input, council(), today());
        result.innerHTML = `<section class="card"><h3>Budget estimate: ${escape(costMoney(value.amountPence))}</h3><p>For ${escape(value.days)} included\
 day${value.days === 1 ? '' : 's'}: ${escape(value.from)} through ${escape(value.to)}, inclusive.</p><p>${escape(c.selected.name)} · Band ${escape(value.band)}\
 · ${escape(value.taxYear)}. Full annual published charge: ${escape(costMoney(value.annualPence))}.</p><p>${escape(costMoney(value.annualPence))} ×\
 ${escape(value.days)} ÷ ${escape(value.yearDays)} days = ${escape(costMoney(value.amountPence))}. Rounded once to the nearest penny; daily amounts were not\
 rounded separately.</p><p>This assumes the full annual charge applies evenly across your chosen period. It does not apply discounts or premiums, decide\
 liability, predict a council instalment schedule or subtract any payment. Your eventual bill may differ.</p><p>Published rates checked\
 ${escape(value.checked)}; source review due ${escape(value.reviewAfter)}. These dates describe Councilo’s source\
 check.</p>${costLink(value.source)}</section>`;
      } catch (failure) {
        error.textContent = failure.message;
      }
    });
    return true;
  }
  function openPending(item = null) {
    clear();
    const selected = council();
    if (
      !['newham', 'southwark'].includes(selected?.id) ||
      (item && JSON.stringify(getCurrentCase(item.id)) !== JSON.stringify(item))
    )
      return false;
    const c = {
      councilId: selected.id,
      scope: getIdentityScope(),
      epoch: getSessionEpoch(),
      expectedStorageConsent: getStorageConsent(),
      item: item ? structuredClone(item) : null,
      signature: JSON.stringify(item),
      id: item?.id || crypto.randomUUID(),
      prepared: null,
      busy: false
    };
    active = c;
    modal(
      'New build: waiting for an official Council Tax band',
      '<div id="cost-pending-panel"></div>'
    );
    c.panel = document.querySelector('#cost-pending-panel');
    if (!c.panel) {
      active = null;
      return false;
    }
    const guidance = PENDING_BAND_GUIDANCE[selected.id],
      status = guidanceStatus(guidance, {asOf: today()});
    c.panel.innerHTML = `<p>${escape(selected.name)} · official band unconfirmed</p>
      <p class="notice warning">No bill, amount due, liability start date or payment schedule can be calculated here. An unconfirmed band does\
 not establish a tax-free period. If you have a bill or notice, check its instructions with the council.</p>
      <p>${escape(status.current ? guidance.note : 'Source review is due. Check current new-build registration and banding arrangements with the council.')}</p>
      <p>${escape(status.current ? guidance.councilNote : 'Ask about the status of any provisional notice and the eventual bill; no\
 council-specific process or timescale is assumed.')}</p>
      <h3>Plan for the eventual bill</h3><p>${escape(guidance.budgeting)}</p>
      <p>Keep your registration acknowledgement and ask for an update if you are still waiting. A neighbour’s band or a provisional band does not\
 establish your official band. No processing deadline is generated here.</p>
      <p>Sources checked ${escape(guidance.checked)}; review due ${escape(guidance.reviewAfter)}. These are source-review dates, not your deadlines.</p>
      <div class="button-row">${guidance.routes.map(route => costLink(route)).join('')}${costLink({url: selected.contact, label: 'Contact this council'})}</div>
      <form id="cost-pending-form" class="form-grid">
      <label class="field">Property address (optional)<input id="cost-pending-address" maxlength="300"></label>
      <label class="field">Postcode (optional)<input id="cost-pending-postcode" maxlength="12"></label>
      <label class="field full-width">What have you checked?<select id="cost-pending-bandState"><option value="unknown">I have not confirmed the\
 official band</option><option value="not-listed">I could not find the property on the official list</option><option value="council-pending">The\
 council told me the official band is pending</option><option value="provisional">I have only a provisional band or notice</option></select></label>
      <label class="field">Date I actually contacted the council (optional)<input id="cost-pending-reportedOn" type="date" max="${escape(today())}"></label>
      <label class="field">My report or reply reference (optional)<input id="cost-pending-reference" maxlength="80"></label>
      <label class="field">My personal date to check progress (optional)<input id="cost-pending-checkDate" type="date"></label>
      <p class="form-hint full-width">Your check date is not a council payment or processing deadline. ${item ? 'Existing case dates stay\
 unchanged; this date is kept in the note only.' : 'A new case uses this date only as your personal check date.'} Device reminders need separate\
 consent and setup.</p>
      <label class="checkbox-field full-width"><input id="cost-pending-replace" type="checkbox">Replace my wording when I prepare again.</label>
      <button class="button secondary" type="submit">Prepare a follow-up enquiry</button>
      <label class="field full-width">Editable enquiry — not sent<textarea id="cost-pending-draft" rows="12" maxlength="1800"></textarea></label>
      <label class="checkbox-field full-width"><input id="cost-pending-reviewed" type="checkbox">I checked these facts and exact wording. Any\
 contact I recorded actually happened outside Councilo; no official band or bill is confirmed here.</label>
      <label class="checkbox-field full-width"><input id="cost-pending-storage" type="checkbox">Save the reviewed note in my encrypted workspace.</label>
      <p class="form-hint full-width">Without saving consent, the case stays in this tab only. Do not enter bank, payment-card, password or PIN\
 details. Preparing or copying does not save or send anything.</p>
      <button class="button secondary" type="button" id="cost-pending-copy">Copy reviewed enquiry</button>
      <button class="button" type="button" id="cost-pending-save">Keep pending-band case note</button>
      <p class="full-width" role="status" id="cost-pending-error"></p></form>`;
    const q = id => c.panel.querySelector('#cost-pending-' + id),
      error = q('error');
    q('bandState').value = 'unknown';
    q('storage').checked = q('storage').disabled = c.expectedStorageConsent;
    function guard() {
      if (!current(c)) {
        if (active === c) clear();
        return false;
      }
      if (
        c.expectedStorageConsent !== getStorageConsent() ||
        JSON.stringify(getCurrentCase(c.id) || null) !== c.signature
      ) {
        error.textContent =
          'Your case or saving choice changed. Keep your wording and reopen the current case.';
        return false;
      }
      return true;
    }
    const read = () => {
      const value = freshPendingBand(c.councilId);
      for (const key of [
        'address',
        'postcode',
        'bandState',
        'reportedOn',
        'reference',
        'checkDate'
      ])
        value[key] = q(key).value;
      return value;
    };
    const invalidate = event => {
      if (event.target !== q('reviewed') && event.target !== q('storage'))
        q('reviewed').checked = false;
    };
    q('form').addEventListener('input', invalidate);
    q('form').addEventListener('change', invalidate);
    c.panel.querySelectorAll('a').forEach(link =>
      link.addEventListener('click', event => {
        if (!guard()) event.preventDefault();
      })
    );
    q('form').addEventListener('submit', event => {
      event.preventDefault();
      if (!guard() || c.busy) return;
      try {
        if (q('draft').value && !q('replace').checked)
          throw new Error(
            'Your wording is kept. Confirm replacement before preparing again.'
          );
        const value = read();
        c.preparedOn = today();
        q('draft').value = pendingBandDraft(value, c.preparedOn);
        c.prepared = JSON.stringify(value);
        q('replace').checked = q('reviewed').checked = false;
        error.textContent =
          'Prepared for review. Nothing has been saved, submitted or calculated.';
      } catch (failure) {
        error.textContent = failure.message;
      }
    });
    async function act(save) {
      if (!guard() || c.busy) return;
      try {
        const value = read(),
          draft = q('draft').value;
        if (
          !validPendingBand(value, today()) ||
          c.prepared !== JSON.stringify(value) ||
          !q('reviewed').checked ||
          !draft.trim()
        )
          throw new Error(
            'Prepare the current facts and review the exact wording before copying or saving.'
          );
        if (
          draft.length > 1800 ||
          /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft)
        )
          throw new Error('Keep the reviewed enquiry within 1800 characters.');
        c.busy = true;
        q('copy').disabled = q('save').disabled = true;
        if (save) {
          if (!c.scope || typeof onSavePending !== 'function')
            throw new Error(
              'Open your signed-in council workspace to keep this case. You can still copy your reviewed enquiry.'
            );
          const requestedStorage = q('storage').checked,
            next = pendingBandCase(
              c.item,
              value,
              draft,
              c.preparedOn,
              c.id,
              today()
            );
          const saved = await onSavePending(value, draft, {
            councilId: c.councilId,
            identityScope: c.scope,
            sessionEpoch: c.epoch,
            originalCase: c.item ? structuredClone(c.item) : null,
            caseId: c.id,
            preparedOn: c.preparedOn,
            expectedStorageConsent: c.expectedStorageConsent,
            storageConsent: requestedStorage
          });
          if (!current(c)) return;
          if (!saved)
            throw new Error(
              'Saving was not confirmed. Your wording is still here for retry.'
            );
          if (
            JSON.stringify(getCurrentCase(c.id)) !== JSON.stringify(next) ||
            getStorageConsent() !== requestedStorage
          )
            throw new Error(
              'The saved result could not be confirmed. Keep your wording and reopen the case.'
            );
          c.item = structuredClone(next);
          c.signature = JSON.stringify(next);
          c.expectedStorageConsent = getStorageConsent();
          q('storage').checked = q('storage').disabled =
            c.expectedStorageConsent;
          error.textContent =
            (c.expectedStorageConsent
              ? 'Pending-band note saved securely. No bill or payment was created.'
              : 'Pending-band note kept in this tab only; refresh or closing loses it. No bill or payment was created.') +
            (q('draft').value !== draft ||
            JSON.stringify(read()) !== JSON.stringify(value)
              ? ' Your newer edits are still here and have not been kept.'
              : '');
        } else {
          await navigator.clipboard.writeText(draft);
          if (!guard()) return;
          error.textContent =
            q('draft').value === draft && q('reviewed').checked
              ? 'Reviewed enquiry copied. Nothing was sent or saved by copying.'
              : 'The earlier reviewed enquiry was copied. Review newer wording before copying again.';
        }
      } catch (failure) {
        if (current(c)) error.textContent = failure.message;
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
  document.querySelector('#dialog')?.addEventListener('close', () => {
    if (!document.querySelector('#dialog')?.open) clear();
  });
  return {open, openPending, clear};
}
