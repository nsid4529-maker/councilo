import {freshState, isValidState} from './model.js';
import {isValidMovingTransition, movingReportTracks} from './moving-model.js';

export const LEGACY_WORKSPACE_KEY = 'borough-prototype-v1';
export const MAX_LEGACY_BYTES = 256 * 1024;
const bytes = value => new TextEncoder().encode(value).byteLength;
const canonical = value =>
  JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map(key => [key, item[key]])
        )
      : item
  );
const failure = (message, code) => Object.assign(new Error(message), {code});

export function planLegacyImport(current, legacy) {
  if (!isValidState(current) || !isValidState(legacy))
    throw failure(
      'These older records do not match the supported workspace format. Download the original before seeking help; nothing has been imported.',
      'INVALID'
    );
  if (legacy.demo)
    throw failure(
      'These records are marked as sample data. They can be downloaded, but cannot become your council tax records.',
      'DEMO'
    );
  if (current.demo)
    throw failure(
      'Start a personal workspace before importing older records.',
      'DEMO_TARGET'
    );
  if (
    ['newham', 'southwark'].some(
      council => legacy.accounts[council].formDrafts?.length
    )
  )
    throw failure(
      'These older records include unfinished forms. This import cannot safely merge them. Download the unchanged original and recover those forms separately;\
 nothing has been imported or discarded.',
      'UNFINISHED_FORMS'
    );
  const merged = structuredClone(current),
    conflicts = [],
    changes = [];
  const movingChanges = {added: 0, duplicates: 0};
  const moves = new Map((merged.moves || []).map(move => [move.id, move]));
  for (const move of legacy.moves || []) {
    const found = moves.get(move.id);
    if (found) {
      if (canonical(found) === canonical(move)) movingChanges.duplicates++;
      else
        conflicts.push({
          council: 'linked move',
          kind: 'moving',
          id: move.id,
          message:
            'An older moving plan has the same identifier but different answers or report history. Neither version will be overwritten.'
        });
    } else {
      merged.moves ??= [];
      merged.moves.push(structuredClone(move));
      moves.set(move.id, move);
      movingChanges.added++;
    }
  }
  const blank = freshState(false);
  for (const council of ['newham', 'southwark']) {
    const target = merged.accounts[council],
      source = legacy.accounts[council];
    const summary = {
      council,
      casesAdded: 0,
      paymentsAdded: 0,
      ledgersAdded: 0,
      duplicates: 0,
      profileImported: false
    };
    if (canonical(target.profile) !== canonical(source.profile)) {
      const targetEmpty =
        !target.cases.length &&
        !target.payments.length &&
        !target.ledgers?.length &&
        canonical(target.profile) ===
          canonical(blank.accounts[council].profile);
      const sourceEmpty =
        !source.cases.length &&
        !source.payments.length &&
        !source.ledgers?.length &&
        canonical(source.profile) ===
          canonical(blank.accounts[council].profile);
      if (targetEmpty) {
        target.profile = structuredClone(source.profile);
        summary.profileImported = true;
      } else if (!sourceEmpty) {
        const differs = Object.keys(source.profile).some(
          key =>
            Object.hasOwn(target.profile, key) &&
            canonical(target.profile[key]) !== canonical(source.profile[key])
        );
        if (differs)
          conflicts.push({
            council,
            kind: 'household',
            message:
              'The older household details differ from your current household. Neither will be overwritten.'
          });
        else {
          target.profile = {
            ...target.profile,
            ...structuredClone(source.profile)
          };
          summary.profileImported = true;
        }
      }
    }
    for (const kind of ['cases', 'payments', 'ledgers']) {
      const known = new Map((target[kind] || []).map(item => [item.id, item]));
      for (const item of source[kind] || []) {
        if (
          kind === 'ledgers' &&
          Object.entries(merged.accounts).some(
            ([other, account]) =>
              other !== council &&
              (account.ledgers || []).some(ledger => ledger.id === item.id)
          )
        ) {
          conflicts.push({
            council,
            kind,
            id: item.id,
            message:
              'An older private flatmate ledger has the same identifier under a different council. Neither record will be moved or overwritten.'
          });
          continue;
        }
        const found = known.get(item.id);
        if (found) {
          if (canonical(found) === canonical(item)) summary.duplicates++;
          else
            conflicts.push({
              council,
              kind,
              id: item.id,
              message: `An older ${kind === 'cases' ? 'case' : kind === 'payments' ? 'payment' : 'private flatmate ledger'} has the same identifier as a\
 different current record. Neither will be overwritten.`
            });
        } else {
          target[kind] ??= [];
          target[kind].push(structuredClone(item));
          known.set(item.id, item);
          summary[`${kind}Added`]++;
        }
      }
    }
    changes.push(summary);
  }
  if (!conflicts.length && !isValidState(merged))
    throw failure(
      'The combined workspace exceeds a supported record limit. Download the original; nothing has been imported.',
      'LIMIT'
    );
  if (
    bytes(
      JSON.stringify({
        workspace: merged,
        storageConsent: true,
        identityScope: 'x'.repeat(64),
        revision: 'x'.repeat(128)
      })
    ) > MAX_LEGACY_BYTES
  )
    throw failure(
      'The combined workspace is too large for secure saving. Download the original; nothing has been imported.',
      'LIMIT'
    );
  return {
    workspace: conflicts.length ? null : merged,
    conflicts,
    changes,
    movingChanges
  };
}

