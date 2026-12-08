import {COUNCILS} from './councils.js';
import {compareCouncilTaxBill} from './bill-check.js';
import {readLocalBill, billComparisonSuggestions} from './free-check-bill.js';
import {councilLetterDelivery} from './council-letter-delivery.js';
const costMoney = pence => new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP'}).format(pence / 100);

export function billChargePence(text) {
  const value = String(text).trim().replace(/^£\s*/, '');
  if (!/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value))
    throw new Error('Enter a charge in pounds and pence, for example 1728.20.');
  const [pounds, fraction = ''] = value.replaceAll(',', '').split('.');
  const amount = Number(pounds) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(amount) || amount > 1e9) throw new Error('Check the charge amount.');
  return amount;
}
export function billComparisonFacts(result, councilName) {
  const difference = costMoney(Math.abs(result.differencePence));
  const title = result.comparison === 'matches' ? 'The arithmetic matches for these inputs'
    : `Your entered charge is ${difference} ${result.comparison} this estimate`;
  const lines = [
    `${councilName} Band ${result.band}, ${result.taxYear}: published full-year charge ${costMoney(result.annualPence)} before discounts.`,
    `For ${result.from} to ${result.to}, including both dates: ${result.days} of ${result.yearDays} days.`,
    `Using that rate for these dates gives ${costMoney(result.estimatedPence)}. You entered ${costMoney(result.chargePence)} from your bill.`,
    `We divide the yearly rate by ${result.yearDays} days, then multiply by the ${result.days} days on your bill.` +
      (result.discountPercent ? ` We then take off the ${result.discountPercent}% discount you said already applies for the whole period.` : ''),
    `Working: ${costMoney(result.annualPence)} × ${result.days} ÷ ${result.yearDays}` +
      (result.discountPercent ? ` × ${(100 - result.discountPercent) / 100} for the discount already included` : '') + '.',
    'Rounded once to the nearest penny. Council rounding can differ. This checks the arithmetic, not liability or entitlement.'
  ];
  if (result.proposedPeriod) {
    const proposed = result.proposedPeriod;
    lines.push(`Alternative period you entered: ${proposed.from} to ${proposed.to} (${proposed.days} included days): ` +
      `${costMoney(proposed.estimatedPence)} using the same discount assumption.`,
    `That is ${costMoney(Math.abs(proposed.periodDifferencePence))} ` +
      `${proposed.periodDifferencePence >= 0 ? 'less' : 'more'} than the original period estimate. ` +
      'Ask the council which dates apply; moving dates alone do not establish liability.');
  }
  return {title, lines, query: [
    `Please check my ${councilName} Council Tax charge for ${result.taxYear}, Band ${result.band}.`,
    ...lines,
    title + '.',
    'Please explain any difference, discounts and liability dates, and provide the calculation used. ' +
      'This is a request to check the figures, not a confirmed overpayment or refund.',
    `Published rate source: ${result.source.url}`
  ].join('\n\n')};
}
export function buildComparisonLetter(result, councilId, details = {}) {
  if (!COUNCILS[councilId] || result?.kind !== 'bill-arithmetic-comparison' || result.councilId !== councilId)
    throw new Error('Compare the current bill before preparing a letter.');
  const limits = {fullName:120, address:300, postcode:12, accountReference:30};
  if (!details || typeof details !== 'object' || Array.isArray(details) || Object.keys(details).some(key => !Object.hasOwn(limits, key)))
    throw new Error('Check the letter details.');
  const fields = {};
  for (const [key, limit] of Object.entries(limits)) {
    const value = details[key] || '';
    if (typeof value !== 'string' || value.length > limit || /[\x00-\x1f\x7f]/.test(value)) throw new Error('Check the letter details.');
    fields[key] = value.trim();
  }
  const missing = [];
  if (!fields.fullName) missing.push('your name');
  if (!fields.accountReference && (!fields.address || !/^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(fields.postcode)))
    missing.push('your account reference, or the property address and full postcode');
  const delivery = councilLetterDelivery(councilId, 'bill-comparison');
  if (missing.length) return {ready:false, missing, text:'', delivery};
  const facts = billComparisonFacts(result, COUNCILS[councilId].name);
  return {ready:true, missing, delivery, text:[
    `To ${COUNCILS[councilId].name} Council Tax team`, 'Subject: Please check the calculation on my Council Tax bill',
    `Name: ${fields.fullName}`, fields.accountReference && `Council Tax account: ${fields.accountReference}`,
    fields.address && `Property: ${fields.address}${fields.postcode ? ', ' + fields.postcode : ''}`,
    'Dear Council Tax team,', facts.query.replaceAll('Your entered charge', 'The charge entered from my bill')
      .replaceAll('You entered ', 'I entered ').replaceAll('Your entered ', 'My entered '),
    'Please reply with a breakdown of the charge and explain any correction needed. I can provide the bill and supporting evidence directly to you.',
    'Yours faithfully,', fields.fullName,
    `Where to send this: ${delivery.url}`, delivery.instructions
  ].filter(Boolean).join('\n\n')};
}
export function initBillCheck({root}) {
  const q = id => root.querySelector('#' + id), form = q('bill-check-form');
  const today = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  let initialised = false, openedHousehold = 'unknown', readGeneration = 0, currentResult = null, proposed = {}, lastLetter = '';
  const node = (tag, text = '') => {const item = document.createElement(tag); item.textContent = text; return item;};
  const input = (id, label, type = 'text', limit) => {
    const field = node('input'); field.id = id; field.type = type; if (limit) field.maxLength = limit;
    const caption = node('label', label); caption.htmlFor = id; return [caption, field];
  };
  const importRoot = q('bill-import-controls'), letterRoot = q('bill-letter-controls');
  let fileInput, importStatus, reviewList, reviewed, useDetails, letterOutput, letterStatus, letterFields, letterCopy, letterDownload, destination;
  function clearLetter() {
    lastLetter = ''; if (letterOutput) letterOutput.value = '';
    if (letterStatus) letterStatus.textContent = '';
    if (letterCopy) letterCopy.disabled = true;
    if (letterDownload) letterDownload.disabled = true;
    if (destination) destination.replaceChildren();
  }
  function invalidate() {
    currentResult = null; clearLetter();
    q('bill-check-result').hidden = true; q('bill-query').value = ''; q('bill-copy-status').textContent = '';
    q('bill-result-title').textContent = ''; q('bill-result-lines').replaceChildren(); q('bill-result-source').replaceChildren();
  }
  function clearImport() {
    readGeneration++; proposed = {};
    if (reviewList) reviewList.replaceChildren();
    if (reviewed) reviewed.checked = false;
    if (useDetails) useDetails.disabled = true;
    if (importStatus) importStatus.textContent = '';
  }
  function years() {
    clearImport();
    if (fileInput) fileInput.value = '';
    if (letterFields) for (const field of Object.values(letterFields)) field.value = '';
    const select = q('bill-year'); select.replaceChildren();
    for (const value of ['', ...Object.keys(COUNCILS[q('bill-council').value]?.annualCharges?.years || {})]) {
      const option = document.createElement('option'); option.value = value; option.textContent = value || 'Choose the year'; select.append(option);
    }
    select.value = ''; invalidate();
    const council = COUNCILS[q('bill-council').value], actions = q('bill-council-actions');
    actions.replaceChildren();
    if (!council) return;
    const note = document.createElement('p');
    note.textContent = 'No bill to compare yet? You can still use these council routes. Nothing is sent by Councilo.';
    actions.append(note);
    for (const [label, url] of [
      ['Single-person discount: council application route', council.householdGuidance.sources.single.url],
      ['Ask the council to check a charge', council.contact]
    ]) {
      const link = document.createElement('a'); link.textContent = label; link.href = url;
      link.className = 'button secondary'; link.target = '_blank'; link.rel = 'noopener noreferrer'; actions.append(link);
    }
  }
  q('bill-council').addEventListener('change', years);
  const edited = () => {invalidate(); clearImport(); if (fileInput) fileInput.value = '';};
  form.addEventListener('input', edited); form.addEventListener('change', edited);
  form.addEventListener('submit', event => {
    event.preventDefault(); invalidate(); q('bill-check-error').textContent = '';
    try {
      const councilId = q('bill-council').value;
      const input = {councilId, taxYear:q('bill-year').value, band:q('bill-band').value,
        from:q('bill-from').value, to:q('bill-to').value, chargePence:billChargePence(q('bill-charge').value),
        adjustment:q('bill-adjustment').value, comparisonConfirmed:q('bill-scope').checked};
      if (q('bill-proposed-from').value || q('bill-proposed-to').value)
        Object.assign(input, {proposedFrom:q('bill-proposed-from').value, proposedTo:q('bill-proposed-to').value});
      const result = compareCouncilTaxBill(input, COUNCILS[councilId], today());
      const facts = billComparisonFacts(result, COUNCILS[councilId].name), lines = q('bill-result-lines');
      q('bill-result-title').textContent = facts.title; lines.replaceChildren();
      const paragraph = text => {const p = document.createElement('p'); p.textContent = text; lines.append(p);};
      facts.lines.forEach(paragraph);
      if (q('bill-single-scenario').checked && result.singlePersonScenario) {
        const scenario = result.singlePersonScenario;
        paragraph(`If a ${scenario.percent}% single-person discount applies for this same period, the estimate would be ` +
          `${costMoney(scenario.estimatedPence)} — ${costMoney(scenario.savingPence)} less. This is a separate illustration, not an award or money owed.`);
      }
      if (q('bill-single-scenario').checked && !result.singlePersonScenario)
        paragraph('The comparison already includes the single-person discount. It has not been subtracted again.');
      const link = document.createElement('a'); link.href = result.source.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = result.source.label; q('bill-result-source').replaceChildren(link);
      q('bill-query').value = facts.query; q('bill-check-result').hidden = false;
      currentResult = result;
      q('bill-result-title').focus(); q('bill-result-title').scrollIntoView({block:'start'});
    } catch (error) {q('bill-check-error').textContent = error.message;}
  });
  q('bill-copy-query').addEventListener('click', async () => {
    if (q('bill-check-result').hidden || !q('bill-query').value) return;
    try {await navigator.clipboard.writeText(q('bill-query').value); q('bill-copy-status').textContent = 'Facts copied. Nothing has been sent.';}
    catch {q('bill-query').select(); q('bill-copy-status').textContent = 'Select and copy the facts above.';}
  });
  if (importRoot) {
    importRoot.append(node('h3', 'Read the details from a PDF bill (optional)'),
      node('p', 'The PDF is read on this device, not uploaded. Review the proposed values before using them. Scans need manual entry.'));
    const controls = input('bill-import-file', 'Choose a text PDF bill', 'file'); fileInput = controls[1];
    fileInput.accept = 'application/pdf,.pdf'; importRoot.append(...controls);
    importStatus = node('p'); importStatus.id = 'bill-import-status'; importStatus.role = 'status';
    reviewList = node('ul'); reviewList.id = 'bill-import-review';
    const confirm = input('bill-import-reviewed', 'I checked every proposed value against my bill.', 'checkbox'); reviewed = confirm[1];
    useDetails = node('button', 'Use these reviewed details'); useDetails.id = 'bill-import-use'; useDetails.type = 'button'; useDetails.disabled = true;
    importRoot.append(importStatus, reviewList, ...confirm, useDetails);
    const mapping = {taxYear:['bill-year','Tax year'], band:['bill-band','Band'], charge:['bill-charge','Charge for the period'],
      from:['bill-from','First day charged'], to:['bill-to','Last day charged'], accountReference:['bill-letter-reference','Account reference']};
    fileInput.addEventListener('change', async () => {
      clearImport(); const pending = readGeneration, councilId = q('bill-council').value;
      if (!fileInput.files?.[0]) return;
      importStatus.textContent = 'Reading locally…';
      try {
        const read = await readLocalBill(fileInput.files[0], {councilId});
        if (pending !== readGeneration || q('bill-council').value !== councilId) return;
        const result = billComparisonSuggestions(read.text, councilId); proposed = result.fields;
        if (proposed.taxYear && !COUNCILS[councilId]?.annualCharges?.years[proposed.taxYear]) delete proposed.taxYear;
        importStatus.textContent = result.warning;
        reviewList.replaceChildren(...Object.entries(proposed).map(([key,value]) => node('li', `${mapping[key][1]}: ${value}`)));
        useDetails.disabled = !Object.keys(proposed).length;
      } catch (error) {if (pending === readGeneration) importStatus.textContent = error.message;}
      finally {if (pending === readGeneration) fileInput.value = '';}
    });
    useDetails.addEventListener('click', () => {
      if (!reviewed.checked) {importStatus.textContent = 'Check the proposed values and tick the review box first.'; return;}
      invalidate();
      for (const id of ['bill-year','bill-band','bill-charge','bill-from','bill-to','bill-proposed-from','bill-proposed-to']) q(id).value = '';
      if (letterFields) for (const field of Object.values(letterFields)) field.value = '';
      q('bill-single-scenario').checked = false;
      for (const [key, value] of Object.entries(proposed)) {
        const target = key === 'accountReference' ? letterFields?.accountReference : q(mapping[key][0]);
        if (target) target.value = value;
      }
      q('bill-adjustment').value = 'unknown'; q('bill-scope').checked = false;
      clearImport(); importStatus.textContent = 'Reviewed values copied. Check the remaining fields, discount and charge-only confirmation before comparing.';
    });
  }
  if (letterRoot) {
    letterRoot.append(node('h3', 'Turn this comparison into a letter'),
      node('p', 'Add your details, review the letter, then send it through the council’s form yourself. These details stay in this open page.'));
    letterFields = {};
    for (const [key, id, label, limit] of [
      ['fullName','name','Your name',120], ['address','address','Property address (if no account reference)',300],
      ['postcode','postcode','Property postcode (if no account reference)',12], ['accountReference','reference','Council Tax account reference (if known)',30]
    ]) {
      const controls = input('bill-letter-' + id, label, 'text', limit); letterFields[key] = controls[1];
      controls[1].addEventListener('input', clearLetter); letterRoot.append(...controls);
    }
    const prepare = node('button', 'Prepare my letter'); prepare.id = 'bill-letter-prepare'; prepare.type = 'button'; prepare.className = 'button primary';
    letterStatus = node('p'); letterStatus.id = 'bill-letter-status'; letterStatus.role = 'status';
    const label = node('label', 'Your letter — not sent'); label.htmlFor = 'bill-letter-output';
    letterOutput = node('textarea'); letterOutput.id = 'bill-letter-output'; letterOutput.rows = 12; letterOutput.readOnly = true;
    destination = node('div'); destination.id = 'bill-letter-destination';
    prepare.addEventListener('click', () => {
      clearLetter(); destination.replaceChildren();
      try {
        const letter = buildComparisonLetter(currentResult, q('bill-council').value,
          Object.fromEntries(Object.entries(letterFields).map(([key, field]) => [key, field.value])));
        const link = node('a', letter.delivery.label); link.href = letter.delivery.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
        destination.append(node('h4', 'Where to send it'), node('p', letter.delivery.instructions), link);
        if (!letter.ready) {letterStatus.textContent = 'Letter not ready: add ' + letter.missing.join(' and ') + '.'; return;}
        lastLetter = letter.text; letterOutput.value = letter.text; letterCopy.disabled = false; letterDownload.disabled = false;
        letterStatus.textContent = 'Letter prepared. Check every detail before copying or downloading. Nothing has been sent.';
      } catch (error) {letterStatus.textContent = error.message;}
    });
    letterCopy = node('button', 'Copy my letter'); letterCopy.id = 'bill-letter-copy'; letterCopy.type = 'button'; letterCopy.disabled = true;
    letterCopy.addEventListener('click', async () => {
      if (!lastLetter) return;
      try {await navigator.clipboard.writeText(lastLetter); letterStatus.textContent = 'Letter copied. Nothing has been sent.';}
      catch {letterOutput.select(); letterStatus.textContent = 'Select and copy the letter above.';}
    });
    letterDownload = node('button', 'Download my letter (.txt)'); letterDownload.id = 'bill-letter-download'; letterDownload.type = 'button';
    letterDownload.disabled = true;
    letterDownload.addEventListener('click', () => {
      if (!lastLetter) return;
      const url = URL.createObjectURL(new Blob([lastLetter], {type:'text/plain;charset=utf-8'})), anchor = node('a');
      anchor.href = url; anchor.download = 'councilo-bill-query.txt'; document.body.append(anchor); anchor.click(); anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000); letterStatus.textContent = 'Letter downloaded. Keep the file private; nothing has been sent.';
    });
    letterRoot.append(prepare, letterStatus, label, letterOutput, letterCopy, letterDownload, destination);
  }
  function clear() {
    form.reset(); invalidate(); clearImport(); if (fileInput) fileInput.value = '';
    if (letterFields) for (const field of Object.values(letterFields)) field.value = '';
    q('bill-check-error').textContent = ''; initialised = false; openedHousehold = 'unknown';
  }
  return {
    open(context) {
      if (context !== undefined || !initialised) {
        const {councilId = '', household = 'unknown'} = context || {};
        const nextCouncil = Object.hasOwn(COUNCILS, councilId) ? councilId : '';
        if (initialised && nextCouncil !== q('bill-council').value) {
          const hasDraft = currentResult || importStatus?.textContent ||
            ['bill-year','bill-band','bill-charge','bill-from','bill-to','bill-proposed-from','bill-proposed-to']
              .some(id => q(id).value) || Object.values(letterFields || {}).some(field => field.value);
          if (hasDraft && !window.confirm(
            'Start a separate bill check for this council? Copy or download your current comparison and letter first if you want to keep them.'
          )) return false;
          clear();
        }
        if (!initialised) {
          q('bill-council').value = nextCouncil; years();
          q('bill-single-scenario').checked = household === 'one-adult'; initialised = true;
        } else if (household !== openedHousehold) {
          q('bill-single-scenario').checked = household === 'one-adult'; invalidate();
        }
        openedHousehold = household;
      }
      q('bill-check-title').focus(); q('bill-check-title').scrollIntoView({block:'start'});
      return true;
    },
    clear
  };
}
