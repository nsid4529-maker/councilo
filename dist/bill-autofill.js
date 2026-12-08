import {validBillFacts, validDocumentMetadata} from './documents-model.js';
const reuseText = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const reuseISO = value =>
  typeof value === 'string' &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;
const reuseRevision = value =>
  typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
const reuseCanonical = value =>
  JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map(key => [key, item[key]])
        )
      : item
  );
export function validateBillReuseSource(source, councilId, identityScope) {
  const record = source?.record;
  if (
    !/^[a-f0-9]{64}$/.test(identityScope || '') ||
    source?.identityScope !== identityScope ||
    !reuseRevision(source.revision) ||
    !record ||
    record.council !== councilId ||
    !['newham', 'southwark'].includes(councilId) ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      record.id || ''
    ) ||
    record.redactionConfirmed !== true ||
    !reuseISO(record.reviewedAt) ||
    !validDocumentMetadata(record.metadata) ||
    record.metadata.documentType !== 'bill'
  )
    throw new Error(
      'This reviewed bill does not belong to the current council workspace, or it is no longer available.'
    );
  if (
    record.billFacts !== undefined &&
    (!validBillFacts(record.billFacts) || !reuseISO(record.billFactsReviewedAt))
  )
    throw new Error('The bill details need a fresh review before reuse.');
  return record;
}
export function billReuseSignature(source) {
  const r = source.record;
  return reuseCanonical({
    identityScope: source.identityScope,
    revision: source.revision,
    id: r.id,
    council: r.council,
    reviewedAt: r.reviewedAt,
    billFactsReviewedAt: r.billFactsReviewedAt || '',
    metadata: r.metadata,
    billFacts: r.billFacts || null
  });
}
export function validateContactReuseSource(source, councilId, identityScope) {
  if (
    source?.identityScope !== identityScope ||
    source?.councilId !== councilId ||
    !reuseRevision(source.revision) ||
    !source.fields ||
    typeof source.fields !== 'object' ||
    Array.isArray(source.fields) ||
    Object.keys(source.fields).some(
      key => !['fullName', 'email', 'mobilePhone', 'homePhone'].includes(key)
    ) ||
    Object.entries(source.fields).some(
      ([key, value]) =>
        !reuseText(
          value,
          {fullName: 120, email: 254, mobilePhone: 32, homePhone: 32}[key]
        ) || /[\r\n\t]/.test(value)
    )
  )
    throw new Error(
      'Your saved contact details could not be verified for this workspace.'
    );
  return source.fields;
}
export const CONTACT_REUSE_SOURCES = [
  'profileFullName',
  'email',
  'mobilePhone',
  'homePhone'
];
export function billReuseCandidates(source, targets, individualNameIndex = '') {
  const r = source.record,
    m = r.metadata,
    b = r.billFacts || {},
    names = b.printedNames || [];
  const chosen = /^\d+$/.test(String(individualNameIndex))
    ? names[Number(individualNameIndex)]
    : null;
  const values = {
    accountReference: m.accountReference,
    taxYear: m.taxYear,
    noticeDate: m.noticeDate,
    printedAmount: m.totalPence === null ? '' : (m.totalPence / 100).toFixed(2),
    propertyAddress: b.propertyAddress || '',
    propertyPostcode: b.propertyPostcode || '',
    correspondenceAddress: b.correspondenceAddress || '',
    correspondencePostcode: b.correspondencePostcode || '',
    individualName: chosen?.kind === 'individual' ? chosen.name : ''
  };
  values.billContext = [
    m.accountReference
      ? `Council tax account reference printed on bill: ${m.accountReference}`
      : '',
    b.propertyAddress
      ? `Property shown on bill: ${b.propertyAddress}${b.propertyPostcode ? ' ' + b.propertyPostcode : ''}`
      : '',
    m.taxYear ? `Bill tax year: ${m.taxYear}` : ''
  ]
    .filter(Boolean)
    .join('\n');
  return targets
    .filter(
      target =>
        Object.hasOwn(values, target.source) && values[target.source] !== ''
    )
    .map(target => ({
      ...target,
      value: values[target.source],
      needsNameConfirmation: target.source === 'individualName'
    }));
}
export function contactReuseCandidates(source, targets) {
  const f = source.fields,
    values = {
      profileFullName: f.fullName || '',
      email: f.email || '',
      mobilePhone: f.mobilePhone || '',
      homePhone: f.homePhone || ''
    };
  return targets
    .filter(
      target =>
        Object.hasOwn(values, target.source) && values[target.source] !== ''
    )
    .map(target => ({
      ...target,
      value: values[target.source],
      needsNameConfirmation: target.source === 'profileFullName'
    }));
}
export function reviewedReuseUpdates(
  candidates,
  current,
  {
    selected = [],
    replace = [],
    sourceConfirmed = false,
    nameConfirmed = false
  } = {}
) {
  if (!sourceConfirmed)
    throw new Error(
      'Confirm that you checked this source belongs to the account or property you mean.'
    );
  if (!selected.length) throw new Error('Choose at least one field to use.');
  const updates = {};
  for (const field of selected) {
    const candidate = candidates.find(item => item.field === field);
    if (
      !candidate ||
      Object.hasOwn(updates, field) ||
      typeof current[field] !== 'string'
    )
      throw new Error('Check the selected fields.');
    if (candidate.needsNameConfirmation && !nameConfirmed)
      throw new Error(
        'Confirm the selected individual name is the person whose details this form asks for. Joint or organisation names are not selected for you.'
      );
    let value = candidate.value;
    if (candidate.mode === 'append')
      value = current[field] ? current[field] + '\n\n' + value : value;
    else if (
      current[field] &&
      current[field] !== value &&
      !replace.includes(field)
    )
      throw new Error(
        `Confirm replacing your existing ${candidate.label.toLowerCase()}, or leave it unchanged.`
      );
    if (
      !Number.isInteger(candidate.maxLength) ||
      candidate.maxLength < 1 ||
      candidate.maxLength > 5000 ||
      !reuseText(value, candidate.maxLength)
    )
      throw new Error(
        `${candidate.label} would be too long. Keep your existing text and copy only the details you need manually.`
      );
    updates[field] = value;
  }
  return updates;
}
