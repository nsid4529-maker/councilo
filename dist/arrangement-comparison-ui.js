import {escapeHTML as escape} from './model.js';
import {
  freshArrangementComparison,
  arrangementToday,
  arrangementParseMoney,
  arrangementMoney,
  arrangementSources,
  arrangementPaymentSuggestion,
  arrangementComparisonSourcesMatch,
  arrangementComparisonDraft,
  arrangementComparisonCase
} from './arrangement-comparison.js';

export function initArrangementComparison({
  modal,
  council,
  getCurrentCase,
  getPayments,
  getIdentityScope,
  getSessionEpoch,
  hasStorageConsent,
  onSave,
  toast = () => {}
}) {
  let active = null;
  const current = c =>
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
  function open(item) {
    clear();
    const selected = council();
    if (
      !item ||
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
      payments: structuredClone(getPayments()),
      value: freshArrangementComparison(selected.id),
      busy: false,
      prepared: null
    };
    c.sources = arrangementSources(item, c.payments, selected.id);
    c.value.obligations.push({
      id: crypto.randomUUID(),
      dueDate: '',
      amountPence: null
    });
    active = c;
    modal(
      'Check an arrangement against your payments',
      '<div id="arrangement-panel"></div>'
    );
    c.panel = document.querySelector('#arrangement-panel');
    if (!c.panel) {
      active = null;
      return false;
    }
    c.panel.innerHTML = `<p>${escape(selected.name)} · ${escape(item.title)}</p>
      <p>Compare one account and tax year at a time. Copy the arrangement’s actual instalments; do not use an offered plan as an agreed arrangement.</p>
      <p>Your matching is a request for the council to check. It does not prove compliance, stop recovery or change your recorded payments.</p>
      <form id="arrangement-form"><div class="form-grid">
      <label class="field">Council tax account reference<input name="accountReference" maxlength="30" required></label>
      <label class="field">Tax year<input name="taxYear" placeholder="2026/27" maxlength="9" required></label>
      <label class="field full-width">Arrangement reference or your source label<input name="arrangementReference" maxlength="80" required></label>
      <label class="field">Recorded written arrangements<select name="arrangementSource"><option value="">Enter my own source</option></select></label>
      <button type="button" id="arrangement-use-source" class="button secondary">Use selected arrangement as a starting point</button></div>
      <p>Check the terms against the actual letter. A recorded arrangement may have changed; no ongoing agreement or hold is assumed.</p>
      <div id="arrangement-obligations"></div><button type="button" id="arrangement-add-due" class="button secondary">Add an instalment</button>
      <h3>Payments I record making</h3>
      <p>Keep each payment once. Split its amount between instalments if needed; leave money unmatched when allocation is unknown.
      The payment date is when you actually paid, not the bill’s due date. Leave unknown amounts or dates blank.</p>
      <label class="field">Previously marked paid<select name="paymentSource"><option value="">Choose a recorded payment</option></select></label>
      <div class="button-row"><button type="button" id="arrangement-use-payment" class="button secondary">Copy selected payment for review</button>
      <button type="button" id="arrangement-add-payment" class="button secondary">Enter a payment myself</button></div>
      <div id="arrangement-payments"></div>
      <label class="checkbox-field"><input name="matchingReviewed" type="checkbox">I checked the arrangement, account/year, actual payments and my matching.
      Each payment appears once. Unknowns stay unknown; these are not confirmed council allocations.</label>
      <button type="button" id="arrangement-build" class="button">Review the comparison and query</button>
      <section id="arrangement-review" hidden><h3>Prepared comparison — not sent</h3><pre id="arrangement-result"></pre>
      <label class="field">Your query draft<textarea name="draft" rows="10" maxlength="2000"></textarea></label>
      <label class="checkbox-field"><input name="replaceDraft" type="checkbox">Replace my edited query if I rebuild the comparison.</label>
      <label class="checkbox-field"><input name="draftReviewed" type="checkbox">I reviewed this comparison and query.</label>
      <label class="checkbox-field"><input name="storageConsent" type="checkbox">Save this preparation in my encrypted workspace.</label>
      <p>Without saving permission it can stay in this tab. Closing loses this preparation; existing case records remain.</p>
      <div class="button-row"><button type="submit" class="button">Keep this preparation in my case</button>
      <button type="button" id="arrangement-copy" class="button secondary">Copy reviewed query</button></div></section>
      <p id="arrangement-status" role="status"></p></form>`;
    c.form = c.panel.querySelector('#arrangement-form');
    c.status = c.panel.querySelector('#arrangement-status');
    c.form.elements.storageConsent.checked = c.expectedStorageConsent;
    for (const e of c.sources.arrangements)
      option(
        c.form.elements.arrangementSource,
        e.id,
        `${e.date} · ${e.reference || 'No reference'} · ${arrangementMoney(e.amountPence)} ${e.frequency}`
      );
    for (const p of c.sources.payments)
      option(
        c.form.elements.paymentSource,
        p.id,
        `${p.year} · recorded instalment £${p.amount.toFixed(2)} · due ${p.date} (not payment date)`
      );
    c.form.addEventListener('input', event => {
      if (!current(c)) return;
      if (event.target.name === 'draft')
        c.form.elements.draftReviewed.checked = false;
      else if (
        ![
          'draftReviewed',
          'storageConsent',
          'matchingReviewed',
          'replaceDraft'
        ].includes(event.target.name)
      )
        invalidate(c);
    });
    const bind = (selector, fn) =>
      c.panel.querySelector(selector).addEventListener('click', () => {
        if (!current(c) || c.busy) return;
        try {
          assertSources(c);
          fn();
        } catch (error) {
          c.status.textContent = error.message;
        }
      });
    bind('#arrangement-add-due', () => {
      c.value = read(c);
      if (c.value.obligations.length >= 6)
        throw new Error('Compare up to six instalments at a time.');
      c.value.obligations.push({
        id: crypto.randomUUID(),
        dueDate: '',
        amountPence: null
      });
      redraw(c);
    });
    bind('#arrangement-add-payment', () => {
      c.value = read(c);
      if (c.value.payments.length >= 12)
        throw new Error('Compare up to twelve payments at a time.');
      c.value.payments.push({
        id: crypto.randomUUID(),
        sourceId: '',
        date: '',
        amountPence: null,
        reference: '',
        proofReference: '',
        allocations: []
      });
      redraw(c);
    });
    bind('#arrangement-use-source', () => {
      const source = c.sources.arrangements.find(
        e => e.id === c.form.elements.arrangementSource.value
      );
      if (!source)
        throw new Error('Choose a recorded written arrangement first.');
      c.value = read(c);
      if (
        c.value.accountReference ||
        c.value.arrangementReference ||
        c.value.obligations.some(o => o.dueDate || o.amountPence !== null)
      )
        throw new Error(
          'Your entered arrangement is kept. Clear its source fields and instalment values before copying another.'
        );
      c.value.accountReference = source.accountReference;
      c.value.arrangementReference =
        source.reference || `Recorded agreement ${source.date}`;
      c.value.obligations[0] = {
        ...c.value.obligations[0],
        dueDate: source.startDate,
        amountPence: source.amountPence
      };
      c.form.elements.accountReference.value = c.value.accountReference;
      c.form.elements.arrangementReference.value = c.value.arrangementReference;
      redraw(c);
    });
    bind('#arrangement-use-payment', () => {
      c.value = read(c);
      if (c.value.payments.length >= 12)
        throw new Error('Compare up to twelve payments at a time.');
      const source = c.sources.payments.find(
        p => p.id === c.form.elements.paymentSource.value
      );
      if (!c.value.accountReference.trim())
        throw new Error(
          'Enter and check the account reference before copying a payment.'
        );
      if (c.value.payments.some(p => p.sourceId === source?.id))
        throw new Error('That payment is already in this comparison.');
      c.value.payments.push(arrangementPaymentSuggestion(source, c.value));
      redraw(c);
    });
    bind('#arrangement-build', () => {
      assertSources(c);
      if (!c.form.elements.matchingReviewed.checked)
        throw new Error('Review the arrangement, payments and matching first.');
      if (
        c.prepared &&
        c.form.elements.draft.value !== c.prepared.draft &&
        !c.form.elements.replaceDraft.checked
      )
        throw new Error(
          'Your edited query is kept. Confirm replacement before rebuilding, or copy its text yourself.'
        );
      const value = read(c);
      if (!arrangementComparisonSourcesMatch(value, c.payments, c.councilId))
        throw new Error(
          'A copied payment changed. Remove it and use a fresh record or explicit manual entry.'
        );
      const preparedOn = arrangementToday();
      const draft = arrangementComparisonDraft(value, preparedOn);
      c.prepared = {
        preparedOn,
        value: structuredClone(value),
        signature: JSON.stringify(value),
        draft
      };
      c.panel.querySelector('#arrangement-result').textContent = draft;
      c.form.elements.draft.value = draft;
      c.form.elements.draftReviewed.checked = false;
      c.form.elements.replaceDraft.checked = false;
      c.panel.querySelector('#arrangement-review').hidden = false;
      c.status.textContent =
        'Review this preparation. Nothing has been sent or changed on your council account.';
    });
    c.panel
      .querySelector('#arrangement-copy')
      .addEventListener('click', async () => {
        if (!current(c) || c.busy) return;
        try {
          reviewed(c);
          const draft = c.form.elements.draft.value;
          await navigator.clipboard.writeText(draft);
          if (current(c) && c.form.elements.draft.value === draft)
            c.status.textContent = 'Query copied. Nothing has been sent.';
        } catch (error) {
          if (current(c))
            c.status.textContent =
              error.message ||
              'Copy did not finish. Select and copy the draft yourself.';
        }
      });
    c.form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(c) || c.busy) return;
      let controls;
      try {
        const value = reviewed(c),
          draft = c.form.elements.draft.value,
          consent = c.form.elements.storageConsent.checked;
        if (hasStorageConsent() && !consent)
          throw new Error(
            'This workspace already saves securely. Confirm saving or keep the query unsaved here.'
          );
        const expectedCase = arrangementComparisonCase(c.item, value, draft, c.prepared.preparedOn);
        c.busy = true;
        controls = [...c.form.elements];
        controls.forEach(node => (node.disabled = true));
        const saved = await onSave(value, draft, {
          councilId: c.councilId,
          identityScope: c.scope,
          sessionEpoch: c.epoch,
          originalCase: structuredClone(c.item),
          originalPayments: structuredClone(c.payments),
          preparedOn: c.prepared.preparedOn,
          expectedStorageConsent: c.expectedStorageConsent,
          storageConsent: consent
        });
        if (!current(c)) return;
        if (!saved)
          throw new Error(
            'Not saved. Your comparison is still here; reopen the case if it changed.'
          );
        if (
          hasStorageConsent() !== consent ||
          JSON.stringify(saved) !== JSON.stringify(expectedCase) ||
          JSON.stringify(getCurrentCase(c.item.id)) !==
            JSON.stringify(expectedCase)
        )
          throw new Error(
            'The saved result could not be confirmed. Your comparison is kept; reopen the case before retrying.'
          );
        c.expectedStorageConsent = consent;
        c.item = structuredClone(saved);
        c.signature = JSON.stringify(saved);
        c.status.textContent = consent
          ? 'Preparation saved, not sent. Council dates, payments and recovery status are unchanged.'
          : 'Preparation kept in this tab, not sent. It will be lost on reload.';
        toast('Comparison prepared — nothing sent');
      } catch (error) {
        if (current(c)) c.status.textContent = error.message;
      } finally {
        if (current(c)) {
          c.busy = false;
          controls?.forEach(node => (node.disabled = false));
        }
      }
    });
    redraw(c);
    return true;
  }
  function option(select, value, label) {
    const node = document.createElement('option');
    node.value = value;
    node.textContent = label;
    select.append(node);
  }
  function field(host, label, name, value, type = 'text', max = 120) {
    const wrapper = document.createElement('label'),
      input = document.createElement('input');
    wrapper.className = 'field';
    wrapper.textContent = label;
    input.name = name;
    input.value = value;
    input.type = type;
    input.maxLength = max;
    if (type === 'text' && name.includes('amount')) input.inputMode = 'decimal';
    wrapper.append(input);
    host.append(wrapper);
  }
  function invalidate(c) {
    c.form.elements.matchingReviewed.checked = false;
    c.form.elements.draftReviewed.checked = false;
    if (c.prepared)
      c.status.textContent =
        'Answers changed. Rebuild and review before copying or saving; your edited query is kept below.';
  }
  function redraw(c) {
    invalidate(c);
    const obligations = c.panel.querySelector('#arrangement-obligations'),
      payments = c.panel.querySelector('#arrangement-payments');
    obligations.replaceChildren();
    payments.replaceChildren();
    c.value.obligations.forEach((o, i) => {
      const row = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = `Instalment ${i + 1}`;
      row.append(legend);
      field(
        row,
        'Actual due date (blank if unknown)',
        `due-${i}`,
        o.dueDate,
        'date'
      );
      field(
        row,
        'Expected amount (£, blank if unknown)',
        `due-amount-${i}`,
        o.amountPence === null ? '' : (o.amountPence / 100).toFixed(2)
      );
      removeButton(c, row, 'Remove this instalment', () => {
        if (c.value.obligations.length <= 1)
          throw new Error(
            'Keep at least one instalment, with blanks for unknowns.'
          );
        c.value.obligations = c.value.obligations.filter(
          value => value.id !== o.id
        );
        c.value.payments.forEach(p => {
          p.allocations = p.allocations.filter(a => a.obligationId !== o.id);
        });
      });
      obligations.append(row);
    });
    c.value.payments.forEach((p, i) => {
      const row = document.createElement('fieldset'),
        legend = document.createElement('legend');
      legend.textContent = `Payment ${i + 1}`;
      row.append(legend);
      field(
        row,
        'Actual payment date (blank if unknown)',
        `paid-${i}`,
        p.date,
        'date'
      );
      field(
        row,
        'Actual amount paid (£, blank if unknown)',
        `paid-amount-${i}`,
        p.amountPence === null ? '' : (p.amountPence / 100).toFixed(2)
      );
      if (p.sourceId) c.form.elements[`paid-amount-${i}`].readOnly = true;
      field(
        row,
        'Payment reference (no bank/card details)',
        `ref-${i}`,
        p.reference,
        'text',
        80
      );
      field(
        row,
        'Proof reference / where to find it',
        `proof-${i}`,
        p.proofReference
      );
      c.value.obligations.forEach((o, j) =>
        field(
          row,
          `Amount you match to instalment ${j + 1} (£)`,
          `allocate-${i}-${j}`,
          p.allocations.find(a => a.obligationId === o.id)?.amountPence
            ? (
                p.allocations.find(a => a.obligationId === o.id).amountPence /
                100
              ).toFixed(2)
            : ''
        )
      );
      removeButton(c, row, 'Remove this payment', () => {
        c.value.payments = c.value.payments.filter(value => value.id !== p.id);
      });
      if (p.sourceId) {
        c.form.elements[`proof-${i}`].readOnly = true;
        const hint = document.createElement('p');
        hint.textContent =
          'Copied amount and archive reference stay tied to that record. Use a manual entry if inaccurate; archive availability is not rechecked.';
        row.append(hint);
      }
      payments.append(row);
    });
  }
  function removeButton(c, row, label, remove) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button secondary';
    button.textContent = label;
    button.addEventListener('click', () => {
      if (!current(c) || c.busy) return;
      try {
        c.value = read(c);
        remove();
        redraw(c);
      } catch (error) {
        c.status.textContent = error.message;
      }
    });
    row.append(button);
  }
  function read(c) {
    const get = name => c.form.elements[name].value;
    return {
      ...c.value,
      accountReference: get('accountReference').trim(),
      taxYear: get('taxYear').trim(),
      arrangementReference: get('arrangementReference').trim(),
      obligations: c.value.obligations.map((o, i) => ({
        ...o,
        dueDate: get(`due-${i}`),
        amountPence: arrangementParseMoney(get(`due-amount-${i}`))
      })),
      payments: c.value.payments.map((p, i) => ({
        ...p,
        date: get(`paid-${i}`),
        amountPence: arrangementParseMoney(get(`paid-amount-${i}`)),
        reference: get(`ref-${i}`).trim(),
        proofReference: get(`proof-${i}`).trim(),
        allocations: c.value.obligations.flatMap((o, j) => {
          const amount = arrangementParseMoney(get(`allocate-${i}-${j}`));
          return amount === null || amount === 0
            ? []
            : [{obligationId: o.id, amountPence: amount}];
        })
      }))
    };
  }
  function assertSources(c) {
    if (
      !current(c) ||
      hasStorageConsent() !== c.expectedStorageConsent ||
      JSON.stringify(getCurrentCase(c.item.id)) !== c.signature ||
      JSON.stringify(getPayments()) !== JSON.stringify(c.payments)
    )
      throw new Error(
        'This case, council, saving choice or payment record changed. Reopen the comparison; no preparation was saved.'
      );
  }
  function reviewed(c) {
    assertSources(c);
    const value = read(c);
    if (
      !arrangementComparisonSourcesMatch(value, c.payments, c.councilId) ||
      !c.prepared ||
      JSON.stringify(value) !== c.prepared.signature ||
      !c.form.elements.matchingReviewed.checked ||
      !c.form.elements.draftReviewed.checked
    )
      throw new Error(
        'Review the current comparison and query before copying or saving.'
      );
    return value;
  }
  return {open, clear};
}
