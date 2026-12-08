import {escapeHTML as escape} from './model.js';
import {checkCouncilMessage} from './message-check.js';
import {
  COUNCIL_MESSAGE_GUIDANCE,
  MESSAGE_REPORT_GUIDANCE,
} from './council-message-guidance.js';

export function initMessageCheck({
  modal,
  council,
  getIdentityScope,
  getSessionEpoch,
}) {
  let active = null;
  function clear() {
    const old = active;
    active = null;
    if (old?.input) old.input.value = '';
    old?.panel?.replaceChildren();
  }
  function current(c) {
    if (
      active === c &&
      c.panel?.isConnected &&
      c.scope === getIdentityScope() &&
      c.epoch === getSessionEpoch() &&
      c.councilId === council().id
    )
      return true;
    if (active === c) clear();
    return false;
  }
  function open() {
    clear();
    const councilId = council().id;
    if (!['newham', 'southwark'].includes(councilId)) return false;
    const config = COUNCIL_MESSAGE_GUIDANCE[councilId];
    const c = {
      councilId,
      scope: getIdentityScope(),
      epoch: getSessionEpoch(),
    };
    active = c;
    modal(
      'Check a council message link',
      '<div id="message-check-panel"></div>',
    );
    c.panel = document.querySelector('#message-check-panel');
    if (!c.panel) {
      active = null;
      return false;
    }
    c.panel.innerHTML = `<p>${escape(config.name)} Council Tax</p>
      <p class="notice">Never pay from a message link. Open the council website independently to check your account and payment instructions.</p>
      <p>This checks address text only. Nothing is opened, fetched, saved or sent. Paste only the domain if the link contains a personal token.\
 Do not paste a full message, password, postcode or account details.</p>
      <form id="message-check-form" class="form-grid" data-ephemeral-message-check>
      <label class="field full-width">Domain or link from the message<input id="message-check-input" type="text" maxlength="2000"\
 autocomplete="off" spellcheck="false" data-ephemeral-message-check></label>
      <button type="submit" class="button">Check address text</button>
      <div id="message-check-result" class="full-width" role="status"></div></form>
      <div id="message-check-routes"></div>`;
    c.input = c.panel.querySelector('#message-check-input');
    const output = c.panel.querySelector('#message-check-result');
    const routes = c.panel.querySelector('#message-check-routes');
    for (const [label, href] of [
      ['Open the council website independently', config.home],
      ['Council guidance on incoming messages', config.source],
      ['GOV.UK: report suspicious messages', MESSAGE_REPORT_GUIDANCE],
    ]) {
      const p = document.createElement('p'),
        a = document.createElement('a');
      a.textContent = label;
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.addEventListener('click', (event) => {
        if (!current(c)) event.preventDefault();
      });
      p.append(a);
      routes.append(p);
    }
    c.input.addEventListener('input', () => {
      if (current(c)) output.replaceChildren();
    });
    c.panel
      .querySelector('#message-check-form')
      .addEventListener('submit', (event) => {
        event.preventDefault();
        if (!current(c)) return;
        const result = checkCouncilMessage(c.councilId, c.input.value);
        output.replaceChildren();
        for (const text of [
          result.host ? `Hostname only: ${result.host}` : '',
          result.message,
          result.caution,
          result.guidance,
          `Guidance checked ${result.checked}. This tool cannot authenticate a message.`,
        ].filter(Boolean)) {
          const p = document.createElement('p');
          p.textContent = text;
          output.append(p);
        }
      });
    return true;
  }
  return {open, clear};
}
