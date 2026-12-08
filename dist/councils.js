import {CARE_LEAVER_GUIDANCE} from './council-care-leaver-guidance.js';
import {ANNEXE_DISCOUNT_GUIDANCE} from './council-annexe-guidance.js';
import {HARDSHIP_REQUEST_GUIDANCE} from './council-hardship-guidance.js';
import {buildDisputeRouteGuidance} from './council-dispute-route-guidance.js';
// Council guidance checked on 3 December 2026; first prototype covers Newham and Southwark.
export const COUNCILS = {
  newham: {
    id: 'newham',
    issueRoutes: {
      contact: 'https://newham-self.achieveservice.com/service/CTax_Contact_Us',
      complaint: 'https://www.newham.gov.uk/contact-information/make-complaint',
      challenge:
        'https://www.newham.gov.uk/council-tax/council-tax-bands-charges-appeals/2',
      support: 'https://www.newham.gov.uk/council-tax/help-paying-council-tax',
      evidence:
        'https://www.lgo.org.uk/decisions/benefits-and-tax/council-tax/24-023-405',
      evidenceTitle:
        'Ombudsman: unanswered correspondence and delayed complaints, February 2026',
      checked: '2026-12-03'
    },
    account:
      'https://espws.necsws.com/ords/pwslive/call_initial_apex_page.nes_selfsrv?la=LBNEW&language=ENG&options=HOME&service=CAHOMEPAGE',
    name: 'Newham',
    payment:
      'https://www.civicaepay.co.uk/NewhamEstore/estore/default/Catalog/Index?catalogueItemReference=F0000007&recurringOnly=False&showSingleProduct=True',
    hub: 'https://www.newham.gov.uk/council-tax',
    moving: 'https://www.newham.gov.uk/moving',
    ebilling:
      'https://www.newham.gov.uk/homepage/104/get-your-council-tax-bill-by-email',
    discounts:
      'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/1',
    contact: 'https://newham-self.achieveservice.com/service/CTax_Contact_Us',
    help: 'https://www.newham.gov.uk/council-tax/help-paying-council-tax',
    ebillingRequirements: [
      'Council Tax account reference',
      'PIN from the top of your bill — enter it only on the council website',
      'Email address'
    ],
    postNote:
      'Newham still sends other Council Tax documents by post after you switch to e-billing.',
    verifiedRules: {
      moving:
        'Tell Newham about your move as soon as possible. Registering to vote does not update Council Tax.',
      ebilling: 'Have your account reference, PIN and email ready.',
      singlePersonDiscountPercent: 25
    },
    sources: [
      {
        title: 'Newham Council Tax',
        url: 'https://www.newham.gov.uk/council-tax',
        checked: '2026-12-03'
      },
      {
        title: 'Newham moving guidance',
        url: 'https://www.newham.gov.uk/moving',
        checked: '2026-12-03'
      },
      {
        title: 'Newham e-billing',
        url: 'https://www.newham.gov.uk/homepage/104/get-your-council-tax-bill-by-email',
        checked: '2026-12-03'
      },
      {
        title: 'Newham discounts',
        url: 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/1',
        checked: '2026-12-03'
      },
      {
        title: 'Newham help with payments',
        url: 'https://www.newham.gov.uk/council-tax/help-paying-council-tax',
        checked: '2026-12-03'
      },
      {
        title: 'GOV.UK: who has to pay',
        url: 'https://www.gov.uk/council-tax/who-has-to-pay',
        checked: '2026-12-03'
      }
    ]
  },
  southwark: {
    id: 'southwark',
    issueRoutes: {
      contact: 'https://myforms.southwark.gov.uk/COUNCILTAXENQUIRYSFORM/launch',
      complaint:
        'https://www.southwark.gov.uk/about-council/complaints-and-feedback/corporate-complaints-comments-and-compliments',
      challenge:
        'https://www.southwark.gov.uk/council-tax/how-much-council-tax-you-must-pay/appeal-decision',
      support:
        'https://www.southwark.gov.uk/council-tax/paying-council-tax/if-youre-struggling-pay-your-council-tax-bill',
      evidence:
        'https://www.southwark.gov.uk/sites/default/files/2026-09/Annual-complaints-report-2025-2026.pdf',
      evidenceTitle:
        'Southwark annual complaints report 2025–2026: council tax, recovery and contact themes',
      checked: '2026-12-03'
    },
    account: 'https://services.southwark.gov.uk/mysouthwark',
    sharePermission:
      'https://myforms.southwark.gov.uk/counciltaxgivepermissiontoshareinfo/launch',
    name: 'Southwark',
    hub: 'https://www.southwark.gov.uk/council-tax',
    moving:
      'https://www.southwark.gov.uk/council-tax/tell-us-about-change/moving-home',
    ebilling:
      'https://www.southwark.gov.uk/council-tax/paying-council-tax/sign-e-billing',
    discounts:
      'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill',
    contact: 'https://myforms.southwark.gov.uk/COUNCILTAXENQUIRYSFORM/launch',
    help: 'https://www.southwark.gov.uk/council-tax/paying-council-tax/if-youre-struggling-pay-your-council-tax-bill',
    ebillingRequirements: [
      'Sign in or register for MySouthwark',
      'Council Tax account number',
      'Postcode, last name and house number or name',
      'Link your Council Tax account and confirm e-notifications'
    ],
    postNote:
      'Keep checking your post after switching. E-billing confirms how you receive bills, not every notice.',
    verifiedRules: {
      moving:
        'Tell Southwark within 21 days. If the move is more than 7 days away, return nearer the time.',
      moveReportWithinDays: 21,
      moveEarliestDaysBefore: 7,
      singlePersonDiscountPercent: 25
    },
    sources: [
      {
        title: 'Southwark Council Tax',
        url: 'https://www.southwark.gov.uk/council-tax',
        checked: '2026-12-03'
      },
      {
        title: 'Southwark moving guidance',
        url: 'https://www.southwark.gov.uk/council-tax/tell-us-about-change/moving-home',
        checked: '2026-12-03'
      },
      {
        title: 'Southwark change of address form',
        url: 'https://coa.myforms.southwark.gov.uk/CoaPlus/launch',
        checked: '2026-12-03'
      },
      {
        title: 'Southwark e-billing',
        url: 'https://www.southwark.gov.uk/council-tax/paying-council-tax/sign-e-billing',
        checked: '2026-12-03'
      },
      {
        title: 'Southwark discounts',
        url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill',
        checked: '2026-12-03'
      },
      {
        title: 'Southwark help with payments',
        url: 'https://www.southwark.gov.uk/council-tax/paying-council-tax/if-youre-struggling-pay-your-council-tax-bill',
        checked: '2026-12-03'
      }
    ]
  }
};

export const BOROUGHS = [
  {
    id: 'newham',
    name: 'Newham',
    hub: 'https://www.newham.gov.uk/council-tax',
    supported: true,
    verified: true
  },
  {
    id: 'southwark',
    name: 'Southwark',
    hub: 'https://www.southwark.gov.uk/council-tax',
    supported: true,
    verified: true
  }
];

export const GUIDANCE = {
  discount: {
    title: 'Could you get money off?',
    body: 'If you pay Council Tax and live alone, or everyone else in your home is disregarded, check your council’s discount rules. The household check\
 explains the possible route; a checklist is not an award. Report changes to your household.',
    url: 'https://www.gov.uk/council-tax/who-has-to-pay'
  },
  moving: {
    title: 'Keep both councils in the loop',
    body: 'When moving between boroughs, check the moving guidance for both your old and new council. Keep the move date, tenancy or ownership dates, adult\
 household details and forwarding address ready.',
    url: 'https://www.newham.gov.uk/moving'
  },
  arrears: {
    title: 'An urgent letter needs a human response',
    body: 'If you have a reminder, summons or enforcement notice, check the date on the letter and contact your council promptly. Ask Citizens Advice for help\
 with a liability order. Recording a case here does not pause recovery.',
    url: 'https://www.gov.uk/council-tax-arrears'
  }
};

// Household route guidance checked against public official pages on 4 December 2026.
// Route selection is provisional: no student certificate, award or liability decision is inferred.
const householdSources = {
  general: {
    title: 'GOV.UK: who has to pay',
    url: 'https://www.gov.uk/council-tax/who-has-to-pay',
    checked: '2026-12-04'
  },
  students: {
    title: 'GOV.UK: full-time students',
    url: 'https://www.gov.uk/council-tax/discounts-for-full-time-students',
    checked: '2026-12-04'
  }
};
for (const [id, details] of Object.entries({
  newham: {
    single:
      'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/2',
    student:
      'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/6',
    liability: 'https://www.newham.gov.uk/council-tax/pay-council-tax/2',
    studentEvidence:
      'Have a valid student certificate ready for each student and check the council’s student form. Supply it to the council, not Councilo.',
    note: 'Check whether a discount is already on your bill. Apply or ask the council if it is missing. Report changes to your household; this saved review\
 does not notify Newham.'
  },
  southwark: {
    single:
      'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/single-person-discount',
    student:
      'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/student-discount',
    liability:
      'https://www.southwark.gov.uk/council-tax/paying-council-tax/who-pays-council-tax',
    studentEvidence:
      'Have each student’s study proof ready, showing the course dates and study hours or full-time status. Check the council page for the documents for your\
 course; supply them to the council, not Councilo.',
    note: 'Southwark says to keep paying while it considers a discount application and report household changes within 21 days. This review does not apply,\
 cancel a discount or notify the council.'
  }
})) {
  const council = COUNCILS[id];
  const source = (title, url) => ({
    title: `${council.name}: ${title}`,
    url,
    checked: '2026-12-04'
  });
  const sources = {
    ...householdSources,
    single: source('single person discount', details.single),
    student: source('students and council tax', details.student),
    liability: source('who should pay', details.liability),
    overview: source('discounts and reductions', council.discounts)
  };
  for (const key of Object.keys(sources))
    sources[key] = {
      ...sources[key],
      reviewAfter: '2027-01-04',
      applicability:
        key === 'general' || key === 'students'
          ? 'England household guidance'
          : `${council.name} household guidance`
    };
  const route = (title, body, url, label, keys, checklist) => ({
    title,
    body,
    url,
    label,
    sources: keys,
    checklist
  });
  const studentChecklist = [
    'Check the council’s course eligibility rules; choosing “student” here is not proof of eligibility.',
    details.studentEvidence,
    'Check the bill and tell the council when someone moves or a course ends.'
  ];
  council.householdGuidance = {
    checked: '2026-12-04',
    reviewAfter: '2027-01-04',
    version: '2026-12-04.1',
    applicability: `${council.name}: occupied homes, adult and student route checks only; no entitlement decision`,
    sources,
    reviewNote:
      'The council decides liability and entitlement. Recheck your position after a household change.',
    routes: {
      single: route(
        'Check single person discount',
        'One adult is reported. You may qualify for {percent}% off, subject to the council checking your main home and circumstances.',
        details.single,
        'Open single person discount guidance',
        ['single', 'general'],
        [
          'Check that this is your only or main home.',
          'Check whether the discount is already included in your bill.',
          'Use the application on the council page if needed; keep its confirmation.'
        ]
      ),
      'mixed-student': route(
        'Check a student disregard and discount',
        'One non-student adult and one or more students are reported. If the council accepts the student status, a {percent}% discount may apply. A person not\
 counted for the discount calculation is called “disregarded”.',
        details.student,
        'Open student discount guidance',
        ['student', 'general'],
        studentChecklist
      ),
      'all-student': route(
        'Check a student exemption',
        'All adults are reported as students. The home may qualify for an exemption if everyone meets the relevant rules. This does not confirm that your\
 current bill is cancelled.',
        details.student,
        'Open student exemption guidance',
        ['student', 'students'],
        studentChecklist
      ),
      'student-check': route(
        'Check the students’ position',
        'Students may be left out of the adult count, but two or more non-student adults are still reported. Student status alone does not establish a\
 household discount; other circumstances may matter.',
        details.student,
        'Open student guidance',
        ['student', 'general'],
        studentChecklist
      ),
      liability: route(
        'Confirm who is responsible for the bill',
        'Your tenancy or responsibility for the bill needs checking first. An individual room agreement or an HMO can change who the council bills. Councilo\
 cannot decide this from a tenancy label.',
        details.liability,
        'Read who should pay',
        ['liability'],
        [
          'Have your tenancy agreement and any council bill available.',
          'Ask the council to confirm who should be billed for this property and period.',
          'Do not treat a private flatmate split as a council liability decision.'
        ]
      ),
      uncertain: route(
        'Check the missing household facts',
        'At least one adult’s position is unknown or another circumstance may apply. No counted-adult total or discount is confirmed. You can use the council’s\
 guidance without sharing sensitive information here.',
        council.discounts,
        'Explore council discounts',
        ['overview', 'general'],
        [
          'Check the relevant discount or disregard with the council.',
          'Keep unknown answers as unknown until you can confirm them.'
        ]
      ),
      other: route(
        'Check other discount routes',
        'Two or more non-student adults are reported. This check cannot establish a single-person or student discount. Other discounts or support may still\
 apply.',
        council.discounts,
        'Explore other council discounts',
        ['overview', 'general'],
        [
          'Check the council’s other discounts and support options.',
          'Recheck when your household circumstances change.'
        ]
      )
    }
  };
  for (const kind of [
    'single',
    'mixed-student',
    'all-student',
    'student-check'
  ])
    council.householdGuidance.routes[kind].note = details.note;
}

