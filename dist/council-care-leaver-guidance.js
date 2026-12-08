const ageBands = [
  ['unknown', 'Not sure / prefer not to answer'],
  ['under-18', 'Under 18'],
  ['18-24', '18 to 24'],
  ['25-plus', '25 or over']
];
const common = {
  checked: '2026-12-06',
  reviewAfter: '2027-01-06',
  availability: 'guidance-only',
  ageBands,
  checkAgeBands: ['18-24'],
  questions: {ageBand: 'Which age group are you in?', careLeaver: 'Have you left local authority care?'},
  results: {
    uncertain: 'You can skip either question. Ask the council about care-leaver support if you are unsure; you do not need to give care details here.',
    other: 'These answers do not identify the published care-leaver route. This does not rule out other help or support for an earlier period. Ask the council.'
  }
};
export const CARE_LEAVER_GUIDANCE = {
  newham: {
    ...common,
    councilId: 'newham',
    applicability: 'Possible care-leaver Council Tax support for Newham residents; council must confirm circumstances',
    note: 'Newham tells care leavers under 25 not to use its ordinary Council Tax Reduction claim. Ask its Council Tax team about care-leaver support\
 instead. Its published discretionary policy describes support for people leaving Newham’s care and living in the borough; confirm the current rules.',
    results: {...common.results,
      check: 'Care-leaver Council Tax support may be relevant. Contact Newham’s Council Tax team about that route, including which council cared for you\
 and whether support is already on your bill. This does not confirm eligibility or an award.'},
    routes: [{label: 'Newham care-leaver guidance and Council Tax contact', url: 'https://www.newham.gov.uk/CTR'}],
    sources: [{label: 'Newham discretionary policy, published March 2023', url:
      'https://www.newham.gov.uk/downloads/file/209/discretionary-council-tax-reductions-for-individual-council-tax-payers'}]
  },
  southwark: {
    ...common,
    councilId: 'southwark',
    applicability: 'Possible care-leaver Council Tax support for Southwark residents; current policy scope must be confirmed',
    note: 'Southwark’s public page describes automatic 100% care-leaver relief for ages 18 to 24, ending at 25 or when you are no longer named on the bill.\
 If the relief is missing, ask the Council Tax team to check your bill and circumstances.',
    conflicts: [{url: 'https://services.southwark.gov.uk/assets/attach/253809/Southwark-Council-Tax-Section-13A-policy-2024.pdf',
      summary: 'The public page is broader than the published 2024 policy, which limited support to people leaving Southwark’s care and\
 covered a period ending March 2025. The current scope is not resolved here; ask Southwark to confirm, especially if another council cared for you.'}],
    results: {...common.results,
      check: 'Care-leaver relief may be relevant. Ask Southwark’s Council Tax team to check whether it should appear on your bill and which current\
 rules apply, especially if another council cared for you. The published sources differ in scope; this is not confirmation of eligibility or an award.'},
    routes: [{label: 'Southwark care-leaver relief guidance', url:
      'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/care-leaver-exemption'}],
    sources: [{label: 'Southwark care-leaver page, updated October 2024', url:
      'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/care-leaver-exemption'}]
  }
};
