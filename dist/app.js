import {initMessageCheck} from './message-check-ui.js';
import {initBillRequest} from './bill-request-ui.js';
import {initCareLeaver} from './care-leaver-ui.js';
import {initAnnexeDiscount} from './annexe-discount-ui.js';
import {initFormPreparation} from './form-preparation-ui.js';
import {initHardshipRequest} from './hardship-request-ui.js';
import {hardshipRequestCase} from './hardship-request.js';
import {initDisputeRoute} from './dispute-route-ui.js';
import {createCasePreparationSaves} from './case-preparation-saves.js';
import {initBereavementRequest} from './bereavement-request-ui.js';

import {initOverlapBills} from './overlap-bills-ui.js';

import {initArrangementComparison} from './arrangement-comparison-ui.js';

import {initCaseProof} from './case-proof-ui.js';
import {initSupportOverpayment} from './support-overpayment-ui.js';
import {initDiscountRemoval} from './discount-removal-ui.js';
import {initOmbudsmanPreparation} from './ombudsman-preparation-ui.js';
import {ombudsmanTiming} from './ombudsman-preparation.js';
import {noticeFactFromDocument, appendNoticeFact, noticeCaseSummary} from './notice-facts.js';
import {initComplaintDraft} from './complaint-draft-ui.js';
import {initPropertyDiscount} from './property-discount-ui.js';
import {initLandlordReport} from './landlord-report-ui.js';

import {initCostEstimate} from './cost-estimate-ui.js';
import {initArrearsTimeline} from './arrears-timeline-ui.js';

import {initEvidenceChecklist} from './evidence-checklist-ui.js';

import {initCallImport} from './call-import-ui.js';
import {initPremium} from './premium-ui.js';

import {initPaymentChange} from './payment-change-ui.js';
import {initPaymentReceipts} from './payment-receipts-ui.js';
import {
  paymentWithoutReceipt,
  validPaymentReceipt
} from './payment-receipts.js';

import {createBillSources} from './bill-facts-ui.js';
import {initBillAutofill} from './bill-autofill-ui.js';

import {isValidFormDraft, formDraftBaseSignature} from './form-drafts.js';
import {initFormDrafts} from './form-drafts-ui.js';
import {initCtrPreparation} from './ctr-preparation-ui.js';

import {initRegistrationProgress} from './registration-progress-ui.js';
import {validDocumentInput} from './documents-model.js';

import {initBillHistory} from './bill-history-ui.js';
import {guidanceStatus, paymentReviewGuidance} from './guidance-status.js';
import {initNewhamAccount} from './newham-account-ui.js';
import {affordabilityFromCase} from './affordability-model.js';
import {initAffordability} from './affordability-ui.js';

import {initFeeReview} from './fee-review-ui.js';

import {initCorrespondence} from './correspondence-ui.js';
import {initMoveRecovery, initPreviousOccupier} from './move-recovery-ui.js';
import {initFlatmateLedger} from './flatmate-ledger-ui.js';
import {createCasePack} from './case-pack.js';
import {initMoving} from './moving-ui.js';
import {movingCaseUpdates, movingReportTracks} from './moving-model.js';
import {initRefund} from './refund-ui.js';
import {initDocuments} from './documents-ui.js';
import {initLegacyMigration} from './legacy-migration-ui.js';
import {createWorkspaceStore} from './workspace-store.js';
import {initHousehold} from './household-ui.js';
import {freeCheckHouseholdSummary, clearResidentSession as clearFreeCheckSession} from './resident-session.js';
import {householdSignature} from './household.js';
import {caseFromIssue} from './issues.js';
import {taxYearForDate} from './payment-model.js';
import {initPaymentReminders} from './payment-reminders-ui.js';
import {initCouncilSnapshot} from './council-snapshot-ui.js';
import {initAccountConnect} from './account-connect-ui.js';
import {initIssue} from './issue-ui.js';
import {initMoveAgent} from './move-agent-ui.js';
import {initVault} from './vault-ui.js';
import {COUNCILS, GUIDANCE} from './councils.js';
import {STATUSES, today, escapeHTML as esc, validDate, orderedCases, caseDateLabel, freshState, isValidState, isValidStateTransition} from './model.js';
const casePreparationSaves = createCasePreparationSaves(() => ({
  state, residentReady, privateLocked, storageLoading, storageBusy,
  storageConsent, storageWarning, authEpoch, workspaceStore, account,
  commitJourneyWorkspace, toast
}));
let state = freshState(false),
  view = 'overview',
  storageWarning = '',
  storageConsent = false,
  storageLoading = true,
  storageBusy = false;
let initialised = false,
  privateLocked = false,
  quarantinedDialog = false,
  legacyMigration = null,
  documentArchive = null,
  movingFlow = null,
  refundFlow = null,
  household = null,
  flatmateLedger = null,
  moveRecovery = null,
  correspondence = null,
  feeReview = null,
  affordability = null,
  newhamAccount = null,
  billHistory = null,
  registrationFlow = null,
  landlordReportFlow = null,
  propertyDiscountFlow = null,
  complaintDraftFlow = null,
  ombudsmanFlow = null,
  bereavementFlow = null,
  overlapBillsFlow = null,
  arrangementFlow = null,
  supportOverpaymentFlow = null,
  discountRemovalFlow = null,
  caseProofFlow = null,
  formPreparationFlow = null,
  hardshipRequestFlow = null,
  disputeRouteFlow = null,
  careLeaverFlow = null,
  annexeDiscountFlow = null,
  messageCheckFlow = null,
  billRequestFlow = null,
  previousOccupierFlow = null,
  ctrPreparationFlow = null,
  caseExport = null,
  pendingWorkspaceWrite = null,
  callImport = null,
  premiumFlow = null,
  paymentChange = null,
  paymentReceipts = null,
  costEstimate = null,
  arrearsTimeline = null,
  evidenceChecklist = null;
let residentAccess = {phase: 'checking', identityScope: null, entered: false},
  authEpoch = 0,
  authBusy = false,
  initialSavingChosen = false,
  unsavedForm = false;
const invalidateHelper = () =>
  window.dispatchEvent(new Event('borough-workspace-identity-invalidated'));
function clearResidentSession({initialGate = false} = {}) {
  if (!initialGate) clearFreeCheckSession();
  authEpoch++;
  authBusy = false;
  initialSavingChosen = false;
  residentAccess = {phase: 'signed-out', identityScope: null, entered: false};
  callImport?.clear();
  premiumFlow?.clear();
  paymentChange?.clear();
  paymentReceipts?.clear();
  costEstimate?.clear();
  arrearsTimeline?.clear();
  evidenceChecklist?.clear();
  ctrPreparationFlow?.clear();
  registrationFlow?.clear();
  landlordReportFlow?.clear();
  propertyDiscountFlow?.clear();
  complaintDraftFlow?.clear();
  ombudsmanFlow?.clear();
  bereavementFlow?.clear();
  overlapBillsFlow?.clear();
  arrangementFlow?.clear();
  supportOverpaymentFlow?.clear();
  discountRemovalFlow?.clear();
  caseProofFlow?.clear();
  formPreparationFlow?.clear();
  hardshipRequestFlow?.clear();
  disputeRouteFlow?.clear();
  careLeaverFlow?.clear();
  annexeDiscountFlow?.clear();
  messageCheckFlow?.clear();
  billRequestFlow?.clear();
  previousOccupierFlow?.clear();
  billHistory?.clear();
  newhamAccount?.clear();
  correspondence?.clear();
  feeReview?.clear();
  affordability?.clear();
  moveRecovery?.clear();
  flatmateLedger?.clear();
  pendingWorkspaceWrite = null;
  caseExport = null;
  household?.clear();
  movingFlow?.clear();
  refundFlow?.clear();
  legacyMigration?.reset();
  documentArchive?.reset();
  privateLocked = false;
  storageConsent = false;
  state = freshState(false);
  invalidateHelper();
  storageWarning =
    'Your signed-in session changed. Previous resident details have been cleared from this page.';
  if (initialised) {
    if (!initialGate) resetAccountRoute();
    quarantinedDialog = false;
    $('#dialog').style.visibility = '';
    $('#dialog').inert = false;
    close();
    $('#dialog-content').replaceChildren();
    $('#dialog').dispatchEvent(new Event('close'));
    snapshot.clear?.();
    render();
  }
}
const workspaceStore = createWorkspaceStore({
  onIdentityChange: clearResidentSession,
  onUnavailable: () => {
    if (workspaceStore.identityScope) {
      privateLocked = true;
      invalidateHelper();
      if (initialised) {
        quarantinedDialog ||= $('#dialog').open;
        close();
        render();
      }
    }
  }
});
const $ = s => document.querySelector(s),
  account = () => state.accounts[state.council],
  council = () => COUNCILS[state.council];
const money = n =>
  new Intl.NumberFormat('en-GB', {style: 'currency', currency: 'GBP'}).format(
    n / 100
  );
const date = d =>
  validDate(d)
    ? new Intl.DateTimeFormat('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC'
      }).format(new Date(d + 'T12:00:00Z'))
    : 'No date set';
const uid = () => crypto.randomUUID();
const link = (url, label, cls = 'button secondary') =>
  `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}<span class="sr-only"> (opens a new tab)</span></a>`;
const btn = (action, label, cls = 'button secondary', extra = '') =>
  `<button type="button" class="${cls}" data-action="${action}" ${extra}>${label}</button>`;
