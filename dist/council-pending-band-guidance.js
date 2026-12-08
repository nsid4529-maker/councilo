const shared = {
  checked: '2026-12-06',
  reviewAfter: '2027-01-06',
  availability: 'guidance-only',
  applicability:
    'New or converted homes without a confirmed official Council Tax band',
  note: 'For a new home without a band, GOV.UK says to contact the council so it can send the Valuation Office the details needed to allocate\
 one. Check the official band list and keep your registration reference. A missing band is not evidence of a tax-free period.',
  budgeting:
    'If affordable, set money aside in your own budget while you ask the council about the likely bill and payment options. Councilo cannot\
 calculate an amount without an official band, or confirm how much to reserve. Money you keep aside is not a council payment and does not change\
 a bill or deadline.',
  routes: [
    {
      label: 'GOV.UK: how new properties are assessed',
      url: 'https://www.gov.uk/guidance/understand-how-council-tax-bands-are-assessed'
    },
    {
      label: 'GOV.UK: check the official Council Tax band',
      url: 'https://www.gov.uk/council-tax-bands'
    }
  ]
};
export const PENDING_BAND_GUIDANCE = {
  newham: {
    ...shared,
    councilNote:
      'Newham describes a provisional-band process while the official valuation is pending. A provisional band is not the official band. Ask the\
 council to explain any provisional notice and how later billing will be reconciled. Delays can leave fewer instalments in the year; no\
 processing date or payment amount is promised here.',
    routes: [
      ...shared.routes,
      {
        label: 'Newham: new builds and provisional banding',
        url: 'https://www.newham.gov.uk/council-tax/moving-new-build-propertyprovisional-council-tax-banding'
      }
    ]
  },
  southwark: {
    ...shared,
    councilNote:
      'Southwark explains that the Valuation Office decides the band and the council sets the charges. Ask Southwark whether it has referred the\
 new property for banding, what is still needed and how the eventual bill will be paid. No provisional-band scheme or processing deadline is assumed.',
    routes: [
      ...shared.routes,
      {
        label: 'Southwark: bands and charges',
        url: 'https://www.southwark.gov.uk/council-tax/how-much/bands-and-charges'
      }
    ]
  }
};
