import {escapeHTML as escape} from './model.js';
import {
  isOmbudsmanPreparation,
  isOmbudsmanCheckDate,
  ombudsmanTiming,
  ombudsmanToday,
} from './ombudsman-preparation.js';

export function initOmbudsmanPreparation({
  modal,
  council,
  getIdentityScope,
  getSessionEpoch,
  getCurrentCase,
  hasStorageConsent,
  onSave,
}) {
  let active = null;
  const current = (c) =>
    active === c &&
    c.panel?.isConnected &&
    c.scope === getIdentityScope() &&
    c.epoch === getSessionEpoch() &&
    c.councilId === council().id;
  function clear() {
    const old = active;
    active = null;
    old?.panel?.replaceChildren();
  }
  function open(item) {
    clear();
    if (
      !item ||
      !['newham', 'southwark'].includes(council().id) ||
      JSON.stringify(item) !== JSON.stringify(getCurrentCase(item.id))
    )
      return false;
    const c = {
      item: structuredClone(item),
      signature: JSON.stringify(item),
      scope: getIdentityScope(),
      epoch: getSessionEpoch(),
      councilId: council().id,
      busy: false,
    };
    active = c;
    const reminderCategory = [
      'registration',
      'paperless',
      'post-check',
    ].includes(item.type)
      ? 'post'
      : 'case';
    modal('Check Ombudsman timing', '<div id="ombudsman-panel"></div>');
    c.panel = document.querySelector('#ombudsman-panel');
    if (!c.panel) {
      active = null;
      return false;
    }
    c.panel.innerHTML = `<p>${escape(council().name)} · ${escape(item.title)}</p>
      <p>For a complaint about council service. This does not decide whether the Ombudsman can investigate.</p>
      <form id="ombudsman-form" class="form-grid">
      <label class="field full-width">When did you first know about this service problem?
      <input name="awarenessDate" type="date" value="${escape(item.ombudsmanPreparation?.awarenessDate || '')}" required></label>
      <p>Use the first-awareness date, not the latest reply, moving date or reminder date unless that is when you first knew.</p>
      <div id="ombudsman-guidance" aria-live="polite" class="full-width"></div>
      <label class="checkbox-field full-width"><input name="prepareReminder" type="checkbox">Set or replace this case’s personal check date for\
 Ombudsman follow-up.</label>
      <label class="field full-width">My personal check date (optional)<input name="personalCheckDate" type="date"\
 min="${escape(ombudsmanToday())}" max="2100-12-31"></label>
      <p class="full-width">${item.checkDate ? `Existing personal check date: ${escape(item.checkDate)}. ` : ''}Choose a date to act promptly; do\
 not wait for the 12-month marker or a final council reply if time is running short. This does not change notice, hearing or appeal dates. A\
 completed case must be reopened before setting a follow-up date.</p>
      <p class="full-width">Saving a personal check date does not enable or prove notification delivery. Enable ${escape(reminderCategory)}\
 reminders separately in reminder settings and test your device. Keep another reminder you can rely on.</p>
      <label class="checkbox-field full-width"><input name="reviewed" type="checkbox" required>I checked this date against my records.</label>
      <label class="checkbox-field full-width"><input name="storageConsent" type="checkbox">
      Save this date encrypted in my signed-in workspace.</label>
      <button type="submit" class="button">Save timing date</button>
      <p id="ombudsman-status" role="status" class="full-width"></p></form>`;
    const form = c.panel.querySelector('#ombudsman-form'),
      output = c.panel.querySelector('#ombudsman-status');
    form.elements.storageConsent.checked = hasStorageConsent();
    const render = () => {
      const timing = ombudsmanTiming(
        c.councilId,
        form.elements.awarenessDate.value,
      );
      const host = c.panel.querySelector('#ombudsman-guidance');
      host.replaceChildren();
      const p = document.createElement('p');
      p.textContent = [
        timing.milestone
          ? `12-month planning marker: ${timing.milestone}.`
          : '',
        timing.message,
        timing.guidance,
      ].join(' ');
      host.append(p);
      if (timing.source?.url === 'https://www.lgo.org.uk/how-to-complain') {
        const a = document.createElement('a');
        a.href = timing.source.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = `${timing.source.label} · checked ${timing.checked}`;
        host.append(a);
      }
    };
    form.addEventListener('input', (event) => {
      if (!current(c)) {
        if (active === c) clear();
        return;
      }
      if (event.target.name === 'awarenessDate') {
        form.elements.reviewed.checked = false;
        render();
      }
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!current(c) || c.busy) return;
      if (JSON.stringify(getCurrentCase(item.id)) !== c.signature) {
        output.textContent = 'This case changed. Reopen it before saving.';
        return;
      }
      const value = {
        version: 1,
        awarenessDate: form.elements.awarenessDate.value,
      };
      if (
        !isOmbudsmanPreparation(value) ||
        value.awarenessDate > ombudsmanToday() ||
        !form.elements.reviewed.checked ||
        !form.elements.storageConsent.checked
      ) {
        output.textContent =
          'Check the date and confirm review and saving. Nothing has been saved.';
        return;
      }
      if (
        form.elements.prepareReminder.checked &&
        (c.item.status === 'Done' ||
          !isOmbudsmanCheckDate(form.elements.personalCheckDate.value))
      ) {
        output.textContent =
          'Choose a personal check date today or later (through 2100) and reopen a completed case first. Nothing has been saved.';
        return;
      }
      c.busy = true;
      const controls = [...form.elements];
      controls.forEach((control) => (control.disabled = true));
      try {
        const saved = await onSave(value, {
          councilId: c.councilId,
          identityScope: c.scope,
          sessionEpoch: c.epoch,
          originalCase: structuredClone(c.item),
          storageConsent: true,
          ...(form.elements.prepareReminder.checked
            ? {personalCheckDate: form.elements.personalCheckDate.value}
            : {}),
        });
        if (!current(c)) return;
        if (!saved)
          throw new Error('Not saved. Reopen the case and try again.');
        c.item = structuredClone(saved);
        c.signature = JSON.stringify(saved);
        output.textContent =
          'Timing date saved. No complaint has been sent; existing notice and appeal dates are unchanged.' +
          (form.elements.prepareReminder.checked
            ? ` Personal check date saved; notification delivery is not confirmed. Open reminder settings to enable and test ${reminderCategory} reminders.`
            : '');
        if (form.elements.prepareReminder.checked) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'button secondary';
          button.dataset.action = 'payment-reminders';
          button.textContent = 'Open reminder settings';
          output.append(button);
        }
      } catch {
        if (current(c))
          output.textContent =
            'Not saved. Your date is still here. Reopen the case if it changed, then try again.';
      } finally {
        if (current(c)) {
          c.busy = false;
          controls.forEach((control) => (control.disabled = false));
        }
      }
    });
    render();
    return true;
  }
  return {open, clear};
}
