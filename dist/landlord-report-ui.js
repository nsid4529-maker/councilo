import {escapeHTML as escape} from './model.js';
import {
  freshLandlordReport,
  updateLandlordReport,
  landlordReportDraft,
  landlordReportCase,
  LANDLORD_REPORT_FIELDS,
  LANDLORD_REPORT_DATES
} from './landlord-report.js';

const landlordSourceFields = [
  'address',
  'postcode',
  'accountReference',
  'tenancyStart',
  'tenancyEnd',
  'moveInDate',
  'moveOutDate'
];
export function initLandlordReport({
  modal,
  council,
  getIdentityScope,
  getSessionEpoch = () => 0,
  hasStorageConsent,
  getSources,
  onSave,
  onRecordReply,
  toast
}) {
  let active = null;
  const current = c =>
    active === c &&
    c.panel?.isConnected &&
    c.scope === getIdentityScope() &&
    c.epoch === getSessionEpoch() &&
    c.councilId === council().id &&
    c.consent === hasStorageConsent();
  const clear = () => {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  };
  function open(existing = null) {
    clear();
    const selected = council(),
      c = {
        existing: existing ? structuredClone(existing) : null,
        record: existing?.landlordReport
          ? structuredClone(existing.landlordReport)
          : freshLandlordReport(selected.id),
        id: existing?.id || crypto.randomUUID(),
        councilId: selected.id,
        scope: getIdentityScope(),
        epoch: getSessionEpoch(),
        consent: hasStorageConsent(),
        busy: false,
        sources: [],
        source: null
      };
    if (existing && existing.type !== 'landlord-report') {
      toast('Open a tenancy-report follow-up case.');
      return false;
    }
    active = c;
    modal(
      'Follow up a landlord’s tenancy report',
      '<div id="landlord-report-panel"></div>'
    );
    c.panel = document.querySelector('#landlord-report-panel');
    render(c, selected);
    return true;
  }
  function render(c, selected) {
    const value = c.record;
    c.panel.innerHTML = `<p>${escape(selected.name)} · Keep the original report, chase it, or prepare a council service complaint. Councilo sends nothing and\
 does not decide who must pay.</p>
      ${c.existing?.deadline || c.existing?.hearingDate ? `<p class="notice danger">Existing notice/hearing dates remain unchanged:\
 ${escape(c.existing.deadline || '')} ${escape(c.existing.hearingDate || '')}. A chase or complaint does not pause them.</p>` : ''}
      <form id="landlord-report-form" class="form-grid">
      <label class="field">I am following up as<select name="role"><option value="landlord" ${value.role === 'landlord' ? 'selected' : ''}>The\
 landlord</option><option value="tenant" ${value.role === 'tenant' ? 'selected' : ''}>The tenant whose landlord said they reported</option></select></label>
      <label class="field">Reported property address<textarea name="address" maxlength="300" required>${escape(value.address)}</textarea></label>
      <label class="field">Original report date, if known<input name="reportDate" type="date" value="${escape(value.reportDate)}"></label>
      <label class="field">Original report reference, if known<input name="reportReference" maxlength="80" value="${escape(value.reportReference)}"></label>
      ${getSources ? '<section class="full-width"><button type="button" id="landlord-load-source" class="button secondary">Reuse saved property\
 details</button><label class="field">Saved property<select id="landlord-source"><option value="">Choose a saved property</option></select></label><p\
 id="landlord-source-preview"></p><label class="checkbox-field"><input type="checkbox" name="sourceConfirmed">This source describes the property in this\
 report.</label><label class="checkbox-field"><input type="checkbox" name="replaceSource">Replace my existing property fields with the values shown.</label>\
<button type="button" id="landlord-apply-source" class="button secondary">Use these property details</button></section>' : ''}
      <details class="full-width"><summary>Tenancy dates, account details and what was reported</summary><div class="form-grid">
      ${[
        ['postcode', 'Property postcode', 12],
        ['accountReference', 'Council Tax account reference, if known', 30]
      ]
        .map(
          ([key, label, max]) =>
            `<label class="field">${escape(label)}<input name="${escape(key)}" maxlength="${escape(max)}" value="${escape(value[key])}"></label>`
        )
        .join('')}
      ${[
        ['tenancyStart', 'Tenancy start'],
        ['tenancyEnd', 'Tenancy end'],
        ['moveInDate', 'Actual move in'],
        ['moveOutDate', 'Actual move out']
      ]
        .map(
          ([key, label]) =>
            `<label class="field">${escape(label)} (optional)<input type="date" name="${escape(key)}" value="${escape(value[key])}"></label>`
        )
        .join('')}
      <label class="field">How the report was made<select name="reportChannel">${[
        ['unknown', 'Not known'],
        ['online', 'Online'],
        ['email', 'Email'],
        ['post', 'Post'],
        ['phone', 'Telephone'],
        ['landlord-told-me', 'Landlord told me; not independently verified']
      ]
        .map(
          ([key, label]) =>
            `<option value="${escape(key)}" ${value.reportChannel === key ? 'selected' : ''}>${escape(label)}</option>`
        )
        .join('')}</select></label>
      <label class="field">What has actually been confirmed?<select name="confirmation">${[
        ['unknown', 'Council receipt not confirmed'],
        ['landlord-said-reported', 'Landlord says it was reported'],
        ['council-acknowledged', 'I have a council acknowledgement']
      ]
        .map(
          ([key, label]) =>
            `<option value="${escape(key)}" ${value.confirmation === key ? 'selected' : ''}>${escape(label)}</option>`
        )
        .join('')}</select></label>
      <label class="field full-width">Short description of the tenancy report (optional)<textarea name="reportSummary" maxlength="1000">\
${escape(value.reportSummary)}</textarea></label><p>No tenant names, contact details or identity documents are needed here. Give required evidence directly to\
 the council. Tenancy dates and actual moving dates can differ; neither alone decides liability.</p></div></details>
      <label class="field">Prepare<select name="draftStage">${[
        ['chase', 'A progress chase'],
        ['complaint', 'A council service complaint'],
        ['review', 'A review of my earlier stage-one complaint']
      ]
        .map(
          ([key, label]) =>
            `<option value="${escape(key)}" ${value.draftStage === key ? 'selected' : ''}>${escape(label)}</option>`
        )
        .join('')}</select></label>
      <label class="field">What remains unresolved? (needed for a review)<textarea name="escalationReason" maxlength="1000">\
${escape(value.escalationReason)}</textarea></label>
      <p class="full-width">A complaint concerns how the council handled the report. It is separate from a liability appeal, a complaint about your landlord,\
 or a recovery hold. Record the actual earlier council service complaint below before requesting a review.</p>
      <label class="checkbox-field"><input type="checkbox" name="replaceDraft">Replace my edited draft with newly prepared wording.</label><button\
 type="button" id="landlord-generate" class="button secondary">Prepare editable wording</button>
      <label class="field full-width">Draft — not sent<textarea name="draft" maxlength="5000" rows="10">${escape(value.draft)}</textarea></label>
      <label class="field">My personal next-check date (optional)<input type="date" name="checkDate" value="${escape(value.checkDate)}"></label><p>This is not\
 a council deadline and does not enable notifications.</p>
      <details class="full-width"><summary>Record a chase I already sent myself</summary><label class="field">Actual chase date<input name="chaseDate"\
 type="date"></label><label class="field">Chase reference (optional)<input name="chaseReference" maxlength="80"></label><label class="field">Contact note\
 (optional)<textarea name="chaseNote" maxlength="500"></textarea></label><label class="checkbox-field"><input type="checkbox" name="chaseConfirmed">I actually\
 sent this chase outside Councilo. Preparing or copying is not sending.</label></details>
      ${c.existing?.status === 'Done' ? '<label class="checkbox-field"><input name="reopen" type="checkbox">Reopen this case for follow-up.</label>' : ''}
      <label class="checkbox-field full-width"><input type="checkbox" name="reviewed" required>I checked these facts and wording. Council acknowledgement does\
 not confirm account changes or liability.</label>
      <label class="checkbox-field full-width"><input type="checkbox" name="storageConsent" ${c.consent ? 'checked disabled' : ''}>${c.consent ? 'Use my\
 existing encrypted-workspace saving permission.' : 'Save this in my encrypted Councilo workspace.'}</label><p>${c.consent ? 'Your existing\
 workspace permission\
 applies.' : 'Without permission this record stays in this tab and will be lost on refresh.'}</p>
      <div class="form-actions full-width"><button class="button primary">Save reviewed follow-up</button><button type="button" id="landlord-copy"\
 class="button secondary">Copy reviewed draft</button><button type="button" id="landlord-reply" class="button secondary">Record council reply / complaint\
 stage</button></div><p id="landlord-error" class="full-width" role="alert"></p></form>
      <div class="button-row"><a class="button secondary" href="${escape(selected.issueRoutes.contact)}" target="_blank" rel="noopener noreferrer">Open council\
 contact page</a><a class="button secondary" href="${escape(selected.issueRoutes.complaint)}" target="_blank" rel="noopener noreferrer">Read the council\
 complaints process</a></div><p>Opening a page does not notify the council. Check its current instructions and any response you received.</p>
      <details><summary>Original contact history (${escape(c.existing?.logs?.length || 0)})</summary>${(c.existing?.logs || []).map(log => `<p><strong>\
${escape(log.date)}</strong> ${escape(log.text)}</p>`).join('')}</details>`;
    const form = c.panel.querySelector('#landlord-report-form');
    c.form = form;
    const error = message => {
      if (current(c))
        c.panel.querySelector('#landlord-error').textContent = message;
    };
    const capture = () =>
      Object.fromEntries(
        [
          ...Object.keys(LANDLORD_REPORT_FIELDS),
          ...LANDLORD_REPORT_DATES,
          'role',
          'reportChannel',
          'confirmation',
          'draftStage'
        ].map(key => [key, form.elements[key].value])
      );
    const signature = () =>
      JSON.stringify(
        Array.from(form.elements).map(field => [
          field.name,
          field.value,
          field.checked
        ])
      );
    const read = () => updateLandlordReport(c.record, capture());
    const dirty = () => {
      form.elements.reviewed.checked = false;
      form.elements.chaseConfirmed.checked = false;
    };
    form.addEventListener('input', e => {
      if (
        ![
          'reviewed',
          'storageConsent',
          'chaseConfirmed',
          'sourceConfirmed',
          'replaceSource',
          'replaceDraft',
          'reopen'
        ].includes(e.target.name)
      )
        dirty();
    });
    form.addEventListener('change', e => {
      if (
        ![
          'reviewed',
          'storageConsent',
          'chaseConfirmed',
          'sourceConfirmed',
          'replaceSource',
          'replaceDraft',
          'reopen'
        ].includes(e.target.name)
      )
        dirty();
    });
    form.addEventListener(
      'invalid',
      event => {
        let node = event.target.parentElement;
        while (node && node !== form) {
          if (node.tagName === 'DETAILS') node.open = true;
          node = node.parentElement;
        }
      },
      true
    );
    c.panel
      .querySelector('#landlord-generate')
      .addEventListener('click', () => {
        if (!current(c) || c.busy) return;
        try {
          if (form.elements.draft.value && !form.elements.replaceDraft.checked)
            throw new Error(
              'Confirm replacement first; your edited draft is kept.'
            );
          form.elements.draft.value = landlordReportDraft(read(), c.existing);
          dirty();
          error('');
        } catch (e) {
          error(e.message);
        }
      });
    c.panel
      .querySelector('#landlord-copy')
      .addEventListener('click', async () => {
        if (!current(c) || c.busy) return;
        try {
          if (
            !form.elements.reviewed.checked ||
            !form.elements.draft.value.trim()
          )
            throw new Error('Review the draft before copying.');
          const next = read();
          landlordReportCase(next, c.existing, c.id, {
            reopen: Boolean(form.elements.reopen?.checked)
          });
          await navigator.clipboard.writeText(next.draft);
          if (current(c))
            toast('Draft copied. Nothing has been sent or recorded as sent.');
        } catch (e) {
          error(e.message);
        }
      });
    c.panel.querySelector('#landlord-reply').addEventListener('click', () => {
      if (!current(c) || c.busy) return;
      try {
        if (
          !c.existing ||
          JSON.stringify(read()) !== JSON.stringify(c.record) ||
          form.elements.chaseDate.value ||
          form.elements.chaseReference.value ||
          form.elements.chaseNote.value
        )
          throw new Error(
            'Save your current facts and draft before opening the reply and complaint log.'
          );
        onRecordReply?.(structuredClone(c.existing), {
          councilId: c.councilId,
          identityScope: c.scope,
          originalCase: structuredClone(c.existing)
        });
      } catch (e) {
        error(e.message);
      }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(c) || c.busy || !form.reportValidity()) return;
      const controls = Array.from(form.elements).map(field => [
        field,
        field.disabled
      ]);
      try {
        if (!form.elements.reviewed.checked)
          throw new Error('Review the facts and wording before saving.');
        const record = read(),
          chaseFields = ['chaseDate', 'chaseReference', 'chaseNote'].some(
            key => form.elements[key].value
          );
        if (chaseFields && !form.elements.chaseConfirmed.checked)
          throw new Error(
            'Confirm this chase actually happened outside Councilo, or leave the chase fields empty.'
          );
        const chase = chaseFields
            ? {
                date: form.elements.chaseDate.value,
                reference: form.elements.chaseReference.value,
                note: form.elements.chaseNote.value
              }
            : null,
          reopen = Boolean(form.elements.reopen?.checked);
        const next = landlordReportCase(record, c.existing, c.id, {
            chase,
            reopen
          }),
          consent = c.consent || form.elements.storageConsent.checked;
        c.busy = true;
        controls.forEach(([field]) => (field.disabled = true));
        const saved = await onSave(next, {
          councilId: c.councilId,
          identityScope: c.scope,
          originalCase: structuredClone(c.existing),
          storageConsent: consent,
          expectedStorageConsent: c.consent,
          chase,
          reopen
        });
        if (
          active !== c ||
          !c.panel.isConnected ||
          c.scope !== getIdentityScope() ||
          c.epoch !== getSessionEpoch() ||
          c.councilId !== council().id
        )
          return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your facts, draft and contact note remain here for retry.'
          );
        if (hasStorageConsent() !== consent)
          throw new Error(
            'The saving choice changed. Reopen the case to check what was saved.'
          );
        c.consent = consent;
        c.record = structuredClone(record);
        c.existing = structuredClone(typeof saved === 'object' ? saved : next);
        render(c, selected);
        toast(
          consent
            ? 'Follow-up saved securely. Nothing was sent.'
            : 'Follow-up kept in this tab only. Nothing was sent.'
        );
      } catch (e) {
        error(e.message);
      } finally {
        c.busy = false;
        if (current(c))
          controls.forEach(([field, disabled]) => (field.disabled = disabled));
      }
    });
    if (getSources) {
      const choose = c.panel.querySelector('#landlord-source');
      choose.addEventListener('change', () => {
        c.source = c.sources.find(item => item.id === choose.value) || null;
        form.elements.sourceConfirmed.checked = false;
        form.elements.replaceSource.checked = false;
        c.panel.querySelector('#landlord-source-preview').textContent = c.source
          ? Object.entries(c.source.fields)
              .filter(([, value]) => value)
              .map(([key, value]) => `${key}: ${value}`)
              .join('\n')
          : '';
      });
      c.panel
        .querySelector('#landlord-load-source')
        .addEventListener('click', async () => {
          if (!current(c) || c.busy) return;
          const before = signature();
          c.busy = true;
          try {
            const list = await getSources({
              councilId: c.councilId,
              identityScope: c.scope
            });
            if (!current(c) || signature() !== before) return;
            c.sources = (Array.isArray(list) ? list : []).filter(
              item =>
                item.councilId === c.councilId &&
                typeof item.id === 'string' &&
                typeof item.label === 'string' &&
                item.fields &&
                Object.keys(item.fields).every(key =>
                  landlordSourceFields.includes(key)
                )
            );
            choose.innerHTML =
              '<option value="">Choose a saved property</option>' +
              c.sources
                .map(
                  item =>
                    `<option value="${escape(item.id)}">${escape(item.label)}</option>`
                )
                .join('');
            c.source = null;
            c.panel.querySelector('#landlord-source-preview').textContent = '';
          } catch (e) {
            error(e.message);
          } finally {
            c.busy = false;
          }
        });
      c.panel
        .querySelector('#landlord-apply-source')
        .addEventListener('click', async () => {
          if (!current(c) || c.busy) return;
          try {
            if (!c.source || !form.elements.sourceConfirmed.checked)
              throw new Error(
                'Choose and confirm the exact property before reusing details.'
              );
            const source = structuredClone(c.source),
              before = signature();
            c.busy = true;
            const list = await getSources({
              councilId: c.councilId,
              identityScope: c.scope
            });
            if (!current(c) || signature() !== before) return;
            const fresh = list.find(item => item.id === source.id);
            if (JSON.stringify(fresh) !== JSON.stringify(source))
              throw new Error(
                'The saved property changed. Load and review it again.'
              );
            const proposed = capture();
            for (const [key, value] of Object.entries(source.fields)) {
              if (
                value &&
                (!proposed[key] || form.elements.replaceSource.checked)
              )
                proposed[key] = value;
            }
            updateLandlordReport(c.record, proposed);
            for (const key of landlordSourceFields)
              form.elements[key].value = proposed[key];
            dirty();
            form.elements.sourceConfirmed.checked = false;
            form.elements.replaceSource.checked = false;
            error(
              'Property details copied for review. Nothing was saved or sent.'
            );
          } catch (e) {
            error(e.message);
          } finally {
            c.busy = false;
          }
        });
    }
  }
  return {open, clear};
}
