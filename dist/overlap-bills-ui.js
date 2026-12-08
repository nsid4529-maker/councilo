import {escapeHTML as escape} from './model.js';
import {
  OVERLAP_DATE_LABELS,
  freshOverlapBills,
  isOverlapBills,
  compareOverlapBills,
  overlapBillsQuery,
  overlapBillsCase
} from './overlap-bills.js';

export function initOverlapBills({
  modal,
  council,
  getIdentityScope,
  getSessionEpoch = () => 0,
  hasStorageConsent,
  getCurrentCase,
  getSources,
  onSave,
  toast
}) {
  let active = null;
  function clear() {
    const previous = active;
    active = null;
    previous?.panel?.replaceChildren();
  }
  const current = c =>
    active === c &&
    c.panel?.isConnected &&
    c.scope === getIdentityScope() &&
    c.epoch === getSessionEpoch() &&
    c.councilId === council().id;
  function guard(c) {
    if (!current(c)) {
      if (active === c) clear();
      return false;
    }
    if (
      c.consent !== hasStorageConsent() ||
      JSON.stringify(getCurrentCase(c.item.id)) !== JSON.stringify(c.item)
    ) {
      c.error.textContent =
        'This case or saving setting changed. Keep your wording, then reopen the current case.';
      return false;
    }
    return true;
  }
  function open(item) {
    clear();
    if (
      !item ||
      JSON.stringify(getCurrentCase(item.id)) !== JSON.stringify(item)
    ) {
      toast('Open the current case first.');
      return false;
    }
    const c = {
      item: structuredClone(item),
      scope: getIdentityScope(),
      epoch: getSessionEpoch(),
      councilId: council().id,
      consent: hasStorageConsent(),
      busy: false,
      choices: []
    };
    active = c;
    modal('Compare two billed periods', '<div id="overlap-panel"></div>');
    c.panel = document.querySelector('#overlap-panel');
    if (!c.panel) {
      active = null;
      return false;
    }
    const record = item.overlapBills || freshOverlapBills(c.councilId);
    c.panel.innerHTML = `<p>${escape(item.title)} · ${escape(council().name)}</p>
      <p class="notice">Compare the actual printed periods, including their first and last days. Overlap does not prove either bill is wrong.
      Unknown dates can stay blank. This preparation does not change liability, payments, deadlines or case status.</p>
      <form id="overlap-form" class="form-grid">
      ${[0, 1]
        .map(
          i => `<fieldset class="full-width"><legend>Bill ${i ? 'B — new/second property' : 'A — old/first property'}</legend>
      <label class="field">Property on this bill<input id="overlap-${escape(i)}-address" maxlength="300"></label>
      <label class="field">Council that issued this bill<select id="overlap-${escape(i)}-councilId"><option value="newham">Newham</option>
      <option value="southwark">Southwark</option></select></label>
      <label class="field">Printed first day billed (unknown: leave blank)<input id="overlap-${escape(i)}-periodFrom" type="date"></label>
      <label class="field">Printed last day billed, inclusive (unknown: leave blank)<input id="overlap-${escape(i)}-periodTo" type="date"></label>
      <details><summary>Account, year and bill description</summary><label class="field">Account reference<input id="overlap-${escape(i)}-accountReference"\
 maxlength="30"></label>
      <label class="field">Printed tax year, for example 2026/2027<input id="overlap-${escape(i)}-taxYear" maxlength="9"></label><label class="field">Bill\
 description<input id="overlap-${escape(i)}-sourceLabel" maxlength="160"></label></details>
      <label class="checkbox-field"><input id="overlap-${escape(i)}-reviewed" type="checkbox">I checked this bill belongs to this property and checked its
      printed period; any blank dates are unknown.</label></fieldset>`
        )
        .join('')}
      <details class="full-width"><summary>Separate moving, tenancy and ownership dates</summary>
      ${Object.entries(OVERLAP_DATE_LABELS)
        .map(
          ([key, label]) =>
            `<label class="field">${escape(label)} (if known)<input id="overlap-${escape(key)}" type="date"></label>`
        )
        .join('')}</details>
      <details class="full-width"><summary>Reuse a saved moving plan or bill history</summary>
      <p>Choose and check a source. Bill history has no printed period or property address; those still need your review.</p>
      <button type="button" id="overlap-load" class="button secondary">Show saved choices</button>
      <label class="field">Saved source<select id="overlap-source"><option value="">Choose a source</option></select></label>
      <label class="field">Bill-history destination<select id="overlap-target"><option value="0">Bill A</option><option value="1">Bill B</option></select>\
</label>
      <pre id="overlap-preview"></pre>
      <label class="checkbox-field"><input type="checkbox" id="overlap-source-reviewed">I checked the source and property association. A moving plan's
      old property belongs in A and new property in B; a bill history belongs to my selected bill.</label>
      <label class="checkbox-field"><input type="checkbox" id="overlap-overwrite">Replace existing facts with the selected source's known values.</label>
      <button type="button" id="overlap-use" class="button secondary">Use checked source</button></details>
      <label class="checkbox-field full-width"><input type="checkbox" id="overlap-replace">Replace my existing query when preparing again.</label>
      <button type="button" id="overlap-generate" class="button">Compare and prepare query</button>
      <div id="overlap-result" class="full-width"></div>
      <label class="field full-width">Editable query<textarea id="overlap-draft" maxlength="5000" rows="12"></textarea></label>
      <label class="checkbox-field full-width"><input type="checkbox" id="overlap-reviewed">I checked the current facts and query. Nothing has been\
 sent.</label>
      <label class="checkbox-field full-width"><input type="checkbox" id="overlap-storage">Save this preparation in my encrypted account.
      Without saving enabled, it stays in this tab and is lost on reload.</label>
      <button type="submit" class="button">Save preparation</button>
      <button type="button" class="button secondary" id="overlap-copy">Copy reviewed query</button>
      <p id="overlap-error" role="status" class="full-width"></p></form>`;
    const q = id => c.panel.querySelector('#overlap-' + id);
    c.error = q('error');
    for (const [i, bill] of record.bills.entries())
      for (const [key, value] of Object.entries(bill)) {
        if (key === 'reviewed') q(i + '-' + key).checked = value;
        else q(i + '-' + key).value = value;
      }
    for (const [key, value] of Object.entries(record.dates))
      q(key).value = value;
    q('draft').value = record.draft;
    q('reviewed').checked = record.reviewed;
    q('storage').checked = c.consent;
    q('storage').disabled = c.consent;
    function read() {
      return {
        version: 1,
        bills: [0, 1].map(i =>
          Object.fromEntries(
            Object.keys(record.bills[i]).map(key => [
              key,
              key === 'reviewed'
                ? q(i + '-' + key).checked
                : q(i + '-' + key).value
            ])
          )
        ),
        dates: Object.fromEntries(
          Object.keys(OVERLAP_DATE_LABELS).map(key => [key, q(key).value])
        ),
        draft: q('draft').value,
        reviewed: q('reviewed').checked
      };
    }
    const signature = () =>
      JSON.stringify({
        record: read(),
        source: q('source').value,
        target: q('target').value,
        sourceReviewed: q('source-reviewed').checked,
        overwrite: q('overwrite').checked,
        storage: q('storage').checked
      });
    q('form').addEventListener('input', event => {
      if (event.target !== q('reviewed')) q('reviewed').checked = false;
      for (const i of [0, 1])
        if (
          [
            'address',
            'councilId',
            'periodFrom',
            'periodTo',
            'accountReference',
            'taxYear',
            'sourceLabel'
          ].some(key => event.target === q(i + '-' + key))
        )
          q(i + '-reviewed').checked = false;
    });
    async function perform(work) {
      if (!guard(c) || c.busy) return;
      c.busy = true;
      try {
        await work();
      } catch (error) {
        if (current(c)) c.error.textContent = error.message;
      } finally {
        if (current(c)) c.busy = false;
      }
    }
    function sourceChoices(result) {
      if (
        result?.identityScope !== c.scope ||
        result?.councilId !== c.councilId
      )
        throw new Error('The saved source account changed. Reopen this case.');
      const choices = [];
      for (const move of result.moves || [])
        choices.push({
          key: 'move:' + move.id,
          kind: 'move',
          value: move,
          label: `Moving plan: ${move.details.oldAddress} → ${move.details.newAddress}`
        });
      for (const history of result.billHistories || [])
        for (const entry of history.record.entries || [])
          choices.push({
            key: `bill:${history.councilId}:${history.caseId}:${entry.id}`,
            kind: 'bill',
            value: {history, entry},
            label: `${history.councilId} · ${history.title} · ${history.record.taxYear} · ${entry.issueDate} (${entry.kind})`
          });
      return choices;
    }
    const fetchChoices = async () =>
      sourceChoices(
        await getSources({councilId: c.councilId, identityScope: c.scope})
      );
    q('load').addEventListener('click', () =>
      perform(async () => {
        const before = signature(),
          choices = await fetchChoices();
        if (!guard(c) || signature() !== before) return;
        c.choices = choices;
        q('source').innerHTML =
          '<option value="">Choose a source</option>' +
          choices
            .map(
              source =>
                `<option value="${escape(source.key)}">${escape(source.label)}</option>`
            )
            .join('');
        q('source').value = '';
        q('source-reviewed').checked = false;
        q('preview').textContent = choices.length
          ? 'Select a source to inspect it before use.'
          : 'No saved sources. Enter the printed bill details manually.';
      })
    );
    q('source').addEventListener('change', () => {
      const source = c.choices.find(choice => choice.key === q('source').value);
      q('source-reviewed').checked = false;
      q('preview').textContent = source
        ? source.kind === 'move'
          ? `Old property: ${source.value.details.oldAddress} (${source.value.fromCouncil})\nOld account:\
 ${source.value.details.oldAccountReference || 'unknown'}\nNew property: ${source.value.details.newAddress} (${source.value.toCouncil})\nNew account:\
 ${source.value.details.newAccountReference || 'unknown'}\n` +
            Object.entries(OVERLAP_DATE_LABELS)
              .map(
                ([key, label]) =>
                  `${label}: ${source.value.details[key] || 'unknown'}`
              )
              .join('\n')
          : `${source.label}\nAccount: ${source.value.history.record.accountReference || 'unknown'}\nThis saved bill history does not record an address or\
 printed billed period.`
        : '';
    });
    q('target').addEventListener('change', () => {
      q('source-reviewed').checked = false;
    });
    q('use').addEventListener('click', () =>
      perform(async () => {
        const chosen = c.choices.find(
          choice => choice.key === q('source').value
        );
        if (!chosen || !q('source-reviewed').checked)
          throw new Error(
            'Choose a source and confirm its property association first.'
          );
        const before = signature(),
          refreshed = (await fetchChoices()).find(
            choice => choice.key === chosen.key
          );
        if (!guard(c) || signature() !== before) return;
        if (JSON.stringify(refreshed) !== JSON.stringify(chosen))
          throw new Error(
            'The saved source changed. Load and review it again.'
          );
        const updates = {};
        if (chosen.kind === 'move') {
          const m = chosen.value,
            d = m.details;
          for (const [i, side] of [
            [0, 'old'],
            [1, 'new']
          ]) {
            if (
              q(i + '-address').value &&
              q(i + '-address').value !== d[side + 'Address'] &&
              !q('overwrite').checked
            )
              throw new Error(
                'A typed property differs from the moving plan. Confirm replacement or keep the manually entered facts.'
              );
            const destinationCouncil = i ? m.toCouncil : m.fromCouncil;
            if (
              !q('overwrite').checked &&
              (((q(i + '-address').value || q(i + '-accountReference').value) &&
                q(i + '-councilId').value !== destinationCouncil) ||
                (q(i + '-accountReference').value &&
                  d[side + 'AccountReference'] &&
                  q(i + '-accountReference').value !==
                    d[side + 'AccountReference']))
            )
              throw new Error(
                'The saved council or account differs. Confirm replacement before copying any moving facts.'
              );
            updates[i + '-address'] = d[side + 'Address'];
            updates[i + '-accountReference'] = d[side + 'AccountReference'];
            // Council is part of the address association, so cannot be independently guessed.
            if (!q(i + '-address').value || q('overwrite').checked)
              updates[i + '-councilId'] = i ? m.toCouncil : m.fromCouncil;
          }
          for (const key of Object.keys(OVERLAP_DATE_LABELS))
            updates[key] = d[key];
        } else {
          const i = q('target').value;
          if (!['0', '1'].includes(i))
            throw new Error('Choose Bill A or Bill B.');
          const {history, entry} = chosen.value;
          if (
            q(i + '-councilId').value !== history.councilId &&
            !q('overwrite').checked
          )
            throw new Error(
              'This bill history is for another council. Check the destination and explicitly confirm replacement.'
            );
          if (
            !q('overwrite').checked &&
            ['accountReference', 'taxYear'].some(
              key =>
                q(i + '-' + key).value &&
                history.record[key] &&
                q(i + '-' + key).value !== history.record[key]
            )
          )
            throw new Error(
              'The saved account or tax year differs. Confirm replacement before copying any bill facts.'
            );
          updates[i + '-councilId'] = history.councilId;
          updates[i + '-accountReference'] = history.record.accountReference;
          updates[i + '-taxYear'] = history.record.taxYear;
          updates[i + '-sourceLabel'] =
            `${entry.kind} bill issued ${entry.issueDate}${entry.reference ? ' · ' + entry.reference : ''}`;
        }
        for (const [key, value] of Object.entries(updates))
          if (
            typeof value === 'string' &&
            value &&
            (!q(key).value ||
              q('overwrite').checked ||
              key.endsWith('-councilId'))
          )
            q(key).value = value;
        for (const i of [0, 1]) q(i + '-reviewed').checked = false;
        q('reviewed').checked = false;
        q('source-reviewed').checked = false;
        c.error.textContent =
          'Known source facts copied for review. Printed billed periods were not inferred. Your query is unchanged.';
      })
    );
    q('generate').addEventListener('click', () =>
      perform(async () => {
        if (q('draft').value && !q('replace').checked)
          throw new Error(
            'Confirm replacement first; your existing query is kept.'
          );
        const value = read();
        value.reviewed = false;
        const draft = overlapBillsQuery(value, c.councilId),
          result = compareOverlapBills(value);
        q('draft').value = draft;
        q('reviewed').checked = false;
        q('replace').checked = false;
        q('result').innerHTML =
          `<p>${escape(
            result.state === 'overlap'
              ? `${result.days} overlapping days: ${result.from} to ${result.to}, inclusive.`
              : result.state === 'no-overlap'
                ? 'No overlap between these recorded periods.'
                : 'Overlap cannot be confirmed from these facts.'
          )}</p>` +
          result.warnings
            .map(text => `<p class="notice">${escape(text)}</p>`)
            .join('') +
          result.timeline
            .map(
              event => `<p>${escape(event.date)} · ${escape(event.label)}</p>`
            )
            .join('');
        c.error.textContent =
          'Query prepared, not sent. Review the wording before copying or saving.';
      })
    );
    q('form').addEventListener('submit', event => {
      event.preventDefault();
      return perform(async () => {
        const value = read(),
          before = signature(),
          consent = q('storage').checked;
        if (!isOverlapBills(value, c.councilId))
          throw new Error(
            'Check the dates, tax years, council and review confirmations.'
          );
        const saved = await onSave(overlapBillsCase(value, c.item), {
          originalCase: structuredClone(c.item),
          councilId: c.councilId,
          identityScope: c.scope,
          sessionEpoch: c.epoch,
          storageConsent: consent,
          expectedStorageConsent: c.consent
        });
        if (!current(c)) return;
        if (!saved)
          throw new Error('Preparation was not saved. Your edits remain here.');
        c.item = structuredClone(saved);
        c.consent = hasStorageConsent();
        q('storage').checked = c.consent;
        q('storage').disabled = c.consent;
        c.error.textContent =
          signature() === before
            ? 'Preparation saved. Nothing was sent; case status and deadlines are unchanged.'
            : 'The earlier preparation was saved. Newer edits are still here and need saving.';
      });
    });
    q('copy').addEventListener('click', () =>
      perform(async () => {
        const value = read();
        if (!isOverlapBills(value, c.councilId) || !value.reviewed)
          throw new Error('Review the current facts and query before copying.');
        await navigator.clipboard.writeText(value.draft);
        if (guard(c))
          c.error.textContent =
            q('draft').value === value.draft && q('reviewed').checked
              ? 'Reviewed query copied, not sent.'
              : 'The earlier reviewed query was copied. Review your newer edits before copying again.';
      })
    );
    return true;
  }
  return {open, clear};
}
