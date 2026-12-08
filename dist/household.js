import {COUNCILS} from './councils.js';

export const HOUSEHOLD_KINDS = ['adult', 'student', 'unknown'];
export const HOUSEHOLD_TENURES = ['tenant', 'owner', 'individual', 'unknown'];
const object = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const validMembers = members =>
  Array.isArray(members) &&
  members.length >= 1 &&
  members.length <= 20 &&
  members.every(kind => HOUSEHOLD_KINDS.includes(kind));
export function householdSignature(tenure, members) {
  if (!HOUSEHOLD_TENURES.includes(tenure) || !validMembers(members))
    throw new Error('Check the household answers.');
  return `v1:${tenure}:${members.join(',')}`;
}
export function isValidHousehold(value) {
  return (
    object(value) &&
    Object.keys(value).length === 4 &&
    ['version', 'members', 'tenure', 'reviewedSignature'].every(key =>
      Object.hasOwn(value, key)
    ) &&
    value.version === 1 &&
    validMembers(value.members) &&
    HOUSEHOLD_TENURES.includes(value.tenure) &&
    typeof value.reviewedSignature === 'string' &&
    value.reviewedSignature.length <= 240 &&
    (value.reviewedSignature === '' ||
      /^v1:(tenant|owner|individual|unknown):(adult|student|unknown)(,(adult|student|unknown)){0,19}$/.test(
        value.reviewedSignature
      ))
  );
}

const validDay = value =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const londonToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
export function householdFreshness(councilId, asOf = londonToday()) {
  const config = COUNCILS[councilId]?.householdGuidance;
  if (!config || !validDay(asOf))
    throw new Error('Choose a supported council and a valid review date.');
  return {
    current:
      validDay(config.checked) &&
      validDay(config.reviewAfter) &&
      config.checked <= asOf &&
      asOf < config.reviewAfter,
    checked: config.checked,
    reviewAfter: config.reviewAfter,
    version: config.version
  };
}

// Full-year Band D illustration, never the resident's balance or an additional award.
export function singlePersonSavingExample(councilId, asOf = londonToday()) {
  const council = COUNCILS[councilId],
    rate = council?.annualChargeExample,
    percent = council?.verifiedRules.singlePersonDiscountPercent;
  if (
    !rate ||
    !validDay(asOf) ||
    ![rate.startsOn, rate.endsOn, rate.checked, rate.reviewAfter].every(
      validDay
    ) ||
    asOf < rate.startsOn ||
    asOf > rate.endsOn ||
    asOf < rate.checked ||
    asOf >= rate.reviewAfter ||
    !Number.isSafeInteger(rate.bandDPence) ||
    rate.bandDPence <= 0 ||
    !Number.isFinite(percent) ||
    percent <= 0 ||
    percent >= 100
  )
    return null;
  return {
    council: council.name,
    band: 'D',
    percent,
    taxYear: rate.taxYear,
    annualPence: rate.bandDPence,
    savingPence: Math.round((rate.bandDPence * percent) / 100),
    source: rate.source
  };
}

// This selects guidance; reported student status is never a council award or a liability decision.
export function assessHousehold(
  councilId,
  profile,
  {asOf = londonToday()} = {}
) {
  const council = COUNCILS[councilId];
  if (!council?.householdGuidance)
    throw new Error('Choose Newham or Southwark.');
  if (
    !object(profile) ||
    !Number.isInteger(profile.adults) ||
    profile.adults < 1 ||
    profile.adults > 20 ||
    !HOUSEHOLD_TENURES.includes(profile.tenure)
  )
    throw new Error('Check the adult count and housing arrangement.');
  if (profile.household !== undefined && !isValidHousehold(profile.household))
    throw new Error('Check the saved household answers.');
  const saved = profile.household;
  const matches = Boolean(
    saved &&
    saved.members.length === profile.adults &&
    saved.tenure === profile.tenure
  );
  const members = matches
    ? [...saved.members]
    : Array(profile.adults).fill('unknown');
  const freshness = householdFreshness(councilId, asOf);
  const needsReview =
    !freshness.current ||
    !matches ||
    saved.reviewedSignature !== householdSignature(profile.tenure, members);
  const counts = {
    adults: members.filter(kind => kind === 'adult').length,
    students: members.filter(kind => kind === 'student').length,
    unknown: members.filter(kind => kind === 'unknown').length
  };
  const guidance = council.householdGuidance;
  let kind = 'other';
  if (['individual', 'unknown'].includes(profile.tenure)) kind = 'liability';
  else if (counts.unknown) kind = 'uncertain';
  else if (counts.students === members.length) kind = 'all-student';
  else if (counts.students && counts.adults === 1) kind = 'mixed-student';
  else if (members.length === 1 && counts.adults === 1) kind = 'single';
  else if (counts.students) kind = 'student-check';
  const entry = guidance.routes[kind];
  return {
    kind,
    savingExample:
      kind === 'single' && !needsReview
        ? singlePersonSavingExample(councilId, asOf)
        : null,
    freshness,
    applicability: guidance.applicability,
    title: entry.title,
    body: entry.body.replaceAll(
      '{percent}',
      String(council.verifiedRules.singlePersonDiscountPercent)
    ),
    route: {url: entry.url, label: entry.label},
    sources: entry.sources.map(key => guidance.sources[key]),
    checklist: [...entry.checklist],
    note: entry.note || guidance.reviewNote,
    checked: guidance.checked,
    needsReview,
    counts,
    possibleCountedAdults:
      counts.unknown || kind === 'liability' ? null : counts.adults,
    councilDecision: 'not-assessed'
  };
}

