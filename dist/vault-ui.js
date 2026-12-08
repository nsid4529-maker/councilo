import {escapeHTML as escape, validDate, today} from './model.js';
const CONSENT_VERSION = '2026-12-03';
const profileLabels = {
  tenure: 'Housing arrangement',
  email: 'Email address',
  mobilePhone: 'Mobile telephone',
  homePhone: 'Home telephone',
  fullName: 'Full name',
  firstName: 'First / given name(s)',
  lastName: 'Last / family name',
  dateOfBirth: 'Date of birth',
  address: 'Council tax property address',
  postcode: 'Postcode',
  accountReference: 'Council tax account reference'
};
const skipButton =
  '<button type="button" class="button secondary" data-action="vault-skip">Skip for now</button>';

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...options
    });
  } catch {
    throw new Error(
      'The server could not be reached. Your entries are still here. Check your connection before trying again.'
    );
  }
  const messages = {
    401: 'Please sign in to ChatGPT again, then reopen secure details.',
    403: 'This account is not authorised to change these details.',
    404: 'Encrypted server storage is unavailable in this version. The local prototype cannot save secure details.',
    409: 'Your saved details changed in another session. Reopen secure details to load the latest version before trying again. Your unsaved entries are still\
 shown here.',
    413: 'These details are too long. Shorten the entries and try again.',
    429: 'There have been too many requests. Please wait before trying again.',
    503: 'Encrypted server storage is not configured yet. No details have been saved.'
  };
  if (!response.ok) {
    const error = new Error(
      messages[response.status] ||
        `The server could not complete this request (${response.status}). Keep your entries and try again.`
    );
    error.status = response.status;
    try {
      const value = await response.json();
      if (value?.code === 'IDENTITY_CHANGED') {
        error.code = value.code;
        error.message =
          'Your signed-in account changed. Previous details have been cleared. Reopen secure details for the current account.';
      }
    } catch {}
    throw error;
  }
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error(
      'Encrypted server storage is unavailable here. This page cannot save secure details.'
    );
  }
  return response.json();
}

function validVault(value) {
  return (
    value &&
    /^[a-f0-9]{64}$/.test(value.identityScope) &&
    (value.revision === null || typeof value.revision === 'string') &&
    (value.record === null ||
      (value.record &&
        typeof value.record.accounts === 'object' &&
        value.record.accounts !== null &&
        value.record.consent?.storage === true &&
        typeof value.record.consent.agentRead === 'boolean'))
  );
}

function officialAccount(council) {
  const url = new URL(council.account || council.hub);
  if (url.protocol !== 'https:')
    throw new Error('The official council account link is unavailable.');
  return `<a class="button secondary" href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">Open ${escape(council.name)} account<span\
 class="sr-only"> (opens a new tab)</span></a>`;
}

