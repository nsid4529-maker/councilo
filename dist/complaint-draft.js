import {COUNCILS} from './councils.js';
import {guidanceStatus} from './guidance-status.js';
import {
  isValidCorrespondence,
  COMPLAINT_EVENT_KINDS,
  COMPLAINT_STAGES
} from './correspondence-model.js';

const complaintDraftText = (value, maximum, required = false) =>
  typeof value === 'string' &&
  value.length <= maximum &&
  (!required || value.trim()) &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const complaintDraftDay = value =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const complaintDraftToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const complaintDraftSafeURL = (value, councilId) => {
  const hosts =
    councilId === 'newham'
      ? ['newham.gov.uk', 'www.newham.gov.uk', 'newham-self.achieveservice.com']
      : [
          'southwark.gov.uk',
          'www.southwark.gov.uk',
          'myforms.southwark.gov.uk'
        ];
  if (typeof value !== 'string' || value.length > 2000 || /[\s\\]/.test(value))
    return '';
  try {
    const url = new URL(value),
      authority = value.match(/^https:\/\/([^/?#]+)/i)?.[1];
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !hosts.includes(url.hostname) ||
      authority?.toLowerCase() !== url.hostname
    )
      return '';
    return url.href;
  } catch {
    return '';
  }
};

// This builds a temporary text proposal. It never changes a case, draft, stage or contact record.
export function prepareServiceComplaint(
  item,
  councilId,
  {
    stage = 'stage-1',
    reason = '',
    outcome = '',
    earlierRequestId = '',
    asOf = complaintDraftToday()
  } = {}
) {
  const council = COUNCILS[councilId];
  if (
    !['newham', 'southwark'].includes(councilId) ||
    !council ||
    !item ||
    typeof item !== 'object' ||
    Array.isArray(item) ||
    !complaintDraftText(item.id, 100, true) ||
    !complaintDraftText(item.title, 120, true) ||
    !Array.isArray(item.logs) ||
    item.logs.length > 500 ||
    !['stage-1', 'stage-2'].includes(stage) ||
    typeof stage !== 'string' ||
    !complaintDraftText(reason, 1000) ||
    !complaintDraftText(outcome, 500) ||
    !complaintDraftText(earlierRequestId, 100) ||
    !complaintDraftDay(asOf) ||
    (item.correspondence !== undefined &&
      !isValidCorrespondence(item.correspondence))
  )
    throw new Error(
      'Choose a saved case, a supported council and valid complaint preparation details.'
    );
  const correspondence = item.correspondence,
    complaint = correspondence?.complaint;
  if (complaint && complaint.track !== 'service')
    throw new Error(
      'This case records another complaint or appeal track. Use a separate case for a council service complaint; this draft does not replace that process.'
    );
  const timeline = item.logs.map((log, index) => {
    if (
      !log ||
      !complaintDraftDay(log.date) ||
      !complaintDraftText(log.text, 2000)
    )
      throw new Error(
        'Check the original contact notes before preparing the timeline.'
      );
    return {
      id: 'note:' + index,
      date: log.date,
      kind: 'contact-note',
      label: 'Resident contact note',
      reference: '',
      text: log.text
    };
  });
  for (const entry of correspondence?.entries || [])
    timeline.push({
      id: 'reply:' + entry.id,
      date: entry.receivedOn,
      kind: entry.kind === 'correction' ? 'reply-correction' : 'reply',
      label:
        entry.kind === 'correction'
          ? 'Correction of a recorded reply — original retained'
          : 'Council reply recorded by resident',
      reference: entry.reference,
      text: entry.text,
      ...(entry.kind === 'correction'
        ? {correctsId: 'reply:' + entry.correctsId}
        : {})
    });
  for (const event of complaint?.events || [])
    timeline.push({
      id: 'complaint:' + event.id,
      date: event.date,
      kind: 'service-complaint',
      label: `${COMPLAINT_STAGES[event.stage]}: ${COMPLAINT_EVENT_KINDS[event.kind]}`,
      reference: event.reference,
      text: event.note,
      ...(event.promisedDate ? {promisedDate: event.promisedDate} : {})
    });
  if (timeline.some(entry => entry.date > asOf))
    throw new Error(
      'A contact or complaint event is dated after the preparation date. Check the actual record; no draft has been prepared.'
    );
  timeline.sort((a, b) => a.date.localeCompare(b.date));

  const requests = (complaint?.events || []).filter(
    event => event.kind === 'sent' && event.stage === 'stage-1'
  );
  let earlier = null;
  if (stage === 'stage-2') {
    if (!requests.length)
      throw new Error(
        'Record the actual stage-one council service complaint in this same case before preparing its review request.'
      );
    if (!earlierRequestId && requests.length > 1)
      throw new Error(
        'Choose the exact earlier stage-one complaint. There is more than one recorded request in this case.'
      );
    earlier = earlierRequestId
      ? requests.find(event => event.id === earlierRequestId)
      : requests[0];
    if (!earlier)
      throw new Error(
        'The selected earlier complaint is not a stage-one service request in this case.'
      );
  } else if (earlierRequestId)
    throw new Error(
      'Choose an earlier complaint only when preparing a stage-two review request.'
    );

  // A challenge draft or specialist record is never silently repurposed as a service complaint.
  const savedProblem =
    item.issue?.facts?.intent !== 'challenge' &&
    complaintDraftText(item.issue?.facts?.what, 1000)
      ? item.issue.facts.what
      : '';
  const concern =
    reason.trim() || (stage === 'stage-1' ? savedProblem.trim() : '');
  if (stage === 'stage-1' && !concern)
    throw new Error(
      'Describe the council service problem, such as unanswered contact or handling of your report. A case title alone does not explain the complaint.'
    );
  const reference = item.issue?.facts?.reference;
  const guidance = council.guidanceTopics?.complaints,
    sourceStatus = guidanceStatus(guidance, {asOf});
  const configuredGuidanceURL = complaintDraftSafeURL(guidance?.url, councilId),
    complaintURL = complaintDraftSafeURL(
      council.issueRoutes?.complaint,
      councilId
    ),
    contactURL = complaintDraftSafeURL(council.contact, councilId),
    sourceURL = configuredGuidanceURL || complaintURL || contactURL;
  const warnings = [
    ...sourceStatus.messages,
    'This is a service complaint, not a liability, Council Tax Reduction or tribunal appeal. It does not change payment, notice or hearing dates, or establish\
 a recovery hold.',
    'Timeline entries are your records, not independent proof of delivery or council action. Contact notes and structured events may describe the same\
 interaction.'
  ];
  if (!configuredGuidanceURL)
    warnings.push(
      sourceURL
        ? 'The complaint guidance link is unavailable. Use the council route shown to check its current complaint process.'
        : 'No safe council link is configured here. Find the complaint or contact route from the council website or a verified council letter before sending\
 anything.'
    );
  if (stage === 'stage-1' && requests.length)
    warnings.push(
      'This case already has a stage-one service complaint. Check it before preparing another initial complaint.'
    );
  const related = earlier
    ? complaint.events.filter(event => event.relatedId === earlier.id)
    : [];
  const latestResponse = related
    .filter(event => event.kind === 'response')
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1);
  const excerpt = timeline.slice(-8),
    omitted = timeline.length - excerpt.length;
  const lines = [
    `Subject: ${stage === 'stage-1' ? 'Council Tax service complaint' : 'Request a stage-two review of my Council Tax service complaint'} — ${item.title}`,
    `Dear ${council.name} complaints team,`,
    stage === 'stage-1'
      ? 'Please treat this as a complaint about how the Council Tax service has handled my matter.'
      : 'I am requesting a review of my earlier Council Tax service complaint. Please confirm the correct next stage under your complaints process.',
    `Matter: ${item.title}.`,
    ...(complaintDraftText(reference, 80, true)
      ? [`Existing enquiry reference recorded by me: ${reference}.`]
      : []),
    ...(earlier
      ? [
          `Earlier stage-one service complaint recorded as sent on ${earlier.date}; reference ${earlier.reference || 'not recorded'}. Recorded recipient:\
 ${complaint.recipient}.`,
          `My note about that request:\n${earlier.note}`,
          latestResponse
            ? `A response to that specific request is recorded on ${latestResponse.date}; reference ${latestResponse.reference || 'not recorded'}. My response\
 note:\n${latestResponse.note}`
            : 'No response to that specific request is recorded in this case. Please confirm its status; I am not assuming that a response was never sent.'
        ]
      : []),
    ...(concern
      ? [
          `${stage === 'stage-1' ? 'Service problem' : 'What remains unresolved'}, in my words:\n${concern}`
        ]
      : [
          'I remain dissatisfied and would like my earlier service complaint reviewed.'
        ]),
    ...(excerpt.length
      ? [
          `Timeline summary — ${excerpt.length} of ${timeline.length} recorded entries${omitted ? `; ${omitted} older entries remain in the full case\
 timeline` : ''}:\n${excerpt.map(entry => `${entry.date} — ${entry.label}${entry.reference ? '; reference ' + entry.reference : ''}${entry.promisedDate ? ';\
 response date recorded ' + entry.promisedDate : ''}`).join('\n')}\nFull notes, corrections and references remain in my case; this short draft does not attach\
 them.`
        ]
      : ['No earlier contact entries have been recorded in this case.']),
    outcome.trim()
      ? `What I am asking you to do:\n${outcome.trim()}`
      : 'Please explain what happened, respond to the unresolved points and tell me the next steps.',
    'If this request is not at the correct stage, please explain the correct route and what information is missing. I am not treating preparation of this\
 complaint as an appeal or as permission to stop payments or ignore a notice or hearing.',
    'Please confirm receipt and any response date in writing. I have not calculated a deadline or assumed that recovery is paused.'
  ];
  const draft = lines.join('\n\n');
  if (draft.length > 8000)
    throw new Error(
      'The selected wording is too long for this draft. Keep your original history and shorten the optional concern or requested outcome. No record has been\
 changed.'
    );
  return {
    caseId: item.id,
    councilId,
    stage,
    basisEventId: earlier?.id || '',
    draft,
    timeline,
    timelineSummary: {
      included: excerpt.length,
      omitted,
      total: timeline.length
    },
    source: {
      url: sourceURL,
      label:
        configuredGuidanceURL || complaintURL
          ? 'Read the council’s complaint guidance'
          : 'Open the council contact route',
      checked: sourceStatus.checked,
      current: sourceStatus.current,
      sources: (guidance?.sources || [])
        .filter(source => complaintDraftSafeURL(source?.url, councilId))
        .map(source => structuredClone(source))
    },
    warnings
  };
}
