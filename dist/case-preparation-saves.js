import {bereavementRequestCase} from './bereavement-request.js';
import {overlapBillsCase} from './overlap-bills.js';
import {supportOverpaymentCase} from './support-overpayment.js';
import {discountRemovalCase} from './discount-removal.js';
import {
  arrangementComparisonCase,
  arrangementComparisonSourcesMatch,
  arrangementToday,
  validArrangementPreparedOn
} from './arrangement-comparison.js';
import {
  isOmbudsmanPreparation,
  isOmbudsmanCheckDate,
  ombudsmanToday
} from './ombudsman-preparation.js';
import {feeReviewFromCase, feeReviewCase} from './fee-review-model.js';
import {
  affordabilityFromCase,
  affordabilityCase,
  affordabilityAdviceCase
} from './affordability-model.js';
import {ctrPreparationCase} from './ctr-preparation.js';
import {landlordReportCase} from './landlord-report.js';
import {
  registrationProgressCase,
  registrationMovingSource,
  registrationProgressCanFinish
} from './registration-progress.js';
import {householdProgressCase} from './household-progress.js';
import {billHistoryCase} from './bill-history-model.js';
import {correspondenceCase} from './correspondence-model.js';
import {
  paymentChangeFromCase,
  paymentChangeCase
} from './payment-change-model.js';
import {arrearsTimelineCase} from './arrears-timeline.js';
import {evidenceChecklistCase} from './evidence-checklist.js';
import {premiumFromCase, premiumCase} from './premium-model.js';
import {COUNCILS} from './councils.js';
import {billRequestCase} from './bill-request.js';
import {pendingBandCase} from './cost-estimate.js';
import {previousOccupierCase} from './move-recovery-model.js';

