import {escapeHTML as escape} from './model.js';
import {
  validateBillReuseSource,
  billReuseSignature,
  validateContactReuseSource,
  billReuseCandidates,
  contactReuseCandidates,
  reviewedReuseUpdates,
  CONTACT_REUSE_SOURCES
} from './bill-autofill.js';

export function initBillAutofill({
  listReviewedBills,
  getReviewedBillFields,
  getSavedContactDetails,
  reviewBillFacts,
  getIdentityScope
}) {
  const bindings = new Set();
  function bind({
    host,
    councilId,
    label = '',
    targets,
    read,
    apply,
    isCurrent = () => true,
    validateSource = () => true
  }) {
    if (!host) return {clear() {}};
    const scope = getIdentityScope();
    let alive = true,
      epoch = 0,
      cleanup = null;
    const current = () =>
      alive && host.isConnected && isCurrent() && scope === getIdentityScope();
    const snapshot = () => JSON.stringify(read());
    const status = text => {
      if (current()) {
        const node = host.querySelector('[data-reuse-status]');
        if (node) node.textContent = text;
      }
    };
    const stopWidget = () => {
      if (typeof cleanup === 'function') cleanup();
      else cleanup?.clear?.();
      cleanup = null;
    };
    function clear() {
      alive = false;
      epoch++;
      stopWidget();
      bindings.delete(binding);
      host.replaceChildren();
    }
    const binding = {clear};
    bindings.add(binding);
    const editing = () => {
      if (cleanup?.active) {
        status(
          'Finish reviewing the bill details, or explicitly discard those edits before changing sources.'
        );
        return true;
      }
      return false;
    };
    function shell() {
      stopWidget();
      host.innerHTML = `<details><summary>Use details I already checked</summary><p>${escape(label)} Your answers stay editable. Nothing is sent to a\
 council.</p><div class="button-row"><button type="button" class="button secondary" data-reuse-bills>Choose a saved bill</button>\
${getSavedContactDetails && targets.some(t => CONTACT_REUSE_SOURCES.includes(t.source)) ? '<button type="button" class="button secondary" data-reuse-contacts>\
Choose saved contact details</button>' : ''}</div><div data-reuse-content></div><p data-reuse-status role="status"></p></details>`;
      host
        .querySelector('[data-reuse-bills]')
        .addEventListener('click', loadBills);
      host
        .querySelector('[data-reuse-contacts]')
        ?.addEventListener('click', loadContacts);
    }
    function checkSource(source) {
      const record = validateBillReuseSource(source, councilId, scope),
        result = validateSource(record);
      if (result !== true)
        throw new Error(
          typeof result === 'string'
            ? result
            : 'This bill does not match the account and tax year for this form.'
        );
      return record;
    }
    async function loadBills() {
      if (!current() || editing()) return;
      const token = ++epoch;
      stopWidget();
      status('Loading saved bill choices…');
      try {
        if (!/^[a-f0-9]{64}$/.test(scope || ''))
          throw new Error(
            'Sign in to Councilo to choose bills from your private archive. Your current answers remain here.'
          );
        const result = await listReviewedBills({
          councilId,
          identityScope: scope
        });
        if (!current() || epoch !== token) return;
        if (result?.identityScope !== scope || !Array.isArray(result.documents))
          throw new Error(
            'The bill list could not be verified for this workspace.'
          );
        const bills = result.documents.filter(
          item =>
            item.council === councilId &&
            item.metadata?.documentType === 'bill' &&
            item.status === 'ready'
        );
        const content = host.querySelector('[data-reuse-content]');
        content.innerHTML = bills.length
          ? `<label class="field">Bill to review<select data-reuse-select><option value="">Choose a bill</option>${bills.map((bill, index) => `<option\
 value="${escape(index)}">${escape(bill.metadata.taxYear || 'Tax year not recorded')} · ${escape(bill.metadata.noticeDate || 'Date not recorded')} · Bill\
 ${escape(index + 1)}</option>`).join('')}</select></label>`
          : '<p>No reviewed bills are listed here. Add a bill through Letters and bills first, then return to this form.</p>';
        content
          .querySelector('[data-reuse-select]')
          ?.addEventListener('change', event => {
            const bill = bills[Number(event.target.value)];
            if (event.target.value !== '' && bill) loadBill(bill.id);
          });
        status(
          'Choose a bill; its details are fetched only after you select it.'
        );
      } catch (error) {
        status(error.message);
      }
    }
    async function loadBill(id) {
      if (!current() || editing()) return;
      const token = ++epoch,
        before = snapshot();
      stopWidget();
      status('Checking this bill…');
      try {
        const source = await getReviewedBillFields({
          documentId: id,
          councilId,
          identityScope: scope
        });
        if (!current() || epoch !== token) return;
        if (snapshot() !== before)
          throw new Error(
            'Your answers changed. Choose the bill again to review the current form.'
          );
        checkSource(source);
        if (source.record.id !== id)
          throw new Error('The returned bill is not the one you selected.');
        preview(source, 'bill', before, token);
      } catch (error) {
        status(error.message);
      }
    }
    async function loadContacts() {
      if (!current() || editing()) return;
      const token = ++epoch,
        before = snapshot();
      stopWidget();
      status('Checking your saved contact details…');
      try {
        if (!/^[a-f0-9]{64}$/.test(scope || ''))
          throw new Error(
            'Sign in to Councilo before using saved contact details.'
          );
        const source = await getSavedContactDetails({
          councilId,
          identityScope: scope
        });
        if (!current() || epoch !== token) return;
        if (snapshot() !== before)
          throw new Error(
            'Your answers changed. Review the current form before copying contacts.'
          );
        validateContactReuseSource(source, councilId, scope);
        preview(source, 'contacts', before, token);
      } catch (error) {
        status(error.message);
      }
    }
    function preview(source, kind, before, token, nameIndex = '') {
      if (!current() || epoch !== token) return;
      const content = host.querySelector('[data-reuse-content]'),
        record = source.record;
      const candidates =
          kind === 'bill'
            ? billReuseCandidates(source, targets, nameIndex)
            : contactReuseCandidates(source, targets),
        values = read();
      const names = kind === 'bill' ? record.billFacts?.printedNames || [] : [];
      content.innerHTML = `${kind === 'bill' ? `<p>Bill account: ${escape(record.metadata.accountReference || 'Not recorded')} ·\
 ${escape(record.metadata.taxYear || 'Year not recorded')}</p><p style="white-space:pre-wrap">Property: ${escape(record.billFacts?.propertyAddress || 'Not yet\
 reviewed')} ${escape(record.billFacts?.propertyPostcode || '')}</p>${reviewBillFacts ? '<button type="button" class="button secondary" data-reuse-review>\
Review names and addresses on this bill</button><div data-reuse-review-host></div><button type="button" class="button secondary" data-reuse-discard>Discard\
 bill-detail edits and return to field choices</button>' : ''}${targets.some(t => t.source === 'individualName') ? `<label class="field">Whose individual\
 printed name should be offered?<select data-reuse-name><option value="">Do not copy a name</option>\
${names.map((name, index) => (name.kind === 'individual' ? `<option value="${escape(index)}" ${String(index) === String(nameIndex) ? 'selected' : ''}>\
${escape(name.name)}</option>` : '')).join('')}</select></label><p>Joint, unclear and organisation names are never selected as your personal name.</p>\
` : ''}` : '<p>Saved contact details are a separate source from your bill. A bill does not supply an email address, telephone number or date of birth.</p>'}
    ${candidates.length ? candidates.map((candidate, index) => `<div class="notice"><label class="checkbox-field"><input type="checkbox"\
 data-reuse-field="${escape(index)}" ${!values[candidate.field] ? 'checked' : ''}>${escape(candidate.label)}</label><p style="white-space:pre-wrap">Proposed:\
 ${escape(candidate.value)}</p>${values[candidate.field] ? `<p style="white-space:pre-wrap">Your current answer: ${escape(values[candidate.field])}</p>\
${candidate.mode === 'append' ? '<p>This adds a labelled block after your existing text.</p>' : `<label class="checkbox-field"><input type="checkbox"\
 data-reuse-replace="${escape(index)}">Replace this existing answer</label>`}` : ''}</div>`).join('') : '<p>No matching reviewed fields are available for this\
 form yet. You can review names and addresses above or keep typing manually.</p>'}
    <label class="checkbox-field"><input type="checkbox" data-reuse-source-confirm>I checked that these details belong to the intended account and property for\
 this part of the form.</label>${candidates.some(t => t.needsNameConfirmation) ? '<label class="checkbox-field"><input type="checkbox" data-reuse-name-confirm>\
I confirm the selected individual name identifies the person this form asks about.</label>' : ''}<button type="button" class="button secondary"\
 data-reuse-apply>Use the selected details</button>`;
      content
        .querySelector('[data-reuse-name]')
        ?.addEventListener('change', event => {
          if (editing()) {
            event.target.value = nameIndex;
            return;
          }
          preview(source, kind, before, token, event.target.value);
        });
      content
        .querySelector('[data-reuse-review]')
        ?.addEventListener('click', () => {
          if (!current() || epoch !== token || editing()) return;
          stopWidget();
          cleanup = reviewBillFacts({
            container: content.querySelector('[data-reuse-review-host]'),
            documentId: record.id,
            councilId,
            identityScope: scope,
            isCurrent: () => current() && epoch === token,
            onSaved: newSource => {
              if (!current() || epoch !== token) return;
              try {
                checkSource(newSource);
                if (newSource.record.id !== record.id || snapshot() !== before)
                  throw new Error(
                    'Your form or bill selection changed. Choose the bill again; your answers remain intact.'
                  );
                stopWidget();
                preview(newSource, 'bill', before, token);
              } catch (error) {
                status(error.message);
              }
            }
          });
        });
      content
        .querySelector('[data-reuse-discard]')
        ?.addEventListener('click', () => {
          if (!current() || epoch !== token) return;
          stopWidget();
          preview(source, kind, before, token);
        });
      content
        .querySelector('[data-reuse-apply]')
        .addEventListener('click', async () => {
          if (!current() || epoch !== token || editing()) return;
          try {
            if (snapshot() !== before)
              throw new Error(
                'Your answers changed after the preview. Choose the source again; no answer was replaced.'
              );
            const permissionSnapshot = () =>
              JSON.stringify(
                Array.from(content.querySelectorAll('input,select')).map(n => [
                  n.value,
                  !!n.checked
                ])
              );
            const permissions = permissionSnapshot();
            const selected = Array.from(
              content.querySelectorAll('[data-reuse-field]')
            )
              .filter(node => node.checked)
              .map(node => Number(node.dataset.reuseField));
            const chosen = selected.map(index => candidates[index]);
            if (new Set(chosen.map(item => item.field)).size !== chosen.length)
              throw new Error(
                'Choose only one source for each answer, such as either a mobile or home telephone number.'
              );
            const replace = Array.from(
              content.querySelectorAll('[data-reuse-replace]')
            )
              .filter(node => node.checked)
              .map(node => candidates[Number(node.dataset.reuseReplace)].field);
            const updates = reviewedReuseUpdates(chosen, values, {
              selected: chosen.map(item => item.field),
              replace,
              sourceConfirmed: content.querySelector(
                '[data-reuse-source-confirm]'
              ).checked,
              nameConfirmed: !!content.querySelector(
                '[data-reuse-name-confirm]'
              )?.checked
            });
            const fresh =
              kind === 'bill'
                ? await getReviewedBillFields({
                    documentId: record.id,
                    councilId,
                    identityScope: scope
                  })
                : await getSavedContactDetails({
                    councilId,
                    identityScope: scope
                  });
            if (!current() || epoch !== token) return;
            if (permissionSnapshot() !== permissions)
              throw new Error(
                'Your field choices or confirmation changed. Review them and choose Apply again.'
              );
            if (snapshot() !== before)
              throw new Error(
                'Your answers changed while the source was checked. Review the source again; your typing was kept.'
              );
            if (kind === 'bill') {
              checkSource(fresh);
              if (billReuseSignature(fresh) !== billReuseSignature(source))
                throw new Error(
                  'The saved bill details changed. Choose the bill again for a fresh review.'
                );
            } else {
              validateContactReuseSource(fresh, councilId, scope);
              if (JSON.stringify(fresh) !== JSON.stringify(source))
                throw new Error(
                  'Your saved contacts changed. Choose them again for a fresh review.'
                );
            }
            const verifySource = async () => {
              const again =
                kind === 'bill'
                  ? await getReviewedBillFields({
                      documentId: record.id,
                      councilId,
                      identityScope: scope
                    })
                  : await getSavedContactDetails({
                      councilId,
                      identityScope: scope
                    });
              if (scope !== getIdentityScope()) return false;
              if (kind === 'bill') {
                checkSource(again);
                return billReuseSignature(again) === billReuseSignature(source);
              }
              validateContactReuseSource(again, councilId, scope);
              return JSON.stringify(again) === JSON.stringify(source);
            };
            if (
              apply(updates, {
                sourceKind: kind,
                profileRevision: kind === 'contacts' ? source.revision : null,
                verifySource
              }) === false
            )
              throw new Error(
                'This form changed and could not accept the selected details. Nothing was saved or sent.'
              );
            ++epoch;
            stopWidget();
            content.replaceChildren();
            status(
              'Selected details copied into this form for your review. No council form was submitted and no case outcome changed.'
            );
          } catch (error) {
            status(error.message);
          }
        });
      status(
        'Review each field. Existing answers require an explicit replacement choice.'
      );
    }
    shell();
    return binding;
  }
  return {
    bind,
    clear() {
      for (const binding of [...bindings]) binding.clear();
    }
  };
}
