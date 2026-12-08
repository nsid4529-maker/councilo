// Single app origin. The build generates manifest and bridge copies from this.
export const APP_ORIGIN =
  'https://councilo.example.com';
export const TTL_MS = 30 * 60 * 1000;
export const MAX_STEPS = 10;
export const TASKS = [
  'moving',
  'discount',
  'refund',
  'billing',
  'payment-query',
  'account',
  'complaint',
  'other'
];
export const FACT_LIMITS = {
  fullName: 120,
  firstName: 120,
  lastName: 120,
  dateOfBirth: 10,
  tenure: 6,
  mobilePhone: 32,
  homePhone: 32,
  accountReference: 30,
  oldAddress: 300,
  oldPostcode: 12,
  newAddress: 300,
  newPostcode: 12,
  moveDate: 10,
  tenancyEndDate: 10,
  email: 254,
  message: 4000
};
export const START_URLS = {
  newham:
    'https://espws.necsws.com/ords/pwslive/call_initial_apex_page.nes_selfsrv?la=LBNEW&language=ENG&options=HOME&service=CAHOMEPAGE',
  southwark: 'https://coa.myforms.southwark.gov.uk/CoaPlus/launch'
};
// Uninspected controls remain unsupported; only add exact labels observed on the official form.
export const FIELD_MAPS = {
  newham: {},
  southwark: {
    'first name': {fact: 'firstName'},
    surname: {fact: 'lastName'},
    "what's your postcode?": {fact: 'oldPostcode'},
    'date of birth': {fact: 'dateOfBirth', format: 'date'},
    'council tax account number': {fact: 'accountReference'},
    'email address': {fact: 'email'}
  }
};
export function startURL(payload) {
  if (payload.task === 'complaint') return null;
  if ((payload.task || 'moving') === 'moving')
    return START_URLS[payload.council];
  if (['billing', 'payment-query', 'other'].includes(payload.task))
    return payload.council === 'newham'
      ? 'https://newham-self.achieveservice.com/service/CTax_Contact_Us'
      : 'https://myforms.southwark.gov.uk/COUNCILTAXENQUIRYSFORM/launch';
  return payload.council === 'newham'
    ? 'https://www.newham.gov.uk/council-tax'
    : 'https://www.southwark.gov.uk/council-tax';
}
const object = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export const normaliseLabel = label =>
  String(label || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*(?:\*|\(required\))\s*$/i, '')
    .trim()
    .toLowerCase();
export const validDate = value =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export const validDateOfBirth = value =>
  validDate(value) &&
  value <=
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
export function validMoveContext(value) {
  return (
    object(value) &&
    Object.keys(value).length === 5 &&
    typeof value.moveId === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      value.moveId
    ) &&
    Number.isInteger(value.revision) &&
    value.revision >= 1 &&
    value.revision <= 100 &&
    ['outgoing', 'incoming'].includes(value.side) &&
    ['newham', 'southwark'].includes(value.council) &&
    typeof value.workspaceRevision === 'string' &&
    /^[A-Za-z0-9._:-]{1,128}$/.test(value.workspaceRevision)
  );
}
export function validPayload(payload) {
  const allowed = [
    'confirmed',
    'council',
    'direction',
    'facts',
    'task',
    'goal',
    'aiConsent',
    'identityScope',
    'profileRevision',
    'moveContext'
  ];
  if (
    !object(payload) ||
    Object.keys(payload).some(key => !allowed.includes(key)) ||
    payload.confirmed !== true ||
    !['newham', 'southwark'].includes(payload.council) ||
    !object(payload.facts)
  )
    return false;
  if (
    typeof payload.identityScope !== 'string' ||
    !/^[a-f0-9]{64}$/.test(payload.identityScope) ||
    !(
      payload.profileRevision === null ||
      (typeof payload.profileRevision === 'string' &&
        payload.profileRevision.length > 0 &&
        payload.profileRevision.length <= 200)
    )
  )
    return false;
  if (
    payload.moveContext !== undefined &&
    (!validMoveContext(payload.moveContext) ||
      payload.moveContext.council !== payload.council ||
      (payload.task || 'moving') !== 'moving')
  )
    return false;
  if (payload.task !== undefined && !TASKS.includes(payload.task)) return false;
  if (
    (payload.task || 'moving') === 'moving' &&
    !['in', 'out', 'within'].includes(payload.direction)
  )
    return false;
  if (
    payload.direction !== undefined &&
    !['in', 'out', 'within'].includes(payload.direction)
  )
    return false;
  if (
    payload.goal !== undefined &&
    (typeof payload.goal !== 'string' ||
      payload.goal.length > 2000 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(payload.goal))
  )
    return false;
  if (payload.aiConsent !== undefined && typeof payload.aiConsent !== 'boolean')
    return false;
  return Object.entries(payload.facts).every(
    ([key, value]) =>
      Object.hasOwn(FACT_LIMITS, key) &&
      typeof value === 'string' &&
      value.length <= FACT_LIMITS[key] &&
      !(
        ['oldAddress', 'newAddress', 'message'].includes(key)
          ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
          : /[\u0000-\u001f\u007f]/
      ).test(value) &&
      (key !== 'tenure' || ['', 'tenant', 'owner', 'other'].includes(value)) &&
      (!['moveDate', 'tenancyEndDate', 'dateOfBirth'].includes(key) ||
        value === '' ||
        (key === 'dateOfBirth' ? validDateOfBirth(value) : validDate(value)))
  );
}
export function isAppURL(raw) {
  try {
    const url = new URL(raw);
    return url.origin === APP_ORIGIN && !url.username && !url.password;
  } catch {
    return false;
  }
}
export function isCouncilURL(raw, council) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port)
      return false;
    if (council === 'southwark')
      return (
        (url.hostname === 'coa.myforms.southwark.gov.uk' &&
          url.pathname.startsWith('/CoaPlus/')) ||
        (url.hostname === 'myforms.southwark.gov.uk' &&
          url.pathname.startsWith('/COUNCILTAXENQUIRYSFORM/')) ||
        (url.hostname === 'www.southwark.gov.uk' &&
          /^\/council-tax(?:\/|$)/.test(url.pathname))
      );
    if (council === 'newham')
      return (
        (url.hostname === 'espws.necsws.com' &&
          url.pathname.startsWith('/ords/pwslive/') &&
          (!url.searchParams.has('la') ||
            url.searchParams.getAll('la').every(value => value === 'LBNEW'))) ||
        (url.hostname === 'newham-self.achieveservice.com' &&
          ['/service/CTax_Contact_Us', '/service/ebilling_request'].includes(
            url.pathname
          )) ||
        (url.hostname === 'www.newham.gov.uk' &&
          /^\/council-tax(?:\/|$)/.test(url.pathname))
      );
    return false;
  } catch {
    return false;
  }
}
export function jobAvailable(job, rawURL, now = Date.now()) {
  return (
    object(job) &&
    validPayload(job.payload) &&
    Number.isFinite(job.expiresAt) &&
    now < job.expiresAt &&
    Number.isInteger(job.steps) &&
    job.steps >= 0 &&
    job.steps < MAX_STEPS &&
    isCouncilURL(rawURL, job.payload.council)
  );
}
export const credentialLabel = label =>
  /\b(password|passcode|pin|security code|security answer|one.time code|verification code|username|user id|card number|bank account|sort code)\b/i.test(
    label
  );
