import {estimateCouncilTax} from './cost-estimate.js';

const required = ['councilId', 'taxYear', 'band', 'from', 'to', 'chargePence', 'adjustment', 'comparisonConfirmed'];
const optional = ['proposedFrom', 'proposedTo'];
const direction = value => value > 0 ? 'above' : value < 0 ? 'below' : 'matches';
const adjustedAmount = (estimate, percent) => Math.floor(
  (estimate.annualPence * estimate.days * (100 - percent) + estimate.yearDays * 50) / (estimate.yearDays * 100)
);

// Compare like-for-like charges, never balances, payment history or legal liability.
export function compareCouncilTaxBill(input, council, asOf) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
      !required.every(key => Object.hasOwn(input, key)) || Object.keys(input).some(key => ![...required, ...optional].includes(key)) ||
      !Number.isSafeInteger(input.chargePence) || input.chargePence < 0 || input.chargePence > 1e9 ||
      !['none', 'single-person', 'unknown'].includes(input.adjustment))
    throw new Error('Enter the charge for this period in pounds and pence, and check the bill details.');
  if (input.comparisonConfirmed !== true)
    throw new Error('Use only the charge for these dates, excluding arrears, payments, costs, premiums and Council Tax Reduction.');
  if (input.adjustment === 'unknown')
    throw new Error('Check which discounts or adjustments are already shown before comparing the charge.');
  const proposed = optional.map(key => Object.hasOwn(input, key));
  if (proposed[0] !== proposed[1]) throw new Error('Enter both alternative dates, or leave both out.');
  const estimate = estimateCouncilTax({councilId: input.councilId, taxYear: input.taxYear, band: input.band,
    from: input.from, to: input.to}, council, asOf);
  const percent = council.verifiedRules?.singlePersonDiscountPercent;
  if (!Number.isSafeInteger(percent) || percent <= 0 || percent >= 100)
    throw new Error('The configured discount percentage could not be checked.');
  const discountPercent = input.adjustment === 'single-person' ? percent : 0;
  const estimatedPence = adjustedAmount(estimate, discountPercent), differencePence = input.chargePence - estimatedPence;
  const result = {
    kind: 'bill-arithmetic-comparison', councilId: input.councilId, taxYear: input.taxYear, band: input.band,
    from: input.from, to: input.to, chargePence: input.chargePence,
    annualPence: estimate.annualPence, days: estimate.days, yearDays: estimate.yearDays, estimatedPence,
    differencePence, comparison: direction(differencePence), discountPercent,
    source: {...estimate.source}, checked: estimate.checked, reviewAfter: estimate.reviewAfter,
    rounding: 'Published annual charge × included days ÷ days in the tax year, with the selected discount; rounded once to the nearest penny.',
    singlePersonScenario: null, proposedPeriod: null
  };
  if (input.adjustment === 'none') {
    const discounted = adjustedAmount(estimate, percent);
    result.singlePersonScenario = {percent, estimatedPence: discounted, savingPence: estimatedPence - discounted};
  }
  if (proposed[0]) {
    const alternative = estimateCouncilTax({councilId: input.councilId, taxYear: input.taxYear, band: input.band,
      from: input.proposedFrom, to: input.proposedTo}, council, asOf);
    const alternativePence = adjustedAmount(alternative, discountPercent), difference = input.chargePence - alternativePence;
    result.proposedPeriod = {from: input.proposedFrom, to: input.proposedTo, days: alternative.days,
      estimatedPence: alternativePence, periodDifferencePence: estimatedPence - alternativePence,
      differencePence: difference, comparison: direction(difference)};
  }
  return result;
}
