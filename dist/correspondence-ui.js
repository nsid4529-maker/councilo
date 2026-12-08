import {escapeHTML as escape, today} from './model.js';
import {guidanceStatus, paymentReviewGuidance} from './guidance-status.js';
import {refundDraft} from './refund-model.js';
import {
  freshCorrespondence,
  isValidCorrespondence,
  correspondenceDraftSnapshot,
  recordCorrespondence,
  correctCorrespondence,
  updateCorrespondenceFollowUp,
  correspondenceCase,
  appendComplaintEvent,
  COMPLAINT_TRACKS,
  COMPLAINT_EVENT_KINDS,
  COMPLAINT_STAGES
} from './correspondence-model.js';
const replyChannels = {
  post: 'Letter by post',
  email: 'Email',
  portal: 'Council account / portal',
  'phone-note': 'My note of a phone reply',
  other: 'Other — recorded by me'
};
const replyUUID = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
    value
  );
const complaintFieldKeys = [
  'complaintTrack',
  'complaintRecipient',
  'complaintKind',
  'complaintStage',
  'complaintDate',
  'complaintReference',
  'complaintNote',
  'complaintRelated',
  'complaintPromised'
];
const replyEntryKeys = [
  'receivedOn',
  'channel',
  'text',
  'reference',
  'documentId'
];
const complaintLink = route =>
  route?.url && /^https:\/\//.test(route.url)
    ? `<a class="button secondary" href="${escape(route.url)}" target="_blank" rel="noopener noreferrer">${escape(route.label || 'Official information')}</a>`
    : '';
