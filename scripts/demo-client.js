(() => {
  const blocked = '[data-borough-auth], [form="borough-logout"], [data-action="legacy-migration"], ' +
    '#connect-open-window, #reminder-enable, #reminder-test, [id^="capture-"]';
  const message = 'Unavailable in the local demo. No council connections, messages or notifications are sent.';
  function explain() {
    const status = document.querySelector('#demo-status');
    if (status) status.textContent = message;
  }
  window.open = () => {explain(); return null;};
  const postMessage = window.postMessage.bind(window);
  window.postMessage = (data, ...args) => {
    if (typeof data?.type === 'string' && data.type.startsWith('BOROUGH_')) {explain(); return;}
    return postMessage(data, ...args);
  };
  function external(href) {
    const url = new URL(href, location.href);
    return url.origin !== location.origin || !['http:', 'blob:'].includes(url.protocol);
  }
  function guardLinks() {
    const enter = document.querySelector('[data-action="auth-open"]');
    if (enter && enter.textContent !== 'Open demo workspace') enter.textContent = 'Open demo workspace';
    const dialog = document.querySelector('#dialog-content');
    if (dialog?.childElementCount && !dialog.querySelector('.demo-dialog-note')) {
      const note = document.createElement('p');
      note.className = 'demo-dialog-note';
      note.textContent = 'Synthetic demo: saves stay in memory until reset or restart. External services and council actions are disabled.';
      dialog.prepend(note);
    }
    for (const link of document.querySelectorAll('a[href]')) {
      if (external(link.getAttribute('href')) || link.matches('[data-borough-auth]')) {
        link.removeAttribute('href'); link.dataset.demoBlocked = 'true';
        link.setAttribute('aria-disabled', 'true'); link.title = message;
      }
    }
    for (const control of document.querySelectorAll(blocked)) {
      control.setAttribute('aria-disabled', 'true'); control.title = message;
      if ('disabled' in control) control.disabled = true;
    }
  }
  function preventExternal(event) {
    const target = event.target.closest?.(`${blocked}, [data-demo-blocked], a[href]`);
    if (target && (target.matches(blocked + ', [data-demo-blocked]') || external(target.getAttribute('href')))) {
      event.preventDefault(); event.stopImmediatePropagation(); explain();
    }
  }
  document.addEventListener('click', preventExternal, true);
  document.addEventListener('auxclick', preventExternal, true);
  document.addEventListener('submit', event => {
    if (event.target.hasAttribute('action')) {
      event.preventDefault(); event.stopImmediatePropagation(); explain();
    }
  }, true);
  document.addEventListener('DOMContentLoaded', () => {
    const banner = document.createElement('section');
    banner.id = 'demo-banner'; banner.setAttribute('aria-label', 'Local demo');
    banner.innerHTML = '<div><strong>LOCAL DEMO · Synthetic data only</strong><p>Try both councils, cases, bills, moving plans and the private flatmate ledger. Saves stay in this running demo and disappear when reset or stopped. Use made-up details only.</p><small id="demo-status" role="status">Council connections, sharing, sign-in and notifications are disabled.</small></div><div><a href="/__demo__/sample.pdf" download="synthetic-bill.pdf">Download sample bill</a><button type="button" id="demo-reset">Reset sample data</button></div>';
    document.body.prepend(banner);
    if (document.querySelector('#free-form')) {
      banner.querySelector('p').textContent = 'Try the free check with made-up details only. Answers stay in this tab; ' +
        'optional downloaded case files stay on your device. Existing synthetic tracker examples are under Other tools.';
      document.querySelector('#demo-reset').textContent = 'Restart free check';
      const workspace = document.querySelector('#existing-workspace-link');
      if (workspace) {workspace.hidden = false; workspace.textContent = 'Try the tracker with made-up data';}
      const availability = document.querySelector('#workspace-availability');
      if (availability) availability.textContent = 'The local tracker uses made-up data. It cannot contact councils or send reminders.';
    }
    document.querySelector('#demo-reset').addEventListener('click', async event => {
      if (!window.confirm('Reset all demo edits and restore the synthetic examples?')) return;
      if (document.querySelector('#free-form')) {location.reload(); return;}
      event.target.disabled = true;
      try {
        const response = await fetch('/__demo__/reset', {method: 'POST'});
        if (!response.ok) throw new Error('Reset failed');
        location.reload();
      } catch {
        document.querySelector('#demo-status').textContent = 'Reset failed. Your current demo remains open; try again.';
        event.target.disabled = false;
      }
    });
    guardLinks();
    new MutationObserver(guardLinks).observe(document.body, {childList: true, subtree: true});
  });
})();
