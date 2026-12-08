// Read-only, label-based capture. Unknown or ambiguous values never become zero.
export const CAPTURE_LIMIT = 10 * 1024 * 1024;
const clean = value =>
  String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const norm = value => clean(value).replace(/:$/, '').toLowerCase();
const fail = message => {
  throw new Error(message);
};
export function newhamPortalURL(raw) {
  try {
    const u = new URL(raw);
    return (
      u.origin === 'https://espws.necsws.com' &&
      u.pathname.startsWith('/ords/pwslive/') &&
      !u.username &&
      !u.password &&
      (!u.searchParams.has('la') ||
        u.searchParams.getAll('la').every(v => v === 'LBNEW'))
    );
  } catch {
    return false;
  }
}
export function captureDate(raw) {
  const value = clean(raw);
  let y, m, d, match;
  if ((match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value))) [, y, m, d] = match;
  else if ((match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)))
    [, d, m, y] = match;
  else if (
    (match =
      /^(\d{1,2}) (January|February|March|April|May|June|July|August|September|October|November|December) (\d{4})$/i.exec(
        value
      ))
  ) {
    d = match[1];
    m = String(
      [
        'january',
        'february',
        'march',
        'april',
        'may',
        'june',
        'july',
        'august',
        'september',
        'october',
        'november',
        'december'
      ].indexOf(match[2].toLowerCase()) + 1
    );
    y = match[3];
  } else return null;
  const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
    ? date
    : null;
}
export function captureMoney(raw) {
  let value = clean(raw);
  if (
    !value ||
    value === '-' ||
    /^not (?:shown|available|recorded)$/i.test(value)
  )
    return null;
  const credit = /\s*(?:\(Credit\)|CR)$/i.test(value),
    debit = /\s*\(Debit\)$/i.test(value);
  value = value.replace(/\s*(?:\((?:Credit|Debit)\)|CR)$/i, '').trim();
  const parentheses = /^\(.*\)$/.test(value);
  if (parentheses) value = value.slice(1, -1).trim();
  const negative = value.startsWith('-');
  if (negative) value = value.slice(1).trim();
  value = value.replace(/^£\s*/, '');
  if (
    !/^(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}$/.test(value) ||
    (debit && (credit || negative || parentheses))
  )
    return null;
  const pence = Math.round(Number(value.replace(/,/g, '')) * 100);
  return Number.isSafeInteger(pence) && pence <= 1e9
    ? credit || negative || parentheses
      ? -pence
      : pence
    : null;
}
function labelled(lines, label) {
  const found = [];
  for (let i = 0; i < lines.length; i++) {
    if (norm(lines[i]) === norm(label) && lines[i + 1])
      found.push(clean(lines[i + 1]));
    else {
      const at = lines[i].indexOf(':');
      if (at >= 0 && norm(lines[i].slice(0, at)) === norm(label))
        found.push(clean(lines[i].slice(at + 1)));
    }
  }
  const values = [...new Set(found)];
  if (values.length > 1)
    fail(`More than one ${label} was shown. Select one account and try again.`);
  return values[0] || '';
}
const year = value =>
  /^\d{4}\/\d{4}$/.test(value) &&
  Number(value.slice(0, 4)) + 1 === Number(value.slice(5));
