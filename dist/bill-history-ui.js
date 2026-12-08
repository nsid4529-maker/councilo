import {escapeHTML as escape, today} from './model.js';
import {
  BILL_KINDS,
  freshBillHistory,
  validBillHistory,
  appendBill,
  billComparison,
  billHistoryCanFinish,
  billHistoryCase
} from './bill-history-model.js';
export function initBillHistory({
  modal,
  billAutofill,
  council,
  getIdentityScope,
  getReading = () => null,
  hasStorageConsent = () => false,
  onSave,
  toast
}) {
  let active = null;
  const current = c =>
    active === c &&
    c.panel.isConnected &&
    c.councilId === council().id &&
    c.scope === getIdentityScope();
  const money = v =>
    v === null
      ? 'Not recorded'
      : new Intl.NumberFormat('en-GB', {
          style: 'currency',
          currency: 'GBP'
        }).format(v / 100);
  function clear() {
    active?.billBinding?.clear();
    active?.panel?.replaceChildren();
    active = null;
  }
  function open(existing = null) {
    const selected = council();
    if (!['newham', 'southwark'].includes(selected.id)) return false;
    const value = existing?.billHistory
      ? structuredClone(existing.billHistory)
      : freshBillHistory(selected.id);
    if (
      existing &&
      (!existing.billHistory ||
        !validBillHistory(value) ||
        value.councilId !== selected.id)
    ) {
      toast(
        'The original bill history cannot be read safely. Export it before creating another case.'
      );
      return false;
    }
    if (!existing) {
      const reading = getReading();
      if (reading?.council === selected.id) {
        value.accountReference = reading.accountReference;
        value.taxYear = reading.taxYear;
      }
    }
    clear();
    const c = {
      councilId: selected.id,
      scope: getIdentityScope(),
      existing: existing ? structuredClone(existing) : null,
      value,
      id: existing?.id || crypto.randomUUID(),
      busy: false
    };
    active = c;
    modal('Compare council bills', '<div id="bill-history-panel"></div>');
    c.panel = document.querySelector('#bill-history-panel');
    render(c);
    return true;
  }
  function render(c) {
    c.billBinding?.clear();
    c.billBinding = null;
    if (!current(c)) return;
    const h = c.value,
      comparison = billComparison(h);
    c.panel.innerHTML = `<p>Keep a council-issued provisional bill and later final or revised bills for the same account and tax year. This is a record of\
 printed bill totals, not a current account balance. Do not enter an app estimate as a council bill.</p>
  ${comparison ? `<section class="notice"><h3>Latest bill recorded</h3><p>${escape(BILL_KINDS[comparison.latest.kind])} ·\
 ${escape(comparison.latest.issueDate)} · ${escape(money(comparison.latest.amountPence))}</p>${comparison.earlier ? `<p>Compared with the bill dated\
 ${escape(comparison.earlier.issueDate)}: ${comparison.changePence === null ? 'one or both printed totals are unknown.' : `printed total changed by\
 ${escape(money(comparison.changePence))}.`}</p>` : '<p>No earlier bill was selected for comparison. A replacement relationship has not been assumed.</p>'}<p>\
These totals are never added together. Check the live council account for what remains to pay; payments, credits and other years are not reconciled here.</p>\
</section>` : ''}
  <details ${h.entries.length ? 'open' : ''}><summary>Recorded bills (${escape(h.entries.length)})</summary><ul>${h.entries.map(e => `<li>\
${escape(BILL_KINDS[e.kind])} · ${escape(e.issueDate)} · ${escape(money(e.amountPence))} · Band ${escape(e.band || 'not recorded')} ·\
 ${escape(e.reference)}</li>`).join('')}</ul><p>Saved bills cannot be overwritten. Add the corrected or replacement council bill to preserve the history.</p>\
</details>
  ${billAutofill ? '<div id="history-bill-fields"></div>' : ''}<form id="bill-history-form" class="form-grid"><label class="field">Council account\
 reference<input name="accountReference" maxlength="30" value="${escape(h.accountReference)}" ${h.entries.length ? 'readonly' : ''} required></label><label\
 class="field">Tax year<input name="taxYear" maxlength="9" placeholder="2026/2027" value="${escape(h.taxYear)}" ${h.entries.length ? 'readonly' : ''} required>\
</label>
  <label class="field">Type printed on the council bill<select name="kind" required><option value="">Choose the type printed on this bill</option>\
${Object.entries(
    BILL_KINDS
  )
    .map(
      ([key, label]) =>
        `<option value="${escape(key)}" ${key === 'provisional' ? 'selected' : ''}>${escape(label)}</option>`
    )
    .join(
      ''
    )}</select></label><label class="field">Bill issue date<input name="issueDate" type="date" max="${today()}"></label><label class="field">Printed bill total\
 (£; blank if unknown)<input name="amount" inputmode="decimal" maxlength="20"></label><label class="field">Bill or redacted-document reference<input\
 name="reference" maxlength="80"></label>
  <label class="field">Band shown (optional)<select name="band"><option value="">Not shown</option>${'ABCDEFGH'
    .split('')
    .map(v => `<option>${escape(v)}</option>`)
    .join(
      ''
    )}</select></label><label class="field">Earlier bill to compare (optional)<select name="replacesId"><option value="">No confirmed comparison</option>\
${h.entries.map(e => `<option value="${escape(e.id)}">${escape(e.issueDate + ' · ' + e.reference)}</option>`).join('')}</select></label>
  <label class="field">My next check date (optional)<input name="checkDate" type="date" value="${escape(c.existing?.checkDate || '')}"></label><label\
 class="checkbox-field full-width"><input name="reviewed" type="checkbox"> I checked the recorded council bill and my changes. Any new bill is council-issued,\
 not an estimate or a payment receipt.</label><label class="checkbox-field full-width"><input name="storageConsent" type="checkbox"\
 ${hasStorageConsent() ? 'checked disabled' : ''}> ${hasStorageConsent() ? 'Save in my encrypted workspace using existing permission.' : 'Save in my encrypted\
 workspace (optional); otherwise keep this tab only.'}</label><p class="form-hint full-width">Nothing is sent to the council. A check date does not enable\
 reminders. Keep bank details and unredacted personal documents out of these fields.</p><div id="bill-history-error" role="alert" class="full-width"></div>\
<button class="button primary" name="action" value="add" ${h.entries.length >= 12 ? 'disabled' : ''}>Save this bill and comparison</button>\
${h.entries.length ? '<button class="button secondary" name="action" value="check" formnovalidate>Save my check date only</button>\
' : ''}${h.entries.length && h.entries.at(-1).kind !== 'provisional' ? '<button class="button secondary" name="action" value="finish" formnovalidate>Mark this\
 comparison reviewed</button>' : ''}</form>`;
    const form = c.panel.querySelector('#bill-history-form'),
      error = c.panel.querySelector('#bill-history-error');
    if (billAutofill) {
      const targets = [
          {
            field: 'accountReference',
            label: 'Council tax account reference',
            source: 'accountReference',
            maxLength: 30
          },
          {
            field: 'taxYear',
            label: 'Tax year',
            source: 'taxYear',
            maxLength: 9
          },
          {
            field: 'issueDate',
            label: 'Printed bill issue date',
            source: 'noticeDate',
            maxLength: 10
          },
          {
            field: 'amount',
            label: 'Printed bill total (\u00a3; not balance owed)',
            source: 'printedAmount',
            maxLength: 20
          }
        ].filter(
          target =>
            !h.entries.length ||
            !['accountReference', 'taxYear'].includes(target.field)
        ),
        live = () =>
          current(c) &&
          !c.busy &&
          c.panel.querySelector('#bill-history-form') === form;
      c.billBinding = billAutofill.bind({
        host: c.panel.querySelector('#history-bill-fields'),
        councilId: c.councilId,
        label:
          'Copy a printed bill total, not the amount outstanding. Choose the bill type and any earlier bill for comparison yourself.',
        targets,
        validateSource: record =>
          !h.entries.length ||
          (record.metadata.accountReference === h.accountReference &&
            record.metadata.taxYear === h.taxYear) ||
          'This history belongs to a different account or tax year. Open a separate bill history.',
        isCurrent: live,
        read: () => ({
          ...Object.fromEntries(
            targets.map(target => [
              target.field,
              form.elements[target.field].value
            ])
          ),
          __form: JSON.stringify(
            Array.from(form.querySelectorAll('input,select,textarea')).map(
              node => [node.name, node.value, !!node.checked]
            )
          )
        }),
        apply: updates => {
          if (
            !live() ||
            !updates ||
            Object.entries(updates).some(
              ([key, value]) =>
                !targets.some(
                  target =>
                    target.field === key &&
                    typeof value === 'string' &&
                    value.length <= target.maxLength
                )
            )
          )
            return false;
          for (const [key, value] of Object.entries(updates))
            form.elements[key].value = value;
          form.elements.reviewed.checked = false;
          form.elements.kind.value = '';
          for (const key of Object.keys(updates))
            form.elements[key].dispatchEvent?.(
              new Event('input', {bubbles: true})
            );
          return true;
        }
      });
    }
    form.addEventListener('input', e => {
      if (e.target.name !== 'reviewed' && e.target.name !== 'storageConsent')
        form.elements.reviewed.checked = false;
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(c) || c.busy) return;
      try {
        if (!form.elements.reviewed.checked)
          throw new Error(
            'Check the council bill and comparison before saving.'
          );
        const action = event.submitter?.value || 'add',
          finish = action === 'finish';
        if (!['add', 'check', 'finish'].includes(action)) return;
        let value = structuredClone(h);
        if (action !== 'add') {
          if (!h.entries.length) throw new Error('Save a council bill first.');
          const dirty =
            ['issueDate', 'amount', 'reference', 'band', 'replacesId'].some(
              key => form.elements[key].value.trim()
            ) ||
            form.elements.kind.value !== 'provisional' ||
            form.elements.accountReference.value !== h.accountReference ||
            form.elements.taxYear.value !== h.taxYear;
          if (dirty)
            throw new Error(
              'New bill details are still unsaved. Save that bill, or clear those fields before updating only the existing review.'
            );
        }
        if (finish) {
          value.reviewedThrough = value.entries.at(-1)?.id || '';
          if (!billHistoryCanFinish(value))
            throw new Error(
              'A provisional bill alone cannot finish this review.'
            );
        } else if (action === 'add') {
          if (!form.elements.kind.value)
            throw new Error(
              'Choose the type printed on this council bill; copying a bill does not decide whether it is provisional, revised or final.'
            );
          if (!form.reportValidity()) return;
          value.accountReference = form.elements.accountReference.value.trim();
          value.taxYear = form.elements.taxYear.value.trim();
          const raw = form.elements.amount.value.trim();
          if (raw && !/^-?\d{1,8}(?:\.\d{1,2})?$/.test(raw))
            throw new Error(
              'Enter pounds and up to two decimal places, or leave the total blank.'
            );
          const issueDate = form.elements.issueDate.value;
          if (!issueDate || issueDate > today())
            throw new Error(
              'Use the actual issue date on the bill, no later than today.'
            );
          value = appendBill(value, {
            id: crypto.randomUUID(),
            kind: form.elements.kind.value,
            issueDate,
            amountPence: raw ? Math.round(Number(raw) * 100) : null,
            reference: form.elements.reference.value.trim(),
            band: form.elements.band.value,
            replacesId: form.elements.replacesId.value
          });
        }
        const next = billHistoryCase(value, c.existing, c.id, {
            checkDate: form.elements.checkDate.value,
            finish
          }),
          metadata = {
            councilId: c.councilId,
            identityScope: c.scope,
            originalCase: c.existing ? structuredClone(c.existing) : null,
            storageConsent:
              hasStorageConsent() || form.elements.storageConsent.checked,
            finish
          };
        c.busy = true;
        form
          .querySelectorAll('button,input,select')
          .forEach(n => (n.disabled = true));
        const saved = await onSave(next, metadata);
        if (!current(c)) return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your entries are still here; retry after checking the connection.'
          );
        c.value = value;
        c.existing = structuredClone(next);
        render(c);
        toast(
          metadata.storageConsent
            ? 'Bill history saved securely. No account balance was changed.'
            : 'Bill history kept in this tab only.'
        );
      } catch (failure) {
        if (current(c)) error.textContent = failure.message;
      } finally {
        c.busy = false;
        if (current(c))
          form
            .querySelectorAll('button,input,select')
            .forEach(
              n =>
                (n.disabled =
                  (n.name === 'storageConsent' && hasStorageConsent()) ||
                  (n.value === 'add' && c.value.entries.length >= 12))
            );
      }
    });
  }
  return {open, clear};
}