function complaintHTML(context) {
  const record = context.record.complaint,
    events = record?.events || [],
    topic = context.selected.guidanceTopics?.complaints,
    status = guidanceStatus(topic);
  return `<section id="complaint-fields" class="full-width" hidden><h3>Keep this track separate</h3><p>A service complaint, agent-conduct complaint and\
 statutory challenge use different processes. A stage record is not proof of submission, appeal eligibility, a recovery hold or an extended legal deadline. Use\
 a separate case for another track or recipient.</p>${status.messages.map(message => `<p class="notice warning">${escape(message)}</p>`).join('')}<p>\
${escape(topic?.note || 'Check the official process and the actual correspondence. No target date has been calculated.')}</p><div class="form-grid"><label\
 class="field">Track<select name="complaintTrack" ${events.length ? 'disabled' : ''}>${Object.entries(
    COMPLAINT_TRACKS
  )
    .map(
      ([key, label]) =>
        `<option value="${key}" ${record?.track === key ? 'selected' : ''}>${escape(label)}</option>`
    )
    .join(
      ''
    )}</select></label><label class="field">Named recipient<input name="complaintRecipient" maxlength="120" value="${escape(record?.recipient || '')}"\
 ${events.length ? 'readonly' : ''}></label><label class="field">Event<select name="complaintKind">${Object.entries(
    COMPLAINT_EVENT_KINDS
  )
    .map(([key, label]) => `<option value="${key}">${escape(label)}</option>`)
    .join(
      ''
    )}</select></label><label class="field">Stage you actually checked<select name="complaintStage">${Object.entries(
    COMPLAINT_STAGES
  )
    .map(([key, label]) => `<option value="${key}">${escape(label)}</option>`)
    .join(
      ''
    )}</select></label><label class="field">Actual event date<input name="complaintDate" type="date" max="${today()}"></label><label class="field">Actual\
 acknowledgement / response reference<input name="complaintReference" maxlength="80"></label><label class="field">Exact earlier request this answers<select\
 name="complaintRelated"><option value="">No earlier request — sent/next-stage event only</option>${events
    .filter(event => ['sent', 'escalated'].includes(event.kind))
    .map(
      event =>
        `<option value="${event.id}">${escape(COMPLAINT_STAGES[event.stage])} · ${escape(event.date)} · ${escape(event.reference || 'No reference')}</option>`
    )
    .join(
      ''
    )}</select></label><label class="field">Promised response date copied from correspondence (optional)<input name="complaintPromised" type="date"></label>\
<label class="field full-width">What actually happened? Reasons for escalation are optional unless the applicable process says otherwise.<textarea\
 name="complaintNote" maxlength="1000" rows="3"></textarea></label></div><p>Use the actual acknowledgement date; the date you sent a complaint is a separate\
 event. Keep each promised date or extension as its own entry. No response target is generated. The personal check date below does not replace a statutory\
 deadline.</p><div id="complaint-routes"></div><p>If a form is blocked, keep your draft and contact the named organisation using its official offline/contact\
 route. Councilo will not bypass the block.</p>${complaintLink(topic?.fallback)}${topic?.fallback?.telephone ? `<p>Official contact telephone:\
 ${escape(topic.fallback.telephone)}</p>` : ''}${events.length ? `<h4>Stage history — recorded by you</h4>${events.map(event => `<details><summary>\
${escape(COMPLAINT_EVENT_KINDS[event.kind])} · ${escape(event.date)} · ${escape(COMPLAINT_STAGES[event.stage])}</summary><p>Recipient:\
 ${escape(record.recipient)}. Reference: ${escape(event.reference || 'Not recorded')}. Promised response: ${escape(event.promisedDate || 'Not recorded — no\
 date assumed')}.</p><p>${escape(event.note)}</p><p>Related request: ${escape(event.relatedId || 'Not applicable')}</p></details>`).join('')}` : ''}</section>`;
}
function complaintControls(context, form) {
  const update = () => {
    const track = form.elements.complaintTrack.value,
      c = context.selected,
      notice = context.panel.querySelector('#complaint-routes'),
      routes = c.moveRecoveryGuidance?.routes || {};
    const route =
      track === 'service'
        ? routes.councilComplaint || {
            url: c.issueRoutes?.complaint,
            label: 'Council complaint process'
          }
        : track === 'agent-conduct'
          ? /\bonesource\b/i.test(form.elements.complaintRecipient.value)
            ? routes.agentComplaint
            : routes.ECB
          : routes.tribunal;
    const payment = paymentReviewGuidance(c, {asOf: today()});
    notice.innerHTML = `${track === 'statutory-challenge' ? `<aside class="notice" aria-label="Payments during a challenge"><strong>Payments while a decision\
 is reviewed</strong>${payment.paragraphs.map(text => `<p>${escape(text)}</p>`).join('')}<div class="button-row">\
${payment.routes.map(complaintLink).join('')}</div></aside>` : ''}<p>${escape(track === 'statutory-challenge' ? 'The correct statutory route depends on the\
 disputed decision. Stages above are your labels only; a complaint does not preserve an appeal deadline. Check the specific council/tribunal route before\
 acting.' : track === 'agent-conduct' ? 'Check the actual named agent’s own complaint/contact route first. ECB guidance is a separate conduct-review process,\
 not the agent’s own form. A conduct complaint does not decide who owes the council tax.' : 'This is a service complaint, not a liability, banding or CTR\
 appeal.')}</p>${complaintLink(route)}${track === 'statutory-challenge' ? complaintLink({url: c.contact, label: 'Ask the council about the specific\
 decision'}) : ''}`;
    form.elements.reviewed.checked = false;
  };
  form.elements.complaintTrack.addEventListener('change', update);
  form.elements.complaintRecipient.addEventListener('input', update);
  update();
  const kind = () => {
    const request = ['sent', 'escalated'].includes(
      form.elements.complaintKind.value
    );
    form.elements.complaintRelated.disabled = request;
    form.elements.complaintPromised.disabled = request;
    if (request) {
      form.elements.complaintRelated.value = '';
      form.elements.complaintPromised.value = '';
    }
    form.elements.reviewed.checked = false;
  };
  form.elements.complaintKind.addEventListener('change', kind);
  kind();
}
export function initCorrespondence({
  modal,
  council,
  getIdentityScope,
  hasStorageConsent = () => false,
  getDocuments,
  onSave,
  toast
}) {
  let active = null;
  const current = context =>
    active === context &&
    context.panel.isConnected &&
    getIdentityScope() === context.identityScope &&
    council().id === context.councilId;
  function clear() {
    active?.panel.replaceChildren();
    active = null;
  }
  function open(item) {
    const selected = council(),
      identityScope = getIdentityScope();
    if (
      !item ||
      typeof item.id !== 'string' ||
      !item.id ||
      typeof item.title !== 'string' ||
      !['newham', 'southwark'].includes(selected.id) ||
      (identityScope !== null && !/^[a-f0-9]{64}$/.test(identityScope || '')) ||
      (item.correspondence && !isValidCorrespondence(item.correspondence))
    ) {
      toast?.('Open a saved case in your current council workspace first.');
      return false;
    }
    const context = {
      selected,
      councilId: selected.id,
      councilName: selected.name,
      identityScope,
      originalCase: structuredClone(item),
      record: structuredClone(item.correspondence || freshCorrespondence()),
      mode: 'new',
      drafts: new Map(),
      documents: [],
      documentsLoaded: false,
      busy: false
    };
    active = context;
    modal('Record a council reply', '<div id="correspondence-panel"></div>');
    context.panel = document.querySelector('#correspondence-panel');
    render(context);
    return true;
  }
  async function run(context, work) {
    if (!current(context) || context.busy) return false;
    context.busy = true;
    const error = context.panel.querySelector('#reply-error'),
      controls = Array.from(
        context.panel.querySelectorAll('input,textarea,select,button')
      ),
      disabled = controls.map(item => item.disabled);
    error.textContent = '';
    controls.forEach(item => {
      item.disabled = true;
    });
    try {
      return await work();
    } catch (failure) {
      if (current(context))
        error.textContent =
          failure.message ||
          'This step could not be saved. Your entered reply remains here.';
      return false;
    } finally {
      context.busy = false;
      if (current(context))
        controls.forEach((item, index) => {
          item.disabled = disabled[index];
        });
    }
  }
  async function documents(context) {
    if (!context.identityScope || typeof getDocuments !== 'function')
      throw new Error(
        'Sign in to Councilo and save this case before choosing an archived document. You can record the reply without a document.'
      );
    const result = await getDocuments({
      councilId: context.councilId,
      identityScope: context.identityScope,
      caseId: context.originalCase.id
    });
    if (!current(context)) return null;
    if (
      result?.identityScope !== context.identityScope ||
      !Array.isArray(result.documents) ||
      result.documents.length > 50
    )
      throw new Error(
        'The archive could not be checked for this account. Your entered reply remains here.'
      );
    return result.documents.filter(
      item =>
        replyUUID(item?.id) &&
        item.council === context.councilId &&
        item.caseId === context.originalCase.id &&
        item.status === 'ready'
    );
  }
  function outgoing(context, mode) {
    if (mode !== 'new' && mode !== 'follow-up' && mode !== 'complaint')
      return (
        context.record.entries.find(
          entry => entry.id === mode && entry.kind === 'received'
        )?.outgoingDraft || ''
      );
    const item = context.originalCase;
    return correspondenceDraftSnapshot(
      item,
      item.refund ? refundDraft(item.refund) : ''
    );
  }
  function render(context) {
    if (!current(context)) return;
    const item = context.originalCase,
      record = context.record,
      originals = record.entries.filter(entry => entry.kind === 'received'),
      full = record.entries.length >= 30;
    context.mode = full ? 'follow-up' : 'new';
    const notice =
        item.deadline || (item.dateKind === 'notice' ? item.due : ''),
      hearing =
        item.hearingDate || (item.dateKind === 'hearing' ? item.due : '');
    context.panel.innerHTML = `<p class="eyebrow">${escape(context.councilName)} · ${escape(item.title)}</p><p class="notice">Keep a reply exactly as you\
 record it. Councilo does not read your inbox, verify the council’s response or send anything. Adding a reply does not resolve this case, stop recovery or\
 change its existing workflow.</p><p>Existing case status: <strong>${escape(item.status || 'Not recorded')}</strong>. Notice deadline: <strong>\
${escape(notice || 'Not recorded')}</strong>. Hearing date: <strong>${escape(hearing || 'Not recorded')}</strong>. These stay unchanged unless you explicitly\
 choose to reopen a completed case below.</p>
   <form id="correspondence-form" class="form-grid"><label class="field full-width">What are you recording?<select name="mode"><option value="new"\
 ${full ? 'disabled' : 'selected'}>Add a received reply</option>${originals.map((entry, index) => `<option value="${escape(entry.id)}"\
 ${full ? 'disabled' : ''}>Correct reply ${escape(index + 1)}, received ${escape(entry.receivedOn)} — original retained</option>`).join('')}<option\
 value="complaint">Record a complaint / challenge stage</option><option value="follow-up" ${full ? 'selected' : ''}>Update only my next action / check\
 date</option></select></label>${full ? '<p class="notice full-width">This case has reached its 30-entry correspondence limit. Original replies remain\
 available; follow-up details can still be updated. Use a separate follow-up case for more correspondence.</p>' : ''}
   <section id="reply-entry-fields" class="full-width"><div class="form-grid"><label class="field">Date you received this reply<input name="receivedOn"\
 type="date" max="${today()}"></label><label class="field">How it arrived<select name="channel">${Object.entries(
     replyChannels
   )
     .map(
       ([key, label]) =>
         `<option value="${escape(key)}">${escape(label)}</option>`
     )
     .join(
       ''
     )}</select></label><label class="field full-width">Reference exactly as supplied (optional)<input name="reference" maxlength="80" autocomplete="off">\
</label><label class="field full-width">Exact reply text, or your own phone note<textarea name="text" rows="9" maxlength="4000"></textarea></label></div><p\
 class="form-hint">For a phone note, distinguish your notes from a quotation. Remove passwords, PINs, bank details and unrelated people’s personal information\
 before entering text. Nothing is automatically summarised or treated as a decision.</p>
   <h3>Optional document already attached to this case</h3><button type="button" class="button secondary" id="reply-load-documents">Choose from my archived\
 evidence</button><p id="reply-document-status" role="status">The archive has not been loaded. In Letters and bills, attach a reviewed redacted copy to this\
 saved case first.</p><label class="field">Document reference — no file will be sent<select name="documentId"><option value="">No document reference</option>\
</select></label>
   <details><summary>Outgoing draft snapshot — not proof of sending</summary><p>For a new reply, this is the saved draft currently available on this case,\
 which may differ from what you sent. A correction retains the original reply’s snapshot. This does not establish that the reply answers that draft.</p><label\
 class="field">Saved or generated draft for reference<textarea id="reply-outgoing" readonly rows="8"></textarea></label></details></section>
   ${complaintHTML(context)}<label class="field full-width">What will you do next? (optional)<textarea name="nextAction" maxlength="500" rows="3">\
${escape(record.nextAction)}</textarea></label><label class="field">Your next check date (optional)<input name="checkDate" type="date"\
 value="${escape(record.checkDate)}"></label>${record.nextAction || record.checkDate ? '<button type="button" class="button secondary" id="reply-clear-plan">\
Clear my follow-up plan</button>' : ''}<p class="form-hint full-width">Clear your follow-up plan when it is finished, then record any case outcome in its main\
 workflow. Clearing it does not resolve the case.</p><p id="reply-date-warning" class="notice warning full-width" role="status" hidden></p><p class="form-hint\
 full-width">This date is a personal note, not a new council deadline or an enabled notification. The case’s existing notice, hearing and follow-up dates are\
 not replaced.</p>
   ${item.status === 'Done' ? '<label class="checkbox-field full-width"><input name="reopen" type="checkbox"> Reopen this case for follow-up. This changes only\
 the case status, not any earlier council outcome or record.</label>' : ''}<label class="checkbox-field full-width"><input name="reviewed" type="checkbox"> I\
 checked the reply or correction, any document reference, and the next action/check date. This is my record, not independent verification of a council\
 decision.</label><label class="checkbox-field full-width"><input name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked disabled' : ''}>\
 ${hasStorageConsent() ? 'Save in my encrypted workspace using my existing permission.' : 'Save in my encrypted workspace (optional; requires\
 sign-in).'}</label><p class="form-hint full-width">With secure saving off, this stays in the tab and is lost on reload or closing. Original replies and\
 corrections are retained separately.</p><div id="reply-error" class="full-width" role="alert"></div><button class="button primary full-width">Save my reply /\
 next step</button></form>
   ${record.entries.length ? `<h3>Correspondence history recorded by you</h3>${record.entries.map(entry => `<details><summary>\
${entry.kind === 'correction' ? 'Correction' : 'Reply'} · received ${escape(entry.receivedOn)} · ${escape(replyChannels[entry.channel])}</summary><p>Recorded\
 ${escape(entry.recordedOn)}. ${entry.kind === 'correction' ? 'This corrects an earlier reply; the original remains below/above.' : ''}</p><p>Reference:\
 ${escape(entry.reference || 'Not recorded')}</p><label class="field">${entry.channel === 'phone-note' ? 'Resident phone note' : 'Reply text recorded by\
 resident'}<textarea readonly rows="6">${escape(entry.text)}</textarea></label>${entry.documentId ? `<p>Archived document reference:\
 ${escape(entry.documentId)}. <span id="reply-history-document-${escape(entry.id)}">Availability has not been checked here.</span> This history does not\
 include a file.</p>` : ''}<details><summary>Outgoing draft retained with this entry</summary><label class="field">Not proof of sending<textarea readonly\
 rows="6">${escape(entry.outgoingDraft || 'No outgoing draft was available')}</textarea></label></details></details>`).join('')}` : ''}`;
    const form = context.panel.querySelector('#correspondence-form'),
      error = context.panel.querySelector('#reply-error');
    const capture = () =>
      Object.fromEntries(
        replyEntryKeys.map(key => [key, form.elements[key].value])
      );
    const captureComplaint = () =>
      Object.fromEntries(
        complaintFieldKeys.map(key => [key, form.elements[key].value])
      );
    function historyAvailability() {
      for (const entry of record.entries) {
        if (!entry.documentId) continue;
        const node = context.panel.querySelector(
          '#reply-history-document-' + entry.id
        );
        if (node)
          node.textContent = !context.documentsLoaded
            ? 'Availability has not been checked here.'
            : context.documents.some(doc => doc.id === entry.documentId)
              ? 'Listed in your last archive check.'
              : 'Not found in the last checked archive list. The historical reference is retained.';
      }
    }
    function documentOptions(selected = '') {
      const items = context.documents;
      form.elements.documentId.innerHTML =
        '<option value="">No document reference</option>' +
        items
          .map(
            doc =>
              `<option value="${escape(doc.id)}">${escape(doc.metadata?.documentType || 'Document')} · ${escape(doc.metadata?.noticeDate || 'Date not\
 recorded')} · ${escape(doc.id.slice(0, 8))}</option>`
          )
          .join('') +
        (selected && !items.some(doc => doc.id === selected)
          ? `<option value="${escape(selected)}">Previous document reference — recheck before saving</option>`
          : '');
      form.elements.documentId.value = selected;
    }
    function entryMode(mode) {
      context.mode = mode;
      context.panel.querySelector('#reply-entry-fields').hidden = [
        'follow-up',
        'complaint'
      ].includes(mode);
      context.panel.querySelector('#complaint-fields').hidden =
        mode !== 'complaint';
      const original = record.entries.find(
          entry => entry.id === mode && entry.kind === 'received'
        ),
        latest = original
          ? [...record.entries]
              .reverse()
              .find(
                entry =>
                  entry.kind === 'correction' &&
                  entry.correctsId === original.id
              ) || original
          : null;
      const values = (mode === 'complaint' ? null : context.drafts.get(mode)) ||
        latest || {
          receivedOn: '',
          channel: 'post',
          text: '',
          reference: '',
          documentId: ''
        };
      for (const key of replyEntryKeys)
        if (key !== 'documentId') form.elements[key].value = values[key];
      documentOptions(values.documentId || '');
      context.panel.querySelector('#reply-outgoing').value =
        outgoing(context, mode) ||
        'No outgoing draft is available on this case.';
      form.elements.reviewed.checked = false;
    }
    form.elements.mode.addEventListener('change', () => {
      context.drafts.set(
        context.mode,
        context.mode === 'complaint' ? captureComplaint() : capture()
      );
      entryMode(form.elements.mode.value);
    });
    function dateWarning() {
      const dates = [notice, hearing].filter(Boolean).sort(),
        check = form.elements.checkDate.value,
        node = context.panel.querySelector('#reply-date-warning');
      node.hidden = !(check && dates[0] && check > dates[0]);
      node.textContent = node.hidden
        ? ''
        : `Your check date is after the existing notice or hearing date (${dates[0]}). It does not extend that deadline. Deal with the notice separately if\
 needed.`;
    }
    context.panel
      .querySelector('#reply-clear-plan')
      ?.addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        context.drafts.set(
          context.mode,
          context.mode === 'complaint' ? captureComplaint() : capture()
        );
        form.elements.mode.value = 'follow-up';
        entryMode('follow-up');
        form.elements.nextAction.value = '';
        form.elements.checkDate.value = '';
        form.elements.reviewed.checked = false;
        dateWarning();
        error.textContent =
          'Follow-up fields cleared in this form only. Review and save to keep this change; no case outcome has changed.';
      });
    const unreview = event => {
      if (!['reviewed', 'storageConsent'].includes(event.target.name))
        form.elements.reviewed.checked = false;
      dateWarning();
    };
    form.addEventListener('input', unreview);
    form.addEventListener('change', unreview);
    context.panel
      .querySelector('#reply-load-documents')
      .addEventListener('click', () =>
        run(context, async () => {
          const result = await documents(context);
          if (!result) return;
          context.documents = result;
          context.documentsLoaded = true;
          documentOptions(form.elements.documentId.value);
          historyAvailability();
          form.elements.reviewed.checked = false;
          context.panel.querySelector('#reply-document-status').textContent =
            result.length
              ? `${result.length} reviewed document(s) attached to this case. Choose only the copy you checked.`
              : 'No available reviewed documents are attached to this case. You can save without a document, or attach one in Letters and bills first.';
        })
      );
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!current(context) || context.busy || !form.reportValidity()) return;
      return run(context, async () => {
        if (!form.elements.reviewed.checked)
          throw new Error(
            'Review the reply, selected evidence and next step before saving.'
          );
        const mode = context.mode,
          entry = capture(),
          storageConsent =
            hasStorageConsent() || form.elements.storageConsent.checked;
        if (mode !== 'complaint')
          context.drafts.set('complaint', captureComplaint());
        if (!['follow-up', 'complaint'].includes(mode) && entry.documentId) {
          const prior =
            record.entries.some(
              value =>
                value.kind === 'received' &&
                value.id === mode &&
                value.documentId === entry.documentId
            ) ||
            record.entries.some(
              value =>
                value.kind === 'correction' &&
                value.correctsId === mode &&
                value.documentId === entry.documentId
            );
          if (
            !context.documents.some(value => value.id === entry.documentId) &&
            !prior
          )
            throw new Error(
              'Choose a reviewed document attached to this case from the archive, or leave the document blank.'
            );
          const fresh = await documents(context);
          if (!fresh) return;
          if (!fresh.some(value => value.id === entry.documentId))
            throw new Error(
              'That document is no longer available on this case. Your reply remains here; choose another reviewed copy or remove the document reference.'
            );
        }
        if (!current(context)) return;
        let next = record;
        if (mode === 'new')
          next = recordCorrespondence(
            record,
            {
              id: crypto.randomUUID(),
              ...entry,
              outgoingDraft: outgoing(context, mode)
            },
            today()
          );
        else if (mode === 'complaint') {
          const f = form.elements;
          next = appendComplaintEvent(
            record,
            {
              track: f.complaintTrack.value,
              recipient: f.complaintRecipient.value.trim(),
              event: {
                id: crypto.randomUUID(),
                kind: f.complaintKind.value,
                stage: f.complaintStage.value,
                date: f.complaintDate.value,
                reference: f.complaintReference.value.trim(),
                note: f.complaintNote.value,
                relatedId: f.complaintRelated.value,
                promisedDate: f.complaintPromised.value
              }
            },
            today()
          );
        } else if (mode !== 'follow-up')
          next = correctCorrespondence(
            record,
            mode,
            {id: crypto.randomUUID(), ...entry},
            today()
          );
        next = updateCorrespondenceFollowUp(next, {
          nextAction: form.elements.nextAction.value,
          checkDate: form.elements.checkDate.value
        });
        const reopen = form.elements.reopen?.checked === true,
          nextCase = correspondenceCase(next, context.originalCase, {reopen});
        const saved = await onSave(nextCase, {
          councilId: context.councilId,
          identityScope: context.identityScope,
          originalCase: structuredClone(context.originalCase),
          storageConsent,
          reopen
        });
        if (!current(context)) return;
        if (!saved)
          throw new Error(
            'Not saved. Your reply, correction and next-step details are still here. The case may have changed; check before trying again.'
          );
        context.originalCase = structuredClone(nextCase);
        context.record = structuredClone(next);
        context.drafts.delete(mode);
        render(context);
        toast?.(
          mode === 'complaint'
            ? storageConsent
              ? 'Stage record saved securely. Nothing was sent; legal deadlines and recovery are unchanged.'
              : 'Stage record kept in this tab only. Nothing was sent; it will be lost on reload.'
            : storageConsent
              ? reopen
                ? 'Reply record saved securely and case reopened for follow-up. Real deadlines are unchanged; nothing was sent.'
                : 'Reply record saved securely. Case status and real deadlines are unchanged; nothing was sent.'
              : 'Reply record kept in this tab only. It will be lost on reload; nothing was sent.'
        );
      });
    });
    const pendingComplaint = context.drafts.get('complaint');
    if (pendingComplaint)
      for (const key of complaintFieldKeys)
        form.elements[key].value = pendingComplaint[key];
    complaintControls(context, form);
    entryMode(context.mode);
    dateWarning();
    historyAvailability();
  }
  return {open, clear};
}
