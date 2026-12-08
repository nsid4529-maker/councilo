// Public guidance only; the council decides discount, exemption and disregard entitlement.
const nationalSource = {
  label: 'GOV.UK: annexe family discount and separate exemptions',
  url: 'https://www.gov.uk/government/publications/paying-the-right-level-of-council-tax-a-plain-english-guide-to-council-tax/' +
    'paying-the-right-level-of-council-tax-a-plain-english-guide-to-council-tax'
};
const common = {
  checked: '2026-12-06',
  reviewAfter: '2027-01-06',
  questions: {
    separateBand: 'Does the annexe have its own Council Tax band, separate from the main home?',
    mainHomeUse: 'Is the annexe used by someone living in the main home as part of their main or only home?',
    relativeUse: 'Is the annexe the main home of a relative of the person responsible for Council Tax on the main home?'
  },
  checkWhen: [{separateBand: 'yes', mainHomeUse: 'yes'}, {separateBand: 'yes', relativeUse: 'yes'}],
  results: {
    check: 'An annexe discount may be worth checking. Read your council’s instructions and ask it to assess the property. This is not an award.',
    uncertain: 'Do not guess. Check the annexe’s band and use with your council. These answers cannot establish eligibility.',
    none: 'These answers do not identify the usual annexe discount route. This does not rule out a discount or exemption; ask the council.'
  },
  distinction: 'A discount reduces a bill; an exemption can remove the charge under separate rules. Some residents are not counted for Council Tax ' +
    '(a disregard). Ask the council about any exemption or existing discount before assuming the annexe discount applies. No health details are needed here.',
  paymentNote: 'Keep paying your current bill while the council decides, unless it tells you otherwise. This check changes no bill or deadline.'
};
export const ANNEXE_DISCOUNT_GUIDANCE = {
  newham: {
    ...common,
    councilId: 'newham',
    note: 'Newham describes a 50% annexe discount for use as part of a main home, applied after other discounts or disregards. GOV.UK also describes ' +
      'the relative-occupancy route. Confirm the annexe’s separate band and circumstances with Newham.',
    routes: [{label: 'Read Newham annexe guidance and contact options',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/4'}],
    sources: [nationalSource, {label: 'Newham: residents not counted for Council Tax',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/3'}]
  },
  southwark: {
    ...common,
    councilId: 'southwark',
    note: 'Southwark describes a 50% annexe discount for a separate living area used by a relative or resident of the main home. Its page links to ' +
      'a band check and application route. Ask Southwark to confirm whether a separate exemption is relevant; this check does not assess that.',
    routes: [{label: 'Read Southwark annexe guidance and application route',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/annexe-discount'}],
    sources: [nationalSource, {label: 'Southwark: residents not counted for Council Tax',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/disregard-discount'}]
  }
};
