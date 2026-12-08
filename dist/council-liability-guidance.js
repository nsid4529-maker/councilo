import {COUNCILS} from './councils.js';
import {guidanceStatus} from './guidance-status.js';

const review = {
  checked: '2026-12-06',
  reviewAfter: '2027-01-06',
  availability: 'guidance-only',
  applicability:
    'Newham and Southwark joint Council Tax liability; no individual liability decision',
};
export function jointLiabilityGuidance(councilId, {asOf} = {}) {
  if (!['newham', 'southwark'].includes(councilId)) return null;
  const council = COUNCILS[councilId],
    sources = council.householdGuidance.sources,
    current = guidanceStatus(review, {asOf}).current,
    routes = [
      {
        label: 'Council guidance: who should pay',
        url: sources?.liability?.url,
      },
      {
        label: 'Council guidance: students and Council Tax',
        url: sources?.student?.url,
      },
      {
        label:
          'Joint liability and exceptions: Local Government Finance Act, section 6',
        url: 'https://www.legislation.gov.uk/ukpga/1992/14/section/6',
      },
    ].filter((route) => {
      try {
        const url = new URL(route.url);
        return (
          url.protocol === 'https:' &&
          !url.username &&
          !url.password &&
          !url.port &&
          [`www.${councilId}.gov.uk`, 'www.legislation.gov.uk'].includes(
            url.hostname,
          )
        );
      } catch {
        return false;
      }
    });
  return {
    current,
    checked: review.checked,
    reviewAfter: review.reviewAfter,
    routes,
    explanation: current
      ? 'If you are jointly and severally liable, the council can ask any one liable person for the whole unpaid Council Tax bill, not just their\
 private share. Agreeing with flatmates to pay half does not by itself limit what the council can collect from you. Councilo does not decide\
 whether you are liable.'
      : 'This liability guidance needs a fresh source review. Ask the council to confirm who is liable for your property and period before\
 relying on a private split.',
    exceptions: current
      ? 'Do not assume every sharer is jointly liable. Tenancy arrangements, HMO rules and accepted student status can change who must pay. A\
 room-only agreement or HMO may mean the owner is liable. Student rules may exclude a student from joint liability or support a discount or\
 exemption. The council must check the circumstances.'
      : 'Check the current tenancy, HMO and student rules through the official routes below; no liability or exemption is confirmed here.',
    nextStep:
      'If you are asked for the whole bill, ask the council to explain who it holds liable, for which dates and why. Have your bill and tenancy\
 agreement ready; provide any requested student evidence directly to the council. If you disagree, ask about the liability review or appeal route\
 and its dates. This ledger does not change the council bill, payment instructions or notice dates.',
  };
}
