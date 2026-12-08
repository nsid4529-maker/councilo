import {formDraftBaseSignature, isValidFormDraft} from './form-drafts.js';
import {escapeHTML as escape} from './model.js';

// Separate raw typing from reviewed moving plans and case facts.
export function initFormDrafts({
  getDraft,
  getIdentityScope,
  hasStorageConsent,
  onSave,
  onDelete,
  delay = 700
}) {
  const bindings = new Set();
  function bind({
    kind,
    councilId,
    recordId = '',
    baseRecord = null,
    host,
    read,
    restore,
    isCurrent = () => true,
    acceptedDraft = null
  }) {
    const scope = getIdentityScope(),
      base = baseRecord ? structuredClone(baseRecord) : null;
    let detached = false,
      timer = null,
      pending = null,
      dirty = false,
      confirmed = null,
      attempted = null,
      blocked = false,
      signature = null,
      lastFields = null,
      ready;
    const current = () =>
      !detached &&
      host.isConnected !== false &&
      isCurrent() &&
      getIdentityScope() === scope;
    host.innerHTML = `<p data-form-draft-status role="status" aria-live="polite"></p><p class="form-hint">${kind === 'moving' ? 'Draft recovery keeps moving\
 answers only. Reports, acknowledgements and follow-ups below still need their own Save; review and permission choices are not restored.' : 'Draft recovery\
 keeps your facts and message text. Choose case status, review and permission settings again; they are not restored.'}</p><button type="button" class="button\
 ghost" data-form-draft-save>Save unfinished typing now</button><div data-form-draft-recovery></div>`;
    const status = host.querySelector('[data-form-draft-status]'),
      recovery = host.querySelector('[data-form-draft-recovery]');
    const say = text => {
      if (current()) status.textContent = text;
    };
    const metadata = () => ({
      kind,
      councilId,
      expectedDraft: confirmed ? structuredClone(confirmed) : null
    });
    function cancelTimer() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    }
    function changed() {
      if (!current()) return;
      dirty = true;
      cancelTimer();
      if (!hasStorageConsent()) {
        say(
          'Typing is only in this tab. Refreshing or closing loses it. Enable secure saving before relying on draft recovery.'
        );
        return;
      }
      say(
        blocked
          ? 'Your typing is not saved: review or discard the unfinished draft already stored here.'
          : 'Unsaved typing…'
      );
      timer = setTimeout(() => {
        timer = null;
        void flush();
      }, delay);
    }
    async function flush() {
      cancelTimer();
      await ready;
      if (!current()) return false;
      if (pending) {
        const result = await pending;
        if (!result || !current()) return false;
        return dirty ? flush() : true;
      }
      if (!hasStorageConsent()) return true;
      const stored = getDraft({kind, councilId});
      if (attempted && JSON.stringify(stored) === JSON.stringify(attempted)) {
        confirmed = structuredClone(stored);
        lastFields = JSON.stringify(stored.fields);
        attempted = null;
        dirty = JSON.stringify(read()) !== lastFields;
      } else if (JSON.stringify(stored || null) !== JSON.stringify(confirmed)) {
        confirmed = stored ? structuredClone(stored) : null;
        blocked = true;
        if (confirmed && isValidFormDraft(confirmed)) offer();
        else if (!confirmed) offerRestart();
        say(
          'The saved unfinished form changed elsewhere. Keep this typing, and review the saved copy before replacing it.'
        );
        return false;
      }
      if (!scope || blocked) {
        say(
          'Typing is not saved. Review the stored draft or reopen your signed-in workspace.'
        );
        return false;
      }
      if (!dirty) return true;
      const fields = structuredClone(read()),
        serialized = JSON.stringify(fields);
      if (serialized === lastFields) {
        dirty = false;
        say(
          'Unfinished typing saved securely. It has not been reviewed or sent.'
        );
        return true;
      }
      const candidate = {
        version: 1,
        kind,
        councilId,
        recordId,
        baseSignature: signature,
        updatedAt: new Date().toISOString(),
        fields
      };
      if (!isValidFormDraft(candidate)) {
        say(
          'This unfinished text could not be saved. Check field lengths; keep this tab open.'
        );
        return false;
      }
      attempted = structuredClone(candidate);
      dirty = false;
      say('Saving unfinished typing…');
      pending = (async () => {
        try {
          const saved = await onSave(candidate, {
            identityScope: scope,
            councilId,
            expectedDraft: confirmed ? structuredClone(confirmed) : null,
            expectedRecord: base ? structuredClone(base) : null,
            storageConsent: true
          });
          if (!current()) return false;
          if (!saved || JSON.stringify(saved) !== JSON.stringify(candidate)) {
            dirty = true;
            say(
              'Typing not confirmed saved. Keep this tab open and reconnect before refreshing.'
            );
            return false;
          }
          confirmed = structuredClone(saved);
          attempted = null;
          lastFields = serialized;
          dirty = JSON.stringify(read()) !== serialized;
          say(
            dirty
              ? 'More typing is waiting to save…'
              : 'Unfinished typing saved securely. It has not been reviewed or sent.'
          );
          return true;
        } catch {
          if (current()) {
            dirty = true;
            say(
              'Typing not saved. Keep this tab open and reconnect before refreshing.'
            );
          }
          return false;
        } finally {
          pending = null;
        }
      })();
      const ok = await pending;
      if (ok && current() && dirty) return flush();
      return ok;
    }
    async function discard() {
      await ready;
      if (!current() || pending || !confirmed) return false;
      const expected = structuredClone(confirmed);
      say('Discarding the saved unfinished draft…');
      try {
        const deleted = await onDelete(expected, {
          identityScope: scope,
          councilId,
          expectedDraft: expected
        });
        if (!current()) return false;
        if (!deleted) throw new Error('Not confirmed');
        confirmed = null;
        blocked = false;
        lastFields = null;
        recovery.replaceChildren();
        say(
          'Saved draft discarded. Text currently in this form has not been cleared.'
        );
        if (dirty) changed();
        return true;
      } catch {
        say(
          'The draft was not confirmed discarded. Your form and saved-draft choices remain here.'
        );
        return false;
      }
    }
    function offerRestart() {
      recovery.innerHTML =
        '<div class="notice"><p>The saved draft was removed in another session. Your current typing is still here.</p><button type="button" class="button\
 secondary" data-form-draft-restart>Save my current typing as a new draft</button></div>';
      recovery
        .querySelector('[data-form-draft-restart]')
        .addEventListener('click', () => {
          if (!current() || pending) return;
          const latest = getDraft({kind, councilId});
          if (latest) {
            confirmed = structuredClone(latest);
            offer();
            say('Another unfinished form is now saved here. Review it first.');
            return;
          }
          blocked = false;
          attempted = null;
          lastFields = null;
          dirty = true;
          recovery.replaceChildren();
          void flush();
        });
    }
    function offer() {
      if (!current() || !confirmed) return;
      const match =
        confirmed.recordId === recordId &&
        confirmed.baseSignature === signature;
      blocked = true;
      recovery.innerHTML = `<div class="notice"><strong>${match ? 'Unfinished typing is saved for this form.' : 'An unfinished form is saved, but its original\
 case or moving plan differs from this one.'}</strong><p>${match ? 'Restore it before continuing, or discard it to start with the answers currently shown.\
 Restoring does not mark anything reviewed or submitted.' : 'It will not overwrite these saved facts. Copy any text you still need, then discard the old draft\
 before saving new typing here.'}</p>${match ? '<label class="checkbox-field"><input type="checkbox" data-form-draft-replace> If I have typed since opening\
 this form, replace that unsaved typing with the stored draft.</label><button type="button" class="button secondary" data-form-draft-restore>Restore unfinished\
 typing</button>' : ''}<button type="button" class="button secondary" data-form-draft-discard>Discard saved unfinished draft</button><details><summary>View\
 saved text for manual recovery</summary><pre style="white-space:pre-wrap">${escape(JSON.stringify(confirmed.fields, null, 2))}</pre></details></div>`;
      recovery
        .querySelector('[data-form-draft-restore]')
        ?.addEventListener('click', () => {
          if (!current() || pending) return;
          if (
            dirty &&
            !recovery.querySelector('[data-form-draft-replace]')?.checked
          ) {
            say(
              'You have new typing on screen. Confirm replacement before restoring the stored draft.'
            );
            return;
          }
          const original = structuredClone(confirmed);
          if (!restore(structuredClone(original.fields))) return;
          if (!current()) return;
          blocked = false;
          lastFields = JSON.stringify(original.fields);
          dirty = JSON.stringify(read()) !== lastFields;
          recovery.replaceChildren();
          say(
            'Unfinished typing restored. Review it before using or sending it.'
          );
          if (dirty) changed();
        });
      recovery
        .querySelector('[data-form-draft-discard]')
        ?.addEventListener('click', () => {
          void discard();
        });
    }
    ready = (async () => {
      try {
        signature = await formDraftBaseSignature(base);
        if (!current()) return;
        const value = getDraft({kind, councilId});
        if (value) {
          if (
            !isValidFormDraft(value) ||
            value.kind !== kind ||
            value.councilId !== councilId
          ) {
            blocked = true;
            say(
              'The stored draft could not be verified. Keep this tab open and reopen your workspace.'
            );
            return;
          }
          confirmed = structuredClone(value);
          if (
            acceptedDraft &&
            JSON.stringify(acceptedDraft) === JSON.stringify(value) &&
            value.recordId === recordId &&
            value.baseSignature === signature
          ) {
            lastFields = JSON.stringify(value.fields);
            dirty = JSON.stringify(read()) !== lastFields;
            if (dirty) changed();
            else
              say(
                'Unfinished typing saved securely. It has not been reviewed or sent.'
              );
          } else {
            offer();
            say(
              'Choose whether to restore or discard the saved unfinished draft.'
            );
          }
        } else if (dirty) {
          changed();
        } else
          say(
            hasStorageConsent()
              ? 'Unfinished typing will save securely as you type. It is separate from reviewed facts.'
              : 'Typing is only in this tab. Refreshing or closing loses it unless secure saving is enabled.'
          );
      } catch {
        blocked = true;
        say('Draft recovery could not start. Keep this tab open.');
      }
    })();
    const beforeUnload = event => {
      if (current() && (dirty || pending)) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    globalThis.addEventListener?.('beforeunload', beforeUnload);
    host
      .querySelector('[data-form-draft-save]')
      ?.addEventListener('click', () => {
        void flush();
      });
    function detach() {
      detached = true;
      cancelTimer();
      globalThis.removeEventListener?.('beforeunload', beforeUnload);
      bindings.delete(api);
    }
    const api = {
      changed,
      flush,
      discard,
      detach,
      metadata,
      ready,
      acceptedDraft: () =>
        !blocked && confirmed ? structuredClone(confirmed) : null,
      flushIfChanged: async () => {
        await ready;
        return !current() || (!dirty && !pending) ? true : flush();
      }
    };
    bindings.add(api);
    return api;
  }
  function clear() {
    for (const binding of [...bindings]) binding.detach();
  }
  async function flushCurrent() {
    for (const binding of [...bindings])
      if (!(await binding.flushIfChanged())) return false;
    return true;
  }
  return {bind, clear, flushCurrent};
}
