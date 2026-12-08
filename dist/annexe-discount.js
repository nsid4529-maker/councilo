// Temporary routing answers, never an eligibility or award calculation.
export const ANNEXE_DISCOUNT_FIELDS = Object.freeze(['separateBand', 'mainHomeUse', 'relativeUse']);

export function annexeGuidanceCurrent(guidance, date, councilId) {
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  return ['newham', 'southwark'].includes(councilId) && guidance?.councilId === councilId &&
    validDate(date) && validDate(guidance.checked) && validDate(guidance.reviewAfter) &&
    guidance.checked <= date && date < guidance.reviewAfter &&
    ANNEXE_DISCOUNT_FIELDS.every(key => typeof guidance.questions?.[key] === 'string' && guidance.questions[key].trim()) &&
    ['check', 'uncertain', 'none'].every(key => typeof guidance.results?.[key] === 'string' && guidance.results[key].trim()) &&
    Array.isArray(guidance.checkWhen) && guidance.checkWhen.length > 0 && guidance.checkWhen.every(rule =>
      rule && !Array.isArray(rule) && Object.keys(rule).length > 0 && Object.entries(rule).every(([key, value]) =>
        ANNEXE_DISCOUNT_FIELDS.includes(key) && ['yes', 'no'].includes(value)));
}

export function annexeDiscountResult(answers, guidance, date, councilId) {
  if (!answers || Array.isArray(answers) || Object.keys(answers).length !== ANNEXE_DISCOUNT_FIELDS.length ||
    !ANNEXE_DISCOUNT_FIELDS.every(key => Object.hasOwn(answers, key) && ['yes', 'no', 'unknown'].includes(answers[key])))
    throw new Error('Choose Yes, No or Not sure for each annexe question.');
  if (!annexeGuidanceCurrent(guidance, date, councilId)) return {
    kind: 'source-due',
    message: 'The guidance is unavailable or due for review. Check current annexe requirements with your council using the official links.'
  };
  const kind = ANNEXE_DISCOUNT_FIELDS.some(key => answers[key] === 'unknown') ? 'uncertain' :
    guidance.checkWhen.some(rule => Object.entries(rule).every(([key, value]) => answers[key] === value)) ? 'check' : 'none';
  return {kind, message: guidance.results[kind]};
}
