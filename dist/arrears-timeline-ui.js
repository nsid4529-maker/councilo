import {escapeHTML as escape, today} from './model.js';
import {
  ARREARS_KINDS,
  freshArrearsTimeline,
  validArrearsTimeline,
  appendArrearsEntry,
  parseArrearsMoney,
  arrearsMoney,
  arrearsTimelineGroups,
  arrearsStatementDraft,
  arrearsTimelineCase
} from './arrears-timeline.js';
const arDocumentId = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    value
  );
export function initArrearsTimeline({
  modal,
  toast,
  council,
  getIdentityScope = () => null,
  hasStorageConsent = () => false,
  getDocuments,
  onSave
}) {
  let active = null;
  const current = c =>
    active === c &&
    c.panel?.isConnected &&
    getIdentityScope() === c.identityScope &&
    council().id === c.councilId;
  function clear() {
    const prior = active;
    active = null;
    prior?.panel?.replaceChildren();
  }
  function open(existing = null) {
    const selected = council(),
      record = existing?.arrearsTimeline || freshArrearsTimeline(selected.id);
    clear();
    if (
      (existing?.type && existing.type !== 'arrears-timeline') ||
      !validArrearsTimeline(record) ||
      record.councilId !== selected.id
    ) {
      modal(
        'Keep the original account timeline',
        '<p>This history cannot be safely opened for this council. Keep or export the original case before creating another.</p>'
      );
      return false;
    }
    const c = {
      councilId: selected.id,
      identityScope: getIdentityScope(),
      selected,
      originalCase: existing ? structuredClone(existing) : null,
      id: existing?.id || crypto.randomUUID(),
      record: structuredClone(record),
      draft:
        existing?.issue?.draft || arrearsStatementDraft(record, selected.name),
      busy: false,
      documents: []
    };
    active = c;
    modal(
      'Understand arrears across tax years',
      '<div id="arrears-timeline-panel"></div>'
    );
    c.panel = document.querySelector('#arrears-timeline-panel');
    render(c);
    return true;
  }
  function render(c) {
    if (!current(c)) return;
    c.documents = [];
    const record = c.record;
    const groups = arrearsTimelineGroups(record),
      originals = record.entries.filter(e => !e.correctsId);
    c.panel.innerHTML = `<p>One council account per timeline. Keep demands, your payment notes, council receipts and dated outstanding balances separate.\
 Different years and snapshots are never added together, and a payment is never deducted or allocated automatically.</p><p class="notice warning">A historical\
 balance is not today’s balance. A request for a statement does not pause recovery or change a notice deadline. Keep the original source and record uncertain\
 details as unknown.</p>${c.originalCase?.deadline || c.originalCase?.hearingDate ? `<p class="notice danger">Notice deadline:\
 ${escape(c.originalCase.deadline || 'not recorded')}. Hearing: ${escape(c.originalCase.hearingDate || 'not recorded')}. Both stay unchanged.</p>` : ''}
   ${groups.length ? groups.map(g => `<section><h3>${escape(g.taxYear)}</h3><div class="table-wrap"><table><thead><tr><th>Source / payment date</th><th>What\
 this records</th><th>Copied amount</th><th>Reference and context</th></tr></thead><tbody>${g.entries.map(e => `<tr><td>${escape(e.date)}</td><td>\
${escape(ARREARS_KINDS[e.kind])}${e.isSuperseded ? '<strong> · Superseded by a resident correction; kept in history</strong>' : e.correctsId ? '<strong> ·\
 Resident correction</strong>' : ''}</td><td>${escape(arrearsMoney(e.amountPence))}${e.kind === 'balance' && e.amountPence < 0 ? ' (credit stated on that\
 source)' : ''}</td><td>${escape(e.reference || 'Reference not recorded')}<p>${escape(e.note)}</p>${e.documentId ? `<p>Archive reference:\
 ${escape(e.documentId)}. Availability has not been checked in this view; this link alone does not verify payment.</p>` : ''}</td></tr>`).join('')}</tbody>\
</table></div></section>`).join('') : '<p>No timeline entries yet. Save a statement request now, or add a checked source below.</p>'}
   <form id="arrears-timeline-form" class="form-grid"><label class="field">Council tax account reference<input name="accountReference" maxlength="30"\
 value="${escape(record.accountReference)}" ${record.entries.length ? 'readonly' : ''}></label><label class="field">Personal date to check for a statement\
 (optional)<input name="checkDate" type="date" value="${escape(record.checkDate)}"></label>
   <details class="full-width"><summary>Add a dated record or correct an earlier entry (${escape(record.entries.length)}/40)</summary><p>A receipt may cover an\
 unknown year. Leave its year blank if the source does not state allocation. Do not assume a receipt cleared the nearest instalment.</p><label\
 class="checkbox-field"><input name="addEntry" type="checkbox">Include a new checked entry with this save</label><div class="form-grid"><label class="field">\
Entry kind<select name="kind">${Object.entries(
     ARREARS_KINDS
   )
     .map(([key, label]) => `<option value="${escape(key)}">${escape(label)}</option>`)
     .join(
       ''
     )}</select></label><label class="field">Tax year (YYYY/YYYY; blank only for unallocated payment/receipt)<input name="taxYear" maxlength="9"></label><label\
 class="field">Actual date on the source or payment record<input name="entryDate" type="date" max="${today()}"></label><label class="field">Copied amount (£;\
 blank means unknown)<input name="amount" inputmode="decimal" maxlength="20"><span class="form-hint">Only a stated balance may be negative. Never enter a\
 computed balance here.</span></label><label class="field">Source or transaction reference (optional)<input name="reference" maxlength="80"></label><label\
 class="field">Short source / uncertainty note<input name="note" maxlength="240"></label><label class="field">Correct an earlier original entry\
 (optional)<select name="correctsId"><option value="">New independent record</option>${originals.map(e => `<option value="${escape(e.id)}">\
${escape(e.taxYear || 'Unknown year')} · ${escape(e.date)} · ${escape(ARREARS_KINDS[e.kind])} · ${escape(arrearsMoney(e.amountPence))}</option>\
`).join('')}</select><span class="form-hint">Choose the same entry kind and explain the correction. The original stays visible.</span></label></div><h4>\
Optional reviewed receipt link</h4><p>First save this case, then attach a redacted receipt to it through Letters and bills. Only reviewed confirmation/other\
 documents from this council case are offered. This does not verify their content or payment allocation.</p><button type="button" id="arrears-load-documents"\
 class="button secondary">Check this case’s receipt copies</button><label class="field">Reviewed receipt for this entry<select name="documentId"><option\
 value="">No receipt link</option></select></label><p id="arrears-document-status" role="status"></p><label class="checkbox-field"><input\
 name="documentReviewed" type="checkbox">I reviewed the actual redacted receipt and checked it belongs to this account and this entry. Blank archive\
 account/year fields are unknown.</label></details>
   <button type="button" id="arrears-prepare-request" class="button secondary full-width">Replace draft with a year-by-year statement request</button><p\
 class="form-hint full-width">This replaces the draft below. Keep any custom wording you want before using it.</p><label class="field full-width">Editable\
 statement request<textarea name="draft" maxlength="4000" rows="12">${escape(c.draft)}</textarea></label><label class="checkbox-field full-width"><input\
 name="reviewed" type="checkbox">I checked these entries, uncertainties and the request. No payment allocation or current debt is inferred.</label>\
${c.originalCase?.status === 'Done' ? '<label class="checkbox-field full-width"><input name="reopen" type="checkbox">Reopen this completed case for the new\
 record or follow-up</label>' : ''}<label class="checkbox-field full-width"><input name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked\
 disabled' : ''}>Save this case encrypted in my signed-in workspace; otherwise keep it in this tab only.</label><div id="arrears-timeline-error" role="alert"\
 class="full-width"></div><button type="submit" class="button primary">Save my reviewed timeline and request</button></form><p>Next: send the request yourself\
 through the council’s contact route, then record its dated response in this case. No evidence is attached automatically.</p><a class="button secondary"\
 href="${escape(c.selected.contact)}" target="_blank" rel="noopener noreferrer">Open council contact route</a>`;
    const form = c.panel.querySelector('#arrears-timeline-form'),
      f = form.elements,
      error = c.panel.querySelector('#arrears-timeline-error'),
      sourceStatus = c.panel.querySelector('#arrears-document-status');
    const base = () => ({
      ...structuredClone(c.record),
      accountReference: f.accountReference.value.trim(),
      checkDate: f.checkDate.value
    });
    const entry = () => ({
      id: crypto.randomUUID(),
      kind: f.kind.value,
      taxYear: f.taxYear.value.trim(),
      date: f.entryDate.value,
      amountPence: parseArrearsMoney(f.amount.value, f.kind.value),
      reference: f.reference.value.trim(),
      note: f.note.value.trim(),
      documentId: f.documentId.value,
      correctsId: f.correctsId.value
    });
    const fingerprint = () =>
      JSON.stringify(
        Array.from(form.querySelectorAll('input,select,textarea')).map(n => [
          n.name,
          n.value,
          !!n.checked
        ])
      );
    const eligible = (doc, account, year) =>
      doc?.status === 'ready' &&
      doc.council === c.councilId &&
      doc.caseId === c.id &&
      doc.redactionConfirmed === true &&
      arDocumentId(doc.id) &&
      typeof doc.reviewedAt === 'string' &&
      Number.isFinite(Date.parse(doc.reviewedAt)) &&
      ['confirmation', 'other'].includes(doc.metadata?.documentType) &&
      (!doc.metadata.accountReference ||
        doc.metadata.accountReference === account) &&
      (!doc.metadata.taxYear || !year || doc.metadata.taxYear === year);
    form.addEventListener('input', event => {
      if (!['reviewed', 'storageConsent', 'reopen'].includes(event.target.name))
        f.reviewed.checked = false;
      if (
        ['accountReference', 'taxYear', 'kind', 'documentId'].includes(
          event.target.name
        )
      )
        f.documentReviewed.checked = false;
    });
    form.addEventListener('change', event => {
      if (!['reviewed', 'storageConsent', 'reopen'].includes(event.target.name))
        f.reviewed.checked = false;
      if (
        ['accountReference', 'taxYear', 'kind', 'documentId'].includes(
          event.target.name
        )
      )
        f.documentReviewed.checked = false;
    });
    c.panel
      .querySelector('#arrears-prepare-request')
      .addEventListener('click', () => {
        if (!current(c) || c.busy) return;
        try {
          let next = base();
          if (f.addEntry.checked)
            next = appendArrearsEntry(next, entry(), today());
          f.draft.value = arrearsStatementDraft(next, c.selected.name);
          f.reviewed.checked = false;
          error.textContent =
            'Request prepared locally. Review it before saving or using the council contact route.';
        } catch (e) {
          error.textContent = e.message;
        }
      });
    c.panel
      .querySelector('#arrears-load-documents')
      .addEventListener('click', async () => {
        if (!current(c) || c.busy) return;
        try {
          if (
            !c.originalCase ||
            !c.identityScope ||
            typeof getDocuments !== 'function'
          )
            throw new Error(
              'Save this case securely first, attach a reviewed receipt through Letters and bills, then return here.'
            );
          const before = fingerprint();
          c.busy = true;
          const result = await getDocuments({
            councilId: c.councilId,
            identityScope: c.identityScope,
            caseId: c.id
          });
          if (!current(c)) return;
          if (fingerprint() !== before)
            throw new Error(
              'Your entry changed while the archive was checked. Check receipt copies again; your text was kept.'
            );
          if (
            result.identityScope !== c.identityScope ||
            !Array.isArray(result.documents)
          )
            throw new Error(
              'Receipt copies could not be verified for this account.'
            );
          c.documents = result.documents.filter(d =>
            eligible(d, f.accountReference.value.trim(), f.taxYear.value.trim())
          );
          f.documentId.innerHTML =
            '<option value="">No receipt link</option>' +
            c.documents
              .map(
                (d, i) =>
                  `<option value="${escape(d.id)}">Receipt copy ${escape(i + 1)} · ${escape(d.metadata.noticeDate || 'Date not recorded')} ·\
 ${escape(d.metadata.taxYear || 'Year not recorded')}</option>`
              )
              .join('');
          f.documentId.value = '';
          f.documentReviewed.checked = false;
          f.reviewed.checked = false;
          sourceStatus.textContent = c.documents.length
            ? 'Choose only a copy you have actually reviewed. A metadata match is not proof of payment.'
            : 'No compatible reviewed receipt copies were found. You can save the entry without a link.';
        } catch (e) {
          if (current(c)) sourceStatus.textContent = e.message;
        } finally {
          if (current(c)) c.busy = false;
        }
      });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(c) || c.busy) return;
      try {
        if (!f.reviewed.checked)
          throw new Error(
            'Check the timeline and request, then confirm your review.'
          );
        const hasEntryText = [
          'taxYear',
          'entryDate',
          'amount',
          'reference',
          'note',
          'documentId',
          'correctsId'
        ].some(k => f[k].value.trim());
        if (hasEntryText && !f.addEntry.checked)
          throw new Error(
            'Include the new entry, or explicitly clear its fields before saving only the request. Your entry has been kept.'
          );
        let next = base(),
          newEntry = null;
        if (f.addEntry.checked) {
          newEntry = entry();
          next = appendArrearsEntry(next, newEntry, today());
        }
        const reopen = f.reopen?.checked === true,
          candidate = arrearsTimelineCase(
            next,
            f.draft.value,
            c.originalCase,
            c.id,
            {reopen}
          ),
          storageConsent = hasStorageConsent() || f.storageConsent.checked;
        if (storageConsent && !c.identityScope)
          throw new Error(
            'Sign in before saving encrypted, or keep this record in the tab.'
          );
        const before = fingerprint();
        c.busy = true;
        if (newEntry?.documentId) {
          const selected = c.documents.find(d => d.id === newEntry.documentId);
          if (
            !f.documentReviewed.checked ||
            !selected ||
            !eligible(selected, next.accountReference, newEntry.taxYear) ||
            !['resident-payment', 'council-receipt'].includes(newEntry.kind)
          )
            throw new Error(
              'Choose and review a compatible receipt copy, or remove the link.'
            );
          const fresh = await getDocuments({
            councilId: c.councilId,
            identityScope: c.identityScope,
            caseId: c.id
          });
          if (!current(c)) return;
          if (fingerprint() !== before)
            throw new Error(
              'Your entry or review choices changed while the receipt was checked. Review again; your text was kept.'
            );
          const found =
            fresh.identityScope === c.identityScope &&
            fresh.documents?.find(d => d.id === newEntry.documentId);
          if (
            !found ||
            !eligible(found, next.accountReference, newEntry.taxYear) ||
            JSON.stringify(found) !== JSON.stringify(selected)
          )
            throw new Error(
              'The receipt was removed or changed. Recheck the archive or save the entry without that link.'
            );
        }
        form
          .querySelectorAll('input,select,textarea,button')
          .forEach(n => (n.disabled = true));
        const saved = await onSave(candidate, {
          councilId: c.councilId,
          identityScope: c.identityScope,
          originalCase: c.originalCase,
          storageConsent,
          reopen
        });
        if (!current(c)) return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your entered values remain here.'
          );
        c.record = structuredClone(next);
        c.draft = candidate.issue.draft;
        c.originalCase = structuredClone(candidate);
        render(c);
        toast(
          storageConsent
            ? 'Timeline saved securely. No payment or council action inferred.'
            : 'Timeline kept in this tab only; refreshing may lose it.'
        );
      } catch (e) {
        if (current(c)) error.textContent = e.message;
      } finally {
        if (current(c)) {
          c.busy = false;
          form
            .querySelectorAll('input,select,textarea,button')
            .forEach(
              n =>
                (n.disabled =
                  n.name === 'storageConsent' && hasStorageConsent())
            );
        }
      }
    });
  }
  return {open, clear};
}
