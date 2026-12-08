import {escapeHTML as escape} from './model.js';
import {
  DISPUTE_ISSUES,
  disputeStages,
  resolveDisputeRoute
} from './dispute-route.js';

export function initDisputeRoute({
  modal,
  council,
  getIdentityScope,
  getSessionEpoch = () => 0
}) {
  let active = null;
  function clear() {
    const previous = active;
    active = null;
    previous?.panel?.replaceChildren();
  }
  function guard(context) {
    if (
      active === context &&
      context.panel?.isConnected &&
      context.scope === getIdentityScope() &&
      context.epoch === getSessionEpoch() &&
      context.councilId === council().id
    )
      return true;
    if (active === context) clear();
    return false;
  }
  function open() {
    clear();
    if (!['newham', 'southwark'].includes(council()?.id)) return false;
    modal(
      'Find the right dispute route',
      '<div id="dispute-route-panel"></div>'
    );
    const context = {
      panel: document.querySelector('#dispute-route-panel'),
      scope: getIdentityScope(),
      epoch: getSessionEpoch(),
      councilId: council().id
    };
    if (!context.panel) return false;
    active = context;
    context.panel.innerHTML = `<p>${escape(council().name)} · Choose one issue and the stage you know from your records.</p>
      <p class="notice">This temporary helper does not save your answers or send anything. A service complaint and a decision appeal have different\
 purposes. If several issues overlap, choose “More than one of these”.</p>
      <form id="dispute-route-form" class="form-grid">
        <label class="field full-width">What do you want to challenge?<select id="dispute-route-issue" required><option value="">Choose the\
 issue</option>${DISPUTE_ISSUES.map(([value, label]) => `<option value="${escape(value)}">${escape(label)}</option>`).join('')}</select></label>
        <label class="field full-width">What has happened so far?<select id="dispute-route-stage" required disabled><option value="">Choose the issue\
 first</option></select></label>
        <button class="button" type="submit">Show the next step</button>
      </form><div id="dispute-route-result" aria-live="polite"></div>`;
    const query = (name) =>
      context.panel.querySelector('#dispute-route-' + name);
    const issue = query('issue'),
      stage = query('stage'),
      result = query('result');
    let displayed = null;
    const resolve = () =>
      resolveDisputeRoute({
        council: council(),
        issue: issue.value,
        stage: stage.value
      });
    const invalidate = () => {
      displayed = null;
      result.replaceChildren();
    };
    issue.addEventListener('change', () => {
      if (!guard(context)) return;
      invalidate();
      stage.innerHTML = `<option value="">Choose the stage</option>${disputeStages(
        issue.value,
        council().disputeRouteGuidance
      )
        .map(
          ([value, label]) =>
            `<option value="${escape(value)}">${escape(label)}</option>`
        )
        .join('')}`;
      stage.value = '';
      stage.disabled = !issue.value;
    });
    stage.addEventListener('change', () => {
      if (guard(context)) invalidate();
    });
    query('form').addEventListener('submit', (event) => {
      event.preventDefault();
      if (!guard(context)) return;
      const answer = resolve();
      displayed = JSON.stringify(answer);
      result.innerHTML = `<h3>${escape(answer.heading)}</h3><p>${escape(answer.nextStep)}</p>
        ${answer.links.map((link) => `<p><a href="${escape(link.url)}" target="_blank" rel="noopener\
 noreferrer">${escape(link.label)}</a><br><small>Source checked ${escape(link.checked)}; review due ${escape(link.reviewAfter)}. These are source-review\
 dates, not your deadline.</small></p>`).join('')}
        ${answer.notes.map((note) => `<p>${escape(note)}</p>`).join('')}<p class="notice">${escape(answer.boundary)}</p>`;
    });
    for (const eventName of ['click', 'auxclick', 'contextmenu'])
      result.addEventListener(eventName, (event) => {
        if (!event.target.closest?.('a')) return;
        if (!guard(context) || displayed !== JSON.stringify(resolve())) {
          event.preventDefault();
          if (active === context) {
            invalidate();
            result.textContent =
              'The answers or guidance changed. Show the next step again before opening an official link.';
          }
        }
      });
    return true;
  }
  return {open, clear};
}