export const protectedLabel = label =>
  credentialLabel(label) ||
  /\b(declaration|signature|i agree|i confirm|consent|authoris[ez]|payment amount|amount to pay|direct debit)\b/i.test(
    label
  );
export function fieldValue(council, field, facts, plannedFact, context = {}) {
  if (
    !field.visible ||
    field.disabled ||
    field.readOnly ||
    protectedLabel(field.label) ||
    !['text', 'email', 'date', 'tel', 'textarea'].includes(field.type)
  )
    return {kind: 'unsupported'};
  if (
    ['telephone number', 'title'].includes(normaliseLabel(field.label)) ||
    /^address line \d+$/.test(normaliseLabel(field.label))
  )
    return {kind: 'unsupported'};
  const mapping =
    FIELD_MAPS[council]?.[normaliseLabel(field.label)] ||
    (plannedFact && Object.hasOwn(FACT_LIMITS, plannedFact)
      ? {
          fact: plannedFact,
          format: ['moveDate', 'tenancyEndDate', 'dateOfBirth'].includes(
            plannedFact
          )
            ? 'date'
            : undefined
        }
      : null);
  if (!mapping) return {kind: 'unsupported'};
  if (mapping.fact === 'tenure') return {kind: 'unsupported'};
  const moving =
    context.task === 'moving' ||
    (context.task === undefined &&
      ['in', 'out', 'within'].includes(context.direction));
  if (moving) {
    const label = normaliseLabel(field.label),
      councilTax = /\bcouncil[ -]+tax\b/.test(label),
      identifier = /\b(account|reference|ref|number|no)\b/.test(label),
      accountField =
        (/\baccount\b/.test(label) &&
          /\b(reference|ref|number|no)\b/.test(label)) ||
        (councilTax && identifier);
    if (accountField && mapping.fact !== 'accountReference')
      return {kind: 'unsupported'};
    if (mapping.fact === 'accountReference') {
      // A moving account reference belongs to one address. An AI proposal cannot
      // make an old account number answer a new-account or unrelated question.
      if (
        !['in', 'out', 'within'].includes(context.direction) ||
        !accountField ||
        new RegExp(
          '\\b(bank|payment|invoice|transaction|receipt|case|claim|application|' +
            'landlord|report|request|confirmation|acknowledgement|acknowledgment|notice|bill)\\b'
        ).test(label)
      )
        return {kind: 'unsupported'};
      const oldSide =
        /\b(old|previous|former|outgoing|leaving|vacated)\b/.test(label) ||
        /\bmov(?:e|ed|ing)\s+from\b/.test(label);
      const newSide =
        /\b(new|incoming|destination)\b/.test(label) ||
        /\bmov(?:e|ed|ing)\s+(?:to|into)\b/.test(label);
      if (
        (oldSide && newSide) ||
        (context.direction === 'in' && oldSide) ||
        (context.direction !== 'in' && newSide)
      )
        return {kind: 'unsupported'};
      if (
        !oldSide &&
        !newSide &&
        (context.direction === 'within' || !councilTax)
      )
        return {kind: 'unsupported'};
    }
  }
  const birthLabel = /\b(date of birth|birth ?date|dob|birthday)\b/i.test(
    field.label
  );
  if (birthLabel && mapping.fact !== 'dateOfBirth')
    return {kind: 'missing', fact: 'dateOfBirth'};
  if (mapping.fact === 'dateOfBirth' && !birthLabel)
    return {kind: 'unsupported'};
  if (
    mapping.fact === 'moveDate' &&
    (!/\b(move|moved|moving)\b/i.test(field.label) ||
      /\b(tenancy|lease|ownership|purchase|sale|bought|sold)\b/i.test(
        field.label
      ))
  )
    return {kind: 'unsupported'};
  if (
    mapping.fact === 'moveDate' &&
    context.direction === 'out' &&
    /\b(in|into|arrive|arrived|arrival)\b/i.test(field.label)
  )
    return {kind: 'unsupported'};
  if (
    mapping.fact === 'moveDate' &&
    context.direction === 'in' &&
    /\b(out|leaving|leave|left|vacate|vacated)\b/i.test(field.label)
  )
    return {kind: 'unsupported'};
  if (
    context.moveContext &&
    mapping.fact === 'tenancyEndDate' &&
    /\b(new|incoming|next)\b/i.test(field.label)
  )
    return {kind: 'unsupported'};
  if (
    mapping.fact === 'tenancyEndDate' &&
    (!/\b(tenancy|lease)\b/i.test(field.label) ||
      !/\b(end|ended|ends|finish|finished)\b/i.test(field.label) ||
      /\b(start|began|begin|ownership|purchase|sale)\b/i.test(field.label))
  )
    return {kind: 'unsupported'};
  if (
    ((context.task === undefined && context.direction) ||
      context.task === 'moving') &&
    ['oldPostcode', 'newPostcode'].includes(mapping.fact) &&
    normaliseLabel(field.label) === "what's your postcode?"
  )
    return {kind: 'unsupported'};
  if (
    (field.type === 'email' && mapping.fact !== 'email') ||
    (field.type === 'tel' &&
      !['mobilePhone', 'homePhone'].includes(mapping.fact)) ||
    (field.type === 'date' &&
      !['moveDate', 'tenancyEndDate', 'dateOfBirth'].includes(mapping.fact)) ||
    (mapping.fact === 'message' && field.type !== 'textarea')
  )
    return {kind: 'unsupported'};
  if (
    context.moveContext &&
    ['oldAddress', 'newAddress', 'oldPostcode', 'newPostcode'].includes(
      mapping.fact
    )
  ) {
    const namesOld = /\b(old|previous|leaving|vacated)\b/i.test(field.label),
      namesNew = /\b(new|destination|moving to)\b/i.test(field.label);
    if (
      (mapping.fact.startsWith('old') && namesNew) ||
      (mapping.fact.startsWith('new') && namesOld) ||
      (!namesOld && !namesNew)
    )
      return {kind: 'unsupported'};
  }
  let value = facts[mapping.fact];
  if (typeof value !== 'string' || !value.trim())
    return {kind: 'missing', fact: mapping.fact};
  if (mapping.format === 'date') {
    if (
      !(mapping.fact === 'dateOfBirth'
        ? validDateOfBirth(value)
        : validDate(value))
    )
      return {kind: 'missing', fact: mapping.fact};
    if (field.type !== 'date' && field.dateFormat !== 'dd/mm/yyyy')
      return {kind: 'unsupported'};
    if (field.type !== 'date') value = value.split('-').reverse().join('/');
  }
  if (field.value && field.value !== value)
    return {kind: 'conflict', fact: mapping.fact};
  return {
    kind: field.value === value ? 'matching' : 'fill',
    value,
    fact: mapping.fact
  };
}
export function directionChoice(council, direction, label) {
  return (
    council === 'southwark' &&
    normaliseLabel(label) ===
      (
        {
          within: 'within Southwark',
          out: 'out of Southwark',
          in: 'into Southwark'
        }[direction] || ''
      ).toLowerCase()
  );
}
export function tenureChoice(council, tenure, field) {
  const expected = {
    tenant: {id: 'rbPMOVEF0302TENANT_0', label: 'tenant'},
    owner: {id: 'rbPMOVEF0302OWNER_1', label: 'owner'}
  }[tenure];
  return (
    council === 'newham' &&
    field.type === 'radio' &&
    Boolean(expected) &&
    field.id === expected.id &&
    normaliseLabel(field.label) === expected.label
  );
}
// No council Next/Continue action has a verified non-final step contract.
// URL paths, English button labels and filled fields cannot prove an action is safe.
export function safeFormAction() {
  return false;
}
export function continuationGuard() {
  return 'Navigate on the council page yourself. The helper cannot verify whether Next or Continue submits this form.';
}
