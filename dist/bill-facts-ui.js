import {escapeHTML as esc} from './model.js';
import {
  documentIdValid,
  validDocumentInput,
  validDocumentMetadata,
  validBillFacts,
  validBillFactsSuggestions
} from './documents-model.js';

const factLabels = {
  propertyAddress: 'Property this bill charges for',
  propertyPostcode: 'Property postcode',
  correspondenceAddress: 'Postal / correspondence address printed separately',
  correspondencePostcode: 'Postal / correspondence postcode'
};
const nameKinds = {
  individual: 'One named person',
  'joint-or-unclear': 'Joint names or unclear',
  organisation: 'Organisation'
};
const blankFacts = () => ({
  version: 1,
  reviewed: true,
  printedNames: [],
  propertyAddress: '',
  propertyPostcode: '',
  correspondenceAddress: '',
  correspondencePostcode: ''
});

export function createBillSources({
  getIdentityScope,
  getSessionEpoch = () => 0,
  onSessionInvalid = () => {}
}) {
  function check(scope, councilId) {
    if (
      !/^[a-f0-9]{64}$/.test(scope || '') ||
      scope !== getIdentityScope() ||
      !['newham', 'southwark'].includes(councilId)
    )
      throw new Error(
        'Reopen your signed-in workspace before using bill details.'
      );
  }
  async function request(scope, councilId, path, options = {}) {
    check(scope, councilId);
    const epoch = getSessionEpoch();
    const response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      ...options
    });
    let value;
    try {
      value = await response.json();
    } catch {
      throw new Error(
        'The saved details could not be read. Your form has not been changed.'
      );
    }
    if (getIdentityScope() !== scope || getSessionEpoch() !== epoch)
      throw new Error(
        'This response belongs to a previous signed-in workspace.'
      );
    if (
      response.status === 401 ||
      value?.code === 'IDENTITY_CHANGED' ||
      (response.ok && value.identityScope !== scope)
    ) {
      onSessionInvalid();
      throw new Error('Your signed-in account changed. Reopen the workspace.');
    }
    check(scope, councilId);
    if (!response.ok)
      throw new Error(
        value.error ||
          'The saved details are unavailable. Keep your current answers.'
      );
    return value;
  }
  async function listReviewedBills({councilId, identityScope}) {
    const value = await request(identityScope, councilId, '/api/documents');
    if (!Array.isArray(value.documents))
      throw new Error('The bill list could not be checked.');
    return {
      ...value,
      documents: value.documents.filter(
        item =>
          item.status === 'ready' &&
          item.council === councilId &&
          documentIdValid(item.id) &&
          validDocumentMetadata(item.metadata) &&
          item.metadata.documentType === 'bill'
      )
    };
  }
  async function getReviewedBillFields({documentId, councilId, identityScope}) {
    if (!documentIdValid(documentId)) throw new Error('Choose a saved bill.');
    const value = await request(
        identityScope,
        councilId,
        `/api/documents?id=${encodeURIComponent(documentId)}`
      ),
      record = value.record;
    if (
      !record ||
      value.pending ||
      record.id !== documentId ||
      record.council !== councilId ||
      record.metadata?.documentType !== 'bill'
    )
      throw new Error(
        'This ready bill is no longer available for the selected council.'
      );
    const {reviewedAt, createdAt, billFactsReviewedAt, ...input} = record;
    if (
      !validDocumentInput(input) ||
      !Number.isFinite(Date.parse(reviewedAt)) ||
      (record.billFacts && !Number.isFinite(Date.parse(billFactsReviewedAt))) ||
      typeof value.revision !== 'string' ||
      !value.revision
    )
      throw new Error('The reviewed bill could not be verified.');
    return value;
  }
  async function getSavedContactDetails({councilId, identityScope}) {
    const value = await request(identityScope, councilId, '/api/vault'),
      record = value.record;
    if (record && record.consent?.storage !== true)
      throw new Error(
        'These details have not been approved for saved storage.'
      );
    const account = record?.accounts?.[councilId] || {},
      fields = {};
    for (const key of ['fullName', 'email', 'mobilePhone', 'homePhone'])
      if (typeof account[key] === 'string') fields[key] = account[key];
    return {identityScope, councilId, revision: value.revision, fields};
  }
  async function getSavedApplicationDetails({councilId, identityScope}) {
    const value = await request(identityScope, councilId, '/api/vault'),
      record = value.record,
      fields = {};
    if (record != null) {
      if (record.consent?.storage !== true ||
          typeof value.revision !== 'string' ||
          !/^[A-Za-z0-9._:-]{1,128}$/.test(value.revision))
        throw new Error('These saved details could not be verified. Keep your current answers.');
      const account = record.accounts?.[councilId];
      if (account != null && (typeof account !== 'object' || Array.isArray(account)))
        throw new Error('The saved council details could not be read.');
      for (const [key, limit] of Object.entries({fullName: 120, address: 300, postcode: 12, accountReference: 30})) {
        const text = account?.[key];
        if (text == null) continue;
        if (typeof text !== 'string' || text.length > limit ||
            (key === 'address' ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(text))
          throw new Error('A saved detail could not be checked. Keep your current answers.');
        fields[key] = text;
      }
    }
    return {identityScope, councilId, revision: value.revision, fields};
  }
  function reviewBillFacts({
    container,
    documentId,
    councilId,
    identityScope,
    onSaved,
    isCurrent = () => true,
    initialProposals = null
  }) {
    let stopped = false,
      editor = null;
    const current = () =>
      !stopped &&
      container.isConnected !== false &&
      getIdentityScope() === identityScope &&
      isCurrent();
    container.innerHTML =
      '<p role="status">Opening the redacted bill for review…</p>';
    getReviewedBillFields({documentId, councilId, identityScope})
      .then(source => {
        if (current())
          editor = initBillFactsReview({
            host: container,
            source,
            current,
            request: (path, options) =>
              request(identityScope, councilId, path, options),
            reload: () =>
              getReviewedBillFields({documentId, councilId, identityScope}),
            onSaved,
            initialProposals
          });
      })
      .catch(error => {
        if (current()) container.textContent = error.message;
      });
    return {
      get active() {
        return !!editor;
      },
      clear() {
        stopped = true;
        editor?.clear();
      }
    };
  }
  return {
    listReviewedBills,
    getReviewedBillFields,
    getSavedContactDetails,
    getSavedApplicationDetails,
    reviewBillFacts
  };
}

