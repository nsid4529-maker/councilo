const probateSources = [
  {label: 'GOV.UK: check whether probate is needed', url: 'https://www.gov.uk/applying-for-probate'},
  {label: 'GOV.UK: when there is a will', url: 'https://www.gov.uk/applying-for-probate/if-theres-a-will'},
  {label: 'GOV.UK: when there is no will', url: 'https://www.gov.uk/applying-for-probate/if-theres-not-a-will'},
  {label: 'GOV.UK: grants and letters of administration', url: 'https://www.gov.uk/applying-for-probate/after-youve-applied'}
];
const common = {
  checked: '2026-12-06',
  reviewAfter: '2027-01-06',
  availability: 'guidance-only',
  applicability: 'Manual death notification and estate-refund preparation; no liability or authority decision',
  documents: [
    'Check whether there is a will and who is named as executor. A will and a grant of probate are different documents.',
    'Check whether probate is needed and who may apply using GOV.UK. Where there is no will, the grant is called letters of ' +
      'administration. Do not assume every estate needs a grant.',
    'Ask the Council Tax team which authority documents it needs for this refund, such as a will, grant of probate or letters of ' +
      'administration, and how to provide them securely. These are questions to confirm, not a verified mandatory document list.',
    'Keep all documents and bank details outside Councilo. Provide only what the council requests through its official route.'
  ]
};

export const BEREAVEMENT_GUIDANCE = {
  newham: {
    ...common,
    notification: {
      occupied: 'For a home where someone still lives, use Newham’s Tell Us Once guidance and ask its Council Tax team what household or ' +
        'account update is needed. Do not use an empty-estate assumption.',
      empty: 'For an empty home in the estate, use Newham’s Tell Us Once guidance and ask its Council Tax team to check the estate, ' +
        'occupancy and exemption position. An empty property alone does not establish entitlement.',
      unknown: 'If you are unsure whether the home is occupied or part of the estate, ask Newham’s Council Tax team which reporting route ' +
        'applies before completing a form.'
    },
    refund: [
      'Ask Newham’s Council Tax team to confirm whether there is an estate credit, who may request it and what authority evidence is needed.',
      'A current Newham estate-refund document list has not been verified. Do not apply its moving-home automatic-refund guidance to an estate.',
      'Keep the council’s acknowledgement and follow up through the same official route. Councilo cannot confirm a refund or payment date.'
    ],
    sources: [
      {label: 'Newham: Tell Us Once information', url: 'https://www.newham.gov.uk/births-deaths-marriages/register-death/3'},
      {label: 'Newham: Council Tax contact details', url: 'https://www.newham.gov.uk/council-tax/moving-newham/1'},
      ...probateSources
    ]
  },
  southwark: {
    ...common,
    notification: {
      occupied: 'If the person who died lived with you, Southwark’s guidance links to “report a death in your household”. If people still ' +
        'live there but you did not live with the person, ask the council which route to use.',
      empty: 'Southwark’s guidance links to “report a death and an empty property” for someone who did not live with you. Confirm that ' +
        'this describes the situation; otherwise ask the council which route applies.',
      unknown: 'Southwark has separate household-death and empty-property routes. If you are unsure which describes the situation, ask the ' +
        'council before completing a form.'
    },
    refund: [
      'Use the deceased taxpayer refund link on Southwark’s “Someone has passed away” page if Council Tax was overpaid. This is separate ' +
        'from notifying the death.',
      'Southwark says to confirm in writing if there is no will, executor or representative. Ask the council how to proceed rather than ' +
        'declaring yourself entitled to the refund.',
      'The council normally pays the estate, executor or representative. Confirm the recipient and evidence with the council; Councilo ' +
        'cannot confirm entitlement, amount or payment date.'
    ],
    sources: [
      {
        label: 'Southwark: household death, empty property and estate refund routes',
        url: 'https://www.southwark.gov.uk/council-tax/tell-us-about-change/someone-has-passed-away'
      },
      ...probateSources
    ]
  }
};