// CTR is a council decision; a Universal Credit award is not proof of a CTR award.
// Public information pages only were inspected. The actual council claim forms remain manual.
COUNCILS.newham.supportGuidance = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  version: '2026-12-04.1',
  title: 'Check Council Tax Reduction with Newham',
  body: 'Council Tax Reduction may help with a bill if you meet Newham’s rules. The council checks your circumstances; Councilo does not calculate an award.',
  universalCredit:
    'Newham says it can use a Universal Credit claim as a Council Tax Reduction application if you are liable for Council Tax. Check whether the council\
 already has a claim and needs more information; a Universal Credit award alone does not confirm a council-tax reduction.',
  url: 'https://www.newham.gov.uk/CTR',
  label: 'Open Newham Council Tax Reduction instructions',
  checklist: [
    'Check the council’s eligibility and exclusions before starting a new claim. Student cases and people already receiving CTR may need a different route.',
    'Newham’s claim page requires a council tax account number. If you do not have one, register or follow up your council account first.',
    'Ask whether a claim already exists, including from Universal Credit, before making a duplicate.',
    'Keep income, savings, National Insurance and household evidence for the council’s secure process. Do not enter or upload those details to this checklist.',
    'Keep the council’s acknowledgement and check the decision and revised bill. Preparing this task does not pause recovery.'
  ],
  sources: [
    {
      title: 'Newham: make a claim for Council Tax Reduction',
      url: 'https://www.newham.gov.uk/CTR',
      checked: '2026-12-04',
      reviewAfter: '2027-01-04',
      applicability:
        'Newham CTR claim handoff only; no means test or award calculation'
    }
  ]
};
COUNCILS.southwark.supportGuidance = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  version: '2026-12-04.1',
  title: 'Check Council Tax Reduction with Southwark',
  body: 'Southwark offers Council Tax Reduction for eligible residents on low incomes or benefits. The council decides using the claim and supporting\
 information.',
  universalCredit:
    'Council Tax Reduction is assessed by the council, separately from the Universal Credit award. Check whether Southwark already has your CTR claim and what\
 evidence is missing; do not assume you must start a duplicate claim or that receiving Universal Credit means CTR has been awarded.',
  url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction/apply-council-tax-reduction',
  label: 'Open Southwark Council Tax Reduction instructions',
  checklist: [
    'Read who can apply and check whether Southwark already has a claim for you.',
    'Check the council’s document list for your circumstances. It includes specific guidance for residents on Universal Credit.',
    'Provide any identity, income or savings evidence through the council’s secure application only; Councilo does not need these details for this handoff.',
    'Keep copies of the application and supporting documents for your own records.',
    'Keep the acknowledgement and check the council’s decision and revised bill. Preparing this task does not pause recovery.'
  ],
  sources: [
    {
      title: 'Southwark: who can apply for CTR',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction/who-can-apply',
      checked: '2026-12-04',
      reviewAfter: '2027-01-04',
      applicability:
        'Southwark CTR eligibility overview; no individual eligibility decision'
    },
    {
      title: 'Southwark: CTR application instructions',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction/apply-council-tax-reduction',
      checked: '2026-12-04',
      reviewAfter: '2027-01-04',
      applicability: 'Southwark CTR manual application handoff'
    },
    {
      title: 'Southwark: CTR documents',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction/documents-well-need',
      checked: '2026-12-04',
      reviewAfter: '2027-01-04',
      applicability:
        'Southwark CTR evidence checklist; evidence stays with council'
    }
  ]
};

// Guidance routes, not verified form adapters. These states record the resident's
// report; opening a council page is never evidence of submission or delivery.
for (const id of ['newham', 'southwark']) {
  const c = COUNCILS[id];
  c.billingAccess = {
    checked: '2026-12-04',
    reviewAfter: '2027-01-04',
    version: '2026-12-04.1',
    applicability: `${c.name}: account access and bill delivery guidance; council forms were not inspected`,
    missingAccount: {
      label: `Ask ${c.name} for help finding your account number`,
      url: c.contact,
      note: 'Check an existing bill first. If you have not registered for Council Tax at this address, use the moving or registration route. If you already\
 registered, ask the council for account or bill help; no delivery time is confirmed.',
      verifiedDedicatedRecovery: false
    },
    registration: {
      label: `Register or report your move to ${c.name}`,
      url: c.moving
    },
    ebilling: {
      label: `Read ${c.name} e-billing instructions`,
      url: id === 'newham' ? 'https://www.newham.gov.uk/ebilling' : c.ebilling
    },
    requestNote:
      'Record a request only after you have completed the council’s process. Councilo cannot verify it from opening a link.',
    receiptNote:
      'Confirm receipt only when you have actually received the bill or its notification and can open the bill. This is your report, not an automatic council\
 confirmation.',
    fallbackNote:
      id === 'newham'
        ? 'Keep checking your post: Newham says other Council Tax documents still arrive by post.'
        : 'Keep checking your post and online account. Southwark says formal notices are sent by post and warns not to rely on email or texts as payment\
 reminders.',
    sources: [
      {
        title: `${c.name} e-billing instructions`,
        url:
          id === 'newham' ? 'https://www.newham.gov.uk/ebilling' : c.ebilling,
        checked: '2026-12-04',
        reviewAfter: '2027-01-04',
        applicability: 'Bill delivery and account linking only'
      }
    ]
  };
}
COUNCILS.newham.billingAccess.pin = {
  label: 'Read Newham’s missing PIN instructions',
  url: 'https://www.newham.gov.uk/ebilling',
  requirements: [
    'Council Tax reference starting with 6',
    'Postcode',
    'Email address used for e-billing'
  ],
  note: 'The e-billing page links to a PIN recovery service. If you do not already use e-billing or cannot satisfy its checks, ask the council for help. Enter\
 your PIN only on the council website; Councilo does not collect or store it.',
  deliveryMethod: 'not-confirmed'
};
COUNCILS.southwark.billingAccess.pin = null;
COUNCILS.southwark.billingAccess.sources.push({
  title: 'Southwark: how we contact you about Council Tax',
  url: 'https://www.southwark.gov.uk/council-tax/how-we-contact-you-about-council-tax',
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  applicability: 'Formal notices and supplementary email or text reminders'
});

COUNCILS.newham.refundGuidance = {
  checkedAt: '2026-12-04',
  reviewAfter: '2027-01-04',
  url: 'https://www.newham.gov.uk/moving',
  requestUrl: COUNCILS.newham.contact,
  note: 'Newham says a moving-home credit is refunded automatically if it has your forwarding address and you paid by Direct Debit. Otherwise, or if you are\
 unsure, ask the council to check. Councilo cannot confirm eligibility or a processing date.',
  automaticConditions: [
    'Moving home',
    'A credit balance on this account',
    'Forwarding address held by Newham',
    'Payments made by Direct Debit'
  ],
  exclusions: [],
  applicability:
    'Moving-home credits; other refund situations use the council contact route. Guidance is not a confirmed refund.'
};
COUNCILS.southwark.refundGuidance = {
  checkedAt: '2026-12-04',
  reviewAfter: '2027-01-04',
  url: 'https://www.southwark.gov.uk/council-tax/paying-council-tax/track-council-tax-payment-or-refund',
  requestUrl:
    'https://refundrequest.myforms.southwark.gov.uk/REFUNDREQUEST/launch',
  note: 'Southwark asks for details and proof of payments and says refunds use the original payment method. Check the form’s conditions before applying;\
 Councilo cannot confirm a refund or processing date.',
  automaticConditions: [],
  exclusions: [
    'The account is not in credit, including an extra or duplicate instalment',
    'Company accounts',
    'A taxpayer who has died',
    'No UK bank account'
  ],
  applicability:
    'Personal account credit refunds. For an excluded situation, use the council’s guidance or contact route; do not enter bank details in Councilo.'
};

// Public guidance only: these routes do not identify a resident's creditor or pause recovery.
for (const id of ['newham', 'southwark']) {
  const council = COUNCILS[id],
    checked = '2026-12-04',
    reviewAfter = '2027-01-04';
  const route = (label, url) => ({label, url});
  const routes = {
    moving: route(
      `Read ${council.name}'s moving instructions`,
      id === 'newham'
        ? 'https://www.newham.gov.uk/council-tax/moving-newham'
        : council.moving
    ),
    council: route(
      `Contact ${council.name} about the disputed bill`,
      council.contact
    ),
    challenge: route(
      `Read ${council.name}'s bill review and appeal guidance`,
      council.issueRoutes.challenge
    ),
    recovery: route(
      `Read ${council.name}'s recovery guidance`,
      id === 'newham'
        ? 'https://www.newham.gov.uk/council-tax/problems-paying-council-tax'
        : 'https://www.southwark.gov.uk/council-tax/if-you-do-not-pay-council-tax'
    ),
    oneSource: route(
      'Open the official oneSource contact page',
      'https://enforcement.onesource.co.uk/contact/'
    ),
    oneSourceFAQ: route(
      'Read oneSource guidance about disputed debts',
      'https://enforcement.onesource.co.uk/faq/'
    ),
    advice: route(
      'Read MoneyHelper guidance and find free debt advice',
      'https://www.moneyhelper.org.uk/en/money-troubles/dealing-with-debt/debt-enforcement-your-rights'
    )
  };
  council.moveRecoveryGuidance = {
    checked,
    reviewAfter,
    routes,
    liabilityNote:
      'Record the date you left separately from the tenancy-end or sale-completion date. Moving out does not by itself establish when Council Tax liability\
 ended. Ask the council to review the relevant period and explain its decision in writing.',
    paymentNote:
      id === 'southwark'
        ? 'Southwark says to continue paying the Council Tax bill while it checks a disputed bill. If payment is difficult, contact the council and get\
 independent debt advice.'
        : 'Newham asks you to write to it if you disagree with its bill decision. Preparing a dispute here does not change the bill, payment requirements or\
 recovery action; contact the council and seek independent debt advice if unsure.',
    recoveryNote:
      'Do not ignore a summons, enforcement notice or visit warning. Check the dates on the actual notice and contact the council and any named recovery\
 organisation promptly. A request to pause action is not a confirmed hold.',
    oneSourceNote:
      'Use oneSource details only if your own notice names it, and verify suspicious messages through its official contact page. oneSource says disputes about\
 whether a sum is owed must be raised with its client and it continues unless instructed otherwise. Councilo cannot confirm that a referral is genuine, that a\
 hold exists or who is legally liable.',
    sources: [
      routes.moving,
      routes.challenge,
      routes.recovery,
      routes.oneSource,
      routes.oneSourceFAQ,
      routes.advice
    ].map(item => ({title: item.label, url: item.url, checked, reviewAfter}))
  };
}