export function confirmedBillFactsSave(result, original, facts) {
  if (
    !result?.record ||
    typeof result.revision !== 'string' ||
    !result.revision ||
    !validBillFacts(result.record.billFacts) ||
    JSON.stringify(result.record.billFacts) !== JSON.stringify(facts) ||
    typeof result.record.billFactsReviewedAt !== 'string' ||
    !Number.isFinite(Date.parse(result.record.billFactsReviewedAt)) ||
    new Date(result.record.billFactsReviewedAt).toISOString() !==
      result.record.billFactsReviewedAt
  )
    return false;
  const evidence = value => {
    const {billFacts, billFactsReviewedAt, ...rest} = value;
    return JSON.stringify(rest, (_, item) =>
      item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(
            Object.keys(item)
              .sort()
              .map(key => [key, item[key]])
          )
        : item
    );
  };
  return evidence(result.record) === evidence(original);
}

export function initBillFactsReview({
  host,
  source,
  current,
  request,
  reload,
  onSaved,
  initialProposals = null
}) {
  let stopped = false,
    busy = false;
  const active = () => !stopped && host.isConnected !== false && current();
  const record = source.record,
    initial = record.billFacts || blankFacts();
  host.innerHTML = `<section class="card"><h3>Check the details once, reuse them in forms</h3><p>${esc(record.council)} · account\
 ${esc(record.metadata.accountReference || 'not recorded')} · ${esc(record.metadata.taxYear || 'year not recorded')}. This may be an older bill. Its printed\
 names do not prove who currently lives here or who is liable.</p><details><summary>Compare with the saved redacted bill</summary>\
${record.pages.map((page, index) => `<img src="data:image/png;base64,${esc(page.png)}" alt="Redacted bill page ${esc(index + 1)}" style="max-width:100%">\
`).join('')}</details><p>Keep the charged property separate from a postal address. Leave anything not printed or unclear blank. Names and addresses will be\
 saved separately from your original bill pages; no council form is sent.</p><label class="checkbox-field"><input type="checkbox" data-facts-ai-consent> For\
 this bill only, send its reviewed redacted pages to OpenAI to suggest visible names and property / correspondence addresses. I will check every\
 suggestion.</label><button type="button" class="button secondary" data-facts-extract>Read details from this bill</button><div data-facts-confidence></div><div\
 class="form-grid">${Array.from(
    {length: 6},
    (_, i) =>
      `${i === 1 ? `<details class="full-width" data-facts-more ${initial.printedNames.length > 1 ? 'open' : ''}><summary>More names printed on the bill\
 (optional)</summary>` : ''}<label class="field">Printed name ${esc(i + 1)}${i ? ' (optional)' : ''}<input data-facts-name="${esc(i)}" maxlength="120"\
 value="${esc(initial.printedNames[i]?.name || '')}"></label><label class="field">How name ${esc(i + 1)} is printed<select data-facts-kind="${esc(i)}">\
${Object.entries(
        nameKinds
      )
        .map(
          ([key, label]) =>
            `<option value="${esc(key)}" ${key === (initial.printedNames[i]?.kind || 'joint-or-unclear') ? 'selected' : ''}>${esc(label)}</option>`
        )
        .join('')}</select></label>${i === 5 ? '</details>' : ''}`
  ).join('')}${Object.entries(factLabels)
    .map(
      ([key, label]) =>
        `<label class="field ${key.endsWith('Address') ? 'full-width' : ''}">${esc(label)}${key.endsWith('Address') ? `<textarea data-facts-field="${esc(key)}"\
 maxlength="300" rows="2">${esc(initial[key])}</textarea>` : `<input data-facts-field="${esc(key)}" maxlength="12" value="${esc(initial[key])}">`}</label>`
    )
    .join(
      ''
    )}</div><label class="checkbox-field"><input type="checkbox" data-facts-reviewed> I compared these names and addresses with this exact bill. Blank fields\
 are unknown; joint names have not been turned into one person.</label><label class="checkbox-field"><input type="checkbox" data-facts-storage> Save these\
 checked bill details in my encrypted Councilo account for reuse. Applying them to a form remains a separate choice.</label><button type="button" class="button\
 primary" data-facts-save>Save checked bill details</button><p data-facts-status role="status"></p></section>`;
  const q = selector => host.querySelector(selector),
    status = q('[data-facts-status]');
  const say = text => {
    if (active()) status.textContent = text;
  };
  function read() {
    return {
      version: 1,
      reviewed: true,
      printedNames: Array.from({length: 6}, (_, i) => ({
        name: q(`[data-facts-name="${i}"]`).value.trim(),
        kind: q(`[data-facts-kind="${i}"]`).value
      })).filter(item => item.name),
      ...Object.fromEntries(
        Object.keys(factLabels).map(key => [
          key,
          q(`[data-facts-field="${key}"]`).value.trim()
        ])
      )
    };
  }
  function invalidate(event) {
    if (
      !event.target.matches(
        '[data-facts-reviewed],[data-facts-storage],[data-facts-ai-consent]'
      )
    )
      q('[data-facts-reviewed]').checked = false;
  }
  host.addEventListener('input', invalidate);
  host.addEventListener('change', invalidate);
  async function work(action) {
    if (!active() || busy) return;
    busy = true;
    const controls = [...host.querySelectorAll('button,input,select,textarea')];
    controls.forEach(node => (node.disabled = true));
    try {
      await action();
    } catch (error) {
      say(
        error.message ||
          'The details could not be saved. Your entries are still here.'
      );
    } finally {
      busy = false;
      if (active()) controls.forEach(node => (node.disabled = false));
    }
  }
  function proposals(value) {
    if (
      !validBillFactsSuggestions(value?.billFacts, value?.billFactsConfidence)
    )
      throw new Error(
        'The suggestions could not be safely checked. Copy details from the bill manually.'
      );
    if (!value?.billFacts) {
      say(
        'No safe names or addresses were found. Copy only details visible on the bill, or leave them blank.'
      );
      return;
    }
    const facts = {version: 1, reviewed: true, ...value.billFacts};
    if (!validBillFacts(facts))
      throw new Error(
        'The suggestions could not be safely read. Check the bill manually.'
      );
    if (
      !value.billFactsConfidence ||
      !['printedNames', ...Object.keys(factLabels)].every(key =>
        ['clear', 'uncertain', 'missing'].includes(
          value.billFactsConfidence[key]
        )
      )
    )
      throw new Error('The suggestions have no usable confidence labels.');
    for (const key of Object.keys(factLabels))
      if (!q(`[data-facts-field="${key}"]`).value.trim())
        q(`[data-facts-field="${key}"]`).value = facts[key];
    if (
      Array.from(
        {length: 6},
        (_, i) => q(`[data-facts-name="${i}"]`).value
      ).every(value => !value.trim())
    )
      facts.printedNames.forEach((item, i) => {
        q(`[data-facts-name="${i}"]`).value = item.name;
        q(`[data-facts-kind="${i}"]`).value = item.kind;
      });
    if (facts.printedNames.length > 1) q('[data-facts-more]').open = true;
    q('[data-facts-reviewed]').checked = false;
    q('[data-facts-confidence]').innerHTML =
      '<p>Suggestions filled blank fields only. Your existing entries were kept. Check every value against the bill.</p><ul>' +
      Object.entries(value.billFactsConfidence)
        .map(
          ([key, value]) =>
            `<li>${esc(key === 'printedNames' ? 'Printed names' : factLabels[key])}: ${esc(value)}</li>`
        )
        .join('') +
      '</ul>';
    say('Suggestions are not yet saved or approved for a form.');
  }
  q('[data-facts-extract]').addEventListener('click', () =>
    work(async () => {
      if (!q('[data-facts-ai-consent]').checked)
        throw new Error(
          'Choose permission to read these pages with OpenAI, or copy the details yourself.'
        );
      if (record.pages.length > 4)
        throw new Error(
          'AI supports up to four pages. Copy visible details manually for this longer bill.'
        );
      const fresh = await reload();
      if (!active()) return;
      if (fresh.revision !== source.revision)
        throw new Error(
          'This bill changed. Reopen it before extracting details.'
        );
      const value = await request('/api/documents/suggest', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          council: record.council,
          pages: record.pages,
          redactionConfirmed: true,
          aiConsent: true,
          billFactsConsent: true,
          identityScope: source.identityScope
        })
      });
      if (!active()) return;
      if (
        value.reviewRequired !== true ||
        value.proposals?.documentType !== 'bill' ||
        (value.proposals.accountReference ?? '') !==
          record.metadata.accountReference ||
        (value.proposals.taxYear ?? '') !== record.metadata.taxYear
      )
        throw new Error(
          'The suggested account or year does not match this bill. Nothing was copied.'
        );
      proposals(value);
    })
  );
  q('[data-facts-save]').addEventListener('click', () =>
    work(async () => {
      if (
        !q('[data-facts-reviewed]').checked ||
        !q('[data-facts-storage]').checked
      )
        throw new Error(
          'Check the bill details and agree to save them before continuing.'
        );
      const billFacts = read();
      if (!validBillFacts(billFacts))
        throw new Error(
          'Check the printed names, address lengths and name categories. Do not enter credentials or bank information.'
        );
      const result = await request(
        `/api/documents?id=${encodeURIComponent(record.id)}`,
        {
          method: 'PUT',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            identityScope: source.identityScope,
            revision: source.revision,
            indexRevision: source.indexRevision,
            storageConsent: true,
            billFacts
          })
        }
      );
      if (!active()) return;
      if (!confirmedBillFactsSave(result, record, billFacts))
        throw new Error(
          'Saving was not confirmed. Reopen this bill before trying again.'
        );
      source = result;
      say(
        'Checked bill details saved. Choose which fields to use in the form; nothing has been submitted.'
      );
      onSaved?.(result);
    })
  );
  if (initialProposals)
    try {
      proposals(initialProposals);
    } catch (error) {
      say(error.message);
    }
  return {
    clear() {
      stopped = true;
      host.removeEventListener('input', invalidate);
      host.removeEventListener('change', invalidate);
    }
  };
}