// Setup routing reuses the same council-backed assessment; it never determines an award.
export function setupDiscountCheck(
  councilId,
  profile,
  {support = 'unknown', asOf = londonToday()} = {}
) {
  if (!['yes', 'no', 'unknown'].includes(support))
    throw new Error('Choose whether you want to check help with paying.');
  const assessment = assessHousehold(councilId, profile, {asOf});
  const reduction = councilTaxReductionGuidance(councilId, {asOf});
  const overview = COUNCILS[councilId].householdGuidance.sources.overview;
  return {
    assessment,
    support,
    showSupport: support !== 'no',
    reduction,
    otherDiscounts: {...overview},
    councilDecision: 'not-assessed'
  };
}

export const HOUSEHOLD_CHANGES = {
  'household-updated': 'Household answers updated',
  'adult-joined': 'An adult joined the household',
  'adult-left': 'An adult left the household',
  'course-ended': 'A student course ended',
  'student-status': 'A student’s circumstances changed',
  other: 'Another household change needs checking'
};
export const HOUSEHOLD_DISCOUNTS = {
  unknown: 'Not sure what is on my bill',
  none: 'No discount recorded on my bill',
  single: 'Single person discount on my bill',
  student: 'Student discount or exemption on my bill',
  other: 'Another discount on my bill'
};
export function householdChangePlan(
  councilId,
  profile,
  {
    existingDiscount = 'unknown',
    changeAction = 'check',
    changeDate = '',
    changeReason = 'household-updated',
    previousProfile = null,
    asOf = londonToday()
  } = {}
) {
  if (
    !Object.hasOwn(HOUSEHOLD_DISCOUNTS, existingDiscount) ||
    !['check', 'cancel'].includes(changeAction) ||
    !Object.hasOwn(HOUSEHOLD_CHANGES, changeReason) ||
    (changeDate && !validDay(changeDate))
  )
    throw new Error(
      'Check the household change and existing discount details.'
    );
  if (
    changeAction === 'cancel' &&
    ['unknown', 'none'].includes(existingDiscount)
  )
    throw new Error(
      'Check the discount actually on your bill before preparing a cancellation request.'
    );
  const current = assessHousehold(councilId, profile, {asOf}),
    guidance = COUNCILS[councilId].householdGuidance;
  const source =
    guidance.sources[
      existingDiscount === 'single'
        ? 'single'
        : existingDiscount === 'student'
          ? 'student'
          : 'overview'
    ];
  const summary = result =>
    `${result.counts.adults} non-student adult(s), ${result.counts.students} student(s) (unverified), ${result.counts.unknown} unknown`;
  let previous = 'Previous household answers not recorded.';
  if (previousProfile !== null) {
    const before = assessHousehold(councilId, previousProfile, {asOf});
    previous = `Previous answers: ${summary(before)}; housing arrangement ${previousProfile.tenure}.`;
  }
  const timing = changeDate
    ? (changeDate > asOf ? 'Planned change date' : 'Reported change date') +
      `: ${changeDate}.`
    : 'Change date unknown — confirm the effective date with the council.';
  return {
    title:
      changeAction === 'cancel'
        ? 'Prepare a discount cancellation request'
        : 'Check an existing discount after a household change',
    source,
    url: source.url,
    contact: COUNCILS[councilId].contact,
    text: `${HOUSEHOLD_CHANGES[changeReason]}. ${timing}\n${previous}\nCurrent answers: ${summary(current)}; housing arrangement ${profile.tenure}.\nExisting\
 discount, reported by you: ${HOUSEHOLD_DISCOUNTS[existingDiscount]}. This is not inferred from these household answers.\n${changeAction === 'cancel' ? 'You\
 want to ask the council to cancel the recorded discount. Check the effective date and its current cancellation instructions before sending anything.' : 'Check\
 whether the existing discount should continue, change or end. Do not apply again or cancel it just because the household route changed.'}\nUse the existing\
 discount guidance: ${source.url}\nIf the right change or cancellation route is unclear, ask the council: ${COUNCILS[councilId].contact}\nKeep your report and\
 council acknowledgement; then check the revised bill. Saving this task does not notify the council or cancel a discount.`
  };
}
export function householdChanged(previous, next) {
  if (!isValidHousehold(previous?.household)) return false;
  return (
    previous.adults !== next.adults ||
    previous.tenure !== next.tenure ||
    householdSignature(
      previous.household.tenure,
      previous.household.members
    ) !== householdSignature(next.household.tenure, next.household.members)
  );
}
export function councilTaxReductionGuidance(
  councilId,
  {asOf = londonToday()} = {}
) {
  const config = COUNCILS[councilId]?.supportGuidance;
  if (!config || !validDay(asOf))
    throw new Error('Choose a supported council and valid review date.');
  return {
    ...config,
    checklist: [...config.checklist],
    sources: config.sources.map(source => ({...source})),
    current: config.checked <= asOf && asOf < config.reviewAfter
  };
}

