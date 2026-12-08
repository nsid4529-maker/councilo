import {guidanceStatus} from './guidance-status.js';

export const DISPUTE_ISSUES = [
  ['liability', 'Who should pay, or which period they should pay for'],
  ['discount', 'A discount, exemption or disabled band reduction decision'],
  ['ctr', 'A Council Tax Reduction (low-income support) decision'],
  ['banding', 'The property valuation band'],
  ['service', 'Poor service, delay or unanswered correspondence'],
  ['payment', 'A payment missing or allocated to the wrong account'],
  ['court', 'A summons, liability order or court costs'],
  ['mixed', 'More than one of these'],
  ['unknown', 'I am not sure']
];

export function disputeStages(issue, config) {
  if (['liability', 'discount', 'ctr'].includes(issue))
    return Array.isArray(config?.reviewStages) &&
      config.reviewStages.every(
        (item) =>
          Array.isArray(item) &&
          item.length === 2 &&
          item.every((value) => typeof value === 'string')
      )
      ? config.reviewStages
      : [['unknown', 'Check the review instructions first']];
  if (issue === 'banding')
    return [
      [
        'not-requested',
        'I have not asked the Valuation Office to change the band'
      ],
      [
        'awaiting',
        'I am waiting for the Valuation Office, or have an informal reply'
      ],
      [
        'formal-decision',
        'I have a formal proposal decision notice with appeal rights'
      ],
      ['unknown', 'I am unsure what kind of decision I have']
    ];
  if (['service', 'payment'].includes(issue))
    return [
      ['not-contacted', 'I have not raised this problem with the council'],
      [
        'enquiry-unresolved',
        'My ordinary enquiry is unresolved; I have not made a service complaint'
      ],
      ['stage-one-awaiting', 'I made a first-stage complaint and am waiting'],
      [
        'stage-one-reply',
        'I received the first-stage complaint reply and remain unhappy'
      ],
      ['stage-two-awaiting', 'I requested a complaint review and am waiting'],
      [
        'final-response',
        'I have the council’s final complaint response and remain unhappy'
      ],
      ...(Array.isArray(config?.delayedComplaintStage) &&
      config.delayedComplaintStage.length === 2 &&
      config.delayedComplaintStage.every((value) => typeof value === 'string')
        ? [config.delayedComplaintStage]
        : []),
      ['unknown', 'I am unsure which complaint stage I have reached']
    ];
  if (issue === 'court')
    return [
      ['summons', 'I have a summons or hearing notice'],
      ['liability-order', 'A liability order has been made'],
      ['costs', 'I am questioning court costs'],
      ['unknown', 'I am unsure which court document or charge this is']
    ];
  return [['unknown', 'Separate the issues or identify the decision first']];
}

const boundary =
  'This is route guidance, not a legal decision. Nothing is submitted or saved. It does not change a bill, a notice or hearing date, payment instructions,\
 or recovery. Check the actual decision and official time limits promptly; no personal deadline or recovery hold is confirmed.';