// Read the current workspace for every action; never retain a resident snapshot between saves.
export function createCasePreparationSaves(
  getContext,
  {arrangementDay = arrangementToday, ombudsmanDay = ombudsmanToday} = {}
) {
  function reject(
    message = 'Not saved. Check your reviewed answers and reopen this case if its details changed. Your draft is still here.'
  ) {
    getContext().toast?.(message);
    return false;
  }
  function ready(metadata) {
    const c = getContext();
    if (
      !metadata ||
      !metadata.identityScope ||
      metadata.identityScope !== c.workspaceStore.identityScope ||
      metadata.councilId !== c.state.council
    )
      return reject(
        'Your account or council changed. Keep your draft and reopen the case in the right account.'
      );
    if (c.privateLocked || c.storageLoading)
      return reject(
        'Wait for your account to finish opening, then reopen this case before saving.'
      );
    if (c.storageBusy)
      return reject(
        'Another save is still running. Keep this draft and try again when it finishes.'
      );
    if (
      metadata.sessionEpoch !== undefined &&
      metadata.sessionEpoch !== c.authEpoch
    )
      return reject(
        'Your sign-in session changed. Reopen this case before saving.'
      );
    if (
      metadata.expectedStorageConsent !== undefined &&
      metadata.expectedStorageConsent !== c.storageConsent
    )
      return reject(
        'Your saving choice changed. Reopen this case and confirm how to save your draft.'
      );
    return true;
  }
  function failedCommit(metadata) {
    const c = getContext();
    if (
      metadata.identityScope !== c.workspaceStore.identityScope ||
      metadata.councilId !== c.state.council ||
      (metadata.sessionEpoch !== undefined &&
        metadata.sessionEpoch !== c.authEpoch)
    )
      return false;
    return reject(
      getContext().storageWarning ||
        'Saving could not be confirmed. Keep your draft and check the workspace before retrying.'
    );
  }
  async function saveExtension(nextCase, metadata, rebuild, {
    existingOnly = false,
    staleMessage = 'This case changed since you opened it. Keep your draft and reopen the latest case before saving.',
    mismatchMessage = 'The saved case would differ from your reviewed preparation. Reopen the case and review it again; nothing was saved.'
  } = {}) {
    if (!ready(metadata)) return false;
    const {state, account, commitJourneyWorkspace} = getContext();
    if (!nextCase || typeof nextCase.id !== 'string') return reject();
    const existing = account().cases.find(item => item.id === nextCase.id) || null;
    if ((existingOnly && !existing) ||
        JSON.stringify(existing) !== JSON.stringify(metadata.originalCase || null)) return reject(staleMessage);
    if (!existing && account().cases.length >= 500)
      return reject('Your workspace has reached its case limit. Keep a copy of this draft before making space.');
    let expected;
    try { expected = rebuild(existing); }
    catch (error) { return reject(error.message); }
    if (!expected) return false;
    if (JSON.stringify(expected) !== JSON.stringify(nextCase)) return reject(mismatchMessage);
    const next = structuredClone(state), items = next.accounts[metadata.councilId].cases;
    const index = items.findIndex(item => item.id === nextCase.id);
    if (index < 0) items.unshift(structuredClone(expected));
    else items[index] = structuredClone(expected);
    return (await commitJourneyWorkspace(next, {...metadata, protectPendingSave: true}))
      ? structuredClone(expected) : failedCommit(metadata);
  }

  async function saveCasePreparation(nextCase, metadata, rebuild) {
    if (!ready(metadata)) return false;
    const {residentReady, authEpoch, storageConsent} = getContext();
    if (!residentReady() || typeof metadata.storageConsent !== 'boolean' ||
        metadata.sessionEpoch !== authEpoch || typeof metadata.expectedStorageConsent !== 'boolean' ||
        metadata.expectedStorageConsent !== storageConsent || nextCase?.id !== metadata.originalCase?.id) return reject();
    return saveExtension(nextCase, metadata, rebuild, {existingOnly: true});
  }

  function saveBereavementRequest(nextCase, metadata) {
    if (!ready(metadata)) return false;
    return saveCasePreparation(nextCase, metadata, (item) =>
      bereavementRequestCase(nextCase.bereavementRequest, item)
    );
  }

  async function saveReviewedRequest(value, draft, metadata, rebuild) {
    if (!ready(metadata)) return false;
    const c = getContext();
    if (!c.residentReady() || typeof metadata.storageConsent !== 'boolean' || metadata.sessionEpoch !== c.authEpoch ||
        typeof metadata.expectedStorageConsent !== 'boolean' || metadata.expectedStorageConsent !== c.storageConsent ||
        value?.councilId !== metadata.councilId || !validArrangementPreparedOn(metadata.preparedOn, arrangementDay())) return reject();
    const build = item => rebuild(item, value, draft, metadata.preparedOn, metadata.caseId, arrangementDay());
    let next;
    try { next = build(metadata.originalCase); }
    catch (error) { return reject(error.message); }
    return saveExtension(next, metadata, build);
  }

  function saveOverlapBills(nextCase, metadata) {
    if (!ready(metadata)) return false;
    return saveCasePreparation(nextCase, metadata, (item) =>
      overlapBillsCase(nextCase.overlapBills, item)
    );
  }

  async function saveArrangementComparison(value, draft, metadata) {
    const {state, account} = getContext();
    if (!ready(metadata)) return false;
    if (
      !metadata ||
      metadata.councilId !== state.council ||
      JSON.stringify(metadata.originalPayments) !==
        JSON.stringify(account().payments) ||
      !arrangementComparisonSourcesMatch(
        value,
        account().payments,
        metadata.councilId
      )
    )
      return reject(
        'Your payment records changed. Keep this draft and prepare the comparison again using the latest records.'
      );
    let next;
    if (!validArrangementPreparedOn(metadata.preparedOn, arrangementDay()))
      return reject(
        'The comparison date could not be checked. Prepare and review the comparison again before saving.'
      );
    try {
      next = arrangementComparisonCase(
        metadata.originalCase,
        value,
        draft,
        metadata.preparedOn
      );
    } catch (error) {
      return reject(error.message);
    }
    return saveCasePreparation(next, metadata, (item) =>
      arrangementComparisonCase(item, value, draft, metadata.preparedOn)
    );
  }

  async function saveSupportOverpayment(value, draft, metadata) {
    if (!ready(metadata)) return false;
    if (value?.councilId !== metadata.councilId ||
        !validArrangementPreparedOn(metadata.preparedOn, arrangementDay()))
      return reject('Check the council and preparation date, then review this overpayment query again.');
    let next;
    try { next = supportOverpaymentCase(metadata.originalCase, value, draft, metadata.preparedOn); }
    catch (error) { return reject(error.message); }
    return saveCasePreparation(next, metadata, item =>
      supportOverpaymentCase(item, value, draft, metadata.preparedOn));
  }

  async function saveDiscountRemoval(value, draft, metadata) {
    if (!ready(metadata)) return false;
    if (value?.councilId !== metadata.councilId ||
        !validArrangementPreparedOn(metadata.preparedOn, arrangementDay()))
      return reject('Check the council and preparation date, then review this discount query again.');
    let next;
    try { next = discountRemovalCase(metadata.originalCase, value, draft, metadata.preparedOn); }
    catch (error) { return reject(error.message); }
    return saveCasePreparation(next, metadata, item =>
      discountRemovalCase(item, value, draft, metadata.preparedOn));
  }

  async function getOverlapSources({councilId, identityScope}) {
    const {
      state,
      residentReady,
      privateLocked,
      storageLoading,
      storageBusy,
      workspaceStore
    } = getContext();
    if (
      !residentReady() ||
      privateLocked ||
      storageLoading ||
      storageBusy ||
      !identityScope ||
      identityScope !== workspaceStore.identityScope ||
      councilId !== state.council
    )
      throw new Error('Reopen your current case.');
    const keys = [
      'oldAddress',
      'newAddress',
      'oldAccountReference',
      'newAccountReference',
      'moveOutDate',
      'moveInDate',
      'oldTenancyEndDate',
      'newTenancyStartDate',
      'oldOwnershipEndDate',
      'newOwnershipStartDate'
    ];
    return {
      identityScope,
      councilId,
      moves: (state.moves || []).map((move) => ({
        id: move.id,
        fromCouncil: move.fromCouncil,
        toCouncil: move.toCouncil,
        details: Object.fromEntries(
          keys.map((key) => [key, move.details[key] || ''])
        )
      })),
      billHistories: ['newham', 'southwark'].flatMap((id) =>
        state.accounts[id].cases
          .filter((item) => item.billHistory)
          .map((item) => ({
            councilId: id,
            caseId: item.id,
            title: item.title,
            record: structuredClone(item.billHistory)
          }))
      )
    };
  }

  async function saveOmbudsmanPreparation(value, metadata) {
    const {
      state,
      residentReady,
      privateLocked,
      storageLoading,
      storageBusy,
      storageConsent,
      authEpoch,
      workspaceStore,
      account,
      commitJourneyWorkspace
    } = getContext();
    if (!ready(metadata)) return false;
    if (
      !residentReady() ||
      privateLocked ||
      storageLoading ||
      storageBusy ||
      !metadata ||
      metadata.storageConsent !== true ||
      !metadata.identityScope ||
      metadata.identityScope !== workspaceStore.identityScope ||
      metadata.councilId !== state.council ||
      metadata.sessionEpoch !== authEpoch ||
      !isOmbudsmanPreparation(value) ||
      value.awarenessDate > ombudsmanDay()
    )
      return reject();
    const existing = account().cases.find(
      (item) => item.id === metadata.originalCase?.id
    );
    if (
      !existing ||
      JSON.stringify(existing) !== JSON.stringify(metadata.originalCase)
    )
      return reject(
        'This case changed since you opened it. Keep your draft and reopen the latest case before saving.'
      );
    const next = structuredClone(state),
      items = next.accounts[metadata.councilId].cases;
    const changed = {
      ...structuredClone(existing),
      ombudsmanPreparation: structuredClone(value)
    };
    if (metadata.personalCheckDate !== undefined) {
      if (existing.status === 'Done' || !isOmbudsmanCheckDate(metadata.personalCheckDate, {asOf: ombudsmanDay()}))
        return reject('Choose today or a future personal check date on an open case. No notice dates were changed.');
      changed.checkDate = metadata.personalCheckDate;
    }
    items[items.findIndex((item) => item.id === existing.id)] = changed;
    return (await commitJourneyWorkspace(next, {
      ...metadata,
      protectPendingSave: true
    }))
      ? structuredClone(changed)
      : failedCommit(metadata);
  }

  async function saveFeeReview(nextCase, metadata) {
    return saveExtension(nextCase, metadata, existing => {
      if (typeof metadata.reopen !== 'boolean') return reject('Confirm whether to reopen this case before saving.');
      const record = feeReviewFromCase(nextCase);
      if (!record || record.councilId !== metadata.councilId)
        return reject('These preparation details could not be checked for your chosen council. Reopen the case and review them again.');
      return feeReviewCase(record, nextCase.issue.draft, existing, nextCase.id, {reopen: metadata.reopen});
    }, {staleMessage: 'This fee review changed. Reopen it before saving.'});
  }

  async function saveAffordability(nextCase, metadata) {
    return saveExtension(nextCase, metadata, existing => {
      if (metadata.adviserAdvice !== true && typeof metadata.reopen !== 'boolean') return reject();
      if (metadata.adviserAdvice === true && (!existing || metadata.event || metadata.reopen)) return reject();
      const record = affordabilityFromCase(nextCase);
      if (!record || record.councilId !== metadata.councilId)
        return reject('These preparation details could not be checked for your chosen council. Reopen the case and review them again.');
      return metadata.adviserAdvice === true ? affordabilityAdviceCase(nextCase.affordabilityAdvice, existing)
        : affordabilityCase(record, nextCase.issue.draft, existing, nextCase.id,
          {reopen: metadata.reopen, event: metadata.event || null});
    }, {staleMessage: 'This payment-plan preparation changed. Reopen it before saving.'});
  }

  async function saveCtrPreparation(nextCase, metadata) {
    const {
      state,
      privateLocked,
      storageLoading,
      storageBusy,
      storageConsent,
      workspaceStore,
      account,
      commitJourneyWorkspace
    } = getContext();
    if (!ready(metadata)) return false;
    if (
      !metadata ||
      privateLocked ||
      storageLoading ||
      storageBusy ||
      !metadata.identityScope ||
      metadata.identityScope !== workspaceStore.identityScope ||
      metadata.councilId !== state.council
    )
      return reject();
    const existing =
      account().cases.find((item) => item.id === nextCase?.id) || null;
    if (
      JSON.stringify(existing) !==
        JSON.stringify(metadata.originalCase || null) ||
      (!existing && account().cases.length >= 500)
    )
      return reject();
    let expected;
    try {
      expected = ctrPreparationCase(
        nextCase.ctrPreparation,
        existing,
        nextCase.id
      );
    } catch (error) {
      return reject(error.message);
    }
    if (
      nextCase.ctrPreparation.councilId !== metadata.councilId ||
      JSON.stringify(expected) !== JSON.stringify(nextCase)
    )
      return reject();
    const next = structuredClone(state),
      items = next.accounts[metadata.councilId].cases,
      index = items.findIndex((item) => item.id === nextCase.id);
    if (index < 0) items.unshift(expected);
    else items[index] = expected;
    return (
      (await commitJourneyWorkspace(next, {
        identityScope: metadata.identityScope,
        storageConsent: metadata.storageConsent,
        protectPendingSave: true
      })) || failedCommit(metadata)
    );
  }

  function getLandlordSources({councilId, identityScope}) {
    const {
      state,
      residentReady,
      storageLoading,
      storageBusy,
      workspaceStore,
      account
    } = getContext();
    if (
      !residentReady() ||
      storageLoading ||
      storageBusy ||
      state.council !== councilId ||
      workspaceStore.identityScope !== identityScope
    )
      throw new Error('Your workspace changed. Reopen the follow-up.');
    const sources = [];
    for (const item of account().cases) {
      const registration = item.registrationProgress;
      if (registration?.address)
        sources.push({
          id: 'registration:' + item.id,
          label: 'Registration property: ' + registration.address,
          councilId,
          fields: {
            address: registration.address,
            postcode: registration.postcode
          }
        });
    }
    for (const move of state.moves || []) {
      if (!move.reviewed) continue;
      const d = move.details;
      if (move.fromCouncil === councilId)
        sources.push({
          id: 'move:' + move.id + ':outgoing',
          label: 'Saved moving plan — old property: ' + d.oldAddress,
          councilId,
          fields: {
            address: d.oldAddress,
            postcode: d.oldPostcode,
            accountReference: d.oldAccountReference || '',
            tenancyEnd: d.oldTenancyEndDate,
            moveOutDate: d.moveOutDate
          }
        });
      if (move.toCouncil === councilId)
        sources.push({
          id: 'move:' + move.id + ':incoming',
          label: 'Saved moving plan — new property: ' + d.newAddress,
          councilId,
          fields: {
            address: d.newAddress,
            postcode: d.newPostcode,
            accountReference: d.newAccountReference || '',
            tenancyStart: d.newTenancyStartDate,
            moveInDate: d.moveInDate
          }
        });
    }
    return structuredClone(sources);
  }

  async function saveLandlordReport(nextCase, metadata) {
    return saveExtension(nextCase, metadata, existing => {
      const {residentReady, storageConsent, state} = getContext();
      if (!residentReady() || metadata.expectedStorageConsent !== storageConsent ||
          typeof metadata.reopen !== 'boolean' || nextCase.landlordReport?.councilId !== state.council) return reject();
      return landlordReportCase(nextCase.landlordReport, existing, nextCase.id,
        {chase: metadata.chase, reopen: metadata.reopen});
    });
  }

  async function saveRegistrationProgress(nextCase, metadata) {
    const {
      state,
      privateLocked,
      storageLoading,
      storageBusy,
      workspaceStore,
      account,
      commitJourneyWorkspace
    } = getContext();
    if (!ready(metadata)) return false;
    if (metadata.originalMovingRecord != null) {
      const move = (state.moves || []).find(item => item.id === metadata.originalMovingRecord.id);
      const source = registrationMovingSource(move, metadata.councilId);
      if (!source || source.firstBillReceived ||
          JSON.stringify(move) !== JSON.stringify(metadata.originalMovingRecord))
        return reject('The saved moving report changed. Reopen the chaser and review its registration details again.');
    }
    if (
      privateLocked ||
      storageLoading ||
      storageBusy ||
      workspaceStore.identityScope !== metadata.identityScope ||
      state.council !== metadata.councilId
    )
      return reject();
    const existing =
      account().cases.find((item) => item.id === nextCase.id) || null;
    if (
      JSON.stringify(existing) !==
        JSON.stringify(metadata.originalCase || null) ||
      (!existing && account().cases.length >= 500) ||
      nextCase.registrationProgress?.councilId !== metadata.councilId
    )
      return reject();
    let expected;
    try {
      expected = registrationProgressCase(
        nextCase.registrationProgress,
        existing,
        nextCase.id
      );
    } catch (error) {
      return reject(error.message);
    }
    if (JSON.stringify(expected) !== JSON.stringify(nextCase))
      return reject(
        'The saved case would differ from your reviewed preparation. Reopen the case and review it again; nothing was saved.'
      );
    const next = structuredClone(state),
      a = next.accounts[metadata.councilId],
      index = a.cases.findIndex((item) => item.id === nextCase.id);
    if (index < 0) a.cases.unshift(structuredClone(nextCase));
    else a.cases[index] = structuredClone(nextCase);
    if (registrationProgressCanFinish(nextCase.registrationProgress)) {
      a.profile.referenceReady = true;
      a.profile.registrationStatus = 'reference-ready';
    } else if (
      !a.profile.referenceReady &&
      nextCase.registrationProgress.events.some(
        (event) => event.kind === 'registered'
      )
    )
      a.profile.registrationStatus = 'waiting-for-bill';
    return (await commitJourneyWorkspace(next, {
      ...metadata,
      protectPendingSave: true
    }))
      ? structuredClone(nextCase)
      : failedCommit(metadata);
  }

  async function saveHouseholdProgress(nextCase, metadata) {
    return saveExtension(nextCase, metadata, existing => {
      if (typeof metadata.reopen !== 'boolean' || nextCase.householdProgress?.councilId !== metadata.councilId) return reject();
      const guidance = COUNCILS[metadata.councilId].householdProgressGuidance[
        nextCase.householdProgress.kind === 'ctr-review' ? 'ctr' : 'maintenance'];
      return householdProgressCase(nextCase.householdProgress, existing, nextCase.id, {guidance, reopen: metadata.reopen});
    });
  }

  async function saveBillHistory(nextCase, metadata) {
    return saveExtension(nextCase, metadata, existing => {
      if (typeof metadata.finish !== 'boolean' || nextCase.billHistory?.councilId !== metadata.councilId) return reject();
      return billHistoryCase(nextCase.billHistory, existing, nextCase.id,
        {checkDate: nextCase.checkDate, finish: metadata.finish});
    });
  }

  async function saveCorrespondenceCase(nextCase, metadata) {
    return saveExtension(nextCase, metadata, existing => {
      if (metadata.reopen !== undefined && typeof metadata.reopen !== 'boolean') return reject();
      return correspondenceCase(nextCase.correspondence, existing, {reopen: metadata.reopen === true});
    }, {existingOnly: true,
      staleMessage: 'This correspondence case changed or is no longer available. Keep your draft and reopen the case list.',
      mismatchMessage: 'Only the reviewed reply and follow-up can be saved here. Reopen this case.'});
  }

  async function savePaymentChange(nextCase, metadata) {
    return saveExtension(nextCase, metadata, existing => {
      if (typeof metadata.reopen !== 'boolean') return reject();
      const record = paymentChangeFromCase(nextCase);
      if (!record || record.councilId !== metadata.councilId)
        return reject('These preparation details could not be checked for your chosen council. Reopen the case and review them again.');
      return paymentChangeCase(record, nextCase.issue.draft, existing, nextCase.id, {reopen: metadata.reopen});
    });
  }

  async function saveArrearsTimeline(nextCase, metadata) {
    return saveExtension(nextCase, metadata, existing => {
      if (typeof metadata.reopen !== 'boolean' || nextCase.arrearsTimeline?.councilId !== metadata.councilId) return reject();
      return arrearsTimelineCase(nextCase.arrearsTimeline, nextCase.issue.draft, existing, nextCase.id, {reopen: metadata.reopen});
    });
  }

  async function saveEvidenceChecklist(nextCase, metadata) {
    return saveExtension(nextCase, metadata, existing => {
      if (typeof metadata.reopen !== 'boolean' || nextCase.evidenceChecklist?.councilId !== metadata.councilId) return reject();
      return evidenceChecklistCase(nextCase.evidenceChecklist, existing, nextCase.id, {reopen: metadata.reopen});
    });
  }

  async function savePremium(nextCase, metadata) {
    return saveExtension(nextCase, metadata, existing => {
      if (typeof metadata.reopen !== 'boolean') return reject();
      const record = premiumFromCase(nextCase);
      if (!record || record.councilId !== metadata.councilId)
        return reject('These preparation details could not be checked for your chosen council. Reopen the case and review them again.');
      return premiumCase(record, existing, nextCase.id, {reopen: metadata.reopen});
    });
  }

  return {
    savePendingBand: (value, draft, metadata) => saveReviewedRequest(value, draft, metadata, pendingBandCase),
    savePreviousOccupier: (value, draft, metadata) => saveReviewedRequest(value, draft, metadata, previousOccupierCase),
    saveBillRequest: (value, draft, metadata) => saveReviewedRequest(value, draft, metadata, billRequestCase),
    saveCasePreparation,
    saveBereavementRequest,
    saveOverlapBills,
    saveArrangementComparison,
    saveSupportOverpayment,
    saveDiscountRemoval,
    getOverlapSources,
    saveOmbudsmanPreparation,
    saveFeeReview,
    saveAffordability,
    saveCtrPreparation,
    getLandlordSources,
    saveLandlordReport,
    saveRegistrationProgress,
    saveHouseholdProgress,
    saveBillHistory,
    saveCorrespondenceCase,
    savePaymentChange,
    saveArrearsTimeline,
    saveEvidenceChecklist,
    savePremium
  };
}
