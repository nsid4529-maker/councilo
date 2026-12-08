import {movingHelperTiming} from './moving-helper.js';
import {escapeHTML as escape} from './model.js';
import {COUNCILS} from './councils.js';
import {
  MOVING_DETAIL_LIMITS,
  MOVING_DATE_FIELDS,
  MOVING_REFERENCE_FIELDS,
  createMovingRecord,
  updateMovingDetails,
  reviewMovingDetails,
  recordMovingOutcome,
  movingLegState,
  movingToday,
  movingReportTracks,
  enableMovingBenefits,
  movingReportedDetailsSame
} from './moving-model.js';

const movingLabels = {
  oldAccountReference: 'Old-address council tax account reference (optional)',
  newAccountReference: 'New-address council tax account reference (optional)',
  tenure: 'Housing arrangement',
  finalBillReceived: 'Final bill received and reviewed',
  firstBillReceived: 'First bill received and reviewed',
  emailBilling: 'Email billing progress',
  refundReview: 'Refund review progress',
  notes: 'Follow-up notes',
  oldAddress: 'Address you are leaving',
  newAddress: 'Address you are moving to',
  forwardingAddress: 'Forwarding address for the old council',
  oldPostcode: 'Old postcode',
  newPostcode: 'New postcode',
  fullName: 'Your name',
  email: 'Email',
  phone: 'Telephone (optional)',
  otherAdults: 'Other adults / joint tenants (optional)',
  landlordName: 'Landlord name (if relevant)',
  landlordAddress: 'Landlord address (if relevant)',
  moveOutDate: 'Date you actually move out',
  moveInDate: 'Date you actually move in',
  oldTenancyEndDate: 'Old tenancy end date',
  newTenancyStartDate: 'New tenancy start date',
  oldOwnershipEndDate: 'Old ownership / sale end date',
  newOwnershipStartDate: 'New ownership / purchase start date'
};
const movingOptions = (items, value) =>
  items
    .map(
      ([key, label]) =>
        `<option value="${key}" ${key === value ? 'selected' : ''}>${escape(label)}</option>`
    )
    .join('');
const movingLink = (url, label) =>
  `<a class="button secondary" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}<span class="sr-only"> (opens the council\
 website in a new tab)</span></a>`;
