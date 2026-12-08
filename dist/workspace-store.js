// No localStorage/sessionStorage access: legacy browser workspaces remain untouched.
// Identity comes only from the authenticated server; the client cannot select a user.
export function createWorkspaceStore({
  fetchImpl = (...args) => fetch(...args),
  onIdentityChange = () => {},
  onUnavailable = () => {}
} = {}) {
  let identityScope = null,
    revision = null,
    storageConsent = false,
    ready = false,
    generation = 0,
    queue = Promise.resolve();
  function error(message, status = 0, code = '') {
    return Object.assign(new Error(message), {status, code});
  }
  function reset(reason = 'reset', nextIdentityScope = null) {
    const previousIdentityScope = identityScope;
    generation++;
    identityScope = null;
    revision = null;
    storageConsent = false;
    ready = false;
    if (previousIdentityScope)
      onIdentityChange({
        reason,
        previousIdentityScope,
        identityScope: nextIdentityScope
      });
  }
  function enqueue(work) {
    const scheduledGeneration = generation;
    const result = queue.then(() => {
      if (scheduledGeneration !== generation)
        throw error(
          'The workspace session changed. Reload before continuing.',
          409,
          'IDENTITY_CHANGED'
        );
      return work(scheduledGeneration);
    });
    queue = result.catch(() => {});
    return result;
  }
  async function request(method, body, path = '/api/workspace') {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetchImpl(path, {
        method,
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
        ...(body
          ? {
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify(body)
            }
          : {})
      });
      let value;
      try {
        value = await response.json();
      } catch {
        throw error(
          'The workspace response could not be read.',
          response.status
        );
      }
      if (!response.ok)
        throw error(
          value?.error || 'The workspace could not be saved.',
          response.status,
          value?.code || ''
        );
      if (
        value?.available !== true ||
        !/^[a-f0-9]{64}$/.test(value.identityScope) ||
        !(value.revision === null || typeof value.revision === 'string') ||
        typeof value.storageConsent !== 'boolean' ||
        !(value.workspace === null || value.workspace?.version === 1)
      )
        throw error(
          'The workspace response could not be verified. Reload before continuing.',
          502
        );
      return value;
    } catch (failure) {
      if (failure.name === 'AbortError')
        throw error(
          'Workspace storage did not respond. Reload to check whether your change was saved.',
          0,
          'TIMEOUT'
        );
      throw failure;
    } finally {
      clearTimeout(timeout);
    }
  }
  function accept(value) {
    identityScope = value.identityScope;
    revision = value.revision;
    storageConsent = value.storageConsent;
    ready = true;
    return value;
  }
  async function load({recheck = false} = {}) {
    return enqueue(async token => {
      let value;
      try {
        value = await request('GET');
      } catch (failure) {
        if (token === generation) {
          if (failure.status === 401) reset('signed-out');
          else {
            ready = false;
            generation++;
            onUnavailable({reason: 'unavailable', status: failure.status || 0});
          }
        }
        throw failure;
      }
      if (token !== generation)
        throw error(
          'Discarded a response from a previous session.',
          409,
          'IDENTITY_CHANGED'
        );
      if (identityScope && value.identityScope !== identityScope) {
        reset('account-changed', value.identityScope);
        // The caller must intentionally load the new session after clearing resident UI.
        throw error(
          'The signed-in account changed. Reload to open its workspace.',
          409,
          'IDENTITY_CHANGED'
        );
      }
      if (recheck && identityScope && value.revision !== revision) {
        ready = false;
        generation++;
        throw error(
          'This workspace changed in another session. Export unsaved changes if needed, then reload before editing.',
          409,
          'WORKSPACE_CHANGED'
        );
      }
      return accept(value);
    });
  }
  function mutate(method, workspace, options = {}) {
    const importing = method === 'POST',
      writing = method === 'PUT' || importing;
    const importedIds =
      importing && Array.isArray(options.reviewedMoveIds)
        ? [...options.reviewedMoveIds]
        : null;
    if (
      importing &&
      (options.historyConsent !== true ||
        !importedIds?.length ||
        importedIds.length > 20 ||
        new Set(importedIds).size !== importedIds.length ||
        importedIds.some(
          id =>
            typeof id !== 'string' ||
            !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
              id
            )
        ) ||
        !Object.hasOwn(options, 'expectedRevision') ||
        options.expectedRevision !== revision)
    )
      return Promise.reject(
        error(
          'Review all temporary moving histories against the current saved workspace before importing.',
          409,
          'IMPORT_REVIEW_REQUIRED'
        )
      );
    const reviewedRevision = options.expectedRevision;
    if (!ready || !identityScope)
      return Promise.reject(
        error(
          'Load your signed-in workspace before saving.',
          409,
          'LOAD_REQUIRED'
        )
      );
    if (writing && options.storageConsent !== true)
      return Promise.reject(
        error(
          'Confirm encrypted workspace storage before saving.',
          400,
          'CONSENT_REQUIRED'
        )
      );
    // Snapshot now, not after another request: a later UI mutation cannot alter queued data.
    let copy;
    try {
      if (writing) copy = JSON.parse(JSON.stringify(workspace));
    } catch {
      return Promise.reject(
        error('The workspace could not be prepared for saving.', 400)
      );
    }
    const expectedIdentity = identityScope;
    return enqueue(async token => {
      if (!ready || expectedIdentity !== identityScope)
        throw error(
          'Reload your workspace before saving.',
          409,
          'LOAD_REQUIRED'
        );
      if (importing && revision !== reviewedRevision)
        throw error(
          'The saved workspace changed after your import review. Review the current destination before importing.',
          409,
          'IMPORT_REVIEW_REQUIRED'
        );
      const body = {
        identityScope: expectedIdentity,
        revision,
        ...(writing ? {workspace: copy, storageConsent: true} : {}),
        ...(importing
          ? {historyConsent: true, reviewedMoveIds: importedIds}
          : {})
      };
      let value;
      try {
        value = await request(
          method,
          body,
          importing ? '/api/workspace/moving-import' : '/api/workspace'
        );
        if (importing) {
          const canonical = input =>
            JSON.stringify(input, (_, item) =>
              item && typeof item === 'object' && !Array.isArray(item)
                ? Object.fromEntries(
                    Object.keys(item)
                      .sort()
                      .map(key => [key, item[key]])
                  )
                : item
            );
          if (
            !Array.isArray(value.importedMoveIds) ||
            canonical([...value.importedMoveIds].sort()) !==
              canonical([...importedIds].sort()) ||
            canonical(value.workspace) !== canonical(copy)
          )
            throw error(
              'The imported moving histories could not be confirmed. Keep your temporary entries and reconnect to check the saved copy.',
              502,
              'IMPORT_UNCONFIRMED'
            );
        }
      } catch (failure) {
        if (token === generation) {
          if (failure.status === 401 || failure.code === 'IDENTITY_CHANGED')
            reset(failure.status === 401 ? 'signed-out' : 'account-changed');
          else {
            ready = false;
            generation++;
            if (!failure.status || failure.status >= 500)
              onUnavailable({
                reason: 'unavailable',
                status: failure.status || 0
              });
          } // Conflicts or uncertain writes require readback; queued writes cannot retry blindly.
        }
        throw failure;
      }
      if (token !== generation)
        throw error(
          'Discarded a response from a previous session.',
          409,
          'IDENTITY_CHANGED'
        );
      if (value.identityScope !== expectedIdentity) {
        reset('account-changed', value.identityScope);
        throw error(
          'The signed-in account changed. Reload before continuing.',
          409,
          'IDENTITY_CHANGED'
        );
      }
      return accept(value);
    });
  }
  return {
    load,
    save: (workspace, options) => mutate('PUT', workspace, options),
    importMoving: (workspace, options) => mutate('POST', workspace, options),
    clear: () => mutate('DELETE'),
    reset,
    get identityScope() {
      return identityScope;
    },
    get revision() {
      return revision;
    },
    get storageConsent() {
      return storageConsent;
    },
    get ready() {
      return ready;
    }
  };
}