// Public-page coverage reviewed 4 December 2026. Links are manual council handoffs, not verified submissions.
const guidanceChecked = '2026-12-04',
  guidanceReviewAfter = '2027-01-04';
const newhamCTR =
  'https://www.newham.gov.uk/council-tax/council-tax-reduction-ctr-disputes-appeals';
const newhamStudents =
  'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/6';
const newhamStudentApplication =
  'https://newham-self.achieveservice.com/service/Council_Tax_claim_form_for_students';
const newhamMoving =
  'https://www.newham.gov.uk/council-tax/moving-newham?documentId=16&categoryId=20002';
const checkedSource = (title, url) => ({
  title,
  url,
  checked: guidanceChecked,
  reviewAfter: guidanceReviewAfter,
  applicability:
    'Public guidance and manual routes only; no individual entitlement or accepted submission'
});
COUNCILS.newham.householdGuidance.version = '2026-12-04.2';
for (const kind of ['mixed-student', 'all-student', 'student-check']) {
  COUNCILS.newham.householdGuidance.routes[kind].checklist = [
    'Check the course rules with Newham. The household’s “student” answer is not a council decision.',
    'For private rented accommodation, Newham asks for a completed student form and a valid student certificate. Give evidence to the council, not Councilo.',
    'For student halls, Newham says the university reports the accommodation; check the halls guidance before making a duplicate disregard application.',
    'In a mixed household, non-students may remain liable. Check any applicable discount and the actual bill.',
    'Report household or course changes and keep the council confirmation.'
  ];
}
Object.assign(COUNCILS.newham.supportGuidance, {
  version: '2026-12-04.2',
  url: newhamCTR,
  studentApplication: {
    url: newhamStudentApplication,
    label: 'Open Newham student application',
    note: 'Private renters need the student form and certificate; halls follow a different reporting route. This opens the council site for you to complete.'
  },
  sections: [
    {
      id: 'student',
      title: 'Full-time student?',
      body: 'Newham directs full-time students to its student exemption or disregard route. Check that route and the full rules with the council before\
 starting a CTR claim.',
      url: newhamStudents,
      label: 'Read Newham student guidance'
    },
    {
      id: 'account',
      title: 'No council tax account number?',
      body: 'A new CTR claim needs the council tax reference. Register or ask the council about an existing registration first; do not invent a reference.',
      url: COUNCILS.newham.moving,
      label: 'Register or report your move'
    },
    {
      id: 'scheme',
      title: 'Eligibility and the 2026 scheme',
      body: 'The overview lists exclusions and capital, age, residence and liability conditions. Read the scheme or ask an adviser; Councilo does not apply a\
 means test or calculate an award.',
      url: 'https://www.newham.gov.uk/downloads/file/10753/council-tax-reduction-scheme-2026',
      label: 'Read the full 2026 CTR scheme (PDF)'
    },
    {
      id: 'amount',
      title: 'How the council calculates an award',
      body: 'The council explains pension-age and working-age rules and non-dependant deductions. Those tables are not a personalised bill or an\
 amount Councilo\
 can promise.',
      url: newhamCTR + '/2',
      label: 'Read the council calculation guidance'
    },
    {
      id: 'changes',
      title: 'Report a change to an existing claim',
      body: 'Report relevant changes promptly, with the date and evidence, through the council. If you receive Universal Credit, check the separate DWP\
 reporting requirement too.',
      url: newhamCTR + '/3',
      label: 'Read CTR change-reporting instructions'
    },
    {
      id: 'manage',
      title: 'Manage a claim already in payment',
      body: 'Newham says online award details and letters are available only while a claim is in payment. A pending claim may need a progress enquiry instead.\
 Enter identity and National Insurance details only on the council portal.',
      url: newhamCTR + '/4',
      label: 'Read claim access and letter instructions'
    },
    {
      id: 'appeal',
      title: 'Question a CTR decision',
      body: 'Check the notification and revised bill. Ask Newham to explain or review the decision before a Valuation Tribunal appeal. A liable person or\
 authorised representative must act. Newham says to keep paying while waiting; check the official appeal guidance and decision dates.',
      url: newhamCTR + '/5',
      label: 'Open CTR explanation, review and appeal guidance'
    },
    {
      id: 'evidence',
      title: 'Send evidence through the council',
      body: 'Use the council’s evidence route: readable files, no ZIP archives, and a contact telephone number. Councilo does not collect income, savings,\
 National Insurance or benefit evidence in this checklist.',
      url: newhamCTR + '/6',
      label: 'Open official evidence instructions'
    },
    {
      id: 'award',
      title: 'Check the decision and revised bill',
      body: 'An awarded reduction is applied to the council tax bill, not treated as a cash refund here. Check the award letter and arrange payment of any\
 remainder with the council; a submitted claim is not an award.',
      url: newhamCTR + '/7',
      label: 'Read how an award appears on the bill'
    }
  ],
  sources: [
    checkedSource(
      'Newham: CTR claim and existing Universal Credit route',
      newhamCTR
    ),
    checkedSource('Newham: CTR review and appeal route', newhamCTR + '/5'),
    checkedSource(
      'Newham: CTR Scheme 2026',
      'https://www.newham.gov.uk/downloads/file/10753/council-tax-reduction-scheme-2026'
    )
  ]
});
COUNCILS.newham.movingGuidance = {
  checked: guidanceChecked,
  reviewAfter: guidanceReviewAfter,
  url: newhamMoving,
  checklist: [
    'Registering to vote does not report a council tax move. Notify Council Tax separately.',
    'Keep actual moving dates separate from tenancy or purchase/sale dates, and have the adult/joint-tenant details ready.',
    'For an outgoing move, check the old account reference and forwarding address. Landlord/agent details may be needed.',
    'If you receive Housing Benefit or CTR, report the move separately to Benefits. A council tax report alone is not that notification.',
    'Keep separate confirmation of each report; use your follow-up notes for the Benefits report reference.'
  ],
  manualOnly: [
    'Solicitor details for a sale, joint-owner details and new occupiers if known may be requested on the council form. Enter these directly there; the helper\
 does not infer them.',
    'Landlord changes of tenancy use the council’s landlord route, not a resident moving report.'
  ],
  links: [
    {label: 'Read all Newham moving requirements', url: newhamMoving},
    {
      label: 'Report a Housing Benefit change',
      url: 'https://www.newham.gov.uk/advice-support-benefits/housing-benefit-council-tax-reduction/2'
    },
    {label: 'Report a CTR change', url: newhamCTR + '/3'}
  ]
};
COUNCILS.newham.paymentHelpGuidance = {
  checked: guidanceChecked,
  reviewAfter: guidanceReviewAfter,
  url: 'https://www.newham.gov.uk/council-tax/problems-paying-council-tax',
  telephone: '020 8430 2000',
  warning:
    'Newham’s page gives conflicting summons costs (£66.50 and £65.00). Copy the actual notice and ask the council to explain any discrepancy. Councilo never\
 adds a default fee.',
  sections: [
    {
      id: 'reminder',
      title: 'Reminder',
      body: 'The page describes seven days and at most two reminders per financial year. Check the exact deadline on your notice.'
    },
    {
      id: 'final',
      title: 'Final notice',
      body: 'Newham describes withdrawal of instalments and the remaining annual balance becoming due. If you cannot pay, contact the council promptly.'
    },
    {
      id: 'summons',
      title: 'Summons or liability order',
      body: 'Check the hearing date and the offered plan on the notice. The page mentions a six-month plan; it is not a recommendation or an accepted\
 arrangement. If it is unaffordable, ask for options.'
    },
    {
      id: 'agent',
      title: 'Notice of Enforcement',
      body: 'For repayment, contact the named agent using the notice. Do not infer a referral or hold from an app record. Read the council’s recovery stages\
 and seek advice.'
    },
    {
      id: 'spread',
      title: 'Ask about payment options',
      body: 'Newham describes 12 instalments at the tax-year start, or remaining instalments through 1 March when payments are up to date. Check availability\
 with the council; no arrangement is made here.',
      url: 'https://www.newham.gov.uk/council-tax/help-paying-council-tax',
      label: 'Read Newham payment help'
    },
    {
      id: 'advice',
      title: 'Local debt advice',
      body: 'Use Our Newham Money for advice, and check discounts or CTR separately. Do not ignore a notice while seeking advice.',
      url: 'https://www.newham.gov.uk/ournewhammoney',
      label: 'Open Our Newham Money'
    }
  ],
  sources: [
    checkedSource(
      'Newham: non-payment and recovery',
      'https://www.newham.gov.uk/council-tax/problems-paying-council-tax'
    ),
    checkedSource(
      'Newham: help paying',
      'https://www.newham.gov.uk/council-tax/help-paying-council-tax'
    )
  ]
};
const publicRoute = (id, label, url, coverage, note) => ({
  id,
  label,
  url,
  coverage,
  note
});
COUNCILS.newham.officialRouteDirectory = {
  checked: guidanceChecked,
  reviewAfter: guidanceReviewAfter,
  url: COUNCILS.newham.hub,
  items: [
    publicRoute(
      'moving',
      'Moving, registration and landlord reporting',
      newhamMoving,
      'app-assisted',
      'Keep both sides of your move together. Council Tax and Benefits may need separate reports.'
    ),
    publicRoute(
      'student',
      'Students and mixed households',
      newhamStudents,
      'app-assisted',
      'Conditional household checklist and student form route; no certificate verification or award.'
    ),
    publicRoute(
      'support',
      'Payment difficulties and recovery',
      COUNCILS.newham.paymentHelpGuidance.url,
      'app-assisted',
      'Notice, fee and offer preparation exists; use actual dates and charges.'
    ),
    publicRoute(
      'ctr',
      'Council Tax Reduction: claim and existing claims',
      newhamCTR,
      'app-assisted',
      'Source-linked handoff; no means test, claim submission or award calculation.'
    ),
    publicRoute(
      'ctr-appeal',
      'CTR explanations, reviews and appeals',
      newhamCTR + '/5',
      'manual',
      'Use the specialised CTR route; generic complaints do not replace it.'
    ),
    publicRoute(
      'discounts',
      'Other discounts and exemptions',
      COUNCILS.newham.discounts,
      'navigation-only',
      'The household check does not assess every listed category.'
    ),
    publicRoute(
      'pay',
      'Official payment route',
      COUNCILS.newham.payment,
      'manual',
      'Councilo does not make payments or store card/bank details.'
    ),
    publicRoute(
      'account',
      'Council account and bills',
      COUNCILS.newham.account,
      'manual',
      'Sign in yourself; imported records are not live account verification.'
    )
  ]
};
COUNCILS.southwark.officialRouteDirectory = {
  checked: guidanceChecked,
  reviewAfter: guidanceReviewAfter,
  url: COUNCILS.southwark.hub,
  items: [
    publicRoute(
      'pay',
      'Ways to pay',
      'https://www.southwark.gov.uk/council-tax/paying-council-tax/choose-how-pay',
      'manual',
      'Use the official page for current payment details; Councilo makes no payment.'
    ),
    publicRoute(
      'band',
      'Bands and charges',
      'https://www.southwark.gov.uk/council-tax/how-much/bands-and-charges',
      'navigation-only',
      'Official bands and VOA links; no comparable-home or pro-rata calculator.'
    ),
    publicRoute(
      'moving',
      'Register or report a move',
      'https://www.southwark.gov.uk/council-tax/tell-us-about-change/moving-home',
      'app-assisted',
      'Linked plans and date checks; reporting remains a council action.'
    ),
    publicRoute(
      'help',
      'Payment support and Step-by-Step',
      COUNCILS.southwark.help,
      'app-assisted',
      'Preparation and advice routes only; acceptance, eligibility and any hold require council confirmation.'
    ),
    publicRoute(
      'discounts',
      'All discounts and exemptions',
      COUNCILS.southwark.discounts,
      'navigation-only',
      'Includes specialist categories not assessed by Councilo.'
    ),
    publicRoute(
      'students',
      'Student discount and evidence',
      'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/student-discount',
      'app-assisted',
      'Household checklist; evidence and application stay with the council.'
    ),
    publicRoute(
      'ctr',
      'CTR scheme, application and evidence',
      'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction',
      'app-assisted',
      'Manual claim handoff and delay enquiry; no entitlement assessment.'
    ),
    publicRoute(
      'ctr-appeal',
      'CTR reconsideration and appeal',
      'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction/council-tax-reduction-appeals',
      'manual',
      'Check council reconsideration and tribunal time limits on the official page; no deadline calculation here.'
    ),
    publicRoute(
      'changes',
      'Household, property, death and tenancy changes',
      'https://www.southwark.gov.uk/council-tax/tell-us-about-change',
      'manual',
      'Use the appropriate council route to report a change. Councilo can track an unanswered landlord report; it does not submit tenancy changes or handle\
 bereavement reports.'
    ),
    publicRoute(
      'refund',
      'Missing payment or refund',
      'https://www.southwark.gov.uk/council-tax/paying-council-tax/track-council-tax-payment-or-refund',
      'app-assisted',
      'Review enquiries/refund tracking; no bank reconciliation or proof delivery.'
    ),
    publicRoute(
      'appeal',
      'Review or appeal a bill decision',
      COUNCILS.southwark.issueRoutes.challenge,
      'manual',
      'Read the council route and continue-payment guidance; a complaint is different.'
    ),
    publicRoute(
      'notices',
      'Reminders, summons and enforcement',
      'https://www.southwark.gov.uk/council-tax/if-you-do-not-pay-council-tax',
      'app-assisted',
      'Actual notice intake and advice routes; no fee or legal-outcome prediction.'
    ),
    publicRoute(
      'messages',
      'Check council emails, texts and posted notices',
      'https://www.southwark.gov.uk/council-tax/how-we-contact-you-about-council-tax',
      'manual',
      'Formal post remains important. If unsure, use the official account or contact route; Councilo does not authenticate messages.'
    )
  ]
};

