import {
  movingHelperSeed,
  movingHelperCurrent,
  movingHelperTiming
} from './moving-helper.js';
import {escapeHTML as escape, validDate, moveTiming, today} from './model.js';
import {validateAgentSeed} from './issues.js';
import {shortcutTask, profileUpdates} from './profile-shortcuts.js';

const fieldLabels = {
  fullName: 'Full name',
  firstName: 'First / given name(s)',
  lastName: 'Last / family name',
  accountReference: 'Council tax account reference',
  oldAddress: 'Current / previous address',
  oldPostcode: 'Current / previous postcode',
  newAddress: 'New address',
  newPostcode: 'New postcode',
  moveDate: 'Move date',
  tenancyEndDate: 'Tenancy end date',
  email: 'Email address',
  mobilePhone: 'Mobile telephone',
  homePhone: 'Home telephone',
  tenure: 'Housing arrangement',
  dateOfBirth: 'Date of birth',
  message: 'Exact message draft'
};
const directionLabels = {
  out: 'Moving out',
  within: 'Moving within the council area',
  in: 'Moving in'
};
const taskLabels = {
  moving: 'Moving home',
  discount: 'Discount or reduction',
  refund: 'Refund',
  billing: 'Bill or account question',
  'payment-query': 'Missing or incorrect payment',
  account: 'Account access or setup',
  complaint: 'Council tax complaint',
  other: 'Other council tax query'
};

