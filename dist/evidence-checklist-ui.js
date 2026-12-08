import {escapeHTML as escape, today} from './model.js';
import {
  EVIDENCE_KINDS,
  EVIDENCE_EVENTS,
  freshEvidenceChecklist,
  isValidEvidenceChecklist,
  validEvidenceChecklistUpdate,
  appendEvidenceEvent,
  evidenceItemState,
  evidenceChecklistCase
} from './evidence-checklist.js';
const ecLink = r =>
  r?.url?.startsWith('https://')
    ? `<a class="button secondary" href="${escape(r.url)}" target="_blank" rel="noopener noreferrer">${escape(r.label)}<span class="sr-only"> (opens council\
 website)</span></a>`
    : '';
export function initEvidenceChecklist({
  modal,
  council,
  getIdentityScope,
  hasStorageConsent = () => false,
  onSave,
  toast
}) {
  let active = null;
  const current = c =>
    active === c &&
    c.panel.isConnected &&
    c.scope === getIdentityScope() &&
    c.councilId === council().id;
  function clear() {
    active?.panel?.replaceChildren();
    active = null;
  }
  function open(existing = null, {kind = 'discount-review'} = {}) {
    const selected = council();
    if (!['newham', 'southwark'].includes(selected.id)) return false;
    const value = existing?.evidenceChecklist
      ? structuredClone(existing.evidenceChecklist)
      : freshEvidenceChecklist(selected.id, kind);
    if (
      existing &&
      (existing.type !== 'evidence-checklist' ||
        !isValidEvidenceChecklist(value) ||
        value.councilId !== selected.id)
    ) {
      toast?.('Open the original checklist in its council workspace.');
      return false;
    }
    clear();
    const c = {
      scope: getIdentityScope(),
      councilId: selected.id,
      selected,
      value,
      existing: existing ? structuredClone(existing) : null,
      id: existing?.id || crypto.randomUUID(),
      busy: false
    };
    active = c;
    modal(
      EVIDENCE_KINDS[value.kind],
      '<div id="evidence-checklist-panel"></div>'
    );
    c.panel = document.querySelector('#evidence-checklist-panel');
    render(c);
    return true;
  }
  function openSpecialistGuidance() {
    const selected = council();
    if (!['newham', 'southwark'].includes(selected.id)) return false;
    clear();
    const c = {
      scope: getIdentityScope(),
      councilId: selected.id,
      panel: null,
      ephemeral: true
    };
    const g = selected.evidenceChecklistGuidance?.specialist || {};
    active = c;
    modal(
      'Specialist discount checklist',
      '<div id="evidence-checklist-panel"></div>'
    );
    c.panel = document.querySelector('#evidence-checklist-panel');
    const fresh =
      typeof g.checked === 'string' &&
      typeof g.reviewAfter === 'string' &&
      g.checked <= today() &&
      today() < g.reviewAfter;
    c.panel.innerHTML = `<h3>${escape(g.title || 'Specialist discount guidance')}</h3><p>${escape(selected.name)} · Optional private preparation</p><p>\
${escape(g.note || 'Check the current specialist discount instructions with the council.')}</p><p class="notice">This page does not ask whether anyone has a\
 condition. Do not enter or upload diagnoses, medical certificates, benefit information or personal details. These optional preparation ticks stay on this page\
 only and disappear when it closes. Nothing is saved to your account, sent to an agent or submitted to a council.</p>${!fresh ? '<p class="notice warning">The\
 source review is due or unavailable. Confirm the current requirements directly with the council before acting.</p>' : ''}<fieldset><legend>Prepare outside\
 Councilo</legend>${(g.checklist || []).map((item, i) => `<label class="checkbox-field"><input type="checkbox" data-specialist-step="${escape(i)}">\
 ${escape(item)}</label>`).join('')}</fieldset><p class="form-hint">Ticks help you organise preparation; they are not an application, evidence of eligibility\
 or a confirmed award. No completion status or deadline is inferred.</p>${g.paymentNote ? `<p class="notice warning">${escape(g.paymentNote)}</p>` : ''}<div\
 class="button-row">${Object.values(
      g.routes || {}
    )
      .map(ecLink)
      .join(
        ''
      )}</div><p class="form-hint">Sources checked ${escape(g.checked || 'not recorded')}; Councilo review due ${escape(g.reviewAfter || 'not\
 recorded')}. These\
 dates are not an application deadline. Use the council route to ask which evidence and dates it needs and provide evidence directly to the council. No file\
 upload or automated form filling is available on this checklist.</p><p id="specialist-check-status" role="status"></p>`;
    const checkContext = event => {
      if (current(c)) return true;
      event?.preventDefault?.();
      if (active === c) clear();
      else c.panel.replaceChildren();
      return false;
    };
    c.panel.querySelectorAll('[data-specialist-step]').forEach(input =>
      input.addEventListener('change', event => {
        if (!checkContext(event)) return;
        c.panel.querySelector('#specialist-check-status').textContent =
          'Preparation tick changed on this page only. Nothing has been saved or sent.';
      })
    );
    c.panel
      .querySelectorAll('a')
      .forEach(anchor => anchor.addEventListener('click', checkContext));
    return true;
  }
  function render(c) {
    if (!current(c)) return;
    const v = c.value,
      student = v.kind === 'student-certificates',
      locked = v.events.length > 0,
      g = c.selected.evidenceChecklistGuidance || {};
    c.visibleItems = Math.min(
      12,
      Math.max(3, v.items.length + 1, c.visibleItems || 0)
    );
    c.panel.innerHTML = `<p>${escape(c.selected.name)} · ${student ? 'A separate request task for each student' : 'Copy only the evidence labels and deadline\
 from the actual council request'}.</p><p>No certificate or other evidence is uploaded here. Use anonymous Student A–L labels; do not enter names, health,\
 benefits, income or probate details. Keep original documents outside Councilo and provide them directly through the council route.</p><p>\
${escape(student ? g.studentNote || 'Ask each student to request their certificate from their place of study.' : g.reviewNote || 'Use the actual request; if\
 the evidence or deadline is unclear, ask the council rather than guessing.')}</p>
  <form id="evidence-checklist-form" class="form-grid"><label class="field">Council request date, if known<input name="requestDate" type="date"\
 max="${today()}" value="${escape(v.requestDate)}" ${locked ? 'disabled' : ''}></label><label class="field">Council request reference, if any<input\
 name="requestReference" maxlength="80" value="${escape(v.requestReference)}" ${locked ? 'disabled' : ''}></label><label class="field">Exact deadline on the\
 council request, if given<input name="noticeDeadline" type="date" value="${escape(v.noticeDeadline)}" ${locked ? 'disabled' : ''}></label><label\
 class="field">My next date to chase or check<input name="checkDate" type="date" value="${escape(v.checkDate)}"></label><p class="form-hint full-width">Leave\
 an unknown deadline blank. Your check date is separate and does not extend a council deadline. Device notifications need separate setup and consent.</p>
  ${locked ? '<p class="notice full-width">The original request and item labels are kept with recorded events. Add another item if needed; use a separate\
 checklist for a changed request or deadline.</p>' : ''}
  ${student ? `<label class="field">How many students need a certificate task?<input name="studentCount" type="number"\
 min="${locked ? escape(v.items.length) : 1}" max="12" value="${escape(v.items.length || 1)}"></label><p class="form-hint full-width">Student A, Student B and\
 so on identify separate tasks only. No invitation or message is sent. This does not decide who is liable.</p>` : `<section id="evidence-items"\
 class="full-width"><h3>Requested evidence labels</h3><p>One short label for each item actually requested. Blank rows are ignored; do not paste document\
 contents.</p>${Array.from({length: c.visibleItems}, (_, i) => `<label class="field">Item ${escape(i + 1)}<input name="label${escape(i)}" maxlength="160"\
 value="${escape(v.items[i]?.label || '')}" ${locked && i < v.items.length ? 'disabled' : ''}></label>`).join('')}</section><button id="evidence-add-item"\
 type="button" class="button secondary" ${c.visibleItems >= 12 ? 'disabled' : ''}>Add another requested item (up to 12)</button>`}
  ${
    v.items.length
      ? `<section class="full-width"><h3>Separate item progress</h3>${v.items
          .map(item => {
            const s = evidenceItemState(v, item.id);
            return `<article class="notice"><h4>${escape(item.studentAlias ? 'Student ' + item.studentAlias + ' — certificate' : item.label)}</h4><p>Requested\
 from issuer: ${escape(s.requestedOn || 'not recorded')}. Received by you: ${escape(s.receivedOn || 'not recorded')}. Sent to council:\
 ${escape(s.sentOn || 'not recorded')}. Council acknowledgement: ${escape(s.acknowledgedOn || 'not recorded')}.</p></article>`;
          })
          .join(
            ''
          )}<p>An acknowledgement is not acceptance of the evidence or a discount award. A corrected sent event also stops its acknowledgement being shown as\
 current; the original history stays below.</p></section>
  <fieldset class="full-width"><legend>Record something that actually happened</legend><label class="field">Item<select name="itemId">\
${v.items.map(i => `<option value="${escape(i.id)}">${escape(i.studentAlias ? 'Student ' + i.studentAlias : i.label)}</option>`).join('')}</select></label>\
<label class="field">What happened?<select name="eventKind">${Object.entries(
    EVIDENCE_EVENTS
  )
    .map(
      ([key, label]) =>
        `<option value="${escape(key)}">${escape(label)}</option>`
    )
    .join(
      ''
    )}</select></label><label class="field">Actual event date<input name="eventDate" type="date" max="${today()}" value=""></label><label class="field">Event\
 reference, if any<input name="eventReference" maxlength="80" value=""></label><label class="field">Related sent event for acknowledgement, or original event\
 to correct<select name="relatedId"><option value="">Not needed for request, receipt or sending</option>${v.events
    .filter(e => e.kind !== 'correction')
    .map(
      e =>
        `<option value="${escape(e.id)}">${escape((v.items.find(i => i.id === e.itemId)?.studentAlias ? 'Student\
 ' + v.items.find(i => i.id === e.itemId).studentAlias : v.items.find(i => i.id === e.itemId)?.label) + ' — ' + EVIDENCE_EVENTS[e.kind] + ' ·\
 ' + e.date)}</option>`
    )
    .join(
      ''
    )}</select></label><label class="field">Short correction reason or administrative note only<textarea name="eventNote" maxlength="200"></textarea></label>\
<label class="checkbox-field"><input name="eventConfirmed" type="checkbox"> I confirm this event actually happened; opening a page or saving here does not\
 count.</label><p>To replace an incorrect event, record a correction first, then add the correct actual event. Originals cannot be erased.</p></fieldset>`
      : '<p class="full-width">Save the item list first, then record requests and receipts separately for each item.</p>'
  }
  ${c.existing?.deadline || c.existing?.hearingDate ? `<p class="notice danger full-width">Existing notice deadline: ${escape(c.existing.deadline || 'not\
 recorded')}. Hearing: ${escape(c.existing.hearingDate || 'not recorded')}. These remain unchanged.</p>` : ''}${c.existing?.status === 'Done' ? '<label\
 class="checkbox-field full-width"><input name="reopen" type="checkbox"> Reopen this case for more checklist work.</label>' : ''}
  <label class="checkbox-field full-width"><input name="reviewed" type="checkbox"> I reviewed these labels, dates and any actual event. Nothing has been sent\
 by Councilo.</label><label class="checkbox-field full-width"><input name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked disabled' : ''}>\
 ${hasStorageConsent() ? 'Use my existing Councilo saving permission.' : 'Save in my Councilo account (optional); otherwise keep only in this tab.'}</label><p\
 id="evidence-checklist-error" role="alert" class="full-width"></p><button class="button primary" name="action" value="save">Save checklist</button>\
${v.items.length ? '<button class="button secondary" name="action" value="event">Record actual event</button>' : ''}</form>
  <details><summary>Original event history</summary>${v.events.length ? v.events.map(e => `<p>${escape(e.date)} ·\
 ${escape(v.items.find(i => i.id === e.itemId)?.studentAlias ? 'Student\
 ' + v.items.find(i => i.id === e.itemId).studentAlias : v.items.find(i => i.id === e.itemId)?.label)} · ${escape(EVIDENCE_EVENTS[e.kind])}. Reference:\
 ${escape(e.reference || 'not recorded')}. ${escape(e.note)}${e.relatedId ? ` Related event:\
 ${escape(v.events.find(old => old.id === e.relatedId)?.date || '')} ·\
 ${escape(EVIDENCE_EVENTS[v.events.find(old => old.id === e.relatedId)?.kind] || '')}.` : ''}</p>`).join('') : '<p>No actual requests or receipts recorded.</p>\
'}</details>
  <details><summary>Official guidance and sending evidence yourself</summary><p>Sources checked ${escape(g.checked || 'not recorded')}; review due\
 ${escape(g.reviewAfter || 'not recorded')}. These are source review dates, not your deadline. ${escape(g.certificateChecklist || '')}</p><div\
 class="button-row">${Object.values(
    g.routes || {}
  )
    .map(ecLink)
    .join(
      ''
    )}</div><p>Use the route specified in your actual notice. If it is missing or unclear, ask the council. Opening any link does not send evidence or extend a\
 deadline.</p></details>`;
    const form = c.panel.querySelector('#evidence-checklist-form'),
      error = c.panel.querySelector('#evidence-checklist-error'),
      f = form.elements;
    const read = () => {
      let items;
      if (student) {
        const n = Number(f.studentCount.value);
        if (
          !Number.isInteger(n) ||
          n < 1 ||
          n > 12 ||
          (locked && n < v.items.length)
        )
          throw new Error(
            'Keep one task per student, up to 12; recorded tasks cannot be removed.'
          );
        items = Array.from(
          {length: n},
          (_, i) =>
            v.items[i] || {
              id: crypto.randomUUID(),
              label: 'Student certificate',
              studentAlias: String.fromCharCode(65 + i)
            }
        );
      } else {
        items = Array.from({length: c.visibleItems}, (_, i) => ({
          old: v.items[i],
          label: f['label' + i].value
        }))
          .filter(x => x.label.trim())
          .map(x => ({
            id: x.old?.id || crypto.randomUUID(),
            label: x.label,
            studentAlias: ''
          }));
      }
      const next = {
        ...structuredClone(v),
        ...Object.fromEntries(
          [
            'requestDate',
            'requestReference',
            'noticeDeadline',
            'checkDate'
          ].map(k => [k, f[k].value])
        ),
        items
      };
      if (
        !validEvidenceChecklistUpdate(v, next) ||
        !items.length ||
        next.requestDate > today()
      )
        throw new Error(
          'Check the actual request date, labels and saved history; do not guess missing information.'
        );
      return next;
    };
    if (!student)
      c.panel
        .querySelector('#evidence-add-item')
        .addEventListener('click', () => {
          if (!current(c) || c.busy || c.visibleItems >= 12) return;
          const i = c.visibleItems++;
          c.panel
            .querySelector('#evidence-items')
            .insertAdjacentHTML(
              'beforeend',
              `<label class="field">Item ${escape(i + 1)}<input name="label${escape(i)}" maxlength="160" value=""></label>`
            );
          f.reviewed.checked = false;
          if (f.eventConfirmed) f.eventConfirmed.checked = false;
          c.panel.querySelector('#evidence-add-item').disabled =
            c.visibleItems >= 12;
        });
    const changed = e => {
      if (
        !['reviewed', 'storageConsent', 'reopen', 'eventConfirmed'].includes(
          e.target.name
        )
      ) {
        f.reviewed.checked = false;
        if (f.eventConfirmed) f.eventConfirmed.checked = false;
      }
    };
    form.addEventListener('input', changed);
    form.addEventListener('change', changed);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(c) || c.busy || !form.reportValidity()) return;
      try {
        if (!f.reviewed.checked)
          throw new Error('Review the current checklist before saving.');
        let next = read();
        const record = event.submitter?.value === 'event';
        if (record) {
          if (!f.eventConfirmed?.checked)
            throw new Error('Confirm the event actually happened.');
          next = appendEvidenceEvent(
            next,
            {
              id: crypto.randomUUID(),
              itemId: f.itemId.value,
              kind: f.eventKind.value,
              date: f.eventDate.value,
              reference: f.eventReference.value,
              relatedId: f.relatedId.value,
              note: f.eventNote.value
            },
            today()
          );
        } else if (
          f.eventDate?.value ||
          f.eventReference?.value ||
          f.eventNote?.value ||
          f.eventConfirmed?.checked
        )
          throw new Error(
            'There is an unsaved event below. Use Record actual event, or clear its fields before saving only the checklist.'
          );
        const reopen = f.reopen?.checked === true,
          item = evidenceChecklistCase(next, c.existing, c.id, {reopen}),
          metadata = {
            identityScope: c.scope,
            councilId: c.councilId,
            originalCase: c.existing ? structuredClone(c.existing) : null,
            storageConsent: hasStorageConsent() || f.storageConsent.checked,
            reopen
          };
        c.busy = true;
        form
          .querySelectorAll('button,input,textarea,select')
          .forEach(el => (el.disabled = true));
        const saved = await onSave(item, metadata);
        if (!current(c)) return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your checklist and event are still here.'
          );
        c.value = next;
        c.existing = structuredClone(item);
        render(c);
        toast?.(
          metadata.storageConsent
            ? 'Checklist saved. No evidence was sent.'
            : 'Checklist kept in this tab only; reload or closing loses it.'
        );
      } catch (e) {
        if (current(c)) error.textContent = e.message;
      } finally {
        c.busy = false;
        if (
          current(c) &&
          c.panel.querySelector('#evidence-checklist-form') === form
        )
          form
            .querySelectorAll('button,input,textarea,select')
            .forEach(
              el =>
                (el.disabled =
                  (el.name === 'storageConsent' && hasStorageConsent()) ||
                  (el === c.panel.querySelector('#evidence-add-item') &&
                    c.visibleItems >= 12) ||
                  (locked &&
                    [
                      'requestDate',
                      'requestReference',
                      'noticeDeadline',
                      ...v.items.map((_, i) => 'label' + i)
                    ].includes(el.name)))
            );
      }
    });
  }
  return {
    open,
    openSpecialistGuidance,
    clearSpecialistGuidance() {
      if (active?.ephemeral) clear();
    },
    clear
  };
}
