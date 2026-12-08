import {paymentReviewGuidance} from './guidance-status.js';
import {escapeHTML as escape, today, STATUSES} from './model.js';
import {
  ISSUE_KINDS,
  ISSUE_INTENTS,
  EVIDENCE_LABELS,
  createIssuePack,
  validateAgentSeed
} from './issues.js';

export function initIssue({
  modal,
  close,
  toast,
  council,
  onTrack,
  onAgent,
  hasStorageConsent = () => false,
  getIdentityScope = () => null,
  getDocumentIds = () => [],
  onOpenDocument = () => {},
  onRecordReply = () => false,
  formDrafts,
  billAutofill
}) {
  let active = null;
  const current = context =>
    active === context &&
    context.identityScope === getIdentityScope() &&
    context.selected.id === council().id &&
    document.querySelector('#issue-panel') === context.panel;
  document.querySelector('#dialog').addEventListener('close', () => {
    if (document.querySelector('#dialog').open) return;
    active?.billBinding?.clear();
    active?.draftBinding?.detach();
    active = null;
    document.querySelector('#issue-panel')?.remove();
  });
  const routeLink = (selected, key, label) => {
    const raw = selected.issueRoutes?.[key];
    if (!raw) return '';
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:') return '';
      return `<a class="button secondary" href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">${escape(label)}<span class="sr-only"> (opens a\
 new tab)</span></a>`;
    } catch {
      return '';
    }
  };
  const sources = selected => {
    const routes = selected.issueRoutes;
    if (!routes?.evidence) return '';
    return `<details><summary>Why this flow exists</summary><p>Published complaints evidence describes missed replies and handling problems. The sources inform\
 this flow; they do not establish how often each problem happens.</p>${routeLink(selected, 'evidence', routes.evidenceTitle || 'Read the published source')}<p\
 class="form-hint">Sources checked ${escape(routes.checked || 'date not recorded')}.</p></details>`;
  };

  function open(savedCase = null) {
    const selected = council();
    if (!['newham', 'southwark'].includes(selected.id)) {
      toast('This flow currently covers Newham and Southwark.');
      return;
    }
    active?.draftBinding?.detach();
    active = {
      originalCase: savedCase ? structuredClone(savedCase) : null,
      identityScope: getIdentityScope(),
      selected,
      documents: getDocumentIds(savedCase),
      status: savedCase?.status || 'Draft',
      contactNote: '',
      logs: savedCase?.logs || [],
      caseId: savedCase?.id || '',
      facts: savedCase?.issue
        ? structuredClone(savedCase.issue.facts)
        : {
            kind: '',
            intent: '',
            what: '',
            outcome: '',
            contactDate: '',
            deadline: '',
            checkDate: '',
            reference: '',
            confirmation: 'unsure',
            followUp: false,
            evidence: [],
            noticeStage: '',
            hearingDate: ''
          },
      pack: null,
      draft: savedCase?.issue?.draft || '',
      tracked: false,
      tracking: false
    };
    if (savedCase?.issue) active.pack = createIssuePack(active.facts, selected);
    modal('Resolve a council tax problem', '<div id="issue-panel"></div>');
    active.panel = document.querySelector('#issue-panel');
    if (active.pack) renderPack(active);
    else renderForm(active);
  }

  const draftFactKeys = [
    'kind',
    'intent',
    'what',
    'outcome',
    'contactDate',
    'deadline',
    'checkDate',
    'reference',
    'confirmation',
    'noticeStage',
    'hearingDate'
  ];
  function bindDraft(context, mode, form, refresh) {
    if (!formDrafts) return;
    const read = () => ({
      ...Object.fromEntries(
        draftFactKeys.map(key => [
          key,
          form ? form.elements[key].value : context.facts[key] || ''
        ])
      ),
      followUp: form
        ? form.elements.followUp.checked
        : !!context.facts.followUp,
      evidence: form
        ? Array.from(form.querySelectorAll('[name="evidence"]'))
            .filter(input => input.checked)
            .map(input => input.value)
        : [...context.facts.evidence],
      draft: context.draft,
      contactNote: context.contactNote,
      mode
    });
    context.readDraft = read;
    context.draftBinding = formDrafts.bind({
      kind: 'issue',
      councilId: context.selected.id,
      recordId: context.caseId,
      baseRecord: context.originalCase,
      host: context.panel.querySelector('#issue-draft-status'),
      isCurrent: () => current(context),
      acceptedDraft: context.acceptedDraft || null,
      read,
      restore: fields => {
        if (!current(context) || context.tracking) return false;
        const facts = {
          ...Object.fromEntries(draftFactKeys.map(key => [key, fields[key]])),
          followUp: fields.followUp,
          evidence: [...fields.evidence]
        };
        context.facts = facts;
        context.draft = fields.draft;
        context.contactNote = fields.contactNote;
        try {
          context.pack =
            fields.mode === 'facts' && !fields.draft
              ? null
              : createIssuePack(facts, context.selected);
        } catch {
          context.pack = null;
        }
        if (form && fields.mode === 'facts') {
          for (const key of draftFactKeys)
            form.elements[key].value = fields[key];
          form.elements.followUp.checked = fields.followUp;
          form
            .querySelectorAll('[name="evidence"]')
            .forEach(
              input => (input.checked = fields.evidence.includes(input.value))
            );
          refresh();
          return true;
        }
        context.acceptedDraft = context.draftBinding.metadata().expectedDraft;
        if (fields.mode === 'message' && context.pack) renderPack(context);
        else renderForm(context);
        return true;
      }
    });
    context.acceptedDraft = null;
    if (form) {
      for (const name of [...draftFactKeys, 'followUp']) {
        form.elements[name].dataset ??= {};
        form.elements[name].dataset.formDraftField = '';
      }
      form.querySelectorAll('[name="evidence"]').forEach(input => {
        input.dataset ??= {};
        input.dataset.formDraftField = '';
      });
      const changed = () => context.draftBinding?.changed();
      form.addEventListener('input', changed);
      form.addEventListener('change', changed);
      form.addEventListener('focusout', () => {
        void context.draftBinding?.flush();
      });
    }
  }

  function detachDraft(context) {
    context.acceptedDraft ??= context.draftBinding?.acceptedDraft() || null;
    context.draftBinding?.detach();
    context.draftBinding = null;
  }

  function routeNotice(context, kind, intent, deadline = '') {
    const selected = context.selected;
    const payment = paymentReviewGuidance(selected, {
      context: kind === 'support-delay' ? 'ctr' : 'general',
      asOf: today()
    });
    const urgent =
      kind === 'urgent-notice' ||
      (kind === 'support-delay' && Boolean(deadline));
    const explanation = !Object.hasOwn(ISSUE_INTENTS, intent)
      ? 'Choose whether you are asking a question, complaining about the service, or challenging a decision. These use different routes.'
      : intent === 'complaint'
        ? 'A service complaint is about handling, delay or communication. It does not replace a challenge to liability, a discount decision or recovery action.\
 Use the official complaint route yourself; automated complaint forms are not enabled.'
        : intent === 'challenge'
          ? 'Disagreeing with liability or a discount decision needs the relevant review or appeal route. A service complaint does not replace it. Check the\
 decision letter and official guidance; this app does not calculate an appeal deadline.'
          : 'Use an enquiry to ask for information or follow up an existing matter. A new discount, refund or other application may need a separate form. Do\
 not submit a new application through a general enquiry.';
    return `${['challenge', 'complaint'].includes(intent) ? `<aside class="notice" aria-label="Payments during a challenge"><strong>Payments while a decision\
 is reviewed</strong>${payment.paragraphs.map(text => `<p>${escape(text)}</p>`).join('')}<div class="button-row">${payment.routes.map(route => `<a\
 class="button secondary" href="${escape(route.url)}" target="_blank" rel="noopener noreferrer">${escape(route.label)}</a>`).join('')}</div></aside>\
` : ''}${kind === 'support-delay' ? '<div class="notice"><strong>Chase an existing Council Tax Reduction claim</strong><p>An acknowledgement is not an award or\
 a confirmed recovery hold. Ask the council to confirm any hold in writing and what it covers. Keep notice deadlines separate from your own chase date. Do not\
 enter income, savings, health details or benefit evidence here; this prepares an administrative enquiry, not a new claim.</p></div>' : ''}${urgent ? `<div\
 class="notice danger"><strong>Do not wait on this draft.</strong><p>${deadline ? `The exact date you entered is ${escape(deadline)}. Check it against your\
 notice.` : 'Check the exact deadline on the letter now.'} Contact the council or a debt adviser promptly. Saving a case or making a complaint does not pause\
 recovery.</p>${routeLink(selected, 'support', 'Council payment support')}</div>` : ''}<div class="notice"><p>${explanation}</p><div class="button-row">\
${Object.hasOwn(ISSUE_INTENTS, intent) ? routeLink(selected, intent === 'inquiry' ? 'contact' : intent, intent === 'complaint' ? 'Official complaints\
 route' : intent === 'challenge' ? 'Official challenge guidance' : 'Official enquiry\
 route') : ''}${intent && intent !== 'challenge' ? routeLink(selected, 'challenge', 'Disagree with a decision?') : ''}</div></div>`;
  }

  function bindBill(context, input, maxLength) {
    if (!billAutofill) return;
    const panel = context.panel,
      host = panel.querySelector('#issue-bill-fields');
    if (!host) return;
    const live = () =>
        current(context) && !context.tracking && input.isConnected,
      targets = [
        {
          field: 'text',
          label: 'Labelled bill account, property and year',
          source: 'billContext',
          maxLength,
          mode: 'append'
        }
      ];
    context.billBinding = billAutofill.bind({
      host,
      councilId: context.selected.id,
      label:
        'Add bill context to your own words. The earlier enquiry or claim reference is never replaced with a council tax account number.',
      targets,
      isCurrent: live,
      read: () => ({
        text: input.value,
        __form: JSON.stringify(
          Array.from(panel.querySelectorAll('input,select,textarea'))
            .filter(n => !host.contains(n))
            .map(n => [n.name || n.id, n.value, !!n.checked])
        )
      }),
      apply: updates => {
        if (
          !live() ||
          Object.keys(updates).length !== 1 ||
          typeof updates.text !== 'string' ||
          updates.text.length > maxLength
        )
          return false;
        input.value = updates.text;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        return true;
      }
    });
  }
  function renderForm(context) {
    context.billBinding?.clear();
    detachDraft(context);
    const panel = document.querySelector('#issue-panel');
    panel.innerHTML = `<p>Start with four questions. Add dates and earlier contact details if you have them. Nothing is sent to the council.</p>
      ${formDrafts ? '<div id="issue-draft-status"></div>' : ''}${billAutofill ? '<div id="issue-bill-fields"></div>' : ''}<form id="issue-form"\
 class="form-grid">
        <label class="field full-width">What needs resolving?<select name="kind" required><option value="">Choose the issue</option>${Object.entries(
          ISSUE_KINDS
        )
          .map(
            ([key, value]) =>
              `<option value="${escape(key)}">${escape(value.label)}</option>`
          )
          .join('')}</select></label>
        <label class="field full-width">What do you want the council to do?<select name="intent" required><option value="">Choose what you need</option>\
${Object.entries(
          ISSUE_INTENTS
        )
          .map(
            ([key, label]) =>
              `<option value="${escape(key)}">${escape({inquiry: 'Answer a question or give an update', complaint: 'Look into how I was treated or a service\
 problem', challenge: 'Review a decision I disagree with'}[key] || label)}</option>`
          )
          .join('')}</select></label>
        <div id="issue-route-note" class="full-width"></div>
        <label class="field full-width">What happened?<textarea name="what" maxlength="1000" rows="4" required placeholder="Include the dates and facts you can\
 confirm. Leave out bank details, passwords, PINs and sensitive personal details."></textarea></label>
        <label class="field full-width">What outcome are you asking for?<textarea name="outcome" maxlength="500" rows="3" required placeholder="e.g. Explain\
 where my payment was allocated and confirm the corrected balance in writing."></textarea></label>
        <details id="issue-notice-details" class="full-width"><summary>Notice, hearing or payment deadline? Add the exact dates</summary><div class="form-grid">
        <label class="field full-width">Notice stage (for an urgent notice)<select name="noticeStage"><option value="">Not sure / not applicable</option>\
<option value="reminder">Reminder</option><option value="final-notice">Final notice</option><option value="summons">Summons</option><option\
 value="enforcement">Enforcement / liability order</option></select></label><label class="field">Hearing date on your notice (optional)<input\
 name="hearingDate" type="date"></label><label class="field">Exact deadline on your notice (optional)<input name="deadline" type="date"></label>
        </div></details>
        <details id="issue-contact-details" class="full-width"><summary>Earlier contact or application details (optional)</summary><div class="form-grid">\
<label class="field"><span id="issue-contact-label">Previous contact date (optional)</span><input name="contactDate" type="date" max="${today()}"></label>
        <label class="field full-width"><span id="issue-reference-label">Earlier enquiry/application confirmation reference (optional)</span><input\
 name="reference" maxlength="80" autocomplete="off"><span class="form-hint">Use an acknowledgement reference, not your council tax account number.</span>\
</label>
        <label class="field full-width"><span id="issue-confirmation-label">Have you received written confirmation of the earlier contact?</span><select\
 name="confirmation"><option value="unsure">Unsure / not applicable</option><option value="yes">Yes</option><option value="no">No</option></select></label>
        <label class="checkbox-field full-width"><input name="followUp" type="checkbox"> I am following up an existing enquiry or application, not starting a\
 new application.</label>
        </div></details>
        <details id="issue-evidence-details" class="full-width"><summary>Documents to mention and my next check date (optional)</summary><div class="form-grid">
        <label class="field full-width">My next check date (optional)<input name="checkDate" type="date"><span class="form-hint">A personal reminder you\
 choose. It is not a council or appeal deadline and is not included in your message. An urgent notice deadline takes priority in the tracker.</span></label>
        <fieldset class="full-width"><legend>Evidence available to provide (optional)</legend>${Object.entries(
          EVIDENCE_LABELS
        )
          .map(
            ([key, label]) =>
              `<label class="checkbox-field"><input type="checkbox" name="evidence" value="${escape(key)}">${escape(label)}</label>`
          )
          .join(
            ''
          )}<p class="form-hint">Only document labels are recorded. No files are uploaded or attached. Keep originals and provide them through the council’s\
 official channel.</p></fieldset></div></details>
        <div id="issue-error" class="full-width" role="alert"></div>
        <div class="form-actions full-width"><button type="submit" class="button primary">Prepare my message</button><button type="button" id="issue-cancel"\
 class="button secondary">Cancel</button></div>
      </form>${sources(context.selected)}`;
    const form = panel.querySelector('#issue-form');
    for (const name of [
      'kind',
      'intent',
      'what',
      'outcome',
      'contactDate',
      'deadline',
      'checkDate',
      'reference',
      'confirmation',
      'noticeStage',
      'hearingDate'
    ])
      form.elements[name].value =
        context.facts[name] || (name === 'confirmation' ? 'unsure' : '');
    form.elements.followUp.checked = context.facts.followUp;
    form.querySelectorAll('[name="evidence"]').forEach(input => {
      input.checked = context.facts.evidence.includes(input.value);
    });
    const refresh = () => {
      const support = form.elements.kind.value === 'support-delay';
      if (
        form.elements.kind.value === 'urgent-notice' ||
        form.elements.deadline.value ||
        form.elements.hearingDate.value ||
        form.elements.noticeStage.value
      )
        panel.querySelector('#issue-notice-details').open = true;
      if (
        support ||
        form.elements.contactDate.value ||
        form.elements.reference.value ||
        form.elements.followUp.checked
      )
        panel.querySelector('#issue-contact-details').open = true;
      panel.querySelector('#issue-contact-label').textContent = support
        ? 'Original Council Tax Reduction claim date (optional if unknown)'
        : 'Previous contact date (optional)';
      panel.querySelector('#issue-reference-label').textContent = support
        ? 'Original claim / acknowledgement reference (optional if unknown)'
        : 'Earlier enquiry/application confirmation reference (optional)';
      panel.querySelector('#issue-confirmation-label').textContent = support
        ? 'Have you received a written claim acknowledgement? This does not confirm a recovery hold.'
        : 'Have you received written confirmation of the earlier contact?';
      panel.querySelector('#issue-route-note').innerHTML = routeNotice(
        context,
        form.elements.kind.value,
        form.elements.intent.value,
        form.elements.deadline.value || form.elements.hearingDate.value
      );
    };
    for (const name of ['kind', 'intent', 'deadline', 'hearingDate'])
      form.elements[name].addEventListener('change', refresh);
    refresh();
    bindDraft(context, 'facts', form, refresh);
    bindBill(context, form.elements.what, 1000);
    form.addEventListener(
      'invalid',
      event => {
        let parent = event.target?.parentElement;
        while (parent && parent !== form) {
          if (parent.tagName === 'DETAILS') parent.open = true;
          parent = parent.parentElement;
        }
      },
      true
    );
    panel.querySelector('#issue-cancel').addEventListener('click', close);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(context) || !form.reportValidity()) return;
      const data = new FormData(form);
      const facts = Object.fromEntries(
        [
          'kind',
          'intent',
          'what',
          'outcome',
          'contactDate',
          'deadline',
          'checkDate',
          'reference',
          'confirmation',
          'noticeStage',
          'hearingDate'
        ].map(name => [name, String(data.get(name) || '')])
      );
      facts.followUp = data.has('followUp');
      facts.evidence = data.getAll('evidence');
      try {
        const pack = createIssuePack(facts, context.selected);
        const before = context.readDraft
          ? JSON.stringify(context.readDraft())
          : null;
        if (context.draftBinding && !(await context.draftBinding.flush())) {
          panel.querySelector('#issue-error').textContent =
            'Unfinished typing is not confirmed saved. Keep this form open and reconnect before continuing.';
          return;
        }
        if (
          !current(context) ||
          (context.readDraft && JSON.stringify(context.readDraft()) !== before)
        ) {
          if (current(context))
            panel.querySelector('#issue-error').textContent =
              'Your typing changed while it saved. Review it and prepare your message again.';
          return;
        }
        if (
          !context.pack ||
          JSON.stringify(facts) !== JSON.stringify(context.facts)
        )
          context.draft = pack.draft;
        context.facts = facts;
        context.pack = pack;
        renderPack(context);
      } catch (error) {
        panel
          .querySelectorAll('details')
          .forEach(section => (section.open = true));
        panel.querySelector('#issue-error').textContent = error.message;
      }
    });
  }

  function renderPack(context) {
    context.billBinding?.clear();
    detachDraft(context);
    const panel = document.querySelector('#issue-panel');
    const pack = context.pack;
    panel.innerHTML = `<p>Your facts are organised below. Review and edit the text before using it. No response time, entitlement or outcome has been\
 assumed.</p>
      ${routeNotice(context, context.facts.kind, context.facts.intent, context.facts.deadline || context.facts.hearingDate)}
      ${formDrafts ? '<div id="issue-draft-status"></div>' : ''}${billAutofill ? '<div id="issue-bill-fields"></div>' : ''}<label class="field">Editable\
 draft<textarea id="issue-draft" maxlength="4000" rows="14">${escape(context.draft)}</textarea></label>
      <p class="form-hint">The detailed draft and reference stay in this open page. Unsaved changes are lost when this panel closes. Save this case below to\
 retain the facts, reference and this exact draft securely, or copy/download it yourself. Any downloaded copy contains the text shown here.</p>
      <div class="button-row" style="margin-top:16px"><button class="button secondary" id="issue-copy" type="button">Copy draft</button><button class="button\
 secondary" id="issue-download" type="button">Download draft</button><button class="button ghost" id="issue-edit" type="button">Edit issue facts</button></div>
      <hr><label class="field">Case status<select id="issue-status">${STATUSES.map(status => `<option ${status === context.status ? 'selected' : ''}>\
${escape(status)}</option>`).join('')}</select></label><p class="form-hint">Only choose Submitted after you complete the council form yourself. A status change\
 sends nothing.</p><label class="field">Add a contact note (optional)<textarea id="issue-contact-note" maxlength="2000" rows="2">\
${escape(context.contactNote)}</textarea></label>${context.logs.length ? `<h3>Contact history</h3>${context.logs.map(log => `<p>${escape(log.date)} ·\
 ${escape(log.text)}</p>`).join('')}` : ''}
      <div class="button-row">${context.documents.map((id, index) => `<button class="button secondary" type="button" data-issue-document="${escape(id)}">View\
 linked redacted document ${escape(index + 1)}</button>`).join('')}</div><hr><h3>Keep this case and reviewed draft</h3><p class="form-hint">Saves your facts,\
 acknowledgement reference, exact draft, evidence labels and dates in your encrypted Councilo workspace. Evidence labels alone are not files; linked redacted\
 copies stay in your Councilo archive and are not sent to the council. Saving does not send anything or create a notification. Your personal check date is\
 separate from the notice deadline and hearing date. Saving again updates this same case.</p>
      <label class="checkbox-field"><input id="issue-storage-consent" type="checkbox" ${hasStorageConsent() ? 'checked' : ''}> I agree to encrypted server\
 storage of this workspace and the case details shown here. The server can decrypt them for me; this is not end-to-end encryption.</label>
      <button type="button" class="button secondary" id="issue-track">${context.caseId ? 'Update saved case' : 'Save case and draft securely'}</button>
      <p class="form-hint">Record the exact dated council reply separately. An acknowledgement alone does not confirm a recovery hold. Save any changed facts\
 or draft first.</p><button type="button" class="button secondary" id="issue-record-reply">Record a council reply</button>
      <hr><h3>${pack.canUseAgent ? 'Use this reviewed draft in the form helper' : 'Use the correct official route'}</h3>
      ${pack.canUseAgent ? `<p>The helper can prepare an enquiry or follow-up. You still review facts, grant permission, and complete final submission\
 yourself.</p><label class="checkbox-field"><input id="issue-reviewed" type="checkbox"> I have reviewed this draft and confirm it is an enquiry or follow-up,\
 not a new application, formal complaint or appeal.</label><button type="button" class="button primary" id="issue-agent" disabled style="margin-top:16px">\
Review with the council form helper</button>` : `<p>Formal complaints and decision challenges use separate routes. Automated form mapping is not enabled for\
 these routes; use your reviewed draft manually.</p>${routeLink(context.selected, pack.intent, 'Open the official route')}`}
      <div id="issue-pack-error" role="alert" style="margin-top:16px"></div>${sources(context.selected)}`;
    panel
      .querySelectorAll('[data-issue-document]')
      .forEach(button =>
        button.addEventListener('click', () =>
          onOpenDocument(button.dataset.issueDocument)
        )
      );
    const draft = panel.querySelector('#issue-draft');
    bindDraft(context, 'message');
    bindBill(context, draft, 4000);
    if (context.draftBinding)
      for (const input of [draft, panel.querySelector('#issue-contact-note')]) {
        input.dataset ??= {};
        input.dataset.formDraftField = '';
      }
    panel.querySelector('#issue-status').addEventListener('change', event => {
      context.status = event.target.value;
    });
    panel
      .querySelector('#issue-contact-note')
      .addEventListener('input', event => {
        context.contactNote = event.target.value;
        context.draftBinding?.changed();
      });
    draft.addEventListener('input', () => {
      context.draft = draft.value;
      context.draftBinding?.changed();
      const checked = panel.querySelector('#issue-reviewed');
      if (checked) {
        checked.checked = false;
        panel.querySelector('#issue-agent').disabled = true;
      }
    });
    for (const input of [draft, panel.querySelector('#issue-contact-note')])
      input.addEventListener('blur', () => {
        void context.draftBinding?.flush();
      });
    const error = message => {
      panel.querySelector('#issue-pack-error').textContent = message;
    };
    panel.querySelector('#issue-copy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(draft.value);
        toast('Draft copied. Check it before sending.');
      } catch {
        draft.select();
        toast('Select and copy the draft text.');
      }
    });
    panel.querySelector('#issue-download').addEventListener('click', () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(
        new Blob([draft.value], {type: 'text/plain;charset=utf-8'})
      );
      link.download = 'council-tax-follow-up.txt';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
    panel.querySelector('#issue-edit').addEventListener('click', async () => {
      if (context.draftBinding && !(await context.draftBinding.flush())) return;
      if (current(context)) renderForm(context);
    });
    panel.querySelector('#issue-track').addEventListener('click', async () => {
      if (!current(context) || context.tracking) return;
      if (!panel.querySelector('#issue-storage-consent').checked) {
        error(
          'Choose encrypted storage consent to save, or copy/download the draft without saving.'
        );
        return;
      }
      context.tracking = true;
      panel
        .querySelectorAll('button,input,textarea,select')
        .forEach(control => {
          control.disabled = true;
        });
      try {
        if (context.draftBinding && !(await context.draftBinding.flush())) {
          error(
            'Unfinished typing is not confirmed saved. Keep this draft open and reconnect.'
          );
          return;
        }
        if (!current(context)) return;
        const saved = await onTrack({
          pack,
          facts: structuredClone(context.facts),
          draft: context.draft,
          caseId: context.caseId,
          status: context.status,
          contactNote: context.contactNote,
          storageConsent: true,
          councilId: context.selected.id,
          identityScope: context.identityScope,
          originalCase: context.originalCase
            ? structuredClone(context.originalCase)
            : null,
          ...(context.draftBinding
            ? {formDraft: context.draftBinding.metadata()}
            : {})
        });
        if (!current(context)) return;
        if (!saved || typeof saved !== 'object' || !saved.id || !saved.issue) {
          error(
            'This case could not be saved securely. Your draft is still available here; copy or download it before closing.'
          );
          return;
        }
        context.originalCase = structuredClone(saved);
        context.caseId = saved.id;
        context.logs = structuredClone(saved.logs || []);
        context.status = saved.status;
        context.contactNote = '';
        context.tracked = true;
        renderPack(context);
        panel.querySelector('#issue-pack-error').textContent =
          'Case and exact draft saved securely. No notification or council submission was created.';
      } catch {
        if (current(context))
          error(
            'This case could not be saved securely. Your draft is still available here.'
          );
      } finally {
        context.tracking = false;
        if (current(context)) {
          panel
            .querySelectorAll('button,input,textarea,select')
            .forEach(control => {
              control.disabled = false;
            });
          const agent = panel.querySelector('#issue-agent');
          if (agent)
            agent.disabled = !panel.querySelector('#issue-reviewed').checked;
        }
      }
    });
    panel.querySelector('#issue-record-reply').addEventListener('click', () => {
      if (!current(context) || context.tracking) return;
      const original = context.originalCase;
      if (
        !original ||
        JSON.stringify(original.issue?.facts) !==
          JSON.stringify(context.facts) ||
        original.issue?.draft !== context.draft ||
        original.status !== context.status ||
        context.contactNote.trim()
      ) {
        error(
          'Save this case and any edited facts, draft, status or contact note before recording a council reply. Your changes remain here.'
        );
        return;
      }
      if (
        onRecordReply(structuredClone(original), {
          councilId: context.selected.id,
          identityScope: context.identityScope
        }) === false
      )
        error('The reply form could not open. Keep your draft and try again.');
    });
    if (pack.canUseAgent) {
      const checked = panel.querySelector('#issue-reviewed'),
        button = panel.querySelector('#issue-agent');
      checked.addEventListener('change', () => {
        button.disabled = !checked.checked;
      });
      button.addEventListener('click', () => {
        if (!current(context) || !checked.checked) return;
        try {
          const seed = validateAgentSeed({...pack.seed, message: draft.value});
          const opened = onAgent(seed, {identityScope: context.identityScope});
          if (opened === false)
            error('The form helper could not open. Keep or copy your draft.');
          else active = null;
        } catch (exception) {
          error(exception.message);
        }
      });
    }
  }
  document.addEventListener('click', event => {
    if (event.target.closest('[data-action="resolve-issue"]')) open();
  });
  return {open, openCase: open};
}
