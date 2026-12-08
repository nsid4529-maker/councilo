export const DOCUMENT_TYPES = [
  'bill',
  'reminder',
  'final-notice',
  'summons',
  'enforcement',
  'confirmation',
  'other'
];
export const DOCUMENT_MAX_PAGES = 8;
export const DOCUMENT_MAX_BYTES = 6 * 1024 * 1024;
export const documentIdValid = value =>
  typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
    value
  );
const documentKeys = (value, keys) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const documentText = (value, max) =>
  typeof value === 'string' &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);
const documentDay = value =>
  value === '' ||
  (typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value);
export function validDocumentMetadata(value) {
  return (
    documentKeys(value, [
      'documentType',
      'accountReference',
      'taxYear',
      'noticeDate',
      'deadline',
      'hearingDate',
      'totalPence',
      ...(Object.hasOwn(value || {}, 'printedCostsPence')
        ? ['printedCostsPence']
        : [])
    ]) &&
    DOCUMENT_TYPES.includes(value.documentType) &&
    documentText(value.accountReference, 30) &&
    typeof value.taxYear === 'string' &&
    (value.taxYear === '' ||
      (/^\d{4}\/\d{4}$/.test(value.taxYear) &&
        Number(value.taxYear.slice(5)) ===
          Number(value.taxYear.slice(0, 4)) + 1)) &&
    ['noticeDate', 'deadline', 'hearingDate'].every(key =>
      documentDay(value[key])
    ) &&
    (!Object.hasOwn(value, 'printedCostsPence') ||
      (value.documentType === 'summons' &&
        (value.printedCostsPence === null ||
          (Number.isSafeInteger(value.printedCostsPence) &&
            value.printedCostsPence >= 0 &&
            value.printedCostsPence <= 1e9)))) &&
    (value.totalPence === null ||
      (Number.isSafeInteger(value.totalPence) &&
        Math.abs(value.totalPence) <= 1e9))
  );
}
export const BILL_FACT_FIELDS = [
  'printedNames',
  'propertyAddress',
  'propertyPostcode',
  'correspondenceAddress',
  'correspondencePostcode'
];
export function validBillFacts(value) {
  if (
    !documentKeys(value, ['version', 'reviewed', ...BILL_FACT_FIELDS]) ||
    value.version !== 1 ||
    value.reviewed !== true ||
    !Array.isArray(value.printedNames) ||
    value.printedNames.length > 6
  )
    return false;
  if (
    !value.printedNames.every(
      item =>
        documentKeys(item, ['name', 'kind']) &&
        documentText(item.name, 120) &&
        item.name.trim() !== '' &&
        item.name === item.name.trim() &&
        typeof item.kind === 'string' &&
        ['individual', 'joint-or-unclear', 'organisation'].includes(item.kind)
    ) ||
    new Set(value.printedNames.map(item => item.name.toLowerCase())).size !==
      value.printedNames.length
  )
    return false;
  return (
    ['propertyAddress', 'correspondenceAddress'].every(
      key =>
        typeof value[key] === 'string' &&
        value[key].length <= 300 &&
        !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(value[key])
    ) &&
    ['propertyPostcode', 'correspondencePostcode'].every(key =>
      documentText(value[key], 12)
    )
  );
}
export function validBillFactsSuggestions(value, confidence) {
  if (
    !documentKeys(confidence, BILL_FACT_FIELDS) ||
    !BILL_FACT_FIELDS.every(
      key =>
        typeof confidence[key] === 'string' &&
        ['clear', 'uncertain', 'missing'].includes(confidence[key])
    )
  )
    return false;
  if (value === null)
    return BILL_FACT_FIELDS.every(key => confidence[key] === 'missing');
  if (
    !documentKeys(value, BILL_FACT_FIELDS) ||
    !validBillFacts({version: 1, reviewed: true, ...value})
  )
    return false;
  return BILL_FACT_FIELDS.every(key =>
    (
      key === 'printedNames'
        ? value[key].length === 0
        : value[key].trim() === ''
    )
      ? confidence[key] === 'missing'
      : confidence[key] !== 'missing'
  );
}
function pngChunks(raw) {
  if (
    !(raw instanceof Uint8Array) ||
    raw.length < 45 ||
    ![137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => raw[i] === byte)
  )
    throw new Error('Use a rendered PNG page.');
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength),
    chunks = [];
  let offset = 8,
    ended = false;
  while (offset < raw.length) {
    if (ended || offset + 12 > raw.length) throw new Error('Invalid PNG page.');
    const length = view.getUint32(offset),
      end = offset + length + 12;
    if (end > raw.length) throw new Error('Invalid PNG page.');
    const type = String.fromCharCode(...raw.slice(offset + 4, offset + 8));
    chunks.push({type, start: offset, end, length});
    offset = end;
    if (type === 'IEND') ended = true;
  }
  if (
    !ended ||
    chunks[0].type !== 'IHDR' ||
    chunks[0].length !== 13 ||
    !chunks.some(chunk => chunk.type === 'IDAT') ||
    chunks.at(-1).length !== 0
  )
    throw new Error('Invalid PNG page.');
  return {chunks, width: view.getUint32(16), height: view.getUint32(20)};
}
export function sanitiseRasterPng(raw) {
  const parsed = pngChunks(raw),
    keep = parsed.chunks.filter(chunk =>
      ['IHDR', 'IDAT', 'IEND'].includes(chunk.type)
    );
  if (keep.filter(chunk => chunk.type === 'IHDR').length !== 1)
    throw new Error('Invalid PNG header.');
  const result = new Uint8Array(
    8 + keep.reduce((sum, chunk) => sum + chunk.end - chunk.start, 0)
  );
  result.set(raw.slice(0, 8));
  let offset = 8;
  for (const chunk of keep) {
    result.set(raw.slice(chunk.start, chunk.end), offset);
    offset += chunk.end - chunk.start;
  }
  return result;
}
export function validDocumentPage(page) {
  if (
    !documentKeys(page, ['png', 'width', 'height', 'reviewed']) ||
    page.reviewed !== true ||
    !Number.isInteger(page.width) ||
    !Number.isInteger(page.height) ||
    page.width < 1 ||
    page.height < 1 ||
    page.width > 1800 ||
    page.height > 2400 ||
    page.width * page.height > 4e6 ||
    typeof page.png !== 'string' ||
    page.png.length > DOCUMENT_MAX_BYTES * 1.4 ||
    page.png.length % 4 !== 0 ||
    /[^A-Za-z0-9+/=]/.test(page.png)
  )
    return false;
  try {
    const binary = atob(page.png),
      raw = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) raw[i] = binary.charCodeAt(i);
    const parsed = pngChunks(raw);
    return (
      parsed.width === page.width &&
      parsed.height === page.height &&
      parsed.chunks.every(chunk =>
        ['IHDR', 'IDAT', 'IEND'].includes(chunk.type)
      ) &&
      parsed.chunks.filter(chunk => chunk.type === 'IHDR').length === 1
    );
  } catch {
    return false;
  }
}
export function validDocumentInput(value) {
  return (
    documentKeys(value, [
      'id',
      'council',
      'metadata',
      'caseId',
      'sourceKind',
      'redactionConfirmed',
      'pages',
      ...(Object.hasOwn(value || {}, 'billFacts') ? ['billFacts'] : [])
    ]) &&
    documentIdValid(value.id) &&
    ['newham', 'southwark'].includes(value.council) &&
    validDocumentMetadata(value.metadata) &&
    (value.billFacts === undefined ||
      (value.metadata.documentType === 'bill' &&
        validBillFacts(value.billFacts))) &&
    documentText(value.caseId, 100) &&
    ['image', 'pdf'].includes(value.sourceKind) &&
    value.redactionConfirmed === true &&
    Array.isArray(value.pages) &&
    value.pages.length >= 1 &&
    value.pages.length <= DOCUMENT_MAX_PAGES &&
    value.pages.every(page => page && typeof page.png === 'string') &&
    value.pages.reduce((sum, page) => sum + page.png.length, 0) <=
      (DOCUMENT_MAX_BYTES * 4) / 3 &&
    value.pages.every(validDocumentPage)
  );
}
export function documentSummary(record) {
  return {
    id: record.id,
    council: record.council,
    metadata: structuredClone(record.metadata),
    caseId: record.caseId,
    sourceKind: record.sourceKind,
    redactionConfirmed: true,
    reviewedAt: record.reviewedAt,
    createdAt: record.createdAt,
    pageCount: record.pages.length
  };
}

