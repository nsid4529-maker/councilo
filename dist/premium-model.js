export const PREMIUM_USES = {
  unknown: 'Not sure',
  'empty-unfurnished': 'Empty and substantially unfurnished',
  'second-home': 'Furnished, with no one using it as their main home',
  occupied: 'Someone uses it as their main home'
};
export const PREMIUM_TOPICS = [
  'sale',
  'let',
  'probate',
  'armed-forces',
  'annexe',
  'job',
  'pitch',
  'seasonal',
  'repairs',
  'uninhabitable'
];
const premiumKeys = [
  'version',
  'councilId',
  'property',
  'accountReference',
  'use',
  'emptySince',
  'acquiredOn',
  'historyKnown',
  'interruption',
  'topics',
  'checkDate',
  'draft'
];
const premiumDay = v =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const premiumText = (v, max) =>
  typeof v === 'string' &&
  v.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
export function freshPremium(councilId) {
  if (!['newham', 'southwark'].includes(councilId))
    throw new Error('Choose a supported council.');
  return {
    version: 1,
    councilId,
    property: '',
    accountReference: '',
    use: 'unknown',
    emptySince: '',
    acquiredOn: '',
    historyKnown: 'unknown',
    interruption: 'unknown',
    topics: [],
    checkDate: '',
    draft: ''
  };
}
export function validPremium(v) {
  return (
    v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === premiumKeys.length &&
    premiumKeys.every(k => Object.hasOwn(v, k)) &&
    v.version === 1 &&
    ['newham', 'southwark'].includes(v.councilId) &&
    premiumText(v.property, 160) &&
    premiumText(v.accountReference, 30) &&
    typeof v.use === 'string' &&
    Object.hasOwn(PREMIUM_USES, v.use) &&
    ['emptySince', 'acquiredOn', 'checkDate'].every(
      k => v[k] === '' || premiumDay(v[k])
    ) &&
    ['confirmed', 'unknown'].includes(v.historyKnown) &&
    ['no', 'yes', 'unknown'].includes(v.interruption) &&
    Array.isArray(v.topics) &&
    v.topics.length <= 10 &&
    v.topics.every(k => typeof k === 'string' && PREMIUM_TOPICS.includes(k)) &&
    new Set(v.topics).size === v.topics.length &&
    premiumText(v.draft, 1800)
  );
}
export function premiumAssessment(v, g, now) {
  if (!validPremium(v) || !premiumDay(now))
    throw new Error('Check the property answers and dates.');
  const fresh =
    !!g &&
    premiumDay(g.checked) &&
    premiumDay(g.reviewAfter) &&
    g.checked <= now &&
    now <= g.reviewAfter;
  const result = {
    fresh,
    warningDate: '',
    anniversary: '',
    timing:
      'Check the actual property history and applicable rule with the council; no premium date has been calculated.',
    topics: (g?.topics || []).filter(
      t => t.modes.includes(v.use) || v.use === 'unknown'
    )
  };
  if (
    (v.emptySince && v.emptySince > now) ||
    (v.acquiredOn && v.acquiredOn > now)
  ) {
    result.timing =
      'These are actual history dates. A future date cannot establish an empty period.';
    return result;
  }
  if (v.use === 'occupied') {
    result.timing =
      g?.occupiedNote ||
      'Confirm the property use and any change with the council.';
    return result;
  }
  if (
    v.use !== 'empty-unfurnished' ||
    !fresh ||
    !g.timingSupported ||
    g.timingConflict ||
    v.historyKnown !== 'confirmed' ||
    v.interruption !== 'no' ||
    !v.emptySince ||
    !Number.isInteger(g.emptyYears) ||
    g.emptyYears < 1 ||
    !Number.isInteger(g.warningDays) ||
    g.warningDays < 1
  )
    return result;
  const [y, m, d] = v.emptySince.split('-').map(Number),
    end = new Date(
      Date.UTC(
        y + g.emptyYears,
        m - 1,
        Math.min(d, new Date(Date.UTC(y + g.emptyYears, m, 0)).getUTCDate())
      )
    );
  result.anniversary = end.toISOString().slice(0, 10);
  const warning = new Date(end);
  warning.setUTCDate(warning.getUTCDate() - g.warningDays);
  result.warningDate = warning.toISOString().slice(0, 10);
  result.timing =
    result.anniversary <= now
      ? 'Your recorded empty period has reached the published initial threshold. Ask the council now to check its history, exceptions and bill.'
      : `Personal review marker: ${result.warningDate}, before the recorded anniversary ${result.anniversary}. This is not a liability decision, statutory\
 deadline or notification.`;
  return result;
}
export function premiumDraft(v, g) {
  if (!validPremium(v))
    throw new Error('Check the property preparation first.');
  return `Please check the Council Tax premium position for ${v.property || '[property to confirm]'}${v.accountReference ? ' (account\
 ' + v.accountReference + ')' : ''}.\nMy description: ${PREMIUM_USES[v.use]}.\nRecorded empty/unfurnished start: ${v.emptySince || 'unknown'}; purchase/tenancy\
 start: ${v.acquiredOn || 'unknown'}. Prior history: ${v.historyKnown}; occupation/furnishing interruption: ${v.interruption}. Please verify the property\
 history rather than treating my purchase as a fresh empty period.\nTopics I want checked:\
 ${v.topics.map(id => g?.topics?.find(t => t.id === id)?.label || id).join('; ') || 'the applicable premium and any relevant exceptions'}.\nPlease explain the\
 dated rule, evidence required, any exception period, and any revised bill in writing. This is a request for review, not a claim that liability ended, an\
 exception was awarded or collection paused.`;
}
export function premiumNotes(v) {
  if (!validPremium(v)) throw new Error('Invalid property preparation.');
  return (
    'Property premium preparation — resident recorded, not an award\n' +
    JSON.stringify(v) +
    '\nNo council submission, payment or liability decision is recorded here.'
  );
}
function premiumBlock(item) {
  try {
    if (item?.type !== 'property-premium' || typeof item.notes !== 'string')
      return null;
    const matches = [
      ...item.notes.matchAll(
        new RegExp(
          '(?:^|\\n)(Property premium preparation — resident recorded, not an award\\n' +
            '[^\\n]*\\nNo council submission, payment or liability decision is recorded here\\.)(?=\\n|$)',
          'g'
        )
      )
    ];
    if (matches.length !== 1) return null;
    const block = matches[0][1],
      v = JSON.parse(block.split('\n')[1]);
    return validPremium(v) && premiumNotes(v) === block
      ? {
          value: v,
          block,
          start: matches[0].index + matches[0][0].length - block.length,
          end: matches[0].index + matches[0][0].length
        }
      : null;
  } catch {
    return null;
  }
}
export function premiumFromCase(item) {
  return premiumBlock(item)?.value || null;
}
export function premiumCase(v, existing, id, {reopen = false} = {}) {
  if (
    !validPremium(v) ||
    !v.property.trim() ||
    typeof id !== 'string' ||
    !id ||
    premiumNotes(v).length > 4000
  )
    throw new Error('Enter a property label and check the preparation length.');
  if (
    existing &&
    (!premiumFromCase(existing) ||
      existing.id !== id ||
      premiumFromCase(existing).councilId !== v.councilId)
  )
    throw new Error(
      'Keep the original case; prepare a separate property review.'
    );
  if (existing?.status === 'Done' && !reopen)
    throw new Error(
      'Reopen this completed case explicitly before saving new preparation.'
    );
  const stored = existing ? premiumBlock(existing) : null,
    notes = existing
      ? existing.notes.slice(0, stored.start) +
        premiumNotes(v) +
        existing.notes.slice(stored.end)
      : premiumNotes(v);
  if (notes.length > 4000)
    throw new Error(
      'Keep the attached evidence and shorten only your preparation; this case has reached its note limit.'
    );
  const earliest =
    [existing?.deadline, existing?.hearingDate].filter(Boolean).sort()[0] || '';
  return {
    ...existing,
    id,
    type: 'property-premium',
    title: existing?.title || 'Check empty-property or second-home premium',
    status:
      existing?.status && existing.status !== 'Done'
        ? existing.status
        : 'Needs you',
    due: earliest || v.checkDate,
    urgent: existing?.urgent || false,
    notes,
    logs: existing?.logs || [],
    checkDate: v.checkDate,
    dateKind: earliest
      ? earliest === existing?.deadline
        ? 'notice'
        : 'hearing'
      : v.checkDate
        ? 'check'
        : 'unknown'
  };
}
