const source = (label, url) => ({
  label,
  url,
  checked: '2026-12-06',
  reviewAfter: '2027-01-06',
  applicability:
    'England council tax route guidance; check the actual decision and appeal rights',
  availability: 'guidance-only'
});

export function buildDisputeRouteGuidance(council) {
  if (!['newham', 'southwark'].includes(council?.id)) return null;
  return {
    councilId: council.id,
    bill: source(
      'Read the council bill review instructions',
      council.disputeGuidance.routes.liability.url
    ),
    ctr: source(
      'Read the council CTR review instructions',
      council.id === 'newham'
        ? 'https://www.newham.gov.uk/council-tax/council-tax-reduction-ctr-disputes-appeals/5'
        : council.issueRoutes.challenge
    ),
    complaint: {
      ...source(
        'Read the council service complaint stages',
        council.guidanceTopics.complaints.url
      ),
      checked: council.guidanceTopics.complaints.checked,
      reviewAfter: council.guidanceTopics.complaints.reviewAfter
    },
    contact: {
      ...source('Contact the council about the account', council.contact),
      checked: council.issueRoutes.checked,
      reviewAfter: council.disputeGuidance.reviewAfter
    },
    liabilityTribunal: source(
      'Check the Valuation Tribunal liability appeal instructions',
      council.disputeGuidance.routes.tribunal.url
    ),
    ctrTribunal: source(
      'Check the Valuation Tribunal CTR appeal instructions',
      'https://valuationtribunal.gov.uk/council-tax-appeals/council-tax-reduction-appeal/'
    ),
    band: source(
      'Read the Valuation Office band challenge instructions',
      'https://www.gov.uk/challenge-council-tax-band'
    ),
    bandTribunal: source(
      'Check the Valuation Tribunal banding appeal instructions',
      'https://valuationtribunal.gov.uk/council-tax-appeals/council-tax-banding-appeal/'
    ),
    ombudsman: source(
      'Read the Ombudsman council tax complaint guidance',
      'https://www.lgo.org.uk/make-a-complaint/fact-sheets/benefits-and-tax/council-tax'
    ),
    reviewStages: [
      ['not-requested', 'I have not asked the council to review this decision'],
      [
        'awaiting',
        'I asked for a review and am waiting; the time passed is under two months or uncertain'
      ],
      [
        'no-reply-two-months',
        'I asked for a review at least two months ago and have no reply'
      ],
      [
        'review-rejected',
        'The council replied to my review request and I still disagree'
      ],
      ['unknown', 'I do not know whether a review has happened']
    ],
    delayedComplaintStage: [
      'delayed',
      'My complaint is over 16 weeks old without a final reply, and I have chased it'
    ],
    delayedComplaintStep:
      'Keep the complaint date, chase and any replies. The Ombudsman may enquire about progress where a complaint is over 16 weeks old without a final\
 reply after you have chased the council. Ask about the delay; this does not confirm that the underlying complaint will be investigated.',
    courtNote: council.disputeGuidance.feeBoundary,
    complaintNotes: council.guidanceTopics.complaints.conflicts.map(
      (item) => item.summary
    )
  };
}