function historyPreservationConflicts(previous, next) {
  if (!previous || !next) return [];
  const conflicts = [];
  const conflict = (council, message) =>
    conflicts.push({council, kind: 'history-target', message});
  if (previous.demo !== next.demo || previous.version !== next.version)
    conflict(
      'workspace',
      'The saved workspace mode differs. It cannot be replaced by this import.'
    );
  const preserve = (before, after, council, label) => {
    for (const item of before) {
      const found = after.find(candidate => candidate.id === item.id);
      if (!found || canonical(found) !== canonical(item))
        conflict(
          council,
          `An existing saved ${label} would change. Keep its saved version, or resolve that change separately before reviewing this import.`
        );
    }
  };
  preserve(
    previous.moves || [],
    next.moves || [],
    'linked move',
    'moving plan'
  );
  for (const council of ['newham', 'southwark']) {
    if (
      canonical(previous.accounts[council].profile) !==
      canonical(next.accounts[council].profile)
    )
      conflict(
        council,
        'Older household details would change a saved profile during this import. Review that profile separately first; this import will not replace it.'
      );
    for (const kind of ['cases', 'payments', 'ledgers'])
      preserve(
        previous.accounts[council][kind] || [],
        next.accounts[council][kind] || [],
        council,
        kind === 'cases'
          ? 'case'
          : kind === 'payments'
            ? 'payment'
            : 'private flatmate ledger'
      );
    for (const draft of previous.accounts[council].formDrafts || []) {
      const found = (next.accounts[council].formDrafts || []).find(
        item => item.kind === draft.kind
      );
      if (!found || canonical(found) !== canonical(draft))
        conflict(
          council,
          'An existing saved unfinished form would change or disappear. Reopen the saved workspace before reviewing this import; its draft will not be\
 overwritten.'
        );
    }
  }
  return conflicts;
}