// Research conflicts and availability are explicit. These records never calculate a
// charge, entitlement, legal deadline or recovery hold; public source review only.
const guidanceRoute = (label, url, telephone) => ({
  label,
  url,
  ...(telephone ? {telephone} : {})
});
const guidanceTopic = (
  title,
  applicability,
  url,
  note,
  sources,
  conflicts = [],
  availability = 'guidance-only',
  fallback = null
) => ({
  title,
  checked: guidanceChecked,
  reviewAfter: guidanceReviewAfter,
  applicability,
  url,
  note,
  sources: sources.map(([title, url]) => checkedSource(title, url)),
  conflicts: conflicts.map(([summary, links]) => ({
    summary,
    sources: links.map(([title, url]) => checkedSource(title, url))
  })),
  availability,
  fallback
});
const vtsLiability =
  'https://valuationtribunal.gov.uk/council-tax-appeals/council-tax-liability-appeal/';
const ecbComplaint = 'https://enforcementconductboard.org/how-to-complain/';
const oneSourceFAQ = 'https://enforcement.onesource.co.uk/faq/';
const newhamNonpayment =
  'https://www.newham.gov.uk/council-tax/problems-paying-council-tax';
const newhamAgent =
  'https://www.newham.gov.uk/advice-support-benefits/money-debt-advice-support/9';
const southwarkNonpayment =
  'https://www.southwark.gov.uk/council-tax/if-you-do-not-pay-council-tax';
const southwarkFees =
  'https://www.southwark.gov.uk/internal-enforcement-agent-policy-council-tax-business-rates-and-bid-levy/60-fees';
const southwarkCTR =
  'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction';
const southwarkLocal =
  'https://www.southwark.gov.uk/benefits-and-support/get-help-claiming-benefits';
const publicContact = id =>
  guidanceRoute(
    `Contact ${COUNCILS[id].name} about the current instructions`,
    COUNCILS[id].contact
  );
COUNCILS.newham.guidanceTopics = {
  fees: guidanceTopic(
    'Check the notice and fee dates',
    'Newham summons and named-agent fees; no automatic charge assessment',
    newhamNonpayment,
    'Keep each actual charge and its date. Ask for a breakdown and the applicable dated basis; Councilo does not decide whether a fee is lawful.',
    [
      ['Council recovery guidance', newhamNonpayment],
      ['oneSource dated fee guidance', oneSourceFAQ]
    ],
    [
      [
        'Newham lists conflicting summons costs (£66.50 and £65.00). Use the actual notice and ask the council to explain the difference.',
        [['Council recovery guidance', newhamNonpayment]]
      ],
      [
        'Newham’s enforcement summary retains older fees. oneSource labels a different schedule from 1 May 2026 and the earlier schedule through 30 April 2026.\
 Applicable law and transition rules have not been determined here.',
        [
          ['Council enforcement summary', newhamAgent],
          ['oneSource dated fee guidance', oneSourceFAQ]
        ]
      ]
    ],
    'guidance-only',
    publicContact('newham')
  ),
  premiums: guidanceTopic(
    'Empty-property guidance needs checking',
    'Newham empty-property premiums; no premium or exemption calculator',
    'https://www.newham.gov.uk/council-tax/council-tax-landlords-agents/4',
    'A premium exception does not necessarily remove the underlying Council Tax charge.',
    [
      [
        'Updated empty-property guidance',
        'https://www.newham.gov.uk/council-tax/council-tax-landlords-agents/4'
      ]
    ],
    [
      [
        'Older exemption guidance and the linked policy retain a two-year trigger; updated guidance says one year from April 2024. Ask the council which dated\
 rule applies to the property.',
        [
          [
            'Older exemption chapter',
            'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/5'
          ],
          [
            'Linked older policy',
            'https://www.newham.gov.uk/downloads/file/10257/emptyunfurnishedpropertypolicy-2019'
          ],
          [
            'Updated chapter',
            'https://www.newham.gov.uk/council-tax/council-tax-landlords-agents/4'
          ]
        ]
      ]
    ],
    'guidance-only',
    publicContact('newham')
  ),
  complaints: guidanceTopic(
    'Complaint targets and appeal routes',
    'Newham service complaints; not a substitute for statutory review or appeal',
    COUNCILS.newham.issueRoutes.complaint,
    'Keep the actual acknowledgement, stage, promised response and any extension. Preparing a complaint does not pause recovery.',
    [
      [
        'Complaint process',
        'https://www.newham.gov.uk/contact-information/make-complaint/3'
      ],
      [
        'October 2026 policy',
        'https://www.newham.gov.uk/downloads/file/11498/corporate-complaints-policy-october-2026'
      ]
    ],
    [
      [
        'The short page omits the response-clock anchor. The October 2026 policy starts stage response targets from acknowledgement; do not derive a legal\
 deadline from a generic chase date.',
        [
          [
            'Short process page',
            'https://www.newham.gov.uk/contact-information/make-complaint/3'
          ],
          [
            'October 2026 policy',
            'https://www.newham.gov.uk/downloads/file/11498/corporate-complaints-policy-october-2026'
          ]
        ]
      ]
    ],
    'guidance-only',
    publicContact('newham')
  )
};
COUNCILS.southwark.guidanceTopics = {
  fees: guidanceTopic(
    'Fee stages need the actual notice',
    'Southwark collection fees; no universal charge or legality calculation',
    southwarkFees,
    'Keep the stage, date and actual charge; ask the council for its calculation.',
    [
      ['Nonpayment summary', southwarkNonpayment],
      ['Detailed fee policy', southwarkFees]
    ],
    [
      [
        'The summary gives a single agent charge, while detailed policy distinguishes stages and dates. Do not treat the summary as a universal fee.',
        [
          ['Nonpayment summary', southwarkNonpayment],
          ['Detailed fee policy', southwarkFees]
        ]
      ]
    ],
    'guidance-only',
    publicContact('southwark')
  ),
  ctr: guidanceTopic(
    'CTR evidence and calculation need council review',
    'Southwark CTR; not Housing Benefit, a means test or an award calculation',
    southwarkCTR,
    'Use the current council decision and scheme-specific guidance. No income or savings evidence is collected here.',
    [
      ['CTR evidence', southwarkCTR + '/documents-well-need'],
      ['2026 deductions', southwarkCTR + '/non-dependent-deductions-2026']
    ],
    [
      [
        'The evidence and 2026 deduction pages use different threshold figures. Councilo cannot reject an application or calculate an award from them.',
        [
          ['Evidence guidance', southwarkCTR + '/documents-well-need'],
          ['2026 deductions', southwarkCTR + '/non-dependent-deductions-2026']
        ]
      ]
    ],
    'guidance-only',
    publicContact('southwark')
  ),
  complaints: guidanceTopic(
    'Review requests and service complaints',
    'Southwark complaint escalation; statutory appeals remain separate',
    COUNCILS.southwark.issueRoutes.complaint,
    'Keep actual stage, acknowledgement and promised response dates. A service complaint is not a CTR or bill appeal.',
    [
      ['Corporate complaint page', COUNCILS.southwark.issueRoutes.complaint],
      [
        'October 2025 policy',
        'https://www.southwark.gov.uk/sites/default/files/2025-10/Corporate%20Complaints%20Policy%20Oct%202025.pdf'
      ]
    ],
    [
      [
        'The page and review form ask for reasons, while the policy says stage-two reasons are not required. Councilo does not require an invented reason or\
 infer a legal expiry.',
        [
          [
            'Review introduction',
            'https://www.southwark.gov.uk/form/complaint-review'
          ],
          [
            'October 2025 policy',
            'https://www.southwark.gov.uk/sites/default/files/2025-10/Corporate%20Complaints%20Policy%20Oct%202025.pdf'
          ]
        ]
      ]
    ],
    'guidance-only',
    publicContact('southwark')
  ),
  recoverySupport: guidanceTopic(
    'Support requests are not confirmed holds',
    'Southwark enforcement support; no health assessment or automatic pause',
    southwarkNonpayment,
    'Request suitable support and a written decision on any hold, its scope and end date. Future ECB standards must not be presented as already effective.',
    [
      [
        'October 2026 vulnerability policy',
        'https://www.southwark.gov.uk/sites/default/files/2026-10/Internal%20EA%20vulnerability%20policy.pdf'
      ],
      ['ECB standards', 'https://enforcementconductboard.org/standards/']
    ],
    [
      [
        'Older council HTML describes withdrawal while newer policy describes individual assessment and possible adjustments, pause or withdrawal. A\
 vulnerability indicator alone does not confirm a hold.',
        [
          [
            'Older HTML',
            'https://www.southwark.gov.uk/internal-enforcement-agent-policy-council-tax-business-rates-and-bid-levy/11-vulnerable-persons'
          ],
          [
            'October policy',
            'https://www.southwark.gov.uk/sites/default/files/2026-10/Internal%20EA%20vulnerability%20policy.pdf'
          ]
        ]
      ]
    ],
    'guidance-only',
    guidanceRoute(
      'Read current Local Support contact guidance',
      southwarkLocal,
      '020 7525 2434'
    )
  )
};
const hardshipClosed = southwarkLocal + '/hardship-fund';
COUNCILS.southwark.supportOptions = {
  hardshipFund: guidanceTopic(
    'Hardship Fund: closed',
    'Southwark Hardship Fund closure notice updated 1 December 2026',
    hardshipClosed,
    'This fund is no longer available. The council points to a successor; this is not an application route.',
    [['Official closure notice', hardshipClosed]],
    [],
    'closed',
    guidanceRoute(
      'Ask Local Support about current help',
      southwarkLocal,
      '020 7525 2434'
    )
  ),
  crisisFund: guidanceTopic(
    'Crisis and Resilience Fund: check current details',
    'Southwark linked successor; public destination was inaccessible during research',
    'https://www.southwark.gov.uk/benefits-and-support/cost-living/crisis-and-resilience-fund',
    'The council links this successor, but availability, eligibility and application requirements were not verified. Opening the link does not confirm support\
 or cancel Council Tax debt.',
    [['Closure notice linking the successor', hardshipClosed]],
    [],
    'unverified',
    guidanceRoute(
      'Ask Local Support about current help',
      southwarkLocal,
      '020 7525 2434'
    )
  ),
  localSupport: guidanceTopic(
    'Local Support and emergency help',
    'Southwark public support guidance; eligibility and current funding are council decisions',
    southwarkLocal,
    'Support may be goods or services rather than cash. It is separate from Council Tax liability and does not establish a recovery hold.',
    [['Current Local Support overview', southwarkLocal]],
    [],
    'guidance-only',
    guidanceRoute(
      'Read Local Support contact guidance',
      southwarkLocal,
      '020 7525 2434'
    )
  )
};
for (const id of ['newham', 'southwark']) {
  const c = COUNCILS[id],
    r = c.moveRecoveryGuidance.routes;
  c.guidanceTopics.appeals = guidanceTopic(
    'Choose the right review or appeal',
    'Council Tax liability, discounts and CTR are different from payment disputes, liability orders and service complaints',
    c.issueRoutes.challenge,
    'VTS cannot deal with liability orders or payment disputes. Use the relevant council instructions and actual decision dates; no appeal deadline is\
 generated.',
    [
      ['Council bill review', c.issueRoutes.challenge],
      ['VTS liability instructions', vtsLiability]
    ],
    id === 'southwark'
      ? [
          [
            'The shared HB/CTR form’s one-calendar-month wording concerns Housing Benefit. Do not apply it to a CTR review or calculate a CTR deadline from a\
 personal check date.',
            [
              [
                'CTR appeal instructions',
                southwarkCTR + '/council-tax-reduction-appeals'
              ],
              [
                'Shared review form',
                'https://forms.southwark.gov.uk/ShowForm.asp?fm_fid=1059'
              ]
            ]
          ]
        ]
      : [],
    'guidance-only',
    publicContact(id)
  );
  c.disputeGuidance = {
    checked: guidanceChecked,
    reviewAfter: guidanceReviewAfter,
    applicability: `${c.name}: select the subject of the dispute; no legal outcome or submitted appeal`,
    feeBoundary:
      id === 'newham'
        ? 'Newham says its bill appeal route does not cover nonpayment court costs. Ask the council to explain the actual court charge and get advice; this is\
 not a tribunal appeal against those costs.'
        : 'Southwark’s earnings-hardship form does not handle liability, discount, court-cost or address disputes. Ask the council about the actual disputed\
 charge.',
    vtsBoundary:
      'The Valuation Tribunal cannot deal with liability orders or payment disputes. A liability appeal and a service or agent-conduct complaint are different\
 routes.',
    tribunalPreparation:
      'Keep the council decision, review request, reply or lack of reply, exact dates and supporting facts before opening the appeal form. VTS says its form\
 cannot save a partial application and times out after thirty minutes of inactivity. No appeal or deadline is confirmed here.',
    routes: {
      ...(id === 'southwark'
        ? {
            earningsHardship: guidanceRoute(
              'Read earnings deductions and hardship instructions',
              'https://www.southwark.gov.uk/council-tax/paying-council-tax/deducting-your-earnings'
            )
          }
        : {}),
      liability: r.challenge,
      discount: guidanceRoute(
        'Read discount and exemption guidance',
        c.discounts
      ),
      address: r.moving,
      courtCosts: guidanceRoute(
        'Ask the council to explain the court charge',
        c.contact
      ),
      tribunal: guidanceRoute(
        'Read VTS liability appeal instructions',
        vtsLiability
      )
    },
    sources: c.guidanceTopics.appeals.sources
  };
  c.recoverySupportGuidance = {
    checked: guidanceChecked,
    reviewAfter: guidanceReviewAfter,
    applicability: `${c.name} repayment/support enquiries, not an accepted arrangement or hold`,
    note: 'Keep request, acknowledgement, decision, actual arrangement and any confirmed hold separate. An offer is your proposal, not an amount Councilo has\
 assessed as affordable.',
    benefitDeductionPrerequisite:
      id === 'southwark'
        ? 'The official deductions request requires an existing liability order naming the applicant. Do not treat this as a CTR claim.'
        : null,
    postalConfirmationNote:
      id === 'southwark'
        ? 'Southwark says it contacts DWP and sends confirmation by post; a request alone is not a confirmed deduction.'
        : null,
    routes: {
      arrangement: guidanceRoute(
        id === 'southwark'
          ? 'Read Step-by-Step and payment support'
          : 'Read payment support options',
        c.help
      ),
      council: r.council,
      advice: r.advice,
      ...(id === 'southwark'
        ? {
            benefitDeductions: guidanceRoute(
              'Read the benefit-deduction request introduction',
              'https://myforms.southwark.gov.uk/COUNCILTAXREQUESTBENEFITDEDUCTIONS/launch'
            )
          }
        : {})
    },
    sources: [
      checkedSource('Council payment support', c.help),
      ...(id === 'southwark'
        ? [
            checkedSource(
              'Benefits deduction request introduction',
              'https://myforms.southwark.gov.uk/COUNCILTAXREQUESTBENEFITDEDUCTIONS/launch'
            )
          ]
        : [])
    ]
  };
  Object.assign(r, {
    agentComplaint: guidanceRoute(
      'Read oneSource complaint and disputed-debt instructions',
      oneSourceFAQ
    ),
    councilComplaint: guidanceRoute(
      'Read the council service complaint route',
      c.issueRoutes.complaint
    ),
    tribunal: c.disputeGuidance.routes.tribunal,
    ECB: guidanceRoute(
      'Read ECB agent-conduct complaint instructions',
      ecbComplaint
    )
  });
  c.moveRecoveryGuidance.applicability = `${c.name} disputed post-move charges; use named-agent routes only if your notice names that organisation`;
  c.moveRecoveryGuidance.reportTracks = {
    liability:
      'Ask the council to review liability and the disputed period; keep its written decision.',
    agentContact:
      'Record contact with the organisation actually named on your notice, separately from council contact.',
    agentConduct:
      'If relevant, complain about conduct separately from disputing the bill. Check the firm’s process and the escalation body’s remit.',
    hold: 'Only record a hold as confirmed when the council or agent actually confirms its scope and end date. A request, acknowledgement or complaint is not a\
 hold.'
  };
}
for (const id of ['newham', 'southwark']) {
  const c = COUNCILS[id],
    routes = c.disputeGuidance.routes;
  routes.liability = {
    ...routes.liability,
    note: 'Ask the council to review who should be billed for the specific period. A corrected address or move report does not by itself decide liability.'
  };
  routes.discount = {
    ...routes.discount,
    note: 'Check the actual discount or exemption decision and its separate review instructions; no eligibility decision is made here.'
  };
  routes.address = {
    ...routes.address,
    note: 'Report or correct the address and moving dates. Preserve the separate dispute about liability and any existing notice.'
  };
  routes.courtCosts = {
    ...routes.courtCosts,
    note: c.disputeGuidance.feeBoundary + ' ' + c.disputeGuidance.vtsBoundary
  };
  routes.tribunal = {
    ...routes.tribunal,
    note:
      c.disputeGuidance.vtsBoundary +
      ' ' +
      c.disputeGuidance.tribunalPreparation
  };
  if (routes.earningsHardship)
    routes.earningsHardship = {
      ...routes.earningsHardship,
      note: 'This is the earnings-deduction hardship route, not a liability, discount, court-cost or address-change appeal. Provide financial evidence only\
 through the council; no suspension or reduction is promised.'
    };
}

