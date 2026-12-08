import {guidanceStatus} from './guidance-status.js';
export {propertyDiscountLinks as careLeaverLinks} from './property-discount.js';
export const CARE_LEAVER_FIELDS = ['ageBand', 'careLeaver'];
const fallback = {
  kind: 'source-due',
  message: 'Current care-leaver guidance is unavailable or needs review. Ask your council about the current requirements using its official contact route.'
};
export function careLeaverResult(answers, council, date) {
  const guidance = council?.careLeaverGuidance;
  if (!['newham', 'southwark'].includes(council?.id) || guidance?.councilId !== council.id) return fallback;
  const status = guidanceStatus(guidance, {asOf: date});
  if (!status.current || status.availability !== 'guidance-only' ||
    !Array.isArray(guidance.ageBands) || !guidance.ageBands.length ||
    !guidance.ageBands.every(band => Array.isArray(band) && band.length === 2 && band.every(value => typeof value === 'string')) ||
    !Array.isArray(guidance.checkAgeBands) || !guidance.checkAgeBands.length ||
    !guidance.checkAgeBands.every(value => value !== 'unknown' && guidance.ageBands.some(band => band[0] === value))) return fallback;
  if (!answers || Array.isArray(answers) || Object.keys(answers).length !== CARE_LEAVER_FIELDS.length ||
    !CARE_LEAVER_FIELDS.every(key => Object.hasOwn(answers, key)) ||
    !guidance.ageBands.some(band => band[0] === answers.ageBand) || !['yes', 'no', 'unknown'].includes(answers.careLeaver))
    throw new Error('Choose an age group and Yes, No or Not sure; either question can be skipped.');
  const kind = answers.ageBand === 'unknown' || answers.careLeaver === 'unknown' ? 'uncertain' :
    answers.careLeaver === 'yes' && guidance.checkAgeBands.includes(answers.ageBand) ? 'check' : 'other';
  const message = guidance.results?.[kind];
  return typeof message === 'string' && message.trim() ? {kind, message} : fallback;
}