export function initMoveAgent({
  modal,
  billAutofill,
  close,
  toast,
  council,
  getProfile = () => ({}),
  getIdentityScope = () => null,
  getMovingRecord = () => null,
  getWorkspaceRevision = () => null,
  onSessionInvalid = () => {}
}) {
  let active = null;
  const present = context =>
    active === context &&
    document.querySelector('#move-agent-panel') === context.panel;
  const current = context =>
    present(context) &&
    council().id === context.council.id &&
    getIdentityScope() === context.identityScope;

  document.querySelector('#dialog').addEventListener('close', () => {
    if (document.querySelector('#dialog').open) return;
    active?.billBindings?.forEach(binding => binding.clear());
    active?.cancel?.();
    active = null;
    document.querySelector('#move-agent-panel')?.remove();
  });

  function invalidate(context, code) {
    if (!present(context)) return;
    context.billBindings?.forEach(binding => binding.clear());
    context.cancel?.();
    context.facts = {};
    context.profileRevision = null;
    context.moveContext = null;
    context.moveSource = null;
    context.panel.replaceChildren();
    active = null;
    window.dispatchEvent(new Event('borough-workspace-identity-invalidated'));
    close();
    toast(
      code === 'BILL_CHANGED'
        ? 'The source details copied into this helper changed. Reopen the helper and review a fresh source.'
        : code === 'MOVING_CHANGED'
          ? 'Your saved moving plan or workspace changed. Reopen the plan and review a fresh helper run.'
          : code === 'PROFILE_CHANGED'
            ? 'Saved details or their permission changed. Reopen the helper and review the facts again.'
            : 'Your signed-in account changed. Reopen the helper from your current workspace.'
    );
    if (code === 'IDENTITY_CHANGED') onSessionInvalid();
  }
  function bound(context) {
    if (!present(context)) return false;
    if (context.identityScope !== getIdentityScope()) {
      invalidate(context, 'IDENTITY_CHANGED');
      return false;
    }
    if (council().id !== context.council.id) {
      invalidate(context, 'PROFILE_CHANGED');
      return false;
    }
    if (
      context.moveContext &&
      (!movingHelperCurrent(
        getMovingRecord(context.moveContext.moveId),
        context.moveSource,
        context.moveContext
      ) ||
        getWorkspaceRevision() !== context.moveContext.workspaceRevision)
    ) {
      invalidate(context, 'MOVING_CHANGED');
      return false;
    }
    if (!/^[a-f0-9]{64}$/.test(context.identityScope || '')) {
      showError(
        'Sign in to Councilo and reload your workspace before sending details to the helper. You can still prepare details manually.'
      );
      return false;
    }
    return true;
  }
  async function verifySession(context) {
    if (!bound(context)) return false;
    const response = await fetch('/api/session', {
      credentials: 'same-origin',
      cache: 'no-store'
    });
    if (!present(context)) return false;
    if (response.status === 401) {
      invalidate(context, 'IDENTITY_CHANGED');
      return false;
    }
    const value = await response.json();
    if (!present(context)) return false;
    if (
      response.status === 401 ||
      value?.code === 'IDENTITY_CHANGED' ||
      context.identityScope !== getIdentityScope() ||
      (response.ok && value?.identityScope !== context.identityScope)
    ) {
      invalidate(context, 'IDENTITY_CHANGED');
      return false;
    }
    if (!response.ok)
      throw new Error(
        'Your session could not be checked. No facts were sent to the helper. Try again after reconnecting.'
      );
    if (
      value.profileRevision !== null &&
      (typeof value.profileRevision !== 'string' ||
        !value.profileRevision ||
        value.profileRevision.length > 128)
    )
      throw new Error(
        'The saved-details check could not be understood. Reopen the helper before continuing.'
      );
    if (
      context.profileRevision !== null &&
      value.profileRevision !== context.profileRevision
    ) {
      invalidate(context, 'PROFILE_CHANGED');
      return false;
    }
    if (context.moveContext) {
      const check = await fetch('/api/agent/move-context', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          identityScope: context.identityScope,
          moveContext: context.moveContext
        })
      });
      const result = await check.json();
      if (!present(context)) return false;
      if (check.status === 401 || result.code === 'IDENTITY_CHANGED') {
        invalidate(context, 'IDENTITY_CHANGED');
        return false;
      }
      if (
        result.code === 'MOVING_CHANGED' ||
        (check.ok &&
          (result.identityScope !== context.identityScope ||
            JSON.stringify(result.moveContext) !==
              JSON.stringify(context.moveContext)))
      ) {
        invalidate(context, 'MOVING_CHANGED');
        return false;
      }
      if (!check.ok)
        throw new Error(
          'The saved moving plan could not be checked. No facts were sent. Reconnect and try again.'
        );
    }
    for (const verify of context.billSourceChecks || []) {
      let valid = false;
      try {
        valid = await verify();
      } catch {}
      if (!present(context)) return false;
      if (!valid) {
        invalidate(context, 'BILL_CHANGED');
        return false;
      }
    }
    return bound(context) && current(context);
  }

  function installInstructions() {
    return '<details><summary>Install the desktop browser helper</summary><ol class="step-list"><li><a href="/borough-extension.zip" download>Download the\
 Councilo extension ZIP</a> and extract it.</li><li>In Chrome, open <code>chrome://extensions</code>, enable Developer mode, choose <strong>Load\
 unpacked</strong>, and select the extracted extension folder.</li><li>Open this Councilo app in that same Chrome browser. An extension installed in Chrome\
 cannot work inside another app’s browser pane.</li><li>Return here and review the details again. On the council page, use <strong>Start</strong>, review the\
 fields, then choose <strong>Fill this step</strong>. Use the council page’s own Next or Continue button yourself.</li></ol><p class="form-hint">The helper\
 matches supported field labels. It pauses for unfamiliar or ambiguous questions, login, CAPTCHA, declarations and final submission. It does not guess\
 answers.</p></details>';
  }

  function open(
    generic = false,
    seed = null,
    expectedScope = getIdentityScope(),
    linked = null
  ) {
    if (expectedScope !== getIdentityScope()) {
      toast(
        'The draft belongs to an earlier workspace. Reopen it from your current account.'
      );
      return false;
    }
    active?.billBindings?.forEach(binding => binding.clear());
    active?.cancel?.();
    const selected = council();
    if (!['newham', 'southwark'].includes(selected.id)) {
      toast('The council helper currently supports Newham and Southwark only.');
      return;
    }
    const profile = getProfile();
    const tenure = ['tenant', 'owner'].includes(profile.tenure)
      ? profile.tenure
      : profile.tenure === 'individual'
        ? 'other'
        : '';
    const context = {
      identityScope: expectedScope,
      profileRevision: null,
      council: selected,
      direction: '',
      task: generic ? 'billing' : 'moving',
      generic,
      goal: '',
      facts: tenure ? {tenure} : {},
      edited: new Set(),
      busy: false
    };
    if (linked) {
      context.moveContext = linked.moveContext;
      context.moveSource = structuredClone(linked.record);
      context.manual = linked.manual;
      context.timingDate = linked.timingDate;
      context.facts = {...linked.facts};
      context.direction = linked.direction;
      context.edited = new Set(Object.keys(linked.facts));
      context.lockedFacts = new Set(Object.keys(linked.facts));
    }
    if (seed) {
      context.task = seed.task;
      context.goal = seed.goal;
      if (typeof seed.message === 'string')
        context.facts.message = seed.message;
    }
    active = context;
    modal(
      generic
        ? 'Prepare a council tax task'
        : 'Prepare your council moving form',
      '<div id="move-agent-panel"></div>'
    );
    context.panel = document.querySelector('#move-agent-panel');
    if (generic) renderGenericForm(context);
    else renderForm(context);
    return context;
  }

  function input(
    name,
    type = 'text',
    required = true,
    length = 120,
    label = fieldLabels[name]
  ) {
    return `<label class="field">${escape(label)}${required ? '' : ' (optional)'}<input name="${name}" type="${type}" ${required ? 'required' : ''}\
 ${type === 'date' ? (name === 'dateOfBirth' ? `max="${today()}"` : 'min="2000-01-01" max="2100-12-31"') : `maxlength="${length}"`} autocomplete="off"></label>\
`;
  }

  function housingInput() {
    return '<label class="field full-width">Housing arrangement (optional)<select name="tenure"><option value="">Prefer not to say / not provided</option>\
<option value="tenant">Tenant</option><option value="owner">Owner / occupier</option><option value="other">Other / unsure</option></select></label>';
  }

  function complaintNotice(context) {
    if (context.task !== 'complaint') return '';
    const raw = context.council.issueRoutes?.complaint;
    let link = '';
    try {
      const url = new URL(raw);
      if (url.protocol === 'https:')
        link = `<a class="button secondary" href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">Open official complaints guidance<span\
 class="sr-only"> (opens a new tab)</span></a>`;
    } catch {}
    return `<div class="notice warning"><strong>Formal complaints need their own route.</strong><p>The form helper is not enabled for formal complaint\
 submissions. Use your reviewed text with the council’s official complaints process. An enquiry form is not a substitute.</p>${link}</div>`;
  }

  function movingReference(context) {
    return context.moveContext
      ? `<section class="notice"><strong>From saved moving plan · answers version ${context.moveContext.revision}</strong><p>Saved answers below are locked to\
 this plan. Change the plan first to change them. Blank helper fields may be completed for this run only. The following separate details are reference-only;\
 the helper will not receive or fill these additional fields automatically.</p><dl>${context.manual.map(item => `<dt>${escape(item.label)}</dt><dd\
 style="white-space:pre-wrap">${escape(item.value)}</dd>`).join('')}</dl><p>Move, tenancy and ownership dates are not interchangeable. Where move-out and\
 move-in dates differ within a borough, both remain manual. No name is split and an unclassified phone number is not treated as mobile or home.</p></section>`
      : '';
  }

  function bindBills(context, form) {
    if (!billAutofill || context.moveContext) return;
    const host = context.panel.querySelector('#helper-bill-fields');
    if (!host) return;
    const mount = () => {
      context.billBindings?.forEach(binding => binding.clear());
      context.billBindings = [];
      const direction = context.generic ? '' : form.elements.direction.value;
      if (!context.generic && !['in', 'out', 'within'].includes(direction)) {
        host.innerHTML =
          '<p>Choose the move direction first, then choose a bill for the relevant property.</p>';
        return;
      }
      const side = direction === 'in' ? 'new' : 'old',
        targets = [
          {
            field: 'accountReference',
            label:
              direction === 'in'
                ? 'Account reference already issued for the new property'
                : 'Council tax account reference for this property',
            source: 'accountReference',
            maxLength: 30
          },
          {
            field: side + 'Address',
            label:
              direction === 'in'
                ? 'New property address'
                : 'Current / old property address',
            source: 'propertyAddress',
            maxLength: 300
          },
          {
            field: side + 'Postcode',
            label: 'Property postcode',
            source: 'propertyPostcode',
            maxLength: 12
          },
          {
            field: 'fullName',
            label: 'Your individual full name',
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
            field: 'mobilePhone',
            label: 'Mobile phone',
            source: 'mobilePhone',
            maxLength: 32
          },
          {
            field: 'homePhone',
            label: 'Home phone',
            source: 'homePhone',
            maxLength: 32
          }
        ];
      const live = () =>
        current(context) &&
        context.panel.querySelector('#move-agent-form') === form &&
        (context.generic || form.elements.direction.value === direction);
      context.billBindings.push(
        billAutofill.bind({
          host,
          councilId: context.council.id,
          label:
            direction === 'within'
              ? 'Choose the bill for the address you are leaving. Enter the new address separately.'
              : 'Review the bill for this task. No moving dates or date of birth will be inferred.',
          targets,
          isCurrent: live,
          read: () => ({
            ...Object.fromEntries(
              targets.map(t => [t.field, form.elements[t.field].value])
            ),
            __form: JSON.stringify(
              Array.from(form.querySelectorAll('input,select,textarea')).map(
                n => [n.name, n.value, !!n.checked]
              )
            )
          }),
          apply: (updates, source) => {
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
            if (
              updates.fullName !== undefined &&
              updates.fullName !== form.elements.fullName.value &&
              (form.elements.firstName.value.trim() ||
                form.elements.lastName.value.trim())
            ) {
              context.panel.querySelector('#move-agent-error').textContent =
                'Review or clear the separate first and last name fields before replacing the full name from a bill. No fields were copied.';
              return false;
            }
            for (const [key, value] of Object.entries(updates)) {
              form.elements[key].value = value;
              context.edited.add(key);
              form.elements[key].dispatchEvent(
                new Event('input', {bubbles: true})
              );
            }
            if (source?.profileRevision)
              context.profileRevision = source.profileRevision;
            if (source?.verifySource)
              (context.billSourceChecks ??= []).push(source.verifySource);
            updateMissing(context, form);
            return true;
          }
        })
      );
    };
    mount();
    form.elements.direction?.addEventListener('change', mount);
  }
  function renderForm(context) {
    context.billBindings?.forEach(binding => binding.clear());
    context.billBindings = [];
    const panel = document.querySelector('#move-agent-panel');
    const selected = context.council;
    panel.innerHTML = `<p class="eyebrow">${escape(selected.name)} · Guided browser form helper</p>
      <p>Provide only the details you want to share, review them, then let the desktop extension enter supported fields on the official council form. All\
 personal details are optional. The move direction and date are needed to choose the route and check timing.</p>
      <div class="notice">This run is for ${escape(selected.name)} only. If you move between boroughs, complete a separate run for each council. This does not\
 submit either council’s form.</div>
      ${movingReference(context)}${billAutofill && !context.moveContext ? '<div id="helper-bill-fields"></div>' : ''}<form id="move-agent-form"\
 class="form-grid">
        <label class="field full-width">What are you reporting?<select name="direction" required><option value="">Choose your move direction</option>\
${Object.entries(
          directionLabels
        )
          .map(
            ([id, label]) => `<option value="${escape(id)}">${escape(label)}</option>`
          )
          .join('')}</select></label>
        ${housingInput()}${input('email', 'email', false, 254)}${input('mobilePhone', 'tel', false, 32)}${input('homePhone', 'tel', false, 32)}
        ${input('fullName', 'text', false)}${input('firstName', 'text', false)}${input('lastName', 'text', false)}
        ${input('accountReference', 'text', false, 30, context.direction === 'in' ? 'Council tax account reference for the new\
 address' : context.direction ? 'Council tax account reference for the address you are leaving' : 'Council tax account reference for this move')}<p\
 class="form-hint full-width">For moving out or within a borough, use the account for the address you are leaving. For moving in, use an account already issued\
 for the new address, if you have one. Leave this blank if unknown. A report confirmation number is a different reference.</p>\
${input('dateOfBirth', 'date', false)}
        <label class="field full-width">${escape(fieldLabels.oldAddress)} (optional)<textarea name="oldAddress" maxlength="300" rows="2" autocomplete="off">\
</textarea></label>
        ${input('oldPostcode', 'text', false, 12)}
        <label class="field full-width">${escape(fieldLabels.newAddress)} (optional)<textarea name="newAddress" maxlength="300" rows="2" autocomplete="off">\
</textarea></label>
        ${input('newPostcode', 'text', false, 12)}${context.moveContext && context.direction === 'within' && !context.facts.moveDate ? '' : input('moveDate', '\
date')}${input('tenancyEndDate', 'date', false)}
        <p class="form-hint full-width">Each name field is used exactly as supplied: we do not split or combine names. Leave any optional detail blank. The\
 helper can fill only supplied details with your consent; a required council field left unknown will need you.</p>
        <div class="button-row full-width"><button type="button" class="button secondary" id="move-load-profile">Use my saved details for this task</button>\
</div>
        <p class="form-hint full-width">This button permits copying saved details into this task only. It does not change your saved agent-access permission or\
 authorise council form entry.</p>
        <p id="move-profile-result" class="form-hint full-width" role="status"></p>
        <div id="move-missing-details" class="notice full-width" role="status"></div>
        <div id="move-agent-error" class="full-width" role="alert"></div>
        <div class="form-actions full-width"><button type="submit" class="button primary">Review details for ${escape(selected.name)}</button></div>
      </form>
      <p class="form-hint">These moving facts stay in this open page until you start the helper. The extension keeps the confirmed facts in browser session\
 storage for up to 30 minutes, and clears them when stopped, the council tab closes, or the browser restarts. They are separate from the encrypted server\
 account profile. Do not enter passwords, PINs or bank details.</p>
      ${installInstructions()}`;
    const form = panel.querySelector('#move-agent-form');
    form.elements.direction.value = context.direction;
    if (context.moveContext) form.elements.direction.disabled = true;
    for (const name of Object.keys(fieldLabels))
      if (form.elements[name]) {
        form.elements[name].value = context.facts[name] || '';
        if (context.moveContext && context.lockedFacts.has(name)) {
          form.elements[name].readOnly = true;
          if (form.elements[name].tagName === 'SELECT')
            form.elements[name].disabled = true;
        }
      }
    form.addEventListener('input', event => {
      context.edited.add(event.target.name);
      updateMissing(context, form);
    });
    updateMissing(context, form);
    bindBills(context, form);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const entries = new FormData(form);
      const facts = {};
      for (const name of Object.keys(fieldLabels)) {
        const value = String(entries.get(name) || '').trim();
        if (value)
          facts[name] = name.endsWith('Postcode') ? value.toUpperCase() : value;
      }
      if (
        (!(
          context.moveContext &&
          context.direction === 'within' &&
          !facts.moveDate
        ) &&
          !validDate(facts.moveDate)) ||
        (facts.tenancyEndDate && !validDate(facts.tenancyEndDate)) ||
        (facts.dateOfBirth &&
          (!validDate(facts.dateOfBirth) || facts.dateOfBirth > today()))
      ) {
        showError(
          'Enter a valid move date. Correct any optional dates, or leave them blank; a date of birth cannot be in the future.'
        );
        return;
      }
      context.facts = facts;
      context.direction = context.moveContext
        ? context.direction
        : String(entries.get('direction'));
      if (!Object.hasOwn(directionLabels, context.direction)) {
        showError(
          'Choose whether you are moving in, out or within the borough.'
        );
        return;
      }
      context.goal = `Help me report ${directionLabels[context.direction].toLowerCase()} to ${context.council.name} Council using only these confirmed\
 details.`;
      renderReview(context);
    });
    panel
      .querySelector('#move-load-profile')
      .addEventListener('click', () => loadProfile(context, form, true));
  }

  function renderGenericForm(context) {
    context.billBindings?.forEach(binding => binding.clear());
    context.billBindings = [];
    const panel = document.querySelector('#move-agent-panel');
    panel.innerHTML = `<p class="eyebrow">${escape(context.council.name)} · Council task assistant</p>
      <p>Describe the help you want and supply only facts you know. The desktop extension opens the council’s official route, then helps with supported fields.\
 Some routes still need manual navigation; complete council journeys have not all been verified.</p>
      ${billAutofill && !context.moveContext ? '<div id="helper-bill-fields"></div>' : ''}<form id="move-agent-form" class="form-grid">
        <label class="field full-width">Task<select name="task">${Object.entries(
          taskLabels
        )
          .map(
            ([id, label]) => `<option value="${escape(id)}">${escape(label)}</option>`
          )
          .join('')}</select></label>
        <div id="agent-task-route" class="full-width"></div>
        <label class="field full-width">What do you want help with?<textarea name="goal" maxlength="2000" rows="3" placeholder="e.g. Find the right form to\
 query a payment missing from my bill" required></textarea></label>
        <p class="form-hint full-width">This goal describes the task. It is not a factual declaration or permission to invent answers.</p>
        ${housingInput()}${input('email', 'email', false, 254)}${input('mobilePhone', 'tel', false, 32)}${input('homePhone', 'tel', false, 32)}
        ${input('fullName', 'text', false)}${input('accountReference', 'text', false, 30)}${input('dateOfBirth', 'date', false)}
        <label class="field full-width">Current council tax address (optional)<textarea name="oldAddress" maxlength="300" rows="2" autocomplete="off">\
</textarea></label>
        ${input('oldPostcode', 'text', false, 12)}
        <label class="field full-width">Exact message draft (optional)<textarea name="message" maxlength="4000" rows="4" autocomplete="off" placeholder="Only\
 include text you have checked and want entered in a matching council enquiry field."></textarea></label>
        <p class="form-hint full-width">A draft is not a signed declaration. The assistant will not tick declarations or submit it. Leave out passwords, PINs,\
 payment-card, bank, health and benefits details.</p>
        <details class="full-width"><summary>More facts, if this task needs them</summary><div class="form-grid" style="margin-top:16px">\
${input('firstName', 'text', false)}${input('lastName', 'text', false)}<label class="field full-width">New address (optional)<textarea name="newAddress"\
 maxlength="300" rows="2" autocomplete="off"></textarea></label>\
${input('newPostcode', 'text', false, 12)}${input('moveDate', 'date', false)}${input('tenancyEndDate', 'date', false)}</div></details>
        <div class="button-row full-width"><button type="button" class="button secondary" id="move-load-profile">Use my saved details for this task</button>\
</div>
        <p class="form-hint full-width">This button permits copying saved details into this task only. It does not change your saved agent-access permission or\
 authorise council form entry.</p>
        <p id="move-profile-result" class="form-hint full-width" role="status"></p>
        <div id="move-missing-details" class="notice full-width" role="status"></div>
        <div id="move-agent-error" class="full-width" role="alert"></div>
        <div class="form-actions full-width"><button type="submit" class="button primary">Review this task</button></div>
      </form>
      <p class="form-hint">Task facts remain in this open page until handoff. The extension keeps them in browser session storage for up to 30 minutes,\
 clearing them on stop, council-tab closure or browser restart. This is separate from your encrypted server profile. Optional AI assistance has a separate\
 consent step before handoff.</p>
      ${installInstructions()}`;
    const form = panel.querySelector('#move-agent-form');
    form.elements.task.value = context.task;
    form.elements.goal.value = context.goal;
    for (const name of Object.keys(fieldLabels))
      form.elements[name].value = context.facts[name] || '';
    form.addEventListener('input', event => {
      context.edited.add(event.target.name);
      updateMissing(context, form);
    });
    updateMissing(context, form);
    bindBills(context, form);
    form.elements.task.addEventListener('change', () => {
      context.task = form.elements.task.value;
      panel.querySelector('#agent-task-route').innerHTML =
        complaintNotice(context);
      if (form.elements.task.value === 'moving') {
        context.facts = Object.fromEntries(
          Object.keys(fieldLabels).map(name => [
            name,
            form.elements[name]?.value || ''
          ])
        );
        context.generic = false;
        context.task = 'moving';
        renderForm(context);
      }
    });
    panel.querySelector('#agent-task-route').innerHTML =
      complaintNotice(context);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const entries = new FormData(form);
      const goal = String(entries.get('goal') || '').trim();
      const task = String(entries.get('task'));
      if (
        !goal ||
        goal.length > 2000 ||
        !Object.hasOwn(taskLabels, task) ||
        task === 'moving'
      ) {
        showError(
          'Choose a council tax task and enter a goal of up to 2,000 characters.'
        );
        return;
      }
      const facts = {};
      for (const name of Object.keys(fieldLabels)) {
        const raw = String(entries.get(name) || '');
        const value = name === 'message' ? raw : raw.trim();
        if (value.trim())
          facts[name] = name.endsWith('Postcode') ? value.toUpperCase() : value;
      }
      if (
        ['moveDate', 'tenancyEndDate', 'dateOfBirth'].some(
          name => facts[name] && !validDate(facts[name])
        ) ||
        (facts.dateOfBirth && facts.dateOfBirth > today())
      ) {
        showError(
          'Correct the optional date or leave it blank; a date of birth cannot be in the future.'
        );
        return;
      }
      context.goal = goal;
      context.task = task;
      context.facts = facts;
      renderReview(context);
    });
    panel
      .querySelector('#move-load-profile')
      .addEventListener('click', () => loadProfile(context, form, true));
  }

  async function loadProfile(context, form, oneTask = false) {
    const isCurrent = () =>
      current(context) &&
      document.querySelector('#move-agent-form') === form &&
      council().id === context.council.id;
    if (!isCurrent() || !bound(context)) return;
    const button = form.querySelector('#move-load-profile');
    const result = form.querySelector('#move-profile-result');
    button.disabled = true;
    result.textContent = 'Checking your saved profile and agent permission…';
    try {
      const response = await fetch('/api/vault', {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (response.status === 401) {
        invalidate(context, 'IDENTITY_CHANGED');
        return;
      }
      if (
        !response.ok ||
        !response.headers.get('content-type')?.includes('application/json')
      ) {
        throw new Error(
          'Saved details are unavailable. Sign in and check Secure council details, or enter the details yourself.'
        );
      }
      const {record, revision, identityScope} = await response.json();
      if (!present(context)) return;
      if (
        identityScope !== context.identityScope ||
        getIdentityScope() !== context.identityScope
      ) {
        invalidate(context, 'IDENTITY_CHANGED');
        return;
      }
      if (
        context.profileRevision !== null &&
        revision !== context.profileRevision
      ) {
        invalidate(context, 'PROFILE_CHANGED');
        return;
      }
      if (!isCurrent()) return;
      if (
        revision !== null &&
        (typeof revision !== 'string' || !revision || revision.length > 128)
      )
        throw new Error(
          'The saved details could not be verified. Enter details manually or try again.'
        );
      if (record?.consent?.storage !== true) {
        result.textContent =
          'No saved profile was found. Enter the details you want to use in this task.';
        return;
      }
      if (record.consent.agentRead !== true && !oneTask) {
        result.textContent =
          'Saved agent access is off, so no details were copied. Choose “Use my saved details for this task” to allow one-time reuse, or enter details\
 yourself.';
        return;
      }
      const profile = record.accounts?.[context.council.id];
      if (!profile) {
        result.textContent = `No saved ${context.council.name} profile was found. Enter your details above.`;
        return;
      }
      const values = Object.fromEntries(
        Object.keys(fieldLabels)
          .filter(name => form.elements[name])
          .map(name => [name, form.elements[name].value])
      );
      const updates = profileUpdates(record, context.council.id, values, {
        oneTask,
        edited: [
          ...context.edited,
          ...(context.task === 'moving' ? ['accountReference'] : [])
        ]
      });
      if (Object.keys(updates).length) {
        if (typeof revision !== 'string' || !revision)
          throw new Error(
            'Saved details have no verifiable revision. Nothing was copied.'
          );
        context.profileRevision = revision;
      }
      for (const [name, value] of Object.entries(updates))
        form.elements[name].value = value;
      result.textContent = `${Object.keys(updates).length} saved details copied into empty matching fields ${oneTask ? 'with your permission for this\
 task' : 'with your saved agent permission'}. Typed or removed values were kept. Review or remove any detail before continuing. Council form entry and AI\
 processing still need separate permission.${context.task === 'moving' ? ' Account references are not copied here: reuse them from your moving plan after\
 confirming the property, or enter the correct reference yourself.' : ''}`;
      updateMissing(context, form);
    } catch (error) {
      if (isCurrent()) result.textContent = error.message;
    } finally {
      if (isCurrent()) button.disabled = false;
    }
  }

  function missingNotice(context, facts) {
    const names = [
      'tenure',
      'email',
      'mobilePhone',
      'homePhone',
      'fullName',
      'firstName',
      'lastName',
      'dateOfBirth',
      'accountReference',
      'oldAddress',
      'oldPostcode',
      ...(!context.generic
        ? ['newAddress', 'newPostcode', 'tenancyEndDate']
        : [])
    ];
    const missing = names
      .filter(name => !String(facts[name] || '').trim())
      .map(name => fieldLabels[name]);
    return missing.length
      ? `Not provided: ${missing.join(', ')}. These may not all be needed. The helper cannot fill them; it asks only when an actual council field needs a\
 missing detail. You can complete that field yourself or leave this task unfinished. Only provided details are shared after your consent.`
      : 'These optional details are available. If the actual council form needs another fact, the helper will ask rather than guess. Only provided details are\
 shared after your consent.';
  }

  function updateMissing(context, form) {
    const facts = Object.fromEntries(
      Object.keys(fieldLabels).map(name => [
        name,
        form.elements[name]?.value || ''
      ])
    );
    document.querySelector('#move-missing-details').textContent = missingNotice(
      context,
      facts
    );
  }

  function renderReview(context) {
    context.billBindings?.forEach(binding => binding.clear());
    context.billBindings = [];
    const timing = context.generic
      ? {wait: false, overdue: false}
      : context.moveContext
        ? movingHelperTiming(
            context.moveSource,
            context.moveContext.side,
            context.council.verifiedRules
          )
        : moveTiming(
            context.timingDate || context.facts.moveDate,
            context.council.verifiedRules
          );
    const panel = document.querySelector('#move-agent-panel');
    panel.innerHTML = `<p>Review exactly what the helper will receive for <strong>${escape(context.council.name)}</strong>. It will only enter fields it\
 recognises, and will pause rather than infer an answer.</p>
      ${complaintNotice(context)}${movingReference(context)}
      <div class="table-wrap"><table><tbody><tr><th scope="row">Council</th><td>${escape(context.council.name)}</td></tr>${context.generic ? `<tr><th\
 scope="row">Task</th><td>${escape(taskLabels[context.task])}</td></tr><tr><th scope="row">Goal (not a declaration)</th><td\
 style="white-space:pre-wrap;overflow-wrap:anywhere">${escape(context.goal)}</td></tr>` : `<tr><th scope="row">Direction</th><td>\
${escape(directionLabels[context.direction])}</td></tr><tr><th scope="row">Goal (not a declaration)</th><td>${escape(context.goal)}</td></tr>`}${Object.entries(
        fieldLabels
      )
        .filter(([name]) => context.facts[name])
        .map(
          ([name, label]) =>
            `<tr><th scope="row">${escape(name === 'accountReference' && context.task === 'moving' ? (context.direction === 'in' ? 'Council tax account\
 reference — new address' : 'Council tax account reference — address you are leaving') : label)}</th><td style="white-space:pre-wrap;overflow-wrap:anywhere">\
${escape(context.facts[name])}</td></tr>`
        )
        .join('')}</tbody></table></div>
      <div class="notice" style="margin-top:18px">${escape(missingNotice(context, context.facts))}</div>
      ${timing.within ? `<section class="notice"><h3>Keep the two moving steps separate</h3><p>Move-out date:\
 ${escape(timing.outgoing.date)}${timing.outgoing.available ? ` · configured form window from\
 ${escape(timing.outgoing.available)}` : ''}${timing.outgoing.deadline ? ` · reporting window ends ${escape(timing.outgoing.deadline)}` : ''}.</p><p>Move-in\
 date: ${escape(timing.incoming.date)}${timing.incoming.available ? ` · configured form window from\
 ${escape(timing.incoming.available)}` : ''}${timing.incoming.deadline ? ` · reporting window ends ${escape(timing.incoming.deadline)}` : ''}.</p></section>\
` : ''}
      ${timing.oldStep ? `<section class="notice warning"><h3>Handle the old-address step separately</h3><p>Do not wait for the later move-in window to deal\
 with leaving the old property.${timing.oldStep.deadline ? ` Its reporting window ends ${escape(timing.oldStep.deadline)}${timing.oldStep.overdue ? ' and has\
 already passed' : ''}.` : ''}${timing.oldStep.waiting ? ` The configured old-address form window starts ${escape(timing.oldStep.available)}; you can ask the\
 council now how to report the separate dates.` : ' Contact the council now about the move-out and ask how to report it while the later move-in step is\
 waiting.'}</p><a class="button secondary" href="${escape(context.council.contact)}" target="_blank" rel="noopener noreferrer">Contact\
 ${escape(context.council.name)} about leaving the old address<span class="sr-only"> (opens a new tab)</span></a><p>This is a manual official route, not\
 confirmation that a separate online form is available. Opening it does not notify the council. Keep any report or acknowledgement in the outgoing moving\
 step.</p></section>` : ''}
      ${timing.wait ? `<div class="notice warning" style="margin-top:18px">${timing.within ? 'The combined within-borough helper' : 'The moving helper'}\
 remains gated until the configured form window on <strong>${escape(timing.available)}</strong>. ${timing.oldStep ? 'This wait applies to the combined/future\
 move-in form; it does not postpone the old-address step above.' : 'You can keep preparing your details and check the current council instructions.'}</div>\
` : ''}
      ${timing.overdue ? '<div class="notice warning" style="margin-top:18px">The council reporting window may have passed. Check the official guidance and\
 report your move promptly; do not change the date to bypass this.</div>' : ''}
      <div class="notice" style="margin-top:18px">You handle login, CAPTCHA, declarations and final submission yourself. Every next page requires your action\
 in the extension. Some council pages may save entered details before final submission. Opening the form is not proof that anything was filled or\
 submitted.</div>
      <label class="checkbox-field"><input type="checkbox" id="move-agent-consent"> I confirm these details and authorise entering them only on\
 ${escape(context.council.name)}’s official ${context.generic ? 'council tax forms for this task' : 'moving form'}. I understand fields may save before final\
 submit.</label>
      <label class="checkbox-field" style="margin-top:16px"><input type="checkbox" id="move-ai-consent"> Optional: allow OpenAI to process this task’s goal,\
 confirmed details and visible form labels to suggest matching fields.</label><p class="form-hint" style="margin-top:10px">AI processing sends that information\
 through the app server to OpenAI. You review suggestions in the extension before filling fields. Without this permission, only the helper’s supported\
 exact-label matches are used. AI availability is checked when you request a plan; a configured API key is required.</p>
      <div id="move-agent-error" role="alert" style="margin-top:16px"></div>
      <p id="move-agent-status" role="status" class="form-hint" style="margin-top:16px">Extension connection has not been checked.</p>
      <div class="button-row" style="margin-top:20px"><button type="button" class="button primary" id="move-agent-start" disabled>Open council form with\
 helper</button><button type="button" class="button secondary" id="move-agent-edit">Edit details</button></div>
      ${installInstructions()}`;
    const consent = panel.querySelector('#move-agent-consent');
    const start = panel.querySelector('#move-agent-start');
    consent.addEventListener('change', () => {
      start.disabled =
        !consent.checked ||
        timing.wait ||
        context.busy ||
        context.task === 'complaint';
    });
    panel
      .querySelector('#move-agent-edit')
      .addEventListener('click', () =>
        context.generic ? renderGenericForm(context) : renderForm(context)
      );
    start.addEventListener('click', () => startHelper(context));
  }

  function showError(message) {
    const element = document.querySelector('#move-agent-error');
    if (!element) return;
    element.className = 'notice warning full-width';
    element.textContent = message;
    element.scrollIntoView({block: 'nearest'});
  }

  function bridge(context, type, replyType, payload, duration) {
    return new Promise((resolve, reject) => {
      const requestId = crypto.randomUUID();
      let timer;
      const finish = (error, value) => {
        clearTimeout(timer);
        window.removeEventListener('message', receive);
        context.cancel = null;
        if (error) reject(error);
        else resolve(value);
      };
      const receive = event => {
        if (
          event.source !== window ||
          event.origin !== location.origin ||
          event.data?.type !== replyType ||
          event.data?.requestId !== requestId
        )
          return;
        finish(null, event.data);
      };
      context.cancel = () => finish(new Error('Council helper cancelled.'));
      window.addEventListener('message', receive);
      timer = setTimeout(
        () =>
          finish(
            new Error(
              type === 'BOROUGH_EXTENSION_PING'
                ? `No desktop extension responded. No ${context.generic ? 'task' : 'moving'} facts were sent. Install the helper and open this app in the same\
 Chrome browser.`
                : 'The extension did not confirm opening the form. Check your council tabs before trying again; a tab may already have opened. Nothing has been\
 confirmed as submitted.'
            )
          ),
        duration
      );
      window.postMessage(
        {type, requestId, ...(payload ? {payload} : {})},
        location.origin
      );
    });
  }

  async function startHelper(context) {
    const consent = document.querySelector('#move-agent-consent');
    if (!bound(context) || context.busy || !consent?.checked) return;
    if (context.task === 'complaint') {
      showError(
        'Use the official complaints route. The enquiry helper cannot submit a formal complaint.'
      );
      return;
    }
    const timing = context.generic
      ? {wait: false}
      : context.moveContext
        ? movingHelperTiming(
            context.moveSource,
            context.moveContext.side,
            context.council.verifiedRules
          )
        : moveTiming(
            context.timingDate || context.facts.moveDate,
            context.council.verifiedRules
          );
    if (timing.wait) {
      showError(
        timing.oldStep
          ? `The combined form remains gated until ${timing.available}. Do not delay the old-address step: use the official council contact route shown\
 above${timing.oldStep.deadline ? '; its reporting window ends ' + timing.oldStep.deadline : ''}. Nothing has been sent.`
          : `Return on or after ${timing.available} to start this council form.`
      );
      return;
    }
    context.busy = true;
    const start = document.querySelector('#move-agent-start');
    const edit = document.querySelector('#move-agent-edit');
    const status = document.querySelector('#move-agent-status');
    const aiCheckbox = document.querySelector('#move-ai-consent');
    const aiConsent = aiCheckbox?.checked === true;
    start.disabled = true;
    edit.disabled = true;
    consent.disabled = true;
    if (aiCheckbox) aiCheckbox.disabled = true;
    status.textContent =
      'Checking the desktop extension before sending any facts…';
    try {
      if (!(await verifySession(context))) return;
      const helper = await bridge(
        context,
        'BOROUGH_EXTENSION_PING',
        'BOROUGH_EXTENSION_READY',
        null,
        2500
      );
      if (!current(context)) return;
      const helperLevel =
        ['0.4.0', '0.5.0'].includes(helper.version) &&
        helper.protocolVersion === 4
          ? 4
          : helper.version === '0.3.0' && helper.protocolVersion === 3
            ? 3
            : helper.version === '0.2.0' && helper.protocolVersion === 2
              ? 2
              : 0;
      if (
        helperLevel <
        (context.task === 'moving' && context.facts.accountReference
          ? 4
          : context.moveContext
            ? 3
            : 2)
      )
        throw new Error(
          'Update the Councilo browser helper, reload it in Chrome, then reload this Councilo tab. No task facts were sent to the old helper.'
        );
      if (!(await verifySession(context))) return;
      status.textContent =
        'Extension responded. Requesting the official council form…';
      const payload = {
        identityScope: context.identityScope,
        profileRevision: context.profileRevision,
        council: context.council.id,
        task: context.task,
        goal: context.goal,
        facts: {...context.facts},
        ...(context.moveContext ? {moveContext: {...context.moveContext}} : {}),
        confirmed: true,
        aiConsent,
        ...(!context.generic ? {direction: context.direction} : {})
      };
      const result = await bridge(
        context,
        'BOROUGH_AGENT_START',
        'BOROUGH_MOVE_STATUS',
        payload,
        12000
      );
      if (!current(context)) return;
      if (
        ['IDENTITY_CHANGED', 'PROFILE_CHANGED', 'MOVING_CHANGED'].includes(
          result.code
        )
      ) {
        invalidate(context, result.code);
        return;
      }
      if (result.status !== 'opened')
        throw new Error(
          typeof result.message === 'string'
            ? result.message.slice(0, 500)
            : 'The extension could not confirm opening the council form. Check the extension and try again.'
        );
      status.textContent =
        'The extension confirmed that the council form opened. Review the helper panel in the new council tab, then choose Start. You must handle any unknown\
 fields, login and final submission yourself.';
      document.querySelector('#move-agent-error').textContent = '';
      consent.checked = false;
      if (aiCheckbox) aiCheckbox.checked = false;
      start.textContent = 'Open another run';
      toast('Council form opened. No submission has been confirmed.');
    } catch (error) {
      if (current(context)) {
        showError(error.message);
        status.textContent =
          'Handoff not confirmed. Your details remain here for review.';
      }
    } finally {
      context.busy = false;
      if (current(context)) {
        start.disabled = !consent.checked;
        edit.disabled = false;
        consent.disabled = false;
        if (aiCheckbox) aiCheckbox.disabled = false;
      }
    }
  }

  document.addEventListener('click', event => {
    if (event.target.closest('[data-action="move-agent"]')) open(false);
    else if (event.target.closest('[data-action="council-agent"]')) open(true);
  });
  return {
    openMoving(record, {side, identityScope = getIdentityScope()} = {}) {
      try {
        const seed = movingHelperSeed(record, side, getWorkspaceRevision());
        if (
          council().id !== seed.moveContext.council ||
          !movingHelperCurrent(
            getMovingRecord(record.id),
            record,
            seed.moveContext
          )
        )
          throw new Error(
            'The saved moving plan changed. Reopen it before preparing the helper.'
          );
        return Boolean(open(false, null, identityScope, {...seed, record}));
      } catch (error) {
        toast(error.message);
        return false;
      }
    },
    openTask(seed, {identityScope = getIdentityScope()} = {}) {
      try {
        return Boolean(open(true, validateAgentSeed(seed), identityScope));
      } catch (error) {
        toast(error.message);
        return false;
      }
    },
    openShortcut(action) {
      try {
        const seed = shortcutTask(action);
        const context = open(seed.task !== 'moving', seed);
        if (!context) return false;
        loadProfile(context, document.querySelector('#move-agent-form'));
        return true;
      } catch (error) {
        toast(error.message);
        return false;
      }
    }
  };
}