// Progress checklists retain resident dates and outcomes; these routes calculate no deadline.
for (const id of ['newham', 'southwark']) {
  const c = COUNCILS[id],
    ctrUrl =
      id === 'newham'
        ? newhamCTR + '/5'
        : southwarkCTR + '/council-tax-reduction-appeals';
  c.householdProgressGuidance = {
    ctr: {
      checked: guidanceChecked,
      reviewAfter: guidanceReviewAfter,
      applicability: `${c.name} CTR reconsideration and appeal preparation; actual decision and review dates required`,
      availability: 'guidance-only',
      url: ctrUrl,
      title: 'CTR council review and appeal progress',
      note: 'Record the original decision, actual council review request, reply or no-reply check separately. Unknown dates stay unknown. A personal check date\
 is not an appeal deadline, and a request is not an extension or recovery hold.',
      checklist: [
        'Keep the decision and revised bill. Confirm unknown dates or references with the council.',
        'Ask the council for an explanation or reconsideration through its CTR route. Keep proof of the request you actually sent.',
        'Record the actual reply, or check that the recorded request remains unanswered. Do not count opening a form as a request.',
        'Check the current council and tribunal instructions before an appeal. Councilo does not calculate the deadline or decide whether an\
 appeal is in time.',
        'Keep paying as directed by the council while the decision is reviewed; seek payment help if needed.'
      ],
      routes: {
        review: guidanceRoute(
          'Read the council CTR review instructions',
          ctrUrl
        ),
        contact: publicContact(id),
        tribunal: guidanceRoute(
          'Read tribunal appeal types and choose CTR',
          'https://valuationtribunal.gov.uk/council-tax-appeals/'
        )
      },
      sources: [checkedSource('Council CTR review instructions', ctrUrl)],
      conflicts: id === 'southwark' ? c.guidanceTopics.appeals.conflicts : []
    },
    maintenance: {
      checked: guidanceChecked,
      reviewAfter: guidanceReviewAfter,
      applicability: `${c.name} discount maintenance and specialist handoffs, not entitlement or evidence assessment`,
      availability: 'guidance-only',
      url: c.discounts,
      title: 'Choose the discount task you actually need',
      note: 'A new application, review letter, cancellation, renewal and missing award are different tasks. Choose what is actually on the bill; eligibility\
 from household answers is not an existing award.',
      checklist: [
        'Keep the review letter or actual award/decision and check the relevant period.',
        'For a change, keep the actual change date distinct from the date you told the council.',
        'Send sensitive supporting evidence through the council’s own process. No health, benefits, income or identity evidence is requested here.',
        'Record the report you actually sent and the council reply separately; an acknowledgement is not a changed bill.',
        'Check the actual revised bill before confirming this follow-up complete.'
      ],
      routes: {
        new: guidanceRoute('Read all discount application routes', c.discounts),
        review: guidanceRoute(
          'Check the review instructions with the council',
          c.contact
        ),
        cancel: guidanceRoute(
          'Check cancellation instructions',
          id === 'southwark'
            ? 'https://www.southwark.gov.uk/council-tax/tell-us-about-change/cancel-your-discount'
            : c.contact
        ),
        renew: guidanceRoute(
          'Ask about renewal of the recorded award',
          c.contact
        ),
        'missing-award': guidanceRoute(
          'Ask about an award missing from the bill',
          c.contact
        )
      },
      specialists: {
        student: guidanceRoute(
          'Check student changes and course evidence',
          id === 'newham'
            ? newhamStudents
            : 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/student-discount'
        ),
        bereavement: guidanceRoute(
          'Read the bereavement or property-exemption route',
          id === 'newham'
            ? 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/5'
            : 'https://www.southwark.gov.uk/council-tax/tell-us-about-change/someone-has-passed-away'
        ),
        'disabled-band': guidanceRoute(
          'Read disabled band reduction instructions',
          id === 'newham'
            ? 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/2'
            : 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/disabled-band-reduction'
        )
      },
      sources: [checkedSource('Council discount directory', c.discounts)],
      conflicts: []
    }
  };
}
Object.assign(COUNCILS.southwark.householdProgressGuidance.maintenance, {
  reviewNote:
    'Southwark’s single-person information review has its own response form. Use it only if your actual review request matches; a review is not a new\
 application.',
  renewalNote:
    'Southwark says foster relief needs annual reapplication with its registration letter; care-leaver relief is described as annual automatic application\
 until age 25 or removal from the bill. Check the actual award before applying again.',
  cancellationNote:
    'Southwark says to cancel within 21 days when eligibility changes. Use your actual change and notice dates; Councilo does not calculate a deadline.',
  specialistNotes: {
    bereavement:
      'A death in an occupied household and a deceased person’s empty property use different reports. Probate, sale, tenancy end and occupation are separate\
 events; ask the council which applies.',
    student:
      'A course ending or an adult joining can change the position. Do not assume the old award continues or has been cancelled; report the change and check\
 the bill.'
  }
});
Object.assign(
  COUNCILS.southwark.householdProgressGuidance.maintenance.specialists,
  {
    single: guidanceRoute(
      'Read the single-person review form introduction',
      'https://myforms.southwark.gov.uk/COUNCILTAXSPDREVIEW/launch'
    ),
    foster: guidanceRoute(
      'Read foster-relief annual renewal instructions',
      'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/foster-carer-relief'
    ),
    'care-leaver': guidanceRoute(
      'Check care-leaver relief and the actual bill',
      'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/care-leaver-exemption'
    )
  }
);
for (const c of Object.values(COUNCILS))
  for (const route of Object.values(
    c.householdProgressGuidance.maintenance.specialists
  ))
    c.householdProgressGuidance.maintenance.sources.push(
      checkedSource(route.label, route.url)
    );
