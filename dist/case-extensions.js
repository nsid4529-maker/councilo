import {
  validArrangementComparisonHistory,
  validArrangementComparisonUpdate,
} from './arrangement-comparison.js';
import {isBereavementRequest} from './bereavement-request.js';
import {isOverlapBills} from './overlap-bills.js';
import {isOmbudsmanPreparation, validOmbudsmanPreparationUpdate} from './ombudsman-preparation.js';
import {validNoticeFacts, validNoticeFactsUpdate} from './notice-facts.js';
import {
  isValidLandlordReport,
  validLandlordReportUpdate,
  landlordEarlierComplaint,
} from './landlord-report.js';
import {
  validArrearsTimeline,
  validArrearsTimelineUpdate,
  arrearsNewDocumentLinks,
} from './arrears-timeline.js';
import {isValidEvidenceChecklist, validEvidenceChecklistUpdate} from './evidence-checklist.js';
import {isValidCtrPreparation, validCtrPreparationUpdate} from './ctr-preparation.js';
import {
  isValidRegistrationProgress,
  validRegistrationProgressUpdate,
  registrationProgressCanFinish,
} from './registration-progress.js';
import {
  isValidHouseholdProgress,
  validHouseholdProgressUpdate,
  householdProgressCanComplete,
} from './household-progress.js';
import {
  affordabilityHistory,
  affordabilityFromCase,
  validAffordabilityHistoryCase,
  validAffordabilityHistoryUpdate,
  validAffordabilityAdvice,
  validAffordabilityAdviceUpdate,
  affordabilityAdviceDocumentRefs,
} from './affordability-model.js';
import {
  validBillHistory,
  validBillHistoryUpdate,
  billHistoryCanFinish,
} from './bill-history-model.js';
import {isValidRefund, validRefundUpdate, refundDraft} from './refund-model.js';
import {
  isValidMoveRecovery,
  validMoveRecoveryUpdate,
  moveRecoveryCanResolve,
} from './move-recovery-model.js';
import {
  isValidCorrespondence,
  validCorrespondenceUpdate,
  correspondenceDraftSnapshot,
} from './correspondence-model.js';

// Every optional domain field is declared here once. Validators receive the
// whole case because completion, contact logs and legacy notes are evidence too.
const unchangedLogs = (previous, next) =>
  previous.logs.every(
    (log, index) => log.date === next?.logs[index]?.date && log.text === next?.logs[index]?.text,
  );
const noLinks = () => [];
const allow = () => true;
const optional = (key, validate) => (item, council) =>
  item[key] === undefined || validate(item[key], item, council);
const update =
  (key, validate, {initial = false, logs = () => false} = {}) =>
  (previous, next) =>
    (!previous && !initial) ||
    (validate(previous?.[key], next?.[key]) &&
      (!previous || !logs(previous, next) || unchangedLogs(previous, next)));
const descriptor = (key, validate, validateUpdate = allow, documentLinks = noLinks) =>
  Object.freeze({key, validate, validateUpdate, documentLinks});

