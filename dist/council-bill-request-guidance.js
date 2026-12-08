// Public source review, never proof that a resident's payment plan has changed.
export const BILL_REQUEST_GUIDANCE = {
  newham: {
    checked: '2026-12-06',
    reviewAfter: '2027-01-06',
    availability: 'guidance-only',
    applicability: 'Newham Council Tax instalment requests',
    note: 'Newham offers twelve monthly instalments at the start of the Council Tax year, from 1 April to 1 March. If payments are up to date,\
 the council can spread remaining instalments to 1 March. Ask which schedule is available for your account.',
    routes: [
      {
        label: 'Newham payment help and contact details',
        url: 'https://www.newham.gov.uk/council-tax/help-paying-council-tax'
      }
    ]
  },
  southwark: {
    checked: '2026-12-06',
    reviewAfter: '2027-01-06',
    availability: 'guidance-only',
    applicability: 'Southwark Council Tax instalment requests',
    note: 'Southwark says twelve monthly instalments may be arranged depending on when the request is made. Its annual bills are normally sent in\
 mid-March. Ask the council about timing and the schedule available for your account; no fixed request cutoff is verified here.',
    routes: [
      {
        label: 'Southwark instalment timing policy',
        url: 'https://www.southwark.gov.uk/council-tax-debt-recovery-policy/1-recovery-process-liability-order-stage'
      },
      {
        label: 'Southwark payment methods',
        url: 'https://www.southwark.gov.uk/council-tax/paying-council-tax/choose-how-pay'
      }
    ]
  }
};