COUNCILS.southwark.refundGuidance.routes = {
  standard: {
    label: 'Read the standard personal-account credit refund form',
    url: 'https://refundrequest.myforms.southwark.gov.uk/REFUNDREQUEST/launch',
    note: 'Check an actual available credit and the form exclusions. A copied credit is not confirmation of entitlement; no bank details are collected here.'
  },
  overpaid: {
    label: 'Read the overpaid-instalment refund form',
    url: 'https://myforms.southwark.gov.uk/COUNCILTAXRECLAIMOVERPAIDINSTALMENTFUND/launch',
    note: 'The council has a separate route for overpaid instalments, including credit already transferred to a new bill when you want to ask about a refund.\
 Confirm allocation first; Councilo does not subtract or move balances.'
  },
  deceased: {
    label: 'Read the deceased taxpayer refund instructions',
    url: 'https://myforms.southwark.gov.uk/COUNCILTAXREQUESTREFUNDDECEASED/launch',
    note: 'Use the estate-specific instructions and authority/evidence requirements directly with the council. The form describes bank or cheque options; do\
 not assume the standard original-payment-method rule applies. No probate or banking evidence is collected here.'
  },
  company: {
    label: 'Ask the council about a company-account refund',
    url: COUNCILS.southwark.contact,
    note: 'The standard form excludes company accounts. A dedicated company refund route was not verified; ask the council which process applies.'
  },
  noUKBank: {
    label: 'Ask the council about a refund without a UK bank account',
    url: COUNCILS.southwark.contact,
    note: 'The standard form excludes this situation. An alternative payment method or dedicated application was not verified; ask the council rather than\
 using the standard form.'
  },
  unknown: {
    label: 'Ask the council which refund route applies',
    url: COUNCILS.southwark.contact,
    note: 'Keep the account, tax year and payment allocation separate. Ask about the correct route before preparing a refund request; no entitlement or\
 available amount is assumed.'
  }
};
for (const route of Object.values(COUNCILS.southwark.refundGuidance.routes))
  Object.assign(route, {
    checked: guidanceChecked,
    reviewAfter: guidanceReviewAfter
  });
for (const c of Object.values(COUNCILS))
  c.householdProgressGuidance.maintenance.routes['household-change'] =
    guidanceRoute(
      'Check household change instructions',
      c.id === 'southwark'
        ? 'https://www.southwark.gov.uk/council-tax/tell-us-about-change/changes-your-household'
        : c.contact
    );
COUNCILS.southwark.householdProgressGuidance.maintenance.householdReporting = {
  checked: guidanceChecked,
  reviewAfter: guidanceReviewAfter,
  earliestDaysBefore: 28,
  applicability:
    'Resident stays at the same address while other adults move in or out; not a personal move, death report or landlord tenant-change report',
  note: 'Southwark asks for notification within 21 days and says it cannot update a household change more than four weeks ahead. This form-readiness check is\
 separate from the moving-home window and does not calculate a legal deadline.',
  url: 'https://www.southwark.gov.uk/council-tax/tell-us-about-change/changes-your-household',
  formUrl: 'https://myforms.southwark.gov.uk/COUNCILTAXCHANGEOFHOUSEHOLD/launch'
};
COUNCILS.southwark.householdProgressGuidance.maintenance.sources.push(
  checkedSource(
    'Southwark household change timing',
    'https://www.southwark.gov.uk/council-tax/tell-us-about-change/changes-your-household'
  ),
  checkedSource(
    'Southwark household change public introduction',
    'https://myforms.southwark.gov.uk/COUNCILTAXCHANGEOFHOUSEHOLD/launch'
  )
);

// Public CTR preparation routes checked 4 December 2026; later form questions remain unverified.
COUNCILS.newham.ctrPreparationGuidance = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  requiresAccountReference: true,
  missingAccountNote:
    'Newham requires a council tax account number for a new CTR claim. Register or follow up the missing reference first; do not guess a number.',
  universalCreditNote:
    'Newham says a Universal Credit claim can be used as a CTR application for a liable resident. Check whether it already has your claim before making\
 another; this is not confirmation of an award.',
  inspectionNote:
    'Public claim instructions checked. The linked NEC portal was inaccessible to the research reader; its later form questions and saved-form behaviour were\
 not verified.',
  routes: {
    guidance: {
      label: 'Read Newham claim instructions',
      url: 'https://www.newham.gov.uk/CTR'
    },
    application: {
      label: 'Open Newham instructions and application link',
      url: 'https://www.newham.gov.uk/CTR'
    },
    missingAccount: {
      label: 'Register or check your Newham account',
      url: 'https://www.newham.gov.uk/council-tax/moving-newham'
    },
    resume: {
      label: 'Read Newham account and claim instructions',
      url: 'https://www.newham.gov.uk/CTR'
    },
    progress: {
      label: 'Contact Newham about an existing claim',
      url: 'https://www.newham.gov.uk/CTR'
    },
    changes: {
      label: 'Read Newham CTR change instructions',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-reduction-ctr-disputes-appeals/3'
    }
  },
  sources: [
    {
      label: 'Newham: making a CTR claim',
      url: 'https://www.newham.gov.uk/CTR'
    }
  ]
};
COUNCILS.southwark.ctrPreparationGuidance = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  savedFormNote:
    "Southwark's form introduction says saved forms are kept for one month. Return through its saved-form or account instructions and check your saved form\
 promptly. Councilo has not recorded when that council form was saved and does not invent an expiry date.",
  universalCreditNote:
    'The Southwark form covers CTR and may ask about help with rent. Follow its directions about Universal Credit or Housing Benefit separately; a UC award\
 does not itself confirm CTR.',
  inspectionNote:
    'Application introduction and document guidance checked read-only. Later JavaScript-dependent form questions were not inspected, and no application answers\
 were supplied.',
  routes: {
    guidance: {
      label: 'Read Southwark CTR instructions',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction/apply-council-tax-reduction'
    },
    application: {
      label: "Open Southwark's application introduction",
      url: 'https://forms.southwark.gov.uk/ShowForm.asp?fm_fid=773'
    },
    resume: {
      label: "Open Southwark's saved-form instructions",
      url: 'https://forms.southwark.gov.uk/ShowForm.asp?fm_fid=773'
    },
    progress: {
      label: 'Read Southwark claim instructions before a progress enquiry',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction/apply-council-tax-reduction'
    },
    changes: {
      label: 'Check Southwark claim and evidence instructions',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction/documents-well-need'
    }
  },
  sources: [
    {
      label: 'Southwark: application instructions',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction/apply-council-tax-reduction'
    },
    {
      label: 'Southwark: public application introduction',
      url: 'https://forms.southwark.gov.uk/ShowForm.asp?fm_fid=773'
    },
    {
      label: 'Southwark: documents requested',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/council-tax-reduction/documents-well-need'
    }
  ]
};

COUNCILS.newham.annualChargeExample = {
  taxYear: '2026/27',
  startsOn: '2026-04-01',
  endsOn: '2027-03-31',
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  bandDPence: 194423,
  source:
    'https://www.newham.gov.uk/council-tax/council-tax-bands-charges-appeals'
};

COUNCILS.southwark.annualChargeExample = {
  taxYear: '2026/27',
  startsOn: '2026-04-01',
  endsOn: '2027-03-31',
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  bandDPence: 196726,
  source: 'https://www.southwark.gov.uk/council-tax/how-much/bands-and-charges'
};

COUNCILS.newham.premiumGuidance = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  emptyYears: 1,
  warningDays: 30,
  historyNote:
    'Ask the seller, landlord or council when this property first became continuously empty and substantially unfurnished. Buying it or starting a tenancy does\
 not itself restart that history. Do not replace the empty-since date with your purchase date.',
  breakNote:
    'Record any occupation or furnishing interruption for the council to assess. A brief visit or moving a few items in is not treated here as resetting the\
 history.',
  definition:
    'A furnished property with no one living there as their sole or main home may be a second home. Owning two properties alone does not decide this; another\
 person may live in one as their main home.',
  exceptionNote:
    'A premium exception concerns the extra charge. The ordinary Council Tax charge may still apply. This checklist does not award an exception or decide\
 liability. Keep evidence with the council; Councilo does not collect it.',
  topics: [
    {
      id: 'sale',
      label: 'Marketed for sale',
      modes: ['empty-unfurnished', 'second-home'],
      note: 'Ask about the marketing conditions, start date and time limit.'
    },
    {
      id: 'let',
      label: 'Marketed for letting',
      modes: ['empty-unfurnished', 'second-home'],
      note: 'Ask about genuine marketing and when any time-limited exception ends.'
    },
    {
      id: 'probate',
      label: 'Recently granted probate',
      modes: ['empty-unfurnished', 'second-home'],
      note: 'Ask which premium exception or separate exemption applies; do not assume their periods are interchangeable.'
    },
    {
      id: 'armed-forces',
      label: 'Job-related armed forces accommodation',
      modes: ['empty-unfurnished', 'second-home'],
      note: 'Ask which residence and accommodation conditions apply.'
    },
    {
      id: 'annexe',
      label: 'Annexe used with the main home',
      modes: ['empty-unfurnished', 'second-home'],
      note: 'Ask whether the annexe qualifies under the relevant rules.'
    },
    {
      id: 'job',
      label: 'Job-related dwelling',
      modes: ['second-home'],
      note: 'Check the employment and residence requirements with the council.'
    },
    {
      id: 'pitch',
      label: 'Caravan pitch or boat mooring',
      modes: ['second-home'],
      note: 'Check the exact occupancy conditions with the council.'
    },
    {
      id: 'seasonal',
      label: 'Planning or seasonal occupation restrictions',
      modes: ['second-home'],
      note: 'Provide the exact planning terms directly to the council; do not assume every holiday restriction qualifies.'
    },
    {
      id: 'repairs',
      label: 'Major repairs or structural alterations',
      modes: ['empty-unfurnished'],
      note: 'Check the scope, evidence and time limit directly with the council.'
    }
  ],
  emptyEffective: '2024-04-01',
  timingSupported: false,
  emptySummary:
    'Current Newham landlord guidance says an extra 100% after one year, 200% after five years and 300% after ten years. Older exemption guidance still states\
 two years. Ask which dated rule applies; Councilo does not calculate a charge or threshold date from conflicting pages.',
  secondSummary:
    'Newham says a 100% second-home premium applies from 1 April 2025: the usual charge plus the same amount again, before any applicable exception, discount\
 or exemption.',
  conflicts: [
    'Newham’s current landlord chapter uses one year from April 2024, while its older exemption chapter still says two years. No automatic premium timing is\
 offered here.',
    'Planning/seasonal exception descriptions are simplified differently across sources. Check the exact planning condition with the council.'
  ],
  routes: {
    empty: {
      label: 'Newham empty-property guidance',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-landlords-agents/4'
    },
    second: {
      label: 'Newham second-home guidance',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-landlords-agents/5'
    },
    exceptions: {
      label: 'Newham premium exceptions',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-landlords-agents/6'
    },
    apply: {
      label: 'Ask Newham about a premium exception',
      url: 'https://newham-self.achieveservice.com/service/CTax_Contact_Us'
    },
    national: {
      label: 'National premium guidance',
      url: 'https://www.gov.uk/government/publications/long-term-empty-homes-and-second-homes-council-tax-premiums-and-exceptions/guidance-on-the-implementatio\
n-of-the-council-tax-premiums-on-long-term-empty-homes-and-second-homes'
    },
    older: {
      label: 'Older Newham exemption wording',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/5'
    }
  },
  timingConflict: true,
  sources: [
    {
      label: 'Newham empty-property guidance',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-landlords-agents/4',
      checked: '2026-12-04'
    },
    {
      label: 'Newham second-home guidance',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-landlords-agents/5',
      checked: '2026-12-04'
    },
    {
      label: 'Newham premium exceptions',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-landlords-agents/6',
      checked: '2026-12-04'
    },
    {
      label: 'Ask Newham about a premium exception',
      url: 'https://newham-self.achieveservice.com/service/CTax_Contact_Us',
      checked: '2026-12-04'
    },
    {
      label: 'National premium guidance',
      url: 'https://www.gov.uk/government/publications/long-term-empty-homes-and-second-homes-council-tax-premiums-and-exceptions/guidance-on-the-implementatio\
n-of-the-council-tax-premiums-on-long-term-empty-homes-and-second-homes',
      checked: '2026-12-04'
    },
    {
      label: 'Older Newham exemption wording',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/5',
      checked: '2026-12-04'
    }
  ]
};

