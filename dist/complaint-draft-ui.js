import {escapeHTML as escape} from './model.js';
import {prepareServiceComplaint} from './complaint-draft.js';

export function initComplaintDraft({
  modal,
  council,
  getIdentityScope,
  getSessionEpoch = () => 0,
  getCurrentCase,
  toast
}) {
  let active = null;
  function clear() {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  }
  const sameContext = c =>
    active === c &&
    c.panel?.isConnected &&
    c.scope === getIdentityScope() &&
    c.epoch === getSessionEpoch() &&
    c.councilId === council().id;
  function guard(c) {
    if (!sameContext(c)) {
      if (active === c) clear();
      return false;
    }
    if (JSON.stringify(getCurrentCase(c.item.id)) !== c.signature) {
      c.error.textContent =
        'This case has changed. Keep any wording you need, then reopen it to prepare a draft from its current records.';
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
      toast('Open the current saved case before preparing a complaint.');
      return false;
    }
    const c = {
      item: structuredClone(item),
      signature: JSON.stringify(item),
      scope: getIdentityScope(),
      epoch: getSessionEpoch(),
      councilId: council().id,
      busy: false,
      prepared: null
    };
    active = c;
    modal(
      'Prepare a service complaint',
      '<div id="complaint-draft-panel"></div>'
    );
    c.panel = document.querySelector('#complaint-draft-panel');
    if (!c.panel) {
      active = null;
      return false;
    }
    const requests =
      item.correspondence?.complaint?.track === 'service'
        ? item.correspondence.complaint.events.filter(
            event => event.kind === 'sent' && event.stage === 'stage-1'
          )
        : [];
    c.panel.innerHTML = `<p>${escape(council().name)} · ${escape(item.title)}</p><p class="notice">Temporary wording only. Nothing here is saved or sent. Copy\
 any wording you want to keep before closing. After sending it yourself, record what actually happened in this case’s correspondence.</p>
      <p>A service complaint does not replace a bill, liability or Council Tax Reduction appeal, change a notice/hearing date, or pause recovery.</p>
      ${item.deadline || item.hearingDate ? `<p class="notice danger">Existing notice/hearing dates stay unchanged: ${escape(item.deadline || '')}\
 ${escape(item.hearingDate || '')}.</p>` : ''}
      <form id="complaint-form" class="form-grid">
      <label class="field">Complaint stage<select id="complaint-stage"><option value="stage-1">First service complaint</option><option value="stage-2">Request\
 a stage-two review</option></select></label>
      <label class="field">Earlier stage-one complaint (for a review request)<select id="complaint-earlier" disabled><option value="">\
${requests.length === 1 ? 'Use the one recorded request' : 'Choose a recorded request'}</option>${requests.map(event => `<option value="${escape(event.id)}">\
${escape(event.date)} · ${escape(event.reference || 'No reference recorded')} · ${escape(event.note.slice(0, 80))}</option>`).join('')}</select></label>
      <label class="field full-width">Service problem or unresolved points<textarea id="complaint-reason" maxlength="1000" rows="4"></textarea><span>Needed for\
 a first complaint unless your case already records the problem. Review reasons are optional; check the council guidance shown with your draft.</span></label>
      <label class="field full-width">What you would like the council to do (optional)<textarea id="complaint-outcome" maxlength="500" rows="3"></textarea>\
</label>
      <label class="checkbox-field full-width"><input type="checkbox" id="complaint-replace">Replace the temporary wording below when I prepare again.</label>
      <button type="submit" class="button" id="complaint-generate">Prepare wording</button>
      <div id="complaint-context" class="full-width"></div>
      <label class="field full-width">Editable temporary draft<textarea id="complaint-text" maxlength="8000" rows="14"></textarea></label>
      <label class="checkbox-field full-width"><input type="checkbox" id="complaint-reviewed">I checked this wording against my records and understand it has\
 not been sent.</label>
      <button type="button" class="button secondary" id="complaint-copy">Copy reviewed wording</button>
      <p id="complaint-error" role="status" class="full-width"></p></form>`;
    const q = id => c.panel.querySelector('#complaint-' + id),
      f = q('form');
    c.error = q('error');
    const inputs = () =>
      JSON.stringify({
        stage: q('stage').value,
        earlierRequestId: q('earlier').value,
        reason: q('reason').value,
        outcome: q('outcome').value
      });
    f.addEventListener('input', event => {
      if (event.target !== q('reviewed')) q('reviewed').checked = false;
    });
    q('stage').addEventListener('change', () => {
      q('earlier').disabled = q('stage').value !== 'stage-2';
      q('reviewed').checked = false;
    });
    f.addEventListener('submit', event => {
      event.preventDefault();
      if (!guard(c) || c.busy) return;
      try {
        if (q('text').value && !q('replace').checked)
          throw new Error(
            'Your temporary wording is kept. Confirm replacement before preparing it again.'
          );
        const result = prepareServiceComplaint(c.item, c.councilId, {
          stage: q('stage').value,
          earlierRequestId:
            q('stage').value === 'stage-2' ? q('earlier').value : '',
          reason: q('reason').value,
          outcome: q('outcome').value
        });
        q('text').value = result.draft;
        q('reviewed').checked = false;
        q('replace').checked = false;
        c.prepared = inputs();
        q('context').innerHTML =
          `<p>Official guidance checked ${escape(result.source.checked || 'date not recorded')}. ${result.source.url ? `<a href="${escape(result.source.url)}"\
 target="_blank" rel="noopener noreferrer">${escape(result.source.label)}</a>` : 'Council link unavailable; use a verified council letter or the council\
 website to find its complaint route.'}</p>${result.warnings.map(warning => `<p class="notice">${escape(warning)}</p>`).join('')}<details><summary>Full\
 recorded timeline (${escape(result.timeline.length)} entries)</summary><p>Original notes and corrections are retained. These are resident records, not proof\
 of sending.</p>${result.timeline.map(entry => `<article><p><strong>${escape(entry.date)} · ${escape(entry.label)}</strong>${entry.reference ? ` ·\
 ${escape(entry.reference)}` : ''}</p><pre>${escape(entry.text)}</pre>${entry.promisedDate ? `<p>Recorded response date: ${escape(entry.promisedDate)}</p>\
` : ''}</article>`).join('')}</details>`;
        c.error.textContent =
          'Draft prepared for your review. It is temporary and has not changed this case.';
      } catch (error) {
        c.error.textContent = error.message;
      }
    });
    q('copy').addEventListener('click', async () => {
      if (!guard(c) || c.busy) return;
      try {
        if (!c.prepared || c.prepared !== inputs())
          throw new Error(
            'Prepare the wording from your current choices before copying.'
          );
        const text = q('text').value;
        if (!text.trim() || text.length > 8000 || !q('reviewed').checked)
          throw new Error(
            'Check the temporary wording and confirm your review before copying.'
          );
        c.busy = true;
        q('copy').disabled = true;
        await navigator.clipboard.writeText(text);
        if (!guard(c)) return;
        c.error.textContent =
          q('text').value === text &&
          q('reviewed').checked &&
          c.prepared === inputs()
            ? 'Reviewed wording copied. It has not been sent or saved to the case.'
            : 'The earlier reviewed wording was copied. Your newer edits are not on the clipboard; review them before copying again.';
      } catch (error) {
        if (guard(c))
          c.error.textContent =
            'Could not copy automatically. Your wording is still here; select and copy it manually after reviewing it.' +
            (error?.message?.startsWith('Prepare ') ||
            error?.message?.startsWith('Check ')
              ? ' ' + error.message
              : '');
      } finally {
        if (sameContext(c)) {
          c.busy = false;
          q('copy').disabled = false;
        }
      }
    });
    return true;
  }
  return {open, clear};
}
