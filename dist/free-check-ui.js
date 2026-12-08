import {FREE_CHECK_TOPICS, freeCheckFields, createFreeCheck} from './free-check-model.js';
import {adviceFor} from './free-check-advice.js';
import {encryptCaseFile, decryptCaseFile, MAX_PRIVATE_CASE_FILE_BYTES} from './private-case-file.js';
import {arrangementToday} from './arrangement-comparison.js';

const q = selector => document.querySelector(selector);
let result = null, lastDraft = '', dirty = false, changed = false, generation = 0;
let selectedCouncil = '', selectedTopic = '', letterScreen = 'questions';
const contacts = [
  ['fullName', 'Name', 120], ['address', 'Property address', 300],
  ['postcode', 'Postcode', 12], ['accountReference', 'My council tax account reference', 30]
];
const element = (tag, text = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
const option = (value, label) => {
  const node = element('option', label); node.value = value; return node;
};
function showLetterScreen(screen, notify = true, back = false) {
  if (!['questions', 'details', 'result'].includes(screen) || (screen === 'result' && !result) ||
      (screen === 'details' && (!selectedCouncil || !selectedTopic))) return false;
  letterScreen = screen;
  q('#letter-questions-screen').hidden = screen !== 'questions';
  q('#letter-details-screen').hidden = screen !== 'details';
  q('#free-form').hidden = screen === 'result';
  q('#free-result').hidden = screen !== 'result';
  q('#letter-progress').textContent = {questions: 'STEP 1 OF 3 · YOUR ANSWERS',
    details: 'STEP 2 OF 3 · YOUR DETAILS', result: 'STEP 3 OF 3 · YOUR LETTER'}[screen];
  q('#free-error').textContent = '';
  const title = q('#' + {questions: 'check-title', details: 'letter-details-title', result: 'result-title'}[screen]);
  title.focus(); title.scrollIntoView({block: 'start'});
  if (notify) window.dispatchEvent(new CustomEvent('borough-letter-screen', {detail: back ? {screen, back: true} : {screen}}));
  return true;
}
export function restoreLetterScreen(screen) {
  return showLetterScreen(screen, false);
}
function clearPasswords() {
  for (const id of ['save-passphrase', 'save-confirm', 'resume-passphrase']) q('#' + id).value = '';
}
function clearReview() {
  q('#draft-reviewed').checked = false;
  q('#save-consent').checked = false;
  clearPasswords();
}
function questions(values = {}) {
  q('#free-questions').replaceChildren();
  if (!selectedTopic) return;
  for (const field of freeCheckFields(selectedTopic)) {
    const label = element('label', field.label); label.className = 'field';
    const input = element(field.type === 'select' ? 'select' : 'input');
    input.id = 'answer-' + field.key; label.htmlFor = input.id;
    if (field.type === 'select') {
      input.append(option('', 'Not recorded / leave blank'));
      for (const [value, text] of field.options) input.append(option(value, text));
    } else {input.type = field.type; input.maxLength = 300;}
    input.value = values[field.key] || '';
    q('#free-questions').append(label, input);
  }
}
function inputData() {
  const fields = {};
  for (const field of freeCheckFields(selectedTopic)) fields[field.key] = q('#answer-' + field.key).value;
  for (const [key] of contacts) fields[key] = q('#contact-' + key).value.trim();
  return {council: selectedCouncil, topic: selectedTopic, fields};
}
function link(url, label) {
  const node = element('a', label);
  const parsed = new URL(url);
  if (!['https:', 'tel:'].includes(parsed.protocol)) return element('span', label);
  node.href = url;
  if (parsed.protocol === 'https:') {node.target = '_blank'; node.rel = 'noopener noreferrer';}
  return node;
}
function refreshEntryLink() {
  const url = new URL('./free-check.html', window.location?.href || 'https://borough.invalid/free-check.html');
  url.searchParams.set('topic', 'instalments');
  if (['newham', 'southwark'].includes(selectedCouncil)) url.searchParams.set('council', selectedCouncil);
  url.hash = 'check-title';
  q('#instalments-entry').href = url.href; q('#instalments-link').value = url.href;
}
function readEntryLink() {
  const query = new URL(window.location?.href || 'https://borough.invalid/free-check.html').searchParams;
  const council = query.getAll('council').length === 1 ? query.get('council') : '';
  const topic = query.getAll('topic').length === 1 ? query.get('topic') : '';
  selectedCouncil = ['newham', 'southwark'].includes(council) ? council : '';
  selectedTopic = topic === 'instalments' ? topic : '';
  q('#free-council').value = selectedCouncil; q('#free-topic').value = selectedTopic;
  if (selectedTopic) q('#entry-status').textContent = selectedCouncil
    ? '12-payment request selected. Answer what you can, then add your details.'
    : '12-payment request selected. Choose Newham or Southwark first. No account number is needed.';
  if (query.getAll('lang').length === 1 && query.get('lang') === 'bn') {
    q('#urgent-help').open = true; q('#bengali-help').open = true;
  }
  questions(); refreshEntryLink();
}
function showAdvice() {
  const council = selectedCouncil || 'newham';
  const topic = q('#help-kind').value === 'bereavement' ? 'bereavement' : selectedTopic;
  const cards = adviceFor(council, topic).filter(item => selectedCouncil || item.name === 'National Debtline' || item.name.includes('Cruse'));
  q('#advice-links').replaceChildren();
  const urgent = adviceFor(council, 'summons').find(item => item.name === 'National Debtline');
  q('#urgent-links').replaceChildren(link('tel:' + urgent.phone.replace(/\s/g, ''), `Call ${urgent.name}: ${urgent.phone}`),
    link(urgent.url, 'Check opening times'));
  q('#bengali-advice-call').href = 'tel:' + urgent.phone.replace(/\s/g, '');
  q('#bengali-advice-call').textContent = `National Debtline-এ ফোন করুন: ${urgent.phone}`;
  refreshEntryLink();
  for (const card of cards) {
    const article = element('article');
    article.append(element('h3', card.name), element('p', card.description),
      link('tel:' + card.phone.replace(/\s/g, ''), card.phone), link(card.url, 'Contact details and opening times'));
    q('#advice-links').append(article);
  }
}
function showResult(next, draft = next.draft) {
  generation++;
  result = next; lastDraft = next.draft; changed = false;
  q('#result-title').textContent = next.title;
  q('#result-summary').textContent = next.summary;
  q('#result-estimate').textContent = next.estimate
    ? `${new Intl.NumberFormat('en-GB', {style: 'currency', currency: 'GBP'}).format(next.estimate.pence / 100)} a year — ${next.estimate.label}`
    : '';
  q('#result-steps').replaceChildren(...next.nextSteps.map(text => element('li', text)));
  q('#source-status').textContent = next.current
    ? `Sources checked ${next.checked}; review due ${next.reviewAfter}. This is not a council decision.`
    : 'Some guidance needs a fresh check. Use the linked source or ask an adviser before relying on it.';
  q('#source-links').replaceChildren();
  for (const source of next.sources) {
    const item = element('li'); item.append(link(source.url, source.label)); q('#source-links').append(item);
  }
  q('#free-draft').value = draft; clearReview();
  const missing = next.missingDetails;
  q('#letter-incomplete').hidden = missing.length === 0;
  q('#letter-incomplete').textContent = missing.length
    ? `Incomplete preview — add ${missing.join('; ')} before copying or downloading. Use Edit my answers to fill the gaps.` : '';
  q('#download-letter').disabled = missing.length > 0; q('#copy-letter').disabled = missing.length > 0;
  q('#letter-delivery').replaceChildren(element('p', next.delivery.instructions), link(next.delivery.url, next.delivery.label));
  q('#free-error').textContent = ''; q('#letter-status').textContent = '';
  showLetterScreen('result');
}
function prepare() {
  if (result && q('#free-draft').value !== lastDraft &&
      !window.confirm('Replace your edited letter with a new draft? Download your wording first if you want to keep it.')) {
    showLetterScreen('result'); return;
  }
  try {showResult(createFreeCheck(inputData())); dirty = true;}
  catch (error) {q('#free-error').textContent = error.message; q('#free-error').focus();}
}
function resetResult() {
  generation++; result = null; lastDraft = ''; changed = false;
  q('#free-result').hidden = true; q('#free-draft').value = '';
  for (const id of ['result-title', 'result-summary', 'result-estimate', 'source-status', 'letter-incomplete', 'letter-status']) q('#' + id).textContent = '';
  for (const id of ['result-steps', 'source-links', 'letter-delivery']) q('#' + id).replaceChildren();
  q('#bill-proposals').replaceChildren(); q('#local-bill').value = '';
  q('#bill-status').textContent = ''; q('#free-error').textContent = '';
  q('#notice-date').value = ''; q('#notice-date-status').textContent = ''; q('#entry-status').textContent = '';
  for (const [key] of contacts) q('#contact-' + key).value = '';
  clearReview();
}
function download(body, filename, type) {
  const url = URL.createObjectURL(new Blob([body], {type}));
  const anchor = element('a'); anchor.href = url; anchor.download = filename;
  document.body.append(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function reviewedDraft() {
  if (!result || changed) throw new Error('Run the check again after changing your answers.');
  if (result.missingDetails.length) throw new Error('Complete the missing details before copying or downloading: ' + result.missingDetails.join('; '));
  const draft = q('#free-draft').value;
  if (!draft.trim() || draft.length > 12000 || !q('#draft-reviewed').checked)
    throw new Error('Check your letter, then tick the review box before copying or downloading.');
  return draft;
}
for (const topic of FREE_CHECK_TOPICS) q('#free-topic').append(option(topic.id, topic.label));
for (const [key, title, max] of contacts) {
  const label = element('label', title); label.className = 'field';
  const input = element('input'); input.id = 'contact-' + key; input.maxLength = max;
  input.type = 'text'; input.autocomplete = 'off'; label.append(input); q('#contact-fields').append(label);
}
q('#free-council').addEventListener('change', () => {
  if (dirty && !window.confirm('Start a separate check for this council? Download your current letter or case first to keep it.')) {
    q('#free-council').value = selectedCouncil; return;
  }
  selectedCouncil = q('#free-council').value;
  resetResult(); questions(); dirty = false; showAdvice(); showLetterScreen('questions');
});
q('#free-topic').addEventListener('change', () => {
  if (dirty && !window.confirm('Start a new problem? Download your current letter or case first to keep it.')) {
    q('#free-topic').value = selectedTopic; return;
  }
  selectedTopic = q('#free-topic').value;
  resetResult(); questions(); dirty = false; showAdvice(); showLetterScreen('questions');
});
q('#free-form').addEventListener('submit', event => {
  event.preventDefault();
  if (letterScreen !== 'questions') {prepare(); return;}
  try {createFreeCheck(inputData()); showLetterScreen('details');}
  catch (error) {q('#free-error').textContent = error.message; q('#free-error').focus();}
});
q('#letter-details-back').addEventListener('click', () => showLetterScreen('questions', true, true));
q('#letter-edit-answers').addEventListener('click', () => showLetterScreen('questions'));
for (const id of ['free-questions', 'contact-fields']) q('#' + id).addEventListener('input', () => {
  dirty = true; changed = true; generation++; clearReview();
  q('#letter-status').textContent = 'Answers changed. Update the letter before using it.';
});
q('#free-draft').addEventListener('input', () => {dirty = true; generation++; clearReview();});

q('#update-letter').addEventListener('click', prepare);
q('#help-kind').addEventListener('change', showAdvice);
q('#urgent-help-link').addEventListener('click', () => {q('#urgent-help').open = true;});
q('#bengali-help-link').addEventListener('click', () => {
  q('#urgent-help').open = true; q('#bengali-help').open = true;
});
q('#notice-date').addEventListener('input', () => {
  const value = q('#notice-date').value;
  const valid = /^20\d{2}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  q('#notice-date-status').textContent = !value ? '' : valid
    ? `Date you copied from your notice: ${value}. Check it against the original; no deadline has been calculated.`
    : 'Check the date on the original notice. No deadline has been calculated.';
  dirty = true;
});
q('#instalments-entry').addEventListener('click', event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  openPreparedCheck({council: selectedCouncil, topic: 'instalments'});
});
q('#copy-instalments-link').addEventListener('click', async () => {
  try {
    refreshEntryLink(); await navigator.clipboard.writeText(q('#instalments-link').value);
    q('#entry-copy-status').textContent = 'Direct link copied. No personal details are included.';
  } catch {q('#entry-copy-status').textContent = 'Copy is unavailable. Select and copy the direct link above.';}
});
q('#download-letter').addEventListener('click', () => {
  try {
    download(reviewedDraft(), 'councilo-letter-not-sent.txt', 'text/plain;charset=utf-8');
    q('#letter-status').textContent = 'Letter downloaded. Nothing has been sent to the council.';
  } catch (error) {q('#letter-status').textContent = error.message;}
});
q('#copy-letter').addEventListener('click', async () => {
  try {
    const draft = reviewedDraft(); await navigator.clipboard.writeText(draft);
    q('#letter-status').textContent = 'Copied. Your clipboard now contains the details in your letter. Nothing was sent.';
  } catch (error) {q('#letter-status').textContent = error.message || 'Copy failed. Download the letter instead.';}
});
q('#save-case').addEventListener('click', async () => {
  const token = generation;
  q('#save-case').disabled = true;
  try {
    if (!result || changed || !q('#save-consent').checked) throw new Error('Update the check and choose to save this case file first.');
    const passphrase = q('#save-passphrase').value;
    if (passphrase !== q('#save-confirm').value) throw new Error('The two passphrases do not match.');
    const input = inputData();
    const payload = {version: 1, councilId: input.council, topic: input.topic, fields: input.fields,
      draft: q('#free-draft').value, checkedAt: arrangementToday()};
    clearPasswords();
    const encrypted = await encryptCaseFile(payload, passphrase);
    if (token !== generation || !q('#save-consent').checked) throw new Error('The case changed. Check it and save a fresh copy.');
    download(JSON.stringify(encrypted), 'councilo-private-case.json', 'application/json');
    q('#save-status').textContent = 'Download started. Check the file exists before closing; keep its passphrase separately. No server copy exists.';
  } catch (error) {q('#save-status').textContent = error.message;}
  finally {clearPasswords(); q('#save-case').disabled = false;}
});
q('#resume-case').addEventListener('click', async () => {
  const token = generation;
  q('#resume-case').disabled = true;
  try {
    const file = q('#resume-file').files?.[0], passphrase = q('#resume-passphrase').value;
    if (!file || file.size > MAX_PRIVATE_CASE_FILE_BYTES) throw new Error('Choose an encrypted Councilo case file smaller than 100 KB.');
    clearPasswords();
    const payload = await decryptCaseFile(JSON.parse(await file.text()), passphrase);
    if (token !== generation) throw new Error('The open case changed while unlocking. Try again.');
    const checked = createFreeCheck({council: payload.councilId, topic: payload.topic, fields: payload.fields});
    if (dirty && !window.confirm('Replace this unsaved check with the case file? Cancel to keep working here.')) return;
    resetResult(); selectedCouncil = payload.councilId; selectedTopic = payload.topic;
    q('#free-council').value = selectedCouncil; q('#free-topic').value = selectedTopic;
    questions(payload.fields);
    for (const [key] of contacts) q('#contact-' + key).value = payload.fields[key] || '';
    showResult(checked, payload.draft); showAdvice(); dirty = false;
    q('#resume-status').textContent = `Opened a saved case from ${payload.checkedAt}. Review its facts and current guidance before using the letter.`;
  } catch (error) {
    q('#resume-status').textContent = error instanceof SyntaxError
      ? 'This is not a valid encrypted Councilo case file. Your current check has not changed.' : error.message;
  } finally {clearPasswords(); q('#resume-file').value = ''; q('#resume-case').disabled = false;}
});
q('#local-bill').addEventListener('change', async () => {
  const file = q('#local-bill').files?.[0], token = ++generation, councilId = selectedCouncil;
  q('#bill-proposals').replaceChildren();
  if (!file) return;
  q('#bill-status').textContent = 'Reading this PDF on your device. Nothing is uploaded.';
  try {
    const {readLocalBill} = await import('./free-check-bill.js');
    const bill = await readLocalBill(file, {councilId});
    if (token !== generation) return;
    q('#bill-status').textContent = bill.warning;
    const previewLabel = element('label', 'Text read from the PDF — check against the original'); previewLabel.className = 'field';
    const preview = element('textarea'); preview.readOnly = true; preview.value = bill.text; preview.rows = 5; previewLabel.append(preview);
    q('#bill-proposals').append(previewLabel);
    const proposals = Object.entries(bill.suggestions);
    for (const [key, value] of proposals) q('#bill-proposals').append(element('p', `${key === 'postcode' ? 'Postcode' : 'Account reference'}: ${value}`));
    if (!proposals.length) return;
    const review = element('label', 'I checked these suggested details against my bill.'); review.className = 'checkbox-field';
    const checkbox = element('input'); checkbox.type = 'checkbox'; review.prepend(checkbox);
    const apply = element('button', 'Use checked details in empty fields'); apply.type = 'button'; apply.className = 'button secondary';
    apply.addEventListener('click', () => {
      if (!checkbox.checked || token !== generation) {
        q('#bill-status').textContent = 'Review this bill again before using its details.'; return;
      }
      for (const [key, value] of proposals) if (!q('#contact-' + key).value) q('#contact-' + key).value = value;
      dirty = true; changed = true; generation++; clearReview();
      q('#bill-proposals').replaceChildren();
      q('#bill-status').textContent = 'Empty fields filled. Check the details, then update your letter.';
    });
    q('#bill-proposals').append(review, apply);
  } catch (error) {if (token === generation) q('#bill-status').textContent = error.message;}
  finally {if (token === generation) q('#local-bill').value = '';}
});
export function confirmClearLetter() {
  return !dirty || window.confirm('Clear this letter? Download your case first if you want to keep it.');
}
export function clearLetter() {
  resetResult(); selectedCouncil = ''; selectedTopic = ''; q('#free-form').reset(); questions(); dirty = false;
  q('#resume-file').value = ''; q('#resume-status').textContent = ''; q('#save-status').textContent = '';
  showAdvice(); showLetterScreen('questions');
}
q('#clear-case').addEventListener('click', () => {
  if (confirmClearLetter()) clearLetter();
});
window.addEventListener('beforeunload', event => {
  if (dirty) {event.preventDefault(); event.returnValue = '';}
});
readEntryLink(); showAdvice(); showLetterScreen('questions');
export function openPreparedCheck({council, topic, helper = false}) {
  if (!FREE_CHECK_TOPICS.some(item => item.id === topic)) return false;
  if (dirty && !window.confirm('Open a different letter? Download your current letter or case first to keep it.')) return false;
  selectedCouncil = ['newham', 'southwark'].includes(council) ? council : '';
  selectedTopic = topic; resetResult(); dirty = false;
  q('#free-council').value = selectedCouncil; q('#free-topic').value = selectedTopic;
  q('#helper-letter-note').hidden = !helper;
  q('#helper-letter-note').textContent = helper
    ? 'Help the resident check this draft. It uses their voice; they must review it. Helping does not give permission to act for them.' : '';
  questions(); showAdvice(); showLetterScreen('questions'); return true;
}
