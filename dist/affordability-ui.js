import {escapeHTML as escape, today} from './model.js';
import {guidanceStatus} from './guidance-status.js';
import {
  AFFORDABILITY_FREQUENCIES,
  AFFORDABILITY_ADVISER_STEPS,
  AFFORDABILITY_EVIDENCE,
  freshAffordability,
  validAffordability,
  affordabilityParseMoney,
  affordabilityFromCase,
  affordabilityDraft,
  affordabilityCase,
  AFFORDABILITY_EVENTS,
  freshAffordabilityEvent,
  affordabilityHistory,
  validAffordabilityHistoryCase,
  affordabilityMoneyLabel,
  AFFORDABILITY_PREPARATION,
  AFFORDABILITY_ADVICE_OUTCOMES,
  freshAffordabilityAdvice,
  validAffordabilityAdvice,
  appendAffordabilityAdviceEvent,
  affordabilityAdviceCase
} from './affordability-model.js';
const affordabilityInputMoney = value =>
  value === null ? '' : (value / 100).toFixed(2);
const affordabilityLink = (url, label) =>
  typeof url === 'string' && url.startsWith('https://')
    ? `<a class="button secondary" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}<span class="sr-only"> (opens another\
 website)</span></a>`
    : '';
export function initAffordability({
  modal,
  billAutofill,
  council,
  getIdentityScope = () => null,
  hasStorageConsent = () => false,
  getDocuments,
  onOpenDocument,
  onSave,
  toast
}) {
  let active = null;
  const current = context =>
    active === context &&
    context.panel?.isConnected &&
    council().id === context.councilId &&
    getIdentityScope() === context.identityScope;
  function clear() {
    const previous = active;
    previous?.billBinding?.clear();
    active = null;
    previous?.panel?.replaceChildren();
  }
  function open(existing = null) {
    const selected = council();
    if (!['newham', 'southwark'].includes(selected.id)) return false;
    const value = existing
      ? affordabilityFromCase(existing)
      : freshAffordability(selected.id);
    if (
      !value ||
      value.councilId !== selected.id ||
      (existing?.affordabilityAdvice &&
        !validAffordabilityAdvice(existing.affordabilityAdvice)) ||
      (existing &&
        affordabilityHistory(existing).length &&
        !validAffordabilityHistoryCase(existing))
    ) {
      clear();
      modal(
        'Keep your original payment-offer record',
        `<p>This saved preparation was edited or cannot be read safely. It has not been changed. Export the original case before preparing a separate\
 review.</p><label class="field">Original notes, read only<textarea readonly rows="10">${escape(existing?.notes || '')}</textarea></label>`
      );
      return false;
    }
    clear();
    const context = {
      selected,
      councilId: selected.id,
      identityScope: getIdentityScope(),
      originalCase: existing ? structuredClone(existing) : null,
      id: existing?.id || crypto.randomUUID(),
      value: structuredClone(value),
      draft: existing?.issue?.draft || '',
      busy: false
    };
    active = context;
    modal(
      'The offered payment plan is unaffordable',
      '<div id="affordability-panel"></div>'
    );
    context.panel = document.querySelector('#affordability-panel');
    render(context);
    return true;
  }
  function render(context) {
    context.billBinding?.clear();
    context.billBinding = null;
    if (!current(context)) return;
    const value = context.value,
      guidance = context.selected.moveRecoveryGuidance;
    const input = (name, label, type = 'text', extra = '') =>
      `<label class="field">${label}<input name="${name}" type="${type}" ${extra} value="${escape(value[name] || '')}"></label>`;
    const select = (name, label, options) =>
      `<label class="field">${label}<select name="${name}">${Object.entries(
        options
      )
        .map(
          ([key, text]) =>
            `<option value="${key}" ${value[name] === key ? 'selected' : ''}>${escape(text)}</option>`
        )
        .join('')}</select></label>`;
    context.panel.innerHTML = `<p>Prepare for a council conversation and a debt-adviser appointment. Councilo does not calculate what you can afford, negotiate\
 a plan or make a payment. Unknown figures can stay blank.</p><div class="notice warning"><strong>A request is not a new arrangement or a recovery\
 hold.</strong><p>${escape(guidance?.recoveryNote || 'Check the exact dates on your notice and contact the council promptly. An enquiry does not pause\
 recovery.')}</p></div>
   <h3>Start with advice, without entering your budget here</h3><p>Ask an independent debt adviser to help prepare and check a budget with you. Keep the full\
 budget, income, savings, health and benefit details with the adviser. Ask which evidence is needed and use the council’s secure route for any requested\
 financial information.</p><div class="button-row">${affordabilityLink(guidance?.routes?.advice?.url, 'Find independent debt\
 advice')}${affordabilityLink(context.selected.issueRoutes?.support, 'Open council payment support')}${affordabilityLink(context.selected.contact, 'Open\
 council contact route')}</div>${guidance?.checked ? `<p class="form-hint">Linked guidance checked ${escape(guidance.checked)}; review due\
 ${escape(guidance.reviewAfter)}. Check the official page before acting. No payment amount or eligibility rule is assumed.</p>` : ''}
   ${billAutofill ? '<div id="affordability-bill-fields"></div>' : ''}<form id="affordability-form" class="form-grid"><h3 class="full-width">1. Copy the offer,\
 if you have it</h3>${input('accountReference', 'Council tax account reference (optional)', 'text', 'maxlength="30"\
 autocomplete="off"')}${input('offerReference', 'Offer or correspondence reference (optional)', 'text', 'maxlength="80"')}${input('offerDate', 'Date on the\
 offer (optional)', 'date', `max="${today()}"`)}<label class="field">Payment amount the council offered (£; blank if unknown)<input name="offeredPence"\
 inputmode="decimal" maxlength="16" value="${escape(affordabilityInputMoney(value.offeredPence))}"></label>${select('offeredFrequency', 'Frequency stated in\
 the offer', AFFORDABILITY_FREQUENCIES)}${input('firstPaymentDate', 'First payment date stated in the offer (optional)', 'date')}<p class="form-hint\
 full-width">Recording an offer does not mean you accepted it. It does not create a payment, change a council balance or replace an existing arrangement.</p>
   <h3 class="full-width">2. Prepare for the adviser</h3>${select('adviserStep', 'My debt-advice\
 step', AFFORDABILITY_ADVISER_STEPS)}${input('adviserDate', 'Actual contact date or booked appointment date (optional)', 'date')}<fieldset class="full-width">\
<legend>Records to check with an adviser (labels only, not uploaded)</legend>${Object.entries(
     AFFORDABILITY_EVIDENCE
   )
     .map(
       ([key, label]) =>
         `<label class="checkbox-field"><input name="evidence-${escape(key)}" type="checkbox" ${value.evidence.includes(key) ? 'checked' : ''}>\
 ${escape(label)}</label>`
     )
     .join(
       ''
     )}<p class="form-hint">This checklist stores labels only. Use Letters and bills for a reviewed, redacted administrative letter or payment offer attached\
 to the saved case. Do not upload a full budget or income, savings, health or benefit evidence to this workflow.</p></fieldset>
   <h3 class="full-width">3. Your own proposal — optional</h3><p class="form-hint full-width">Leave this blank if you have not worked out a proposal with an\
 adviser. Councilo will ask the council about options without suggesting an amount.</p><label class="field">Amount I choose to propose (£; optional)<input\
 name="proposalPence" inputmode="decimal" maxlength="16" value="${escape(affordabilityInputMoney(value.proposalPence))}"></label>\
${select('proposalFrequency', 'Frequency for my optional proposal', AFFORDABILITY_FREQUENCIES)}<label class="checkbox-field full-width"><input\
 name="proposalConfirmed" type="checkbox"> If I entered a proposal, I chose it myself. Councilo has not assessed whether it is affordable; the council has not\
 accepted it.</label>
   <h3 class="full-width">4. Keep notice dates separate from my check date</h3>${input('deadline', 'Exact deadline on the notice\
 (optional)', 'date')}${input('hearingDate', 'Hearing date on the notice (optional)', 'date')}${input('checkDate', 'My next check date (optional)', 'date')}<p\
 class="form-hint full-width">A personal date does not extend a notice deadline or enable notifications. Device reminders require separate consent and a\
 running service. An adviser appointment is not a recovery hold.</p>${context.originalCase?.status === 'Done' ? '<label class="checkbox-field full-width">\
<input name="reopen" type="checkbox"> Reopen this completed case for follow-up, keeping earlier outcomes and replies.</label>' : ''}
   <h3 class="full-width">5. Review the request</h3><button type="button" class="button secondary" id="affordability-prepare">${context.draft ? 'Replace\
 request using these details' : 'Prepare council options and hold enquiry'}</button><p class="form-hint full-width">Preparing replaces the text below. Keep a\
 copy of any custom wording before replacing it. It does not send or save anything.</p><label class="field full-width">My exact request — editable, not\
 sent<textarea name="draft" maxlength="4000" rows="12">${escape(context.draft)}</textarea></label><label class="checkbox-field full-width"><input\
 name="reviewed" type="checkbox"> I checked the copied offer, dates, any unknowns and the exact request. This is my record, not council verification.</label>\
<label class="checkbox-field full-width"><input name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked disabled' : ''}>\
 ${hasStorageConsent() ? 'Save in my encrypted workspace using my existing permission.' : 'Save in my encrypted workspace (optional).'}</label><p\
 class="form-hint full-width">Without secure saving this stays in this tab and will be lost on reload or closing. Do not enter bank, card, password or PIN\
 details. Record the council’s exact response separately; an acknowledgement is not acceptance or a confirmed hold.</p><div id="affordability-error"\
 class="full-width" role="alert"></div><button class="button primary full-width">Save my preparation and request</button></form><button type="button"\
 class="button secondary" id="affordability-advice">Prepare and record adviser budget review</button><button type="button" class="button secondary"\
 id="affordability-history">Record an actual request, response, arrangement or hold</button><p>Save any preparation edits first. These dated records are\
 separate from the offer and your own proposal.</p>`;
    const form = context.panel.querySelector('#affordability-form'),
      error = context.panel.querySelector('#affordability-error');
    if (billAutofill) {
      const targets = [
          {
            field: 'accountReference',
            label: 'Council tax account reference',
            source: 'accountReference',
            maxLength: 30
          }
        ],
        live = () =>
          current(context) &&
          !context.busy &&
          context.panel.querySelector('#affordability-form') === form;
      context.billBinding = billAutofill.bind({
        host: context.panel.querySelector('#affordability-bill-fields'),
        councilId: context.councilId,
        label:
          'Copy only the account reference. A bill does not confirm a payment offer, affordable amount or recovery hold.',
        targets,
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
          for (const key of Object.keys(updates))
            form.elements[key].dispatchEvent?.(
              new Event('input', {bubbles: true})
            );
          return true;
        }
      });
    }
    const capture = () => ({
      ...value,
      ...Object.fromEntries(
        [
          'accountReference',
          'offerReference',
          'offerDate',
          'offeredFrequency',
          'firstPaymentDate',
          'proposalFrequency',
          'adviserStep',
          'adviserDate',
          'deadline',
          'hearingDate',
          'checkDate'
        ].map(key => [key, form.elements[key].value])
      ),
      offeredPence: affordabilityParseMoney(form.elements.offeredPence.value),
      proposalPence: affordabilityParseMoney(form.elements.proposalPence.value),
      evidence: Object.keys(AFFORDABILITY_EVIDENCE).filter(
        key => form.elements['evidence-' + key].checked
      )
    });
    function check(record) {
      if (!validAffordability(record))
        throw new Error(
          'Check the dates and choices. An optional proposal needs a frequency; clear its frequency when leaving the amount blank. Do not record an adviser\
 date unless contact or an appointment happened.'
        );
      if (
        record.offerDate > today() ||
        (record.adviserStep === 'contacted' && record.adviserDate > today())
      )
        throw new Error(
          'An actual offer or past contact cannot be dated in the future. A booked appointment can be.'
        );
      if (
        record.proposalPence !== null &&
        !form.elements.proposalConfirmed.checked
      )
        throw new Error(
          'Confirm that any proposed amount is your own choice, not an affordability recommendation.'
        );
      return record;
    }
    context.panel
      .querySelector('#affordability-prepare')
      .addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        try {
          const record = check(capture());
          form.elements.draft.value = affordabilityDraft(
            record,
            context.selected.name
          );
          form.elements.reviewed.checked = false;
          error.textContent = '';
        } catch (failure) {
          error.textContent = failure.message;
        }
      });
    const changed = event => {
      if (
        !['reviewed', 'storageConsent', 'proposalConfirmed'].includes(
          event.target.name
        )
      )
        form.elements.reviewed.checked = false;
      if (['proposalPence', 'proposalFrequency'].includes(event.target.name))
        form.elements.proposalConfirmed.checked = false;
    };
    form.addEventListener('input', changed);
    form.addEventListener('change', changed);
    context.panel
      .querySelector('#affordability-history')
      .addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        try {
          if (
            !context.originalCase ||
            JSON.stringify(capture()) !== JSON.stringify(context.value) ||
            form.elements.draft.value !== context.draft
          )
            throw new Error(
              'Save your current preparation and exact draft before recording an event. Your edits remain here.'
            );
          renderHistory(context);
        } catch (failure) {
          error.textContent = failure.message;
        }
      });
    context.panel
      .querySelector('#affordability-advice')
      .addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        try {
          if (
            !context.originalCase ||
            JSON.stringify(capture()) !== JSON.stringify(context.value) ||
            form.elements.draft.value !== context.draft
          )
            throw new Error(
              'Save your current preparation and exact draft before opening adviser review. Your edits remain here.'
            );
          renderAdvice(context);
        } catch (failure) {
          error.textContent = failure.message;
        }
      });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(context) || context.busy || !form.reportValidity()) return;
      try {
        if (!form.elements.reviewed.checked)
          throw new Error('Review the offer and exact request before saving.');
        const record = check(capture()),
          reopen = form.elements.reopen?.checked === true,
          nextCase = affordabilityCase(
            record,
            form.elements.draft.value,
            context.originalCase,
            context.id,
            {reopen}
          ),
          storageConsent =
            hasStorageConsent() || form.elements.storageConsent.checked;
        context.busy = true;
        const controls = [
          ...form.querySelectorAll('button,input,select,textarea')
        ];
        controls.forEach(control => (control.disabled = true));
        let saved;
        try {
          saved = await onSave(nextCase, {
            councilId: context.councilId,
            identityScope: context.identityScope,
            originalCase: context.originalCase
              ? structuredClone(context.originalCase)
              : null,
            storageConsent,
            reopen
          });
        } finally {
          context.busy = false;
          if (current(context))
            controls.forEach(
              control =>
                (control.disabled =
                  control.name === 'storageConsent' && hasStorageConsent())
            );
        }
        if (!current(context)) return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your offer and exact request are still here. Check the connection before retrying.'
          );
        context.originalCase = structuredClone(nextCase);
        context.value = record;
        context.draft = nextCase.issue.draft;
        render(context);
        toast?.(
          storageConsent
            ? 'Preparation saved securely. No request was sent and no arrangement or hold was agreed.'
            : 'Preparation kept in this tab only; it will be lost on reload. No request was sent.'
        );
      } catch (failure) {
        if (current(context))
          error.textContent =
            failure.message || 'The preparation could not be saved.';
      }
    });
  }
  function renderHistory(context) {
    if (!current(context)) return;
    const events = affordabilityHistory(context.originalCase),
      config = context.selected.recoverySupportGuidance,
      routes = config?.routes || {},
      supportStatus = guidanceStatus(
        context.selected.guidanceTopics?.recoverySupport ||
          (config ? {...config, availability: 'guidance-only'} : null)
      ),
      supported = Object.keys(AFFORDABILITY_EVENTS).filter(
        kind => !kind.startsWith('benefit-') || routes.benefitDeductions
      );
    const closed = new Set(
      events
        .filter(event =>
          ['benefit-confirmed', 'hold-ended'].includes(event.kind)
        )
        .map(event => event.relatedId)
    );
    context.panel.innerHTML = `<h3>Actual recovery-support history</h3><p>${escape(config?.note || 'A request, acknowledgement, decision, arrangement and hold\
 are separate records.')}</p><p>Only record something that happened outside Councilo. Nothing here changes your council balance, stops reminders, extends a\
 deadline or confirms that recovery has paused. Keep the original written confirmation.</p>${supportStatus.messages.map(message => `<p class="notice warning">\
${escape(message)}</p>`).join('')}<div class="button-row">${affordabilityLink(routes.council?.url, 'Open council contact\
 route')}${affordabilityLink(routes.arrangement?.url, 'Read arrangement / support options')}${affordabilityLink(routes.advice?.url, 'Find independent debt\
 advice')}</div>
   ${events.length ? events.map(event => `<article class="notice"><h4>${escape(AFFORDABILITY_EVENTS[event.kind])} · ${escape(event.date)}</h4><p>Account at\
 this event: ${escape(event.accountReference || 'Not recorded')} · ${escape(event.recipient)} · reference ${escape(event.reference || 'Not recorded')}</p><p>\
${escape(event.note)}</p>${event.kind === 'arrangement' ? `<p>Actual written arrangement recorded by you: ${escape(affordabilityMoneyLabel(event.amountPence))}\
 · ${escape(AFFORDABILITY_FREQUENCIES[event.frequency])}; first date ${escape(event.startDate || 'Not recorded')}. This is separate from the earlier offer and\
 proposal.</p>` : ''}${event.kind === 'hold' ? `<p>Confirmed scope recorded: ${escape(event.scope || 'Unknown — check before relying on it')}. Confirmed end\
 date: ${escape(event.endDate || 'Unknown — no indefinite hold assumed')}. ${closed.has(event.id) ? 'An end confirmation for this specific hold is recorded\
 below.' : event.endDate && event.endDate < today() ? 'The recorded end date has passed; check the current position.' : 'This record is not live verification\
 of a hold.'}</p>` : ''}${event.kind.startsWith('benefit-') ? `<p>Named liability order: ${escape(event.orderReference)}.\
 ${event.kind === 'benefit-request' && !closed.has(event.id) ? 'Confirmation pending — no active deduction inferred. Check your\
 post.' : event.kind === 'benefit-confirmed' ? 'Written deduction confirmation recorded by you for the linked request.' : 'A separate confirmation of this\
 request is recorded below.'}</p>` : ''}<p class="form-hint">Event reference: ${escape(event.id)}${event.relatedId ? ' · linked to\
 ' + escape(event.relatedId) : ''}</p></article>`).join('') : '<p>No structured support events recorded. Earlier manual contact notes remain in your case.</p>'}
   <form id="affordability-event-form" class="form-grid"><label class="field">What actually happened?<select name="eventKind">${supported.map(kind => `<option\
 value="${escape(kind)}">${escape(AFFORDABILITY_EVENTS[kind])}</option>`).join('')}</select></label><label class="field">Date this happened<input\
 name="eventDate" type="date" max="${today()}" value="${today()}" required></label><label class="field">Recipient / organisation that confirmed it<input\
 name="eventRecipient" maxlength="100" required></label><label class="field">Confirmation or contact reference (optional)<input name="eventReference"\
 maxlength="80"></label><label class="field full-width">Actual outcome, in one line (no health or financial evidence)<input name="eventNote" maxlength="400"\
 required></label>
   <fieldset id="arrangement-event-fields" class="full-width" hidden><legend>Terms actually agreed in writing — do not copy an unaccepted proposal</legend>\
<label class="field">Agreed payment amount (£; blank if not recorded)<input name="eventAmount" inputmode="decimal" maxlength="16"></label><label class="field">\
Agreed frequency<select name="eventFrequency">${Object.entries(
     AFFORDABILITY_FREQUENCIES
   )
     .map(([key, label]) => `<option value="${escape(key)}">${escape(label)}</option>`)
     .join(
       ''
     )}</select></label><label class="field">Agreed first payment date (optional)<input name="eventStart" type="date"></label></fieldset>
   <fieldset id="hold-event-fields" class="full-width" hidden><legend>What the written hold actually covers</legend><label class="field">Confirmed scope (blank\
 if unknown)<input name="eventScope" maxlength="240"></label><label class="field">Confirmed end date (blank if unknown)<input name="eventEnd" type="date">\
</label><p>Unknown scope or end date stays unknown. This does not create an indefinite hold.</p></fieldset>
   <fieldset id="benefit-event-fields" class="full-width" hidden><legend>Deduction request / confirmation</legend><p>\
${escape(config?.benefitDeductionPrerequisite || '')}</p><p>${escape(config?.postalConfirmationNote || '')}</p><label class="field">Named liability order\
 reference<input name="eventOrder" maxlength="80"></label><label class="checkbox-field"><input name="eventNamed" type="checkbox"> I checked that this liability\
 order names me. I am recording a request, not an active deduction or a new CTR claim.</label><div id="benefit-request-route"></div></fieldset>
   <label class="field full-width" id="related-event-field" hidden>Exact earlier request / hold<select name="eventRelated"><option value="">Choose the earlier\
 event</option></select></label><label class="checkbox-field full-width" id="written-event-field" hidden><input name="eventWritten" type="checkbox"> I have\
 actually received and checked written confirmation of this arrangement, hold, hold ending or deduction. For deductions, I checked the actual posted\
 confirmation; a request or acknowledgement alone is not enough.</label><label class="checkbox-field full-width"><input name="eventReviewed" type="checkbox"> I\
 checked this event, its recipient and any linked order or hold. It happened outside Councilo.</label><label class="checkbox-field full-width"><input\
 name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked disabled' : ''}> ${hasStorageConsent() ? 'Save using my existing encrypted-storage\
 permission.' : 'Save this update in my encrypted workspace (optional).'}</label><p class="form-hint full-width">With secure saving off the record stays in\
 this tab and is lost on reload.</p><div id="affordability-event-error" class="full-width" role="alert"></div><button type="submit" class="button primary">\
Record this actual event</button><button type="button" class="button secondary" id="affordability-history-back">Back to my preparation</button></form>`;
    const form = context.panel.querySelector('#affordability-event-form'),
      error = context.panel.querySelector('#affordability-event-error');
    function refreshRelated() {
      const kind = form.elements.eventKind.value,
        related = events.filter(
          event =>
            event.kind ===
              (kind === 'hold-ended' ? 'hold' : 'benefit-request') &&
            !closed.has(event.id)
        );
      form.elements.eventRelated.innerHTML =
        '<option value="">Choose the earlier event</option>' +
        related
          .map(
            event =>
              `<option value="${escape(event.id)}">${escape(event.date + ' · ' + event.recipient + ' · ' + (event.orderReference || event.scope || 'scope not\
 recorded'))}</option>`
          )
          .join('');
      form.elements.eventRelated.value = '';
    }
    function refresh() {
      const kind = form.elements.eventKind.value;
      for (const [id, show] of [
        ['arrangement-event-fields', kind === 'arrangement'],
        ['hold-event-fields', kind === 'hold'],
        ['benefit-event-fields', kind.startsWith('benefit-')],
        [
          'related-event-field',
          ['hold-ended', 'benefit-confirmed'].includes(kind)
        ],
        [
          'written-event-field',
          ['arrangement', 'hold', 'hold-ended', 'benefit-confirmed'].includes(
            kind
          )
        ]
      ])
        context.panel.querySelector('#' + id).hidden = !show;
      form.elements.eventNamed.disabled = kind !== 'benefit-request';
      form.elements.eventOrder.readOnly = kind === 'benefit-confirmed';
      const ready =
        kind === 'benefit-request' &&
        form.elements.eventNamed.checked &&
        form.elements.eventOrder.value.trim();
      context.panel.querySelector('#benefit-request-route').innerHTML = ready
        ? affordabilityLink(
            routes.benefitDeductions?.url,
            'Open the official deductions request yourself'
          )
        : '<p>Before opening a deductions request, confirm the named liability order and its reference. Councilo does not submit it or mark deductions as\
 started.</p>';
    }
    form.elements.eventKind.addEventListener('change', () => {
      form.elements.eventReviewed.checked = false;
      form.elements.eventWritten.checked = false;
      refreshRelated();
      refresh();
    });
    form.elements.eventRelated.addEventListener('change', () => {
      const prior = events.find(
        event => event.id === form.elements.eventRelated.value
      );
      if (prior) {
        form.elements.eventRecipient.value = prior.recipient;
        form.elements.eventOrder.value = prior.orderReference;
      }
      form.elements.eventReviewed.checked = false;
      refresh();
    });
    const unreview = event => {
      if (!['eventReviewed', 'storageConsent'].includes(event.target.name))
        form.elements.eventReviewed.checked = false;
      refresh();
    };
    form.addEventListener('input', unreview);
    form.addEventListener('change', unreview);
    refresh();
    context.panel
      .querySelector('#affordability-history-back')
      .addEventListener('click', () => {
        if (current(context) && !context.busy) render(context);
      });
    form.addEventListener('submit', async action => {
      action.preventDefault();
      if (!current(context) || context.busy || !form.reportValidity()) return;
      try {
        if (!form.elements.eventReviewed.checked)
          throw new Error('Review the actual event before recording it.');
        const kind = form.elements.eventKind.value,
          event = freshAffordabilityEvent(kind, form.elements.eventDate.value);
        event.accountReference = context.value.accountReference;
        event.recipient = form.elements.eventRecipient.value;
        event.reference = form.elements.eventReference.value;
        event.note = form.elements.eventNote.value;
        event.writtenConfirmed = form.elements.eventWritten.checked;
        if (kind === 'arrangement') {
          event.amountPence = affordabilityParseMoney(
            form.elements.eventAmount.value
          );
          event.frequency = form.elements.eventFrequency.value;
          event.startDate = form.elements.eventStart.value;
        }
        if (kind === 'hold') {
          event.scope = form.elements.eventScope.value;
          event.endDate = form.elements.eventEnd.value;
        }
        if (kind.startsWith('benefit-'))
          event.orderReference = form.elements.eventOrder.value;
        if (kind === 'benefit-request')
          event.namedOrderConfirmed = form.elements.eventNamed.checked;
        if (['hold-ended', 'benefit-confirmed'].includes(kind))
          event.relatedId = form.elements.eventRelated.value;
        const nextCase = affordabilityCase(
            context.value,
            context.draft,
            context.originalCase,
            context.id,
            {event}
          ),
          storageConsent =
            hasStorageConsent() || form.elements.storageConsent.checked;
        context.busy = true;
        const controls = [
          ...form.querySelectorAll('button,input,select,textarea')
        ];
        controls.forEach(control => (control.disabled = true));
        let saved;
        try {
          saved = await onSave(nextCase, {
            councilId: context.councilId,
            identityScope: context.identityScope,
            originalCase: structuredClone(context.originalCase),
            storageConsent,
            reopen: false,
            event
          });
        } finally {
          context.busy = false;
          if (current(context))
            controls.forEach(
              control =>
                (control.disabled =
                  control.name === 'storageConsent' && hasStorageConsent())
            );
        }
        if (!current(context)) return;
        if (!saved)
          throw new Error(
            'The event save was not confirmed. Your entries remain here; check the saved case before retrying.'
          );
        context.originalCase = structuredClone(nextCase);
        renderHistory(context);
        toast?.(
          storageConsent
            ? 'Actual event saved securely. No request was sent and no recovery action was changed.'
            : 'Event kept in this tab only; lost on reload. No council action was taken.'
        );
      } catch (failure) {
        if (current(context))
          error.textContent =
            failure.message || 'This event could not be recorded.';
      }
    });
  }
  function renderAdvice(context) {
    if (!current(context)) return;
    const record =
        context.originalCase.affordabilityAdvice || freshAffordabilityAdvice(),
      reviews = record.events.filter(event => event.kind === 'budget-reviewed');
    context.adviceDocuments = [];
    context.panel.innerHTML = `<button type="button" class="button secondary" id="advice-back">Back to saved preparation</button><h3>Build and review your\
 budget with an adviser</h3><p>Work with an independent debt adviser on income, essential spending, priority debts and a sustainable proposal. Keep that full\
 budget and all income, bank, health and benefit evidence with the adviser or the council’s appropriate secure process. Councilo stores only checklist labels,\
 your short administrative review record and optional reviewed redacted adviser-summary references.</p>\
${affordabilityLink(context.selected.moveRecoveryGuidance?.routes?.advice?.url, 'Find independent debt advice')}<p>A discussion or selected document is not\
 proof that a proposal was accepted or that recovery is on hold. The saved offer, exact draft and notice dates remain unchanged.</p>
   <form id="affordability-advice-form" class="form-grid"><fieldset class="full-width"><legend>Preparation to do privately with the adviser</legend>\
${Object.entries(
     AFFORDABILITY_PREPARATION
   )
     .map(
       ([key, label]) =>
         `<label class="checkbox-field"><input name="prepare-${escape(key)}" type="checkbox" ${record.preparation.includes(key) ? 'checked' : ''}>\
 ${escape(label)}</label>`
     )
     .join(
       ''
     )}</fieldset><label class="field">What are you recording?<select name="adviceAction"><option value="prepare">Save preparation checklist only</option>\
<option value="budget-reviewed">A budget review actually happened with an adviser</option><option value="evidence-sent">I sent the previously reviewed summary\
 outside Councilo</option></select></label><section id="advice-event-fields" class="full-width" hidden><div class="form-grid"><label class="field">Actual\
 date<input name="adviceDate" type="date" max="${today()}"></label><label class="field">Adviser organisation (or recipient for actual sending)<input\
 name="adviceOrganisation" maxlength="100"></label><label class="field">Reference (optional)<input name="adviceReference" maxlength="80"></label><label\
 class="field">Actual review outcome<select name="adviceOutcome">${Object.entries(
     AFFORDABILITY_ADVICE_OUTCOMES
   )
     .map(([key, label]) => `<option value="${escape(key)}">${escape(label)}</option>`)
     .join(
       ''
     )}</select></label><label class="field">Proposal discussed with the adviser (£; optional, not calculated)<input name="adviceProposal" inputmode="decimal">\
</label><label class="field">Proposal frequency<select name="adviceFrequency">${Object.entries(
     AFFORDABILITY_FREQUENCIES
   )
     .map(([key, label]) => `<option value="${escape(key)}">${escape(label)}</option>`)
     .join(
       ''
     )}</select></label><label class="field">Earlier review (for recording actual sending)<select name="adviceRelated"><option value="">Choose the exact\
 review</option>${reviews.map(event => `<option value="${escape(event.id)}">${escape(event.date)} · ${escape(event.organisation)} ·\
 ${escape(event.reference || 'No reference')}</option>`).join('')}</select></label><label class="field full-width">Short administrative outcome — no budget or\
 sensitive details<textarea name="adviceNote" maxlength="800" rows="3"></textarea></label></div><button type="button" class="button secondary"\
 id="advice-load">Choose existing reviewed adviser summaries</button><p id="advice-document-status">No archive records loaded. Save a redacted administrative\
 summary as Other or Confirmation and attach it to this saved case in Letters and bills first, with the same Council Tax reference recorded on this preparation\
 (or both blank if unknown). Do not upload a full budget or financial/health/benefit evidence.</p><div id="advice-documents"></div><label\
 class="checkbox-field"><input name="adviceDocumentsReviewed" type="checkbox"> Any selected documents are reviewed redacted administrative adviser summaries\
 only. No full budget, bank, income, health or benefit evidence is included.</label><label class="checkbox-field"><input name="adviceOccurred" type="checkbox">\
 This review or sending actually happened, and any proposal is recorded as discussed with my adviser. Councilo has not assessed affordability, sent anything or\
 obtained agreement.</label></section><label class="checkbox-field full-width"><input name="adviceReviewed" type="checkbox"> I checked this preparation or\
 actual event and its document references.</label><label class="checkbox-field full-width"><input name="storageConsent" type="checkbox"\
 ${hasStorageConsent() ? 'checked disabled' : ''}> ${hasStorageConsent() ? 'Save encrypted using my existing permission.' : 'Save encrypted (optional; sign-in\
 required).'}</label><p>With secure saving off, records stay in this tab and are lost on reload. Linked documents are not sent to anyone.</p><div\
 id="advice-error" role="alert"></div><button class="button primary">Save my adviser record</button></form><div id="advice-document-preview"></div><h4>Recorded\
 reviews and sending</h4>${record.events.map(event => `<details><summary>${event.kind === 'budget-reviewed' ? 'Adviser review recorded by you' : 'Sending\
 recorded by you — not verified'} · ${escape(event.date)}</summary><p>${escape(event.organisation)} · ${escape(event.reference || 'No reference')} ·\
 ${escape(AFFORDABILITY_ADVICE_OUTCOMES[event.outcome])}</p><p>${escape(event.note)}</p><p>Discussed proposal: ${event.proposalPence === null ? 'Not\
 recorded' : escape(affordabilityMoneyLabel(event.proposalPence)) + ' · ' + escape(AFFORDABILITY_FREQUENCIES[event.proposalFrequency])}. Not an accepted\
 arrangement.</p><p>Document references: ${event.documentIds.map(id => escape(id)).join(', ') || 'None'}. Availability has not been checked; a reference is not\
 an attached or sent file.</p></details>`).join('') || '<p>No adviser review or sending event recorded.</p>'}`;
    const form = context.panel.querySelector('#affordability-advice-form'),
      error = context.panel.querySelector('#advice-error'),
      f = form.elements;
    async function load() {
      if (!context.identityScope || typeof getDocuments !== 'function')
        throw new Error(
          'Sign in and securely save this case before choosing archived summaries. You can record a review without a document.'
        );
      const result = await getDocuments({
        councilId: context.councilId,
        identityScope: context.identityScope,
        caseId: context.id
      });
      if (!current(context)) return null;
      if (
        result?.identityScope !== context.identityScope ||
        !Array.isArray(result.documents)
      )
        throw new Error(
          'Archive identity could not be confirmed. Reopen after checking your session.'
        );
      return result.documents.filter(
        item =>
          item.council === context.councilId &&
          item.caseId === context.id &&
          item.status === 'ready' &&
          ['other', 'confirmation'].includes(item.metadata?.documentType) &&
          item.metadata.accountReference === context.value.accountReference
      );
    }
    const changed = e => {
      if (!['adviceReviewed', 'storageConsent'].includes(e.target.name))
        f.adviceReviewed.checked = false;
      if (e.target.name?.startsWith('advice-doc-'))
        f.adviceDocumentsReviewed.checked = false;
    };
    form.addEventListener('input', changed);
    form.addEventListener('change', changed);
    const action = () => {
      const sent = f.adviceAction.value === 'evidence-sent';
      context.panel.querySelector('#advice-event-fields').hidden =
        f.adviceAction.value === 'prepare';
      for (const key of ['adviceOutcome', 'adviceProposal', 'adviceFrequency'])
        f[key].disabled = sent;
      f.adviceRelated.disabled = !sent;
      f.adviceOccurred.checked = false;
      f.adviceReviewed.checked = false;
    };
    f.adviceAction.addEventListener('change', action);
    action();
    const adviceSignature = () =>
      JSON.stringify(
        Object.entries(f)
          .filter(
            ([key]) =>
              ![
                'adviceReviewed',
                'adviceOccurred',
                'adviceDocumentsReviewed',
                'storageConsent'
              ].includes(key)
          )
          .map(([key, control]) => [key, control.value, control.checked])
      );
    const originalSignature = adviceSignature();
    context.panel
      .querySelector('#advice-back')
      .addEventListener('click', () => {
        if (!current(context) || context.busy) return;
        if (adviceSignature() !== originalSignature) {
          error.textContent =
            'Save your adviser preparation or event before returning. Your entered details remain here.';
          return;
        }
        render(context);
      });
    context.panel
      .querySelector('#advice-load')
      .addEventListener('click', async () => {
        if (!current(context) || context.busy) return;
        context.busy = true;
        try {
          const result = await load();
          if (!result) return;
          context.adviceDocuments = result;
          context.panel.querySelector('#advice-documents').innerHTML = result
            .map(
              item =>
                `<label class="checkbox-field"><input name="advice-doc-${escape(item.id)}" type="checkbox"> ${escape(item.metadata.documentType)} ·\
 ${escape(item.metadata.noticeDate || 'No date')} · ${escape(item.id.slice(0, 8))}</label>${typeof onOpenDocument === 'function' ? `<button type="button"\
 data-advice-open="${escape(item.id)}">Review this archived summary</button>` : ''}`
            )
            .join('');
          for (const button of context.panel.querySelectorAll(
            '[data-advice-open]'
          ))
            button.addEventListener('click', async () => {
              if (!current(context) || context.busy) return;
              try {
                const fresh = await load();
                if (!fresh) return;
                if (!fresh.some(item => item.id === button.dataset.adviceOpen))
                  throw new Error(
                    'This summary is no longer available on this case.'
                  );
                const result = await onOpenDocument({
                  documentId: button.dataset.adviceOpen,
                  councilId: context.councilId,
                  identityScope: context.identityScope,
                  caseId: context.id
                });
                if (!current(context)) return;
                const doc = result?.document;
                if (
                  result?.identityScope !== context.identityScope ||
                  doc?.id !== button.dataset.adviceOpen ||
                  doc.council !== context.councilId ||
                  doc.caseId !== context.id ||
                  doc.redactionConfirmed !== true ||
                  !doc.reviewedAt ||
                  !['other', 'confirmation'].includes(
                    doc.metadata?.documentType
                  ) ||
                  doc.metadata.accountReference !==
                    context.value.accountReference ||
                  !Array.isArray(doc.pages) ||
                  !doc.pages.length ||
                  doc.pages.length > 8 ||
                  doc.pages.some(
                    page =>
                      typeof page.png !== 'string' ||
                      page.png.length > 12 * 1024 * 1024 ||
                      !/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(page.png)
                  )
                )
                  throw new Error(
                    'The reviewed summary could not be verified for this account and case.'
                  );
                context.panel.querySelector(
                  '#advice-document-preview'
                ).innerHTML =
                  '<h4>Review this redacted archived copy</h4><p>Your pending adviser fields above remain unchanged. This copy has not been sent.</p>' +
                  doc.pages
                    .map(
                      (page, index) =>
                        `<img alt="Archived adviser summary page ${escape(index + 1)}" style="max-width:100%" src="data:image/png;base64,${escape(page.png)}">`
                    )
                    .join('');
              } catch (failure) {
                if (current(context)) error.textContent = failure.message;
              }
            });
          context.panel.querySelector('#advice-document-status').textContent =
            result.length
              ? 'Select at most three summaries after checking their actual content. Selected does not mean sent.'
              : 'No eligible reviewed summaries attached to this case. A review can be recorded without a document.';
          f.adviceDocumentsReviewed.checked = false;
          f.adviceReviewed.checked = false;
        } catch (failure) {
          if (current(context)) error.textContent = failure.message;
        } finally {
          context.busy = false;
        }
      });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(context) || context.busy || !form.reportValidity()) return;
      context.busy = true;
      const initialControls = [
          ...form.querySelectorAll('button,input,select,textarea')
        ],
        initialDisabled = initialControls.map(control => control.disabled);
      initialControls.forEach(control => (control.disabled = true));
      try {
        if (!f.adviceReviewed.checked)
          throw new Error(
            'Review the checklist, actual event and any document references first.'
          );
        let next = {
          ...structuredClone(record),
          preparation: Object.keys(AFFORDABILITY_PREPARATION).filter(
            key => f['prepare-' + key].checked
          )
        };
        if (f.adviceAction.value !== 'prepare') {
          if (!f.adviceOccurred.checked)
            throw new Error(
              'Confirm that this adviser review or sending actually happened.'
            );
          const prior = reviews.find(item => item.id === f.adviceRelated.value),
            sent = f.adviceAction.value === 'evidence-sent';
          if (sent && !prior)
            throw new Error(
              'Choose the exact earlier adviser review before recording sending.'
            );
          const ids = sent
            ? prior.documentIds
            : context.adviceDocuments
                .filter(item => f['advice-doc-' + item.id]?.checked)
                .map(item => item.id);
          if (ids.length && !f.adviceDocumentsReviewed.checked)
            throw new Error(
              'Check that each selected copy is a redacted administrative adviser summary only.'
            );
          if (ids.length) {
            const fresh = await load();
            if (!fresh) return;
            if (ids.some(id => !fresh.some(item => item.id === id)))
              throw new Error(
                'A selected summary is no longer available on this case. Existing history is retained.'
              );
          }
          if (!current(context)) return;
          next = appendAffordabilityAdviceEvent(
            next,
            {
              id: crypto.randomUUID(),
              kind: f.adviceAction.value,
              date: f.adviceDate.value,
              accountReference: context.value.accountReference,
              organisation: f.adviceOrganisation.value.trim(),
              reference: f.adviceReference.value.trim(),
              note: f.adviceNote.value.trim(),
              outcome: sent ? prior.outcome : f.adviceOutcome.value,
              proposalPence: sent
                ? prior.proposalPence
                : affordabilityParseMoney(f.adviceProposal.value),
              proposalFrequency: sent
                ? prior.proposalFrequency
                : f.adviceFrequency.value,
              documentIds: ids,
              relatedReviewId: sent ? prior.id : ''
            },
            context.value.accountReference,
            today()
          );
        }
        const nextCase = affordabilityAdviceCase(next, context.originalCase),
          storageConsent = hasStorageConsent() || f.storageConsent.checked;
        context.busy = true;
        const controls = [
          ...form.querySelectorAll('button,input,select,textarea')
        ];
        controls.forEach(control => (control.disabled = true));
        let saved;
        try {
          saved = await onSave(nextCase, {
            councilId: context.councilId,
            identityScope: context.identityScope,
            originalCase: structuredClone(context.originalCase),
            storageConsent,
            adviserAdvice: true
          });
        } finally {
          context.busy = false;
          if (current(context)) {
            controls.forEach(
              control =>
                (control.disabled =
                  control.name === 'storageConsent' && hasStorageConsent())
            );
            action();
          }
        }
        if (!current(context)) return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your adviser record remains here; check the saved case before retrying.'
          );
        context.originalCase = structuredClone(nextCase);
        renderAdvice(context);
        toast?.(
          storageConsent
            ? 'Adviser record saved securely. Nothing was sent; no arrangement or hold was agreed.'
            : 'Adviser record kept in this tab only; lost on reload. Nothing was sent.'
        );
      } catch (failure) {
        if (current(context))
          error.textContent =
            failure.message || 'The adviser record could not be saved.';
      } finally {
        context.busy = false;
        if (
          current(context) &&
          context.panel.querySelector('#affordability-advice-form') === form
        )
          initialControls.forEach(
            (control, index) => (control.disabled = initialDisabled[index])
          );
      }
    });
  }
  return {open, clear};
}
