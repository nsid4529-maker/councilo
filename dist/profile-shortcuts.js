const shortcuts = {
  bill: {
    task: 'billing',
    goal: 'Help me understand or query my council tax bill.'
  },
  'missing-payment': {
    task: 'payment-query',
    goal: 'Help me ask the council to locate a payment missing from my council tax account. I will supply the payment details.'
  },
  'refund-chase': {
    task: 'billing',
    goal: 'Help me follow up an existing council tax refund request. This is a status enquiry, not a new refund application.'
  },
  moving: {task: 'moving', goal: ''}
};

export function shortcutTask(action) {
  if (!Object.hasOwn(shortcuts, action))
    throw new Error('This shortcut is not available in the form helper.');
  return {...shortcuts[action]};
}

const profileFields = {
  oldAddress: 'address',
  oldPostcode: 'postcode',
  accountReference: 'accountReference',
  fullName: 'fullName',
  firstName: 'firstName',
  lastName: 'lastName',
  email: 'email',
  mobilePhone: 'mobilePhone',
  homePhone: 'homePhone',
  tenure: 'tenure',
  dateOfBirth: 'dateOfBirth'
};

export function profileUpdates(
  record,
  councilId,
  current,
  {oneTask = false, edited = []} = {}
) {
  if (
    !['newham', 'southwark'].includes(councilId) ||
    record?.consent?.storage !== true ||
    (record.consent.agentRead !== true && oneTask !== true)
  )
    return {};
  const profile = record.accounts?.[councilId];
  if (!profile || typeof profile !== 'object') return {};
  const updates = {};
  for (const [field, source] of Object.entries(profileFields)) {
    if (
      !Object.hasOwn(current, field) ||
      edited.includes(field) ||
      String(current[field] || '').trim()
    )
      continue;
    if (typeof profile[source] === 'string' && profile[source].trim())
      updates[field] = profile[source];
  }
  return updates;
}
