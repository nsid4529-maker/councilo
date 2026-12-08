import {escapeHTML as escape, today} from './model.js';
import {
  CALL_AUDIO_MAX_BYTES,
  CALL_AUDIO_FORMATS,
  CALL_TRANSCRIPT_MAX,
  CALL_SUMMARY_MAX,
  validateCallAudio,
  callAudioBase64,
  validCallSuggestions,
  reviewedCallCase
} from './call-import.js';
export function initCallImport({
  modal,
  council,
  getIdentityScope,
  getSessionEpoch = () => 0,
  hasStorageConsent = () => false,
  onSave,
  toast,
  fetchImpl = globalThis.fetch
}) {
  let active = null;
  const current = c =>
    active === c &&
    c.panel.isConnected &&
    c.scope === getIdentityScope() &&
    c.sessionEpoch === getSessionEpoch() &&
    c.councilId === council().id;
  function release(c) {
    c.abort?.abort();
    c.epoch++;
    if (c.audioURL) URL.revokeObjectURL(c.audioURL);
    c.audioURL = null;
    c.audio = null;
  }
  function clear() {
    if (!active) return;
    const c = active;
    active = null;
    release(c);
    c.panel?.replaceChildren();
  }
  document.querySelector('#dialog')?.addEventListener('close', () => {
    if (!document.querySelector('#dialog')?.open) clear();
  });
  function open(existing) {
    clear();
    if (
      !existing ||
      typeof existing.id !== 'string' ||
      !existing.id ||
      !Array.isArray(existing.logs) ||
      !['newham', 'southwark'].includes(council().id)
    ) {
      toast?.('Open an existing case before recording a call note.');
      return false;
    }
    const c = {
      scope: getIdentityScope(),
      sessionEpoch: getSessionEpoch(),
      councilId: council().id,
      originalCase: structuredClone(existing),
      epoch: 0,
      audio: null,
      audioURL: null,
      abort: null,
      busy: false,
      transcribed: false,
      entryId: null
    };
    active = c;
    modal(
      'Review a council call recording',
      '<div id="call-import-panel"></div>'
    );
    c.panel = document.querySelector('#call-import-panel');
    render(c);
    return true;
  }
  function render(c) {
    if (!current(c)) return;
    release(c);
    c.transcribed = false;
    c.entryId = null;
    c.panel.innerHTML = `<p>${escape(council().name)} · ${escape(c.originalCase.title || 'Selected case')}</p><p>Choose a recording you already have. Councilo\
 never starts a microphone or records a call. Only your reviewed summary is saved to this case; the recording and full transcript stay temporary and are lost\
 when this window closes.</p>
   <p class="notice warning">Listen to the excerpt first. Upload only council-tax administration you are entitled to use. Remove passwords, PINs, bank/card\
 details, and health or benefit evidence before choosing a file. Councilo does not provide audio redaction: trim or redact the original with a trusted editor,\
 or enter a short note below without uploading audio.</p>
   <label class="field">Audio excerpt, up to 6 MiB (WAV, MP3, M4A or WebM)<input type="file" id="call-file"\
 accept="audio/wav,audio/mpeg,audio/mp4,audio/webm,.wav,.mp3,.m4a,.webm"></label><label class="checkbox-field"><input type="checkbox" id="call-replace-file">\
Replace the current clip and discard its temporary transcript, summary and pending suggestions.</label><div id="call-player"></div>
   <label class="checkbox-field"><input type="checkbox" id="call-content">I listened to this administrative excerpt, can use it, and removed credentials,\
 payment details and health/benefit evidence.</label><label class="checkbox-field"><input type="checkbox" id="call-share">For this excerpt only, send the audio\
 and its transcript to OpenAI for transcription and a proposed summary. This does not save them to my Councilo account.</label><button class="button secondary"\
 type="button" id="call-transcribe">Transcribe and suggest a summary</button><p id="call-import-status" role="status"></p><div id="call-proposals"></div>
   <form id="call-note-form" class="form-grid"><details class="full-width"><summary>Transcript to compare with the recording — temporary, not saved</summary>\
<label class="field">Check unclear words and speaker attribution yourself<textarea name="transcript" rows="8" maxlength="${escape(CALL_TRANSCRIPT_MAX)}">\
</textarea></label></details>
   <label class="field full-width">Summary to save — editable; you may also type a telephone note without importing audio<textarea name="summary"\
 maxlength="${escape(CALL_SUMMARY_MAX)}" rows="8" required></textarea></label><label class="field">Actual call date<input name="date" type="date"\
 max="${today()}" required></label><label class="field">Reference actually given, if any<input name="reference" maxlength="80"></label>
   <label class="field full-width">My next action, chosen by me<textarea name="nextAction" maxlength="500">\
${escape(c.originalCase.correspondence?.nextAction || '')}</textarea></label><label class="field">My next check date, if wanted<input name="checkDate"\
 type="date" value="${escape(c.originalCase.correspondence?.checkDate || '')}"></label><p id="call-date-warning" class="form-hint full-width"></p>
   ${c.originalCase.deadline || c.originalCase.hearingDate ? `<p class="notice danger full-width">Existing notice deadline:\
 ${escape(c.originalCase.deadline || 'Not recorded')}. Hearing: ${escape(c.originalCase.hearingDate || 'Not recorded')}. A call or acknowledgement does not\
 pause either.</p>` : ''}
   ${c.originalCase.status === 'Done' ? '<label class="checkbox-field full-width"><input name="reopen" type="checkbox">Reopen this case for my follow-up. A\
 completed case does not receive follow-up reminders.</label>' : ''}
   <label class="checkbox-field full-width"><input name="reviewed" type="checkbox">I checked the summary against what was actually said, corrected uncertain\
 details and checked the call date. A request or acknowledgement does not prove a hold, payment or resolution.</label><label class="checkbox-field full-width">\
<input name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked disabled' : ''}>${hasStorageConsent() ? 'Save this summary using my existing\
 encrypted workspace consent.' : 'Save this summary in my encrypted workspace (optional); otherwise keep it only in this tab.'}</label><p class="form-hint\
 full-width">Unfinished audio, transcript and summary are not autosaved. Keep your original recording yourself. You can correct a saved note later in the\
 case’s correspondence history; the original stays visible.</p><div id="call-note-error" role="alert" class="full-width"></div><button class="button primary"\
 type="submit">Save my reviewed call note</button></form>`;
    const q = selector => c.panel.querySelector(selector),
      form = q('#call-note-form'),
      f = form.elements,
      status = q('#call-import-status'),
      error = q('#call-note-error');
    const say = message => {
      if (current(c)) status.textContent = message;
    };
    const warning = () => {
      q('#call-date-warning').textContent =
        f.checkDate.value &&
        c.originalCase.deadline &&
        f.checkDate.value > c.originalCase.deadline
          ? 'Your personal check date is after the existing notice deadline. The notice deadline remains unchanged.'
          : 'This is your personal check date, not a council promise or legal deadline. Device reminders need separate setup.';
    };
    warning();
    form.addEventListener('input', event => {
      if (!['reviewed', 'storageConsent', 'reopen'].includes(event.target.name))
        f.reviewed.checked = false;
      warning();
    });
    form.addEventListener('change', event => {
      if (!['reviewed', 'storageConsent', 'reopen'].includes(event.target.name))
        f.reviewed.checked = false;
      warning();
    });
    const revoke = () => {
      if (!q('#call-share').checked || !q('#call-content').checked) {
        c.abort?.abort();
        c.epoch++;
        c.busy = false;
        say(
          'Audio processing stopped for this window. An already transmitted request may still have reached OpenAI; no result will be applied or saved.'
        );
      }
    };
    q('#call-share').addEventListener('change', revoke);
    q('#call-content').addEventListener('change', revoke);
    q('#call-file').addEventListener('change', async () => {
      if (!current(c) || c.saving) return;
      const file = q('#call-file').files?.[0];
      if (!file) return;
      if (
        (c.audio || f.summary.value || f.transcript.value) &&
        !q('#call-replace-file').checked
      ) {
        q('#call-file').value = '';
        say(
          'Your current recording or text is retained. Confirm replacement before choosing another file.'
        );
        return;
      }
      const token = ++c.epoch,
        beforeText = JSON.stringify([f.summary.value, f.transcript.value]);
      c.abort?.abort();
      c.busy = false;
      try {
        const format = file.name?.split('.').at(-1)?.toLowerCase();
        if (
          !Object.hasOwn(CALL_AUDIO_FORMATS, format) ||
          file.size > CALL_AUDIO_MAX_BYTES
        )
          throw new Error('Choose a supported audio-only excerpt up to 6 MiB.');
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!current(c) || token !== c.epoch) return;
        if (
          JSON.stringify([f.summary.value, f.transcript.value]) !== beforeText
        )
          throw new Error(
            'Your text changed while the file loaded. It was kept; choose the file again to review replacement.'
          );
        validateCallAudio(bytes, format);
        if (c.audioURL) URL.revokeObjectURL(c.audioURL);
        c.audio = {format, base64: callAudioBase64(bytes)};
        c.audioURL = URL.createObjectURL(file);
        q('#call-player').innerHTML =
          `<audio controls preload="metadata" src="${escape(c.audioURL)}"></audio>`;
        f.summary.value = '';
        f.transcript.value = '';
        f.reviewed.checked = false;
        c.transcribed = false;
        q('#call-proposals').replaceChildren();
        q('#call-share').checked = false;
        q('#call-content').checked = false;
        q('#call-replace-file').checked = false;
        say(
          'Excerpt loaded locally. Listen and confirm before anything is transmitted.'
        );
      } catch (failure) {
        say(failure.message);
        q('#call-file').value = '';
      }
    });
    function showProposals(result) {
      const host = q('#call-proposals');
      host.innerHTML = `<section class="notice"><h3>Proposed call summary — not saved</h3><pre style="white-space:pre-wrap">${escape(result.summary)}</pre>\
${result.uncertainties.length ? `<p>Check these unclear points:</p><ul>${result.uncertainties.map(item => `<li>${escape(item)}</li>`).join('')}</ul>` : '<p>No\
 uncertainty was flagged by the model. This does not prove the transcript or summary is accurate.</p>'}<label class="checkbox-field"><input type="checkbox"\
 id="call-replace-text">Replace my existing temporary transcript and summary with this proposal.</label><button type="button" class="button secondary"\
 id="call-apply-proposal">Use this proposal for review</button></section>`;
      q('#call-apply-proposal').addEventListener('click', () => {
        if (!current(c) || c.busy || c.saving) return;
        if (
          (f.summary.value || f.transcript.value) &&
          !q('#call-replace-text').checked
        ) {
          say(
            'Your edited text was kept. Confirm replacement or keep editing your own note.'
          );
          return;
        }
        f.transcript.value = result.transcript;
        f.summary.value = result.summary;
        f.reviewed.checked = false;
        c.transcribed = true;
        host.replaceChildren();
        say(
          'Proposal copied for review. Listen again, correct it and enter the actual call date before saving.'
        );
      });
    }
    q('#call-transcribe').addEventListener('click', async () => {
      if (!current(c) || c.busy || c.saving) return;
      if (
        !c.audio ||
        !q('#call-share').checked ||
        !q('#call-content').checked
      ) {
        say(
          'Choose and listen to an excerpt, then confirm both content review and audio sharing.'
        );
        return;
      }
      if (!/^[a-f0-9]{64}$/.test(c.scope || '')) {
        say(
          'Sign in to Councilo before sending audio. You can still type a note manually.'
        );
        return;
      }
      const token = ++c.epoch;
      c.busy = true;
      c.abort = new AbortController();
      say(
        'Transcribing and preparing a proposal. Your existing text will not be replaced.'
      );
      try {
        const response = await fetchImpl('/api/calls/suggest', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: {'Content-Type': 'application/json'},
          signal: c.abort.signal,
          body: JSON.stringify({
            identityScope: c.scope,
            council: c.councilId,
            caseId: c.originalCase.id,
            audio: c.audio,
            audioConsent: true,
            contentReviewed: true
          })
        });
        const result = await response.json();
        if (
          !current(c) ||
          token !== c.epoch ||
          !q('#call-share').checked ||
          !q('#call-content').checked
        )
          return;
        if (!response.ok)
          throw new Error(
            result.error ||
              'Call import is unavailable. Keep your text and try a shorter excerpt, or write a note manually.'
          );
        if (
          !validCallSuggestions(result) ||
          result.identityScope !== c.scope ||
          result.council !== c.councilId ||
          result.caseId !== c.originalCase.id
        )
          throw new Error(
            'This result could not be matched to the current case. Nothing was copied.'
          );
        showProposals(result);
        say(
          'Proposal ready. Check the recording and choose whether to use it. No facts or dates were saved.'
        );
      } catch (failure) {
        if (current(c) && token === c.epoch)
          say(
            failure.name === 'AbortError'
              ? 'Processing stopped. Your current text remains.'
              : failure.message
          );
      } finally {
        if (current(c) && token === c.epoch) c.busy = false;
      }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current(c) || c.busy || c.saving) return;
      error.textContent = '';
      try {
        const input = {
            id: c.entryId || crypto.randomUUID(),
            date: f.date.value,
            reference: f.reference.value.trim(),
            summary: f.summary.value,
            nextAction: f.nextAction.value,
            checkDate: f.checkDate.value,
            reviewed: f.reviewed.checked,
            source: c.transcribed ? 'recording' : 'manual'
          },
          reopen = !!f.reopen?.checked,
          next = reviewedCallCase(c.originalCase, input, {
            now: today(),
            reopen
          }),
          metadata = {
            originalCase: structuredClone(c.originalCase),
            councilId: c.councilId,
            identityScope: c.scope,
            storageConsent: hasStorageConsent() || f.storageConsent.checked,
            reopen
          };
        c.entryId = input.id;
        c.saving = true;
        form
          .querySelectorAll('input,textarea,button')
          .forEach(node => (node.disabled = true));
        const saved = await onSave(next, metadata);
        if (!current(c)) return;
        if (!saved)
          throw new Error(
            'Saving was not confirmed. Your transcript, summary and original case remain here for retry.'
          );
        c.originalCase = structuredClone(next);
        render(c);
        toast?.(
          metadata.storageConsent
            ? 'Reviewed call note saved securely. No council action or recovery hold was inferred.'
            : 'Call note kept in this tab only. Reloading loses tab-only records.'
        );
      } catch (failure) {
        if (current(c)) error.textContent = failure.message;
      } finally {
        c.saving = false;
        if (current(c))
          form
            .querySelectorAll('input,textarea,button')
            .forEach(
              node =>
                (node.disabled =
                  node.name === 'storageConsent' && hasStorageConsent())
            );
      }
    });
  }
  return {open, clear};
}
