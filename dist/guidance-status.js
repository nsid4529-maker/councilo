// Public guidance metadata is informational, never an amount or deadline engine.
const guidanceDay = value =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export function guidanceStatus(
  record,
  {
    asOf = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date())
  } = {}
) {
  const valid = Boolean(
    record &&
    guidanceDay(asOf) &&
    guidanceDay(record.checked) &&
    guidanceDay(record.reviewAfter) &&
    record.checked < record.reviewAfter &&
    typeof record.applicability === 'string' &&
    record.applicability.trim()
  );
  const current = valid && record.checked <= asOf && asOf < record.reviewAfter;
  const conflicts = Array.isArray(record?.conflicts)
    ? record.conflicts.filter(
        item => typeof item?.summary === 'string' && item.summary.trim()
      )
    : [];
  const availability = ['closed', 'unverified', 'guidance-only'].includes(
    record?.availability
  )
    ? record.availability
    : 'unverified';
  const state =
    availability === 'closed'
      ? 'closed'
      : !current
        ? 'needs-review'
        : conflicts.length
          ? 'conflict'
          : availability === 'unverified'
            ? 'unverified'
            : 'current';
  const messages = [];
  if (availability === 'closed')
    messages.push(
      'This support route is closed. Do not start an application here.'
    );
  if (availability === 'unverified')
    messages.push(
      'Current availability or application requirements have not been verified. Use the official information or contact route.'
    );
  if (!current)
    messages.push(
      'This guidance needs a source review. Check the council before relying on the instructions; the review date is not your deadline.'
    );
  for (const item of conflicts) messages.push(item.summary);
  return {
    state,
    current,
    availability,
    checked: record?.checked || null,
    reviewAfter: record?.reviewAfter || null,
    applicability: record?.applicability || 'Applicability not verified',
    messages,
    canOfferApplication: false,
    canGenerateAmount: false,
    canGenerateDeadline: false
  };
}

// Display-only: payment instructions remain with the council and the specific decision.
export function paymentReviewGuidance(
  council,
  {context = 'general', asOf} = {}
) {
  const supported = ['newham', 'southwark'].includes(council?.id),
    config = supported ? council.paymentReviewGuidance : null,
    record = ['general', 'ctr'].includes(context) ? config?.[context] : null,
    status = guidanceStatus(record, asOf === undefined ? {} : {asOf}),
    usable =
      status.current &&
      status.availability === 'guidance-only' &&
      typeof record?.note === 'string' &&
      record.note.trim(),
    routes = [];
  for (const route of [
    record?.source,
    config?.contact ||
      (supported ? {url: council.contact, label: 'Contact the council'} : null),
    config?.support ||
      (supported
        ? {url: council.help, label: 'Council payment support'}
        : null),
    config?.advice
  ]) {
    if (typeof route?.url !== 'string' || typeof route.label !== 'string')
      continue;
    try {
      const url = new URL(route.url);
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        routes.some(item => item.url === route.url)
      )
        continue;
      routes.push({url: route.url, label: route.label});
    } catch {
      /* Missing or malformed config is not an external handoff. */
    }
  }
  const paragraphs = [
    usable
      ? record.note
      : 'Payment instructions have not been verified here. Check your current bill and the official instructions for the decision; ask the council if you are\
 unsure.',
    ...(typeof record?.scopeNote === 'string' ? [record.scopeNote] : []),
    typeof config?.holdNote === 'string'
      ? config.holdNote
      : 'Preparing or recording a challenge does not confirm a payment change or a recovery hold.',
    ...status.messages,
    `Sources checked ${status.checked || 'not recorded'}; source review due ${status.reviewAfter || 'not recorded'}. These are source-review dates, not payment\
 or appeal deadlines.`
  ];
  return {
    paragraphs,
    routes,
    current: Boolean(usable),
    canChangePayment: false,
    canConfirmHold: false
  };
}