const icons = {
  home: '⌂',
  move: '↔',
  discount: '%',
  letter: '✉',
  case: '▤',
  payment: '£',
  check: '✓'
};
function toast(text) {
  $('#toast').textContent = text;
  $('#toast').classList.add('visible');
  setTimeout(() => $('#toast').classList.remove('visible'), 4000);
}
async function save({consent = storageConsent, allowBusy = false} = {}) {
  if (privateLocked || storageLoading || (storageBusy && !allowBusy)) {
    toast('A workspace request is still finishing. Please try again.');
    return false;
  }
  if (!isValidState(state)) {
    storageWarning =
      'These changes could not be saved because some details are invalid.';
    render();
    return false;
  }
  if (!consent) {
    render();
    return true;
  }
  if (pendingWorkspaceWrite) {
    storageWarning =
      'Resolve the pending workspace save before saving other changes. Your local entries remain available to export.';
    render();
    return false;
  }
  storageBusy = true;
  try {
    const result = await workspaceStore.save(structuredClone(state), {
      storageConsent: true
    });
    storageConsent = result.storageConsent === true;
    storageWarning = '';
    return true;
  } catch (error) {
    storageWarning =
      error.status === 401
        ? 'Sign in to Councilo before saving securely.'
        : error.status === 409
          ? 'This workspace or session changed. Reload before saving; keep a copy of your unsaved draft.'
          : error.message ||
            'Secure saving failed. Keep a copy before closing.';
    return false;
  } finally {
    storageBusy = false;
    render();
  }
}
function modal(title, content) {
  unsavedForm = false;
  $('#dialog-content').innerHTML =
    `<p class="eyebrow">COUNCILO COMPANION</p><h2 id="dialog-title">${esc(title)}</h2>${content}`;
  $('#dialog').setAttribute('aria-labelledby', 'dialog-title');
  if (!$('#dialog').open) $('#dialog').showModal();
}
const close = () => {
  if ($('#dialog').open) $('#dialog').close();
  if (!privateLocked) {
    unsavedForm = false;
    if (!restoringAccountRoute && readAccountRoute().caseId) writeAccountRoute({view}, true);
  }
};
const accountNavigationId = crypto.randomUUID();
let accountNavigationIndex = 0, restoringAccountRoute = false, accountRoutePending = true, restoringHistoryPosition = false;
let accountHash = window.location.hash, navigationAttempt = 0;
function readAccountRoute(hash = window.location.hash) {
  const parts = hash.slice(1).split('/');
  if (!['overview', 'cases', 'payments', 'guide'].includes(parts[0])) return {view: 'overview'};
  if (parts.length === 1) return {view: parts[0]};
  if (parts[0] === 'cases' && ['newham', 'southwark'].includes(parts[1]) && parts.length === 3) {
    try {
      const caseId = decodeURIComponent(parts[2]);
      if (caseId && caseId.length <= 200 && !/[\x00-\x1f]/.test(caseId))
        return {view: 'cases', councilId: parts[1], caseId};
    } catch {}
  }
  return {view: parts[0]};
}
function writeAccountRoute(route, replace = false) {
  navigationAttempt++;
  const hash = '#' + route.view + (route.caseId ? '/' + route.councilId + '/' + encodeURIComponent(route.caseId) : '');
  if (hash === accountHash && !replace) return;
  if (!replace) accountNavigationIndex++;
  accountHash = hash;
  window.history[replace ? 'replaceState' : 'pushState'](
    {boroughAccount: accountNavigationId, index: accountNavigationIndex}, '', hash
  );
}
function resetAccountRoute() {
  accountRoutePending = false;
  view = 'overview';
  writeAccountRoute({view}, true);
}
function discardDialogEdits() {
  if (!unsavedForm || !$('#dialog').open) return true;
  if (!window.confirm('Discard your unsaved changes? Choose Cancel to keep editing, or save your changes first.')) return false;
  unsavedForm = false;
  return true;
}
function restoreAccountRoute() {
  if (!residentReady() || storageLoading || storageBusy) {accountRoutePending = true; return;}
  const route = readAccountRoute();
  accountRoutePending = false;
  restoringAccountRoute = true;
  close();
  view = route.view;
  if (route.caseId) {
    const item = state.accounts[route.councilId]?.cases.find(value => value.id === route.caseId);
    if (item) state.council = route.councilId;
    else {writeAccountRoute({view}, true); toast('This case is not available in your signed-in workspace.');}
    render();
    if (item) openCase(item.id);
  } else render();
  restoringAccountRoute = false;
  if (!route.caseId) $('#main-content').focus();
}
window.addEventListener('popstate', async event => {
  if (restoringHistoryPosition) {restoringHistoryPosition = false; return;}
  const attempt = ++navigationAttempt;
  const nextIndex = event.state?.boroughAccount === accountNavigationId ? event.state.index : null;
  const restorePosition = () => {
    if (Number.isInteger(nextIndex) && nextIndex !== accountNavigationIndex) {
      restoringHistoryPosition = true;
      window.history.go(accountNavigationIndex - nextIndex);
    } else window.history.pushState({boroughAccount: accountNavigationId, index: accountNavigationIndex}, '', accountHash);
  };
  if (storageBusy || (privateLocked && (unsavedForm || quarantinedDialog))) {restorePosition(); return;}
  if (residentReady() && $('#dialog').open) {
    const epoch = authEpoch, signature = workspaceFormSignature();
    const flushed = await formDrafts.flushCurrent();
    // An identity reset or newer navigation owns the page now; an old flush must not navigate it.
    if (attempt !== navigationAttempt) return;
    if (!flushed || epoch !== authEpoch || !residentReady() || storageBusy ||
        signature !== workspaceFormSignature() || !discardDialogEdits()) {restorePosition(); return;}
  }
  if (Number.isInteger(nextIndex)) accountNavigationIndex = nextIndex;
  accountHash = window.location.hash;
  restoreAccountRoute();
});
writeAccountRoute(readAccountRoute(), true);
// A queued close event from an earlier panel must not clear a newly opened one.
$('#dialog').addEventListener(
  'close',
  event => {
    if (privateLocked || $('#dialog').open) event.stopImmediatePropagation();
    else {
      evidenceChecklist?.clearSpecialistGuidance();
      landlordReportFlow?.clear();
      propertyDiscountFlow?.clear();
      complaintDraftFlow?.clear();
  ombudsmanFlow?.clear();
  bereavementFlow?.clear();
  overlapBillsFlow?.clear();
  arrangementFlow?.clear();
  supportOverpaymentFlow?.clear();
  discountRemovalFlow?.clear();
  caseProofFlow?.clear();
  formPreparationFlow?.clear();
  hardshipRequestFlow?.clear();
  disputeRouteFlow?.clear();
  careLeaverFlow?.clear();
  annexeDiscountFlow?.clear();
  messageCheckFlow?.clear();
  billRequestFlow?.clear();
  previousOccupierFlow?.clear();
    }
  },
  {capture: true}
);
function workspaceSettings() {
  modal(
    'Choose how to keep your workspace',
    `<p>With your permission, Councilo stores your cases, drafts, references, household and manual payment records on its encrypted server for your signed-in\
 account. The server can decrypt them for you.</p><p>Without permission, this workspace stays in this open tab and disappears when it closes. Old browser\
 records are left untouched; they are not opened or migrated automatically.</p><label class="checkbox-field"><input id="workspace-consent" type="checkbox"\
 ${storageConsent ? 'checked' : ''}> I agree to encrypted server storage of this workspace.</label><div class="button-row">${btn('enable-workspace', 'Save\
 securely', 'button primary')}${btn('close-panel', storageConsent ? 'Keep current setting' : 'Continue in this tab', 'button\
 secondary')}${btn('legacy-migration', 'Review older browser records', 'button secondary')}${storageConsent ? btn('delete-workspace', 'Delete saved\
 workspace', 'button danger') : ''}</div><p id="workspace-error" role="alert"></p>`
  );
}
function residentReady() {
  return (
    residentAccess.phase === 'ready' && residentAccess.entered && !privateLocked
  );
}
function rememberDocumentSelection(event) {
  const input = event.target;
  if (
    !event.isTrusted ||
    !authBusy ||
    !residentAccess.entered ||
    !['checking', 'loading'].includes(residentAccess.phase) ||
    !residentAccess.identityScope ||
    residentAccess.identityScope !== workspaceStore.identityScope ||
    input !== $('#document-file') ||
    !input.isConnected ||
    input.type !== 'file' ||
    input.files?.length !== 1
  )
    return;
  residentAccess.documentSelection = {
    input,
    file: input.files[0],
    identityScope: residentAccess.identityScope,
    epoch: authEpoch,
    councilId: state.council
  };
}
function resumeVerifiedDocumentSelection(epoch) {
  const selection = residentAccess.documentSelection;
  delete residentAccess.documentSelection;
  if (!selection) return;
  const {input, file} = selection;
  if (
    residentReady() &&
    !storageLoading &&
    !authBusy &&
    epoch === authEpoch &&
    selection.epoch === epoch &&
    selection.identityScope === residentAccess.identityScope &&
    selection.identityScope === workspaceStore.identityScope &&
    selection.councilId === state.council &&
    input.isConnected &&
    input === $('#document-file') &&
    $('#dialog').open &&
    input.files?.length === 1 &&
    input.files[0] === file
  ) {
    // Resume only local document decoding from the resident's native selection.
    input.dispatchEvent(new Event('change', {bubbles: true}));
  } else if (input.isConnected && input.files?.[0] === file) {
    input.value = '';
  }
}
function lockResidentView() {
  privateLocked = true;
  invalidateHelper();
  if (initialised) {
    quarantinedDialog ||= $('#dialog').open;
    close();
    render();
  }
}
function signOutLocally(session = {}, initialGate = false) {
  authEpoch++;
  authBusy = false;
  workspaceStore.reset('sign-out');
  clearResidentSession({initialGate});
  residentAccess.authAvailable = session.authAvailable === true;
  residentAccess.authMode = session.authMode;
  residentAccess.phase = 'signed-out';
  render();
}
async function checkResidentAccess({
  open = residentAccess.entered,
  recheck = false
} = {}) {
  if (authBusy || storageBusy) return;
  delete residentAccess.documentSelection;
  let epoch = ++authEpoch;
  const previousScope = residentAccess.identityScope;
  const initialGate = !previousScope && !workspaceStore.identityScope && !residentAccess.entered;
  authBusy = true;
  residentAccess.phase = 'checking';
  lockResidentView();
  try {
    const response = await fetch('/api/session', {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000)
    });
    if (epoch !== authEpoch) return;
    if (response.status === 401) {
      signOutLocally({}, initialGate);
      return;
    }
    if (!response.ok) throw new Error('Session unavailable');
    const session = await response.json();
    if (epoch !== authEpoch) return;
    if (session.authenticated === false) {
      signOutLocally(session, initialGate);
      return;
    }
    if (
      session.authenticated !== true ||
      !/^([a-f0-9]{64})$/.test(session.identityScope || '')
    )
      throw new Error('Session unavailable');
    if (previousScope && previousScope !== session.identityScope) {
      workspaceStore.reset('identity-changed');
      clearResidentSession();
      epoch = authEpoch;
      open = false;
    }
    residentAccess.identityScope = session.identityScope;
    residentAccess.authAvailable = session.authAvailable === true;
    residentAccess.authMode = session.authMode;
    if (!open) {
      residentAccess.phase = 'welcome';
      return;
    }
    residentAccess.entered = true;
    residentAccess.phase = 'loading';
    const loaded = await loadWorkspace(recheck, session.identityScope);
    if (epoch !== authEpoch) return;
    if (!loaded) {
      if (residentAccess.phase !== 'signed-out') residentAccess.phase = 'error';
      lockResidentView();
      return;
    }
    residentAccess.identityScope = session.identityScope;
    residentAccess.entered = true;
    residentAccess.phase =
      storageConsent || initialSavingChosen ? 'ready' : 'choice';
    if (residentAccess.phase === 'ready') snapshot.load();
  } catch {
    if (epoch === authEpoch) {
      residentAccess.phase = 'error';
      lockResidentView();
    }
  } finally {
    if (epoch === authEpoch) {
      authBusy = false;
      storageLoading = false;
      render();
      resumeVerifiedDocumentSelection(epoch);
    }
  }
}
async function chooseInitialSaving(consent) {
  if (residentAccess.phase !== 'choice' || authBusy || storageBusy) return;
  if (!consent) {
    initialSavingChosen = true;
    residentAccess.phase = 'ready';
    privateLocked = false;
    render();
    snapshot.load();
    return;
  }
  storageBusy = true;
  render();
  const scope = residentAccess.identityScope,
    epoch = authEpoch;
  try {
    const result = await workspaceStore.save(structuredClone(state), {
      storageConsent: true
    });
    if (
      epoch !== authEpoch ||
      scope !== residentAccess.identityScope ||
      result.identityScope !== scope
    )
      return;
    storageConsent = result.storageConsent === true;
    if (!storageConsent) throw new Error('Saving was not confirmed.');
    initialSavingChosen = true;
    storageWarning = '';
    residentAccess.phase = 'ready';
    privateLocked = false;
    render();
    snapshot.load();
  } catch (error) {
    if (epoch === authEpoch) {
      storageWarning =
        error.message || 'Saving failed. Retry, or continue without saving.';
      if (!workspaceStore.identityScope) residentAccess.phase = 'signed-out';
    }
  } finally {
    storageBusy = false;
    render();
  }
}
function renderResidentGate() {
  const phase = residentAccess.phase;
  for (const selector of ['.topbar', '.sidebar']) {
    const surface = $(selector);
    if (surface) {
      surface.hidden = phase !== 'ready';
      surface.inert = phase !== 'ready' || privateLocked || storageBusy;
    }
  }
  $('.app-shell')?.classList.toggle('auth-gated', phase !== 'ready');
  if (phase === 'ready') return false;
  const signInLink = '<a class="button primary" data-borough-auth href="/auth/start" target="_top">Sign in to Councilo</a>',
    switchAccount = '<button type="submit" form="borough-logout" class="button secondary">Use a different account</button>',
    freeCheck = '<a class="button secondary" data-borough-auth href="/free-check.html" target="_top">Try the free check without an account</a>';
  let title = 'Checking your Councilo sign-in',
    body = 'Your private workspace stays hidden while we check your session.',
    actions = '';
  if (phase === 'signed-out') {
    title = residentAccess.authAvailable ? 'Sign in to Councilo' : 'Account sign-in is not available yet';
    body = residentAccess.authAvailable
      ? 'Use Councilo’s sign-in provider to open your own workspace. No ChatGPT account is needed. Saving details and agent access are separate choices.'
      : 'Councilo’s account sign-in has not been set up for this app. You can still use the free check without an account.';
    actions = (residentAccess.authAvailable ? signInLink : '') + freeCheck;
  }
  if (phase === 'welcome') {
    title = 'Your private Councilo workspace';
    body =
      'You are signed in to Councilo. Open the workspace for this account, or switch accounts first. Council accounts have a separate sign-in;\
 Councilo does not\
 store council passwords.';
    actions =
      btn('auth-open', residentAccess.authMode === 'synthetic-demo' ? 'Open demo workspace' : 'Open my workspace', 'button primary') +
      switchAccount;
  }
  if (phase === 'loading') {
    title = 'Opening your private workspace';
    body = 'Checking the saved workspace for this signed-in account.';
  }
  if (phase === 'choice') {
    title = 'Keep your progress for next time';
    body =
      'With your permission, Councilo saves your cases, drafts, household and manual payment records on its encrypted server for this account. The server can\
 decrypt them for you. Agent access and council sign-in are separate choices. Unfinished moving and bill-problem forms save automatically after a short pause.\
 Wait for “Saved” before closing. Other forms still use their Save button.';
    actions =
      btn('auth-save', 'Agree and save my progress', 'button primary') +
      btn('auth-tab', 'Continue without saving') +
      '<p class="form-hint">Without saving, closing or refreshing this tab loses your entries.</p>';
  }
  if (phase === 'error') {
    title = 'We could not verify or open your workspace';
    body =
      'Your private details remain hidden. Any unsaved work already in this tab is kept in memory. Retry to check the same account before continuing.';
    actions =
      btn('auth-retry', 'Retry securely', 'button primary') +
      (residentAccess.authAvailable ? signInLink : '') + freeCheck;
  }
  $('#main-content').innerHTML = `<div class="juice-public">
<header class="juice-container juice-topbar">
      <div class="juice-brand" aria-label="Councilo">
        <svg class="juice-brand-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"\
 aria-hidden="true">
          <path d="M3 10.5L12 3l9 7.5"></path>
          <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"></path>
          <path d="M9.5 21v-6a2.5 2.5 0 0 1 5 0v6"></path>
        </svg>
        <span class="juice-brand-name">Councilo<span>.</span></span>
      </div>
      <div class="juice-borough-pills" aria-label="Supported councils">
        <span class="juice-borough-tag">Newham</span>
        <span class="juice-borough-tag">Southwark</span>
      </div>
    </header>
<div class="juice-container juice-signin-grid">
<section aria-labelledby="hero-heading">
        <span class="juice-eyebrow">Council tax companion</span>
        <h1 id="hero-heading" class="juice-hero-title">Council tax made simple.</h1>
        <p class="juice-hero-lead">Prepare what you need and track your council tax tasks in one private space for Newham and Southwark residents.</p>

        <div class="juice-tasks-grid" aria-label="Three main things residents come to do">
          <article class="juice-task-card">
            <svg class="juice-task-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"\
 stroke-linejoin="round" aria-hidden="true">
              <path d="M5 17h14v-5l-2-5H7l-2 5v5z"></path>
              <circle cx="7.5" cy="17.5" r="2"></circle>
              <circle cx="16.5" cy="17.5" r="2"></circle>
              <path d="M5 12h14"></path>
            </svg>
            <div>
              <h2>Moving</h2>
              <p>Get ready to tell your council when moving in, out or across town.</p>
            </div>
          </article>

          <article class="juice-task-card">
            <svg class="juice-task-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"\
 stroke-linejoin="round" aria-hidden="true">
              <path d="M21 12a8 8 0 0 1-8 8H7l-4 3V12a8 8 0 1 1 18 0z"></path>
              <path d="M10.5 9.5a2 2 0 1 1 2.8 1.8c-.8.4-1.3.9-1.3 1.7"></path>
              <line x1="12" y1="16.5" x2="12.01" y2="16.5"></line>
            </svg>
            <div>
              <h2>Bill problem</h2>
              <p>Gather details to query a bill, missed letter or payment plan.</p>
            </div>
          </article>

          <article class="juice-task-card">
            <svg class="juice-task-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"\
 stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9"></circle>
              <path d="M14.5 9.5a2.5 2.5 0 0 0-5 0v5.5"></path>
              <line x1="8.5" y1="12.5" x2="13.5" y2="12.5"></line>
              <line x1="8.5" y1="15.5" x2="14.5" y2="15.5"></line>
            </svg>
            <div>
              <h2>Pay less</h2>
              <p>Check which discounts or council tax reductions to ask about.</p>
            </div>
          </article>
        </div>

        <aside class="juice-email-banner" aria-label="Switch to email billing">
          <div class="juice-email-banner-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"\
 stroke-linejoin="round">
              <rect x="3" y="5" width="18" height="14" rx="2"></rect>
              <polyline points="3 7 12 13 21 7"></polyline>
            </svg>
          </div>
          <div>
            <h3>Switch to email billing first</h3>
            <p>Missed paper post causes late reminders and extra stress. Councilo helps you prepare your switch to paperless bills with Newham or Southwark.</p>
          </div>
        </aside>
      </section>
<section class="resident-gate juice-signin-card" aria-labelledby="signin-heading"><span class="juice-signin-badge">Private resident account</span><h2\
 id="signin-heading">${esc(title)}</h2><p class="juice-signin-sub">${esc(body)}</p>${phase === 'choice' && storageWarning ? `<p role="alert">\
${esc(storageWarning)}</p>` : ''}<div class="button-row">${actions}</div><p class="form-hint">Councilo sign-in is separate from signing in to your council\
 website. Councilo never asks for your council password and does not submit anything to the council.</p></section>
</div>
</div>`;
  return true;
}
// Capture before feature handlers: no private action can open a panel behind the sign-in gate.
for (const kind of ['click', 'submit', 'change'])
  document.addEventListener(
    kind,
    event => {
      if (kind === 'submit' && event.target.id === 'borough-logout') {
        // Keep private form handlers from cancelling the native logout POST.
        event.stopImmediatePropagation();
        signOutLocally();
        return;
      }
      if (kind === 'click' && event.target.closest?.('button[form="borough-logout"]')) return;
      const authLink = event.target.closest?.('a[data-borough-auth]');
      if (kind === 'click' && authLink) {
        return;
      }
      if (
        kind === 'click' &&
        event.target.closest?.('a.skip-link')?.getAttribute?.('href') ===
          '#main-content'
      )
        return;
      if (residentReady() && !storageLoading) return;
      if (kind === 'change') rememberDocumentSelection(event);
      event.preventDefault();
      event.stopImmediatePropagation();
      if (kind !== 'click') return;
      const action = event.target.closest?.('[data-action]')?.dataset.action;
      if (action === 'auth-open') checkResidentAccess({open: true});
      if (action === 'reload-workspace')
        checkResidentAccess({open: true, recheck: true});
      if (action === 'auth-retry')
        checkResidentAccess({
          open: residentAccess.entered,
          recheck: residentAccess.entered
        });
      if (action === 'auth-save') chooseInitialSaving(true);
      if (action === 'auth-tab') chooseInitialSaving(false);
    },
    {capture: true}
  );