function safeSource(record, councilId, now) {
  if (
    !guidanceStatus(record, now === undefined ? {} : {asOf: now}).current ||
    record.availability !== 'guidance-only'
  )
    return false;
  if (
    typeof record.label !== 'string' ||
    !record.label.trim() ||
    typeof record.url !== 'string' ||
    /[\s\\]/.test(record.url)
  )
    return false;
  try {
    const url = new URL(record.url);
    const local =
      councilId === 'newham'
        ? [
            'www.newham.gov.uk',
            'newham.gov.uk',
            'newham-self.achieveservice.com'
          ]
        : [
            'www.southwark.gov.uk',
            'southwark.gov.uk',
            'myforms.southwark.gov.uk'
          ];
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      record.url.match(/^https:\/\/([^/?#]+)/)?.[1] === url.hostname &&
      [
        ...local,
        'valuationtribunal.gov.uk',
        'www.gov.uk',
        'www.lgo.org.uk'
      ].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

export function resolveDisputeRoute({council, issue, stage, now} = {}) {
  const fallback = {
    status: 'uncertain',
    route: 'clarify',
    heading: 'Identify the decision before choosing a route',
    nextStep:
      'Check the bill, decision or complaint reply and ask the council which decision and stage it records. Keep separate notes for a disputed bill and a\
 service complaint; a complaint does not replace an appeal. Seek independent advice if a notice or hearing needs urgent attention.',
    links: [],
    notes: [],
    boundary
  };
  const config = council?.disputeRouteGuidance;
  if (
    !['newham', 'southwark'].includes(council?.id) ||
    config?.councilId !== council.id
  )
    return fallback;
  if (
    !DISPUTE_ISSUES.some(([id]) => id === issue) ||
    !disputeStages(issue, config).some(([id]) => id === stage)
  )
    return fallback;
  let route = 'clarify',
    heading = fallback.heading,
    nextStep = fallback.nextStep,
    keys = ['contact'],
    notes = [];
  if (issue === 'mixed') {
    heading = 'Use a separate route for each issue';
    nextStep =
      'List each disputed decision and service problem separately, with its own request and reply dates. Run this helper once for each known issue. Ask\
 the council to identify anything unclear; do not wait for a complaint to finish before checking an appeal time limit.';
  } else if (
    ['liability', 'discount', 'ctr'].includes(issue) &&
    stage !== 'unknown'
  ) {
    const ctr = issue === 'ctr',
      review = ctr ? 'ctr' : 'bill',
      tribunal = ctr ? 'ctrTribunal' : 'liabilityTribunal';
    notes.push(
      ctr
        ? 'CTR is low-income Council Tax Reduction, separate from Housing Benefit and ordinary discounts. No income or benefit evidence is collected here.'
        : 'An ordinary discount, exemption or disabled band reduction belongs to the liability route, not the low-income CTR route.'
    );
    if (['review-rejected', 'no-reply-two-months'].includes(stage)) {
      route = ctr ? 'ctr-tribunal' : 'liability-tribunal';
      heading = 'Check the relevant Valuation Tribunal appeal route';
      nextStep =
        'Keep the council decision, your written review request, its date, and the reply or evidence of no reply. Use the specific appeal instructions\
 below to check whether and when you can appeal. The tribunal decides whether an appeal can be accepted; this helper has not confirmed eligibility or\
 timeliness.';
      keys = [tribunal, review];
    } else {
      route = 'council-review';
      heading =
        stage === 'awaiting'
          ? 'Check the council review already requested'
          : 'Ask the council to review the decision first';
      nextStep =
        stage === 'awaiting'
          ? 'Keep the date and a copy of your review request. Ask the council to confirm receipt and its response position. Check the official appeal\
 timing instructions now; an unanswered ordinary enquiry is not automatically a completed review.'
          : 'Write to the council identifying the decision, the period it covers, what you believe is wrong and why. Ask for a review and keep a copy and\
 the sent date. Use the decision-specific instructions below.';
      keys = [review];
      if (stage === 'awaiting') keys.push(tribunal);
    }
    notes.push(
      'A service complaint or Ombudsman complaint does not replace this decision review or appeal.'
    );
  } else if (issue === 'banding' && stage !== 'unknown') {
    route = stage === 'formal-decision' ? 'band-tribunal' : 'valuation-office';
    heading =
      stage === 'formal-decision'
        ? 'Check the banding appeal rights on the notice'
        : 'Use the Valuation Office band challenge route';
    nextStep =
      stage === 'formal-decision'
        ? 'Read the appeal rights on your formal proposal decision notice and compare them with the banding appeal instructions. Keep the proposal and\
 notice dates. An informal band review reply does not by itself establish a tribunal appeal right.'
        : 'Use the Valuation Office instructions to check the band and the available challenge process. If you already contacted it, check the status and\
 type of that request before starting another. The council and the Local Government Ombudsman cannot change the valuation band.';
    keys = stage === 'formal-decision' ? ['bandTribunal', 'band'] : ['band'];
  } else if (['service', 'payment'].includes(issue) && stage !== 'unknown') {
    if (
      !Array.isArray(config.complaintNotes) ||
      config.complaintNotes.some((note) => typeof note !== 'string') ||
      (stage === 'delayed' && typeof config.delayedComplaintStep !== 'string')
    )
      return {...fallback, status: 'needs-review'};
    notes = [
      ...config.complaintNotes,
      'A service complaint concerns how the council handled the account. It does not decide liability or replace statutory appeal rights.'
    ];
    if (stage === 'not-contacted' && issue === 'payment') {
      route = 'payment-trace';
      heading = 'Ask the council to trace the payment';
      nextStep =
        'Give the council the payment date, amount, method and reference through its official contact route. Ask which account and period received it and\
 request a corrected statement if necessary. Keep your receipt; do not enter bank details here. A payment allocation dispute is not a Valuation Tribunal\
 appeal.';
      keys = ['contact'];
    } else if (['final-response', 'delayed'].includes(stage)) {
      route = 'ombudsman';
      heading =
        stage === 'delayed'
          ? 'Ask the Ombudsman about the complaint delay'
          : 'Check the Ombudsman service complaint route';
      nextStep =
        stage === 'delayed'
          ? config.delayedComplaintStep
          : 'Keep the final council complaint response, earlier correspondence and the outcome you are seeking. Check the Ombudsman’s council tax guidance\
 and time limits before contacting it. The Ombudsman decides whether it can investigate; an appealable decision may be outside its normal role.';
      keys = ['ombudsman', 'complaint'];
    } else {
      route = ['stage-one-awaiting', 'stage-two-awaiting'].includes(stage)
        ? 'complaint-progress'
        : stage === 'stage-one-reply'
          ? 'complaint-review'
          : 'council-complaint';
      heading =
        route === 'complaint-progress'
          ? 'Check the complaint stage and promised reply'
          : route === 'complaint-review'
            ? 'Ask for the council’s complaint review'
            : 'Raise a service complaint with the council';
      nextStep =
        route === 'complaint-progress'
          ? 'Keep the acknowledgement, stage and any promised reply or extension. Ask the complaints team for progress using your existing reference.\
 Check the Ombudsman’s guidance if delay continues or time is running short; a missing reply alone does not prove the council process is complete.'
          : route === 'complaint-review'
            ? 'Use the review instructions in the first-stage reply. Identify the original complaint and the points still unresolved, and keep a copy of\
 your review request. Check the council guidance below for its own requirements.'
            : 'Describe the service failure, the earlier contact and the outcome you want. Include dates and references, using the council’s first-stage\
 complaint instructions below. Keep any separate bill or CTR challenge moving through its own route.';
      keys = ['complaint'];
      if (route === 'complaint-progress') keys.push('ombudsman');
    }
  } else if (issue === 'court' && stage !== 'unknown') {
    route = 'court-advice';
    heading = 'Check the court document and get advice promptly';
    nextStep =
      stage === 'liability-order'
        ? 'For a challenge to the liability order itself, contact the magistrates’ court that issued it and get independent advice. Ask the council for\
 the account and order details. The Valuation Tribunal cannot decide a liability-order challenge.'
        : stage === 'summons'
          ? 'Read the summons and hearing instructions now. Ask the council to explain the balance and disputed entries, and get independent advice about\
 the court process. Do not assume a bill review or complaint cancels the hearing or changes its date.'
          : 'Ask the council to itemise and explain the actual court charge and identify the order or proceedings it relates to. Get independent advice\
 about the appropriate challenge; do not select a tribunal appeal just because the costs appear on the council tax account.';
    keys = ['contact', 'liabilityTribunal'];
    notes = [
      config.courtNote,
      'The tribunal link explains its limits; it is not an appeal route for a court order or payment dispute. A service complaint cannot overturn a court\
 order.'
    ];
  }
  if (keys.some((key) => !safeSource(config[key], council.id, now)))
    return {
      ...fallback,
      status: 'needs-review',
      heading: 'This route needs its sources checked',
      nextStep:
        'The route guidance is missing, out of date or unavailable. Use contact details on your current council bill or decision to confirm the process\
 and any time limit. Do not rely on an old link or wait if a hearing or deadline needs attention.'
    };
  return {
    status: route === 'clarify' ? 'uncertain' : 'guidance',
    route,
    heading,
    nextStep,
    links: keys.map((key) => ({...config[key]})),
    notes,
    boundary
  };
}