COUNCILS.southwark.premiumGuidance = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  emptyYears: 1,
  warningDays: 30,
  historyNote:
    'Ask the seller, landlord or council when this property first became continuously empty and substantially unfurnished. Buying it or starting a tenancy does\
 not itself restart that history. Do not replace the empty-since date with your purchase date.',
  breakNote:
    'Record any occupation or furnishing interruption for the council to assess. A brief visit or moving a few items in is not treated here as resetting the\
 history.',
  definition:
    'A furnished property with no one living there as their sole or main home may be a second home. Owning two properties alone does not decide this; another\
 person may live in one as their main home.',
  exceptionNote:
    'A premium exception concerns the extra charge. The ordinary Council Tax charge may still apply. This checklist does not award an exception or decide\
 liability. Keep evidence with the council; Councilo does not collect it.',
  topics: [
    {
      id: 'sale',
      label: 'Marketed for sale',
      modes: ['empty-unfurnished', 'second-home'],
      note: 'Ask about the marketing conditions, start date and time limit.'
    },
    {
      id: 'let',
      label: 'Marketed for letting',
      modes: ['empty-unfurnished', 'second-home'],
      note: 'Ask about genuine marketing and when any time-limited exception ends.'
    },
    {
      id: 'probate',
      label: 'Recently granted probate',
      modes: ['empty-unfurnished', 'second-home'],
      note: 'Ask which premium exception or separate exemption applies; do not assume their periods are interchangeable.'
    },
    {
      id: 'armed-forces',
      label: 'Job-related armed forces accommodation',
      modes: ['empty-unfurnished', 'second-home'],
      note: 'Ask which residence and accommodation conditions apply.'
    },
    {
      id: 'annexe',
      label: 'Annexe used with the main home',
      modes: ['empty-unfurnished', 'second-home'],
      note: 'Ask whether the annexe qualifies under the relevant rules.'
    },
    {
      id: 'job',
      label: 'Job-related dwelling',
      modes: ['second-home'],
      note: 'Check the employment and residence requirements with the council.'
    },
    {
      id: 'pitch',
      label: 'Caravan pitch or boat mooring',
      modes: ['second-home'],
      note: 'Check the exact occupancy conditions with the council.'
    },
    {
      id: 'seasonal',
      label: 'Planning or seasonal occupation restrictions',
      modes: ['second-home'],
      note: 'Provide the exact planning terms directly to the council; do not assume every holiday restriction qualifies.'
    },
    {
      id: 'repairs',
      label: 'Major repairs or structural alterations',
      modes: ['empty-unfurnished'],
      note: 'Check the scope, evidence and time limit directly with the council.'
    },
    {
      id: 'uninhabitable',
      label: 'Uninhabitable property — ask about conflicting guidance',
      modes: ['second-home'],
      note: 'Southwark and national descriptions differ. Request clarification; no exception is inferred.'
    }
  ],
  emptyEffective: '2025-04-01',
  timingSupported: true,
  emptySummary:
    'Southwark’s current empty-property page says the extra charge starts after one year from 1 April 2025, with higher levels after five and ten years.\
 Councilo does not calculate the amount owed.',
  secondSummary:
    'Southwark says a 100% second-home premium applies from 1 April 2025. This doubles the standard charge before any applicable exception, discount or\
 exemption.',
  conflicts: [
    'Southwark lists an uninhabitable-property exception on its second-home page; national guidance restricts the major-repairs exception to long-term empty\
 homes. Ask Southwark which provision applies rather than assuming an exception.'
  ],
  routes: {
    empty: {
      label: 'Southwark empty-property guidance',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/empty-property-exemption'
    },
    second: {
      label: 'Southwark second-home premium and exceptions',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/second-home-council-tax-premium'
    },
    exceptions: {
      label: 'Southwark premium exception details',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/second-home-council-tax-premium'
    },
    apply: {
      label: 'Apply directly to Southwark for a second-home premium exception',
      url: 'https://forms.southwark.gov.uk/ShowForm.asp?fm_fid=2341&nc=2HRR'
    },
    discount: {
      label: 'Separate job-related second-home discount',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/second-home-discount'
    },
    national: {
      label: 'National premium guidance',
      url: 'https://www.gov.uk/government/publications/long-term-empty-homes-and-second-homes-council-tax-premiums-and-exceptions/guidance-on-the-implementatio\
n-of-the-council-tax-premiums-on-long-term-empty-homes-and-second-homes'
    }
  },
  timingConflict: false,
  sources: [
    {
      label: 'Southwark empty-property guidance',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/empty-property-exemption',
      checked: '2026-12-04'
    },
    {
      label: 'Southwark second-home premium and exceptions',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/second-home-council-tax-premium',
      checked: '2026-12-04'
    },
    {
      label: 'Southwark premium exception details',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/second-home-council-tax-premium',
      checked: '2026-12-04'
    },
    {
      label: 'Apply directly to Southwark for a second-home premium exception',
      url: 'https://forms.southwark.gov.uk/ShowForm.asp?fm_fid=2341&nc=2HRR',
      checked: '2026-12-04'
    },
    {
      label: 'Separate job-related second-home discount',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/second-home-discount',
      checked: '2026-12-04'
    },
    {
      label: 'National premium guidance',
      url: 'https://www.gov.uk/government/publications/long-term-empty-homes-and-second-homes-council-tax-premiums-and-exceptions/guidance-on-the-implementatio\
n-of-the-council-tax-premiums-on-long-term-empty-homes-and-second-homes',
      checked: '2026-12-04'
    }
  ]
};

COUNCILS.newham.paymentDateGuidance = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  options: [1, 8, 15, 22, 28],
  note: 'These dates appear in Newham’s 2026/27 billing booklet. Ask the council to confirm a change to an existing Direct Debit and its effective date.',
  route: {
    label: 'Check official payment options',
    url: 'https://www.newham.gov.uk/paycounciltax'
  },
  sources: [
    {
      label: 'Newham billing booklet 2026/27, page5',
      url: 'https://www.newham.gov.uk/downloads/file/10583/billing-booklet-2026-27'
    }
  ]
};

COUNCILS.southwark.paymentDateGuidance = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  options: [1, 8, 15, 20, 25],
  note: 'These dates appear on Southwark’s published Direct Debit form. Check current availability with the council before changing an existing arrangement.\
 Its separate 12-month non-Direct-Debit form is not the Direct Debit change route.',
  route: {
    label: 'Check official payment options',
    url: 'https://www.southwark.gov.uk/council-tax/paying-council-tax/choose-how-pay'
  },
  sources: [
    {
      label: 'Southwark published Direct Debit form',
      url: 'https://www.southwark.gov.uk/sites/default/files/2024-11/Council_Tax_Direct_Debit_form.pdf'
    }
  ]
};

for (const id of ['newham', 'southwark'])
  COUNCILS[id].premiumGuidance.occupiedNote =
    'Owning more than one property does not by itself make this a second home. Confirm the actual main-home occupation and tell the council about changes.';

// Public evidence requirements checked 4 December 2026; Councilo stores labels/status only.
COUNCILS.newham.evidenceChecklistGuidance = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  studentNote:
    'For private rented accommodation, Newham asks for its student form and a valid student certificate. Track a separate request with the place of study for\
 each student; halls have a different route. A certificate alone does not decide the whole household bill.',
  reviewNote:
    'Copy the item labels and exact deadline from the actual discount-review request. Newham links its Council Tax contact form for evidence; use any more\
 specific instructions on your notice.',
  certificateChecklist:
    'Ask the place of study for its Council Tax student certificate; check the council’s current requirements before sending. Do not upload the certificate to\
 this checklist.',
  routes: {
    students: {
      label: 'Newham student guidance',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/6'
    },
    evidence: {
      label: 'Newham Council Tax contact / evidence route',
      url: 'https://newham-self.achieveservice.com/service/CTax_Contact_Us'
    },
    fallback: {
      label: 'Newham Council Tax official hub',
      url: 'https://www.newham.gov.uk/council-tax'
    }
  },
  sources: [
    {
      label: 'Newham students and Council Tax',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/6'
    },
    {
      label: 'Newham Council Tax hub evidence link',
      url: 'https://www.newham.gov.uk/council-tax'
    }
  ],
  routeLimit:
    'Public contact-form introduction requires JavaScript; no form was filled or submitted.'
};
COUNCILS.southwark.evidenceChecklistGuidance = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  studentNote:
    'Southwark requires proof of study. Ask the place of study for a separate certificate for each student. Its guidance also lists a school or college letter\
 or learning agreement for further education. Preparing or sending proof does not confirm an award.',
  reviewNote:
    'Use the exact evidence labels, return route and deadline on the council’s actual request. No standard response deadline has been assumed. Ask Council Tax\
 if the notice is unclear.',
  certificateChecklist:
    'Southwark lists the student’s name, course name, start and end dates, and study hours or full/part-time study on proof of study. Check these on the\
 original outside Councilo; do not enter them in this anonymous checklist.',
  routes: {
    students: {
      label: 'Southwark student evidence requirements',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/student-discount'
    },
    application: {
      label: 'Southwark student application — complete yourself',
      url: 'https://ctdint.myforms.southwark.gov.uk/IntegratedCouncilTaxDiscountsAndExemptions/launch'
    },
    contact: {
      label: 'Contact Southwark Council Tax',
      url: COUNCILS.southwark.contact
    }
  },
  sources: [
    {
      label: 'Southwark student discount guidance',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/student-discount'
    },
    {
      label: 'Southwark public student application introduction',
      url: 'https://ctdint.myforms.southwark.gov.uk/IntegratedCouncilTaxDiscountsAndExemptions/launch'
    }
  ]
};

// Public specialist routes reviewed 5 December 2026; evidence stays with the council.
for (const id of ['newham', 'southwark']) {
  COUNCILS[id].evidenceChecklistGuidance.specialist = {
    checked: '2026-12-05',
    reviewAfter: '2027-01-05',
    title: 'Severe mental impairment: discount or disregard checklist',
    note:
      'The council calls this severe mental impairment (SMI). National guidance requires medical certification and evidence of eligibility for specified\
 benefits. A diagnosis alone does not establish entitlement. Ask the council which requirements apply; Councilo does not assess eligibility.',
    checklist: [
      'Ask the council for its current application and certification instructions.',
      'Ask the appropriate medical professional about the certificate or form section the council requires. Keep it outside Councilo.',
      'Check which benefit-entitlement confirmation the council needs. Provide it directly through the council’s official route, not here.',
      'Keep your own submission receipt, then check the council’s written decision and any revised bill.'
    ],
    paymentNote:
      'Preparing this checklist does not change your bill or pause recovery. Use the council’s payment-support route if paying is difficult.',
    routes: {
      national: {
        label: 'GOV.UK: Council Tax and severe mental impairment',
        url: 'https://www.gov.uk/council-tax/discounts-for-disabled-people'
      }
    }
  };
}
Object.assign(COUNCILS.newham.evidenceChecklistGuidance.specialist, {
  note: COUNCILS.newham.evidenceChecklistGuidance.specialist.note +
    ' Newham lists this disregard and asks residents to call 020 8430 2000. Ask for the current application route; no specific Newham online application was\
 verified.',
  routes: {
    ...COUNCILS.newham.evidenceChecklistGuidance.specialist.routes,
    council: {
      label: 'Newham: people not counted for Council Tax',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/3'
    },
    support: {label: 'Newham help with paying', url: COUNCILS.newham.help}
  }
});
Object.assign(COUNCILS.southwark.evidenceChecklistGuidance.specialist, {
  paymentNote:
    'Southwark’s application introduction says to continue paying as billed while the request is considered. Preparing this checklist does not pause recovery;\
 ask about payment support if needed.',
  routes: {
    ...COUNCILS.southwark.evidenceChecklistGuidance.specialist.routes,
    council: {
      label: 'Southwark disregard discount guidance',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/disregard-discount'
    },
    apply: {
      label: 'Open Southwark’s application — complete it yourself',
      url: 'https://myforms.southwark.gov.uk/COUNCILTAX-APPLYFORADISREGARDDISCOUNT/launch'
    },
    support: {label: 'Southwark help with paying', url: COUNCILS.southwark.help}
  }
});

