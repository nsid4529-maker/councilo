import {COUNCILS} from './councils.js';

// Public pages checked 6 December 2026; manual handoff only, no submitted form verified.
export const LETTER_DELIVERY_REVIEW = {checked: '2026-12-06', reviewAfter: '2027-01-06'};
export function councilLetterDelivery(councilId, topic) {
  const council = COUNCILS[councilId];
  if (topic === 'move-out') return {
    label: `Open ${council.name}’s moving report instructions`,
    url: council.moveRecoveryGuidance.routes.moving.url,
    instructions: 'Use the council’s moving form to report the move, using this letter as your notes. ' +
      'The form also asks for tenancy or ownership details and your new address; provide these directly to the council. Keep its confirmation.'
  };
  if (councilId === 'southwark' && ['wrong-start', 'recovery', 'discount-removal'].includes(topic)) return {
    label: 'Open Southwark’s bill review instructions',
    url: council.issueRoutes.challenge,
    instructions: 'Follow “ask us to check it” to the challenge form and use your letter to explain the disputed dates or decision. ' +
      'Council Tax Reduction has a separate review route on that page. Keep the confirmation and continue following your current bill and notices.'
  };
  if (topic === 'hardship') return {
    label: `Open ${council.name}’s Council Tax help and contact details`,
    url: council.help,
    instructions: 'Use the official contact route to ask how to send this discretionary reduction enquiry to the Council Tax team. ' +
      'Confirm the application process and send any financial evidence directly to the council. This letter is not a complete application.'
  };
  return {
    label: `Open ${council.name}’s Council Tax contact form`,
    url: council.contact,
    instructions: 'Review the letter, then use it to complete the council’s enquiry form yourself. ' +
      (topic === 'discounts' ? 'For a discount or reduction application, follow the council’s separate application instructions. ' : '') +
      'Keep a copy and the submission confirmation. Opening the form or downloading this letter does not send anything.'
  };
}
