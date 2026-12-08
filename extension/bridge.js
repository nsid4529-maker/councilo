(() => {
  const origin = 'https://councilo.example.com';
  if (location.origin !== origin || window !== window.top) return;
  const pendingPlans = new Set();
  let epoch = 0,
    contextId = crypto.randomUUID(),
    lastFailure = 'CONTEXT_CHANGED';
  function invalidate(reason = 'CONTEXT_CHANGED') {
    lastFailure = typeof reason === 'string' ? reason : 'CONTEXT_CHANGED';
    epoch++;
    contextId = crypto.randomUUID();
    for (const controller of pendingPlans) controller.abort();
    pendingPlans.clear();
    chrome.runtime
      .sendMessage({type: 'BOROUGH_WORKSPACE_INVALIDATED'})
      .catch(() => {});
  }
  async function checkSession(expected) {
    const token = epoch,
      controller = new AbortController();
    pendingPlans.add(controller);
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch('/api/session', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal
      });
      const session = await response.json();
      if (token !== epoch) return null;
      if (!response.ok) {
        invalidate(
          response.status === 401 ? 'IDENTITY_CHANGED' : 'SESSION_UNAVAILABLE'
        );
        return null;
      }
      if (
        session.authenticated !== true ||
        typeof expected.identityScope !== 'string' ||
        !/^[a-f0-9]{64}$/.test(expected.identityScope) ||
        session.identityScope !== expected.identityScope
      ) {
        invalidate('IDENTITY_CHANGED');
        return null;
      }
      if (
        !(
          expected.profileRevision === null ||
          typeof expected.profileRevision === 'string'
        ) ||
        (expected.profileRevision !== null &&
          session.profileRevision !== expected.profileRevision)
      ) {
        invalidate('PROFILE_CHANGED');
        return null;
      }
      if (expected.moveContext !== undefined) {
        const check = await fetch('/api/agent/move-context', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            identityScope: expected.identityScope,
            moveContext: expected.moveContext
          }),
          signal: controller.signal
        });
        const value = await check.json();
        if (token !== epoch) return null;
        if (!check.ok) {
          invalidate(
            check.status === 401 || value.code === 'IDENTITY_CHANGED'
              ? 'IDENTITY_CHANGED'
              : value.code === 'MOVING_CHANGED'
                ? 'MOVING_CHANGED'
                : 'SESSION_UNAVAILABLE'
          );
          return null;
        }
        if (
          value.identityScope !== expected.identityScope ||
          JSON.stringify(value.moveContext) !==
            JSON.stringify(expected.moveContext)
        ) {
          invalidate('MOVING_CHANGED');
          return null;
        }
        session.moveContext = value.moveContext;
      }
      return session;
    } catch {
      if (token === epoch) invalidate('SESSION_UNAVAILABLE');
      return null;
    } finally {
      clearTimeout(timer);
      pendingPlans.delete(controller);
    }
  }
  window.addEventListener('borough-workspace-identity-invalidated', invalidate);
  window.addEventListener('pagehide', invalidate);
  document.addEventListener(
    'change',
    event => {
      if (
        event.target?.id === 'council-select' ||
        event.target?.matches?.('#vault-form [name="agentRead"]')
      )
        invalidate();
    },
    true
  );
  document.addEventListener(
    'click',
    event => {
      if (
        event.target?.closest?.(
          '[data-action="choose-council"],#vault-revoke,#vault-confirm-delete'
        )
      )
        invalidate();
    },
    true
  );
  document.addEventListener(
    'submit',
    event => {
      if (['vault-form', 'moving-details'].includes(event.target?.id))
        invalidate();
    },
    true
  );
  document.addEventListener(
    'input',
    event => {
      if (event.target?.closest?.('#moving-details'))
        invalidate('MOVING_CHANGED');
    },
    true
  );
  window.addEventListener('message', async event => {
    if (
      event.source !== window ||
      event.origin !== origin ||
      !event.data ||
      typeof event.data !== 'object'
    )
      return;
    const {type, requestId, payload} = event.data;
    if (typeof requestId !== 'string' || requestId.length > 80) return;
    if (type === 'BOROUGH_EXTENSION_PING') {
      window.postMessage(
        {
          type: 'BOROUGH_EXTENSION_READY',
          requestId,
          version: '0.5.0',
          protocolVersion: 4,
          accountCaptureVersion: 1
        },
        origin
      );
      return;
    }
    const captureResults = {
      BOROUGH_ACCOUNT_TABS: 'BOROUGH_ACCOUNT_TABS_RESULT',
      BOROUGH_ACCOUNT_READ: 'BOROUGH_ACCOUNT_READ_RESULT',
      BOROUGH_ACCOUNT_BILLS: 'BOROUGH_ACCOUNT_BILLS_RESULT',
      BOROUGH_ACCOUNT_BILL_READ: 'BOROUGH_ACCOUNT_BILL_RESULT'
    };
    if (Object.hasOwn(captureResults, type)) {
      const requestEpoch = epoch,
        expected = {
          identityScope: payload?.identityScope,
          profileRevision: null
        };
      const reply = value =>
        window.postMessage(
          {type: captureResults[type], requestId, ...value},
          origin
        );
      try {
        if (
          payload?.council !== 'newham' ||
          document.querySelector('#council-select')?.value !== 'newham' ||
          !(await checkSession(expected)) ||
          requestEpoch !== epoch
        ) {
          reply({
            ok: false,
            error: 'The signed-in Councilo workspace or council changed.',
            code: 'CONTEXT_CHANGED'
          });
          return;
        }
        const result = await chrome.runtime.sendMessage({
          type,
          payload,
          contextId
        });
        if (
          requestEpoch !== epoch ||
          !(await checkSession(expected)) ||
          requestEpoch !== epoch ||
          document.querySelector('#council-select')?.value !== 'newham'
        ) {
          reply({
            ok: false,
            error:
              'The workspace changed during capture. Nothing was imported.',
            code: 'CONTEXT_CHANGED'
          });
          return;
        }
        reply(
          result?.ok && result.identityScope === expected.identityScope
            ? result
            : {
                ok: false,
                error:
                  result?.error ||
                  'The account could not be read. Open it in Chrome and try again.',
                ...(result?.code ? {code: result.code} : {})
              }
        );
      } catch {
        reply({
          ok: false,
          error:
            'Account capture is unavailable. Reload the browser helper, or use manual import.'
        });
      }
      return;
    }
    if (!['BOROUGH_MOVE_START', 'BOROUGH_AGENT_START'].includes(type)) return;
    const requestEpoch = epoch;
    try {
      const result = await chrome.runtime.sendMessage({
        type,
        payload,
        contextId
      });
      if (requestEpoch !== epoch) {
        window.postMessage(
          {
            type: 'BOROUGH_MOVE_STATUS',
            requestId,
            status: 'stopped',
            message: 'Councilo details changed. Review them and start again.'
          },
          origin
        );
        return;
      }
      window.postMessage(
        {
          type: 'BOROUGH_MOVE_STATUS',
          requestId,
          status: result?.status || 'error',
          code: result?.code,
          message: result?.message || 'The helper could not start.'
        },
        origin
      );
    } catch {
      window.postMessage(
        {
          type: 'BOROUGH_MOVE_STATUS',
          requestId,
          status: 'unavailable',
          message:
            'The extension is unavailable. Reload Councilo after enabling it in Chrome.'
        },
        origin
      );
    }
  });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === 'BOROUGH_CONTEXT_CHECK') {
      const token = epoch;
      checkSession(message).then(session =>
        respond(
          session && token === epoch
            ? {
                contextId,
                council:
                  document.querySelector('#council-select')?.value || null,
                identityScope: session.identityScope,
                profileRevision: session.profileRevision,
                ...(session.moveContext
                  ? {moveContext: session.moveContext}
                  : {})
              }
            : {status: 'unavailable', code: lastFailure}
        )
      );
      return true;
    }
    if (message?.type !== 'BOROUGH_PLAN_REQUEST') return;
    if (
      message.contextId !== contextId ||
      message.body?.council !== document.querySelector('#council-select')?.value
    ) {
      respond({
        status: 'unavailable',
        message: 'Councilo details changed. Review them and start again.'
      });
      return;
    }
    const requestEpoch = epoch,
      controller = new AbortController();
    pendingPlans.add(controller);
    const timer = setTimeout(() => controller.abort(), 20000);
    checkSession(message.body)
      .then(async session => {
        if (!session || requestEpoch !== epoch)
          throw new Error('Session changed');
        const response = await fetch('/api/agent/plan', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(message.body),
          signal: controller.signal
        });
        const body = await response.json();
        if (
          body?.code === 'IDENTITY_CHANGED' ||
          body?.code === 'PROFILE_CHANGED' ||
          body?.code === 'MOVING_CHANGED'
        ) {
          invalidate(body.code);
          throw new Error('Session changed');
        }
        const current =
          response.ok && requestEpoch === epoch
            ? await checkSession(message.body)
            : null;
        respond(
          current &&
            requestEpoch === epoch &&
            body.identityScope === message.body.identityScope &&
            body.profileRevision === message.body.profileRevision &&
            (!message.body.moveContext ||
              JSON.stringify(body.moveContext) ===
                JSON.stringify(message.body.moveContext))
            ? {status: 'ready', mappings: body.mappings}
            : {
                status: 'unavailable',
                message:
                  'AI planning is unavailable. Reopen Councilo and review your details.'
              }
        );
      })
      .catch(() =>
        respond({
          status: 'unavailable',
          message: 'AI planning could not be reached. Nothing was filled.'
        })
      )
      .finally(() => {
        clearTimeout(timer);
        pendingPlans.delete(controller);
      });
    return true;
  });
})();
