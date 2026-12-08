// Public route guidance only; no eligibility, award, payment or recovery decisions.
export const HARDSHIP_REQUEST_GUIDANCE = {
  newham: {
    checked: '2026-12-06',
    reviewAfter: '2027-01-06',
    availability: 'guidance-only',
    applicability: 'Newham individual discretionary Council Tax reduction enquiries',
    subject: 'Request for discretionary Council Tax reduction',
    note: 'Newham describes discretionary Council Tax reduction separately from ordinary Council Tax Reduction and discounts. Its public page\
 directs applicants to section 3 of its policy and offers application help on 020 8430 2000. Check the current instructions with the council;\
 the linked policy download could not be read during this review.',
    distinction: 'Emergency support is a separate service. Receiving or requesting emergency support does not cancel Council Tax.',
    routes: [{label: 'Newham discretionary reduction and application help', url:
 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/2'}],
    allowedHosts: ['www.newham.gov.uk']
  },
  southwark: {
    checked: '2026-12-06',
    reviewAfter: '2027-01-06',
    availability: 'guidance-only',
    applicability: 'Southwark individual discretionary Council Tax relief enquiries; 2024 policy route, current requirements to be confirmed',
    subject: 'Section 13A Application — request for discretionary Council Tax reduction',
    note: 'Southwark’s published 2024 Section 13A policy describes written requests to the Council Tax office, separately for each account or\
 dwelling. It describes the current tax year, with an exception for late valuation bills. Confirm current requirements and any earlier period\
 with the council. This is not a check of eligibility or the evidence needed for a complete application.',
    distinction: 'Southwark’s separate Hardship Fund is closed: its closure notice was updated on 1 December 2026. It points to the Crisis and\
 Resilience Fund, whose current requirements are not verified here. Neither emergency support route is a Council Tax reduction or debt cancellation.',
    routes: [
      {label: 'Southwark published Section 13A policy (2024)', url:
 'https://services.southwark.gov.uk/assets/attach/253809/Southwark-Council-Tax-Section-13A-policy-2024.pdf'},
      {label: 'Southwark Council Tax payment help and contact', url:
 'https://www.southwark.gov.uk/council-tax/paying-council-tax/if-youre-struggling-pay-your-council-tax-bill'},
      {label: 'Separate Hardship Fund closure notice', url: 'https://www.southwark.gov.uk/benefits-and-support/get-help-claiming-benefits/hardship-fund'}
    ],
    allowedHosts: ['www.southwark.gov.uk', 'services.southwark.gov.uk']
  }
};