// Storage is a lazy dependency: constructing this controller never touches browser records.
export function createLegacyMigration({
  getStorage,
  workspaceStore,
  getWorkspace,
  onImported = () => {},
  onImportPending = () => {}
}) {
  let review = null,
    raw = null,
    ownerAcknowledged = false,
    ownerIdentity = null,
    generation = 0;
  const assertCurrent = () => {
    if (
      !review ||
      !workspaceStore.ready ||
      workspaceStore.identityScope !== review.identityScope ||
      workspaceStore.revision !== review.revision ||
      canonical(getWorkspace()) !== review.targetState
    )
      throw failure(
        'Your signed-in workspace changed. Review the older records again before importing.',
        'CHANGED'
      );
  };
  async function read({ownershipConfirmed = false} = {}) {
    if (ownershipConfirmed !== true)
      throw failure(
        'Confirm these older browser records belong to you before opening them.',
        'OWNERSHIP_REQUIRED'
      );
    if (!workspaceStore.ready || !workspaceStore.identityScope)
      throw failure(
        'Load your signed-in Councilo workspace before opening older records.',
        'IDENTITY_REQUIRED'
      );
    const token = ++generation;
    const loaded = await workspaceStore.load({recheck: true});
    if (token !== generation)
      throw failure(
        'The older-record review was closed. Open it again to continue.',
        'CANCELLED'
      );
    ownerAcknowledged = true;
    ownerIdentity = workspaceStore.identityScope;
    review = null;
    raw = null;
    try {
      raw = getStorage().getItem(LEGACY_WORKSPACE_KEY);
    } catch {
      throw failure(
        'This browser does not allow access to the older records. Nothing was changed.',
        'STORAGE_UNAVAILABLE'
      );
    }
    if (raw === null) return {empty: true};
    if (typeof raw !== 'string' || bytes(raw) > MAX_LEGACY_BYTES)
      throw failure(
        'The older record is too large to review safely here. You can download the unchanged original.',
        'LIMIT'
      );
    let legacy;
    try {
      legacy = JSON.parse(raw);
    } catch {
      throw failure(
        'The older record could not be read. Download the unchanged original before seeking help.',
        'INVALID'
      );
    }
    const plan = planLegacyImport(getWorkspace(), legacy);
    const serverWorkspace = loaded?.workspace ?? null;
    if (serverWorkspace !== null && !isValidState(serverWorkspace))
      throw failure(
        'The saved workspace could not be checked. Reload before importing.',
        'INVALID_TARGET'
      );
    const storedMoves = new Set(
      (serverWorkspace?.moves || []).map(move => move.id)
    );
    const reviewedMoveIds = (plan.workspace?.moves || [])
      .filter(
        move =>
          !storedMoves.has(move.id) &&
          (Object.values(movingReportTracks(move)).some(
            track => track.entries.length
          ) ||
            !isValidMovingTransition(null, move))
      )
      .map(move => move.id);
    const historyMoves = (plan.workspace?.moves || []).filter(move =>
      reviewedMoveIds.includes(move.id)
    );
    const historyCases = Object.entries(plan.workspace?.accounts || {}).flatMap(
      ([council, account]) =>
        account.cases
          .filter(
            item =>
              !serverWorkspace?.accounts[council].cases.some(
                saved => saved.id === item.id
              ) &&
              (item.correspondence?.entries.length ||
                item.correspondence?.complaint?.events.length)
          )
          .map(item => ({council, case: structuredClone(item)}))
    );
    plan.conflicts.push(
      ...historyPreservationConflicts(serverWorkspace, plan.workspace)
    );
    if (reviewedMoveIds.length) {
      for (const [council, account] of Object.entries(plan.workspace.accounts))
        for (const item of account.cases)
          if (
            reviewedMoveIds.some(id => item.id.startsWith(`move:${id}:`)) &&
            (item.type !== 'move' || item.refund)
          )
            plan.conflicts.push({
              council,
              kind: 'history-case',
              message:
                'A linked moving case contains a different case type or additional refund record. Keep the original copy; this import cannot discard or convert\
 those records.'
            });
      if (
        bytes(
          JSON.stringify({
            workspace: plan.workspace,
            reviewedMoveIds,
            historyConsent: true,
            storageConsent: true,
            identityScope: 'x'.repeat(64),
            revision: 'x'.repeat(128)
          })
        ) > MAX_LEGACY_BYTES
      )
        throw failure(
          'The reviewed moving-history import is too large for secure saving. Keep the original copy; nothing has been imported.',
          'LIMIT'
        );
    }
    review = {
      ...plan,
      reviewedMoveIds,
      historyMoves,
      historyCases,
      identityScope: workspaceStore.identityScope,
      revision: workspaceStore.revision,
      targetState: canonical(getWorkspace()),
      sourceRaw: raw
    };
    return {
      empty: false,
      legacy: structuredClone(legacy),
      changes: structuredClone(plan.changes),
      conflicts: structuredClone(plan.conflicts),
      movingChanges: structuredClone(plan.movingChanges),
      historyMoves: structuredClone(historyMoves),
      historyCases: structuredClone(historyCases),
      identityScope: review.identityScope
    };
  }
  async function commit({
    storageConsent = false,
    recipientConfirmed = false,
    historyConsent = false
  } = {}) {
    if (storageConsent !== true || recipientConfirmed !== true)
      throw failure(
        'Confirm the destination account and encrypted storage before importing.',
        'CONSENT_REQUIRED'
      );
    assertCurrent();
    if (review.conflicts.length)
      throw failure(
        'Resolve the listed conflicts before importing. Nothing has been overwritten.',
        'CONFLICT'
      );
    const reviewed = review,
      token = generation;
    if (
      (reviewed.reviewedMoveIds.length || reviewed.historyCases.length) &&
      historyConsent !== true
    )
      throw failure(
        'Review the listed moving, Benefits, reply and complaint histories, and confirm they are your own records before importing.',
        'HISTORY_CONSENT_REQUIRED'
      );
    if (getStorage().getItem(LEGACY_WORKSPACE_KEY) !== reviewed.sourceRaw)
      throw failure(
        'The older browser record changed. Review it again; nothing has been imported.',
        'SOURCE_CHANGED'
      );
    await workspaceStore.load({recheck: true});
    if (token !== generation)
      throw failure(
        'The older-record review was closed. Open it again to continue.',
        'CANCELLED'
      );
    assertCurrent();
    if (getStorage().getItem(LEGACY_WORKSPACE_KEY) !== reviewed.sourceRaw)
      throw failure(
        'The older browser record changed during the account check. Review it again.',
        'SOURCE_CHANGED'
      );
    if (review !== reviewed)
      throw failure(
        'Review the older records again before importing.',
        'CHANGED'
      );
    onImportPending({
      identityScope: reviewed.identityScope,
      workspace: structuredClone(reviewed.workspace)
    });
    const result = reviewed.reviewedMoveIds.length
      ? await workspaceStore.importMoving(reviewed.workspace, {
          storageConsent: true,
          historyConsent: true,
          reviewedMoveIds: [...reviewed.reviewedMoveIds],
          expectedRevision: reviewed.revision
        })
      : await workspaceStore.save(reviewed.workspace, {storageConsent: true});
    if (
      reviewed.reviewedMoveIds.length &&
      (!Array.isArray(result.importedMoveIds) ||
        canonical([...result.importedMoveIds].sort()) !==
          canonical([...reviewed.reviewedMoveIds].sort()))
    )
      throw failure(
        'The server did not confirm the reviewed moving history. Reload before trying again.',
        'UNCONFIRMED'
      );
    if (
      !isValidState(result.workspace) ||
      canonical(result.workspace) !== canonical(reviewed.workspace)
    )
      throw failure(
        'The server did not confirm the reviewed import. Reload to check before trying again.',
        'UNCONFIRMED'
      );
    if (result.identityScope !== reviewed.identityScope)
      throw failure(
        'The signed-in account changed. Reload before continuing.',
        'IDENTITY_CHANGED'
      );
    if (token !== generation || review !== reviewed)
      throw failure(
        'The import was saved, but its review was closed or replaced. Reload to check the saved workspace; no local entries were replaced.',
        'SAVED_RELOAD_REQUIRED'
      );
    if (canonical(getWorkspace()) !== reviewed.targetState)
      throw failure(
        'The import was saved securely, but this tab changed during saving. Reload to review the imported workspace; no local entries were replaced.',
        'SAVED_RELOAD_REQUIRED'
      );
    onImported(structuredClone(result.workspace));
    review = null;
    return {imported: true, changes: structuredClone(reviewed.changes)};
  }
  function original() {
    if (!workspaceStore.ready || workspaceStore.identityScope !== ownerIdentity)
      throw failure(
        'Verify the same signed-in account before using these older records.',
        'IDENTITY_REQUIRED'
      );
    if (!ownerAcknowledged || raw === null)
      throw failure(
        'Review your older browser records before downloading them.',
        'REVIEW_REQUIRED'
      );
    return raw;
  }
  function clear({confirmed = false} = {}) {
    if (confirmed !== true)
      throw failure(
        'Confirm removal of the older browser copy.',
        'CLEAR_REQUIRED'
      );
    original();
    if (getStorage().getItem(LEGACY_WORKSPACE_KEY) !== raw)
      throw failure(
        'The older browser record changed. Review it again before removing it.',
        'SOURCE_CHANGED'
      );
    getStorage().removeItem(LEGACY_WORKSPACE_KEY);
    review = null;
    raw = null;
    ownerAcknowledged = false;
  }
  function reset() {
    generation++;
    review = null;
    raw = null;
    ownerAcknowledged = false;
    ownerIdentity = null;
  }
  return {read, commit, original, clear, reset};
}
