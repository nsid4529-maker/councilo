const dates = {
  checked: '2026-12-06',
  reviewAfter: '2027-01-06',
  availability: 'guidance-only',
  applicability: 'Manual clarification of Council Tax letters, addressee and resident start dates'
};
export const PREVIOUS_OCCUPIER_GUIDANCE = {
  newham: {
    ...dates,
    note: 'Newham asks new residents for the actual move-in date and the tenancy start or purchase date separately. ' +
      'Use its Council Tax contact route to ask about incorrect correspondence; a move-in date alone does not decide liability.',
    routes: [
      {label: 'Newham: moving dates and Council Tax contact', url: 'https://www.newham.gov.uk/council-tax/moving-newham/1'}
    ]
  },
  southwark: {
    ...dates,
    note: 'Southwark lists a bill addressed to someone else as a reason to ask it to check the bill. ' +
      'It says to continue paying your own Council Tax bill while it checks. That does not establish that another person’s bill is yours.',
    routes: [
      {
        label: 'Southwark: ask the council to check a bill or its addressee',
        url: 'https://www.southwark.gov.uk/council-tax/how-much-council-tax-you-must-pay/appeal-decision'
      }
    ]
  }
};