export const CASE_EXTENSIONS = Object.freeze([
  descriptor(
    'arrangementComparison',
    (item, council) => validArrangementComparisonHistory(item.arrangementComparison, item, council),
    validArrangementComparisonUpdate,
  ),
  descriptor(
    'refund',
    (item, council) =>
      !Object.hasOwn(item, 'refund') ||
      (item.type === 'refund' && isValidRefund(item.refund) && item.refund.councilId === council),
    (previous, next) =>
      !previous?.refund ||
      (validRefundUpdate(previous.refund, next?.refund) &&
        (!(
          previous.refund.sentOn ||
          previous.refund.acknowledgedOn ||
          previous.refund.chasedOn ||
          previous.refund.receivedOn
        ) ||
          unchangedLogs(previous, next))),
  ),
  descriptor(
    'moveRecovery',
    optional(
      'moveRecovery',
      (value, item, council) =>
        item.type === 'move-recovery' &&
        isValidMoveRecovery(value) &&
        value.oldCouncil === council &&
        (item.status !== 'Done' || moveRecoveryCanResolve(value)),
    ),
    (previous, next) =>
      !previous?.moveRecovery ||
      (validMoveRecoveryUpdate(previous.moveRecovery, next?.moveRecovery) &&
        (!previous.moveRecovery.events.length || unchangedLogs(previous, next))),
  ),
  descriptor(
    'correspondence',
    optional('correspondence', (value) => isValidCorrespondence(value)),
    (previous, next) => {
      if (!previous) return true;
      if (!validCorrespondenceUpdate(previous.correspondence, next?.correspondence)) return false;
      if (
        (previous.correspondence?.entries.length ||
          previous.correspondence?.complaint?.events.length) &&
        !unchangedLogs(previous, next)
      )
        return false;
      const ids = new Set((previous.correspondence?.entries || []).map((entry) => entry.id));
      const draft = correspondenceDraftSnapshot(
        previous,
        previous.refund ? refundDraft(previous.refund) : '',
      );
      return !(next?.correspondence?.entries || []).some(
        (entry) => !ids.has(entry.id) && entry.kind === 'received' && entry.outgoingDraft !== draft,
      );
    },
    (previous, next, council) => {
      const ids = new Set((previous?.correspondence?.entries || []).map((entry) => entry.id));
      return (next.correspondence?.entries || [])
        .filter((entry) => entry.documentId && !ids.has(entry.id))
        .map((entry) => ({id: entry.documentId, council, caseId: next.id}));
    },
  ),
  descriptor(
    'billHistory',
    optional(
      'billHistory',
      (value, item, council) =>
        item.type === 'bill-history' &&
        validBillHistory(value) &&
        value.councilId === council &&
        (item.status !== 'Done' || billHistoryCanFinish(value)),
    ),
    update('billHistory', validBillHistoryUpdate),
  ),
  descriptor(
    'householdProgress',
    optional(
      'householdProgress',
      (value, item, council) =>
        item.type === 'household-progress' &&
        isValidHouseholdProgress(value) &&
        value.councilId === council &&
        (item.status !== 'Done' || householdProgressCanComplete(value)),
    ),
    update('householdProgress', validHouseholdProgressUpdate, {
      logs: (previous) => previous.householdProgress?.events.length,
    }),
  ),
  descriptor(
    'registrationProgress',
    optional(
      'registrationProgress',
      (value, item, council) =>
        item.type === 'registration' &&
        isValidRegistrationProgress(value) &&
        value.councilId === council &&
        (item.status !== 'Done' ||
          (registrationProgressCanFinish(value) &&
            !value.checkDate &&
            !item.deadline &&
            !item.hearingDate &&
            !(
              typeof item.correspondence?.nextAction === 'string' &&
              item.correspondence.nextAction.trim()
            ) &&
            !item.correspondence?.checkDate)),
    ),
    update('registrationProgress', validRegistrationProgressUpdate, {
      logs: (previous, next) =>
        previous.registrationProgress?.events.length || next?.registrationProgress?.events.length,
    }),
  ),
  descriptor(
    'landlordReport',
    optional(
      'landlordReport',
      (value, item, council) =>
        item.type === 'landlord-report' &&
        isValidLandlordReport(value) &&
        value.councilId === council &&
        (value.draftStage !== 'review' || Boolean(landlordEarlierComplaint(item))),
    ),
    update('landlordReport', validLandlordReportUpdate, {
      initial: true,
      logs: (previous, next) => previous.landlordReport || next?.landlordReport,
    }),
  ),
  descriptor(
    'affordabilityAdvice',
    optional(
      'affordabilityAdvice',
      (value, item, council) =>
        item.type === 'affordability' &&
        validAffordabilityHistoryCase(item) &&
        affordabilityFromCase(item)?.councilId === council &&
        validAffordabilityAdvice(value),
    ),
    (previous, next) =>
      validAffordabilityAdviceUpdate(
        previous?.affordabilityAdvice,
        next?.affordabilityAdvice,
        affordabilityFromCase(next)?.accountReference,
        {allowInitialHistory: !previous},
      ) &&
      (!previous ||
        !(
          previous.affordabilityAdvice?.events.length || next?.affordabilityAdvice?.events.length
        ) ||
        unchangedLogs(previous, next)),
    (previous, next, council) => {
      const ids = new Set(
        affordabilityAdviceDocumentRefs(previous?.affordabilityAdvice, next.affordabilityAdvice),
      );
      return (next.affordabilityAdvice?.events || [])
        .slice(previous?.affordabilityAdvice?.events.length || 0)
        .flatMap((event) =>
          event.documentIds
            .filter((id) => ids.has(id))
            .map((id) => ({
              id,
              council,
              caseId: next.id,
              adviser: true,
              accountReference: event.accountReference,
            })),
        );
    },
  ),
  descriptor(
    'ctrPreparation',
    optional(
      'ctrPreparation',
      (value, item, council) =>
        item.type === 'ctr-preparation' &&
        isValidCtrPreparation(value) &&
        value.councilId === council,
    ),
    update('ctrPreparation', validCtrPreparationUpdate),
  ),
  descriptor(
    'arrearsTimeline',
    optional(
      'arrearsTimeline',
      (value, item, council) =>
        item.type === 'arrears-timeline' &&
        validArrearsTimeline(value) &&
        value.councilId === council,
    ),
    update('arrearsTimeline', validArrearsTimelineUpdate, {
      initial: true,
      logs: (previous, next) =>
        previous.arrearsTimeline?.entries.length || next?.arrearsTimeline?.entries.length,
    }),
    (previous, next, council) =>
      arrearsNewDocumentLinks(previous?.arrearsTimeline, next.arrearsTimeline).map((link) => ({
        ...link,
        council,
        caseId: next.id,
        arrears: true,
      })),
  ),
  descriptor(
    'evidenceChecklist',
    optional(
      'evidenceChecklist',
      (value, item, council) =>
        item.type === 'evidence-checklist' &&
        isValidEvidenceChecklist(value) &&
        value.councilId === council,
    ),
    update('evidenceChecklist', validEvidenceChecklistUpdate, {
      initial: true,
      logs: (previous, next) =>
        previous.evidenceChecklist?.events.length || next?.evidenceChecklist?.events.length,
    }),
  ),
  descriptor(
    'noticeFacts',
    (item, council) => validNoticeFacts(item.noticeFacts, council),
    update('noticeFacts', validNoticeFactsUpdate, {
      logs: (previous, next) => previous.noticeFacts?.length || next?.noticeFacts?.length,
    }),
    (previous, next, council) =>
      (next.noticeFacts || [])
        .slice(previous?.noticeFacts?.length || 0)
        .map((fact) => ({id: fact.documentId, council, caseId: next.id, notice: fact})),
  ),
  descriptor(
    'ombudsmanPreparation',
    optional('ombudsmanPreparation', (value) => isOmbudsmanPreparation(value)),
    update('ombudsmanPreparation', validOmbudsmanPreparationUpdate, {initial: true}),
  ),
  descriptor(
    'bereavementRequest',
    optional('bereavementRequest', (value) => isBereavementRequest(value)),
  ),
  descriptor(
    'overlapBills',
    optional('overlapBills', (value, item, council) => isOverlapBills(value, council)),
  ),
]);
export const CASE_EXTENSION_KEYS = Object.freeze(CASE_EXTENSIONS.map((extension) => extension.key));
export const validCaseExtensions = (item, council) =>
  CASE_EXTENSIONS.every((extension) => extension.validate(item, council)) &&
  (!affordabilityHistory(item).length ||
    (validAffordabilityHistoryCase(item) && affordabilityFromCase(item)?.councilId === council));
export const validCaseExtensionUpdates = (previous, next) =>
  CASE_EXTENSIONS.every((extension) => extension.validateUpdate(previous, next)) &&
  (!previous || validAffordabilityHistoryUpdate(previous, next));
export const caseExtensionDocumentLinks = (previous, next, council) =>
  CASE_EXTENSIONS.flatMap((extension) => extension.documentLinks(previous, next, council));
