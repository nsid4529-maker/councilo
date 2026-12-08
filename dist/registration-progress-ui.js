import {escapeHTML as escape, today} from './model.js';
import {
  REGISTRATION_EVENTS,
  freshRegistrationProgress,
  isValidRegistrationProgress,
  updateRegistrationProgress,
  appendRegistrationEvent,
  registrationMovingSource,
  registrationChaseDraft,
  registrationProgressCanFinish,
  registrationProgressCase
} from './registration-progress.js';
const registrationLink = (route, fallback) => {
  try {
    const url = new URL(route?.url || fallback);
    return url.protocol === 'https:'
      ? `<a class="button secondary" href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">${escape(route?.label || 'Contact Council Tax')}<span\
 class="sr-only"> (opens council website)</span></a>`
      : '';
  } catch {
    return '';
  }
};
export function initRegistrationProgress({
  modal,
  billAutofill,
  council,
  getIdentityScope,
  getMoves = () => [],
  getSessionEpoch = () => undefined,
  hasStorageConsent = () => false,
  onSave,
  toast
}) {
  let active = null;
  const sameSession = (c) =>
    active === c &&
    c.panel.isConnected &&
    c.councilId === council().id &&
    c.scope === getIdentityScope() &&
    c.sessionEpoch === getSessionEpoch();
  const current = (c) =>
    sameSession(c) && c.expectedStorageConsent === hasStorageConsent();
  function clear() {
    active?.billBinding?.clear();
    active?.panel?.replaceChildren();
    active = null;
  }
  function open(existing = null) {
    const selected = council(),
      scope = getIdentityScope();
    if (
      !['newham', 'southwark'].includes(selected.id) ||
      (scope !== null && !/^[a-f0-9]{64}$/.test(scope || ''))
    )
      return false;
    if (
      existing &&
      (existing.type !== 'registration' ||
        (existing.registrationProgress &&
          (!isValidRegistrationProgress(existing.registrationProgress) ||
            existing.registrationProgress.councilId !== selected.id)))
    ) {
      toast?.('Open the registration case in its council workspace.');
      return false;
    }
    const value = existing?.registrationProgress
      ? structuredClone(existing.registrationProgress)
      : freshRegistrationProgress(selected.id);
    if (existing && !existing.registrationProgress)
      value.checkDate =
        existing.checkDate ||
        (existing.dateKind === 'check' || !existing.dateKind
          ? existing.due
          : '') ||
        '';
    clear();
    const c = {
      scope,
      sessionEpoch: getSessionEpoch(),
      expectedStorageConsent: hasStorageConsent(),
      councilId: selected.id,
      selected,
      value,
      existing: existing ? structuredClone(existing) : null,
      id: existing?.id || crypto.randomUUID(),
      busy: false,
      eventId: null
    };
    active = c;
    modal(
      'Registration, post checks and missing account number',
      '<div id="registration-progress-panel"></div>'
    );
    c.panel = document.querySelector('#registration-progress-panel');
    render(c);
    return true;
  }
  function render(c) {
    c.billBinding?.clear();
    c.billBinding = null;
    if (!current(c)) return;
    const value = c.value,
      guide = c.selected.billingAccess || {},
      last = value.events.at(-1),
      ref = value.events
        .filter((event) => event.kind === 'reference-received')
        .at(-1);
    c.moves = getMoves().flatMap((record) => {
      const source = registrationMovingSource(record, c.councilId, today());
      return source && !source.firstBillReceived
        ? [{record: structuredClone(record), source}]
        : [];
    });
    c.eventId = null;
    c.panel.innerHTML = `<p>${escape(c.selected.name)} · ${
      registrationProgressCanFinish(value)
        ? 'Account reference received — recorded by\
 you'
        : last
          ? escape(REGISTRATION_EVENTS[last.kind])
          : 'No actual registration report recorded here'
    }</p><p>You can prepare and track this case without an\
 account number. Register with Council Tax first if needed; an online login or opening a page is not a registration acknowledgement.</p>
  <div class="notice"><h3>Keep checking for your first bill</h3><p>${escape(
    guide.fallbackNote ||
      'Check your post and any existing online bill messages. Ask\
 Council Tax if your account reference or bill is missing.'
  )}</p><p>Keep the original registration acknowledgement or receipt. Dates and references recorded\
 here are your notes, not verified proof of council receipt. No processing or reply deadline has been assumed.</p><div class="button-row">\
${registrationLink(guide.registration, c.selected.moving)}${registrationLink(guide.missingAccount, c.selected.contact)}</div></div>
  ${
    c.existing?.deadline || c.existing?.hearingDate
      ? `<p class="notice danger">Existing notice deadline: ${escape(c.existing.deadline || 'Not recorded')}.\
 Hearing date: ${escape(c.existing.hearingDate || 'Not recorded')}. Contact the council promptly about the notice; waiting for an account number does not pause\
 it.</p>`
      : ''
  }
  ${
    ref
      ? `<p>Previously received account reference: ${escape(ref.reference)} on ${escape(ref.date)}, for ${escape(ref.snapshot.address)}.\
 ${
   registrationProgressCanFinish(value)
     ? 'This does not mean the bill is paid or any dispute is resolved.'
     : 'Check this against the current property details;\
 previous history remains unchanged.'
 }</p>`
      : ''
  }
  ${billAutofill ? '<div id="registration-bill-fields"></div>' : ''}<form id="registration-progress-form" class="form-grid"><label class="field full-width">\
Property address (not an account number)<textarea name="address" maxlength="300">${escape(value.address)}</textarea></label><label class="field">Postcode, if\
 known<input name="postcode" maxlength="12" value="${escape(value.postcode)}"></label><label class="field">Actual or planned move-in date, if known<input\
 name="moveDate" type="date" value="${escape(value.moveDate)}"></label><p class="form-hint full-width">Keep contractual tenancy or ownership dates in your\
 moving plan. This move-in date alone does not decide liability.</p>
  <label class="field full-width">Saved incoming moving report to reuse (optional)<select name="movingSource"><option value="">Use only this\
 registration history</option>${c.moves.map(({source}) => `<option value="${escape(source.id)}">${escape(source.address)} · report\
 ${escape(source.reportDate)} · ${escape(source.acknowledgementReference || source.reportReference || 'no reference\
 recorded')}</option>`).join('')}</select></label><p class="form-hint full-width">Choose the correct property before preparing a chase. Only its\
 incoming report and acknowledgement will be quoted; original moving history and registration events stay unchanged. Unknown current details stay blank.</p>
  <label class="field full-width">Editable missing-account / first-bill chase — not sent<textarea name="draft" maxlength="5000" rows="10">\
${escape(value.draft)}</textarea></label><label class="checkbox-field full-width"><input name="replaceDraft" type="checkbox"> Replace the draft above with a\
 new draft from my current details and recorded registration history.</label><button id="registration-generate" type="button" class="button secondary">Prepare\
 a chase using my recorded facts</button><button id="registration-copy" type="button" class="button secondary">Copy this draft</button><p\
 id="registration-copy-status" class="form-hint full-width" role="status"></p>
  <label class="field">What are you saving?<select name="eventKind"><option value="">Details, draft or personal check date only</option>${Object.entries(
    REGISTRATION_EVENTS
  )
    .map(
      ([key, label]) =>
        `<option value="${escape(key)}">${escape(label)}</option>`
    )
    .join(
      ''
    )}</select></label><label class="field">Actual event date<input name="eventDate" type="date" max="${today()}"></label><label class="field">Report / reply\
 reference, if provided; received account number for that event<input name="eventReference" maxlength="80" autocomplete="off"></label><label class="field\
 full-width">What happened? Short note, not credentials or financial evidence<textarea name="eventNote" maxlength="1000"></textarea></label><label\
 class="checkbox-field full-width"><input name="actualEvent" type="checkbox"> The selected event actually happened outside Councilo. If recording receipt, this\
 is my council tax account reference, not only an enquiry acknowledgement.</label>
  <label class="field">My next date to check progress<input name="checkDate" type="date" value="${escape(value.checkDate)}"></label><p class="form-hint\
 full-width">Choose your own date; it is not a council deadline. Device reminders require separate consent and setup. To finish account-reference tracking,\
 record actual receipt and clear this personal check date if no follow-up remains.</p>
  <label class="checkbox-field full-width"><input name="reviewed" type="checkbox"> I checked the current details and text. Unknown facts stay blank.</label>\
<label class="checkbox-field full-width"><input name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked disabled' : ''}>\
 ${
   hasStorageConsent()
     ? 'Save using my existing encrypted workspace consent.'
     : 'Save in my encrypted workspace (optional). Otherwise keep this tab only;\
 reload or closing loses it.'
 }</label><p class="form-hint full-width">Do not enter a council PIN, password, bank or payment-card details. Nothing is sent to\
 the council or changed in a council account.</p><div id="registration-progress-error" class="full-width" role="alert"></div><button class="button primary">\
Save this registration step</button></form>
  <details><summary>Original registration and follow-up history (${escape(value.events.length)})</summary>${
    value.events
      .map(
        (event) => `<article><h4>\
${escape(REGISTRATION_EVENTS[event.kind])} · ${escape(event.date)}</h4><p>Reference: ${escape(event.reference || 'Not provided')}<br>${escape(event.note)}</p>\
<p>Property recorded then: ${escape(event.snapshot.address || 'Unknown')} · ${escape(event.snapshot.postcode || 'Unknown')}<br>Move-in date recorded then:\
 ${escape(event.snapshot.moveDate || 'Unknown')}</p>${
   event.snapshot.draft
     ? `<details><summary>Exact draft recorded at this event — not independent proof of\
 sending</summary><pre style="white-space:pre-wrap">${escape(event.snapshot.draft)}</pre></details>`
     : ''
 }</article>`
      )
      .join('') ||
    '<p>No actual events\
 recorded.</p>'
  }</details>`;
    const form = c.panel.querySelector('#registration-progress-form'),
      error = c.panel.querySelector('#registration-progress-error');
    if (billAutofill) {
      const targets = [
          {
            field: 'address',
            label: 'Property address',
            source: 'propertyAddress',
            maxLength: 300
          },
          {
            field: 'postcode',
            label: 'Property postcode',
            source: 'propertyPostcode',
            maxLength: 12
          }
        ],
        live = () =>
          current(c) &&
          !c.busy &&
          c.panel.querySelector('#registration-progress-form') === form;
      c.billBinding = billAutofill.bind({
        host: c.panel.querySelector('#registration-bill-fields'),
        councilId: c.councilId,
        label:
          'Registration property only. A bill does not record a new registration report or move date.',
        targets,
        isCurrent: live,
        read: () => ({
          ...Object.fromEntries(
            targets.map((target) => [
              target.field,
              form.elements[target.field].value
            ])
          ),
          __form: JSON.stringify(
            Array.from(form.querySelectorAll('input,select,textarea')).map(
              (node) => [node.name, node.value, !!node.checked]
            )
          )
        }),
        apply: (updates) => {
          if (
            !live() ||
            !updates ||
            Object.entries(updates).some(
              ([key, value]) =>
                !targets.some(
                  (target) =>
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
          form.elements.actualEvent.checked = false;
          form.elements.replaceDraft.checked = false;
          for (const key of Object.keys(updates))
            form.elements[key].dispatchEvent?.(
              new Event('input', {bubbles: true})
            );
          return true;
        }
      });
    }
    const changes = () =>
      Object.fromEntries(
        ['address', 'postcode', 'moveDate', 'checkDate', 'draft'].map(
          (key) => [key, form.elements[key].value]
        )
      );
    const invalidate = (e) => {
      if (
        ['eventKind', 'eventDate', 'eventReference', 'eventNote'].includes(
          e.target.name
        )
      )
        form.elements.actualEvent.checked = false;
      if (
        ![
          'reviewed',
          'storageConsent',
          'actualEvent',
          'replaceDraft'
        ].includes(e.target.name)
      )
        form.elements.reviewed.checked = false;
    };
    form.addEventListener('input', invalidate);
    form.addEventListener('change', invalidate);
    c.panel
      .querySelector('#registration-generate')
      .addEventListener('click', () => {
        if (!current(c) || c.busy) return;
        error.textContent = '';
        try {
          if (
            form.elements.draft.value.trim() &&
            !form.elements.replaceDraft.checked
          )
            throw new Error(
              'Your draft already contains text. Confirm replacement first, or keep and edit it.'
            );
          const selectedId = form.elements.movingSource.value,
            selectedMove =
              c.moves.find((item) => item.source.id === selectedId)?.record ||
              null;
          if (
            selectedId &&
            (!selectedMove ||
              JSON.stringify(
                getMoves().find((item) => item.id === selectedId)
              ) !== JSON.stringify(selectedMove))
          )
            throw new Error(
              'This moving report changed. Keep your draft and reopen registration to review the latest report.'
            );
          form.elements.draft.value = registrationChaseDraft(
            updateRegistrationProgress(c.value, changes()),
            {movingRecord: selectedMove, now: today()}
          );
          c.chaseMove = selectedMove;
          form.elements.reviewed.checked = false;
          form.elements.replaceDraft.checked = false;
        } catch (failure) {
          error.textContent = failure.message;
        }
      });
    c.panel
      .querySelector('#registration-copy')
      .addEventListener('click', async () => {
        if (!current(c) || c.busy) return;
        const status = c.panel.querySelector('#registration-copy-status');
        if (
          c.chaseMove &&
          JSON.stringify(
            getMoves().find((item) => item.id === c.chaseMove.id)
          ) !== JSON.stringify(c.chaseMove)
        ) {
          status.textContent =
            'The moving report changed. Keep your wording and reopen registration before copying.';
          return;
        }
        if (
          !form.elements.reviewed.checked ||
          !form.elements.draft.value.trim()
        ) {
          status.textContent =
            'Review the draft and check the confirmation before copying.';
          return;
        }
        try {
          await navigator.clipboard.writeText(form.elements.draft.value);
          if (current(c))
            status.textContent =
              'Draft copied. Send it yourself through the council’s official channel, then record that actual event here.';
        } catch {
          if (current(c)) {
            form.elements.draft.focus?.();
            form.elements.draft.select?.();
            status.textContent =
              'Select and copy the draft text yourself. Nothing was sent.';
          }
        }
      });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!current(c) || c.busy) return;
      error.textContent = '';
      try {
        if (!form.elements.reviewed.checked)
          throw new Error(
            'Review these details and the draft before saving.'
          );
        if (
          c.chaseMove &&
          JSON.stringify(
            getMoves().find((item) => item.id === c.chaseMove.id)
          ) !== JSON.stringify(c.chaseMove)
        )
          throw new Error(
            'This moving report changed. Keep your draft and reopen registration before saving.'
          );
        let next = updateRegistrationProgress(c.value, changes());
        const kind = form.elements.eventKind.value;
        if (
          !kind &&
          ['eventDate', 'eventReference', 'eventNote'].some((key) =>
            form.elements[key].value.trim()
          )
        )
          throw new Error(
            'Choose the actual event before saving its date or note, or clear those event fields to save only your details.'
          );
        if (kind) {
          if (!form.elements.actualEvent.checked)
            throw new Error(
              'Confirm the event actually happened outside Councilo first.'
            );
          c.eventId ??= crypto.randomUUID();
          next = appendRegistrationEvent(next, {
            id: c.eventId,
            kind,
            date: form.elements.eventDate.value,
            reference: form.elements.eventReference.value.trim(),
            note: form.elements.eventNote.value
          });
        }
        const nextCase = registrationProgressCase(next, c.existing, c.id),
          metadata = {
            councilId: c.councilId,
            identityScope: c.scope,
            sessionEpoch: c.sessionEpoch,
            expectedStorageConsent: c.expectedStorageConsent,
            originalMovingRecord: c.chaseMove
              ? structuredClone(c.chaseMove)
              : null,
            originalCase: c.existing ? structuredClone(c.existing) : null,
            storageConsent:
              hasStorageConsent() || form.elements.storageConsent.checked
          };
        c.busy = true;
        form
          .querySelectorAll('button,input,select,textarea')
          .forEach((node) => (node.disabled = true));
        const saved = await onSave(nextCase, metadata);
        if (!sameSession(c)) return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your entered details and draft remain here for retry.'
          );
        if (hasStorageConsent() !== metadata.storageConsent)
          throw new Error(
            'The saving choice could not be confirmed. Keep your draft and reopen registration.'
          );
        c.expectedStorageConsent = hasStorageConsent();
        c.value = next;
        c.existing = structuredClone(nextCase);
        render(c);
        toast?.(
          metadata.storageConsent
            ? 'Registration progress saved securely. No council contact was made.'
            : 'Registration progress kept in this tab only; reload or closing loses it.'
        );
      } catch (failure) {
        if (current(c)) error.textContent = failure.message;
      } finally {
        c.busy = false;
        if (current(c))
          form
            .querySelectorAll('button,input,select,textarea')
            .forEach(
              (node) =>
                (node.disabled =
                  node.name === 'storageConsent' && hasStorageConsent())
            );
      }
    });
  }
  return {open, clear};
}