function warnUnsavedWork(event) {
  const formPending = unsavedForm && ($('#dialog').open || quarantinedDialog);
  const tabPending =
    !storageConsent &&
    JSON.stringify(state) !== JSON.stringify(freshState(false));
  if (formPending || tabPending || pendingWorkspaceWrite || storageBusy) {
    event.preventDefault();
    event.returnValue = '';
  }
}
document.addEventListener('input', event => {
  if (
    event.target.closest?.('#dialog-content') &&
    (!event.target.hasAttribute?.('data-form-draft-field') || storageConsent === false) &&
    !event.target.hasAttribute?.('data-specialist-step') &&
    !event.target.hasAttribute?.('data-ephemeral-property') &&
    !event.target.hasAttribute?.('data-ephemeral-care-leaver') &&
    !event.target.hasAttribute?.('data-ephemeral-annexe') &&
    !event.target.hasAttribute?.('data-ephemeral-message-check') &&
    !event.target.hasAttribute?.('data-ephemeral-bill-request')
  )
    unsavedForm = true;
});
window.addEventListener('beforeunload', warnUnsavedWork);
function workspaceFormSignature() {
  return JSON.stringify(
    Array.from(
      $('#dialog-content').querySelectorAll('input,select,textarea')
    ).map(item => ({
      name: item.name || item.id || '',
      value: item.value,
      checked: !!item.checked
    }))
  );
}
async function loadWorkspace(recheck = false, expectedScope = null) {
  if (storageBusy) return;
  storageLoading = true;
  if (initialised) render();
  try {
    const wasLocked = privateLocked,
      pending = pendingWorkspaceWrite;
    const result = await workspaceStore.load({
      recheck: pending ? false : recheck
    });
    if (expectedScope && result.identityScope !== expectedScope) {
      workspaceStore.reset('identity-changed');
      clearResidentSession();
      throw Object.assign(new Error('Session changed'), {status: 409});
    }
    if (result.workspace && !isValidState(result.workspace))
      throw new Error(
        'The saved workspace is invalid. It has not been changed.'
      );
    if (pending && pending.identityScope === result.identityScope) {
      // An uncertain import must be read back before another write or replacing tab-only work.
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
      if (
        pending.formDraft &&
        canonical(result.workspace) === canonical(pending.workspace) &&
        JSON.stringify(state) === pending.sourceState
      ) {
        state = result.workspace;
        storageConsent = true;
        pendingWorkspaceWrite = null;
        storageWarning =
          'Your unfinished draft was saved. Newer typing in this tab is still kept.';
      } else if (
        canonical(result.workspace) === canonical(pending.workspace) &&
        JSON.stringify(state) === pending.sourceState &&
        workspaceFormSignature() === pending.formSignature
      ) {
        state = result.workspace;
        storageConsent = true;
        pendingWorkspaceWrite = null;
        ctrPreparationFlow?.clear();
        registrationFlow?.clear();
        billHistory?.clear();
        household?.clear();
        movingFlow?.clear();
        flatmateLedger?.clear();
        moveRecovery?.clear();
        correspondence?.clear();
        feeReview?.clear();
        affordability?.clear();
        quarantinedDialog = false;
        close();
        storageWarning =
          'Your workspace was saved successfully. The reply had been interrupted.';
      } else if (
        Object.hasOwn(pending, 'expectedRevision') &&
        result.revision === pending.expectedRevision
      ) {
        pendingWorkspaceWrite = null;
        storageWarning =
          'The save did not change your stored workspace. Your draft is still here; you can try saving again.';
      } else {
        storageWarning =
          'The save was not confirmed. Your tab-only work is still here. Keep this draft and compare it with the saved workspace before saving again.';
      }
    } else {
      if (result.workspace && (!recheck || !storageConsent)) {
        state = result.workspace;
        storageConsent = result.storageConsent === true;
      } else if (!result.workspace && storageConsent) {
        state = freshState(false);
        storageConsent = false;
        close();
      }
      storageWarning = '';
    }
    privateLocked = false;
    if (initialised) {
      $('#dialog').style.visibility = '';
      $('#dialog').inert = false;
      if (quarantinedDialog) {
        quarantinedDialog = false;
        $('#dialog').showModal();
      }
    }
    return true;
  } catch (error) {
    if (error.code === 'WORKSPACE_CHANGED') {
      privateLocked = false;
      $('#dialog').style.visibility = '';
      $('#dialog').inert = false;
      if (quarantinedDialog) {
        quarantinedDialog = false;
        $('#dialog').showModal();
      }
    }
    storageWarning =
      error.status === 401
        ? 'Sign in to Councilo to open your private workspace.'
        : error.code === 'WORKSPACE_CHANGED'
          ? 'This workspace changed in another tab. Export unsaved work before choosing Reload workspace.'
          : error.status === 409
            ? 'Your session changed. Choose Reload workspace to open the current account.'
            : 'Your workspace could not be opened. Unsaved work remains hidden in this tab; retry to verify the same account.';
    return error.code === 'WORKSPACE_CHANGED';
  } finally {
    storageLoading = false;
    if (initialised) render();
  }
}
function badge(c) {
  return `<span class="badge ${c.status === 'Done' ? 'success' : c.urgent ? 'danger' : c.status === 'Needs you' ? 'warning' : 'neutral'}">\
${esc(c.status)}</span>`;
}
function caseAction(c) {
  return c.status === 'Done'
    ? 'View case record'
    : c.urgent
      ? 'Review notice and dates'
      : c.type === 'registration'
        ? 'Review first-bill next step'
        : c.type === 'paperless'
          ? 'Review email-billing progress'
          : c.status === 'Awaiting council'
            ? 'Review reply or add a contact note'
            : 'Continue this case';
}
function caseCard(c) {
  const noticeSummary = noticeCaseSummary(c, {councilId: state.council});
  const timing = c.ombudsmanPreparation ? ombudsmanTiming(state.council, c.ombudsmanPreparation.awarenessDate) : null;
  return `<article class="case-card"><div class="case-header"><div><h3>${esc(c.title)}</h3></div>${badge(c)}</div>
<p>${esc(c.correspondence?.nextAction || caseAction(c))}</p>
<div class="button-row">${btn('case', caseAction(c), 'button primary small', `data-id="${esc(c.id)}"`)}
${btn('case-reply', 'Record a reply', 'button secondary small', `data-id="${esc(c.id)}"`)}
${btn('case-tools', 'More help', 'button ghost small', `data-id="${esc(c.id)}"`)}</div>
<p class="muted">${c.due ? `${esc(caseDateLabel(c))} · ${date(c.due)}` : c.urgent ? 'Check the deadline on your notice now.' :
  c.status === 'Done' ? 'Completed case record' : 'No check date set.'}</p>
${noticeSummary ? `<details><summary>Notice dates and important details</summary><p style="white-space:pre-wrap">${esc(noticeSummary)}</p></details>` : ''}
${timing ? `<details><summary>Ombudsman timing</summary><p>${esc(timing.milestone || '')} ${esc(timing.message)}</p></details>` : ''}</article>`;
}
function caseTools(id) {
  const item = account().cases.find(value => value.id === id);
  if (!item) return;
  const actions = [
    ['case', 'Back to case'], ['case-proof', 'Review notification or payment proof'],
    ['arrangement-comparison', 'Check payments against an arrangement'], ['hardship-request', 'Ask about hardship help'],
    ['support-overpayment', 'Check a Council Tax Reduction overpayment'], ['discount-removal', 'Check a removed discount'],
    ['overlap-bills', 'Compare bills for two homes'], ['previous-occupier', 'Letter for a previous occupier'],
    ['bereavement-request', 'Bereavement help'], ['ombudsman-timing', 'Check Ombudsman timing'],
    ['complaint-draft', 'Prepare a service complaint'], ['call-import', 'Import a call recording'], ['case-pack', 'Export this case']
  ];
  if (item.type === 'pending-band') actions.push(['pending-band', 'Update pending-band enquiry']);
  if (item.type === 'payment-request') actions.push(['bill-request', 'Review instalment request']);
  modal('More help: ' + item.title, '<p>Choose the help you need for this case.</p><div class="button-row">' +
    actions.map(([action, label]) => btn(esc(action), esc(label), 'button secondary', `data-id="${esc(id)}"`)).join('') + '</div>');
}
function needsHouseholdSetup() {
  const a = account(),
    p = a.profile;
  return (
    !a.cases.length &&
    !a.payments.length &&
    !p.household &&
    p.tenure === 'unknown' &&
    !p.registrationStatus &&
    !p.referenceReady
  );
}
function nextStep() {
  const a = account(),
    p = a.profile;
  if (a.cases.some(c => c.urgent && c.status !== 'Done')) return null;
  if (needsHouseholdSetup() && !snapshot.hasReading)
    return {
      title: 'What do you need help with?',
      body: 'Choose your council to get started, or pick a task below. You can prepare a task without a council account number.',
      action: 'setup',
      label: 'Choose my council'
    };
  if (!p.referenceReady && !snapshot.hasReading)
    return p.registrationStatus === 'waiting-for-bill'
      ? {
          title: 'Waiting for your first bill?',
          body: 'Keep your council acknowledgement and check your post. Record when you will check again, or add the bill when it arrives.',
          action: 'registration',
          label: 'Review my first-bill progress'
        }
      : {
          title: 'No council tax reference yet?',
          body: 'If you have moved, start with registration. If you have already registered, record that you are waiting for the first bill.',
          action: 'registration',
          label: 'Check registration and first bill'
        };
  if (p.paperless === 'Requested')
    return {
      title: 'Have your email bills started?',
      body: 'Keep this request open until a confirmation or first email bill arrives. Continue checking your post.',
      action: 'paperless',
      label: 'Update email-billing progress'
    };
  if (p.paperless !== 'Confirmed')
    return {
      title: 'Get your bills by email',
      body: 'Check the council requirements, then record your request. Opening the council page does not switch billing on.',
      action: 'paperless',
      label: 'Review email-billing steps'
    };
  return {
    title: 'Keep track of what happens next',
    body: 'Return to an open case, record a reply or review a new letter. Continue checking your post even with email billing.',
    action: 'view-cases',
    label: 'Review my cases'
  };
}
function recordLabel(noun = 'changes') {
  return storageConsent ? `Save ${noun} securely` : `Keep ${noun} in this tab`;
}
function heading(title, subtitle, actions = '') {
  return `<div class="page-heading"><div><p class="eyebrow">YOUR ${esc(council().name.toUpperCase())} WORKSPACE</p><h1>${title}</h1><p class="muted">\
${subtitle}</p></div>${actions}</div>`;
}
function render() {
  if (renderResidentGate()) return;
  if (accountRoutePending && !storageLoading && !storageBusy) {
    accountRoutePending = false;
    queueMicrotask(restoreAccountRoute);
  }
  for (const selector of ['.topbar', '.sidebar']) {
    const surface = $(selector);
    if (surface) surface.inert = privateLocked || storageBusy;
  }
  $('#council-select').value = state.council;
  document.querySelectorAll('[data-view]').forEach(el => {
    el.classList.toggle('active', el.dataset.view === view);
    if (el.dataset.view === view) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  if (privateLocked) {
    $('#main-content').innerHTML =
      `<div class="notice warning" role="alert"><h1>Reconnect to view your workspace</h1><p>Your session could not be checked. Unsaved work remains in memory\
 and is hidden until the same account is verified. It has not been discarded or saved.</p>${btn('reload-workspace', 'Reconnect securely', 'button\
 primary')}</div>`;
    return;
  }
  const banner = `${state.demo ? `<div class="demo-banner"><span><strong>Sample workspace.</strong> No sample entry is a council bill.</span>\
${btn('setup', 'Set up my workspace', 'button ghost small')}</div>` : `<div class="demo-banner"><span><strong>${storageLoading ? 'Loading your\
 workspace…' : storageConsent ? 'Saved to your Councilo account.' : 'This tab only — not saved.'}</strong> ${storageConsent ? 'Only saved changes will be here\
 next time.' : 'Save your progress to keep it after closing this tab.'}</span>${btn('workspace-settings', 'Saving options', 'button ghost small')}</div>\
`}${storageWarning ? `<div class="notice warning" role="alert">${esc(storageWarning)} ${btn('export', 'Export current entries', 'button secondary small')}\
 ${btn('reload-workspace', 'Reload workspace', 'button secondary small')}</div>` : ''}`;
  $('#main-content').innerHTML =
    banner +
    {
      overview: overview,
      cases: casesView,
      payments: paymentsView,
      guide: guideView
    }[view]();
}
function unreportedMoveOuts(moves, now = today()) {
  return (moves || []).filter(
    move =>
      move.details.moveOutDate &&
      move.details.moveOutDate <= now &&
      !move.legs.outgoing.entries.length
  );
}
function discountSetupCard() {
  const profile = account().profile,
    saved = profile.household;
  if (
    residentAccess.discountSetupSkipped?.has(state.council) ||
    (saved &&
      saved.members.length === profile.adults &&
      saved.tenure === profile.tenure &&
      saved.reviewedSignature ===
        householdSignature(saved.tenure, saved.members))
  )
    return '';
  return (
    '<section class="home-email" aria-label="Optional discount check">' +
    '<div><h2>Could you pay less?</h2><p>Check discounts and support with a few optional questions. ' +
    'Nothing is sent to your council.</p></div><div class="button-row">' +
    btn('discount-setup', 'Check discounts', 'button primary') +
    btn('skip-discount-setup', 'Skip for now', 'button ghost') +
    '</div><details><summary>Other optional discount checks</summary>' +
    btn('care-leaver', 'Have you left care?', 'button secondary') +
    btn('annexe-discount', 'Is there an annexe?', 'button secondary') +
    '</details></section>'
  );
}
function finishDiscountSetup({councilId, identityScope, skipped}) {
  if (
    !residentReady() ||
    councilId !== state.council ||
    identityScope !== workspaceStore.identityScope ||
    typeof skipped !== 'boolean'
  )
    return;
  residentAccess.discountSetupSkipped ||= new Set();
  if (skipped) {
    residentAccess.discountSetupSkipped.add(councilId);
    close();
  } else residentAccess.discountSetupSkipped.delete(councilId);
  render();
}
function overview() {
  const a = account(),
    open = orderedCases(a.cases.filter(c => c.status !== 'Done')),
    urgent = open.filter(c => c.urgent),
    missedMove = unreportedMoveOuts(state.moves)[0],
    paperless = a.profile.paperless;
  const emailTitle =
    paperless === 'Confirmed'
      ? 'Your bills are set to email'
      : paperless === 'Requested'
        ? 'Check your email-billing request'
        : 'Get your bills by email';
  const emailBody =
    paperless === 'Confirmed'
      ? 'Keep checking your post for important notices.'
      : paperless === 'Requested'
        ? 'Keep checking your post until the council confirms email billing.'
        : 'Follow your council’s steps, then record its confirmation. Keep checking your post until it arrives.';
  return (
    heading(
      'What do you need help with?',
      'Council tax help for ' + esc(council().name) + '.'
    ) +
    `${urgent.length ? `<div class="notice danger"><strong>${urgent.length} urgent case${urgent.length > 1 ? 's need' : ' needs'} your attention.</strong><p>\
Use the deadline on your notice. Saving it here does not pause council action.</p>\

${btn('case', 'Review urgent case', 'button primary', `data-id="${esc(urgent[0].id)}"`)}
<details><summary>Notice dates and important details</summary>
<p style="white-space:pre-wrap">${esc(noticeCaseSummary(urgent[0], {councilId: state.council}))}</p></details></div>` : ''}` +
    `${missedMove ? `<div class="notice warning"><strong>Check that you told ${esc(COUNCILS[missedMove.fromCouncil].name)} you moved out.</strong><p>Your saved\
 move-out date is ${date(missedMove.details.moveOutDate)}. No report is recorded here; the council may still need it.</p>${btn('resume-move', 'Check my\
 move-out report', 'button primary', `data-id="${esc(missedMove.id)}"`)}</div>` : ''}` +
    `<section class="home-start" aria-label="Choose your task"><div class="home-task-grid">${[
      ['move', 'Moving', 'Move in, move out or change address.', 'lavender'],
      [
        'resolve-issue',
        'Bill problem',
        'Understand a letter, question a charge or chase a reply.',
        'peach'
      ],
      [
        'discount',
        'Pay less',
        'Check discounts and help with council tax.',
        'mint'
      ]
    ]
      .map(
        ([id, title, body, color]) =>
          `<button class="action-card home-task" data-action="${id}"><span class="icon-tile ${color}" aria-hidden="true">${icons[id] || icons.letter}</span>\
<span><h2>${title}</h2><p>${body}</p></span></button>`
      )
      .join('')}</div></section>` +
    `<section class="home-email" aria-label="Email billing"><div><h2>${emailTitle}</h2><p>${emailBody}</p></div>\
${btn('paperless', paperless === 'Confirmed' ? 'Review email billing' : paperless === 'Requested' ? 'Check my request' : 'Set up email billing', 'button\
 primary')}</section>` +
    discountSetupCard() +
    `${open.length ? `<section class="home-cases"><div class="section-heading"><h2>Continue where you left off</h2>${btn('view-cases', 'All cases', 'button\
 ghost small')}</div><div class="case-list">${open.slice(0, 2).map(caseCard).join('')}</div></section>` : ''}` +
    `${snapshot.hasReading ? snapshot.render() : ''}` +
    `<section class="card home-tools"><div class="card-body"><h2>Bills and payments</h2><div class="button-row">${btn('documents', 'Add or view a\
 bill')}${link(council().payment || council().hub, 'Pay on the council website')}<button type="button" class="button secondary" data-view="payments">Payment\
 dates and records</button>${btn('connect-account', 'Open my council account')}</div><p class="form-hint">Your council account has its own sign-in. Councilo\
 does not take payments.</p>${!a.profile.referenceReady ? btn('registration', 'No account number or first bill yet?', 'button\
 ghost') + btn('cost-estimate', 'Estimate before my bill', 'button ghost') : ''}</div></section>` +
    `<section class="home-support"><h2>Need help paying?</h2><p>Find council support or prepare an enquiry about an unaffordable payment plan.</p>\
${btn('help', 'See help with payments', 'button secondary')}</section>` +
    `<details class="home-details"><summary>More options and desktop help</summary><p>You can use Councilo on your phone: prepare a task, open the official\
 council form, then record what happened. No extension is needed for these steps.</p><div class="button-row">${link(council().moving, 'Open council moving\
 form')}${link(council().discounts, 'Open council discount guidance')}${link(council().hub, 'All council tax services')}${btn('council-agent', 'Optional\
 desktop form helper')}${council().id === 'newham' ? btn('refresh-newham-account', 'Desktop helper: read Newham\
 account') + btn('capture-newham-bills', 'Desktop helper: read Newham bills') : ''}</div><p class="form-hint">The desktop helper needs a compatible browser\
 extension and your council sign-in. Review every form before submitting it yourself.</p></details>`
  );
}
function casesView() {
  return (
    heading(
      'Your cases, all together.',
      'Save a deadline, keep a note, and know what happens next.',
      `<div class="button-row">${btn('resolve-issue', 'Start a case', 'button primary')}
${btn('move-recovery', 'Charged after moving out?', 'button secondary')}</div>`
    ) +
    `<details class="card"><summary>Other case types and tools</summary><div class="button-row">${[
      ['fee-review', 'Check added fees'], ['affordability', 'Cannot afford the offered plan?'],
      ['ctr-progress', 'Track a reduction review or appeal'], ['discount-maintenance', 'Manage an existing discount'],
      ['property-premium', 'Empty or second-home premium'], ['evidence-checklist', 'Evidence the council requested'],
      ['student-certificates', 'Student certificates'], ['specialist-discount', 'Specialist discount checklist'],
      ['landlord-report', 'Landlord report unanswered?'], ['dispute-route', 'Review or complaint route'], ['new-case', 'Other case']
    ].map(([action, label]) => btn(action, label)).join('')}</div></details>
<details><summary>Case reminders</summary><p>Saving a case date does not enable notifications. Choose case reminders in this\
 device’s reminder settings, then send a test\
 notification to check delivery. ${btn('payment-reminders', 'Open reminder settings', 'button secondary small')}</p></details><div class="case-list">\
${orderedCases(account().cases).map(caseCard).join('') || `<div class="empty-state"><h2>No cases yet</h2><p>Choose a starting point. Nothing is sent to the\
 council when you create a case.</p><div class="button-row">${btn('resolve-issue', 'A letter or unanswered question', 'button\
 secondary')}${btn('registration', 'Registration or first bill', 'button secondary')}${btn('discount', 'Household or discount question', 'button\
 secondary')}</div></div>`}</div>`
  );
}
function paymentsView() {
  const a = account(),
    list = [...a.payments].sort((a, b) => a.date.localeCompare(b.date));
  return (
    heading(
      'Your instalment notes',
      'Copy amounts and dates from your bill. This screen does not take payments.',
      btn('payment', 'Record an instalment', 'button primary') +
        '<details><summary>Refunds and payment problems</summary><div class="button-row">' +
        btn('refund', 'Review or track a refund') +
        btn('bill-history', 'Compare provisional / revised bills') +
        btn('payment-date', 'Payment date clashes with payday?') +
        btn('arrears-timeline', 'Understand older arrears') +
        btn('cost-estimate', 'Estimate before my bill') +
        btn('bill-request', 'Ask for twelve instalments') +
        btn('pending-band', 'New home still waiting for a band?') + '</div></details>'
    ) +
    snapshot.render() +
    `<div class="notice">This is a manual tracker, not a bank or council connection. “Recorded as paid” does not confirm the council has received it.</div>\
<section class="card"><p class="form-hint">On a small screen, scroll sideways in the table to see every column.</p><div class="table-wrap" role="region"\
 aria-label="Manual instalment records — scroll for all columns" tabindex="0"><table><thead><tr><th>Due date</th><th>Tax year</th><th>Amount</th><th>\
Status</th><th>Your record</th></tr></thead><tbody>${list.map(p => `<tr><td>${date(p.date)}<small class="muted">${esc(p.note)}</small></td><td>\
${esc(p.year)}</td><td><strong>${money(p.amount)}</strong></td><td><span class="badge ${p.paid ? 'success' : p.date < today() ? 'danger' : 'neutral'}">\
${p.paid ? 'Recorded as paid' : p.date < today() ? 'Past scheduled date' : 'Scheduled ahead'}</span></td><td>${btn('toggle-payment', p.paid ? 'Undo\
 paid' : 'Mark paid', 'button secondary small', `data-id="${esc(p.id)}"`)}${btn('payment-receipt', p.receipt ? 'Review linked receipt' : 'Link a\
 receipt', 'button secondary small', `data-id="${esc(p.id)}"`)}</td></tr>`).join('') || `<tr><td colspan="5"><p>No manual instalments recorded. Use a bill or\
 council reading to check what is due.</p>${btn('payment', 'Record an instalment from my bill', 'button secondary')}${btn('documents', 'Add or view a\
 bill', 'button secondary')}</td></tr>`}</tbody></table></div></section><details class="card"><summary>Private flatmate\
 ledger</summary><div class="card-body"><p>Keep\
 agreed shares and contributions in your own workspace. These private records do not change the council bill or decide who is liable. Sharing is\
 unavailable.</p><p>${(a.ledgers || []).length} ledger(s) for ${esc(council().name)}.</p>${btn('flatmate-ledger', 'Open private ledger', 'button\
 secondary')}</div></details>`
  );
}
function sourceGuidance({paymentOnly = false} = {}) {
  const c = council(),
    topics = Object.entries(c.guidanceTopics || {})
      .filter(
        ([key]) =>
          !paymentOnly || ['fees', 'appeals', 'complaints'].includes(key)
      )
      .map(([, value]) => value),
    records = [...topics, ...Object.values(c.supportOptions || {})];
  if (!records.length) return '';
  const payment = paymentReviewGuidance(c, {asOf: today()});
  return `<section class="card"><div class="card-body"><h2>Check the route and its limits</h2><aside class="notice" aria-label="Payments during a challenge">\
<strong>Payments while a decision is reviewed</strong>${payment.paragraphs.map(text => `<p>${esc(text)}</p>`).join('')}<div class="button-row">\
${payment.routes.map(route => link(route.url, route.label)).join('')}</div></aside>${records
    .map(record => {
      const status = guidanceStatus(record),
        labels = {
          current: 'Checked guidance',
          conflict: 'Check the amount or rule with your council',
          closed: 'Closed route',
          unverified: 'Availability unverified',
          'needs-review': 'Source review needed'
        };
      return `<details><summary>${esc(record.title)} — ${labels[status.state]}</summary><p>${esc(status.applicability)}</p><p>${esc(record.note)}</p>\
${status.messages.map(message => `<p class="notice warning">${esc(message)}</p>`).join('')}<p class="muted">Checked ${date(status.checked)} · Source review due\
 ${date(status.reviewAfter)}. This is not a resident deadline.</p>${record.url ? link(record.url, status.availability === 'closed' ? 'Read the closure\
 notice' : 'Read official information') : ''}${record.fallback ? link(record.fallback.url, record.fallback.label) : ''}${record.fallback?.telephone ? `<p>\
Contact: ${esc(record.fallback.telephone)}</p>` : ''}<ul>${[
        ...(record.sources || []),
        ...(record.conflicts || []).flatMap(conflict => conflict.sources || [])
      ]
        .filter(
          (source, index, all) =>
            all.findIndex(other => other.url === source.url) === index
        )
        .map(
          source => `<li>${link(source.url, source.title, 'text-link')}</li>`
        )
        .join('')}</ul></details>`;
    })
    .join('')}</div></section>`;
}
function councilPaymentGuidance() {
  const guidance = council().paymentHelpGuidance;
  if (!guidance) return '';
  return `<section><h3>Help from ${esc(council().name)}</h3><p class="muted">Sources checked ${date(guidance.checked)}. Check the current council page and your\
 own notice.</p>${guidance.warning ? `<div class="notice warning">${esc(guidance.warning)}</div>` : ''}${(guidance.sections || []).map(item => `<details>\
<summary>${esc(item.title)}</summary><p>${esc(item.body)}</p>${item.url ? link(item.url, item.label || 'Read the council guidance') : ''}</details>\
`).join('')}${guidance.telephone ? `<p>Council contact: ${esc(guidance.telephone)}</p>` : ''}</section>`;
}
function councilRouteDirectory() {
  const directory = council().officialRouteDirectory;
  if (!directory) return '';
  return `<section class="card"><div class="card-body"><h2>More council tax routes</h2><p class="muted">Checked ${date(directory.checked)}. These links open\
 official services; Councilo does not submit a request for you.</p><ul class="source-links">${directory.items.map(item => `<li>\
${link(item.url, item.label, 'text-link')}<p>${esc(item.note)} ${item.coverage === 'app-assisted' ? 'Councilo also has preparation\
 tools.' : item.coverage === 'manual' ? 'Complete this on the council site.' : 'Official guidance.'}</p></li>`).join('')}</ul></div></section>`;
}
function guideView() {
  const c = council();
  return (
    heading(
      'The right page. The right context.',
      'Official council guidance, without the hunt.'
    ) +
    `<details><summary>Prepare a request or check a problem</summary><div class="button-row">${btn('property-premium', 'Check an empty or second-home premium')}
${btn('message-check', 'Check a suspicious council message')}
${btn('bill-request', 'Ask for twelve instalments')}
${btn('previous-occupier', 'Letter for a previous occupier?')}
${btn('form-preparation', 'Prepare answers for a council form')}${btn('dispute-route', 'Find the right review or complaint route')}</div></details>\
<div class="notice">Guidance checked 3 December 2026. The\
 council’s current page and your own notice take priority. This app helps you prepare; it cannot decide your liability or entitlement.</div><div\
 class="action-grid">${[
      ['Moving home', c.verifiedRules.moving, c.moving],
      ['Email billing', c.ebillingRequirements.join(' · '), c.ebilling],
      ['Discounts and reductions', GUIDANCE.discount.body, c.discounts],
      ['Help with payments', GUIDANCE.arrears.body, c.help]
    ]
      .map(
        ([title, body, url]) =>
          `<section class="card"><div class="card-body"><h2>${title}</h2>${link(url, 'Read official\
 guidance')}<details><summary>What to check</summary><p>${esc(body)}</p></details></div></section>`
      )
      .join(
        ''
      )}</div><details class="card"><summary>Sources and guidance details</summary><div class="card-body"><ul class="source-links">${c.sources.map(s => `<li>\
${link(s.url, s.title, 'text-link')} <span class="muted">Checked ${date(s.checked)}</span></li>`).join('')}</ul></div>\
${councilRouteDirectory()}${sourceGuidance()}</details><details class="card"><summary>Your workspace and privacy</summary><div\
 class="card-body">${btn('secure-details', 'Manage\
 secure account details', 'button primary')}<p>Only Newham and Southwark are covered. Tracker entries stay in this open tab unless you consent to encrypted\
 server storage. Account details entered in Secure details are stored separately with server-side encryption. Letters and bills has a separate encrypted\
 archive for copies you have redacted and reviewed. Keep passwords, PINs, bank details and health information out of saved records. Old browser records are not\
 read or migrated automatically. Export only your current workspace if you need a backup.</p><div class="button-row">${btn('documents', 'Letters and\
 bills', 'button primary')}${btn('export', 'Export workspace')}${btn('workspace-settings', 'Storage choices', 'button secondary')}</div></div></details>`
  );
}
function setup() {
  modal(
    'Choose your council',
    `<p>Choose your council to sign in. Saving details in Councilo is optional.</p><div class="button-row">${Object.values(
      COUNCILS
    )
      .map(c =>
        btn(
          'choose-council',
          esc(c.name),
          'button primary',
          `data-council="${esc(c.id)}"`
        )
      )
      .join('')}</div>`
  );
}
function setupHousehold() {
  modal(
    'Make this workspace yours',
    `<p>Add your household details. You can save contact details separately in Secure details when you choose. Missing details can be entered on the council\
 website.</p><form id="setup-form" class="form-grid"><input type="hidden" name="council" value="${esc(state.council)}"><p class="full-width">\
${esc(council().name)}</p><label class="field">Adults in the home<input type="number" name="adults" min="1" max="20" value="${esc(account().profile.adults)}"\
 required></label><label class="field full-width">Your housing arrangement<select name="tenure"><option value="unknown">Prefer not to say / decide\
 later</option><option value="tenant">Joint or sole tenancy</option><option value="owner">Owner / occupier</option><option value="individual">Individual room\
 tenancy / unsure who pays</option></select></label><label class="checkbox-field full-width"><input type="checkbox" name="referenceReady"\
 ${account().profile.referenceReady ? 'checked' : ''}> I already have my council tax account reference</label><p class="form-hint full-width">\
${state.demo ? 'Starting removes the sample entries from both council workspaces.' : 'Your existing cases and payments will be kept.'} Household details follow\
 your workspace storage choice.</p><div class="form-actions full-width"><button class="button primary">${state.demo ? 'Start my\
 workspace' : esc(recordLabel('household details'))}</button></div></form>`
  );
  $('#setup-form [name=tenure]').value = state.demo
    ? 'unknown'
    : account().profile.tenure;
}
function linkedDocuments(item) {
  return [
    ...new Set(
      [
        ...(item?.notes || '').matchAll(
          /(?:^|\n)Reviewed document: ([a-f0-9-]{36})(?=\n|$)/gi
        )
      ].map(match => match[1]).concat((item?.noticeFacts || []).map(fact => fact.documentId))
    )
  ];
}
function linkedDocument(item) {
  return linkedDocuments(item)[0] || '';
}
function paperlessStatus() {
  const profile = account().profile;
  if (profile.paperless !== 'Confirmed') return profile.paperless;
  const evidence = account().cases.find(
    item =>
      item.type === 'paperless' &&
      linkedDocument(item) &&
      /(?:^|\n)Reviewed document: [a-f0-9-]{36}\nEvidence kind: paperless\n/i.test(
        item.notes
      )
  );
  return evidence
    ? 'Confirmed by you — document linked'
    : 'Confirmed by you — no document linked';
}
function setPaperlessProgress(status) {
  account().profile.paperless = status;
  let c = account().cases.find(c => c.type === 'paperless');
  if (!c) c = addCase('paperless', 'Switch to email bills');
  c.status =
    status === 'Confirmed'
      ? 'Done'
      : status === 'Requested'
        ? 'Awaiting council'
        : 'Needs you';
  const report = `Resident-reported email billing status: ${status}. No new confirmation document was reviewed in this update.`;
  const previous = c.notes.match(
    /^Resident-reported email billing status: (?:Not requested|Requested|Confirmed)\. No new confirmation document was reviewed in this update\./
  )?.[0];
  const next = previous
    ? c.notes.replace(previous, report)
    : report + (c.notes ? '\n\nPrevious case notes:\n' + c.notes : '');
  if (next.length <= 4000) c.notes = next;
  else if (previous) c.notes = c.notes.slice(previous.length);
  return c;
}
function paperless() {
  const c = council(),
    p = account().profile;
  modal(
    'A simpler way to get your bill',
    `<p>${esc(c.name)} email billing</p><p>${esc(paperlessStatus())}. Councilo has not independently verified the council’s confirmation.</p><div class="notice\
 ${p.referenceReady ? '' : 'warning'}">${p.referenceReady ? 'Have these details ready on the official council website.' : 'No account reference yet? Register\
 your move if needed, then check your post for the bill. Keep this task open until it arrives.'}</div><ol class="step-list">\
${c.ebillingRequirements.map(r => `<li>${esc(r)}</li>`).join('')}</ol><p>${esc(c.postNote)}</p>${c.billingAccess?.pin ? `<p>\
${esc(c.billingAccess.pin.note)}</p>` : ''}<p>${esc(c.billingAccess?.requestNote || 'Opening the page does not request email billing.')}</p><div\
 class="button-row">${link(c.ebilling, 'Open council e-billing')}${link(c.moving, 'Register a move', 'button ghost')}${btn('documents', 'Add or link\
 confirmation evidence', 'button secondary')}${btn('post-check', 'Keep a date to check my post', 'button\
 secondary')}${c.billingAccess?.pin?.requestUrl ? link(c.billingAccess.pin.requestUrl, c.billingAccess.pin.requestLabel, 'button\
 secondary') : ''}${c.billingAccess?.pin ? link(c.billingAccess.pin.url, c.billingAccess.pin.label, 'button\
 secondary') : ''}${c.billingAccess?.missingAccount ? link(c.billingAccess.missingAccount.url, c.billingAccess.missingAccount.label, 'button\
 secondary') : ''}</div><hr><form id="paperless-form"><label class="field">Where have you got to?<select name="status">${['Not\
 requested', 'Requested', 'Confirmed'].map(s => `<option value="${esc(s)}" ${p.paperless === s ? 'selected' : ''}>${s === 'Confirmed' ? 'Confirmed by me (not\
 automatically verified)' : esc(s)}</option>`).join('')}</select></label><p class="form-hint">Choose “Confirmed” only after a confirmation or your first email\
 bill arrives.</p><button class="button primary">${esc(recordLabel('my progress'))}</button></form>`
  );
}
function move() {
  movingFlow.open();
}
function refund() {
  const items = account().cases.filter(item => item.refund);
  if (!items.length) {
    refundFlow.open();
    return;
  }
  modal(
    'Your refund checks',
    `<p>Continue an existing check before starting another request for the same account and tax year.</p>${items.map(item => `<article class="notice"><strong>\
${esc(item.title)}</strong><p>${esc(item.refund.accountReference || 'Account not recorded')} · ${esc(item.refund.taxYear || 'Tax year not recorded')} ·\
 ${esc(item.status)}</p>${btn('resume-refund', 'Continue this refund', 'button secondary', `data-id="${esc(item.id)}"`)}</article>\
`).join('')}${btn('new-refund', 'Start a separate refund check', 'button secondary')}`
  );
}
function discount() {
  household.openSetup();
}
function registration() {
  const existing = account().cases.find(
    item => item.type === 'registration' && item.status !== 'Done'
  );
  registrationFlow.open(existing || null);
}
function ensureRegistration() {
  const p = account().profile;
  if (p.referenceReady) return;
  let c = account().cases.find(
    c => c.type === 'registration' && c.status !== 'Done'
  );
  if (!c)
    c = addCase(
      'registration',
      'Register your move / wait for your first bill'
    );
  if (c.registrationProgress) return c;
  c.status =
    p.registrationStatus === 'waiting-for-bill'
      ? 'Awaiting council'
      : 'Needs you';
  const waiting =
      'You recorded that you registered. Keep your acknowledgement, check your post for the first bill and contact the council if needed. No processing time\
 has been assumed.',
    register =
      'Open the official moving route and register if needed. Only record registration after you complete it and keep the council acknowledgement.',
    next = c.status === 'Awaiting council' ? waiting : register;
  const previous = [waiting, register].find(text => c.notes.includes(text)),
    notes = previous
      ? c.notes.replace(previous, next)
      : next + (c.notes ? '\n\n' + c.notes : '');
  if (notes.length <= 4000) c.notes = notes;
  else if (previous) c.notes = c.notes.replace(previous, '');
  return c;
}
function openArchivedReadings({council: requestedCouncil} = {}) {
  if (
    requestedCouncil !== state.council ||
    privateLocked ||
    storageLoading ||
    !workspaceStore.identityScope
  )
    return false;
  close();
  view = 'payments';
  writeAccountRoute({view});
  render();
  snapshot.openArchive();
  return true;
}
function planArchivedReadingCheck(input) {
  if (
    !input ||
    input.council !== state.council ||
    input.identityScope !== workspaceStore.identityScope ||
    !input.identityScope ||
    privateLocked ||
    storageLoading ||
    storageBusy ||
    pendingWorkspaceWrite
  )
    return false;
  newCase();
  const form = $('#case-form');
  form.elements.title.value =
    `Check old account •••• ${input.accountSuffix} · ${input.taxYear}`.slice(
      0,
      120
    );
  form.elements.notes.value =
    `Historical ${council().name} reading: account •••• ${input.accountSuffix}, tax year ${input.taxYear}, read ${input.retrievedAt}.\nRecorded schedule dates:\
 ${input.scheduledDates.join(', ') || 'None captured'}. These dates do not establish an unpaid balance.\nCheck the latest council statement and confirm whether\
 anything remains to pay. Payment reminders cover the current saved reading only. Choose a personal check date; saving this case does not enable\
 notifications.`.slice(
      0,
      4000
    );
  form.elements.dateKind.value = 'check';
  return true;
}
function newCase() {
  modal(
    'Let’s put it in one place',
    `<form id="case-form" class="form-grid"><label class="field full-width">What do you need help with?<input name="title" maxlength="120" placeholder="e.g. My\
 payment is missing from the bill" required></label><label class="field">Type<select name="type"><option value="query">Billing question</option><option\
 value="reminder">Reminder</option><option value="final-notice">Final notice</option><option value="summons">Summons</option><option value="enforcement">\
Enforcement / liability order</option><option value="refund">Refund</option><option value="other">Something else</option></select></label><label class="field">\
Date copied from notice / next check<input name="due" type="date" min="2000-01-01" max="2100-12-31"></label><label class="field">What does this date\
 mean?<select name="dateKind"><option value="check">My next check</option><option value="notice">Deadline on my notice</option><option value="hearing">Hearing\
 date on my notice</option></select></label><label class="field full-width">Notes<textarea name="notes" maxlength="4000" placeholder="What happened? What\
 evidence do you have? Leave out sensitive details."></textarea></label><p class="form-hint full-width">For an urgent notice, use the exact date printed on the\
 letter. Do not wait for an app reminder.</p><div class="form-actions full-width"><button class="button primary">${esc(recordLabel('case'))}</button></div>\
</form>`
  );
}
function openCase(id) {
  const c = account().cases.find(c => c.id === id);
  if (!c) return;
  if (!restoringAccountRoute) writeAccountRoute({view: 'cases', councilId: state.council, caseId: id});
  if (c.type === 'arrears-timeline') {
    arrearsTimeline.open(c);
    return;
  }
  if (c.type === 'evidence-checklist') {
    evidenceChecklist.open(c);
    return;
  }
  if (c.type === 'payment-date') {
    paymentChange.open(c);
    return;
  }
  if (c.type === 'property-premium') {
    premiumFlow.open(c);
    return;
  }
  if (c.type === 'ctr-preparation') {
    ctrPreparationFlow.open(c);
    return;
  }
  if (c.type === 'landlord-report') {
    landlordReportFlow.open(c);
    return;
  }
  if (c.type === 'registration') {
    registrationFlow.open(c);
    return;
  }
  if (c.type === 'household-progress') {
    household.openProgress(c);
    return;
  }
  if (c.type === 'bill-history') {
    billHistory.open(c);
    return;
  }
  if (c.type === 'affordability') {
    affordability.open(c);
    return;
  }
  if (c.type === 'fee-review') {
    feeReview.open(c);
    return;
  }
  if (c.moveRecovery) {
    moveRecovery.open(c);
    return;
  }
  if (c.refund) {
    refundFlow.open(c);
    return;
  }
  const linkedMove = (state.moves || []).find(item =>
    id.startsWith('move:' + item.id + ':')
  );
  if (linkedMove) {
    movingFlow.open(linkedMove.id);
    return;
  }
  if (c.issue) {
    issueFlow.openCase(c);
    return;
  }
  const route =
    c.type === 'move'
      ? council().moving
      : c.type === 'discount'
        ? council().discounts
        : c.type === 'paperless'
          ? council().ebilling
          : c.type === 'refund'
            ? council().hub
            : c.type === 'support'
              ? council().supportGuidance?.url || council().help
              : c.type === 'household-review'
                ? council().discounts
                : council().contact;
  modal(
    c.title,
    `<div class="case-save-bar"><button type="submit" form="case-edit-form" class="button primary">${esc(recordLabel())}</button>\
<span>Save before closing this case.</span></div>\
${c.urgent ? `<div class="notice danger"><strong>Act on your notice now.</strong><p>${esc(GUIDANCE.arrears.body)}</p>${link(council().help, 'Council\
 payment support')}${link(GUIDANCE.arrears.url, 'GOV.UK arrears guidance', 'button ghost')}</div>` : ''}<p class="muted">${esc(council().name)} ·\
 ${esc(c.type)}</p><p class="notice" style="white-space:pre-wrap">\
${esc(noticeCaseSummary(c, {councilId: state.council}))}</p>\
<form id="case-edit-form" data-id="${esc(id)}" class="form-grid">\
<label class="field">Status<select name="status">\
${STATUSES.map(s => `<option ${c.status === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label><label class="field">\
${esc(caseDateLabel(c))}<input name="due" type="date" min="2000-01-01" max="2100-12-31" value="${esc(c.due)}"></label><label class="field full-width">Your\
 notes and checklist<textarea name="notes" maxlength="4000" rows="7">${esc(c.notes)}</textarea></label><label class="field full-width">Add a contact\
 note<textarea name="log" maxlength="2000" placeholder="e.g. Called today; they asked for proof of my moving date."></textarea></label><p class="form-hint\
 full-width">Only mark submitted after you complete the council form yourself. A local status change sends nothing.</p><div class="form-actions full-width">\
<button class="button primary">${esc(recordLabel())}</button>${linkedDocuments(
      c
    )
      .map((id, index) =>
        btn(
          'view-document',
          `View linked redacted document ${esc(index + 1)}`,
          'button secondary',
          `data-id="${esc(id)}"`
        )
      )
      .join(
        ''
      )}${c.type === 'registration' ? btn('registration', 'Update registration / first-bill progress', 'button\
 secondary') : c.type === 'paperless' ? btn('paperless', 'Update email-billing progress', 'button secondary') : ''}${link(route, 'Open official council\
 page')}${['discount', 'household-review', 'support'].includes(c.type) ? btn('discount', 'Review household and support routes', 'button\
 secondary') : ''}${btn('draft', 'Prepare a message', 'button ghost', `data-id="${esc(id)}"`)}</div></form><h3>Contact history</h3><div class="timeline">\
${c.logs.map(l => `<div class="timeline-item"><div class="timeline-content"><strong>${esc(date(l.date))}</strong><p style="white-space:pre-wrap">\
${esc(l.text)}</p></div></div>`).join('') || '<p class="muted">No contact notes yet. Keep a record when you speak to the council.</p>'}</div>`
  );
}
function payment() {
  modal(
    'Record an instalment from your bill',
    `<form id="payment-form" class="form-grid"><label class="field">Amount (£)<input name="amount" type="number" min="0.01" max="1000000" step="0.01" required>\
</label><label class="field">Due date<input name="date" type="date" min="2000-01-01" max="2100-12-31" required></label><label class="field">Tax year<input\
 name="year" value="${esc(taxYearForDate(today()))}" pattern="[0-9]{4}/[0-9]{2}" maxlength="7" required></label><label class="field">Description<input\
 name="note" maxlength="120" placeholder="e.g. December instalment"></label><label class="checkbox-field full-width"><input type="checkbox" name="paid"> I have\
 already paid this instalment</label><p class="form-hint full-width">Copy the actual bill amount. Do not include bank details or a payment card.</p><div\
 class="form-actions full-width"><button class="button primary">${esc(recordLabel('instalment'))}</button></div></form>`
  );
}
function addCase(
  type,
  title,
  notes = '',
  due = '',
  urgent = false,
  id = state.council
) {
  const c = {
    id: uid(),
    type,
    title,
    notes,
    due,
    urgent,
    status: 'Draft',
    logs: []
  };
  state.accounts[id].cases.unshift(c);
  return c;
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type}));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function draft(id) {
  const c = account().cases.find(c => c.id === id);
  if (!c) return;
  if (c.type === 'arrears-timeline') {
    arrearsTimeline.open(c);
    return;
  }
  if (c.type === 'evidence-checklist') {
    evidenceChecklist.open(c);
    return;
  }
  if (c.type === 'payment-date') {
    paymentChange.open(c);
    return;
  }
  if (c.type === 'property-premium') {
    premiumFlow.open(c);
    return;
  }
  if (c.type === 'ctr-preparation') {
    ctrPreparationFlow.open(c);
    return;
  }
  if (c.type === 'landlord-report') {
    landlordReportFlow.open(c);
    return;
  }
  if (c.type === 'registration') {
    registrationFlow.open(c);
    return;
  }
  if (c.type === 'household-progress') {
    household.openProgress(c);
    return;
  }
  if (c.type === 'bill-history') {
    billHistory.open(c);
    return;
  }
  if (c.type === 'affordability') {
    affordability.open(c);
    return;
  }
  if (c.type === 'fee-review') {
    feeReview.open(c);
    return;
  }
  if (c.issue) {
    issueFlow.openCase(c);
    return;
  }
  modal(
    'A draft you control',
    `<p>Fill every bracketed field, check the facts, and remove anything that does not apply. This message is not sent automatically.</p><label class="field">\
Message<textarea id="draft-text" rows="12">${esc(`Subject: ${c.title}\n\nDear ${council().name} Council Tax team,\n\nPlease help me with the following\
 query.\n\n[Explain what happened, including relevant dates.]\n\n[State the outcome you are asking for.]\n\n[Add your council tax reference and address only\
 when sending through the council’s official channel.]\n\nPlease confirm receipt and let me know the next steps.\n\nKind regards,\n[Your name]`)}</textarea>\
</label><div class="button-row">${btn('copy-draft', 'Copy draft', 'button primary')}${btn('download-draft', 'Download text')}${link(council().hub, 'Find the\
 right council contact route')}</div>`
  );
}
function help() {
  modal(
    'Help when paying feels difficult',
    `<p>Contact your council promptly to discuss your situation and available support. You decide whether to accept any arrangement.</p><div class="notice\
 warning">${esc(GUIDANCE.arrears.body)}</div><div class="button-row">${link(council().help, 'Council payment\
 support')}${link('https://www.citizensadvice.org.uk/debt-and-money/help-with-debt/', 'Free debt advice')}${link(GUIDANCE.arrears.url, 'Understand council tax\
 arrears')}${btn('affordability', 'Cannot afford the offered plan?', 'button secondary')}${btn('fee-review', 'Check added fees', 'button secondary')}</div>\
${councilPaymentGuidance()}${sourceGuidance({paymentOnly: true})}`
  );
}
$('#council-select').addEventListener('change', async e => {
  if (privateLocked || storageLoading || storageBusy || !discardDialogEdits()) {
    e.target.value = state.council;
    return;
  }
  close();
  evidenceChecklist?.clearSpecialistGuidance();
  landlordReportFlow?.clear();
  propertyDiscountFlow?.clear();
  complaintDraftFlow?.clear();
  ombudsmanFlow?.clear();
  bereavementFlow?.clear();
  overlapBillsFlow?.clear();
  arrangementFlow?.clear();
  supportOverpaymentFlow?.clear();
  discountRemovalFlow?.clear();
  caseProofFlow?.clear();
  formPreparationFlow?.clear();
  hardshipRequestFlow?.clear();
  disputeRouteFlow?.clear();
  careLeaverFlow?.clear();
  annexeDiscountFlow?.clear();
  messageCheckFlow?.clear();
  billRequestFlow?.clear();
  previousOccupierFlow?.clear();
  state.council = e.target.value;
  if (!(await save())) return;
  snapshot.load();
  connection.open(needsHouseholdSetup() ? {onContinue: setupHousehold} : {});
});
$('#setup-button').addEventListener('click', () => {
  if (!privateLocked && !storageLoading) household.open();
});
async function closeResidentDialog() {
  if (storageBusy && !pendingWorkspaceWrite?.formDraft) return;
  if (!(await formDrafts.flushCurrent())) return;
  if (!storageBusy && !privateLocked && discardDialogEdits()) close();
}
$('#dialog-close').addEventListener('click', () => {
  void closeResidentDialog();
});
$('#dialog').addEventListener('cancel', event => {
  event.preventDefault();
  void closeResidentDialog();
});
$('#dialog').addEventListener('click', e => {
  if (e.target === $('#dialog')) void closeResidentDialog();
});
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action],[data-view]');
  if (!el) return;
  if (privateLocked && el.dataset.action !== 'reload-workspace') return;
  if (storageLoading || storageBusy) {
    toast('Wait for the workspace save or check to finish.');
    return;
  }
  if ((el.dataset.view || (el.closest('#case-edit-form') && el.dataset.action !== 'close-panel')) && !discardDialogEdits()) {
    e.preventDefault();
    return;
  }
  if (el.dataset.view) {
    e.preventDefault();
    if (!['overview', 'cases', 'payments', 'guide'].includes(el.dataset.view)) return;
    close();
    view = el.dataset.view;
    writeAccountRoute({view});
    render();
    $('#main-content').focus();
    return;
  }
  const actions = {
    setup,
    'case-tools': () => caseTools(el.dataset.id),
    'property-premium': () => premiumFlow.open(),
    'cost-estimate': () => costEstimate.open(),
    'arrears-timeline': () => arrearsTimeline.open(),
    'evidence-checklist': () => evidenceChecklist.open(),
    'specialist-discount': () => evidenceChecklist.openSpecialistGuidance(),
    'landlord-report': () => landlordReportFlow.open(),
    'property-discount': () => propertyDiscountFlow.open(),
    'student-certificates': () =>
      evidenceChecklist.open(null, {kind: 'student-certificates'}),
    'payment-date': () => paymentChange.open(),
    'payment-receipt': () => {
      const item = account().payments.find(value => value.id === el.dataset.id);
      if (item) paymentReceipts.open(item);
    },
    'case-proof': () => {
      const item = account().cases.find(value => value.id === el.dataset.id);
      if (item) caseProofFlow.open(item);
    },
    'bereavement-request': () => {
      const item = account().cases.find(value => value.id === el.dataset.id);
      if (item) bereavementFlow.open(item);
    },
    'overlap-bills': () => {
      const item = account().cases.find(value => value.id === el.dataset.id);
      if (item) overlapBillsFlow.open(item);
    },
    'support-overpayment': () => {
      const item = account().cases.find(value => value.id === el.dataset.id);
      if (item) supportOverpaymentFlow.open(item);
    },
    'discount-removal': () => {
      const item = account().cases.find(value => value.id === el.dataset.id);
      if (item) discountRemovalFlow.open(item);
    },
    'arrangement-comparison': () => {
      const item = account().cases.find(value => value.id === el.dataset.id);
      if (item) arrangementFlow.open(item);
    },
    'ombudsman-timing': () => {
      const item = account().cases.find(value => value.id === el.dataset.id);
      if (item) ombudsmanFlow.open(item);
    },
    'complaint-draft': () => {
      const item = account().cases.find(value => value.id === el.dataset.id);
      if (item) complaintDraftFlow.open(item);
    },
    'call-import': () => {
      const item = account().cases.find(value => value.id === el.dataset.id);
      if (item) callImport.open(item);
    },
    'ctr-preparation': () => ctrPreparationFlow.open(),
    'care-leaver': () => careLeaverFlow.open(),
    'annexe-discount': () => annexeDiscountFlow.open(),
    'message-check': () => messageCheckFlow.open(),
    'bill-request': () => {
      const item = el.dataset.id ? account().cases.find(c => c.id === el.dataset.id) : null;
      if (!el.dataset.id || item) billRequestFlow.open(item);
    },
    'previous-occupier': () => {
      const item = el.dataset.id ? account().cases.find(c => c.id === el.dataset.id) : null;
      if (!el.dataset.id || item) previousOccupierFlow.open(item);
    },
    'pending-band': () => {
      const item = el.dataset.id ? account().cases.find(c => c.id === el.dataset.id) : null;
      if (!el.dataset.id || item) costEstimate.openPending(item);
    },
    'form-preparation': () => formPreparationFlow.open(),
    'dispute-route': () => disputeRouteFlow.open(),
    'hardship-request': () => {
      const item = account().cases.find(value => value.id === el.dataset.id);
      if (item) hardshipRequestFlow.open(item);
    },
    registration: () =>
      el.dataset.id ? openCase(el.dataset.id) : registration(),
    'ctr-progress': () => household.openProgress(null, {kind: 'ctr-review'}),
    'discount-maintenance': () =>
      household.openProgress(null, {kind: 'discount-maintenance'}),
    'discount-setup': () => household.openSetup(),
    'skip-discount-setup': () =>
      finishDiscountSetup({
        councilId: state.council,
        identityScope: workspaceStore.identityScope,
        skipped: true
      }),
    'bill-history': () => billHistory.open(),
    'refresh-newham-account': () => newhamAccount.open(),
    'capture-newham-bills': () => newhamAccount.open({mode: 'bills'}),
    'fee-review': () => feeReview.open(),
    affordability: () => affordability.open(),
    'case-reply': () => {
      const item = account().cases.find(value => value.id === el.dataset.id);
      if (item) correspondence.open(item);
    },
    'move-recovery': () => moveRecovery.open(),
    'resume-move': () => movingFlow.open(el.dataset.id),
    'flatmate-ledger': () => flatmateLedger.open(),
    'case-pack': () => openCasePack(el.dataset.id),
    'download-case-pack': downloadCasePack,
    'post-check': () => {
      let item = account().cases.find(
        item => item.type === 'post-check' && item.status !== 'Done'
      );
      if (!item)
        item = addCase(
          'post-check',
          'Check post for council tax letters',
          'Important notices may still arrive by post after e-billing. Choose your own check date below. Saving a date does not enable a notification.'
        );
      item.dateKind = 'check';
      openCase(item.id);
    },
    'view-document': () => documentArchive.openDocument(el.dataset.id),
    documents: () => documentArchive.open(),
    'legacy-migration': () => legacyMigration.open(),
    'reload-workspace': () =>
      checkResidentAccess({open: true, recheck: privateLocked}),
    'delete-workspace': () =>
      modal(
        'Delete your saved workspace?',
        `<p>This removes your encrypted cases, drafts, household and manual tracker from Councilo. It does not delete council accounts, secure profile details,\
 readings, or old browser records. Your current entries can remain in this tab until it closes.</p>${btn('confirm-delete-workspace', 'Delete encrypted\
 workspace', 'button danger')}${btn('close-panel', 'Cancel')}`
      ),
    'confirm-delete-workspace': async () => {
      try {
        await workspaceStore.clear();
        storageConsent = false;
        close();
        render();
        toast(
          'Encrypted workspace deleted. Current entries remain only in this tab.'
        );
      } catch (error) {
        storageWarning = error.message;
        render();
      }
    },
    'workspace-settings': workspaceSettings,
    'close-panel': closeResidentDialog,
    'enable-workspace': async () => {
      if (!$('#workspace-consent')?.checked) {
        $('#workspace-error').textContent =
          'Choose consent to save securely, or continue in this tab.';
        return;
      }
      const pending = (state.moves || []).find(
        move =>
          move.revision > 1 ||
          Object.values(movingReportTracks(move)).some(
            leg => leg.entries.length
          )
      );
      if (!storageConsent && pending) {
        movingFlow.open(pending.id);
        toast(
          'Choose secure saving in the moving plan to review and import its history.'
        );
        return;
      }
      if (await save({consent: true})) close();
      else $('#workspace-error').textContent = storageWarning;
    },
    'connect-account': () => connection.open(),
    'choose-council': async () => {
      state.council = el.dataset.council;
      await save();
      snapshot.load();
      connection.open({onContinue: setupHousehold});
    },
    paperless,
    move,
    refund,
    'new-refund': () => refundFlow.open(),
    'resume-refund': () => {
      const item = account().cases.find(
        item => item.id === el.dataset.id && item.refund
      );
      if (item) refundFlow.open(item);
    },
    discount,
    'new-case': newCase,
    payment,
    help,
    case: () => openCase(el.dataset.id),
    draft: () => draft(el.dataset.id),
    'view-cases': () => {
      view = 'cases';
      writeAccountRoute({view});
      render();
    },
    'toggle-payment': async () => {
      const p = account().payments.find(p => p.id === el.dataset.id);
      if (p) {
        p.paid = !p.paid;
        if (!(await save())) return;
        toast(
          p.paid
            ? 'Recorded as paid. Council receipt is not verified.'
            : 'Payment marked unpaid.'
        );
      }
    },
    export: () =>
      download(
        'councilo-workspace.json',
        JSON.stringify(state, null, 2),
        'application/json'
      ),
    'copy-draft': async () => {
      try {
        await navigator.clipboard.writeText($('#draft-text').value);
        toast('Draft copied. Review it before sending.');
      } catch {
        $('#draft-text').select();
        toast('Select and copy the draft text.');
      }
    },
    'download-draft': () =>
      download('council-query-draft.txt', $('#draft-text').value, 'text/plain')
  };
  await actions[el.dataset.action]?.();
});
document.addEventListener('submit', async e => {
  const f = e.target;
  if (!f.matches('form')) return;
  e.preventDefault();
  if (privateLocked || storageLoading || storageBusy) return;
  const d = Object.fromEntries(new FormData(f));
  if (f.id === 'setup-form') {
    if (state.demo) state = freshState(false);
    state.council = d.council;
    account().profile = {
      ...account().profile,
      adults: Number(d.adults),
      tenure: d.tenure,
      referenceReady: !!d.referenceReady
    };
    ensureRegistration();
    if (!account().cases.some(c => c.type === 'paperless'))
      addCase(
        'paperless',
        'Switch to email bills',
        d.referenceReady
          ? 'Open the official e-billing page and keep your account details ready.'
          : 'Check your post for the first bill. Register your move if you have not already done so.'
      );
    if (d.tenure === 'individual')
      addCase(
        'liability',
        'Check who is responsible for the bill',
        'Check your tenancy agreement and ask the council who should be billed before adding instalments.'
      );
    if (!(await save())) return;
    close();
    toast(
      `${storageConsent ? 'Household saved securely.' : 'Household kept in this tab only.'} ${account().profile.referenceReady ? 'Next: review email billing or\
 choose a task.' : 'Next: review registration and your first bill.'}`
    );
  } else if (f.id === 'paperless-form') {
    setPaperlessProgress(d.status);
    if (!(await save())) return;
    close();
    toast(
      storageConsent
        ? 'Email billing progress saved securely.'
        : 'Email billing progress kept in this tab only.'
    );
  } else if (f.id === 'case-form') {
    const urgent = [
      'reminder',
      'final-notice',
      'summons',
      'enforcement'
    ].includes(d.type);
    const c = addCase(d.type, d.title.trim(), d.notes, d.due, urgent);
    c.dateKind = d.dateKind;
    c[
      d.dateKind === 'notice'
        ? 'deadline'
        : d.dateKind === 'hearing'
          ? 'hearingDate'
          : 'checkDate'
    ] = d.due;
    if (!(await save())) return;
    close();
    if (urgent) openCase(c.id);
    else
      toast(
        storageConsent ? 'Case saved securely.' : 'Case kept in this tab only.'
      );
  } else if (f.id === 'case-edit-form') {
    const c = account().cases.find(c => c.id === f.dataset.id);
    c.status = d.status;
    c.due = d.due;
    c[
      c.dateKind === 'notice'
        ? 'deadline'
        : c.dateKind === 'hearing'
          ? 'hearingDate'
          : 'checkDate'
    ] = d.due;
    c.notes = d.notes;
    if (d.log.trim()) c.logs.push({date: today(), text: d.log.trim()});
    if (!(await save())) return;
    close();
    toast(
      storageConsent
        ? 'Case updated securely.'
        : 'Case updated in this tab only.'
    );
  } else if (f.id === 'payment-form') {
    account().payments.push({
      id: uid(),
      date: d.date,
      amount: Math.round(Number(d.amount) * 100),
      paid: !!d.paid,
      year: d.year,
      note: d.note
    });
    if (!(await save())) return;
    close();
    toast(
      storageConsent
        ? 'Instalment saved securely.'
        : 'Instalment kept in this tab only.'
    );
  }
});
initPaymentReminders({
  modal,
  toast,
  council,
  onReviewArchived: openArchivedReadings,
  getIdentityScope: () => workspaceStore.identityScope,
  onSessionInvalid: () => {
    const wasBound = Boolean(workspaceStore.identityScope);
    workspaceStore.reset('reminder-session-invalid');
    if (!wasBound) clearResidentSession();
  }
});
const snapshot = initCouncilSnapshot({
  modal,
  close,
  toast,
  council,
  onChange: render,
  onPlanArchivedCheck: planArchivedReadingCheck,
  getIdentityScope: () => workspaceStore.identityScope,
  onSessionInvalid: () => {
    const wasBound = Boolean(workspaceStore.identityScope);
    workspaceStore.reset('session-invalid');
    if (!wasBound) clearResidentSession();
  }
});
initialised = true;
render();
checkResidentAccess({open: false});
window.addEventListener('focus', () => checkResidentAccess({recheck: true}));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible')
    checkResidentAccess({recheck: true});
});

const billSources = createBillSources({
  getIdentityScope: () => workspaceStore.identityScope,
  getSessionEpoch: () => authEpoch,
  onSessionInvalid: () => {
    workspaceStore.reset('bill-source-session-invalid');
    clearResidentSession();
  }
});
const billAutofill = initBillAutofill({
  ...billSources,
  getIdentityScope: () => workspaceStore.identityScope
});
const vault = initVault({
  billAutofill,
  modal,
  close,
  toast,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  onSessionInvalid: () => {
    const bound = Boolean(workspaceStore.identityScope);
    workspaceStore.reset('vault-session-invalid');
    if (!bound) clearResidentSession();
  },
  onShortcut: action => {
    if (action === 'connect-account') return connection.open();
    if (action === 'ebilling') {
      paperless();
      return true;
    }
    return formAgent.openShortcut(action);
  }
});
const connection = initAccountConnect({
  modal,
  close,
  toast,
  council,
  onSaveDetails: ({onContinue} = {}) => {
    if (onContinue)
      $('#dialog').addEventListener('close', () => queueMicrotask(onContinue), {
        once: true
      });
    return vault.open();
  }
});

async function saveDocumentCase(document, options) {
  if (
    privateLocked ||
    storageLoading ||
    document.council !== state.council ||
    !workspaceStore.ready ||
    !options.storageConsent
  )
    return false;
  const selected = state.council,
    owner = workspaceStore.identityScope,
    prior = structuredClone(account()),
    meta = document.metadata;
  const notice = [
    'reminder',
    'final-notice',
    'summons',
    'enforcement'
  ].includes(meta.documentType);
  if (
    (options.purpose === 'notice' && !notice) ||
    (options.purpose === 'first-bill' &&
      (!meta.accountReference || meta.documentType !== 'bill')) ||
    (options.purpose === 'paperless' && !options.emailEvidenceConfirmed)
  )
    return false;
  if (notice && ['attach', 'notice'].includes(options.purpose) && !noticeFactFromDocument(document)) return false;
  let item;
  if (options.purpose === 'attach') {
    item = account().cases.find(value => value.id === document.caseId);
    if (!item) return false;
  } else if (options.purpose === 'notice') {
    item = account().cases.find(
      value =>
        linkedDocuments(value).includes(document.id) &&
        value.type === meta.documentType
    );
    if (!item) {
      item = addCase(
        meta.documentType,
        `${meta.documentType.replaceAll('-', ' ')} — review council notice`,
        '',
        '',
        true
      );
      item.deadline = meta.deadline;
      item.hearingDate = meta.hearingDate;
      item.checkDate = '';
      item.due =
        [meta.deadline, meta.hearingDate].filter(Boolean).sort()[0] || '';
      item.dateKind =
        item.due === meta.hearingDate && item.due
          ? 'hearing'
          : item.due
            ? 'notice'
            : 'unknown';
      item.status = 'Needs you';
    }
  } else if (options.purpose === 'first-bill') {
    account().profile.referenceReady = true;
    account().profile.registrationStatus = 'reference-ready';
    item = account().cases.find(value => value.type === 'registration');
    if (!item) item = addCase('registration', 'First bill received');
    if (!item.registrationProgress) item.status = 'Done';
    if (!account().cases.some(value => value.type === 'paperless'))
      addCase(
        'paperless',
        'Switch to email bills',
        'Your reviewed bill contains an account reference. Check the official e-billing requirements; do not save the PIN in Councilo.'
      );
  } else if (options.purpose === 'paperless') {
    account().profile.paperless = 'Confirmed';
    item = account().cases.find(value => value.type === 'paperless');
    if (!item) item = addCase('paperless', 'Email billing confirmation');
    item.status = 'Done';
  } else return false;
  if (notice && ['attach', 'notice'].includes(options.purpose)) {
    try {
      Object.assign(item, appendNoticeFact(item, document));
    } catch (error) {
      state.accounts[selected] = prior;
      toast(error.message);
      return false;
    }
  }
  const evidenceNote = `Reviewed document: ${document.id}\nEvidence kind: ${options.purpose}\nDocument reviewed by resident on:\
 ${document.reviewedAt}\nDocument type: ${meta.documentType}\nDate on document: ${meta.noticeDate || 'not\
 recorded'}\n${options.purpose === 'attach' ? 'Resident attached this reviewed copy to the selected case. Existing dates, status and draft are unchanged. No\
 council submission or notification was created.' : options.purpose === 'paperless' ? 'Resident confirms this was received electronically and confirms\
 e-billing. Councilo has not independently verified the council confirmation.' : options.purpose === 'first-bill' ? 'Resident reviewed the account reference on\
 this first bill. This does not prove Councilo registered a move or linked a council account.' : 'Exact notice and hearing dates were manually reviewed. No\
 council action is paused; no notification is created by saving this case.'}`;
  if (
    !(['attach', 'notice'].includes(options.purpose)
      ? item.notes.includes(evidenceNote)
      : item.notes.startsWith(evidenceNote))
  )
    item.notes =
      evidenceNote +
      (item.notes ? '\n\nPrevious case notes:\n' + item.notes : '');
  if (!(await save({consent: true, allowBusy: true}))) {
    if (state.council === selected && workspaceStore.identityScope === owner)
      state.accounts[selected] = prior;
    render();
    return false;
  }
  return item.id;
}
async function saveCasePreparation(nextCase, metadata, rebuild) {
  return casePreparationSaves.saveCasePreparation(nextCase, metadata, rebuild);
}
function saveBereavementRequest(nextCase, metadata) {
  return casePreparationSaves.saveBereavementRequest(nextCase, metadata);
}
function saveOverlapBills(nextCase, metadata) {
  return casePreparationSaves.saveOverlapBills(nextCase, metadata);
}
async function saveArrangementComparison(value, draft, metadata) {
  return casePreparationSaves.saveArrangementComparison(value, draft, metadata);
}
async function getOverlapSources({councilId, identityScope}) {
  return casePreparationSaves.getOverlapSources({councilId, identityScope});
}
async function saveOmbudsmanPreparation(value, metadata) {
  return casePreparationSaves.saveOmbudsmanPreparation(value, metadata);
}
async function saveHouseholdProfile(nextProfile, metadata) {
  if (
    privateLocked ||
    storageLoading ||
    storageBusy ||
    (metadata.storageConsent !== undefined &&
      metadata.storageConsent !== storageConsent) ||
    metadata.identityScope !== workspaceStore.identityScope ||
    metadata.councilId !== state.council ||
    JSON.stringify(account().profile) !==
      JSON.stringify(metadata.expectedProfile)
  )
    return false;
  const next = structuredClone(state);
  next.accounts[metadata.councilId].profile = structuredClone(nextProfile);
  return commitJourneyWorkspace(next, {
    identityScope: metadata.identityScope,
    storageConsent
  });
}
async function saveHouseholdTask(task, metadata) {
  if (
    privateLocked ||
    storageLoading ||
    storageBusy ||
    metadata.identityScope !== workspaceStore.identityScope ||
    metadata.councilId !== state.council ||
    account().profile.household?.reviewedSignature !==
      metadata.householdSignature
  )
    return false;
  const next = structuredClone(state),
    items = next.accounts[metadata.councilId].cases,
    existing = items.find(
      item =>
        ['Draft', 'Needs you'].includes(item.status) &&
        Object.entries(task).every(([key, value]) => item[key] === value)
    );
  if (!existing && items.length >= 500) return false;
  const updated = existing || {id: uid(), ...task, logs: []};
  if (!existing) items.unshift(updated);
  return (await commitJourneyWorkspace(next, {
    identityScope: metadata.identityScope,
    storageConsent
  }))
    ? updated.id
    : false;
}
household = initHousehold({
  getFreeCheckHousehold: freeCheckHouseholdSummary,
  modal,
  council,
  getProfile: () => account().profile,
  getIdentityScope: () => workspaceStore.identityScope,
  onSaveTask: saveHouseholdTask,
  hasStorageConsent: () => storageConsent,
  onSaveProgress: saveHouseholdProgress,
  saveProfile: saveHouseholdProfile,
  onSetupComplete: finishDiscountSetup,
  toast
});
function getFormDraft({kind, councilId}) {
  return structuredClone(
    state.accounts[councilId]?.formDrafts?.find(item => item.kind === kind) ||
      null
  );
}
async function writeFormDraft(draft, metadata, {remove = false} = {}) {
  if (
    !metadata ||
    !residentReady() ||
    privateLocked ||
    storageLoading ||
    storageBusy ||
    !storageConsent ||
    pendingWorkspaceWrite ||
    metadata.identityScope !== workspaceStore.identityScope ||
    metadata.councilId !== state.council
  )
    return false;
  draft = draft ? structuredClone(draft) : null;
  metadata = structuredClone(metadata);
  const expected = metadata.expectedDraft || null,
    kind = remove ? expected?.kind : draft?.kind;
  if (
    !['moving', 'issue'].includes(kind) ||
    JSON.stringify(getFormDraft({kind, councilId: metadata.councilId})) !==
      JSON.stringify(expected)
  )
    return false;
  const sourceState = JSON.stringify(state),
    scope = metadata.identityScope;
  if (!remove) {
    if (
      !isValidFormDraft(draft, metadata.councilId) ||
      draft.councilId !== metadata.councilId
    )
      return false;
    const original = draft.recordId
      ? kind === 'moving'
        ? (state.moves || []).find(item => item.id === draft.recordId)
        : account().cases.find(item => item.id === draft.recordId)
      : null;
    if (
      (draft.recordId && !original) ||
      JSON.stringify(original || null) !==
        JSON.stringify(metadata.expectedRecord || null) ||
      draft.baseSignature !== (await formDraftBaseSignature(original || null))
    )
      return false;
  }
  if (
    !residentReady() ||
    storageBusy ||
    storageLoading ||
    pendingWorkspaceWrite ||
    scope !== workspaceStore.identityScope ||
    sourceState !== JSON.stringify(state) ||
    !storageConsent
  )
    return false;
  const candidate = structuredClone(state),
    target = candidate.accounts[metadata.councilId];
  target.formDrafts = (target.formDrafts || []).filter(
    item => item.kind !== kind
  );
  if (!remove) target.formDrafts.push(structuredClone(draft));
  if (!isValidState(candidate) || !isValidStateTransition(state, candidate))
    return false;
  const formSignature = workspaceFormSignature();
  storageBusy = true;
  // Keep typing available; a draft write must not rebuild the open form.
  pendingWorkspaceWrite = {
    identityScope: scope,
    workspace: structuredClone(candidate),
    sourceState,
    formSignature,
    expectedRevision: workspaceStore.revision,
    formDraft: true
  };
  try {
    const result = await workspaceStore.save(candidate, {storageConsent: true});
    if (
      scope !== workspaceStore.identityScope ||
      result.identityScope !== scope ||
      sourceState !== JSON.stringify(state)
    )
      return false;
    if (JSON.stringify(result.workspace) !== JSON.stringify(candidate))
      throw new Error('The unfinished draft save could not be confirmed.');
    state = result.workspace;
    pendingWorkspaceWrite = null;
    storageWarning = '';
    return remove ? true : structuredClone(draft);
  } catch (error) {
    if (scope === workspaceStore.identityScope)
      storageWarning =
        error.message ||
        'Your unfinished draft is not confirmed saved. Keep this tab open and retry.';
    return false;
  } finally {
    storageBusy = false;
  }
}
const saveFormDraft = (draft, metadata) => writeFormDraft(draft, metadata);
const deleteFormDraft = (draft, metadata) =>
  writeFormDraft(null, metadata, {remove: true});
const formDrafts = initFormDrafts({
  getDraft: getFormDraft,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  onSave: saveFormDraft,
  onDelete: deleteFormDraft
});
function removeCompletedFormDraft(candidate, metadata, kind, recordId) {
  if (!metadata) return true;
  if (metadata.kind !== kind || metadata.councilId !== state.council)
    return false;
  const saved = getFormDraft(metadata),
    expected = metadata.expectedDraft || null;
  if (
    JSON.stringify(saved) !== JSON.stringify(expected) ||
    (saved && saved.recordId !== (recordId || ''))
  )
    return false;
  if (saved)
    candidate.accounts[metadata.councilId].formDrafts = candidate.accounts[
      metadata.councilId
    ].formDrafts.filter(item => item.kind !== kind);
  return true;
}
const formAgent = initMoveAgent({
  billAutofill,
  modal,
  close,
  toast,
  council,
  getMovingRecord: id =>
    structuredClone((state.moves || []).find(item => item.id === id) || null),
  getWorkspaceRevision: () =>
    storageConsent && workspaceStore.ready ? workspaceStore.revision : null,
  getProfile: () => account().profile,
  getIdentityScope: () => workspaceStore.identityScope,
  onSessionInvalid: () => {
    const wasBound = Boolean(workspaceStore.identityScope);
    workspaceStore.reset('helper-session-invalid');
    if (!wasBound) clearResidentSession();
  }
});
const issueFlow = initIssue({
  billAutofill,
  modal,
  close: closeResidentDialog,
  toast,
  council,
  formDrafts,
  hasStorageConsent: () => storageConsent,
  getIdentityScope: () => workspaceStore.identityScope,
  getDocumentIds: linkedDocuments,
  onOpenDocument: id => documentArchive.openDocument(id),
  onAgent: (seed, context) => formAgent.openTask(seed, context),
  onRecordReply: (item, metadata) => {
    if (
      metadata.councilId !== state.council ||
      metadata.identityScope !== workspaceStore.identityScope ||
      privateLocked ||
      storageLoading ||
      storageBusy
    )
      return false;
    const existing = account().cases.find(value => value.id === item.id);
    if (!existing || JSON.stringify(existing) !== JSON.stringify(item))
      return false;
    correspondence.open(existing);
    return true;
  },
  onTrack: saveIssueJourney
});
async function saveIssueJourney(input) {
  if (
    privateLocked ||
    storageLoading ||
    storageBusy ||
    input.identityScope !== workspaceStore.identityScope ||
    input.councilId !== state.council ||
    !input.identityScope
  )
    return false;
  const existing =
    account().cases.find(item => item.id === input.caseId) || null;
  if (
    (input.caseId && !existing) ||
    JSON.stringify(existing) !== JSON.stringify(input.originalCase || null)
  ) {
    toast('This case changed. Reopen it before saving.');
    return false;
  }
  if (!existing && account().cases.length >= 500) {
    toast('This workspace has reached its case limit.');
    return false;
  }
  const updated = caseFromIssue(
    input.pack,
    input.facts,
    input.draft,
    existing,
    uid()
  );
  if (!STATUSES.includes(input.status)) return false;
  updated.status = input.status;
  if (input.contactNote?.trim())
    updated.logs = [
      ...updated.logs,
      {date: today(), text: input.contactNote.trim()}
    ];
  const next = structuredClone(state),
    items = next.accounts[input.councilId].cases,
    index = items.findIndex(item => item.id === updated.id);
  if (index >= 0) items[index] = updated;
  else items.unshift(updated);
  if (!removeCompletedFormDraft(next, input.formDraft, 'issue', input.caseId))
    return false;
  return (await commitJourneyWorkspace(next, {
    identityScope: input.identityScope,
    storageConsent: input.storageConsent,
    protectPendingSave: true
  }))
    ? structuredClone(updated)
    : false;
}

legacyMigration = initLegacyMigration({
  modal,
  workspaceStore,
  getWorkspace: () => state,
  onImportPending: ({identityScope, workspace}) => {
    if (identityScope !== workspaceStore.identityScope)
      throw new Error(
        'The signed-in workspace changed. Review again before importing.'
      );
    pendingWorkspaceWrite = {
      identityScope,
      workspace: structuredClone(workspace),
      sourceState: JSON.stringify(state),
      formSignature: workspaceFormSignature(),
      expectedRevision: workspaceStore.revision
    };
  },
  onImported: workspace => {
    if (!isValidState(workspace))
      throw new Error('The imported workspace was invalid. Reload to check.');
    pendingWorkspaceWrite = null;
    state = workspace;
    storageConsent = true;
    storageWarning = '';
    render();
  },
  setBusy: value => {
    storageBusy = value;
    $('#dialog-close').disabled = value;
    render();
  },
  canOpen: () => !privateLocked && !storageLoading && !storageBusy
});

documentArchive = initDocuments({
  modal,
  council,
  reviewBillFacts: billSources.reviewBillFacts,
  getCases: () => (storageConsent ? account().cases : []),
  getIdentityScope: () => workspaceStore.identityScope,
  onSessionInvalid: () => {
    const wasBound = Boolean(workspaceStore.identityScope);
    workspaceStore.reset('document-session-invalid');
    if (!wasBound) clearResidentSession();
  },
  onReviewedBill: (document, reviewedSchedule) =>
    snapshot.openImport({document, reviewedSchedule}),
  onSaveCase: saveDocumentCase,
  setBusy: value => {
    storageBusy = value;
    $('#dialog-close').disabled = value;
    render();
  },
  canOpen: () => !privateLocked && !storageLoading && !storageBusy
});
newhamAccount = initNewhamAccount({
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  getExpectedReading: () => snapshot.currentReading,
  onReviewReading: args => snapshot.openImport(args),
  onCapturedFile: (file, metadata) =>
    documentArchive.openCapturedFile(file, metadata),
  toast,
  canOpen: () => !privateLocked && !storageLoading && !storageBusy
});

async function commitJourneyWorkspace(
  candidate,
  {
    identityScope,
    storageConsent: consent,
    historyConsent = false,
    reviewedMoveIds = [],
    reviewedMovingRecords,
    expectedWorkspaceRevision,
    protectPendingSave = false
  }
) {
  if (
    privateLocked ||
    storageLoading ||
    storageBusy ||
    workspaceStore.identityScope !== identityScope
  )
    return false;
  if (typeof consent !== 'boolean' || (consent && !identityScope)) return false;
  if (!consent && storageConsent) {
    toast(
      'Secure saving is enabled for this workspace. Confirm saving this update, or keep preparing without saving.'
    );
    return false;
  }
  if (!isValidState(candidate) || !isValidStateTransition(state, candidate)) {
    toast(
      'This update would change recorded history or invalid details. Reopen the journey and check your answers.'
    );
    return false;
  }
  if (!consent) {
    state = candidate;
    storageWarning =
      'This journey is only in this tab. Closing or refreshing will lose it unless you choose secure saving.';
    render();
    return true;
  }
  if (pendingWorkspaceWrite && storageConsent) {
    storageWarning =
      'Resolve the pending workspace save before saving other changes. Your local entries remain available to export.';
    render();
    return false;
  }
  const importIds = !storageConsent
    ? (candidate.moves || [])
        .filter(
          move =>
            move.revision > 1 ||
            Object.values(movingReportTracks(move)).some(
              leg => leg.entries.length
            )
        )
        .map(move => move.id)
    : [];
  if (pendingWorkspaceWrite && !importIds.length) {
    storageWarning =
      'Resolve the pending workspace save before saving other changes. Your local entries remain available to export.';
    render();
    return false;
  }
  if (
    importIds.length &&
    (historyConsent !== true ||
      !Array.isArray(reviewedMoveIds) ||
      reviewedMoveIds.length !== importIds.length ||
      new Set(reviewedMoveIds).size !== importIds.length ||
      importIds.some(id => !reviewedMoveIds.includes(id)) ||
      JSON.stringify(reviewedMovingRecords) !==
        JSON.stringify(candidate.moves) ||
      expectedWorkspaceRevision !== workspaceStore.revision)
  ) {
    toast(
      'Review all tab-only moving plans and their recorded history before saving securely.'
    );
    return false;
  }
  storageBusy = true;
  $('#dialog-close').disabled = true;
  render();
  try {
    if (importIds.length || protectPendingSave)
      pendingWorkspaceWrite = {
        identityScope,
        workspace: structuredClone(candidate),
        sourceState: JSON.stringify(state),
        formSignature: workspaceFormSignature(),
        expectedRevision: workspaceStore.revision
      };
    const result = importIds.length
      ? await workspaceStore.importMoving(candidate, {
          storageConsent: true,
          historyConsent: true,
          reviewedMoveIds: importIds,
          expectedRevision: expectedWorkspaceRevision
        })
      : await workspaceStore.save(candidate, {storageConsent: true});
    if (
      workspaceStore.identityScope !== identityScope ||
      result.identityScope !== identityScope
    )
      return false;
    pendingWorkspaceWrite = null;
    state = result.workspace;
    storageConsent = true;
    storageWarning = '';
    return true;
  } catch (error) {
    storageWarning =
      error.code === 'HISTORY_CHANGED'
        ? 'Recorded history changed. Reopen the journey before saving.'
        : error.status === 409
          ? 'The workspace or account changed. Keep this draft and reload before saving.'
          : error.message ||
            'Saving could not be confirmed. Keep this draft and reload to check.';
    return false;
  } finally {
    storageBusy = false;
    $('#dialog-close').disabled = false;
    render();
  }
}
async function saveMovingJourney(record, metadata) {
  if (
    privateLocked ||
    storageLoading ||
    storageBusy ||
    workspaceStore.identityScope !== metadata.identityScope
  )
    return false;
  const existing =
    (state.moves || []).find(item => item.id === record.id) || null;
  if (
    JSON.stringify(existing) !== JSON.stringify(metadata.expectedRecord || null)
  ) {
    toast('This move changed since you opened it. Reopen it before saving.');
    return false;
  }
  const next = structuredClone(state),
    index = (next.moves || []).findIndex(item => item.id === record.id);
  next.moves ??= [];
  if (index < 0) next.moves.push(structuredClone(record));
  else next.moves[index] = structuredClone(record);
  for (const update of movingCaseUpdates(
    record,
    next.accounts,
    COUNCILS,
    today()
  )) {
    const cases = next.accounts[update.councilId].cases,
      at = cases.findIndex(item => item.id === update.case.id);
    if (at < 0) cases.unshift(update.case);
    else cases[at] = update.case;
  }
  if (
    !removeCompletedFormDraft(
      next,
      metadata.formDraft,
      'moving',
      metadata.expectedRecord?.id
    )
  )
    return false;
  return commitJourneyWorkspace(next, metadata);
}
async function saveFeeReview(nextCase, metadata) {
  return casePreparationSaves.saveFeeReview(nextCase, metadata);
}
async function saveAffordability(nextCase, metadata) {
  return casePreparationSaves.saveAffordability(nextCase, metadata);
}
async function saveCtrPreparation(nextCase, metadata) {
  return casePreparationSaves.saveCtrPreparation(nextCase, metadata);
}
function getLandlordSources({councilId, identityScope}) {
  return casePreparationSaves.getLandlordSources({councilId, identityScope});
}
async function saveLandlordReport(nextCase, metadata) {
  return casePreparationSaves.saveLandlordReport(nextCase, metadata);
}
async function saveRegistrationProgress(nextCase, metadata) {
  return casePreparationSaves.saveRegistrationProgress(nextCase, metadata);
}
async function saveHouseholdProgress(nextCase, metadata) {
  return casePreparationSaves.saveHouseholdProgress(nextCase, metadata);
}
async function saveBillHistory(nextCase, metadata) {
  return casePreparationSaves.saveBillHistory(nextCase, metadata);
}
async function saveRefundJourney(nextCase, metadata) {
  if (
    privateLocked ||
    storageLoading ||
    storageBusy ||
    workspaceStore.identityScope !== metadata.identityScope ||
    state.council !== metadata.councilId
  )
    return false;
  const existing =
    account().cases.find(item => item.id === nextCase.id) || null;
  if (
    JSON.stringify(existing) !== JSON.stringify(metadata.originalCase || null)
  ) {
    toast('This refund changed since you opened it. Reopen it before saving.');
    return false;
  }
  const next = structuredClone(state),
    items = next.accounts[metadata.councilId].cases,
    index = items.findIndex(item => item.id === nextCase.id);
  if (index < 0) items.unshift(structuredClone(nextCase));
  else items[index] = structuredClone(nextCase);
  return (await commitJourneyWorkspace(next, metadata))
    ? structuredClone(nextCase)
    : false;
}
async function saveMoveRecoveryCase(nextCase, metadata) {
  if (
    privateLocked ||
    storageLoading ||
    storageBusy ||
    workspaceStore.identityScope !== metadata.identityScope ||
    state.council !== metadata.councilId
  )
    return false;
  const existing =
    account().cases.find(item => item.id === nextCase.id) || null;
  if (
    JSON.stringify(existing) !== JSON.stringify(metadata.originalCase || null)
  ) {
    toast(
      'This recovery case changed since you opened it. Reopen it before saving.'
    );
    return false;
  }
  const next = structuredClone(state),
    items = next.accounts[metadata.councilId].cases,
    index = items.findIndex(item => item.id === nextCase.id);
  if (index < 0) items.unshift(structuredClone(nextCase));
  else items[index] = structuredClone(nextCase);
  return (await commitJourneyWorkspace(next, {
    ...metadata,
    protectPendingSave: true
  }))
    ? structuredClone(nextCase)
    : false;
}
async function saveCorrespondenceCase(nextCase, metadata) {
  return casePreparationSaves.saveCorrespondenceCase(nextCase, metadata);
}
async function savePaymentChange(nextCase, metadata) {
  return casePreparationSaves.savePaymentChange(nextCase, metadata);
}
async function saveArrearsTimeline(nextCase, metadata) {
  return casePreparationSaves.saveArrearsTimeline(nextCase, metadata);
}
function currentPaymentReceiptContext({
  councilId,
  identityScope,
  paymentId,
  originalPayment
}) {
  return (
    residentReady() &&
    !storageLoading &&
    !storageBusy &&
    Boolean(identityScope) &&
    workspaceStore.identityScope === identityScope &&
    state.council === councilId &&
    originalPayment?.id === paymentId &&
    JSON.stringify(account().payments.find(item => item.id === paymentId)) ===
      JSON.stringify(originalPayment)
  );
}
async function getPaymentDocuments(metadata, documentId = null) {
  if (!currentPaymentReceiptContext(metadata))
    throw new Error(
      'This payment or signed-in workspace changed. Reopen the payment.'
    );
  if (
    documentId !== null &&
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
      documentId
    )
  )
    throw new Error('Choose a saved receipt copy.');
  const epoch = authEpoch,
    response = await fetch(
      '/api/documents' +
        (documentId ? '?id=' + encodeURIComponent(documentId) : ''),
      {
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error'
      }
    );
  if (epoch !== authEpoch || !currentPaymentReceiptContext(metadata))
    throw new Error('Your workspace changed. Reopen the payment.');
  if (response.status === 401) {
    workspaceStore.reset('signed-out');
    throw new Error('Sign in again before reviewing receipts.');
  }
  if (
    !response.ok ||
    !response.headers.get('content-type')?.includes('application/json')
  )
    throw new Error(
      'This receipt archive is unavailable. Your payment record is unchanged.'
    );
  const value = await response.json();
  if (epoch !== authEpoch || !currentPaymentReceiptContext(metadata))
    throw new Error('Your workspace changed. Reopen the payment.');
  if (value?.identityScope !== metadata.identityScope) {
    workspaceStore.reset('account-changed');
    throw new Error('Your signed-in account changed. Reopen the payment.');
  }
  if (!documentId) {
    if (!Array.isArray(value.documents))
      throw new Error('The receipt list could not be checked.');
    return {
      identityScope: metadata.identityScope,
      documents: value.documents.filter(
        item =>
          item?.status === 'ready' &&
          item.council === metadata.councilId &&
          ['confirmation', 'other'].includes(item.metadata?.documentType)
      )
    };
  }
  const record = value.record;
  if (value.pending || !record)
    throw new Error('This receipt has no completed readable copy.');
  const {createdAt, reviewedAt, billFactsReviewedAt, ...input} = record;
  if (
    !validDocumentInput(input) ||
    record.id !== documentId ||
    record.council !== metadata.councilId ||
    !['confirmation', 'other'].includes(record.metadata.documentType) ||
    !Number.isFinite(Date.parse(reviewedAt))
  )
    throw new Error('Choose a reviewed receipt copy for this council.');
  return {
    identityScope: metadata.identityScope,
    document: structuredClone(record)
  };
}
async function savePaymentReceipt(nextPayment, metadata) {
  const context = {...metadata, paymentId: metadata?.originalPayment?.id};
  if (
    !currentPaymentReceiptContext(context) ||
    metadata.expectedStorageConsent !== storageConsent ||
    JSON.stringify(paymentWithoutReceipt(nextPayment)) !==
      JSON.stringify(paymentWithoutReceipt(metadata.originalPayment)) ||
    (Object.hasOwn(nextPayment, 'receipt') &&
      !validPaymentReceipt(nextPayment.receipt))
  )
    return false;
  const next = structuredClone(state),
    items = next.accounts[metadata.councilId].payments,
    index = items.findIndex(item => item.id === nextPayment.id);
  if (index < 0) return false;
  items[index] = structuredClone(nextPayment);
  return (await commitJourneyWorkspace(next, {
    ...metadata,
    protectPendingSave: true
  }))
    ? structuredClone(nextPayment)
    : false;
}
async function saveEvidenceChecklist(nextCase, metadata) {
  return casePreparationSaves.saveEvidenceChecklist(nextCase, metadata);
}
async function savePremium(nextCase, metadata) {
  return casePreparationSaves.savePremium(nextCase, metadata);
}
async function saveFlatmateLedger(record, metadata) {
  if (
    !residentReady() ||
    metadata.sessionEpoch !== authEpoch ||
    metadata.expectedStorageConsent !== storageConsent ||
    privateLocked ||
    storageLoading ||
    storageBusy ||
    workspaceStore.identityScope !== metadata.identityScope ||
    state.council !== metadata.councilId
  )
    return false;
  const existing =
    (account().ledgers || []).find(item => item.id === record.id) || null;
  if (
    JSON.stringify(existing) !== JSON.stringify(metadata.expectedRecord || null)
  ) {
    toast('This private ledger changed. Reopen it before saving.');
    return false;
  }
  const next = structuredClone(state),
    items = (next.accounts[metadata.councilId].ledgers ??= []);
  const index = items.findIndex(item => item.id === record.id);
  if (index < 0) items.push(structuredClone(record));
  else items[index] = structuredClone(record);
  return commitJourneyWorkspace(next, {...metadata, protectPendingSave: true});
}
refundFlow = initRefund({
  billAutofill,
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  getReading: () => snapshot.currentReading,
  hasStorageConsent: () => storageConsent,
  onSave: saveRefundJourney,
  toast
});
billHistory = initBillHistory({
  billAutofill,
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  getReading: () => snapshot.currentReading,
  hasStorageConsent: () => storageConsent,
  onSave: saveBillHistory,
  toast
});
ctrPreparationFlow = initCtrPreparation({
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  onSave: saveCtrPreparation,
  toast
});
registrationFlow = initRegistrationProgress({
  billAutofill,
  getSessionEpoch: () => authEpoch,
  getMoves: () => residentReady() && !privateLocked && !storageLoading && !storageBusy ? structuredClone(state.moves || []) : [],
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  onSave: saveRegistrationProgress,
  toast
});
affordability = initAffordability({
  billAutofill,
  modal,
  toast,
  council,
  getDocuments: getCorrespondenceDocuments,
  onOpenDocument: getAdviserDocument,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  onSave: saveAffordability
});
feeReview = initFeeReview({
  billAutofill,
  modal,
  toast,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  onSave: saveFeeReview
});
moveRecovery = initMoveRecovery({
  billAutofill,
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  getMoves: () =>
    structuredClone(
      (state.moves || []).filter(move => move.fromCouncil === state.council)
    ),
  onSave: saveMoveRecoveryCase,
  toast
});
callImport = initCallImport({
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  getSessionEpoch: () => authEpoch,
  hasStorageConsent: () => storageConsent,
  onSave: saveCorrespondenceCase,
  toast
});
premiumFlow = initPremium({
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  onSave: savePremium,
  toast
});
costEstimate = initCostEstimate({
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  getSessionEpoch: () => authEpoch,
  getCurrentCase: id => currentPreparationCase(id),
  getStorageConsent: () => storageConsent,
  onSavePending: (value, draft, metadata) => casePreparationSaves.savePendingBand(value, draft, metadata)
});
arrearsTimeline = initArrearsTimeline({
  modal,
  toast,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  getDocuments: getCorrespondenceDocuments,
  onSave: saveArrearsTimeline
});
paymentReceipts = initPaymentReceipts({
  modal,
  close,
  toast,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  getDocuments: metadata => getPaymentDocuments(metadata),
  onOpenDocument: metadata =>
    getPaymentDocuments(metadata, metadata.documentId),
  onAddDocument: metadata => {
    if (
      !currentPaymentReceiptContext(metadata) ||
      metadata.expectedStorageConsent !== storageConsent
    )
      throw new Error(
        'Your payment or saving choice changed. Reopen the payment.'
      );
    documentArchive.open();
  },
  onSave: savePaymentReceipt
});
landlordReportFlow = initLandlordReport({
  modal,
  council,
  toast,
  getIdentityScope: () => workspaceStore.identityScope,
  getSessionEpoch: () => authEpoch,
  hasStorageConsent: () => storageConsent,
  getSources: getLandlordSources,
  onSave: saveLandlordReport,
  onRecordReply: (item, metadata) => {
    if (
      !residentReady() ||
      storageBusy ||
      storageLoading ||
      metadata.councilId !== state.council ||
      metadata.identityScope !== workspaceStore.identityScope ||
      JSON.stringify(account().cases.find(value => value.id === item.id)) !==
        JSON.stringify(metadata.originalCase) ||
      JSON.stringify(item) !== JSON.stringify(metadata.originalCase)
    )
      throw new Error('The case changed. Reopen it before recording a reply.');
    correspondence.open(item);
  }
});
const currentPreparationCase = id =>
  residentReady() && !privateLocked && !storageLoading && !storageBusy
    ? account().cases.find(item => item.id === id) || null : null;
messageCheckFlow = initMessageCheck({
  modal, council, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch
});
billRequestFlow = initBillRequest({
  modal, council, toast, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch,
  getSavedDetails: getPreparationDetails, getCurrentCase: currentPreparationCase, getStorageConsent: () => storageConsent,
  onSave: (value, draft, metadata) => casePreparationSaves.saveBillRequest(value, draft, metadata)
});
previousOccupierFlow = initPreviousOccupier({
  modal, council, toast, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch,
  getCurrentCase: currentPreparationCase, getStorageConsent: () => storageConsent,
  onSave: (value, draft, metadata) => casePreparationSaves.savePreviousOccupier(value, draft, metadata)
});
bereavementFlow = initBereavementRequest({
  modal, council, toast, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch,
  getCurrentCase: currentPreparationCase, getStorageConsent: () => storageConsent, onSave: saveBereavementRequest
});
overlapBillsFlow = initOverlapBills({
  modal, council, toast, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch,
  getCurrentCase: currentPreparationCase, hasStorageConsent: () => storageConsent, getSources: getOverlapSources, onSave: saveOverlapBills
});
arrangementFlow = initArrangementComparison({
  modal, council, toast, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch,
  getCurrentCase: currentPreparationCase, hasStorageConsent: () => storageConsent,
  getPayments: () => residentReady() && !privateLocked && !storageLoading && !storageBusy ? structuredClone(account().payments) : [],
  onSave: saveArrangementComparison
});
supportOverpaymentFlow = initSupportOverpayment({
  modal, council, toast, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch,
  getCurrentCase: currentPreparationCase, hasStorageConsent: () => storageConsent,
  onSave: (value, draft, metadata) => casePreparationSaves.saveSupportOverpayment(value, draft, metadata)
});
discountRemovalFlow = initDiscountRemoval({
  modal, council, toast, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch,
  getCurrentCase: currentPreparationCase, hasStorageConsent: () => storageConsent,
  onSave: (value, draft, metadata) => casePreparationSaves.saveDiscountRemoval(value, draft, metadata),
  onOpenEvidence: item => caseProofFlow.open(item)
});
caseProofFlow = initCaseProof({
  modal, council, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch,
  getCurrentCase: currentPreparationCase, onSessionInvalid: () => workspaceStore.reset('account-changed'),
  openArchive: () => documentArchive.open(),
  getPayments: () => residentReady() && !privateLocked && !storageLoading && !storageBusy ? structuredClone(account().payments) : []
});
ombudsmanFlow = initOmbudsmanPreparation({
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  getSessionEpoch: () => authEpoch,
  getCurrentCase: id =>
    residentReady() && !privateLocked && !storageLoading && !storageBusy
      ? account().cases.find(item => item.id === id) || null
      : null,
  hasStorageConsent: () => storageConsent,
  onSave: saveOmbudsmanPreparation
});
complaintDraftFlow = initComplaintDraft({
  modal,
  council,
  toast,
  getIdentityScope: () => workspaceStore.identityScope,
  getSessionEpoch: () => authEpoch,
  getCurrentCase: id =>
    residentReady() && !privateLocked && !storageLoading && !storageBusy
      ? account().cases.find(item => item.id === id) || null
      : null
});
propertyDiscountFlow = initPropertyDiscount({
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope
});
async function getPreparationDetails(metadata) {
  const epoch = authEpoch;
  const current = () => residentReady() && !privateLocked && !storageLoading && !storageBusy &&
    metadata.councilId === state.council && metadata.identityScope === workspaceStore.identityScope && authEpoch === epoch;
  if (!current()) throw new Error('Reopen this preparation in your current council workspace.');
  const result = await billSources.getSavedApplicationDetails(metadata);
  if (!current()) throw new Error('Your workspace changed. No saved details were copied.');
  return result;
}
careLeaverFlow = initCareLeaver({
  modal, council, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch
});
annexeDiscountFlow = initAnnexeDiscount({
  modal, council, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch
});
formPreparationFlow = initFormPreparation({
  modal, council, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch,
  getSavedDetails: getPreparationDetails
});
disputeRouteFlow = initDisputeRoute({
  modal, council, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch
});
hardshipRequestFlow = initHardshipRequest({
  modal, council, toast, getIdentityScope: () => workspaceStore.identityScope, getSessionEpoch: () => authEpoch,
  getCurrentCase: currentPreparationCase, getStorageConsent: () => storageConsent, loadProfile: getPreparationDetails,
  onSave: (value, draft, metadata) => {
    if (!value || !metadata || value.councilId !== metadata.councilId) return false;
    let next;
    try { next = hardshipRequestCase(metadata.originalCase, value, draft, metadata.preparedOn); }
    catch (error) { toast(error.message); return false; }
    return casePreparationSaves.saveCasePreparation(next, metadata,
      current => hardshipRequestCase(current, value, draft, metadata.preparedOn));
  }
});
evidenceChecklist = initEvidenceChecklist({
  modal,
  toast,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  onSave: saveEvidenceChecklist
});
paymentChange = initPaymentChange({
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  onSave: savePaymentChange,
  toast
});
correspondence = initCorrespondence({
  modal,
  council,
  getIdentityScope: () => workspaceStore.identityScope,
  hasStorageConsent: () => storageConsent,
  getDocuments: getCorrespondenceDocuments,
  onSave: saveCorrespondenceCase,
  toast
});
flatmateLedger = initFlatmateLedger({
  modal,
  council,
  getLedgers: () => structuredClone(account().ledgers || []),
  getCases: () => residentReady() && !privateLocked && !storageLoading && !storageBusy
    ? structuredClone(account().cases) : [],
  getIdentityScope: () => workspaceStore.identityScope,
  getSessionEpoch: () => authEpoch,
  hasStorageConsent: () => storageConsent,
  onSave: saveFlatmateLedger,
  toast
});
async function getCorrespondenceDocuments({councilId, identityScope, caseId}) {
  if (
    privateLocked ||
    storageLoading ||
    storageBusy ||
    state.council !== councilId ||
    workspaceStore.identityScope !== identityScope ||
    !identityScope
  )
    throw new Error('Reopen this case from your signed-in council workspace.');
  const original = account().cases.find(item => item.id === caseId);
  if (!original) throw new Error('This case is no longer available.');
  const signature = JSON.stringify(original),
    response = await fetch('/api/documents', {
      credentials: 'same-origin',
      cache: 'no-store'
    });
  if (
    workspaceStore.identityScope !== identityScope ||
    state.council !== councilId
  )
    throw new Error('Your workspace changed. No document was selected.');
  if (response.status === 401) {
    workspaceStore.reset('signed-out');
    throw new Error('Sign in again before choosing archived evidence.');
  }
  if (
    !response.ok ||
    !response.headers.get('content-type')?.includes('application/json')
  )
    throw new Error(
      'Archived evidence is unavailable. Keep this reply without a document link, or try again.'
    );
  const value = await response.json();
  if (
    workspaceStore.identityScope !== identityScope ||
    state.council !== councilId
  )
    throw new Error('Your workspace changed. No document was selected.');
  if (value?.identityScope !== identityScope) {
    workspaceStore.reset('account-changed');
    throw new Error(
      'Your signed-in workspace changed. No document was selected.'
    );
  }
  if (
    JSON.stringify(account().cases.find(item => item.id === caseId)) !==
    signature
  )
    throw new Error('This case changed. Reopen it before choosing evidence.');
  if (!Array.isArray(value.documents))
    throw new Error('The evidence list could not be verified.');
  const documents = value.documents.filter(
    item =>
      item?.status === 'ready' &&
      item.council === councilId &&
      item.caseId === caseId &&
      typeof item.id === 'string' &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
        item.id
      )
  );
  return {identityScope, documents: structuredClone(documents)};
}
async function getAdviserDocument({
  documentId,
  councilId,
  identityScope,
  caseId
}) {
  const listed = await getCorrespondenceDocuments({
      councilId,
      identityScope,
      caseId
    }),
    original = account().cases.find(item => item.id === caseId),
    signature = JSON.stringify(original),
    reference = affordabilityFromCase(original)?.accountReference;
  if (
    !listed.documents.some(
      item =>
        item.id === documentId &&
        ['other', 'confirmation'].includes(item.metadata?.documentType) &&
        item.metadata.accountReference === reference
    )
  )
    throw new Error(
      'Choose a reviewed adviser summary attached to this account and case.'
    );
  const response = await fetch(
    '/api/documents?id=' + encodeURIComponent(documentId),
    {credentials: 'same-origin', cache: 'no-store'}
  );
  if (
    workspaceStore.identityScope !== identityScope ||
    state.council !== councilId ||
    privateLocked
  )
    throw new Error('Your workspace changed. Reopen the case.');
  if (response.status === 401) {
    workspaceStore.reset('signed-out');
    throw new Error('Sign in again before viewing evidence.');
  }
  if (
    !response.ok ||
    !response.headers.get('content-type')?.includes('application/json')
  )
    throw new Error(
      'This archived summary is unavailable. Your preparation is unchanged.'
    );
  const value = await response.json();
  if (
    workspaceStore.identityScope !== identityScope ||
    state.council !== councilId ||
    privateLocked ||
    JSON.stringify(account().cases.find(item => item.id === caseId)) !==
      signature
  )
    throw new Error(
      'Your workspace or case changed. Reopen it before viewing evidence.'
    );
  if (value?.identityScope !== identityScope) {
    workspaceStore.reset('account-changed');
    throw new Error('Your signed-in workspace changed.');
  }
  const record = value.record;
  if (value.pending || !record)
    throw new Error('This summary has no completed readable copy.');
  const {createdAt, reviewedAt, ...input} = record;
  if (
    !validDocumentInput(input) ||
    record.id !== documentId ||
    record.council !== councilId ||
    record.caseId !== caseId ||
    !['other', 'confirmation'].includes(record.metadata.documentType) ||
    record.metadata.accountReference !== reference
  )
    throw new Error('The summary does not match this account and case.');
  return {identityScope, document: structuredClone(record)};
}
async function getSavedMovingReference({councilId, identityScope}) {
  if (
    privateLocked ||
    storageLoading ||
    storageBusy ||
    !['newham', 'southwark'].includes(councilId) ||
    !identityScope ||
    workspaceStore.identityScope !== identityScope
  )
    throw new Error(
      'Reopen the moving plan from your current signed-in workspace.'
    );
  const response = await fetch('/api/vault', {
    credentials: 'same-origin',
    cache: 'no-store'
  });
  if (workspaceStore.identityScope !== identityScope)
    throw new Error(
      'Your signed-in workspace changed. No reference was copied.'
    );
  if (response.status === 401) {
    workspaceStore.reset('signed-out');
    throw new Error('Sign in again before reusing saved details.');
  }
  if (
    !response.ok ||
    !response.headers.get('content-type')?.includes('application/json')
  )
    throw new Error(
      'Saved references are unavailable. Keep preparing or enter the reference yourself.'
    );
  const value = await response.json();
  if (workspaceStore.identityScope !== identityScope)
    throw new Error(
      'Your signed-in workspace changed. No reference was copied.'
    );
  if (value?.identityScope !== identityScope) {
    workspaceStore.reset('account-changed');
    throw new Error(
      'Your signed-in workspace changed. No reference was copied.'
    );
  }
  if (value.record === null || value.record?.consent?.storage !== true)
    return null;
  const profile = value.record.accounts?.[councilId];
  if (!profile || !profile.accountReference) return null;
  if (
    typeof value.revision !== 'string' ||
    !/^[A-Za-z0-9._:-]{1,128}$/.test(value.revision)
  )
    throw new Error(
      'The saved reference could not be verified. Enter it yourself or try again.'
    );
  const details = {
    address: profile.address ?? '',
    postcode: profile.postcode ?? '',
    accountReference: profile.accountReference
  };
  for (const [key, max] of Object.entries({
    address: 300,
    postcode: 12,
    accountReference: 30
  })) {
    const text = details[key];
    if (
      typeof text !== 'string' ||
      text.length > max ||
      /[\u0000-\u0009\u000b-\u001f\u007f]/.test(text) ||
      (key !== 'address' && /[\r\n]/.test(text))
    )
      throw new Error(
        'The saved reference details could not be verified. Nothing was copied.'
      );
  }
  return details.accountReference.trim()
    ? {identityScope, revision: value.revision, councilId, ...details}
    : null;
}
movingFlow = initMoving({
  billAutofill,
  modal,
  close,
  toast,
  formDrafts,
  getCouncilId: () => state.council,
  getMoves: () => structuredClone(state.moves || []),
  getIdentityScope: () => workspaceStore.identityScope,
  getProfile: () => account().profile,
  getWorkspaceRevision: () => workspaceStore.revision,
  getSavedReference: getSavedMovingReference,
  hasStorageConsent: () => storageConsent,
  onSave: saveMovingJourney,
  onOpenHelper: openSavedMovingHelper,
  onRefund: async ({councilId}) => {
    if (
      !['newham', 'southwark'].includes(councilId) ||
      privateLocked ||
      storageBusy ||
      storageLoading
    )
      return;
    const owner = workspaceStore.identityScope;
    state = {...state, council: councilId};
    render();
    await snapshot.load();
    if (
      workspaceStore.identityScope === owner &&
      state.council === councilId &&
      !privateLocked
    )
      refund();
  }
});

async function openSavedMovingHelper({
  moveId,
  revision,
  side,
  identityScope,
  expectedRecord
}) {
  if (
    privateLocked ||
    storageLoading ||
    storageBusy ||
    identityScope !== workspaceStore.identityScope ||
    !['outgoing', 'incoming'].includes(side)
  )
    return false;
  const record = (state.moves || []).find(item => item.id === moveId);
  if (
    !record ||
    !record.reviewed ||
    record.revision !== revision ||
    JSON.stringify(record) !== JSON.stringify(expectedRecord)
  ) {
    toast('This move changed. Reopen it and review the saved answers first.');
    return false;
  }
  if (!storageConsent || !workspaceStore.ready || !workspaceStore.revision) {
    toast(
      'Save this plan securely with your permission before using its linked browser helper. You can still prepare details in this tab.'
    );
    return false;
  }
  const councilId = side === 'outgoing' ? record.fromCouncil : record.toCouncil;
  state = {...state, council: councilId};
  snapshot.clear();
  render();
  snapshot.load();
  return formAgent.openMoving(structuredClone(record), {side, identityScope});
}

function openCasePack(id) {
  if (privateLocked || storageLoading || storageBusy) return;
  const item = account().cases.find(value => value.id === id);
  if (!item) return;
  const move =
    (state.moves || []).find(value =>
      id.startsWith('move:' + value.id + ':')
    ) || null;
  const text = createCasePack({
    councilId: state.council,
    item,
    move,
    exportedOn: today()
  });
  caseExport = {
    identityScope: workspaceStore.identityScope,
    councilId: state.council,
    id,
    item: JSON.stringify(item),
    move: JSON.stringify(move),
    text
  };
  modal(
    'Review this case export',
    `<p>This downloads only this case, its saved draft and recorded history. Review the private information before sharing it. Linked documents are listed but\
 not attached; download their redacted copies separately.</p><label class="field">Case pack preview<textarea readonly rows="18">${esc(text)}</textarea></label>\
<div class="button-row">${btn('download-case-pack', 'Download reviewed case pack', 'button primary')}
${btn('case-proof', 'Review and download linked proof', 'button secondary', `data-id="${esc(id)}"`)}${btn('close-panel', 'Close')}</div>`
  );
}
function downloadCasePack() {
  const pack = caseExport;
  if (
    !pack ||
    privateLocked ||
    storageLoading ||
    pack.identityScope !== workspaceStore.identityScope ||
    pack.councilId !== state.council
  )
    return;
  const item = account().cases.find(value => value.id === pack.id),
    move =
      (state.moves || []).find(value =>
        pack.id.startsWith('move:' + value.id + ':')
      ) || null;
  if (
    JSON.stringify(item) !== pack.item ||
    JSON.stringify(move) !== pack.move
  ) {
    caseExport = null;
    toast(
      'This case changed. Reopen the export to review the current information.'
    );
    return;
  }
  download('councilo-case-pack.txt', pack.text, 'text/plain;charset=utf-8');
  caseExport = null;
  close();
}
