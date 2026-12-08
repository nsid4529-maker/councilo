import {escapeHTML as escape, today} from './model.js';
import {taxYearForDate} from './payment-model.js';
import {jointLiabilityGuidance} from './council-liability-guidance.js';
import {
  FLATMATE_ALIASES,
  FLATMATE_MAX_LEDGERS,
  FLATMATE_MAX_CONTRIBUTIONS,
  createFlatmateLedger,
  updateFlatmateLedger,
  confirmFlatmateAgreement,
  addFlatmateContribution,
  reverseFlatmateContribution,
  flatmateBalances,
  reviseFlatmateDeparture,
  flatmateDeparturePeriods,
  validFlatmateDepartureLink,
  isValidFlatmateLedger
} from './flatmate-ledger.js';
const ledgerMoney = value => `£${(value / 100).toFixed(2)}`;
const ledgerInput = value => (value / 100).toFixed(2);
function ledgerParse(value) {
  const text = String(value).trim();
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(text))
    throw new Error(
      'Enter pounds and up to two decimal places. Unknown amounts cannot be used as a total or share.'
    );
  const [pounds, pence = ''] = text.split('.'),
    amount = Number(pounds) * 100 + Number(pence.padEnd(2, '0'));
  if (amount > 1e9) throw new Error('The maximum amount is £10,000,000.00.');
  return amount;
}
const ledgerRemaining = value =>
  value < 0
    ? `${ledgerMoney(-value)} over-contributed to this private agreement`
    : `${ledgerMoney(value)} remaining in this private agreement`;

