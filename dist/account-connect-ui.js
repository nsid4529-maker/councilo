import {escapeHTML as escape} from './model.js';

export function initAccountConnect({
  modal,
  close,
  toast,
  council,
  onSaveDetails
}) {
  const dialog = document.querySelector('#dialog');
  let active = null;
  dialog.addEventListener('close', () => {
    if (document.querySelector('#dialog').open) return;
    active = null;
    document.querySelector('#account-connect-panel')?.remove();
  });

  function open({onContinue} = {}) {
    const selected = council();
    let url;
    try {
      url = new URL(selected.account);
      const hosts = {
        newham: ['espws.necsws.com', 'www.newham.gov.uk'],
        southwark: ['services.southwark.gov.uk', 'www.southwark.gov.uk']
      };
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        !hosts[selected.id]?.includes(url.hostname)
      )
        throw new Error('Invalid council route');
    } catch {
      toast(
        'The council sign-in route is unavailable. Please use the council’s official website.'
      );
      return false;
    }
    const context = {leaving: false};
    active = context;
    modal(
      `Sign in to ${selected.name}`,
      `<div id="account-connect-panel">
      <p>Keep Councilo open while you register, sign in or fill in details on the council website alongside it. You do not need to save any personal details in\
 Councilo first.</p>
      ${selected.id === 'newham' ? '<p>On Newham’s account hub, choose <strong>Manage your account</strong> to register or sign in.</p>' : ''}
      <div class="button-row"><button type="button" class="button primary" id="connect-open-window">Open council window</button><a class="button secondary"\
 href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">Open council sign-in or registration in a new tab</a></div>
      <p class="form-hint" style="margin-top:12px">The council window is requested on the right side of your screen. Your browser may open a tab instead or ask\
 you to allow pop-ups. Arrange the windows side by side if needed; Councilo does not resize this window.</p>
      <p id="connect-window-status" class="form-hint" role="status"></p>
      <p class="form-hint" style="margin-top:16px">Your council password stays on the council’s website. Your browser may keep that council session, depending\
 on the council’s sign-in settings.</p>
      <div class="notice"><strong>Keep your council reading up to date.</strong><p>Once your account is linked, the assistant can copy the balance and\
 instalment dates into a saved reading in Councilo. Opening sign-in alone does not import anything; saved readings do not refresh automatically.</p></div>
      <h3>Saving details is optional</h3>
      <p>Saving contact details or an account reference in Councilo is separate from signing in. Open optional details here while the council\
 window stays open,\
 or continue without saving anything.</p>
      <div class="button-row"><button type="button" class="button secondary" id="connect-save-details">Save details securely</button><button type="button"\
 class="button ghost" id="connect-continue">Continue without saving</button></div>
    </div>`
    );
    const panel = document.querySelector('#account-connect-panel');
    panel
      .querySelector('#connect-open-window')
      .addEventListener('click', event => {
        if (!event.isTrusted || active !== context || context.leaving) return;
        const screen = window.screen;
        const number = (value, fallback) =>
          Number.isFinite(Number(value)) ? Math.round(Number(value)) : fallback;
        const availableWidth = Math.max(
          360,
          Math.min(8192, number(screen?.availWidth, 1280))
        );
        const availableHeight = Math.max(
          480,
          Math.min(4320, number(screen?.availHeight, 800))
        );
        const width = Math.max(
          360,
          Math.min(1600, Math.floor(availableWidth / 2))
        );
        const height = Math.max(480, Math.min(1400, availableHeight));
        const left = number(screen?.availLeft, 0) + availableWidth - width;
        const top = number(screen?.availTop, 0);
        const status = panel.querySelector('#connect-window-status');
        try {
          window.open(
            url.href,
            '_blank',
            `popup=yes,noopener,noreferrer,width=${width},height=${height},left=${left},top=${top}`
          );
          status.textContent =
            'Council window requested. If it did not open, use the new-tab link. Complete sign-in on the council website; Councilo has not verified a\
 connection.';
        } catch {
          status.textContent =
            'The browser could not open the council window. Use the new-tab link, then arrange the windows yourself.';
        }
      });
    const leave = callback => {
      if (active !== context || context.leaving) return;
      context.leaving = true;
      panel.querySelectorAll('button').forEach(button => {
        button.disabled = true;
      });
      if (typeof callback === 'function')
        dialog.addEventListener(
          'close',
          () => {
            Promise.resolve()
              .then(callback)
              .catch(() =>
                toast(
                  'The next step could not open. Your council sign-in and saved details have not been changed.'
                )
              );
          },
          {once: true}
        );
      close();
    };
    panel
      .querySelector('#connect-save-details')
      .addEventListener('click', () => {
        if (typeof onSaveDetails !== 'function') {
          toast(
            'Optional details setup is unavailable. You can still continue without saving.'
          );
          return;
        }
        leave(() => onSaveDetails({onContinue}));
      });
    panel
      .querySelector('#connect-continue')
      .addEventListener('click', () => leave(onContinue));
    return true;
  }
  return {open};
}
