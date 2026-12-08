import {isBereavementRequest} from './bereavement-request.js';
import {isOverlapBills, OVERLAP_DATE_LABELS} from './overlap-bills.js';
import {noticeFactLines, validNoticeFacts} from './notice-facts.js';
import {isValidLandlordReport} from './landlord-report.js';
import {
  validArrearsTimeline,
  arrearsTimelineGroups,
  ARREARS_KINDS,
  arrearsMoney
} from './arrears-timeline.js';
import {
  isValidEvidenceChecklist,
  EVIDENCE_KINDS,
  EVIDENCE_EVENTS
} from './evidence-checklist.js';
import {premiumFromCase, PREMIUM_USES} from './premium-model.js';
import {
  isValidCtrPreparation,
  CTR_STAGES,
  CTR_TOPICS,
  CTR_READY
} from './ctr-preparation.js';
import {
  isValidRegistrationProgress,
  REGISTRATION_EVENTS
} from './registration-progress.js';
import {
  validAffordabilityAdvice,
  affordabilityFromCase,
  AFFORDABILITY_PREPARATION,
  AFFORDABILITY_ADVICE_OUTCOMES,
  AFFORDABILITY_FREQUENCIES
} from './affordability-model.js';
import {
  isValidHouseholdProgress,
  HOUSEHOLD_PROGRESS_EVENTS
} from './household-progress.js';
import {validBillHistory, BILL_KINDS} from './bill-history-model.js';
import {
  isValidCorrespondence,
  CORRESPONDENCE_CHANNELS,
  COMPLAINT_TRACKS,
  COMPLAINT_EVENT_KINDS,
  COMPLAINT_STAGES
} from './correspondence-model.js';
import {
  isValidMoveRecovery,
  MOVE_RECOVERY_EVENTS,
  MOVE_RECOVERY_EVIDENCE
} from './move-recovery-model.js';
import {
  MOVING_CASE_SIDES,
  isValidMovingRecord,
  movingReportTracks
} from './moving-model.js';
import {isValidRefund} from './refund-model.js';

const names = {newham: 'Newham', southwark: 'Southwark'};
const factLabels = {
  kind: 'Issue kind',
  noticeStage: 'Notice stage recorded in issue facts',
  deadline: 'Deadline recorded in issue facts',
  hearingDate: 'Hearing date recorded in issue facts',
  checkDate: 'Check date recorded in issue facts',
  what: 'What happened',
  outcome: 'Requested outcome',
  intent: 'Route',
  contactDate: 'Previous contact date',
  reference: 'Enquiry / acknowledgement reference',
  confirmation: 'Written confirmation recorded by resident',
  followUp: 'Follow-up',
  evidence: 'Evidence labels — not attachments'
};
const moveLabels = {
  oldAddress: 'Address leaving',
  newAddress: 'Address moving to',
  forwardingAddress: 'Forwarding address',
  oldPostcode: 'Old postcode',
  newPostcode: 'New postcode',
  fullName: 'Name',
  email: 'Email',
  phone: 'Telephone',
  otherAdults: 'Other adults',
  landlordName: 'Landlord',
  landlordAddress: 'Landlord address',
  tenure: 'Housing arrangement',
  moveOutDate: 'Move-out date',
  moveInDate: 'Move-in date',
  oldTenancyEndDate: 'Old tenancy end',
  newTenancyStartDate: 'New tenancy start',
  oldOwnershipEndDate: 'Old ownership end',
  newOwnershipStartDate: 'New ownership start'
};
const refundLabels = {
  routeKind: 'Refund route selected by resident',
  accountReference: 'Account reference',
  taxYear: 'Tax year',
  sourceKind: 'Credit source kind',
  sourceReference: 'Credit source reference',
  sourceDate: 'Credit source date',
  mode: 'Refund route',
  reviewedOn: 'Review date',
  sentOn: 'Request sent — resident recorded',
  acknowledgedOn: 'Acknowledgement — resident recorded',
  acknowledgementReference: 'Acknowledgement reference',
  chasedOn: 'Last follow-up date',
  receivedOn: 'Receipt date — resident recorded'
};
const recoveryLabels = {
  oldCouncil: 'Old council',
  oldAddress: 'Old property',
  oldPostcode: 'Old postcode',
  accountReference: 'Old council account reference',
  moveOutDate: 'Actual move-out date',
  tenancyEndDate: 'Tenancy end date',
  ownershipEndDate: 'Ownership end date',
  newOccupancyDate: 'Later occupancy date — resident recorded',
  disputedFrom: 'Disputed period starts',
  disputedTo: 'Disputed period ends',
  noticeDate: 'Date on notice',
  deadline: 'Deadline copied from notice',
  priorReport: 'Previous move-out report status',
  priorReportDate: 'Previous report date',
  priorReportReference: 'Previous report reference',
  referralOrganisation: 'Organisation named by resident',
  referralReference: 'Referral reference'
};
const show = value =>
  value === '' || value === undefined || value === null
    ? 'Not recorded'
    : Array.isArray(value)
      ? value.join(', ')
      : String(value);