function identity(snapshot, needYear = true) {
  if (
    !snapshot ||
    !newhamPortalURL(snapshot.url) ||
    !/(?:London Borough of Newham|\bNewham\b)/i.test(snapshot.title) ||
    !/\b(?:Account activity|Account details|Bills)\b/i.test(
      snapshot.lines.join(' ')
    )
  )
    fail('Open the Newham council tax account view first.');
  const accountReference = labelled(snapshot.lines, 'Account number'),
    address = labelled(snapshot.lines, 'Account address');
  if (
    !/^[A-Za-z0-9 -]{1,30}$/.test(accountReference) ||
    !address ||
    address.length > 300
  )
    fail('The visible account number and address could not be read safely.');
  const labelledYear = labelled(snapshot.lines, 'Year'),
    years = [
      ...new Set(
        [
          ...(snapshot.years || []),
          ...(year(labelledYear) ? [labelledYear] : [])
        ]
          .map(clean)
          .filter(Boolean)
      )
    ];
  if (
    years.length > 1 ||
    years.some(v => !year(v)) ||
    (needYear && years.length !== 1)
  )
    fail('The selected tax year could not be read safely.');
  return {accountReference, address, taxYear: years[0] || null};
}
function section(lines, heading) {
  const i = lines.findIndex(v => norm(v) === norm(heading));
  if (i < 0) return [];
  const stops = [
    'overall summary',
    'annual summary',
    'instalments',
    'payments made',
    'account details',
    'total debit/credit breakdown'
  ];
  const after = lines.slice(i + 1),
    end = after.findIndex(v => stops.includes(norm(v)));
  return end < 0 ? after : after.slice(0, end);
}
function table(snapshot, headers) {
  const tables = (snapshot.tables || []).filter(
    t =>
      t.headers.length === headers.length &&
      t.headers.every((v, i) => norm(v) === norm(headers[i]))
  );
  if (tables.length > 1)
    fail('Multiple payment tables were shown. Select one account and year.');
  return tables[0]?.rows || [];
}
export function parseNewhamActivity(snapshot, expected = {}) {
  const who = identity(snapshot);
  if (!snapshot.lines.some(v => norm(v) === 'account activity'))
    fail('Open Account activity to read the selected year.');
  if (
    (expected.expectedAccountReference &&
      who.accountReference !== expected.expectedAccountReference) ||
    (expected.expectedTaxYear && who.taxYear !== expected.expectedTaxYear)
  )
    fail(
      'The council account or tax year differs from the one selected in Councilo.'
    );
  const overall = section(snapshot.lines, 'Overall summary'),
    annual = section(snapshot.lines, 'Annual summary');
  const instalments = table(snapshot, [
    'Instalment date',
    'Instalment amount'
  ]).map(row => {
    if (row.length !== 2) fail('An instalment row was incomplete.');
    const date = captureDate(row[0]),
      amountPence = captureMoney(row[1]);
    if (!date || amountPence === null || amountPence <= 0)
      fail('An instalment date or amount could not be read without guessing.');
    return {date, amountPence};
  });
  if (
    instalments.length > 24 ||
    new Set(instalments.map(v => v.date)).size !== instalments.length
  )
    fail(
      'Check the instalment schedule manually; it is duplicated or too long.'
    );
  const payments = table(snapshot, [
    'Payment processed date',
    'Description',
    'Amount'
  ]).map(row => {
    if (row.length !== 3) fail('A payment row was incomplete.');
    const date = captureDate(row[0]),
      amountPence = captureMoney(row[2]),
      description = clean(row[1]);
    if (!date || amountPence === null || description.length > 160)
      fail('A payment row could not be read safely.');
    return {date, description, amountPence};
  });
  if (payments.length > 200)
    fail('The payment history is too long for one capture.');
  return {
    ...who,
    overall: {
      instalmentsDuePence: captureMoney(labelled(overall, 'Instalments due')),
      currentArrearsPence: captureMoney(
        labelled(overall, 'Current arrears or credits')
      ),
      outstandingPence: captureMoney(labelled(overall, 'Outstanding balance'))
    },
    annual: {
      broughtForwardPence: captureMoney(
        labelled(annual, 'Balance brought forward')
      ),
      liabilitiesPence: captureMoney(labelled(annual, 'Liabilities')),
      paymentsPence: captureMoney(labelled(annual, 'Payments')),
      balancePence: captureMoney(labelled(annual, 'Outstanding balance'))
    },
    instalments,
    payments
  };
}
function explicitPayment(value, word) {
  if (!value) return null;
  const match = new RegExp(`^(.*?) ${word} (.+)$`, 'i').exec(value);
  if (!match) return null;
  const amountPence = captureMoney(match[1]),
    date = captureDate(match[2]);
  return amountPence !== null && amountPence > 0 && date
    ? {date, amountPence}
    : null;
}
export function parseNewhamDetails(snapshot, accountReference) {
  const who = identity(snapshot, false);
  if (who.accountReference !== accountReference)
    fail('The account changed while its summary was being read.');
  return {
    currentYearBalancePence: captureMoney(
      labelled(snapshot.lines, 'Current year balance')
    ),
    allYearsBalancePence: captureMoney(
      labelled(snapshot.lines, 'Balance for all years')
    ),
    arrearsPence: captureMoney(labelled(snapshot.lines, 'Arrears to date')),
    nextPayment: explicitPayment(
      labelled(snapshot.lines, 'Next payment due'),
      'due'
    ),
    lastPayment: explicitPayment(
      labelled(snapshot.lines, 'Last payment received'),
      'on'
    )
  };
}
export function safeBillURL(raw, base) {
  try {
    const u = new URL(raw, base);
    if (
      u.origin !== 'https://espws.necsws.com' ||
      u.pathname !== '/ords/pwslive/f' ||
      u.username ||
      u.password ||
      u.hash ||
      [...u.searchParams.keys()].sort().join(',') !== 'cs,p' ||
      !u.searchParams.get('cs') ||
      u.searchParams.get('cs').length > 500
    )
      return false;
    const match = new RegExp(
      '^14130:350:\\d+:NOTICE_DOWNLOAD_(\\d+):::P350_ANO_REFNO,P350_ANO_NOTICE_REF,' +
        'P350_RETURN_PAGE,APP_RETURN_REQUEST:(\\d+),(\\d+),400,NOTICE_DOWNLOAD_DUPLICATE$'
    ).exec(u.searchParams.get('p') || '');
    return Boolean(match && match[1] === match[2]);
  } catch {
    return false;
  }
}
export function visibleSnapshot(doc, locationURL, view = globalThis) {
  let visited = 0;
  const visible = node =>
    node?.nodeType === 1 &&
    !node.hidden &&
    node.getAttribute('aria-hidden') !== 'true' &&
    view.getComputedStyle(node).display !== 'none' &&
    view.getComputedStyle(node).visibility !== 'hidden';
  function text(node) {
    if (++visited > 12000) fail('This page is too large to read safely.');
    if (node.nodeType === 3) return node.nodeValue || '';
    if (
      !visible(node) ||
      [
        'SCRIPT',
        'STYLE',
        'NOSCRIPT',
        'INPUT',
        'TEXTAREA',
        'SELECT',
        'BUTTON',
        'IFRAME'
      ].includes(node.tagName)
    )
      return '';
    const body = Array.from(node.childNodes).map(text).join('');
    return /^(?:DIV|P|H[1-6]|LI|DT|DD|TR|TD|TH|SECTION|LABEL|BR)$/.test(
      node.tagName
    )
      ? `\n${body}\n`
      : body;
  }
  const pageText = text(doc.body);
  if (pageText.length > 250000) fail('This page is too large to read safely.');
  const lines = pageText.split(/\n/).map(clean).filter(Boolean),
    years = [];
  for (const select of doc.querySelectorAll('select'))
    if (
      visible(select) &&
      select.getClientRects().length &&
      norm(
        Array.from(select.labels || [])
          .map(v => v.textContent)
          .join(' ') || select.getAttribute('aria-label')
      ) === 'year'
    ) {
      const selected = clean(select.selectedOptions?.[0]?.textContent);
      if (selected) years.push(selected);
    }
  const tables = [];
  for (const element of doc.querySelectorAll('table')) {
    if (!visible(element) || !element.getClientRects().length) continue;
    const rows = Array.from(element.rows)
      .filter(visible)
      .map(row =>
        Array.from(row.cells)
          .filter(visible)
          .map(cell => clean(text(cell)))
      );
    if (rows.length)
      tables.push({
        headers: rows[0],
        rows: rows.slice(1).filter(row => row.some(Boolean))
      });
  }
  return {url: locationURL, title: doc.title, lines, years, tables};
}
export async function readPDF(response) {
  if (
    !response?.ok ||
    response.redirected ||
    !/^application\/pdf(?:\s*;|$)/i.test(
      response.headers.get('content-type') || ''
    )
  )
    fail(
      'The council did not return a PDF. Download it yourself, then import the saved file.'
    );
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > CAPTURE_LIMIT)
    fail('This PDF is larger than the 10 MB capture limit.');
  const reader = response.body?.getReader();
  if (!reader)
    fail('This PDF cannot be captured safely. Download it yourself.');
  let total = 0;
  const chunks = [];
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > CAPTURE_LIMIT)
        fail('This PDF is larger than the 10 MB capture limit.');
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  if (total < 5 || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-')
    fail('This response is not a PDF. Nothing was imported.');
  return bytes;
}
export function billPageIdentity(snapshot) {
  if (
    !/^(?:CARPWS):400:/i.test(new URL(snapshot.url).searchParams.get('p') || '')
  )
    fail('Open the Newham bills list first.');
  return identity(snapshot, false);
}