// J verified these official published totals, including the GLA element, on 4 December 2026.
COUNCILS.newham.annualCharges = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  bandLookup: {
    label: 'Check the property band on GOV.UK',
    url: 'https://www.gov.uk/council-tax-bands'
  },
  years: {
    '2026/27': {
      from: '2026-04-01',
      to: '2027-03-31',
      bands: {
        A: 129615,
        B: 151218,
        C: 172820,
        D: 194423,
        E: 237628,
        F: 280833,
        G: 324038,
        H: 388846
      },
      source: {
        label: 'Newham 2026/27 Council Tax bands and charges',
        url: 'https://www.newham.gov.uk/council-tax/council-tax-bands-charges-appeals'
      }
    }
  }
};
COUNCILS.southwark.annualCharges = {
  checked: '2026-12-04',
  reviewAfter: '2027-01-04',
  bandLookup: {
    label: 'Check the property band on GOV.UK',
    url: 'https://www.gov.uk/council-tax-bands'
  },
  years: {
    '2026/27': {
      from: '2026-04-01',
      to: '2027-03-31',
      bands: {
        A: 131151,
        B: 153009,
        C: 174868,
        D: 196726,
        E: 240443,
        F: 284159,
        G: 327877,
        H: 393452
      },
      source: {
        label: 'Southwark 2026/27 Council Tax bands and charges',
        url: 'https://www.southwark.gov.uk/council-tax/how-much/bands-and-charges'
      }
    }
  }
};
COUNCILS.newham.billingAccess.pin = {
  ...COUNCILS.newham.billingAccess.pin,
  requestUrl:
    'https://newham-dash.achieveservice.com/service/Request_Council_Tax_PIN',
  requestLabel: 'Try Newham’s published PIN request link',
  availability: 'published-link-unverified-form',
  note:
    COUNCILS.newham.billingAccess.pin.note +
    ' The published direct link redirected to the council sign-in page during the public read-only check. If it does not open the request, use the e-billing\
 guidance or contact Council Tax; the request form itself has not been verified.'
};

// Reuse previously checked wording; displaying it in another journey is not a new legal rule.
for (const c of Object.values(COUNCILS)) {
  const general = c.moveRecoveryGuidance,
    ctr = c.householdProgressGuidance.ctr;
  c.paymentReviewGuidance = {
    general: {
      checked: general.checked,
      reviewAfter: general.reviewAfter,
      availability: 'guidance-only',
      applicability:
        'Disputed council bills; not a banding-specific payment rule',
      note: general.paymentNote,
      scopeNote:
        'This is disputed-bill guidance. For banding or another decision, check the payment instructions for that specific process.',
      source: general.routes.challenge,
      conflicts: []
    },
    ctr: {
      checked: ctr.checked,
      reviewAfter: ctr.reviewAfter,
      availability: ctr.availability,
      applicability: ctr.applicability,
      note: 'Keep paying as directed by the council while the decision is reviewed; seek payment help if needed.',
      scopeNote:
        'This guidance concerns Council Tax Reduction review or appeal. It does not establish the instructions for another type of decision.',
      source: ctr.routes.review,
      conflicts: ctr.conflicts
    },
    holdNote: general.reportTracks.hold,
    contact: general.routes.council,
    support: c.recoverySupportGuidance.routes.arrangement,
    advice: general.routes.advice
  };
}

// P67: exact primary-source config supplied and reviewed by the council-research owner, 5 December 2026.
COUNCILS.newham.propertyDiscountGuidance = {
  checked: '2026-12-05',
  reviewAfter: '2027-01-05',
  title: 'Check a property adaptation reduction',
  note: 'The Disabled Band Reduction Scheme concerns extra space or facilities needed by a disabled person whose main home this is. That person can be an adult\
 or child. Answer about the property only; the council checks the full requirements.',
  results: {
    check:
      'One of these property features may be relevant. Ask the council to assess the Disabled Band Reduction Scheme; this is not a decision that you qualify.',
    uncertain:
      'You do not need to guess. Read the council instructions or ask it whether the property features meet its requirements.',
    none: 'You have not selected a listed property feature. This short check cannot rule out a reduction; you can still ask the council about your\
 circumstances.'
  },
  questions: {
    extraRoom:
      'Is a room set aside for specific equipment needed by a disabled person who lives here?',
    extraFacility:
      'Is there an extra bathroom or kitchen needed by a disabled person who lives here?',
    wheelchairSpace:
      'Does a disabled person who lives here need to use a wheelchair indoors?'
  },
  paymentNote:
    'This check does not change your bill or pause a payment deadline. Newham directs residents to call 020 8430 2000 and request a disabled band reduction\
 claim form.',
  routes: [
    {
      label: 'Newham requirements and claim-form telephone number',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/2'
    }
  ],
  sources: [
    {
      label: 'Newham disabled band reduction requirements',
      url: 'https://www.newham.gov.uk/council-tax/council-tax-discounts-reductions-exemptions/2'
    },
    {
      label: 'GOV.UK Disabled Band Reduction Scheme',
      url: 'https://www.gov.uk/council-tax/discounts-for-disabled-people'
    }
  ]
};
COUNCILS.southwark.propertyDiscountGuidance = {
  checked: '2026-12-05',
  reviewAfter: '2027-01-05',
  title: 'Check a property adaptation reduction',
  note: 'The Disabled Band Reduction Scheme concerns extra space or facilities needed by a disabled person whose main home this is. That person can be an adult\
 or child. Answer about the property only; the council checks the full requirements.',
  results: {
    check:
      'One of these property features may be relevant. Ask the council to assess the Disabled Band Reduction Scheme; this is not a decision that you qualify.',
    uncertain:
      'You do not need to guess. Read the council instructions or ask it whether the property features meet its requirements.',
    none: 'You have not selected a listed property feature. This short check cannot rule out a reduction; you can still ask the council about your\
 circumstances.'
  },
  questions: {
    extraRoom:
      'Is there an extra room, other than a bathroom or kitchen, needed by a disabled person who lives here?',
    extraFacility:
      'Is there an extra bathroom or kitchen needed by a disabled person who lives here?',
    wheelchairSpace:
      'Is extra space inside the property needed for a disabled resident to use a wheelchair?'
  },
  paymentNote:
    'Southwark says you must continue paying Council Tax while it processes an application. This check does not change your bill or pause a deadline.',
  routes: [
    {
      label: 'Southwark requirements',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/disabled-band-reduction'
    },
    {
      label: 'Open Southwark’s disabled band reduction form',
      url: 'https://myforms.southwark.gov.uk/COUNCILTAX-APPLYFORADISABLEDBANDREDUCTION/launch'
    }
  ],
  sources: [
    {
      label: 'Southwark Disabled Band Reduction',
      url: 'https://www.southwark.gov.uk/council-tax/get-money-your-council-tax-bill/disabled-band-reduction'
    },
    {
      label: 'GOV.UK Disabled Band Reduction Scheme',
      url: 'https://www.gov.uk/council-tax/discounts-for-disabled-people'
    }
  ]
};

// Service-complaint timing is separate from council tax appeal and recovery deadlines.
for (const id of ['newham', 'southwark']) {
  COUNCILS[id].ombudsmanTiming = {
    checked: '2026-12-05',
    reviewAfter: '2027-03-05',
    availability: 'guidance-only',
    applicability: 'LGSCO council service complaints; not statutory appeals or payment disputes',
    months: 12,
    source: {label: 'Official Ombudsman complaint guidance', url: 'https://www.lgo.org.uk/how-to-complain'},
    discretionSource: 'https://www.lgo.org.uk/information-centre/staff-guidance/guidance-on-jurisdiction?chapter=6',
    note: 'The Ombudsman normally expects complaints within 12 months of first knowing about the problem. Late cases may be considered. ' +
      'Usually complete the council complaint stages first; ask the Ombudsman about unreasonable delays. ' +
      'Do not wait for a final reply if time is running short. A complaint does not pause recovery or replace an appeal.'
  };
}

COUNCILS.newham.bereavementGuidance = {
  "checked": "2026-12-05",
  "availability": "guidance-only",
  "reviewAfter": "2027-01-05",
  "applicability": "Optional council-tax recovery/contact request; not a death report, liability decision, exemption or confirmed hold",
  "note": "Newham provides Tell Us Once reporting guidance and asks residents having difficulty paying to contact " +
    "its Council Tax team. This preparation only asks for contact or recovery support; it does not report a " +
    "death or change the bill.",
  "routes": [
    {
      "label": "Newham bereavement reporting guidance",
      "url": "https://www.newham.gov.uk/births-deaths-marriages/newham-register-office/2"
    },
    {
      "label": "Newham Council Tax contact and payment support",
      "url": "https://www.newham.gov.uk/council-tax/help-paying-council-tax"
    }
  ],
  "sources": [
    {
      "label": "Newham bereavement reporting guidance",
      "url": "https://www.newham.gov.uk/births-deaths-marriages/newham-register-office/2"
    },
    {
      "label": "Newham Council Tax contact and payment support",
      "url": "https://www.newham.gov.uk/council-tax/help-paying-council-tax"
    }
  ]
};
COUNCILS.southwark.bereavementGuidance = {
  "checked": "2026-12-05",
  "availability": "guidance-only",
  "reviewAfter": "2027-01-05",
  "applicability": "Optional council-tax recovery/contact request; not a death report, liability decision, exemption or confirmed hold",
  "note": "Southwark has different official reporting routes for a death in your household and a death with an empty " +
    "property. Use its guidance to choose the relevant route. This contact request does not make that report " +
    "or confirm liability, exemption or a recovery hold.",
  "routes": [
    {
      "label": "Southwark: someone has passed away",
      "url": "https://www.southwark.gov.uk/council-tax/tell-us-about-change/someone-has-passed-away"
    },
    {
      "label": "Southwark Council Tax contact and payment support",
      "url": "https://www.southwark.gov.uk/council-tax/paying-council-tax/if-youre-struggling-pay-your-council-tax-bill"
    }
  ],
  "sources": [
    {
      "label": "Southwark: someone has passed away",
      "url": "https://www.southwark.gov.uk/council-tax/tell-us-about-change/someone-has-passed-away"
    },
    {
      "label": "Southwark Council Tax contact and payment support",
      "url": "https://www.southwark.gov.uk/council-tax/paying-council-tax/if-youre-struggling-pay-your-council-tax-bill"
    }
  ]
};

for (const council of Object.values(COUNCILS)) {
  council.hardshipRequestGuidance = HARDSHIP_REQUEST_GUIDANCE[council.id];
  council.disputeRouteGuidance = buildDisputeRouteGuidance(council);
}

for (const council of Object.values(COUNCILS)) {
  council.careLeaverGuidance = CARE_LEAVER_GUIDANCE[council.id];
  council.annexeDiscountGuidance = ANNEXE_DISCOUNT_GUIDANCE[council.id];
}