export function initVault({
  modal,
  close,
  toast,
  council,
  onShortcut,
  billAutofill,
  getIdentityScope = () => null,
  onSessionInvalid = () => {}
}) {
  let active = null;
  const current = context =>
    active === context &&
    getIdentityScope() === context.workspaceScope &&
    council().id === context.council.id;
  const identityError = () =>
    Object.assign(
      new Error(
        'Your account changed. Reopen your Councilo workspace before viewing personal details.'
      ),
      {code: 'IDENTITY_CHANGED', status: 409}
    );
  function invalidate(context) {
    if (active !== context) return;
    context.billBinding?.clear();
    context.record = null;
    context.identityScope = null;
    active = null;
    document.querySelector('#vault-panel')?.remove();
    onSessionInvalid();
  }

  document.querySelector('#dialog').addEventListener('close', () => {
    active?.billBinding?.clear();
    active = null;
    const panel = document.querySelector('#vault-panel');
    if (panel) panel.remove();
  });

  async function open(initialDetails = {}) {
    const workspaceScope = getIdentityScope();
    if (!/^[a-f0-9]{64}$/.test(workspaceScope || '')) {
      toast('Sign in and open your Councilo workspace first.');
      return false;
    }
    const suggestedTenure =
      initialDetails.tenure === 'individual' ? 'other' : initialDetails.tenure;
    const context = {
      workspaceScope,
      council: council(),
      record: null,
      revision: null,
      identityScope: null,
      busy: false,
      editorOpen: false,
      initialDetails: ['tenant', 'owner', 'other'].includes(suggestedTenure)
        ? {tenure: suggestedTenure}
        : {}
    };
    active = context;
    modal(
      'Optional council details',
      `<div id="vault-panel" aria-live="polite"><p>Checking secure storage…</p>${skipButton}</div>`
    );
    try {
      const session = await request('/api/session');
      if (active !== context || !document.querySelector('#vault-panel')) return;
      if (!current(context)) throw identityError();
      if (
        session.authenticated !== true ||
        session.identityScope !== workspaceScope
      )
        throw identityError();
      if (session.storageAvailable !== true)
        throw new Error(
          'Encrypted server storage is not configured here yet. No council details can be saved.'
        );
      const value = await request('/api/vault');
      if (active !== context || !document.querySelector('#vault-panel')) return;
      if (!current(context)) throw identityError();
      if (value?.identityScope !== workspaceScope) throw identityError();
      if (!validVault(value))
        throw new Error(
          'The server returned an unreadable record. No details have been changed.'
        );
      context.record = value.record;
      context.revision = value.revision;
      context.identityScope = value.identityScope;
      render(context);
    } catch (error) {
      if (active === context && !current(context)) {
        invalidate(context);
        return;
      }
      if (error.code === 'IDENTITY_CHANGED' || error.status === 401) {
        invalidate(context);
        return;
      }
      if (active !== context || !document.querySelector('#vault-panel')) return;
      document.querySelector('#vault-panel').innerHTML =
        `<div class="notice warning" role="alert">${escape(error.message)}</div><p>No secure details are stored in browser storage. You can skip this step and\
 use the tracker. Any council field you have not supplied must be completed by you if it is needed.</p>${skipButton}`;
    }
  }

  function render(context) {
    if (!current(context)) {
      invalidate(context);
      return;
    }
    const {record, council: selected} = context;
    const details = record?.accounts[selected.id] || context.initialDetails;
    const storage = record?.consent.storage === true;
    const agent = record?.consent.agentRead === true;
    const hasReference =
      typeof record?.accounts[selected.id]?.accountReference === 'string' &&
      Boolean(details.accountReference.trim());
    const shortcuts = [
      ['bill', 'Query my bill', 'Ask about an amount or entry.'],
      [
        'missing-payment',
        'Find a missing payment',
        'Prepare a payment enquiry.'
      ],
      [
        'refund-chase',
        'Chase an existing refund',
        'Follow up a request already made.'
      ],
      ['moving', 'Move home', 'Prepare the moving form.'],
      ['ebilling', 'Get email bills', 'Find the council’s e-billing route.']
    ];
    const panel = document.querySelector('#vault-panel');
    const title = document.querySelector('#dialog-title');
    if (title)
      title.textContent = hasReference
        ? `Your ${selected.name} account shortcuts`
        : 'Optional council details';
    context.billBinding?.clear();
    panel.innerHTML = `${hasReference ? `<section aria-label="Saved account shortcuts"><p class="eyebrow">SAVED COUNCIL DETAILS</p><p>Account reference\
 <strong>•••• ${escape(details.accountReference.slice(-4))}</strong></p><div class="notice"><strong>Your reference is saved. Your council account still needs\
 its own login.</strong><p>Saving a reference does not connect the account or fetch a balance or payment dates. Use the connection flow to sign in to your\
 council account.</p><button type="button" class="button primary" data-vault-shortcut="connect-account">Connect council account</button></div><h3>Or start a\
 council tax task</h3><div class="action-grid">${shortcuts.map(([action, label, description]) => `<button type="button" class="action-card"\
 data-vault-shortcut="${escape(action)}"><h3>${escape(label)}</h3><p>${escape(description)}</p></button>`).join('')}</div><p class="form-hint"\
 style="margin-top:16px">Your saved reference can be reused with your permission. Starting a task does not enable agent access or submit anything to the\
 council.</p><div id="vault-shortcut-error" role="alert"></div></section>` : ''}
      <p style="margin-top:20px"><strong>Agent access: ${agent ? 'allowed for saved council details' : 'off'}</strong><br><span class="form-hint">\
${agent ? 'You can turn off ongoing access below. Task and council connection permissions remain separate.' : 'You can choose whether to use saved details for\
 an individual task. Ongoing agent access stays off unless you explicitly change it.'}</span></p>
      ${record ? `<div class="button-row" style="margin-bottom:20px">${agent ? '<button type="button" class="button secondary" id="vault-revoke">Turn off agent\
 access</button>' : ''}<button type="button" class="button danger" id="vault-delete">Delete saved profile details</button></div>` : ''}
      <details id="vault-editor" ${!hasReference || context.editorOpen ? 'open' : ''}><summary>${hasReference ? 'Edit saved details' : 'Optional details and\
 permissions'}</summary>
      <p class="eyebrow">Your stored council details</p>
      <p>Choose what to save for your ${escape(selected.name)} account. <strong>Every personal detail is optional.</strong> Leave any field blank or skip this\
 step. The helper fills supported fields after your review. Council sign-in and final submission stay with you.</p>
      <details class="notice"><summary>How your details are protected</summary><p>Your saved details are encrypted on the server. The server can decrypt them\
 when needed; this is not end-to-end encryption.</p><p>Secure details never go into browser local storage. Your workspace has separate storage choices; this\
 permission covers only your secure council profile.</p></details>
      <p class="form-hint">${record ? 'The consent choices below show your saved settings.' : 'Nothing is saved until you choose storage consent and save.'}</p>
      <form id="vault-form" class="form-grid">${billAutofill ? '<div id="vault-bill-autofill" class="full-width"></div>' : ''}
        <label class="field full-width">Housing arrangement (optional)<select name="tenure"><option value="">Prefer not to say / not provided</option>${[
          ['tenant', 'Tenant'],
          ['owner', 'Owner / occupier'],
          ['other', 'Other / unsure']
        ]
          .map(
            ([value, label]) =>
              `<option value="${escape(value)}" ${details.tenure === value ? 'selected' : ''}>${escape(label)}</option>`
          )
          .join('')}</select></label>
        <label class="field">Email address (optional)<input name="email" type="email" autocomplete="email" maxlength="254" value="${escape(details.email)}">\
</label>
        <label class="field">Mobile telephone (optional)<input name="mobilePhone" type="tel" autocomplete="tel" maxlength="32"\
 value="${escape(details.mobilePhone)}"></label>
        <label class="field">Home telephone (optional)<input name="homePhone" type="tel" autocomplete="tel" maxlength="32"\
 value="${escape(details.homePhone)}"></label>
        <label class="field full-width">Full name (optional)<input name="fullName" autocomplete="name" maxlength="120" value="${escape(details.fullName)}">\
</label>
        <label class="field">First / given name(s) (optional)<input name="firstName" autocomplete="given-name" maxlength="120"\
 value="${escape(details.firstName)}"></label>
        <label class="field">Last / family name (optional)<input name="lastName" autocomplete="family-name" maxlength="120"\
 value="${escape(details.lastName)}"></label>
        <label class="field">Date of birth (optional)<input name="dateOfBirth" type="date" autocomplete="bday" max="${today()}"\
 value="${escape(details.dateOfBirth)}"></label>
        <label class="field full-width">Council tax property address (optional)<textarea name="address" autocomplete="street-address" maxlength="300" rows="3">\
${escape(details.address)}</textarea></label>
        <label class="field">Postcode (optional)<input name="postcode" autocomplete="postal-code" maxlength="12" value="${escape(details.postcode)}"></label>
        <label class="field">Council tax account reference (optional)<input name="accountReference" autocomplete="off" maxlength="30"\
 value="${escape(details.accountReference)}"></label>
        <p class="form-hint full-width">We do not infer separate first or last names from a full name. Do not enter a password, PIN, bank details or health\
 information. Clearing a previously saved field removes it when you save.</p>
        <div id="vault-missing-details" class="notice full-width" role="status"></div>
        <label class="checkbox-field full-width"><input name="storageConsent" type="checkbox" ${storage ? 'checked' : ''} required> I agree to store these\
 council details on the encrypted server so I can use them in this app.</label>
        <label class="checkbox-field full-width"><input name="agentRead" type="checkbox" ${agent ? 'checked' : ''}> Allow authorised agents to read my saved\
 council details through this app’s read-only tool.</label>
        <p class="form-hint full-width">Agent consent covers both Newham and Southwark details saved in this record. It does not connect council accounts,\
 allow council submissions or authorise changes. You can turn it off below. To withdraw storage consent, delete the saved record.</p>
        <div id="vault-error" class="full-width" role="alert"></div>
        <div class="form-actions full-width"><button class="button primary" type="submit">Save my choices</button>\
${skipButton}${officialAccount(selected)}</div>
      </form>
      </details><p class="form-hint" style="margin-top:18px">Your council password stays with you. Saving these details does not fetch bill or payment\
 information.</p>`;

    const profileForm = panel.querySelector('#vault-form');
    if (billAutofill) {
      const fields = [
        'fullName',
        'firstName',
        'lastName',
        'address',
        'postcode',
        'accountReference'
      ];
      context.billBinding = billAutofill.bind({
        host: panel.querySelector('#vault-bill-autofill'),
        councilId: selected.id,
        label: 'Use a bill for my details',
        targets: [
          {
            field: 'fullName',
            label: 'My full name',
            source: 'individualName',
            maxLength: 120
          },
          {
            field: 'address',
            label: 'Council tax property address',
            source: 'propertyAddress',
            maxLength: 300
          },
          {
            field: 'postcode',
            label: 'Property postcode',
            source: 'propertyPostcode',
            maxLength: 12
          },
          {
            field: 'accountReference',
            label: 'Council tax account reference',
            source: 'accountReference',
            maxLength: 30
          }
        ],
        read: () =>
          Object.fromEntries(
            fields.map(key => [key, profileForm.elements[key].value])
          ),
        isCurrent: () => current(context) && !context.busy && panel.isConnected,
        apply: updates => {
          if (!current(context) || context.busy) return false;
          if (
            updates.fullName !== undefined &&
            updates.fullName !== profileForm.elements.fullName.value &&
            (profileForm.elements.firstName.value.trim() ||
              profileForm.elements.lastName.value.trim())
          ) {
            panel.querySelector('#vault-error').textContent =
              'Review or clear the separate first and last name fields before replacing the full name from a bill. No fields were copied.';
            return false;
          }
          for (const [key, value] of Object.entries(updates)) {
            profileForm.elements[key].value = value;
            profileForm.elements[key].dispatchEvent(
              new Event('input', {bubbles: true})
            );
          }
          panel.querySelector('#vault-error').textContent =
            'Bill details copied for your review. Check any separate first and last names still match. Save your choices when ready; permissions have not\
 changed.';
          return true;
        }
      });
    }
    const editor = panel.querySelector('#vault-editor');
    editor.addEventListener('toggle', () => {
      if (active === context) context.editorOpen = editor.open;
    });
    panel.querySelectorAll('[data-vault-shortcut]').forEach(button =>
      button.addEventListener('click', () => {
        if (context.busy) return;
        if (!current(context)) {
          invalidate(context);
          return;
        }
        const error = panel.querySelector('#vault-shortcut-error');
        try {
          if (
            typeof onShortcut !== 'function' ||
            onShortcut(button.dataset.vaultShortcut) === false
          ) {
            error.textContent =
              'This shortcut could not open. Your saved details have not changed.';
            return;
          }
          if (!document.querySelector('#vault-panel')) active = null;
        } catch {
          error.textContent =
            'This shortcut could not open. Your saved details have not changed.';
        }
      })
    );
    profileForm.addEventListener('input', () => updateMissing(profileForm));
    updateMissing(profileForm);
    profileForm.addEventListener('submit', event => {
      event.preventDefault();
      if (context.busy || !event.target.reportValidity()) return;
      const form = new FormData(event.target);
      const details = {};
      for (const name of Object.keys(profileLabels)) {
        const value = String(form.get(name) || '').trim();
        if (value)
          details[name] = name === 'postcode' ? value.toUpperCase() : value;
      }
      if (
        details.dateOfBirth &&
        (!validDate(details.dateOfBirth) || details.dateOfBirth > today())
      ) {
        showError(
          'Enter a valid past or present date of birth, or leave it blank.'
        );
        return;
      }
      const accounts = {...context.record?.accounts, [selected.id]: details};
      mutate(
        context,
        'PUT',
        {
          accounts,
          consent: {
            storage: true,
            agentRead: form.has('agentRead'),
            version: CONSENT_VERSION
          },
          revision: context.revision
        },
        'Secure council details saved.'
      );
    });
    panel.querySelector('#vault-revoke')?.addEventListener('click', () => {
      mutate(
        context,
        'PUT',
        {
          accounts: context.record.accounts,
          consent: {storage: true, agentRead: false, version: CONSENT_VERSION},
          revision: context.revision
        },
        'Agent access turned off for both councils.'
      );
    });
    panel
      .querySelector('#vault-delete')
      ?.addEventListener('click', () => confirmDelete(context));
  }

  function updateMissing(form) {
    const missing = Object.entries(profileLabels)
      .filter(([name]) => !form.elements[name].value.trim())
      .map(([, label]) => label);
    document.querySelector('#vault-missing-details').textContent =
      missing.length
        ? `Not provided: ${missing.join(', ')}. These may not be needed for every task. The helper cannot fill them and will ask only if the actual council\
 form needs one. It can use provided details only with your permission.`
        : 'These profile fields are provided. The helper still asks for any different detail an actual council form needs and uses saved details only with your\
 permission.';
  }

  function showError(message, conflict = false) {
    const target = document.querySelector('#vault-error');
    if (!target) return;
    target.className = 'full-width notice danger';
    target.textContent = message;
    const editor = document.querySelector('#vault-editor');
    if (editor) editor.open = true;
    if (conflict) {
      const reload = document.createElement('button');
      reload.type = 'button';
      reload.className = 'button secondary';
      reload.textContent = 'Discard unsaved entries and reopen latest';
      reload.addEventListener('click', () => open());
      target.append(document.createElement('br'), reload);
    }
    target.scrollIntoView({block: 'nearest'});
  }

  function confirmDelete(context) {
    if (context.busy) return;
    if (!current(context)) {
      invalidate(context);
      return;
    }
    const panel = document.querySelector('#vault-panel');
    const existingForm = panel.querySelector('#vault-form');
    const draft = new FormData(existingForm);
    const wasEditing = panel.querySelector('#vault-editor')?.open;
    panel.innerHTML = `<div class="notice danger"><strong>Delete saved council profile details?</strong><p>This removes saved profile details for both Newham\
 and Southwark and stops future agent reads of those details. Council balance readings are stored separately; delete them from the council reading card. It\
 does not delete your separate workspace or any council account. Information already read by an agent cannot be recalled.</p></div><div id="vault-error"\
 role="alert"></div><div class="button-row"><button class="button danger" id="vault-confirm-delete" type="button">Delete both councils’ profile\
 details</button><button class="button secondary" id="vault-cancel-delete" type="button">Keep my details</button></div>`;
    panel
      .querySelector('#vault-confirm-delete')
      .addEventListener('click', () =>
        mutate(
          context,
          'DELETE',
          {revision: context.revision},
          'Saved profile details deleted. Agent profile access is off. Council readings are unchanged.'
        )
      );
    panel
      .querySelector('#vault-cancel-delete')
      .addEventListener('click', () => {
        if (!current(context)) {
          invalidate(context);
          return;
        }
        context.editorOpen = wasEditing;
        render(context);
        const form = panel.querySelector('#vault-form');
        for (const name of Object.keys(profileLabels))
          form.elements[name].value = draft.get(name) || '';
        for (const name of ['storageConsent', 'agentRead'])
          form.elements[name].checked = draft.has(name);
        updateMissing(form);
      });
  }

  async function mutate(context, method, body, message) {
    if (
      context.busy ||
      active !== context ||
      !/^[a-f0-9]{64}$/.test(context.identityScope)
    )
      return;
    if (!current(context)) {
      invalidate(context);
      return;
    }
    context.busy = true;
    const panel = document.querySelector('#vault-panel');
    panel.setAttribute('aria-busy', 'true');
    panel.querySelectorAll('button,input,textarea,select').forEach(control => {
      control.disabled = true;
    });
    try {
      const result = await request('/api/vault', {
        method,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({...body, identityScope: context.identityScope})
      });
      if (result?.identityScope !== context.identityScope) {
        const changed = new Error(
          'Your signed-in account changed. Previous details have been cleared. Reopen secure details.'
        );
        changed.code = 'IDENTITY_CHANGED';
        changed.status = 409;
        throw changed;
      }
      if (
        !validVault(result) ||
        (method === 'DELETE'
          ? result.removed !== true || result.record !== null
          : result.record === null)
      ) {
        throw new Error(
          'The server response could not confirm the change. Reopen secure details to check the saved record before trying again.'
        );
      }
      if (
        active !== context ||
        document.querySelector('#vault-panel') !== panel
      )
        return;
      if (!current(context)) throw identityError();
      context.record = result.record;
      context.revision = result.revision;
      context.editorOpen = false;
      render(context);
      toast(message);
    } catch (error) {
      if (
        active === context &&
        document.querySelector('#vault-panel') === panel
      ) {
        if (!current(context)) {
          invalidate(context);
          return;
        }
        if (error.code === 'IDENTITY_CHANGED' || error.status === 401) {
          invalidate(context);
        } else showError(error.message, error.status === 409);
      }
    } finally {
      context.busy = false;
      if (active === context && document.querySelector('#vault-panel')) {
        panel.removeAttribute('aria-busy');
        panel
          .querySelectorAll('button,input,textarea,select')
          .forEach(control => {
            control.disabled = false;
          });
      }
    }
  }

  document.addEventListener('click', event => {
    if (event.target.closest('[data-action="secure-details"]')) open();
    else if (event.target.closest('[data-action="vault-skip"]')) {
      close();
      toast('Skipped. You can add details later if a council form needs them.');
    }
  });
  function clear() {
    active = null;
    document.querySelector('#vault-panel')?.remove();
  }
  return {open, clear};
}