export function installNewhamReader({
  chrome,
  document,
  location,
  window,
  view = globalThis,
  fetchImpl = globalThis.fetch
}) {
  let busy = false,
    pageEpoch = 0,
    activeBinding = null,
    activeFetch = null,
    expiryTimer = null;
  const bills = new Map();
  window.addEventListener('pagehide', () => {
    pageEpoch++;
    bills.clear();
    clearTimeout(expiryTimer);
    activeFetch?.abort();
  });
  const snapshot = () => visibleSnapshot(document, location.href, view),
    binding = value => JSON.stringify(value),
    visible = node =>
      node &&
      node.getClientRects().length &&
      view.getComputedStyle(node).display !== 'none' &&
      view.getComputedStyle(node).visibility !== 'hidden';
  const tab = id => {
    const node = document.getElementById(id),
      label =
        id === 'tab-acc-dtls-tab' ? 'account details' : 'account activity';
    if (
      !visible(node) ||
      norm(node.textContent) !== label ||
      node.getAttribute('role') !== 'tab' ||
      !(
        (node.tagName === 'A' &&
          /^#[A-Za-z][\w:-]*$/.test(node.getAttribute('href') || '')) ||
        (node.tagName === 'BUTTON' && node.getAttribute('type') === 'button')
      )
    )
      return null;
    return node;
  };
  async function switchTab(node) {
    if (node.getAttribute('aria-selected') === 'true') return;
    node.click();
    for (let n = 0; n < 30; n++) {
      if (node.getAttribute('aria-selected') === 'true') return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    fail(
      'The account tab could not be opened safely. Open it yourself and try again.'
    );
  }
  const match = (who, payload) => {
    if (
      (payload.expectedAccountReference &&
        who.accountReference !== payload.expectedAccountReference) ||
      (payload.expectedTaxYear && who.taxYear !== payload.expectedTaxYear)
    )
      fail(
        'The council account or tax year changed. Review the selected account in Councilo.'
      );
  };
  async function captureReading(payload) {
    const startURL = location.href,
      startEpoch = pageEpoch,
      activity = tab('tab-acc-actvt-tab'),
      details = tab('tab-acc-dtls-tab'),
      original = [activity, details].find(
        node => node?.getAttribute('aria-selected') === 'true'
      );
    if (!activity || !details || !original)
      fail(
        'Open the account details and activity tabs yourself. This page layout is not yet supported for capture.'
      );
    // Check authority before any read-only tab click.
    identity(snapshot(), false);
    try {
      await switchTab(activity);
      const first = snapshot(),
        proposal = parseNewhamActivity(first, payload);
      await switchTab(details);
      const summarySnapshot = snapshot(),
        summaryIdentity = identity(summarySnapshot, false);
      if (
        summaryIdentity.accountReference !== proposal.accountReference ||
        summaryIdentity.address !== proposal.address
      )
        fail('The visible account changed while reading.');
      proposal.details = parseNewhamDetails(
        summarySnapshot,
        proposal.accountReference
      );
      await switchTab(activity);
      const final = parseNewhamActivity(snapshot(), payload),
        {details: ignored, ...initial} = proposal;
      if (
        location.href !== startURL ||
        pageEpoch !== startEpoch ||
        JSON.stringify(final) !== JSON.stringify(initial)
      )
        fail('The account figures changed during capture. Try again.');
      return {proposal: {...proposal, capturedAt: new Date().toISOString()}};
    } finally {
      if (
        location.href === startURL &&
        pageEpoch === startEpoch &&
        original?.isConnected
      )
        await switchTab(original).catch(() => {});
    }
  }
  async function listBills(payload, requestBinding) {
    const page = snapshot(),
      who = billPageIdentity(page);
    match(who, payload);
    bills.clear();
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(() => bills.clear(), 60000);
    expiryTimer?.unref?.();
    const found = [];
    for (const link of document.querySelectorAll('a[href]')) {
      if (
        !visible(link) ||
        norm(link.textContent) !== 'view bill' ||
        !safeBillURL(link.href, location.href)
      )
        continue;
      if (found.length >= 30)
        fail(
          'Too many bills were listed for one capture. Choose a narrower council view.'
        );
      const id = crypto.randomUUID();
      bills.set(id, {
        href: link.href,
        link,
        url: location.href,
        who,
        epoch: pageEpoch,
        binding: binding(requestBinding),
        expires: Date.now() + 60000
      });
      found.push({
        id,
        date: null,
        taxYear: null,
        amountPence: null,
        type: 'bill'
      });
    }
    return {bills: found};
  }
  async function captureBill(payload, requestBinding) {
    const record = bills.get(payload.id);
    if (
      !record ||
      record.expires < Date.now() ||
      record.binding !== binding(requestBinding) ||
      record.epoch !== pageEpoch ||
      record.url !== location.href
    )
      fail('The bill selection expired or changed. List the bills again.');
    bills.delete(payload.id);
    const current = billPageIdentity(snapshot());
    match(current, payload);
    if (
      JSON.stringify(current) !== JSON.stringify(record.who) ||
      !record.link.isConnected ||
      !visible(record.link) ||
      record.link.href !== record.href ||
      norm(record.link.textContent) !== 'view bill' ||
      !safeBillURL(record.href, location.href)
    )
      fail('The selected bill or account changed. List the bills again.');
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 15000);
    activeFetch = controller;
    try {
      const response = await fetchImpl(record.href, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal
      });
      if (!safeBillURL(response.url, location.href))
        fail(
          'The bill response left its expected council route. Download it manually.'
        );
      const bytes = await readPDF(response),
        after = billPageIdentity(snapshot());
      if (
        record.epoch !== pageEpoch ||
        record.url !== location.href ||
        JSON.stringify(after) !== JSON.stringify(record.who)
      )
        fail('The account changed during bill capture. Nothing was imported.');
      let binary = '';
      for (let i = 0; i < bytes.length; i += 32768)
        binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return {pdfBase64: btoa(binary), mime: 'application/pdf'};
    } finally {
      clearTimeout(timer);
      if (activeFetch === controller) activeFetch = null;
    }
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === 'BOROUGH_ACCOUNT_REVOKED') {
      for (const [id, record] of bills)
        if (JSON.parse(record.binding).appTabId === message.appTabId)
          bills.delete(id);
      if (activeBinding?.appTabId === message.appTabId) {
        pageEpoch++;
        activeFetch?.abort();
      }
      respond({ok: true});
      return;
    }
    if (
      ![
        'BOROUGH_NEWHAM_READ',
        'BOROUGH_NEWHAM_BILLS',
        'BOROUGH_NEWHAM_BILL_READ'
      ].includes(message?.type)
    )
      return;
    if (busy) {
      respond({
        ok: false,
        error: 'An account read is already running. Wait and try again.'
      });
      return;
    }
    busy = true;
    activeBinding = message.binding;
    const token = pageEpoch;
    Promise.resolve()
      .then(() =>
        message.type === 'BOROUGH_NEWHAM_READ'
          ? captureReading(message.payload)
          : message.type === 'BOROUGH_NEWHAM_BILLS'
            ? listBills(message.payload, message.binding)
            : captureBill(message.payload, message.binding)
      )
      .then(result => {
        busy = false;
        activeBinding = null;
        respond(
          token === pageEpoch
            ? {ok: true, ...result}
            : {ok: false, error: 'The council page changed. Try again.'}
        );
      })
      .catch(() => {
        busy = false;
        activeBinding = null;
        respond({
          ok: false,
          error:
            'This council page or bill could not be read safely. Open the account page yourself, or download the bill and import the saved file. Nothing was\
 saved.'
        });
      });
    return true;
  });
}