const fields = (value, labels) =>
  Object.entries(labels)
    .map(([key, label]) => `${label}: ${show(value[key])}`)
    .join('\n');

export function createCasePack({councilId, item, move = null, exportedOn}) {
  if (
    !Object.hasOwn(names, councilId) ||
    !item ||
    typeof item.id !== 'string' ||
    typeof item.title !== 'string' ||
    !Array.isArray(item.logs) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(exportedOn)
  )
    throw new Error('Choose a case from your current council workspace.');
  const parts = [
    `COUNCILO — RESIDENT CASE PACK\n${names[councilId]} · Exported ${exportedOn}`,
    'Private copy of your recorded information, not a council statement or proof of submission. Review before sharing. No message is sent and no files are\
 attached. Unsaved screen edits are not included.',
    `Case: ${item.title}\nCase ID: ${item.id}\nType: ${show(item.type)}\nStatus recorded by resident: ${show(item.status)}`,
    `DATES\nDeadline copied from notice: ${show(item.deadline)}\nHearing date copied from notice: ${show(item.hearingDate)}\nPersonal check date:\
 ${show(item.checkDate)}\nTracked date: ${show(item.due)}\nTracked date meaning: ${show(item.dateKind)}`,
    `NOTES / EVIDENCE REFERENCES\n${show(item.notes)}\nReferenced documents are not included. Download reviewed redacted copies separately from Letters and\
 bills.`,
    `CONTACT HISTORY — RESIDENT RECORDED\n${item.logs.length ? item.logs.map(log => `${show(log.date)}\n${show(log.text)}`).join('\n\n') : 'No contact history\
 recorded.'}`
  ];
  if (item.bereavementRequest) {
    if (!isBereavementRequest(item.bereavementRequest)) throw new Error('Reopen the saved support request before exporting.');
    parts.push('UNSENT SUPPORT REQUEST — REVIEW PRIVATE WORDING BEFORE SHARING\n' + item.bereavementRequest.draft);
  }
  if (item.overlapBills) {
    if (!isOverlapBills(item.overlapBills, councilId)) throw new Error('Reopen the saved bill comparison before exporting.');
    parts.push('TWO-HOME BILL COMPARISON — RESIDENT RECORDED, NOT A LIABILITY DECISION\n' +
      item.overlapBills.bills.map((bill, index) => `Bill ${index + 1} · ${bill.councilId} · ${bill.address || 'Address not recorded'}\n` +
        `Account: ${bill.accountReference || 'Not recorded'} · Tax year: ${bill.taxYear || 'Not recorded'}\n` +
        `Printed period: ${bill.periodFrom || 'Unknown'} to ${bill.periodTo || 'Unknown'}\nSource: ${bill.sourceLabel || 'Not recorded'}`)
        .join('\n\n') + '\n\n' + fields(item.overlapBills.dates, OVERLAP_DATE_LABELS) + '\n\nUnsent query:\n' + item.overlapBills.draft);
  }
  if (item.noticeFacts?.length) {
    if (!validNoticeFacts(item.noticeFacts, councilId)) throw new Error('Reopen the original notice before exporting.');
    parts.push('ORIGINAL REVIEWED NOTICE FACTS\n' + item.noticeFacts.map(fact => noticeFactLines(fact).join('\n')).join('\n\n'));
  }
  if (item.type === 'property-premium') {
    const value = premiumFromCase(item);
    if (!value || value.councilId !== councilId)
      throw new Error('Choose premium preparation for this council.');
    parts.push(
      `PROPERTY PREMIUM PREPARATION — NOT AN AWARD\n${fields(value, {property: 'Property', accountReference: 'Account reference', emptySince: 'Recorded empty\
 and unfurnished since', acquiredOn: 'Purchase or tenancy start', historyKnown: 'Earlier property history confirmed', interruption: 'Occupation or furnishing\
 interruption', checkDate: 'Personal check date'})}\nUse described by resident: ${PREMIUM_USES[value.use]}\nTopics to ask the council about:\
 ${value.topics.map(topic => topic.replaceAll('-', ' ')).join('; ') || 'None selected'}\nCURRENT SAVED REQUEST — NOT SENT\n${show(value.draft)}\nThe council\
 must verify property history, the dated rule and any exception. Purchase does not establish a new empty period.`
    );
  }
  if (item.issue)
    parts.push(
      `CORRESPONDENCE FACTS\n${fields(item.issue.facts, item.issue.facts.kind === 'support-delay' ? {...factLabels, contactDate: 'Original support claim\
 date', reference: 'Original support claim reference', confirmation: 'Written claim acknowledgement recorded by resident — not proof of a recovery\
 hold'} : factLabels)}`,
      `CURRENT SAVED DRAFT — NOT PROOF OF SENDING\n${show(item.issue.draft)}`
    );
  if (item.arrearsTimeline) {
    const value = item.arrearsTimeline;
    if (!validArrearsTimeline(value) || value.councilId !== councilId)
      throw new Error('Choose the arrears timeline for this council.');
    parts.push(
      `ARREARS TIMELINE — RECORDED SOURCES, NOT A CURRENT BILL\nAccount: ${value.accountReference}\n${arrearsTimelineGroups(
        value
      )
        .map(
          group =>
            `${group.taxYear}\n${group.entries.map(entry => `${entry.date} · ${ARREARS_KINDS[entry.kind]} ·\
 ${arrearsMoney(entry.amountPence)}${entry.isSuperseded ? ' · Superseded — original retained' : ''}\nEntry: ${entry.id}\nCorrects:\
 ${show(entry.correctsId)}\nReference: ${show(entry.reference)}\nNote: ${show(entry.note)}\nDocument reference: ${show(entry.documentId)} — not attached or\
 reverified`).join('\n\n')}`
        )
        .join(
          '\n\n'
        )}\nDemands, payments, council receipts and dated balances are separate. No amounts have been netted or allocated across years.`
    );
  }
  if (item.evidenceChecklist) {
    const value = item.evidenceChecklist;
    if (!isValidEvidenceChecklist(value) || value.councilId !== councilId)
      throw new Error('Choose the evidence checklist for this council.');
    parts.push(
      `EVIDENCE CHECKLIST — RESIDENT RECORDED\n${EVIDENCE_KINDS[value.kind]}\n${fields(value, {requestDate: 'Request date', requestReference: 'Request\
 reference', noticeDeadline: 'Deadline copied from notice', checkDate: 'Personal check date'})}\n${value.items
        .map(
          item =>
            `${item.studentAlias ? 'Student ' + item.studentAlias + ': ' : ''}${item.label}\n${
              value.events
                .filter(event => event.itemId === item.id)
                .map(
                  event =>
                    `${event.date} · ${EVIDENCE_EVENTS[event.kind]}\nEvent: ${event.id}\nReference: ${show(event.reference)}\nRelated earlier event:\
 ${show(event.relatedId)}\n${event.note}`
                )
                .join('\n\n') || 'No events recorded.'
            }`
        )
        .join(
          '\n\n'
        )}\nOriginal events and corrections remain visible. No documents are included. Acknowledgement does not confirm an award or extend a notice deadline.`
    );
  }
  if (item.ctrPreparation) {
    const value = item.ctrPreparation;
    if (!isValidCtrPreparation(value) || value.councilId !== councilId)
      throw new Error('Choose CTR preparation for this council.');
    parts.push(
      `COUNCIL TAX REDUCTION PREPARATION — NOT AN APPLICATION\nStage: ${CTR_STAGES[value.stage]}\nAccount reference available: ${value.accountReady}\nPersonal\
 check date: ${show(value.checkDate)}\nQuestions to understand: ${value.topics.map(key => CTR_TOPICS[key].title).join('; ') || 'None selected'}\nPreparation\
 checked by resident: ${value.ready.map(key => CTR_READY[key]).join('; ') || 'None'}\nNo financial amounts, identity numbers or supporting evidence are\
 collected here. These choices do not establish eligibility, a submitted claim, an award or a recovery hold.`
    );
  }
  if (item.landlordReport) {
    const value = item.landlordReport;
    if (!isValidLandlordReport(value) || value.councilId !== councilId)
      throw new Error('Choose tenancy-report facts for this council.');
    parts.push(
      `TENANCY REPORT FOLLOW-UP — RESIDENT RECORDED, NOT SENT\n${fields(value, {role: 'Following up as', address: 'Reported\
 property', postcode: 'Postcode', accountReference: 'Council Tax reference', reportDate: 'Original report date', reportReference: 'Original report\
 reference', reportChannel: 'Reporting channel recorded', confirmation: 'Confirmation recorded — not liability decision', tenancyStart: 'Tenancy\
 start', tenancyEnd: 'Tenancy end', moveInDate: 'Actual move in', moveOutDate: 'Actual move out', reportSummary: 'Reported facts', checkDate: 'Personal check\
 date', draftStage: 'Draft purpose', escalationReason: 'Unresolved issues for review', draft: 'Exact current draft — not proof of sending'})}\nCouncil\
 acknowledgement does not confirm an updated account, liability, payment or a recovery hold. Actual chase notes remain in contact history; council replies and\
 complaint stages remain separate below.`
    );
  }
  if (item.registrationProgress) {
    const value = item.registrationProgress;
    if (!isValidRegistrationProgress(value) || value.councilId !== councilId)
      throw new Error('Choose registration history for this council.');
    parts.push(
      `REGISTRATION / MISSING ACCOUNT REFERENCE — RESIDENT RECORDED\n${fields(value, {address: 'Current\
 property', postcode: 'Postcode', moveDate: 'Actual/planned move date', checkDate: 'Personal check date', draft: 'Current editable chase — not\
 sent'})}\n\n${value.events.map(event => `${event.date} · ${REGISTRATION_EVENTS[event.kind]}\nReference: ${show(event.reference)}\n${event.note}\nOriginal\
 facts and exact draft at this event:\n${fields(event.snapshot, {address: 'Property', postcode: 'Postcode', moveDate: 'Move date', draft: 'Exact draft — not\
 proof of sending'})}`).join('\n\n') || 'No actual events recorded.'}`
    );
  }
  if (item.affordabilityAdvice) {
    const value = item.affordabilityAdvice;
    if (
      !validAffordabilityAdvice(value) ||
      affordabilityFromCase(item)?.councilId !== councilId
    )
      throw new Error('Choose adviser history for this council.');
    parts.push(
      `ADVISER PREPARATION AND HISTORY — RESIDENT RECORDED\nChecklist: ${value.preparation.map(key => AFFORDABILITY_PREPARATION[key]).join(';\
 ') || 'None'}\n${value.events.map(event => `${event.date} · ${event.kind === 'budget-reviewed' ? 'Budget review recorded' : 'Sending recorded — not\
 independently verified'}\n${fields(event, {accountReference: 'Account at event', organisation: 'Adviser or\
 recipient', reference: 'Reference', note: 'Administrative note', relatedReviewId: 'Related prior review'})}\nOutcome:\
 ${AFFORDABILITY_ADVICE_OUTCOMES[event.outcome]}\nProposal discussed: ${event.proposalPence === null ? 'Not\
 recorded' : '£' + (event.proposalPence / 100).toFixed(2) + ' · ' + AFFORDABILITY_FREQUENCIES[event.proposalFrequency]}\nRedacted summary references:\
 ${event.documentIds.join(', ') || 'None'}`).join('\n\n') || 'No actual adviser events recorded.'}\nReferenced files are not attached or sent. This does not\
 confirm affordability, acceptance or a recovery hold. Full budgets and sensitive evidence remain with the adviser.`
    );
  }
  if (item.correspondence) {
    const value = item.correspondence;
    if (!isValidCorrespondence(value))
      throw new Error('The saved correspondence needs checking before export.');
    parts.push(
      `COUNCIL REPLIES — RESIDENT RECORDED\nYour next action: ${show(value.nextAction)}\nYour personal check date: ${show(value.checkDate)}\nThese records do\
 not change notice deadlines, establish a recovery hold or prove sending.\n\n${value.entries.map(entry => `${entry.kind === 'correction' ? 'CORRECTION —\
 original retained' : 'RECEIVED REPLY'}\nEntry: ${entry.id}${entry.correctsId ? '\nCorrects entry: ' + entry.correctsId : ''}\nReceived:\
 ${entry.receivedOn}\nRecorded: ${entry.recordedOn}\nChannel: ${CORRESPONDENCE_CHANNELS[entry.channel]}\nReference: ${show(entry.reference)}\nLinked document\
 ID: ${show(entry.documentId)} — reference only; availability is not reverified by this export.\nExact text recorded by you:\n${entry.text}\nSaved outgoing\
 draft captured with this reply — not proof it was sent:\n${entry.outgoingDraft || 'No outgoing draft was available to capture.'}`).join('\n\n') || 'No replies\
 recorded.'}`
    );
    if (value.complaint) {
      const c = value.complaint;
      parts.push(
        `COMPLAINT / CHALLENGE HISTORY — RESIDENT RECORDED\nTrack: ${COMPLAINT_TRACKS[c.track]}\nRecipient:\
 ${show(c.recipient)}\n${c.events.map(event => `${event.date} · ${COMPLAINT_EVENT_KINDS[event.kind]} · ${COMPLAINT_STAGES[event.stage]}\nReference:\
 ${show(event.reference)}\nRelated earlier event: ${show(event.relatedId)}\nPromised response date recorded by resident:\
 ${show(event.promisedDate)}\n${event.note}`).join('\n\n') || 'No actual events recorded.'}\nThis history does not establish a statutory deadline or a recovery\
 hold.`
      );
    }
  }
  if (item.moveRecovery) {
    const value = item.moveRecovery;
    if (!isValidMoveRecovery(value) || value.oldCouncil !== councilId)
      throw new Error(
        'This recovery record does not belong to the selected council.'
      );
    const describe = record =>
      `${fields(record, recoveryLabels)}\nDisputed amount — not confirmed liability: ${record.disputedPence === null ? 'Not\
 recorded' : '£' + (record.disputedPence / 100).toFixed(2)}\nEvidence labels — not attachments:\
 ${record.evidence.map(key => MOVE_RECOVERY_EVIDENCE[key]).join('; ') || 'None recorded'}\nDraft saved with these facts — not proof of\
 sending:\n${show(record.draft)}`;
    parts.push(
      `DISPUTED POST-MOVE CHARGES\n${describe(value)}\nPersonal check date: ${show(value.checkDate)}\nReviewed: ${value.reviewed ? 'Yes' : 'No'}\nNo liability,\
 debt ownership or recovery hold is inferred.`,
      `RECOVERY HISTORY — RESIDENT RECORDED\n${value.events.length ? value.events.map(event => `${event.date} · ${MOVE_RECOVERY_EVENTS[event.kind]}\nReference:\
 ${show(event.reference)}\nResident note: ${show(event.note)}\n${event.details ? fields(event.details, {recipient: 'Recorded\
 recipient', scope: event.kind === 'hold-confirmed' ? 'Confirmed hold scope' : 'Recorded/requested\
 scope', endDate: event.kind === 'hold-confirmed' ? 'Confirmed hold end date' : 'Recorded/requested end date', liabilityEndDate: 'Council-stated liability end\
 date', relatedEventId: 'Related confirmation entry', billReviewed: 'Old-account bill reviewed', referralChecked: 'Collection referral\
 checked'}) + '\n' : ''}Original facts and draft at this event:\n${describe(event.snapshot)}`).join('\n\n') : 'No recovery events recorded.'}`
    );
  }
  if (item.householdProgress) {
    const value = item.householdProgress;
    if (!isValidHouseholdProgress(value) || value.councilId !== councilId)
      throw new Error('Choose progress for this council.');
    parts.push(
      `HOUSEHOLD / CTR PROGRESS — RESIDENT RECORDED\n${fields(value, {kind: 'Progress type', action: 'Resident action', discountKind: 'Discount\
 route', awardStatus: 'Recorded bill position', decisionDate: 'Original decision date', decisionReference: 'Decision reference', noticeDeadline: 'Deadline\
 copied from notice', checkDate: 'Personal check date', courseEndDate: 'Student course end date — resident recorded', changeDate: 'Household change\
 date', householdStaying: 'Resident staying at the property', notes: 'Resident context notes'})}\n\n${value.events.map(entry => `${entry.date} ·\
 ${HOUSEHOLD_PROGRESS_EVENTS[entry.kind]}\nReference: ${show(entry.reference)}\n${entry.note}\nRelated earlier event:\
 ${show(entry.relatedId)}`).join('\n\n') || 'No actual events recorded.'}\nRequests and acknowledgements do not confirm an award, deadline extension or\
 recovery hold.`
    );
  }
  if (item.billHistory) {
    const value = item.billHistory;
    if (!validBillHistory(value) || value.councilId !== councilId)
      throw new Error('Choose the bill history for this council.');
    parts.push(
      `BILL COMPARISONS — RESIDENT RECORDED\nAccount: ${value.accountReference} · Tax year:\
 ${value.taxYear}\n${value.entries.map(entry => `${BILL_KINDS[entry.kind]} · ${entry.issueDate} · ${entry.amountPence === null ? 'Total not\
 recorded' : '£' + (entry.amountPence / 100).toFixed(2)} · Band ${entry.band || 'not recorded'} · ${entry.reference}\nCompared with:\
 ${show(value.entries.find(earlier => earlier.id === entry.replacesId)?.reference)}`).join('\n\n')}\nPrinted totals are not added together or treated as the\
 current balance.`
    );
  }
  if (item.refund) {
    if (!isValidRefund(item.refund) || item.refund.councilId !== councilId)
      throw new Error('This refund does not belong to the selected council.');
    parts.push(
      `REFUND RECORD\n${fields(item.refund, refundLabels)}\n${[
        ['creditPence', 'Recorded credit'],
        [
          'requestedPence',
          'Requested amount (only sent if a sent date is recorded)'
        ],
        ['receivedPence', 'Actual receipt confirmed by resident']
      ]
        .map(
          ([key, label]) =>
            `${label}: ${item.refund[key] === null ? 'Not recorded' : '£' + (item.refund[key] / 100).toFixed(2)}`
        )
        .join('\n')}\nThese amounts do not change the saved bill balance.`
    );
  }
  if (move) {
    const suffix = item.id.startsWith('move:' + move.id + ':')
        ? item.id.slice(('move:' + move.id + ':').length)
        : '',
      side = MOVING_CASE_SIDES[suffix];
    if (
      !isValidMovingRecord(move) ||
      !side ||
      councilId !==
        (side === 'benefits'
          ? 'newham'
          : side === 'outgoing'
            ? move.fromCouncil
            : move.toCouncil) ||
      !movingReportTracks(move)[side]
    )
      throw new Error(
        'This moving record does not belong to the selected case.'
      );
    const labels = {
      ...moveLabels,
      ...(side === 'outgoing' ||
      (side === 'benefits' && move.fromCouncil === 'newham')
        ? {
            oldAccountReference:
              'Council tax account reference for the address leaving'
          }
        : {
            newAccountReference:
              'Council tax account reference for the new address'
          })
    };
    parts.push(
      `MOVING ANSWERS — VERSION ${move.revision}\nReviewed by resident: ${move.reviewed ? 'Yes' : 'No'}\n${fields(move.details, labels)}`,
      `${side === 'benefits' ? 'SEPARATE NEWHAM BENEFITS REPORT HISTORY' : 'THIS CASE’S MOVING REPORT HISTORY'}\n${
        movingReportTracks(move)
          [side].entries.map(
            entry =>
              `${entry.kind} · ${entry.recordedOn}\nReference: ${show(entry.reference)}\nNote: ${show(entry.note)}\nAnswers version\
 ${entry.detailsRevision}\n${fields(entry.details, labels)}`
          )
          .join('\n\n') || 'No council report recorded.'
      }`
    );
  }
  return parts.join('\n\n----------------------------------------\n\n') + '\n';
}
