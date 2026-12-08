// Temporary routing answers only. No resident record or eligibility calculation.
export const PROPERTY_DISCOUNT_FIELDS = Object.freeze([
  'extraRoom',
  'extraFacility',
  'wheelchairSpace'
]);
export function propertyDiscountResult(answers, guidance, date) {
  if (
    !answers ||
    Array.isArray(answers) ||
    Object.keys(answers).length !== PROPERTY_DISCOUNT_FIELDS.length ||
    !PROPERTY_DISCOUNT_FIELDS.every(
      key =>
        Object.hasOwn(answers, key) &&
        typeof answers[key] === 'string' &&
        ['yes', 'no', 'unknown'].includes(answers[key])
    )
  )
    throw new Error('Choose Yes, No or Not sure for each property question.');
  const validDate = value =>
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  if (
    !validDate(date) ||
    !validDate(guidance?.checked) ||
    !validDate(guidance?.reviewAfter) ||
    guidance.checked > date ||
    date >= guidance.reviewAfter
  ) {
    return {
      kind: 'source-due',
      message:
        'The source review is due or unavailable. Check the current council requirements using the official links below.'
    };
  }
  const values = PROPERTY_DISCOUNT_FIELDS.map(key => answers[key]);
  const kind = values.includes('yes')
    ? 'check'
    : values.includes('unknown')
      ? 'uncertain'
      : 'none';
  const message = guidance.results?.[kind];
  if (typeof message !== 'string' || !message.trim()) {
    return {
      kind: 'source-due',
      message:
        'Current guidance is unavailable. Ask the council about the property using the official links below.'
    };
  }
  return {kind, message};
}

export function propertyDiscountLinks(councilId, links) {
  const hosts =
    councilId === 'newham'
      ? ['www.newham.gov.uk', 'newham-self.achieveservice.com']
      : councilId === 'southwark'
        ? ['www.southwark.gov.uk', 'myforms.southwark.gov.uk']
        : [];
  if (!hosts.length || !Array.isArray(links)) return [];
  return links.filter(link => {
    if (!link || typeof link.label !== 'string' || !link.label.trim())
      return false;
    try {
      const url = new URL(link.url);
      return (
        url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        !url.port &&
        [...hosts, 'www.gov.uk'].includes(url.hostname)
      );
    } catch {
      return false;
    }
  });
}