// Produces an ordinary Councilo case, never a council application or submission receipt.
export function prepareHouseholdTask(councilId, profile, options = {}) {
  if (
    !object(options) ||
    Object.keys(options).some(
      key =>
        ![
          'purpose',
          'checkDate',
          'changeDate',
          'changeReason',
          'reviewed',
          'asOf',
          'existingDiscount',
          'changeAction',
          'previousProfile'
        ].includes(key)
    )
  )
    throw new Error('Unexpected checklist fields.');
  const {
    purpose = 'application',
    checkDate = '',
    changeDate = '',
    changeReason = 'household-updated',
    reviewed = false,
    asOf = londonToday(),
    existingDiscount = 'unknown',
    changeAction = 'check',
    previousProfile = null
  } = options;
  if (!['application', 'change', 'ctr'].includes(purpose) || reviewed !== true)
    throw new Error('Review this checklist before saving a task.');
  if (
    (checkDate !== '' && !validDay(checkDate)) ||
    (changeDate !== '' && !validDay(changeDate))
  )
    throw new Error('Enter a valid date or leave it blank.');
  if (!Object.hasOwn(HOUSEHOLD_CHANGES, changeReason))
    throw new Error('Choose a supported household change.');
  const result = assessHousehold(councilId, profile, {asOf});
  if (!result.freshness.current)
    throw new Error(
      'The household guidance needs a source review. Check the current council page.'
    );
  if (purpose !== 'ctr' && result.needsReview)
    throw new Error(
      'Review the current household answers before saving a task.'
    );
  let title, notes, type;
  const provenance = sources =>
    sources
      .map(
        source =>
          `${source.title}: ${source.url} (checked ${source.checked}; Councilo review due ${source.reviewAfter})`
      )
      .join('\n');
  const checklist = items => items.map(item => `□ ${item}`).join('\n');
  if (purpose === 'ctr') {
    const support = councilTaxReductionGuidance(councilId, {asOf});
    if (!support.current)
      throw new Error(
        'Council Tax Reduction guidance needs a source review. Check the council page.'
      );
    type = 'support';
    title = support.title;
    notes = `Reviewed CTR handoff — not submitted or awarded.\n${support.body}\n${support.universalCredit}\n\n${checklist(support.checklist)}\n\nCouncil\
 application instructions: ${support.url}\n\n${provenance(support.sources)}`;
  } else {
    const facts = `Reported adults: ${profile.adults}; non-students: ${result.counts.adults}; students (unverified): ${result.counts.students}; unknown:\
 ${result.counts.unknown}.\nHousing arrangement: ${profile.tenure}.\nCouncil liability and entitlement: not assessed.`;
    type =
      purpose === 'change' ||
      ['liability', 'uncertain', 'other'].includes(result.kind)
        ? 'household-review'
        : 'discount';
    title =
      purpose === 'change'
        ? `Review household change — ${COUNCILS[councilId].name}`
        : `Prepare: ${result.title}`;
    const change =
      purpose === 'change'
        ? householdChangePlan(councilId, profile, {
            existingDiscount,
            changeAction,
            changeDate,
            changeReason,
            previousProfile,
            asOf
          })
        : null;
    if (change) {
      title = `${change.title} — ${COUNCILS[councilId].name}`;
      notes = `Reviewed household change checklist — not submitted or awarded.\n${change.text}\n\nCurrent household guidance:\
 ${result.body}\n${result.note}\n\nPolicy version\
 ${result.freshness.version}.\n${provenance([change.source, ...result.sources.filter(source => source.url !== change.source.url)])}`;
    } else
      notes = `Reviewed household checklist — not submitted or\
 awarded.\n${facts}\n\n${result.body}\n${result.note}\n\n${checklist(result.checklist)}\n\nOfficial next step: ${result.route.url}\n\nPolicy version\
 ${result.freshness.version}.\n${provenance(result.sources)}`;
  }
  notes += `\n\nYour next check: ${checkDate || 'Not set'}. This is a personal check date, not a council deadline or a delivered notification.`;
  if (notes.length > 4000 || title.length > 120)
    throw new Error('The checklist is too long to save.');
  return {
    type,
    title,
    notes,
    due: checkDate,
    checkDate,
    dateKind: checkDate ? 'check' : 'unknown',
    urgent: false,
    status: 'Needs you'
  };
}