function movingGuidanceMarkup(councilIds) {
  return [...new Set(councilIds)]
    .map(id => {
      const guide = COUNCILS[id]?.movingGuidance;
      if (!guide) return '';
      return `<details><summary>${escape(COUNCILS[id].name)}: separate reports and details to have ready</summary><ol>${guide.checklist.map(item => `<li>\
${escape(item)}</li>`).join('')}</ol><p>${guide.manualOnly.map(item => escape(item)).join(' ')}</p><div class="button-row">\
${guide.links.map(link => movingLink(link.url, link.label)).join('')}</div><p class="form-hint">Public guidance checked ${escape(guide.checked)}; review due\
 ${escape(guide.reviewAfter)}. These links and this checklist do not report a move or notify Benefits.</p></details>`;
    })
    .join('');
}
export function initMoving({
  modal,
  close,
  toast,
  getMoves,
  getIdentityScope,
  getProfile,
  getWorkspaceRevision = () => null,
  hasStorageConsent = () => false,
  onSave,
  onRefund,
  onOpenHelper,
  getSavedReference,
  formDrafts,
  getCouncilId,
  billAutofill
}) {
  let active = null;
  const clear = () => {
    active?.billBindings?.forEach(binding => binding.clear());
    active?.draftBinding?.detach();
    active?.panel?.replaceChildren();
    active = null;
  };
  const current = context =>
    active === context &&
    context.panel?.isConnected &&
    getIdentityScope() === context.identityScope &&
    (typeof getCouncilId !== 'function' ||
      getCouncilId() === context.councilId);
  function open(moveId) {
    const records = getMoves() || [],
      record = moveId ? records.find(item => item.id === moveId) : null;
    if (moveId && !record) {
      toast?.('This moving plan is no longer available.');
      return;
    }
    active?.billBindings?.forEach(binding => binding.clear());
    active?.draftBinding?.detach();
    const context = {
      councilId: getCouncilId?.() || record?.fromCouncil || 'newham',
      identityScope: getIdentityScope(),
      expected: record ? structuredClone(record) : null,
      record: record ? structuredClone(record) : null,
      busy: false
    };
    active = context;
    modal(
      record ? 'Your moving plan' : 'Plan a move',
      `<div id="moving-panel"></div>`
    );
    context.panel = document.querySelector('#moving-panel');
    render(context, records);
  }
  function storage(context) {
    return hasStorageConsent()
      ? '<p class="form-hint">Your existing encrypted workspace consent applies to this moving plan. Each save updates that workspace.</p>'
      : '<label class="checkbox-field"><input id="moving-storage" type="checkbox"> Save this plan and its linked tasks in my encrypted workspace so I can\
 resume later.</label><p class="form-hint">Leave this unticked to prepare in this tab only. Closing or reloading the app loses tab-only details.</p>';
  }
  function unchanged(context) {
    const form = context.panel.querySelector('#moving-details');
    return (
      !context.record ||
      [
        ...Object.keys(MOVING_DETAIL_LIMITS),
        ...MOVING_DATE_FIELDS,
        'tenure'
      ].every(
        key => form.elements[key].value === (context.record.details[key] || '')
      )
    );
  }
  function consent(context) {
    return (
      hasStorageConsent() ||
      Boolean(context.panel.querySelector('#moving-storage')?.checked)
    );
  }
  function candidateMoves(next) {
    const records = structuredClone(getMoves() || []),
      index = records.findIndex(item => item.id === next.id);
    if (index < 0) records.push(structuredClone(next));
    else records[index] = structuredClone(next);
    return records;
  }
  function formSnapshot(context) {
    return JSON.stringify(
      Array.from(context.panel.querySelectorAll('input,select,textarea'))
        .filter(item => !item.id?.startsWith('moving-import-'))
        .map(item => ({
          name: item.name || item.id || '',
          value: item.value,
          checked: !!item.checked
        }))
    );
  }
  function importFacts(details) {
    return `<dl>${Object.entries(details)
      .map(
        ([key, value]) =>
          `<dt>${escape(movingLabels[key] || key)}</dt><dd style="white-space:pre-wrap">\
${escape(typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value || 'Not recorded')}</dd>`
      )
      .join('')}</dl>`;
  }
  function reviewImport(context, next, records, ids) {
    if (!/^[a-f0-9]{64}$/.test(context.identityScope || '')) {
      context.panel.querySelector('#moving-error').textContent =
        'Sign in to Councilo and verify your workspace before importing histories. Your temporary answers remain in this tab.';
      return;
    }
    const revision = getWorkspaceRevision(),
      review = {
        next: structuredClone(next),
        records: structuredClone(records),
        ids: [...ids],
        revision,
        form: formSnapshot(context)
      };
    context.importReview = review;
    context.panel.querySelector('#moving-error').textContent = '';
    const host = context.panel.querySelector('#moving-import-review');
    host.innerHTML = `<section class="notice warning"><h3>Review the temporary moving history you are saving</h3><p>Destination: your signed-in Councilo\
 workspace, ID ending <strong>${escape(context.identityScope.slice(-8))}</strong>. This identifies the workspace, not a council account.</p><p>This saves all\
 ${escape(records.length)} moving plan(s) in this tab, their linked cases and your other current workspace entries to your signed-in Councilo account. Nothing\
 is sent to a council. The histories below are your own records, not independently verified council records.</p>${records
      .map(
        item =>
          `<article><h4>${escape(COUNCILS[item.fromCouncil].name)} → ${escape(COUNCILS[item.toCouncil].name)} · answers version ${escape(item.revision)}</h4>\
<p>Current review: ${item.reviewed ? 'reviewed by you' : 'not yet reviewed'} · Plan ID: ${escape(item.id)}</p>${importFacts(item.details)}${Object.entries(
            movingReportTracks(item)
          )
            .map(
              ([side, track]) =>
                `<h5>${side === 'benefits' ? 'Separate Newham Benefits' : side === 'outgoing' ? 'Outgoing' : 'Incoming'} history · personal check date\
 ${escape(track.checkDate || 'not recorded')}</h5>${track.entries.map(entry => `<p>${escape(entry.kind)} · ${escape(entry.recordedOn)} · answers version\
 ${escape(entry.detailsRevision)}<br>Reference: ${escape(entry.reference || 'not recorded')}<br>${escape(entry.note)}</p>\
${importFacts(entry.details)}`).join('') || '<p>No report history recorded.</p>'}`
            )
            .join(
              ''
            )}<h5>Follow-up records</h5>${importFacts(Object.fromEntries(Object.entries(item.followUps).filter(([key]) => key !== 'benefits')))}</article>`
      )
      .join(
        ''
      )}<label class="checkbox-field"><input id="moving-import-confirm" type="checkbox"> These are my records. I have reviewed every plan and history listed\
 above and want them saved to this signed-in Councilo account. I understand Councilo has not verified them with either council.</label><div class="button-row">\
<button id="moving-import-save" class="button primary" type="button">Save the reviewed histories securely</button><button id="moving-import-cancel"\
 class="button secondary" type="button">Keep preparing in this tab</button></div></section>`;
    host
      .querySelector('#moving-import-cancel')
      .addEventListener('click', () => {
        context.importReview = null;
        const choice = context.panel.querySelector('#moving-storage');
        if (choice) choice.checked = false;
        host.replaceChildren();
      });
    host
      .querySelector('#moving-import-save')
      .addEventListener('click', async () => {
        if (
          !current(context) ||
          context.busy ||
          context.importReview !== review
        )
          return;
        if (!host.querySelector('#moving-import-confirm').checked) {
          context.panel.querySelector('#moving-error').textContent =
            'Confirm that you reviewed these resident-recorded histories first.';
          return;
        }
        if (
          getWorkspaceRevision() !== review.revision ||
          formSnapshot(context) !== review.form ||
          JSON.stringify(candidateMoves(review.next)) !==
            JSON.stringify(review.records)
        ) {
          context.importReview = null;
          host.replaceChildren();
          context.panel.querySelector('#moving-error').textContent =
            'Your answers or saved workspace changed after this review. Your temporary entries remain here. Save again to review the updated histories.';
          return;
        }
        await save(context, review.next, review);
      });
    host.scrollIntoView?.({block: 'start'});
  }
  async function save(context, next, importReview = null) {
    if (!current(context) || context.busy) return false;
    const beforeDraftFlush = context.draftBinding
      ? formSnapshot(context)
      : null;
    if (context.draftBinding && !(await context.draftBinding.flush()))
      return false;
    if (
      !current(context) ||
      (context.draftBinding && beforeDraftFlush !== formSnapshot(context))
    ) {
      if (current(context))
        context.panel.querySelector('#moving-error').textContent =
          'Your typing changed while it was saving. Check the current answers and save again.';
      return false;
    }
    const storageConsent = consent(context),
      records = candidateMoves(next),
      ids = records
        .filter(
          item =>
            item.revision > 1 ||
            Object.values(movingReportTracks(item)).some(
              track => track.entries.length
            )
        )
        .map(item => item.id);
    if (storageConsent && !hasStorageConsent() && ids.length && !importReview) {
      reviewImport(context, next, records, ids);
      return false;
    }
    if (
      importReview &&
      (context.importReview !== importReview ||
        !storageConsent ||
        hasStorageConsent() ||
        getWorkspaceRevision() !== importReview.revision ||
        JSON.stringify(records) !== JSON.stringify(importReview.records))
    ) {
      context.panel.querySelector('#moving-error').textContent =
        'The history review changed. Your temporary entries remain here; review them again before saving.';
      return false;
    }
    context.busy = true;
    const controls = Array.from(
      context.panel.querySelectorAll('button,input,select,textarea')
    );
    controls.forEach(item => (item.disabled = true));
    try {
      const result = await onSave(next, {
        storageConsent,
        identityScope: context.identityScope,
        expectedRecord: context.expected
          ? structuredClone(context.expected)
          : null,
        ...(context.draftBinding
          ? {formDraft: context.draftBinding.metadata()}
          : {}),
        ...(importReview
          ? {
              historyConsent: true,
              reviewedMoveIds: [...importReview.ids],
              reviewedMovingRecords: structuredClone(importReview.records),
              expectedWorkspaceRevision: importReview.revision
            }
          : {})
      });
      if (!current(context)) return false;
      if (result === false)
        throw new Error(
          'The moving plan was not saved. Your entered answers are still here.'
        );
      context.importReview = null;
      context.expected = structuredClone(next);
      context.record = structuredClone(next);
      render(context);
      toast?.(
        storageConsent
          ? 'Moving plan saved. Nothing has been sent to either council.'
          : 'Moving plan prepared in this tab only. Nothing has been sent.'
      );
      return true;
    } catch (error) {
      if (current(context))
        context.panel.querySelector('#moving-error').textContent =
          error.message || 'Could not save this moving plan.';
      return false;
    } finally {
      context.busy = false;
      if (current(context)) controls.forEach(item => (item.disabled = false));
    }
  }
  function render(context, records = []) {
    context.billBindings?.forEach(binding => binding.clear());
    context.billBindings = [];
    context.draftBinding?.detach();
    context.draftBinding = null;
    context.importReview = null;
    const record = context.record,
      details =
        record?.details ||
        createMovingRecord(
          {
            id: crypto.randomUUID(),
            fromCouncil: 'newham',
            toCouncil: 'southwark'
          },
          getProfile?.() || {}
        ).details;
    context.panel.innerHTML = `<p>One set of answers, separate outgoing and incoming checks. Saving here does not notify a council, transfer liability or close\
 an account.</p>${record && record.fromCouncil === record.toCouncil ? '<p class="notice">This is a move within one borough. One council moving form may cover\
 both addresses; do not submit the same report twice. Record the same genuine report or acknowledgement against both checks where it covers both.</p>' : ''}
   ${!record && records.length ? `<section><h3>Resume a saved plan</h3>${records.map(item => `<button class="button secondary" type="button"\
 data-resume="${escape(item.id)}">${escape(COUNCILS[item.fromCouncil].name)} → ${escape(COUNCILS[item.toCouncil].name)} ·\
 ${escape(item.details.moveInDate || 'Date not added')}</button>`).join('')}</section>` : ''}
   ${record ? `<p class="notice ${record.reviewed ? '' : 'warning'}">${record.reviewed ? 'Current answers reviewed. Use the relevant council moving route, then\
 record which outgoing and incoming checks it covers below.' : 'Current answers need review before you record a report.'}</p>` : ''}
   <div id="moving-error" role="alert"></div><div id="moving-import-review"></div>
   ${formDrafts ? '<div id="moving-draft-status"></div>' : ''}<form id="moving-details" class="form-grid"><details id="moving-address-step" class="full-width"\
 open><summary>1. Where are you moving?</summary><div class="form-grid">
   <label class="field">Council you are leaving<select name="fromCouncil" ${record ? 'disabled' : ''}>${movingOptions(
     [
       ['newham', 'Newham'],
       ['southwark', 'Southwark']
     ],
     record?.fromCouncil || 'newham'
   )}</select></label>
   <label class="field">Council you are moving to<select name="toCouncil" ${record ? 'disabled' : ''}>${movingOptions(
     [
       ['newham', 'Newham'],
       ['southwark', 'Southwark']
     ],
     record?.toCouncil || 'southwark'
   )}</select></label>
   <p class="form-hint full-width">Choose the same council for a move within a borough. Only Newham and Southwark are supported. Keep moving dates separate\
 from tenancy or ownership dates; the council decides liability.</p>
   ${['oldAddress', 'newAddress'].map(key => `<label class="field">${escape(movingLabels[key])}<input name="${escape(key)}"\
 maxlength="${escape(MOVING_DETAIL_LIMITS[key])}" value="${escape(details[key] || '')}"></label>`).join('')}
   ${billAutofill ? '<div class="full-width" id="moving-old-bill"></div><div class="full-width" id="moving-new-bill"></div>' : ''}<button\
 id="moving-next-dates" class="button secondary full-width" type="button">Continue to moving dates</button></div></details>
   <details id="moving-date-step" class="full-width"><summary>2. Moving dates and housing arrangement</summary><div class="form-grid">
   ${['moveOutDate', 'moveInDate'].map(key => `<label class="field">${escape(movingLabels[key])}<input name="${escape(key)}" type="date"\
 value="${escape(details[key])}"></label>`).join('')}
   <label class="field">Housing arrangement<select name="tenure">${movingOptions(
     [
       ['unknown', 'Not sure / prefer not to say'],
       ['tenant', 'Tenant'],
       ['owner', 'Owner'],
       ['individual', 'Individual room tenancy / unclear liability']
     ],
     details.tenure
   )}</select></label>
   <details class="full-width"><summary>Tenancy or ownership dates, if known</summary><p>These may differ from when you actually move. Keep the original dates;\
 the council decides liability.</p><div class="form-grid">${MOVING_DATE_FIELDS.filter(
     key => !['moveOutDate', 'moveInDate'].includes(key)
   )
     .map(
       key =>
         `<label class="field">${escape(movingLabels[key])}<input name="${escape(key)}" type="date" value="${escape(details[key])}"></label>`
     )
     .join('')}</div></details>
   <button id="moving-next-extra" class="button secondary full-width" type="button">Continue to optional details</button></div></details>
   <details id="moving-extra-step" class="full-width"><summary>3. Contact details, postcodes and account references (optional)</summary><div class="form-grid">
   ${Object.entries(MOVING_DETAIL_LIMITS)
     .filter(
       ([key]) =>
         !MOVING_REFERENCE_FIELDS.includes(key) &&
         !['oldAddress', 'newAddress'].includes(key)
     )
     .map(
       ([key, max]) =>
         `<label class="field">${escape(movingLabels[key])}<input name="${escape(key)}" maxlength="${escape(max)}" value="${escape(details[key] || '')}"\
 ${key === 'email' ? 'type="email"' : ''}></label>`
     )
     .join('')}
   <section class="full-width"><h4>Account references for each property</h4><p>These are council tax account numbers, not report or acknowledgement references.\
 Leave them blank if unknown. Changing borough or address does not transfer an account number.</p>${['old', 'new'].map(side => `<label class="field">\
${side === 'old' ? 'Account for the address you are leaving' : 'Account for the address you are moving to'}<input name="${escape(side)}AccountReference"\
 maxlength="30" autocomplete="off" value="${escape(details[side + 'AccountReference'] || '')}"></label>${getSavedReference ? `<button type="button"\
 class="button secondary" data-reference-side="${escape(side)}">Review a saved reference for this ${side === 'old' ? 'old' : 'new'} address</button>` : ''}<div\
 data-reference-preview="${escape(side)}" aria-live="polite"></div>`).join('')}</section>
   </div></details>
   <p class="form-hint full-width">Leave unknown details blank and check your documents. Never add council passwords, PINs or payment-card details. Changing\
 previously reported answers creates correction work and retains the original reported answers.</p>
   ${!record ? '<label class="checkbox-field full-width"><input name="initialReviewed" type="checkbox"> I have checked both addresses and moving dates; mark\
 these answers reviewed.</label>' : ''}
   <div class="full-width">${storage(context)}</div><button class="button primary full-width" type="submit">${record ? 'Save changed answers' : 'Save my moving\
 plan'}</button></form>
   <div id="moving-council-guidance">${movingGuidanceMarkup([record?.fromCouncil || 'newham', record?.toCouncil || 'southwark'])}</div>
   ${
     record
       ? `<section><h3>Confirm your current answers</h3><p>Saving changed answers clears this review. Check both addresses and actual moving dates, then\
 confirm below. Unknown tenancy or ownership dates remain unknown.</p><label class="checkbox-field"><input type="checkbox" id="moving-reviewed"> I have checked\
 the current saved answers above.</label><button class="button secondary" id="moving-confirm" type="button">Confirm this review</button></section>
   ${['outgoing', 'incoming'].map(side => legHTML(record, side)).join('')}${benefitsHTML(record)}${followHTML(record)}`
       : ''
   }`;
    context.panel
      .querySelectorAll('[data-resume]')
      .forEach(button =>
        button.addEventListener('click', () => open(button.dataset.resume))
      );
    wireReferences(context);
    const councilForm = context.panel.querySelector('#moving-details');
    if (billAutofill) {
      const mountBills = () => {
        context.billBindings?.forEach(binding => binding.clear());
        context.billBindings = [];
        for (const side of ['old', 'new']) {
          const councilKey = side === 'old' ? 'fromCouncil' : 'toCouncil',
            sourceCouncil = councilForm.elements[councilKey].value,
            targets = [
              {
                field: side + 'Address',
                label:
                  side === 'old'
                    ? 'Address you are leaving'
                    : 'Address you are moving to',
                source: 'propertyAddress',
                maxLength: 300
              },
              {
                field: side + 'Postcode',
                label: side + ' property postcode',
                source: 'propertyPostcode',
                maxLength: 12
              },
              {
                field: side + 'AccountReference',
                label: side + ' property account reference',
                source: 'accountReference',
                maxLength: 30
              },
              {
                field: 'fullName',
                label: 'Your individual name',
                source: 'individualName',
                maxLength: 120
              },
              {
                field: 'email',
                label: 'Email address',
                source: 'email',
                maxLength: 254
              },
              {
                field: 'phone',
                label: 'Mobile telephone',
                source: 'mobilePhone',
                maxLength: 32
              },
              {
                field: 'phone',
                label: 'Home telephone',
                source: 'homePhone',
                maxLength: 32
              }
            ];
          const live = () =>
            current(context) &&
            !context.busy &&
            context.panel.querySelector('#moving-details') === councilForm &&
            councilForm.elements[councilKey].value === sourceCouncil;
          context.billBindings.push(
            billAutofill.bind({
              host: context.panel.querySelector('#moving-' + side + '-bill'),
              councilId: sourceCouncil,
              label:
                side === 'old'
                  ? 'Use a bill for the property you are leaving.'
                  : 'Use a bill for the property you are moving to. Dates are never copied from a bill.',
              targets,
              isCurrent: live,
              read: () => ({
                ...Object.fromEntries(
                  targets.map(t => [
                    t.field,
                    councilForm.elements[t.field].value
                  ])
                ),
                __form: JSON.stringify(
                  Array.from(
                    councilForm.querySelectorAll('input,select,textarea')
                  )
                    .filter(n => n.name || n.id)
                    .map(n => [n.name, n.value, !!n.checked])
                )
              }),
              apply: updates => {
                if (
                  !live() ||
                  Object.entries(updates).some(
                    ([key, value]) =>
                      !targets.some(
                        t =>
                          t.field === key &&
                          typeof value === 'string' &&
                          value.length <= t.maxLength
                      )
                  )
                )
                  return false;
                context.referenceDraftChanged?.();
                for (const [key, value] of Object.entries(updates))
                  councilForm.elements[key].value = value;
                if (councilForm.elements.initialReviewed)
                  councilForm.elements.initialReviewed.checked = false;
                const review = context.panel.querySelector('#moving-reviewed');
                if (review) review.checked = false;
                for (const key of Object.keys(updates))
                  councilForm.elements[key].dispatchEvent(
                    new Event('input', {bubbles: true})
                  );
                return true;
              }
            })
          );
        }
      };
      mountBills();
      for (const key of ['fromCouncil', 'toCouncil'])
        councilForm.elements[key].addEventListener('change', mountBills);
    }

    if (formDrafts) {
      const keys = [
        ...Object.keys(MOVING_DETAIL_LIMITS),
        ...MOVING_DATE_FIELDS,
        'tenure',
        'fromCouncil',
        'toCouncil'
      ];
      context.draftBinding = formDrafts.bind({
        kind: 'moving',
        councilId: context.councilId,
        recordId: record?.id || '',
        baseRecord: context.expected,
        host: context.panel.querySelector('#moving-draft-status'),
        isCurrent: () => current(context),
        read: () =>
          Object.fromEntries(
            keys.map(key => [key, councilForm.elements[key].value])
          ),
        restore: fields => {
          if (
            !current(context) ||
            context.busy ||
            (record &&
              (fields.fromCouncil !== record.fromCouncil ||
                fields.toCouncil !== record.toCouncil))
          )
            return false;
          context.referenceDraftChanged?.();
          for (const key of keys) councilForm.elements[key].value = fields[key];
          if (councilForm.elements.initialReviewed)
            councilForm.elements.initialReviewed.checked = false;
          const reviewed = context.panel.querySelector('#moving-reviewed');
          if (reviewed) reviewed.checked = false;
          context.panel.querySelector('#moving-council-guidance').innerHTML =
            movingGuidanceMarkup([fields.fromCouncil, fields.toCouncil]);
          return true;
        }
      });
      for (const key of keys) {
        councilForm.elements[key].dataset ??= {};
        councilForm.elements[key].dataset.formDraftField = '';
      }
      const draftChanged = event => {
        if (keys.includes(event.target.name)) context.draftBinding.changed();
      };
      councilForm.addEventListener('input', draftChanged);
      councilForm.addEventListener('change', draftChanged);
      councilForm.addEventListener('focusout', () => {
        void context.draftBinding?.flush();
      });
    }
    context.panel
      .querySelector('#moving-next-dates')
      .addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        context.panel.querySelector('#moving-address-step').open = false;
        context.panel.querySelector('#moving-date-step').open = true;
        councilForm.elements.moveOutDate.focus?.();
      });
    context.panel
      .querySelector('#moving-next-extra')
      .addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        context.panel.querySelector('#moving-date-step').open = false;
        context.panel.querySelector('#moving-extra-step').open = true;
        councilForm.elements.fullName.focus?.();
      });
    // Browsers cannot focus invalid controls inside closed disclosures. Reveal their section first.
    councilForm.addEventListener(
      'invalid',
      event => {
        let parent = event.target?.parentElement;
        while (parent && parent !== councilForm) {
          if (parent.tagName === 'DETAILS') parent.open = true;
          parent = parent.parentElement;
        }
      },
      true
    );
    for (const name of ['fromCouncil', 'toCouncil'])
      councilForm.elements[name].addEventListener('change', () => {
        if (current(context) && !context.busy)
          context.panel.querySelector('#moving-council-guidance').innerHTML =
            movingGuidanceMarkup([
              councilForm.elements.fromCouncil.value,
              councilForm.elements.toCouncil.value
            ]);
      });
    context.panel
      .querySelector('#moving-details')
      .addEventListener('submit', async event => {
        event.preventDefault();
        if (!current(context) || context.busy || !event.target.reportValidity())
          return;
        const form = event.target,
          answers = Object.fromEntries(
            [
              ...Object.keys(MOVING_DETAIL_LIMITS),
              ...MOVING_DATE_FIELDS,
              'tenure'
            ].map(key => [key, form.elements[key].value])
          );
        if (record)
          for (const key of MOVING_REFERENCE_FIELDS)
            if (!answers[key] && !Object.hasOwn(record.details, key))
              delete answers[key];
        try {
          let next = record
            ? updateMovingDetails(record, answers)
            : createMovingRecord({
                id: crypto.randomUUID(),
                fromCouncil: form.elements.fromCouncil.value,
                toCouncil: form.elements.toCouncil.value,
                details: answers
              });
          if (!record && form.elements.initialReviewed.checked)
            next = reviewMovingDetails(next);
          await save(context, next);
        } catch (error) {
          context.panel.querySelector('#moving-address-step').open = true;
          context.panel.querySelector('#moving-date-step').open = true;
          context.panel.querySelector('#moving-error').textContent =
            error.message;
        }
      });
    if (!record) return;
    context.panel
      .querySelector('#moving-confirm')
      .addEventListener('click', async () => {
        if (
          !current(context) ||
          !context.panel.querySelector('#moving-reviewed').checked
        ) {
          context.panel.querySelector('#moving-error').textContent =
            'Check the review confirmation first.';
          return;
        }
        // Do not confirm stale saved facts while different values remain in the form.
        const form = context.panel.querySelector('#moving-details');
        if (
          [
            ...Object.keys(MOVING_DETAIL_LIMITS),
            ...MOVING_DATE_FIELDS,
            'tenure'
          ].some(
            key => form.elements[key].value !== (record.details[key] || '')
          )
        ) {
          context.panel.querySelector('#moving-error').textContent =
            'Save your changed answers before confirming the review.';
          return;
        }
        try {
          await save(context, reviewMovingDetails(record));
        } catch (error) {
          context.panel.querySelector('#moving-error').textContent =
            error.message;
        }
      });
    context.panel.querySelectorAll('[data-moving-helper]').forEach(button =>
      button.addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        if (!unchanged(context)) {
          context.panel.querySelector('#moving-error').textContent =
            'Save and review your changed answers before opening the helper.';
          return;
        }
        if (!record.reviewed) {
          context.panel.querySelector('#moving-error').textContent =
            'Review the saved moving answers first.';
          return;
        }
        onOpenHelper?.({
          moveId: record.id,
          revision: record.revision,
          side: button.dataset.movingHelper,
          identityScope: context.identityScope,
          expectedRecord: structuredClone(context.expected)
        });
      })
    );
    context.panel.querySelectorAll('[data-outcome]').forEach(form =>
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!current(context) || context.busy || !form.reportValidity()) return;
        if (!unchanged(context)) {
          context.panel.querySelector('#moving-error').textContent =
            'Save your changed answers before recording an outcome.';
          return;
        }
        try {
          const next = recordMovingOutcome(record, form.dataset.outcome, {
            id: crypto.randomUUID(),
            kind: form.elements.kind.value,
            recordedOn: form.elements.recordedOn.value,
            reference: form.elements.reference.value,
            note: form.elements.note.value
          });
          await save(context, next);
        } catch (error) {
          context.panel.querySelector('#moving-error').textContent =
            error.message;
        }
      })
    );
    context.panel.querySelectorAll('[data-check]').forEach(form =>
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!current(context) || !form.reportValidity()) return;
        if (!unchanged(context)) {
          context.panel.querySelector('#moving-error').textContent =
            'Save your changed answers first.';
          return;
        }
        const next = structuredClone(record);
        movingReportTracks(next)[form.dataset.check].checkDate =
          form.elements.checkDate.value;
        await save(context, next);
      })
    );
    context.panel
      .querySelector('#moving-followups')
      .addEventListener('submit', async event => {
        event.preventDefault();
        const form = event.target;
        if (!current(context) || !form.reportValidity()) return;
        if (!unchanged(context)) {
          context.panel.querySelector('#moving-error').textContent =
            'Save your changed answers first.';
          return;
        }
        const next = structuredClone(record);
        next.followUps = {
          ...record.followUps,
          finalBillReceived: form.elements.finalBillReceived.checked,
          firstBillReceived: form.elements.firstBillReceived.checked,
          emailBilling: form.elements.emailBilling.value,
          refundReview: form.elements.refundReview.value,
          notes: form.elements.notes.value
        };
        await save(context, next);
      });
    context.panel
      .querySelector('#moving-benefits-add')
      ?.addEventListener('click', async () => {
        if (!current(context) || context.busy) return;
        if (!unchanged(context)) {
          context.panel.querySelector('#moving-error').textContent =
            'Save your changed answers first.';
          return;
        }
        try {
          await save(context, enableMovingBenefits(record));
        } catch (error) {
          if (current(context))
            context.panel.querySelector('#moving-error').textContent =
              error.message;
        }
      });
    context.panel
      .querySelector('#moving-refund')
      ?.addEventListener('click', () => {
        if (current(context) && !context.busy)
          onRefund?.({councilId: record.fromCouncil, moveId: record.id});
      });
  }
  function wireReferences(context) {
    const form = context.panel.querySelector('#moving-details'),
      token = {};
    context.referenceToken = token;
    let edits = 0;
    const stillHere = () =>
      current(context) &&
      context.referenceToken === token &&
      context.panel.querySelector('#moving-details') === form;
    const edited = event => {
      if (event?.target?.closest?.('[data-reference-preview]')) return;
      edits++;
      context.panel
        .querySelectorAll('[data-reference-preview]')
        .forEach(node => node.replaceChildren());
    };
    context.referenceDraftChanged = () => edited();
    form.addEventListener('input', edited);
    form.addEventListener('change', edited);
    const target = side => ({
      councilId:
        form.elements[side === 'old' ? 'fromCouncil' : 'toCouncil'].value,
      address: form.elements[side + 'Address'].value,
      postcode: form.elements[side + 'Postcode'].value,
      reference: form.elements[side + 'AccountReference'].value
    });
    const validResult = (value, councilId) =>
      value &&
      value.identityScope === context.identityScope &&
      value.councilId === councilId &&
      typeof value.revision === 'string' &&
      /^[A-Za-z0-9._:-]{1,128}$/.test(value.revision) &&
      ['address', 'postcode', 'accountReference'].every(
        key =>
          typeof value[key] === 'string' &&
          value[key].length <=
            {address: 300, postcode: 12, accountReference: 30}[key] &&
          !(
            key === 'address'
              ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
              : /[\u0000-\u001f\u007f]/
          ).test(value[key])
      ) &&
      value.accountReference.trim();
    context.panel.querySelectorAll('[data-reference-side]').forEach(button =>
      button.addEventListener('click', async () => {
        if (!stillHere() || context.busy || button.disabled) return;
        const side = button.dataset.referenceSide,
          host = context.panel.querySelector(
            `[data-reference-preview="${side}"]`
          ),
          destination = target(side),
          generation = edits;
        const fresh = () =>
          stillHere() &&
          !context.busy &&
          edits === generation &&
          JSON.stringify(target(side)) === JSON.stringify(destination);
        if (!/^[a-f0-9]{64}$/.test(context.identityScope || '')) {
          host.textContent =
            'Sign in to Councilo before reading saved references. You can enter a known account number manually.';
          return;
        }
        if (!destination.address.trim()) {
          host.textContent =
            'Add this property address before choosing a saved reference.';
          return;
        }
        if (destination.reference) {
          host.textContent =
            'Your entered reference has been kept. Remove it yourself before reviewing a different saved reference.';
          return;
        }
        button.disabled = true;
        host.textContent =
          'Checking the saved reference for this council. Nothing has been copied.';
        try {
          const value = await getSavedReference({
            councilId: destination.councilId,
            identityScope: context.identityScope
          });
          if (!fresh()) return;
          if (!value) {
            host.textContent =
              'No saved reference was found for this council. Leave the field blank or enter the account number from the bill for this property.';
            return;
          }
          if (!validResult(value, destination.councilId))
            throw new Error(
              'The saved reference could not be verified. Nothing was copied.'
            );
          const reviewed = structuredClone(value);
          host.innerHTML = `<div class="notice"><h5>Check this account belongs to this property</h5><p>Council: <strong>\
${escape(COUNCILS[destination.councilId].name)}</strong><br>Moving-plan address: ${escape(destination.address)} ${escape(destination.postcode)}<br>Saved\
 profile address: ${escape(value.address || 'Not recorded')} ${escape(value.postcode)}<br>Saved account reference: <strong>\
${escape(value.accountReference)}</strong></p><p>Matching the borough does not prove this is the right property account. If the saved address is missing or\
 different, check the bill yourself; Councilo cannot establish the match.</p><label class="checkbox-field"><input type="checkbox" data-reference-confirm> I\
 checked the council bill or account and confirm this reference belongs to the moving-plan address shown above.</label><button class="button secondary"\
 type="button" data-reference-apply>Copy this confirmed reference</button><p data-reference-status role="status"></p></div>`;
          const checkbox = host.querySelector('[data-reference-confirm]'),
            apply = host.querySelector('[data-reference-apply]'),
            status = host.querySelector('[data-reference-status]');
          apply.addEventListener('click', async () => {
            if (!fresh() || apply.disabled) return;
            if (!checkbox.checked) {
              status.textContent =
                'Confirm which property this reference belongs to before copying it.';
              return;
            }
            apply.disabled = true;
            checkbox.disabled = true;
            try {
              const checked = await getSavedReference({
                councilId: destination.councilId,
                identityScope: context.identityScope
              });
              if (!fresh()) return;
              if (
                !validResult(checked, destination.councilId) ||
                JSON.stringify(checked) !== JSON.stringify(reviewed)
              )
                throw new Error(
                  'The saved reference or its permission changed. Review it again; nothing was copied.'
                );
              form.elements[side + 'AccountReference'].value =
                checked.accountReference;
              form.elements[side + 'AccountReference'].dispatchEvent(
                new Event('input', {bubbles: true})
              );
              host.textContent =
                'Reference copied for your review. Save the moving answers to keep it. No council form was filled or submitted.';
            } catch (error) {
              if (fresh())
                status.textContent =
                  error.message ||
                  'Saved details could not be checked. Nothing was copied.';
            } finally {
              if (fresh()) {
                apply.disabled = false;
                checkbox.disabled = false;
              }
            }
          });
        } catch (error) {
          if (fresh())
            host.textContent =
              error.message ||
              'Saved references are unavailable. Nothing was copied.';
        } finally {
          if (stillHere()) button.disabled = false;
        }
      })
    );
  }
  function legHTML(record, side) {
    const state = movingLegState(record, side, COUNCILS),
      council = COUNCILS[state.councilId],
      leg = record.legs[side],
      last = state.last,
      timing = movingHelperTiming(record, side, council.verifiedRules);
    return `<section class="card"><h3>${side === 'outgoing' ? 'Leaving' : 'Arriving in'} ${escape(council.name)}</h3>
   ${side === 'outgoing' && timing.oldStep ? `<div class="notice warning"><strong>Handle leaving the old address separately from the later move-in.</strong><p>\
Do not wait until the incoming form window (${escape(timing.incoming.available)}) to deal with this old address.${state.deadline ? ` The outgoing reporting\
 window ends ${escape(state.deadline)}${state.overdue ? ' and has passed' : ''}.` : ''} ${state.waiting ? `The configured outgoing form window starts\
 ${escape(state.available)}; ask the council now about reporting the separate dates.` : 'Contact the council now about your move-out and ask how to report it\
 while the future move-in step is waiting.'}</p>${movingLink(council.contact, 'Contact ' + council.name + ' about the old address')}<p>Opening this official\
 contact route does not notify the council or prove a separate form is available. Record any real report or acknowledgement below.</p></div>` : ''}
   <p>${escape(council.verifiedRules.moving)}</p>${movingLink(council.moving, 'Open ' + council.name + ' moving\
 guidance')}${onOpenHelper && !(record.fromCouncil === record.toCouncil && side === 'incoming') ? `<button type="button" class="button secondary"\
 data-moving-helper="${side}">Review saved answers for ${escape(council.name)}’s form helper</button><p class="form-hint">A linked helper run requires this\
 plan to be securely saved and reviewed. You choose form-entry permission separately. Unsupported details remain available for you to enter yourself.</p>` : ''}
   <p class="form-hint">Guidance checked ${escape(council.sources.find(source => source.url === council.moving)?.checked || 'date not recorded')}. Check the\
 current council page before acting.</p>
   ${state.waiting ? `<p class="notice warning">Saved waiting step for this ${side === 'incoming' ? 'incoming' : 'outgoing'} leg: the configured form window\
 starts ${state.available}.${side === 'incoming' && timing.oldStep ? ' This does not delay the separate old-address step above.' : ''} This is a date to return\
 and check, not permission to submit or a promise of a reminder.</p>` : ''}
   ${state.deadline ? `<p class="notice ${state.overdue ? 'warning' : ''}">Published reporting window: ${state.deadline}${state.overdue ? ' has passed; check\
 the council’s guidance promptly' : ''}. This is separate from your personal check date and does not determine liability.</p>` : ''}
   <p><strong>${state.correctionRequired ? 'Correction needed — your saved answers differ from the latest recorded report.' : state.acknowledged ? 'Council\
 acknowledgement recorded by you.' : state.reported ? 'Report recorded by you; council acknowledgement not recorded.' : 'No report recorded.'}</strong></p>
   ${state.correctionRequired ? `<p>Original move-out: ${escape(last.details.moveOutDate || 'unknown')}; current:\
 ${escape(record.details.moveOutDate || 'unknown')}. Original move-in: ${escape(last.details.moveInDate || 'unknown')}; current:\
 ${escape(record.details.moveInDate || 'unknown')}. All original answers remain in history.</p>` : ''}
   <form class="form-grid" data-outcome="${side}"><h4 class="full-width">Record what actually happened</h4><label class="field">Outcome<select name="kind">\
${movingOptions(
     [
       ['reported', 'I reported the move myself'],
       ['correction-reported', 'I reported corrected details myself'],
       ['acknowledged', 'The council acknowledged my recorded report']
     ],
     state.correctionRequired ? 'correction-reported' : 'reported'
   )}</select></label><label class="field">Date it happened<input name="recordedOn" type="date" max="${movingToday()}" value="${movingToday()}" required>\
</label><label class="field">Report or acknowledgement reference, if provided<input name="reference" maxlength="80"></label><label class="field">What was\
 reported / acknowledged<textarea name="note" maxlength="1000"></textarea></label><label class="checkbox-field full-width"><input type="checkbox" required> I\
 confirm this happened outside Councilo. An acknowledgement is not a liability decision.</label><button type="submit" class="button secondary">Record this\
 outcome</button></form>
   <form class="form-grid" data-check="${side}"><label class="field">My own date to check progress<input name="checkDate" type="date" value="${leg.checkDate}">\
</label><button class="button secondary" type="submit">Save my check date</button><p class="form-hint full-width">A saved date alone does not send a\
 notification. Enable case reminders separately on your device.</p></form>
   <details><summary>Report history (${leg.entries.length})</summary>${
     leg.entries.length
       ? leg.entries
           .map(
             entry =>
               `<article><h4>${escape(entry.kind)} · ${entry.recordedOn}</h4><p>Reference: ${escape(entry.reference || 'not provided')}.\
 ${escape(entry.note)}</p><p>Answers version ${entry.detailsRevision}</p><dl>${Object.entries(
                 entry.details
               )
                 .map(
                   ([key, value]) =>
                     `<dt>${escape(movingLabels[key] || key)}</dt><dd>${escape(typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value || 'Not\
 recorded')}</dd>`
                 )
                 .join('')}</dl></article>`
           )
           .join('')
       : '<p>No reports or acknowledgements recorded.</p>'
   }</details></section>`;
  }
  function benefitsHTML(record) {
    if (![record.fromCouncil, record.toCouncil].includes('newham')) return '';
    const track = record.followUps.benefits,
      guide = COUNCILS.newham.movingGuidance,
      links = (guide?.links || []).filter(link =>
        /Housing Benefit|CTR change/.test(link.label)
      );
    const intro = `<h3>Separate Newham Benefits report (optional)</h3><p>If you receive Housing Benefit or Council Tax Reduction, check the separate Benefits\
 reporting instructions. A Council Tax report or acknowledgement does not notify Benefits. Do not enter income, savings, health information or benefit evidence\
 here.</p>${links.map(link => movingLink(link.url, link.label)).join('')}<p>Opening guidance does not report anything. This records your own actions and\
 acknowledgement only, not benefit entitlement, payment or Council Tax liability.</p>`;
    if (!track)
      return `<section class="card">${intro}<button type="button" id="moving-benefits-add" class="button secondary">Add a separate Benefits follow-up</button>\
</section>`;
    const last = track.entries.at(-1),
      changed =
        last &&
        !movingReportedDetailsSame(
          last.details,
          record.details,
          record,
          'benefits'
        );
    return `<section class="card">${intro}<p class="notice">${changed ? 'Current moving answers differ from the Benefits report. Check whether a correction is\
 needed.' : last?.kind === 'acknowledged' ? 'Benefits acknowledgement recorded by you. Only acknowledgement tracking is complete; no award or account closure\
 is inferred.' : last ? 'Separate Benefits report recorded; acknowledgement not recorded.' : 'No separate Benefits report recorded.'}</p>
  <form class="form-grid" data-outcome="benefits"><label class="field">What actually happened?<select name="kind">${movingOptions(
    [
      ['reported', 'I reported the move to Benefits myself'],
      ['correction-reported', 'I reported corrected details to Benefits'],
      ['acknowledged', 'Benefits acknowledged my separate report']
    ],
    changed ? 'correction-reported' : 'reported'
  )}</select></label><label class="field">Date it happened<input name="recordedOn" type="date" max="${movingToday()}" required></label><label class="field">\
Benefits report / acknowledgement reference (optional)<input name="reference" maxlength="80"></label><label class="field">Short report or acknowledgement note\
 — no benefit evidence<textarea name="note" maxlength="1000"></textarea></label><label class="checkbox-field"><input type="checkbox" required> This happened\
 outside Councilo and concerns the separate Benefits report.</label><button class="button secondary">Record Benefits outcome</button></form>
  <form class="form-grid" data-check="benefits"><label class="field">My next Benefits check date<input name="checkDate" type="date"\
 value="${escape(track.checkDate)}"></label><button class="button secondary">Save Benefits check date</button><p>A personal check date is not a council\
 deadline or enabled notification.</p></form><details><summary>Separate Benefits history (${track.entries.length})</summary>\
${track.entries.map(entry => `<article><h4>${escape(entry.kind)} · ${escape(entry.recordedOn)}</h4><p>Reference: ${escape(entry.reference || 'not provided')} ·\
 ${escape(entry.note)}</p><p>Moving answers version ${entry.detailsRevision}</p>${importFacts(entry.details)}</article>`).join('') || '<p>No Benefits outcomes\
 recorded.</p>'}</details></section>`;
  }
  function followHTML(record) {
    const follow = record.followUps;
    return `<section><h3>After reporting the move</h3><p>Check each outcome independently. Neither council’s account is automatically transferred, paid off or\
 refunded.</p><form id="moving-followups" class="form-grid"><label class="checkbox-field full-width"><input name="finalBillReceived" type="checkbox"\
 ${follow.finalBillReceived ? 'checked' : ''}> I received and reviewed the old council’s final bill.</label><label class="checkbox-field full-width"><input\
 name="firstBillReceived" type="checkbox" ${follow.firstBillReceived ? 'checked' : ''}> I received and reviewed the new council’s first bill.</label><label\
 class="field">Email billing at the new council<select name="emailBilling">${movingOptions(
      [
        ['not-requested', 'Not requested'],
        ['requested', 'I requested it; confirmation not received'],
        ['confirmed', 'I received confirmation myself']
      ],
      follow.emailBilling
    )}</select></label><label class="field">Old council credit / refund check<select name="refundReview">${movingOptions(
      [
        ['not-checked', 'Not checked — no credit assumed'],
        ['check-needed', 'I need to check a possible credit'],
        ['not-needed', 'I checked; no refund follow-up needed']
      ],
      follow.refundReview
    )}</select></label><label class="field full-width">Follow-up notes<textarea name="notes" maxlength="1000">${escape(follow.notes)}</textarea></label><p\
 class="form-hint full-width">Keep checking your post, even after switching to email bills. A possible credit needs separate evidence; do not request it\
 twice.</p><button class="button secondary" type="submit">Save these follow-up outcomes</button></form>${onRefund ? '<button class="button secondary"\
 id="moving-refund" type="button">Check the old council’s refund route</button>' : ''}</section>`;
  }
  return {open, clear};
}
