// Shared England wording checked against GOV.UK; local rules and routes remain in councils.js.
export const RESIDENT_PLAN_GUIDANCE = Object.freeze({
  checked: '2026-12-06',
  reviewAfter: '2027-01-06',
  children: 'Children under 18 do not count as adults for Council Tax.',
  childSource: {label: 'GOV.UK: who counts for Council Tax', url: 'https://www.gov.uk/council-tax/who-has-to-pay'},
  finder: {label: 'Find the council', url: 'https://www.gov.uk/find-local-council'},
  boundary: 'The council decides liability and support. This plan has not sent anything, changed a bill or paused recovery.',
  dateBoundary: 'Any date shown is the date entered here, not a deadline calculated by Councilo.',
  helperBoundary: 'Helping with this plan does not give permission to access someone else’s council account or act for them.'
});

// Meanings verified against both councils' recovery pages; no personal deadline or fee is inferred.
export const RECOVERY_PLAN_GUIDANCE = Object.freeze({
  checked: '2026-12-07', reviewAfter: '2027-01-07',
  sources: [
    {label: 'Newham: recovery stages', url: 'https://www.newham.gov.uk/council-tax/problems-paying-council-tax'},
    {label: 'Southwark: recovery stages', url: 'https://www.southwark.gov.uk/council-tax/if-you-do-not-pay-council-tax'}
  ],
  stages: {
    reminder: 'A reminder says an instalment is late. Check the amount and date on the notice and contact the council if you cannot catch up.',
    final: 'A final notice can ask for the remaining annual bill, not just a missed instalment. Ask the council about payment options promptly.',
    summons: 'A summons is about a court hearing where the council seeks a liability order to collect the debt. Get advice using the hearing date.',
    enforcement: 'An enforcement notice means an agent is seeking to collect the debt. Fees and a visit may follow. Get advice with the notice to hand.',
    unknown: 'Find the notice heading, sender and date. An adviser can help identify the stage; do not assume it is just a payment reminder.'
  },
  beforeHearing: 'Before the hearing, ask for the balance, costs and any disputed entries to be explained. An enquiry does not cancel the hearing.',
  agentContact: 'Verify the named agent through official council information. Ask about repayment and support; a request does not confirm a hold.',
  dates: 'Use the dates printed on the notice. Keep any written agreement; a draft or unanswered request does not pause recovery.'
});

export const NEWHAM_RESIDENT_PLAN_GUIDANCE = Object.freeze({
  checked: '2026-12-07', reviewAfter: '2027-01-07',
  recoverySource: {label:'Newham: summons payment options', url:'https://www.newham.gov.uk/council-tax/problems-paying-council-tax'},
  summonsOptions: 'Pay the full summons balance and confirmed costs before the hearing to avoid £42.50 order costs. Or check the summons’s six-month plan.',
  summonsBoundary: 'Newham’s page gives conflicting summons costs (£66.50 and £65). Confirm the full balance and costs with the council. ' +
    'If the six-month terms are unaffordable, contact Newham. A request does not confirm an arrangement or cancel a hearing.',
  movingSource: {label:'Newham: what to have ready for a move', url:'https://www.newham.gov.uk/council-tax/moving-newham'},
  movingReady: 'Have ready: tenancy/purchase date, move-in date, joint tenants/owners, landlord/agent and adults. On Housing Benefit/CTR? Tell Benefits too.',
  movingDetails: 'Newham asks for the exact purchase or tenancy-start date, actual move-in date, joint owner/tenant details, ' +
    'landlord or agent name and names of other adults moving in. Housing Benefit and Council Tax Reduction changes need a separate Benefits report. ' +
    'Changing the electoral register does not notify Council Tax.',
  benefitsSource: {label:'Newham: report Housing Benefit changes',
    url:'https://www.newham.gov.uk/advice-support-benefits/housing-benefit-council-tax-reduction/2'},
  ctrChangesSource: {label:'Newham: report Council Tax Reduction changes',
    url:'https://www.newham.gov.uk/council-tax/council-tax-reduction-ctr-disputes-appeals/3'},
  bandSource: {label:'Newham: band challenges and payments', url:'https://www.newham.gov.uk/council-tax/council-tax-bands-charges-appeals/2'},
  bandPayment: 'Keep paying your Council Tax bill while the band challenge is being considered.'
});

export const NEWHAM_ENERGY_PAYMENT_GUIDANCE = Object.freeze({
  checked:'2026-12-07', reviewAfter:'2027-01-04', starts:'2027-01-04',
  source:{label:'Newham: upcoming £100 Energy Payment',
    url:'https://www.newham.gov.uk/council-tax/100-energy-payment-eligible-households-council-tax-bands-d'},
  detail:'Newham lists a £100 household payment starting 4 January 2027. Check its eligibility and payment rules; no award is confirmed.',
  boundary:'Newham describes one payment per eligible household, based on the home and circumstances on 4 January 2027, not a payment per adult. ' +
    'The council must check eligibility and payment details. Never give bank details by text message or unsolicited email to claim it.'
});

export const SOUTHWARK_RESIDENT_PLAN_GUIDANCE = Object.freeze({
  checked:'2026-12-07', reviewAfter:'2027-01-07',
  recoverySource:{label:'Southwark: recovery and court options',url:'https://www.southwark.gov.uk/council-tax/if-you-do-not-pay-council-tax'},
  reminder:'Southwark gives 7 days to catch up, then another 7 before the annual balance is due. Check the notice dates; contact the council now.',
  final:'Southwark sends at most two reminders per tax year. A third missed payment leads to a final notice for the remaining annual bill.',
  summonsOptions:'Before the hearing, ask about payment or an arrangement. Southwark lists legal costs up to £95; magistrates may add costs.',
  summonsBoundary:'Southwark says attendance is optional; read your notice and get advice about attending to dispute the order. ' +
    'Its linked arrangement form is Step-by-Step and describes debts already with that team. Ask which route fits before using it.',
  courtEnquiry:{label:'Ask Southwark about court action',url:'https://myforms.southwark.gov.uk/COUNCILTAXCOURTENQUIRY/launch'},
  enforcement:'An agent is collecting debt. Southwark lists a £442 fee; check the itemised notice with an adviser. No fee has been added here.',
  supportSource:{label:'Southwark: Step-by-Step payment support',
    url:'https://www.southwark.gov.uk/council-tax/paying-council-tax/if-youre-struggling-pay-your-council-tax-bill'},
  stepByStep:'Step-by-Step may help with Council Tax already with enforcement agents. Check its scope; asking does not itself confirm a hold.',
  movingSource:{label:'Southwark: moving dates and information',url:'https://www.southwark.gov.uk/council-tax/tell-us-about-change/moving-home'},
  movingReady:'Tell Southwark within 21 days. Have moving and tenancy/ownership dates, all adults’ names and the new address ready.',
  movingDetails:'Southwark asks whether you own or rent, tenancy start/end or purchase/sale dates, the names of everyone aged 18 or over, ' +
    'moving dates and the forwarding address when leaving. Keep your moving and tenancy dates separate; no personal deadline is calculated here.',
  bandSource:{label:'Southwark: band challenges and payments',url:'https://www.southwark.gov.uk/council-tax/how-much/bands-and-charges'},
  bandPayment:'Keep paying your Council Tax bill while the band challenge is being considered.'
});