// Bill dates are proposals until explicitly checked; they never establish payment status.
export function validInstalmentProposals(value) {
  return (
    value === null ||
    (Array.isArray(value) &&
      value.length > 0 &&
      value.length <= 24 &&
      value.every(
        row =>
          documentKeys(row, ['date', 'amountPence', 'confidence']) &&
          row.date !== '' &&
          documentDay(row.date) &&
          Number.isSafeInteger(row.amountPence) &&
          row.amountPence > 0 &&
          row.amountPence <= 1e9 &&
          ['clear', 'uncertain'].includes(row.confidence)
      ) &&
      new Set(value.map(row => row.date)).size === value.length)
  );
}
export function validReviewedBillSchedule(value, record, identityScope) {
  return (
    documentKeys(value, [
      'version',
      'documentId',
      'council',
      'accountReference',
      'taxYear',
      'reviewedAt',
      'identityScope',
      'instalments'
    ]) &&
    value.version === 1 &&
    documentIdValid(value.documentId) &&
    value.documentId === record?.id &&
    value.council === record?.council &&
    record?.metadata?.documentType === 'bill' &&
    typeof value.identityScope === 'string' &&
    /^[a-f0-9]{64}$/.test(value.identityScope) &&
    value.identityScope === identityScope &&
    value.accountReference !== '' &&
    value.accountReference === record.metadata.accountReference &&
    value.taxYear !== '' &&
    value.taxYear === record.metadata.taxYear &&
    validDocumentMetadata(record.metadata) &&
    typeof value.reviewedAt === 'string' &&
    Number.isFinite(Date.parse(value.reviewedAt)) &&
    value.reviewedAt === record.reviewedAt &&
    Array.isArray(value.instalments) &&
    value.instalments.length > 0 &&
    value.instalments.length <= 24 &&
    value.instalments.every(
      row =>
        documentKeys(row, ['date', 'amountPence']) &&
        row.date !== '' &&
        documentDay(row.date) &&
        Number.isSafeInteger(row.amountPence) &&
        row.amountPence > 0 &&
        row.amountPence <= 1e9
    ) &&
    new Set(value.instalments.map(row => row.date)).size ===
      value.instalments.length
  );
}