export function initFlatmateLedger({
  modal,
  council,
  getLedgers,
  getCases = () => [],
  getIdentityScope,
  getSessionEpoch = () => 0,
  hasStorageConsent = () => false,
  onSave,
  toast
}) {
  let active = null;
  const current = context =>
    active === context &&
    context.panel.isConnected &&
    getIdentityScope() === context.identityScope &&
    getSessionEpoch() === context.sessionEpoch &&
    hasStorageConsent() === context.expectedStorageConsent &&
    council().id === context.councilId;
  function clear() {
    active?.panel.replaceChildren();
    active = null;
  }
  async function save(context, next) {
    if (!current(context) || context.busy) return false;
    const error = context.panel.querySelector('#ledger-error'),
      storageConsent =
        hasStorageConsent() ||
        context.panel.querySelector('#ledger-storage').checked;
    error.textContent = '';
    const controls = Array.from(
        context.panel.querySelectorAll('button,input,select')
      ),
      disabled = controls.map(control => control.disabled);
    context.busy = true;
    controls.forEach(control => {
      control.disabled = true;
    });
    try {
      const saved = await onSave(structuredClone(next), {
        councilId: context.councilId,
        identityScope: context.identityScope,
        sessionEpoch: context.sessionEpoch,
        expectedStorageConsent: context.expectedStorageConsent,
        storageConsent,
        expectedRecord: context.expected
          ? structuredClone(context.expected)
          : null
      });
      if (saved && hasStorageConsent() === storageConsent) context.expectedStorageConsent = storageConsent;
      if (!current(context)) return false;
      if (!saved)
        throw new Error(
          'Not saved. Your entered details are still here. Check your connection and try again.'
        );
      context.record = structuredClone(next);
      context.expected = structuredClone(next);
      context.dirty = false;
      render(context);
      toast?.(
        storageConsent
          ? 'Private ledger saved securely. No council payment or sharing took place.'
          : 'Private ledger kept in this tab only; it will be lost on reload.'
      );
      return true;
    } catch (exception) {
      if (current(context))
        error.textContent =
          exception.message ||
          'Not saved. Your entered details are still here.';
      return false;
    } finally {
      context.busy = false;
      if (current(context))
        controls.forEach((control, index) => {
          control.disabled = disabled[index];
        });
    }
  }
  function open(id = null) {
    const selected = council(),
      identityScope = getIdentityScope(),
      records = getLedgers();
    if (
      !['newham', 'southwark'].includes(selected.id) ||
      (identityScope !== null && !/^[a-f0-9]{64}$/.test(identityScope || ''))
    ) {
      toast?.('Open the ledger from your current council workspace.');
      return false;
    }
    if (!id && records.length >= FLATMATE_MAX_LEDGERS) {
      toast?.(
        'This council already has 10 private ledgers. Open an existing one below.'
      );
      id = records[0].id;
    }
    const record = id ? records.find(item => item.id === id) : null;
    if (id && (!record || !isValidFlatmateLedger(record))) {
      toast?.('This private ledger is unavailable in the selected council.');
      return false;
    }
    const context = {
      councilId: selected.id,
      councilName: selected.name,
      identityScope,
      sessionEpoch: getSessionEpoch(),
      expectedStorageConsent: hasStorageConsent(),
      id: record?.id || crypto.randomUUID(),
      record: record ? structuredClone(record) : null,
      expected: record ? structuredClone(record) : null,
      busy: false,
      dirty: false
    };
    active = context;
    modal('Private flatmate ledger', '<div id="flatmate-ledger-panel"></div>');
    context.panel = document.querySelector('#flatmate-ledger-panel');
    render(context);
    return true;
  }
  function render(context) {
    if (!current(context)) return;
    const departure = context.record?.departure,
      links = getCases().filter(item => item.householdProgress?.action === 'household-change' &&
        item.householdProgress.householdStaying && item.householdProgress.changeDate),
      record = context.record,
      locked = Boolean(record?.entries.length || record?.departure),
      value = record || {
        label: '',
        taxYear: taxYearForDate(today()),
        sourceKind: '',
        sourceLabel: '',
        sourceDate: '',
        totalPence: null,
        members: [
          {alias: 'A', sharePence: null},
          {alias: 'B', sharePence: null}
        ],
        agreementConfirmed: false
      };
    const liability = jointLiabilityGuidance(context.councilId),
      balances = record ? flatmateBalances(record) : null,
      others = getLedgers().filter(item => item.id !== record?.id);
    const field = (name, label, max) =>
      `<label class="field">${label}<input name="${name}" maxlength="${max}" value="${escape(value[name])}"\
 ${['label', 'taxYear'].includes(name) ? 'required' : ''}></label>`;
    context.panel.innerHTML = `<p class="eyebrow">${escape(context.councilName)} · For your eyes only</p><p class="notice">This is your private household\
 agreement, not council liability. Contributions recorded here are not council payment receipts. Nothing is shared, sent or paid here. Student status never\
 sets anyone’s share.</p>
   <section aria-label="Joint Council Tax liability"><h3>Asked to pay the whole bill?</h3>
   <p>${escape(liability.explanation)}</p><p>${escape(liability.exceptions)}</p>
   <p>${escape(liability.nextStep)}</p>
   <p class="form-hint">Sources checked ${escape(liability.checked)}; review due ${escape(liability.reviewAfter)}.
   These are guidance-review dates, not your deadlines.</p>
   ${liability.routes.map(route => `<p><a href="${escape(route.url)}" target="_blank" rel="noopener noreferrer">\
${escape(route.label)}</a></p>`).join('')}</section>
   ${others.length ? `<details><summary>Other private ledgers (${escape(others.length)})</summary>${others.map(item => `<button type="button" class="button\
 secondary" data-ledger-open="${escape(item.id)}">${escape(item.label)} · ${escape(item.taxYear)}</button>`).join('')}</details>` : ''}
   ${record ? `<p><strong>${record.sourceKind === 'estimate' ? 'Estimate — not a bill' : 'Amount copied by you from a bill — not verified with the\
 council'}</strong></p><dl class="metric-list"><dt>${record.agreementConfirmed ? 'Private agreement total' : 'Proposed allocation total — not yet\
 confirmed'}</dt><dd>${escape(ledgerMoney(balances.totalPence))}</dd><dt>Net contributions recorded by you</dt><dd>\
${escape(ledgerMoney(balances.contributedPence))}</dd><dt>Private agreement position</dt><dd>${escape(ledgerRemaining(balances.remainingPence))}</dd></dl><p\
 class="form-hint">An over-contribution is not a council credit or a promise of a refund.</p><p class="form-hint">On a narrow screen, scroll the table\
 sideways. Keyboard users can focus the table and use arrow keys.</p><div class="table-wrap" role="region" aria-label="Private flatmate share balances"\
 tabindex="0"><table><thead><tr><th>Alias</th><th>${record.agreementConfirmed ? 'Agreed share' : 'Proposed share'}</th><th>Net recorded contributions</th><th>\
Private agreement position</th></tr></thead><tbody>${balances.members.map(member => `<tr><td>Flatmate ${escape(member.alias)}</td><td>\
${escape(ledgerMoney(member.sharePence))}</td><td>${escape(ledgerMoney(member.contributedPence))}</td><td>\
${escape(ledgerRemaining(member.remainingPence))}</td></tr>`).join('')}</tbody></table></div>` : ''}
   ${!record?.agreementConfirmed || record.members.length < 2 ? '' : departure ? `<h3>Saved departure split · Flatmate ${escape(departure.alias)}</h3>
      <p>First day no longer included: ${escape(departure.leaveDate)}. Original agreement and contribution history remain below.</p>
      <p>${departure.householdCaseId ? `Linked to household-change case ${escape(departure.householdCaseId)} when saved; this link is not proof of reporting.` :
      'Personal-only / unreported: no household-change case linked. Nothing has been sent to the council.'}</p>
      ${flatmateDeparturePeriods(record).map(period => `<p><strong>${escape(period.start)} to ${escape(period.end)} inclusive</strong>: \
${period.members.map(member => `Flatmate ${escape(member.alias)} ${escape(ledgerMoney(member.sharePence))}`).join('; ')}</p>`).join('')}
      <p>Balances above use both revised periods. Original shares below are retained for history. No council bill or liability has changed.</p>
      <p>One departure split can be recorded per ledger. For another departure or correction, keep this history and start a separate private agreement.</p>` :
      `<details><summary>A flatmate leaves during this agreement</summary>
    <p>Record the agreed split before and after leaving. The two periods cover the entered range without overlap; all dates are inclusive.</p>
    <p>This keeps the original ${escape(ledgerMoney(record.totalPence))} total and every contribution. Enter agreed amounts; no daily rate is assumed.
    It does not change council liability, a discount or the council bill. Check any household change separately with the council.</p>
    <form id="ledger-departure" class="form-grid">
    <label class="field">Leaving flatmate<select name="alias">${record.members.map(member => `<option value="${escape(member.alias)}">\
Flatmate ${escape(member.alias)}</option>`).join('')}</select></label>
    <label class="field">Start of this agreement’s covered period<input type="date" name="periodStart" required></label>
    <label class="field">First day no longer included in private shares<input type="date" name="leaveDate" required></label>
    <label class="field">End of this agreement’s covered period<input type="date" name="periodEnd" required></label>
    <p class="full-width">Before ends the day before the leaving date; after begins on that date. Use the original agreement’s full covered period.
    Every share is required, including £0 for the leaving flatmate after departure. Both periods together must equal the original total.</p>
    ${['before', 'after'].map(period => record.members.map(member => `<label class="field">Flatmate ${escape(member.alias)} ${escape(period)} share (£)\
<input name="${escape(period)}-${escape(member.alias)}" inputmode="decimal" required></label>`).join('')).join('')}
    <label class="field">Related household-change case<select name="householdCaseId"><option value="">Personal-only / unreported — no case linked</option>
    ${links.map(item => `<option value="${escape(item.id)}">Household change ${escape(item.householdProgress.changeDate)} · \
${escape(item.id)}</option>`).join('')}</select></label>
    <p>A linked case must have the same change date and council. A link is not evidence that the council was notified. Nothing is submitted here.</p>
    <label class="checkbox-field full-width"><input type="checkbox" name="confirmed" required> I checked the covered dates and both sets of shares reflect
    our revised private agreement. The original total covers exactly this entered period. Keep all contributions; this split cannot be overwritten.</label>
    <button class="button secondary">Save agreed departure split</button></form></details>`}
   <form id="ledger-details" class="form-grid"><fieldset class="full-width" ${locked ? 'disabled' : ''}><legend>Original private agreement details</legend><p\
 class="form-hint">Use anonymous aliases only. Do not add names, contact details, account references or bank details.</p><div class="form-grid">
   ${field('label', 'Short label for this agreement', 80)}${field('taxYear', 'Tax year (for example 2026/27)', 7)}
   <label class="field">Where did this total come from?<select name="sourceKind" required><option value="">Choose a source</option><option value="copied-bill"\
 ${value.sourceKind === 'copied-bill' ? 'selected' : ''}>I copied an amount from a bill</option><option value="estimate"\
 ${value.sourceKind === 'estimate' ? 'selected' : ''}>My estimate — not a bill</option></select></label>
   ${field('sourceLabel', 'Source label (required for a copied bill)', 160)}<label class="field">Source date (required for a copied bill)<input\
 name="sourceDate" type="date" value="${escape(value.sourceDate)}"></label>
   <label class="field">Total for this private agreement (£)<input name="totalPence" inputmode="decimal" required\
 value="${value.totalPence === null ? '' : escape(ledgerInput(value.totalPence))}"></label>
   <label class="field">Number of flatmates<select name="memberCount">${FLATMATE_ALIASES.map((_, index) => `<option value="${escape(index + 1)}"\
 ${index + 1 === value.members.length ? 'selected' : ''}>${escape(index + 1)}</option>`).join('')}</select></label>
   </div><div id="ledger-shares" class="form-grid"></div><button type="button" class="button secondary" id="ledger-equal">Suggest equal shares</button><p\
 id="ledger-allocation" role="status"></p><label class="checkbox-field"><input name="agreementConfirmed" type="checkbox"\
 ${value.agreementConfirmed ? 'checked' : ''}> I checked these shares reflect our private agreement. This does not decide council liability.</label></fieldset>
   ${locked ? '<p class="form-hint full-width">The original agreement is fixed because it has recorded entries or a departure split. Original history stays\
 intact. A departure split keeps the original total; it never revises a council bill.</p>' : ''}
   <label class="checkbox-field full-width"><input id="ledger-storage" name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked disabled' : ''}>\
 ${hasStorageConsent() ? 'Save in my encrypted workspace using my existing permission.' : 'Save in my encrypted workspace (optional; requires\
 sign-in).'}</label><p class="form-hint full-width">With secure saving off, this ledger stays in this tab and is lost on reload or closing. It is never shared\
 with flatmates.</p>
   <button class="button primary full-width">${record ? 'Save private ledger' : 'Create private ledger'}</button></form>
   ${record?.agreementConfirmed ? `<h3>Record a contribution yourself</h3><p class="form-hint">Record only what happened under your private agreement. This\
 does not confirm payment to the council.</p>${record.entries.filter(entry => entry.kind === 'contribution').length >= FLATMATE_MAX_CONTRIBUTIONS ? '<p>50\
 contributions recorded. History and correction controls remain available; start another ledger for further contributions.</p>' : `<form\
 id="ledger-contribution" class="form-grid"><label class="field">Flatmate<select name="alias">${record.members.map(member => `<option\
 value="${escape(member.alias)}">Flatmate ${escape(member.alias)}</option>`).join('')}</select></label><label class="field">Date it happened<input name="date"\
 type="date" value="${today()}" max="${today()}" required></label><label class="field">Contribution (£)<input name="amount" inputmode="decimal" required>\
</label><button class="button secondary">Record contribution</button></form>`}` : record ? '<p class="notice">Check and confirm the private share agreement\
 above before recording contributions.</p>' : ''}
   ${record?.entries.length ? `<h3>History recorded by you</h3><ul>${record.entries.map(entry => `<li>${escape(entry.date)} · Flatmate ${escape(entry.alias)} ·\
 ${entry.kind === 'reversal' ? 'Full correction reversing' : 'Contribution'} ${escape(ledgerMoney(entry.amountPence))}\
 ${entry.kind === 'contribution' && !record.entries.some(other => other.reversesId === entry.id) ? `<button type="button" class="button secondary"\
 data-ledger-reverse="${escape(entry.id)}">Correct this entry in full</button>` : entry.kind === 'contribution' ? '(corrected; original retained)' : ''}</li>\
`).join('')}</ul><div id="ledger-correction"></div>` : ''}
   ${getLedgers().length >= FLATMATE_MAX_LEDGERS ? '<p class="notice">This council has reached the limit of 10 private ledgers. Existing records remain\
 available above.</p>' : record ? '<button type="button" class="button secondary" id="ledger-new">Start another private ledger</button>' : ''}<div\
 id="ledger-error" role="alert"></div>`;
    const form = context.panel.querySelector('#ledger-details'),
      shares = context.panel.querySelector('#ledger-shares'),
      error = context.panel.querySelector('#ledger-error');
    for (const link of context.panel.querySelectorAll('a'))
      link.addEventListener('click', event => {if (!current(context)) event.preventDefault();});
    const departureForm = context.panel.querySelector('#ledger-departure');
    for (const eventName of ['input', 'change']) departureForm?.addEventListener(eventName, event => {
      if (event.target.name !== 'confirmed') departureForm.elements.confirmed.checked = false;
    });
    departureForm?.elements.householdCaseId.addEventListener('change', () => {
      const selected = getCases().find(item => item.id === departureForm.elements.householdCaseId.value)?.householdProgress;
      if (selected && !departureForm.elements.leaveDate.value) departureForm.elements.leaveDate.value = selected.changeDate;
    });
    departureForm?.addEventListener('submit', async event => {
      event.preventDefault();
      const departure = event.currentTarget;
      if (!current(context) || context.busy || !departure.reportValidity()) return;
      try {
        if (context.dirty || !departure.elements.confirmed.checked)
          throw new Error('Save any original agreement edits, then explicitly confirm both periods and all revised shares.');
        const input = Object.fromEntries(['alias', 'periodStart', 'leaveDate', 'periodEnd', 'householdCaseId']
          .map(key => [key, departure.elements[key].value]));
        for (const period of ['before', 'after']) input[`${period}Members`] = record.members.map(member => ({
          alias: member.alias, sharePence: ledgerParse(departure.elements[`${period}-${member.alias}`].value)
        }));
        const next = reviseFlatmateDeparture(record, input);
        if (!validFlatmateDepartureLink(record, next, getCases(), context.councilId))
          throw new Error('The linked household-change case must still match this date and council. Reopen the ledger to check it.');
        await save(context, next);
      } catch (exception) {
        if (current(context)) error.textContent = exception.message;
      }
    });
    function allocation() {
      try {
        const total = ledgerParse(form.elements.totalPence.value),
          sum = Array.from(shares.querySelectorAll('input')).reduce(
            (amount, input) => amount + ledgerParse(input.value),
            0
          );
        context.panel.querySelector('#ledger-allocation').textContent =
          sum === total
            ? 'Shares add up to the total. Confirm your private agreement before recording contributions.'
            : `Shares total ${ledgerMoney(sum)}; the agreement total is ${ledgerMoney(total)}. Adjust the shares before saving.`;
      } catch {
        context.panel.querySelector('#ledger-allocation').textContent =
          'Enter a total and every share, including £0 where agreed.';
      }
    }
    function drawShares(members) {
      shares.innerHTML = members
        .map(
          member =>
            `<label class="field">Flatmate ${escape(member.alias)} agreed share (£)<input name="share-${escape(member.alias)}"\
 data-alias="${escape(member.alias)}" inputmode="decimal" required value="${member.sharePence === null ? '' : escape(ledgerInput(member.sharePence))}"></label>`
        )
        .join('');
      allocation();
    }
    drawShares(value.members);
    function changed() {
      context.dirty = true;
      form.elements.agreementConfirmed.checked = false;
      allocation();
    }
    form.addEventListener('input', event => {
      if (
        event.target.name !== 'agreementConfirmed' &&
        event.target.name !== 'storageConsent'
      )
        changed();
    });
    form.addEventListener('change', event => {
      if (
        event.target.name !== 'agreementConfirmed' &&
        event.target.name !== 'storageConsent'
      )
        changed();
    });
    form.elements.memberCount.addEventListener('change', () => {
      const previous = Array.from(shares.querySelectorAll('input')).map(
        input => ({alias: input.dataset.alias, text: input.value})
      );
      const aliases = FLATMATE_ALIASES.slice(
        0,
        Number(form.elements.memberCount.value)
      );
      drawShares(aliases.map(alias => ({alias, sharePence: null})));
      for (const input of shares.querySelectorAll('input'))
        input.value =
          previous.find(item => item.alias === input.dataset.alias)?.text || '';
      changed();
    });
    context.panel
      .querySelector('#ledger-equal')
      .addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        try {
          const total = ledgerParse(form.elements.totalPence.value),
            inputs = Array.from(shares.querySelectorAll('input'));
          inputs.forEach((input, index) => {
            input.value = ledgerInput(
              Math.floor(total / inputs.length) +
                (index < total % inputs.length ? 1 : 0)
            );
          });
          changed();
          error.textContent = '';
        } catch (exception) {
          error.textContent = exception.message;
        }
      });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(context) || context.busy || !form.reportValidity()) return;
      try {
        if (!record && getLedgers().length >= FLATMATE_MAX_LEDGERS)
          throw new Error(
            'This council already has 10 private ledgers. Open an existing one; these entered details have not been saved.'
          );
        let next = record;
        if (!locked) {
          const input = {
            label: form.elements.label.value.trim(),
            taxYear: form.elements.taxYear.value.trim(),
            sourceKind: form.elements.sourceKind.value,
            sourceLabel: form.elements.sourceLabel.value.trim(),
            sourceDate: form.elements.sourceDate.value,
            totalPence: ledgerParse(form.elements.totalPence.value),
            members: Array.from(shares.querySelectorAll('input')).map(
              input => ({
                alias: input.dataset.alias,
                sharePence: ledgerParse(input.value)
              })
            )
          };
          next = record
            ? updateFlatmateLedger(record, input)
            : createFlatmateLedger({id: context.id, ...input});
          if (form.elements.agreementConfirmed.checked)
            next = confirmFlatmateAgreement(next);
          else next = {...next, agreementConfirmed: false};
        }
        await save(context, next);
      } catch (exception) {
        if (current(context)) error.textContent = exception.message;
      }
    });
    context.panel
      .querySelector('#ledger-contribution')
      ?.addEventListener('submit', async event => {
        event.preventDefault();
        const contribution = event.currentTarget;
        if (!current(context) || context.busy || !contribution.reportValidity())
          return;
        try {
          if (context.dirty || !form.elements.agreementConfirmed.checked)
            throw new Error(
              'Save and confirm your changed agreement before recording a contribution.'
            );
          await save(
            context,
            addFlatmateContribution(record, {
              id: crypto.randomUUID(),
              alias: contribution.elements.alias.value,
              date: contribution.elements.date.value,
              amountPence: ledgerParse(contribution.elements.amount.value)
            })
          );
        } catch (exception) {
          if (current(context)) error.textContent = exception.message;
        }
      });
    for (const button of context.panel.querySelectorAll(
      '[data-ledger-reverse]'
    ))
      button.addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        const entry = record.entries.find(
            item => item.id === button.dataset.ledgerReverse
          ),
          holder = context.panel.querySelector('#ledger-correction');
        holder.innerHTML = `<form id="ledger-correction-form" class="form-grid"><p class="full-width">Correct the entire\
 ${escape(ledgerMoney(entry.amountPence))} contribution for Flatmate ${escape(entry.alias)}, dated ${escape(entry.date)}. The original stays in history. This\
 correction does not refund money or change any council record.</p><label class="field">Correction date<input name="date" type="date"\
 min="${escape(entry.date)}" max="${today()}" value="${today()}" required></label><label class="checkbox-field"><input name="confirmed" type="checkbox"\
 required> I want to reverse this whole recorded contribution.</label><button class="button secondary">Save full correction</button></form>`;
        const correction = holder.querySelector('form');
        correction.addEventListener('submit', async event => {
          event.preventDefault();
          if (
            !current(context) ||
            context.busy ||
            !correction.reportValidity() ||
            !correction.elements.confirmed.checked
          )
            return;
          try {
            await save(
              context,
              reverseFlatmateContribution(record, {
                id: crypto.randomUUID(),
                entryId: entry.id,
                date: correction.elements.date.value
              })
            );
          } catch (exception) {
            if (current(context)) error.textContent = exception.message;
          }
        });
        correction.querySelector('input')?.focus();
      });
    context.panel
      .querySelector('#ledger-new')
      ?.addEventListener('click', () => {
        if (current(context) && !context.busy) open();
      });
    for (const button of context.panel.querySelectorAll('[data-ledger-open]'))
      button.addEventListener('click', () => {
        if (current(context) && !context.busy) open(button.dataset.ledgerOpen);
      });
  }
  return {open, clear};
}
