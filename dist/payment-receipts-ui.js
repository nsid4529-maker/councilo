import {escapeHTML as escape} from './model.js';
import {validDocumentInput} from './documents-model.js';
import {
  paymentReceiptTaxYear,
  paymentReceiptMatchesDocument,
  paymentWithReceipt,
  paymentWithoutReceipt
} from './payment-receipts.js';

const sourceSignature = document =>
  JSON.stringify({
    id: document.id,
    council: document.council,
    metadata: document.metadata,
    caseId: document.caseId,
    reviewedAt: document.reviewedAt,
    redactionConfirmed: document.redactionConfirmed
  });
export function initPaymentReceipts({
  modal,
  close,
  toast,
  council,
  getIdentityScope,
  hasStorageConsent,
  getDocuments,
  onOpenDocument,
  onAddDocument,
  onSave
}) {
  let active = null;
  const sameContext = context =>
    active === context &&
    context.panel?.isConnected &&
    context.identityScope === getIdentityScope() &&
    context.councilId === council().id;
  const current = context =>
    sameContext(context) &&
    context.expectedStorageConsent === Boolean(hasStorageConsent());
  function acceptSave(context, saved, consent) {
    if (!sameContext(context)) return false;
    if (saved) {
      if (Boolean(hasStorageConsent()) !== consent)
        throw new Error(
          'The saving choice changed. Reopen this payment to check what was saved.'
        );
      context.expectedStorageConsent = consent;
    }
    return current(context);
  }
  function clear() {
    const previous = active;
    active = null;
    previous?.panel?.replaceChildren();
  }
  function error(context, message) {
    if (current(context))
      context.panel.querySelector('#payment-receipt-error').textContent =
        message;
  }
  const selected = context =>
    context.documents.find(
      document => document.id === context.form.elements.documentId.value
    );
  function association(context, document) {
    return {
      version: 1,
      documentId: document?.id,
      accountReference: context.form.elements.accountReference.value.trim(),
      documentReviewedAt: document?.reviewedAt,
      linkedAt: new Date().toISOString()
    };
  }
  function describe(context) {
    const document = selected(context),
      field = context.form.elements.accountReference;
    if (document?.metadata.accountReference)
      field.value = document.metadata.accountReference;
    field.readOnly = Boolean(document?.metadata.accountReference);
    context.form.elements.reviewed.checked = false;
    context.viewed = null;
    context.panel.querySelector('#payment-receipt-preview').replaceChildren();
    context.panel.querySelector('#payment-receipt-source').textContent =
      document
        ? `Archive: ${document.metadata.documentType}; account ${document.metadata.accountReference || 'not recorded — enter and check it yourself'}; tax year\
 ${document.metadata.taxYear || 'not recorded — check it yourself'}. A receipt may cover several instalments or a partial payment; linking does not allocate it\
 or change the amount.`
        : 'Choose a reviewed confirmation or other document. Bills are not payment receipts.';
  }
  async function load(context) {
    const result = await getDocuments({
      councilId: context.councilId,
      identityScope: context.identityScope,
      paymentId: context.payment.id,
      originalPayment: structuredClone(context.payment),
      expectedStorageConsent: context.expectedStorageConsent
    });
    if (!current(context)) return null;
    if (
      result?.identityScope !== context.identityScope ||
      !Array.isArray(result.documents)
    )
      throw new Error(
        'Your archive session changed. Close and reopen this payment record.'
      );
    return result.documents.filter(
      document =>
        document?.council === context.councilId &&
        document.status === 'ready' &&
        document.redactionConfirmed === true &&
        ['confirmation', 'other'].includes(document.metadata?.documentType)
    );
  }
  async function run(context, work) {
    if (!current(context) || context.busy) return;
    context.busy = true;
    const controls = [
      ...context.panel.querySelectorAll('input, select, button')
    ].map(node => [node, node.disabled]);
    for (const [node] of controls) node.disabled = true;
    error(context, '');
    try {
      await work();
    } catch (failure) {
      error(
        context,
        failure.message ||
          'The receipt change could not be confirmed. Your entries remain here.'
      );
    } finally {
      context.busy = false;
      if (current(context))
        for (const [node, disabled] of controls) node.disabled = disabled;
    }
  }
  function open(payment) {
    clear();
    const identityScope = getIdentityScope();
    if (!identityScope) {
      toast(
        'Sign in to your Councilo workspace before using the private archive.'
      );
      return false;
    }
    const context = {
      payment: structuredClone(payment),
      councilId: council().id,
      identityScope,
      expectedStorageConsent: Boolean(hasStorageConsent()),
      documents: [],
      viewed: null,
      busy: false
    };
    active = context;
    modal(
      'Receipt for this manual payment',
      `<div id="payment-receipt-panel"><p>${escape(council().name)} · ${escape(payment.year)} · scheduled ${escape(payment.date)} ·\
 £${escape((payment.amount / 100).toFixed(2))}</p><p>This is your own record. A linked copy does not confirm council receipt, allocation or settlement, and\
 does not change “Recorded as paid”.</p>${payment.receipt ? `<p>A receipt copy is linked for account ${escape(payment.receipt.accountReference)}. Availability\
 has not been checked.</p>` : '<p>No receipt is linked yet.</p>'}<p id="payment-receipt-availability" role="status"></p><button type="button" class="button\
 secondary" id="payment-receipt-add" hidden>Add a receipt copy in Letters and bills</button><button type="button" class="button secondary"\
 id="payment-receipt-load">Check my reviewed archive</button><form id="payment-receipt-form"><label class="field">Reviewed receipt copy<select\
 name="documentId"><option value="">Choose a copy</option></select></label><p id="payment-receipt-source">Only reviewed confirmation or other documents from\
 this council are offered.</p><label class="field">Council tax account reference<input name="accountReference" maxlength="30"\
 value="${escape(payment.receipt?.accountReference || '')}" required></label><button type="button" class="button secondary" id="payment-receipt-view">Review\
 the actual redacted copy</button><div id="payment-receipt-preview"></div><label class="checkbox-field"><input type="checkbox" name="reviewed" required>I\
 checked this actual copy and its account and tax year against this manual payment. Missing archive details are unverified; I checked them myself.</label>\
<label class="checkbox-field"><input type="checkbox" name="storageConsent" ${hasStorageConsent() ? 'checked disabled' : ''}>Save this link in my encrypted\
 Councilo workspace.</label><button class="button primary" type="submit">Save receipt link</button>${payment.receipt ? '<button type="button" class="button\
 danger" id="payment-receipt-unlink">Remove this link only</button><label class="checkbox-field"><input name="confirmUnlink" type="checkbox">Remove the link;\
 keep the archived copy and manual payment unchanged.</label>' : ''}</form><p id="payment-receipt-error" role="alert"></p></div>`
    );
    context.panel = document.querySelector('#payment-receipt-panel');
    context.form = context.panel.querySelector('#payment-receipt-form');
    context.form.addEventListener('input', event => {
      if (event.target.name === 'accountReference')
        context.form.elements.reviewed.checked = false;
    });
    context.form.addEventListener('change', event => {
      if (event.target.name === 'documentId') describe(context);
      else if (event.target.name === 'accountReference')
        context.form.elements.reviewed.checked = false;
    });
    context.panel
      .querySelector('#payment-receipt-load')
      .addEventListener('click', () =>
        run(context, async () => {
          const documents = await load(context);
          if (!documents) return;
          context.documents = documents;
          context.panel.querySelector('#payment-receipt-add').hidden =
            documents.length > 0 || typeof onAddDocument !== 'function';
          const choice = context.form.elements.documentId,
            old = choice.value;
          choice.innerHTML = `<option value="">Choose a copy</option>${documents.map(item => `<option value="${escape(item.id)}">\
${escape(item.metadata.documentType)} · ${escape(item.metadata.accountReference || 'Unknown account')} · ${escape(item.metadata.taxYear || 'Unknown year')} ·\
 ${escape(item.metadata.noticeDate || 'No source date')}</option>`).join('')}`;
          choice.value = documents.some(item => item.id === old) ? old : '';
          describe(context);
          context.panel.querySelector(
            '#payment-receipt-availability'
          ).textContent = context.payment.receipt
            ? documents.some(
                item => item.id === context.payment.receipt.documentId
              )
              ? 'The linked copy was listed in this archive check. Review it before relying on it.'
              : 'The linked copy was not found among available receipt copies. The saved reference is retained; it is not proof of payment.'
            : documents.length
              ? 'Choose a copy and review it below.'
              : 'No suitable reviewed copies are available. Add and redact a confirmation or receipt through Letters and bills, then return here.';
        })
      );
    context.panel
      .querySelector('#payment-receipt-add')
      .addEventListener('click', () => {
        if (
          !current(context) ||
          context.busy ||
          context.documents.length ||
          typeof onAddDocument !== 'function'
        )
          return;
        if (
          context.form.elements.accountReference.value !==
          (context.payment.receipt?.accountReference || '')
        ) {
          error(
            context,
            'Keep a copy of your entered account reference, then clear it before leaving this form for the archive.'
          );
          return;
        }
        onAddDocument({
          councilId: context.councilId,
          identityScope: context.identityScope,
          paymentId: context.payment.id,
          originalPayment: structuredClone(context.payment),
          expectedStorageConsent: context.expectedStorageConsent
        });
      });
    context.panel
      .querySelector('#payment-receipt-view')
      .addEventListener('click', () =>
        run(context, async () => {
          const item = selected(context);
          if (!item) throw new Error('Choose a reviewed receipt first.');
          const signature = sourceSignature(item),
            id = item.id;
          const result = await onOpenDocument({
            councilId: context.councilId,
            identityScope: context.identityScope,
            paymentId: context.payment.id,
            originalPayment: structuredClone(context.payment),
            expectedStorageConsent: context.expectedStorageConsent,
            documentId: id
          });
          if (!current(context)) return;
          if (context.form.elements.documentId.value !== id) return;
          const record = result?.document;
          if (
            result?.identityScope !== context.identityScope ||
            !record ||
            sourceSignature(record) !== signature ||
            !validDocumentInput({
              id: record.id,
              council: record.council,
              metadata: record.metadata,
              caseId: record.caseId,
              sourceKind: record.sourceKind,
              redactionConfirmed: record.redactionConfirmed,
              pages: record.pages
            })
          )
            throw new Error(
              'This copy changed or is unavailable. Check the archive again; no link was saved.'
            );
          context.panel.querySelector('#payment-receipt-preview').innerHTML =
            `<p>Review the actual redacted pages. No original file is uploaded by this action.</p>${record.pages.map((page, index) => `<img alt="Redacted\
 receipt page ${escape(index + 1)}" src="data:image/png;base64,${escape(page.png)}">`).join('')}`;
          context.viewed = signature;
          context.form.elements.reviewed.checked = false;
        })
      );
    context.form.addEventListener('submit', event => {
      event.preventDefault();
      return run(context, async () => {
        const item = selected(context),
          fields = context.form.elements;
        if (!paymentReceiptTaxYear(context.payment.year))
          throw new Error(
            'This older payment has an unrecognised tax year. Keep it unchanged and record a new payment with the correct year before linking a receipt.'
          );
        if (
          !item ||
          context.viewed !== sourceSignature(item) ||
          !fields.reviewed.checked
        )
          throw new Error(
            'Review the actual redacted copy and confirm its association with this payment first.'
          );
        const signature = sourceSignature(item),
          account = fields.accountReference.value,
          consent = fields.storageConsent.checked;
        const fresh = await load(context);
        if (!fresh) return;
        const document = fresh.find(value => value.id === item.id);
        if (
          !document ||
          sourceSignature(document) !== signature ||
          selected(context)?.id !== item.id ||
          fields.accountReference.value !== account ||
          !fields.reviewed.checked ||
          fields.storageConsent.checked !== consent
        )
          throw new Error(
            'The copy or your review changed. Check and review it again before saving.'
          );
        if (
          !paymentReceiptMatchesDocument(
            context.payment,
            association(context, document),
            document,
            context.councilId
          )
        )
          throw new Error(
            'The receipt account or tax year conflicts with this payment. No link was saved.'
          );
        const next = paymentWithReceipt(context.payment, document, account);
        const saved = await onSave(next, {
          councilId: context.councilId,
          identityScope: context.identityScope,
          storageConsent: consent,
          originalPayment: structuredClone(context.payment),
          expectedStorageConsent: context.expectedStorageConsent
        });
        if (!acceptSave(context, saved, consent)) return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your reviewed copy and entries remain here.'
          );
        clear();
        close();
        toast(
          consent
            ? 'Receipt link saved securely. Payment status is unchanged.'
            : 'Receipt link kept in this tab only. Payment status is unchanged.'
        );
      });
    });
    context.panel
      .querySelector('#payment-receipt-unlink')
      ?.addEventListener('click', () =>
        run(context, async () => {
          if (!context.form.elements.confirmUnlink.checked)
            throw new Error('Confirm removal of this link only.');
          const consent = context.form.elements.storageConsent.checked;
          const saved = await onSave(paymentWithoutReceipt(context.payment), {
            councilId: context.councilId,
            identityScope: context.identityScope,
            storageConsent: consent,
            originalPayment: structuredClone(context.payment),
            expectedStorageConsent: context.expectedStorageConsent
          });
          if (!acceptSave(context, saved, consent)) return;
          if (!saved)
            throw new Error(
              'Removal was not confirmed. The original link is retained.'
            );
          clear();
          close();
          toast(
            'Receipt link removed. The payment and archived copy are unchanged.'
          );
        })
      );
    return true;
  }
  return {open, clear};
}
