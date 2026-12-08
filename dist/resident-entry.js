import {readResidentSession, saveResidentSession, clearResidentSession, readDevicePlan, saveDevicePlan, forgetDevicePlan} from './resident-session.js';
import {MOMENTS} from './resident-moments.js';
import {lookupCouncil, POSTCODE_SOURCE} from './council-postcode.js';

const q = selector => document.querySelector(selector);
const councils = {newham: 'Newham', southwark: 'Southwark'};
let language = 'en', languageModule, languageRequest = 0;
const translatedNodes = new WeakMap();
const t = value => languageModule?.residentText(value, language) || value;
function applyLanguage() {
  if (document.documentElement) document.documentElement.lang = language === 'bn' ? 'bn' : 'en-GB';
  for (const element of document.querySelectorAll?.('h1,h2,h3,button,summary,label,p,a,option') || []) {
    if (element.closest?.('#bill-check-screen, #legacy-check, #specialist-tools-screen')) continue;
    for (const child of element.childNodes || []) {
      if (child.nodeType !== 3 || !child.textContent.trim()) continue;
      let saved = translatedNodes.get(child);
      if (!saved || saved.last !== child.textContent) saved = {original:child.textContent};
      saved.last = t(saved.original.trim()); child.textContent = saved.last; translatedNodes.set(child, saved);
    }
  }
  q('#language-note').hidden = language !== 'bn';
  q('#language-note').textContent = language === 'bn' ? languageModule.BENGALI_TRANSLATION_NOTE : '';
  q('#download-plan-pdf').textContent = t(language === 'bn' ? 'Download English plan (PDF)' : 'Download my plan (PDF)');
}
async function setLanguage(value) {
  const request = ++languageRequest;
  try {
    const module = await import('./resident-language.js');
    if (request !== languageRequest) return;
    languageModule = module; language = value === 'bn' ? 'bn' : 'en';
    moments(); if (currentScreen === 'plan' && plan) await renderPlan(false); applyLanguage();
  } catch {q('#language-note').hidden = false; q('#language-note').textContent = 'Translation could not load. Your answers are still here.';}
}

const screens = ['moment', 'council', 'context', 'household', 'money', 'plan'];
const titles = {moment: 'moment-title', council: 'postcode-title', context:'context-title',
  household: 'household-title', money: 'money-title', plan: 'resident-plan-title'};
const savedDevice = readDevicePlan(), tabSession = readResidentSession();
const matchingDevice = savedDevice && (!tabSession ||
  Object.entries(tabSession.answers).every(([key,value]) => savedDevice.answers[key] === value));
const restoredSession = tabSession || (savedDevice
  ? {answers:savedDevice.answers, screen:'plan', navigation:{id:`${Date.now()}-${Math.random()}`, index:0, screens:['moment']}}
  : null);
if (matchingDevice && tabSession) Object.assign(restoredSession.answers,
  {moveDate:savedDevice.answers.moveDate, printedDeadline:savedDevice.answers.printedDeadline});
let state = restoredSession?.answers || {moment: '', council: '', household: 'unknown', moneyTight: 'unknown', helper: false};
let plan, planReturn, legacy, billCheck, specialistTools, generation = 0, currentScreen = 'moment';
let postcodeDraft = '', councilMatch = '', oldAddress = '', contextMoment = '';
let sessionEnabled = true;
let deviceEnabled = !!savedDevice, completedSteps = matchingDevice ? savedDevice.completed : [], deviceSignature = JSON.stringify(state);
q('#remember-device').checked = deviceEnabled;
if (matchingDevice) q('#plan-calendar-date').value = savedDevice.checkDate;
function deviceNotice(message) {
  q('#device-plan-banner').hidden = !deviceEnabled; q('#device-plan-message').textContent = message;
}
deviceNotice('Your saved plan is on this device. It is visible to anyone using this browser.');
function keepDevicePlan() {
  if (!deviceEnabled || currentScreen !== 'plan' || !plan) return;
  const signature = JSON.stringify(state);
  if (signature !== deviceSignature) completedSteps = [];
  deviceSignature = signature;
  const saved = saveDevicePlan({answers:state, completed:completedSteps, checkDate:q('#plan-calendar-date').value}, true);
  q('#device-save-status').textContent = saved ? 'Saved on this device. Your ticks do not confirm anything was sent to a council.'
    : 'Could not save on this device. Keep this page open or download the PDF.';
  if (saved) deviceNotice('Plan saved on this device until you choose Forget this device.');
}
function forgetSavedPlan() {
  if (!forgetDevicePlan()) {
    q('#remember-device').checked = deviceEnabled;
    q('#device-save-status').textContent = 'Could not remove the saved copy. Clear this site’s browser data.'; return false;
  }
  clearResidentSession(); sessionEnabled = false; deviceEnabled = false; completedSteps = []; q('#remember-device').checked = false;
  deviceNotice(''); q('#device-save-status').textContent = 'Saved copy removed. This open page still contains your current answers.'; return true;
}
const navigationId = restoredSession?.navigation.id || `${Date.now()}-${Math.random()}`;
let navigationIndex = restoredSession?.navigation.index || 0;
const navigation = restoredSession?.navigation.screens.map(screen => ({screen})) || [{screen: 'moment'}];
function keepProgress() {
  keepDevicePlan();
  if (!sessionEnabled) {q('#session-progress-note').textContent = 'Saved copies removed. These answers remain only on this open page.'; return;}
  const saved = saveResidentSession({answers:state, screen:currentScreen,
    navigation:{id:navigationId, index:navigationIndex, screens:navigation.map(entry => entry.screen)}});
  q('#session-progress-note').textContent = saved
    ? 'Your plan answers survive a refresh in this tab for up to 24 hours. Start again clears them. Names, letters and typed descriptions are not saved.'
    : 'This browser could not keep your answers through a refresh. Download your steps before leaving.';
}
function recordNavigation(entry, replace = false) {
  if (!replace && JSON.stringify(navigation[navigationIndex]) === JSON.stringify(entry)) return;
  if (!replace) {navigationIndex++; navigation.splice(navigationIndex);}
  navigation[navigationIndex] = entry;
  window.history[replace ? 'replaceState' : 'pushState']({borough: navigationId, index: navigationIndex}, '');
}
function restoreNavigation(entry) {
  generation++; q('#resident-journey').inert = false;
  currentScreen = entry.screen;
  q('#resident-journey').hidden = !!(entry.letter || entry.bill || entry.tools);
  q('#legacy-check').hidden = !entry.letter;
  q('#bill-check-screen').hidden = !entry.bill;
  q('#specialist-tools-screen').hidden = !entry.tools;
  if (entry.tools) {specialistTools?.open();}
  else if (entry.bill) {billCheck?.open();}
  else if (entry.letter) {
    if (legacy?.restoreLetterScreen?.(entry.letter) === false) {
      legacy.restoreLetterScreen('questions'); recordNavigation({...entry, letter: 'questions'}, true);
    }
    q('#return-to-plan').textContent = entry.screen === 'plan' ? 'Back to my steps' : 'Back to my questions';
    if (entry.section) {q('#' + entry.section).open = true; q('#' + entry.section).scrollIntoView();}
  } else {
    if (entry.screen === 'council') q('#resident-postcode').value = postcodeDraft;
    if (entry.screen === 'context') contextScreen(false);
    else show(entry.screen, false);
  }
}
window.addEventListener('popstate', event => {
  if (event.state?.borough !== navigationId || !Number.isInteger(event.state.index)) return;
  navigationIndex = event.state.index;
  const entry = navigation[navigationIndex];
  if (!entry) {navigationIndex = 0; recordNavigation({screen: 'moment'}, true);}
  restoreNavigation(entry || {screen: 'moment'});
});
window.addEventListener('borough-letter-screen', event => {
  if (!navigation[navigationIndex]?.letter || !['questions', 'details', 'result'].includes(event.detail?.screen)) return;
  if (event.detail.back && navigationIndex > 0) {window.history.back(); return;}
  recordNavigation({screen: currentScreen, letter: event.detail.screen});
});
recordNavigation(navigation[navigationIndex], true);
window.history.scrollRestoration = 'manual';
let householdDescription = '', analysedDescription = '';
const adultLabels = {one: 'one adult', multiple: 'two or more adults', unknown: 'adult count unsure'};
const studentLabels = {none: 'no full-time students', all: 'all adults are full-time students',
  some: 'some adults are full-time students', unknown: 'student status unsure'};
let postcodeSource = POSTCODE_SOURCE;
const node = (tag, text = '') => {const value = document.createElement(tag); value.textContent = t(text); return value;};
const error = message => {q('#resident-error').textContent = message;};
function show(screen, record = true) {
  if (record) recordNavigation({screen});
  currentScreen = screen;
  for (const name of screens) q(`#${name}-screen`).hidden = name !== screen;
  q('#resident-back').hidden = navigationIndex === 0;
  q('#resident-restart').hidden = screen === 'moment';
  q('#matched-council').hidden = !state.council || ['moment', 'council'].includes(screen);
  q('#matched-council').textContent = councilMatch || (state.council ? `${councils[state.council]} Council — selected by you` : '');
  error(''); q('#' + titles[screen]).focus();
  if (screen === 'plan') q('#resident-plan-title').scrollIntoView({block: 'start'});
  if (state.moment) keepProgress();
  applyLanguage();
}
function choice(label, action) {
  const button = node('button', label); button.type = 'button'; button.className = 'button secondary';
  button.addEventListener('click', action); return button;
}
function safeLink(url, label) {
  const link = node('a', label), parsed = new URL(url);
  if (!['https:', 'tel:'].includes(parsed.protocol)) throw new Error('This link is unavailable.');
  link.href = parsed.href;
  if (parsed.protocol === 'https:') {link.target = '_blank'; link.rel = 'noopener noreferrer';}
  return link;
}
function helperMoment(id, label) {
  if (!state.helper || id === 'death-care') return label;
  return {'before-moving': 'They are moving soon', 'mid-move': 'They are mid-move', 'just-moved': 'They just moved',
    settled: 'They already live here', changed: 'Something changed for them', 'cannot-pay': 'They cannot pay', chased: 'They are being chased',
    'death-care': 'Someone died or needs care'}[id];
}
function chooseMoment(item, careKind = 'unknown') {
  if (state.moment !== item.id || state.careKind !== careKind) {
    state.council = ''; postcodeDraft = ''; councilMatch = ''; plan = null; oldAddress = ''; contextMoment = '';
    Object.assign(state, {moveDate:'', printedDeadline:'', previousCouncil:'', changeKind:'other', chaseStage:'unknown', careKind});
    q('#plan-calendar-date').value = '';
  }
  state.moment = item.id; councilScreen();
}
function moments() {
  q('#moment-title').textContent = state.helper ? "What's happening for them?" : "What's happening?";
  const options = MOMENTS.map(item => choice(item.id === 'death-care' ? 'Someone has died' : helperMoment(item.id, item.label),
    () => chooseMoment(item, item.id === 'death-care' ? 'bereavement' : 'unknown')));
  options.push(choice('Someone needs care', () => chooseMoment({id:'death-care'}, 'care')));
  q('#moment-options').replaceChildren(...options);
}
function councilScreen(record = true) {
  const moving = ['before-moving', 'mid-move'].includes(state.moment);
  q('#postcode-title').textContent = moving ? "What's the new home's postcode?" : "What's the home's postcode?";
  q('#postcode-context').textContent = moving
    ? 'Enter the full postcode of the new home. We will match it against the official postcode directory.'
    : 'Enter the full postcode. We will match it against the official postcode directory; no account number is needed.';
  q('#resident-postcode').value = postcodeDraft; q('#postcode-status').textContent = ''; q('#council-options').hidden = true;
  show('council', record);
}
function councilChoices(lookup) {
  q('#council-options').hidden = false;
  const candidates = lookup?.councils || [];
  q('#postcode-status').textContent = lookup?.status === 'suggested'
    ? `This sector may be in ${councils[candidates[0]]}. Confirm the council for the property.`
    : lookup?.status === 'ambiguous' ? 'This sector crosses council boundaries. Which council bills the property?'
      : 'We cannot identify the council reliably here. Choose it if known, or get help finding it.';
  q('#council-options').replaceChildren(...Object.entries(councils).map(([id, label]) => choice(label, () => {
    generation++;
    if (state.council !== id) q('#plan-calendar-date').value = '';
    state.council = id; councilMatch = `${label} Council — selected by you`; plan = null; afterCouncil();
  })), choice('Somewhere else / not sure', () => {generation++; state.council = ''; councilMatch = ''; q('#plan-calendar-date').value = ''; renderPlan();}));
}
function afterCouncil(record = true) {
  if (['before-moving', 'mid-move', 'just-moved', 'changed', 'chased'].includes(state.moment) ||
      (state.moment === 'death-care' && !['bereavement', 'care'].includes(state.careKind))) {contextScreen(record); return;}
  if (state.moment === 'death-care') {renderPlan(record); return;}
  householdScreen(record);
}
function contextScreen(record = true) {
  const moving = ['before-moving', 'mid-move', 'just-moved'].includes(state.moment);
  q('#context-title').textContent = moving ? 'About the move' : state.moment === 'chased' ? 'About the notice'
    : state.moment === 'changed' ? 'What has changed?' : 'What help is needed?';
  q('#moving-context').hidden = !moving; q('#chase-context').hidden = state.moment !== 'chased';
  q('#change-context').hidden = state.moment !== 'changed'; q('#care-context').hidden = state.moment !== 'death-care';
  if (contextMoment !== state.moment) {
    for (const [id, key, fallback] of [['move-date','moveDate',''], ['previous-council','previousCouncil',''],
      ['chase-stage','chaseStage','unknown'], ['printed-deadline','printedDeadline',''],
      ['change-kind','changeKind','other'], ['care-kind','careKind','unknown']]) q('#' + id).value = state[key] || fallback;
    q('#old-address').value = oldAddress; contextMoment = state.moment;
  }
  show('context', record);
}
function householdScreen(record = true) {
  q('#household-title').textContent = state.helper ? 'Who lives with them?' : 'Who lives there?';
  const entries = [
    ['one-adult', '', 'One adult, not a full-time student'],
    ['one-adult', 'single-parent', state.helper ? 'They are a single parent; children under 18' : 'Me and my children under 18'],
    ['multiple-adults', '', 'Two or more adults, none full-time students'],
    ['students', 'student', 'All adults are full-time students'], ['mixed-students', 'student', 'Students and other adults'],
    ...(state.moment === 'changed' ? [['flatshare', 'flatmate-left', 'A flatmate left; I’m unsure who should be billed']] : []),
    ['unknown', '', 'Something else / not sure']
  ];
  q('#household-options').replaceChildren(...entries.map(([household, situation, label]) => choice(label, () => {
    householdDescription = ''; q('#money-household-summary').textContent = '';
    state.household = household; state.situation = situation || 'unknown';
    q('#household-current').textContent = `Selected: ${label}`;
    q('#money-title').textContent = state.helper ? 'Is money tight for them?' : 'Is money tight?'; show('money');
  })));
  show('household', record);
}
const validContextDay = value => value === '' || (/^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value);
q('#context-form').addEventListener('submit', event => {
  event.preventDefault();
  if (['before-moving', 'mid-move', 'just-moved'].includes(state.moment)) {
    const date = q('#move-date').value, address = q('#old-address').value.trim(), previous = q('#previous-council').value;
    if (!validContextDay(date) || address.length > 300 || /[\x00-\x1f\x7f]/.test(address.replace(/\r?\n/g,' ')) ||
        !['','newham','southwark','other'].includes(previous)) {error('Check the moving date, old address and council, or leave them blank.'); return;}
    state.moveDate = date; oldAddress = address; state.previousCouncil = previous;
  } else if (state.moment === 'chased') {
    const stage = q('#chase-stage').value, date = q('#printed-deadline').value;
    if (!['reminder','final','summons','enforcement','unknown'].includes(stage) || !validContextDay(date)) {
      error('Choose the notice you received and check its printed date, or leave the date blank.'); return;
    }
    state.chaseStage = stage; state.printedDeadline = date;
  } else if (state.moment === 'changed') {
    const kind = q('#change-kind').value;
    if (!['flatmate-left','flatmate-joined','student','income','other'].includes(kind)) {error('Choose what changed, or something else.'); return;}
    state.changeKind = kind;
  } else if (state.moment === 'death-care') {
    const kind = q('#care-kind').value;
    if (!['bereavement','care','unknown'].includes(kind)) {error('Choose which help is needed, or not sure.'); return;}
    state.careKind = kind;
  }
  if (['chased','death-care'].includes(state.moment)) renderPlan(); else householdScreen();
});
let inferenceRequest = 0;
async function inferDescription() {
  q('#household-current').textContent = ''; q('#money-household-summary').textContent = ''; error('');
  const description = q('#household-description').value.trim(), pending = ++inferenceRequest, screen = currentScreen, request = generation;
  let inferred = {adults:'', students:''};
  if (description) {
    try {const {inferHousehold} = await import('./household-inference.js'); inferred = inferHousehold(description);}
    catch {
      if (pending === inferenceRequest && request === generation && screen === currentScreen)
        error('The household check could not load. Your description is still here. Try again.');
      return false;
    }
  }
  if (pending !== inferenceRequest || request !== generation || screen !== currentScreen) return false;
  analysedDescription = description;
  q('#household-adult-count').value = inferred.adults;
  q('#household-student-status').value = inferred.students;
  q('#household-adult-count').disabled = !analysedDescription;
  q('#household-student-status').disabled = !analysedDescription;
  q('#household-adult-question').hidden = !analysedDescription || !!inferred.adults;
  q('#household-student-question').hidden = !analysedDescription || !!inferred.students;
  q('#household-edit-inference').hidden = !inferred.adults && !inferred.students;
  const understood = [adultLabels[inferred.adults], studentLabels[inferred.students]].filter(Boolean);
  q('#household-inference-summary').textContent = !analysedDescription ? '' : understood.length
    ? `From your description: ${understood.join('; ')}.${!inferred.adults || !inferred.students ? ' Fill in only the missing detail below.' : ''}`
    : 'I could not reliably pick out the adult count or student status. Choose them below, or choose “Not sure”.';
  if (inferred.adults === 'one' && /\bkids\b/i.test(description))
    q('#household-inference-summary').textContent += ' If any of your children are 18 or older, change the adult count below.';
  return true;
}
q('#household-description').addEventListener('input', inferDescription);
q('#household-edit-inference').addEventListener('click', () => {
  q('#household-adult-question').hidden = false; q('#household-student-question').hidden = false;
  q('#household-adult-count').focus();
});
for (const id of ['household-adult-count', 'household-student-status']) q('#' + id).addEventListener('change', () => {
  q('#household-inference-summary').textContent = 'Using the household details you selected below.';
});
q('#household-description-form').addEventListener('submit', async event => {
  event.preventDefault();
  const description = q('#household-description').value.trim();
  if (description !== analysedDescription && !await inferDescription()) return;
  const adults = q('#household-adult-count').value, students = q('#household-student-status').value;
  if (!description || description.length > 500 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(description)) {
    error('Describe who lives there in 500 characters or fewer.'); q('#household-description').focus(); return;
  }
  if (!['one', 'multiple', 'unknown'].includes(adults) || !['none', 'all', 'some', 'unknown'].includes(students)) {
    error('Answer the remaining household question, or choose “Not sure”.'); return;
  }
  if (adults === 'one' && students === 'some') {
    error('For one adult, choose whether that person is a full-time student, or choose “Not sure”.');
    q('#household-student-status').focus(); return;
  }
  // Infer household facts only; the plan still makes no eligibility decision.
  state.household = students === 'all' ? 'students' : students === 'some' ? 'mixed-students'
    : students === 'none' && adults === 'one' ? 'one-adult'
      : students === 'none' && adults === 'multiple' ? 'multiple-adults' : 'unknown';
  state.situation = 'unknown'; householdDescription = description;
  q('#money-household-summary').textContent = `${adultLabels[adults]}; ${studentLabels[students]}. Use Back to change this.`;
  q('#household-current').textContent = `Your household: ${adultLabels[adults]}; ${studentLabels[students]}. ${description}`;
  q('#money-title').textContent = state.helper ? 'Is money tight for them?' : 'Is money tight?'; show('money');
});
async function renderPlan(record = true) {
  const pending = ++generation, answers = {...state};
  try {
    const [{buildResidentPlan}, returns] = await Promise.all([import('./resident-plan.js'), import('./resident-plan-return.js')]);
    if (pending !== generation) return;
    planReturn = returns; plan = buildResidentPlan(answers);
    const viewPlan = languageModule?.translateResidentPlan(plan, language) || plan;
    if (deviceEnabled && JSON.stringify(state) !== deviceSignature) {
      completedSteps = []; deviceSignature = JSON.stringify(state);
    }
    q('#resident-plan-title').textContent = state.helper ? 'What they can do next' : 'What to do next';
    const moment = MOMENTS.find(item => item.id === state.moment);
    const momentLabel = state.moment === 'death-care'
      ? state.careKind === 'care' ? 'Someone needs care' : 'Someone has died' : moment.label;
    q('#resident-plan-context').textContent = state.council
      ? `${councils[state.council]} · ${helperMoment(moment.id, momentLabel)}. Start with step 1; each button opens the named service.`
      : 'First find the council for the property, or speak to an adviser. We have not matched a council yet.';
    if (language === 'bn') q('#resident-plan-context').textContent =
      languageModule.residentPlanContext(councils[state.council], state.moment, state.careKind, state.helper, language);
    q('#plan-household-description').hidden = !householdDescription;
    q('#plan-household-description').textContent = householdDescription
      ? `Your household: ${householdDescription}. Use Back to change the household details if needed.` : '';
    q('#plan-entered-dates').hidden = !viewPlan.context?.length;
    q('#plan-entered-dates').textContent = (viewPlan.context || []).join(' ');
    q('#plan-old-address').hidden = !oldAddress;
    q('#plan-old-address').textContent = oldAddress ? `Old home: ${oldAddress}. Kept only on this open page.` : '';
    q('#resident-plan-steps').replaceChildren(...viewPlan.steps.map(step => {
      const item = node('li'); item.append(node('strong', step.title), node('p', step.detail));
      const action = step.action.kind === 'bill-check' ? choice(step.action.label, openBillCheck)
        : step.action.kind === 'bereavement-support' ? choice(step.action.label, () => openSpecialistTools('bereavement'))
          : step.action.url ? safeLink(step.action.url, step.action.label)
          : choice(step.action.label, () => openLegacy(step.action.topic));
      action.className = 'button secondary'; item.append(action);
      if (deviceEnabled) {
        const label = node('label', ' I have done this step'), checkbox = node('input'); checkbox.type = 'checkbox';
        checkbox.checked = completedSteps.includes(step.id);
        checkbox.addEventListener('change', () => {
          completedSteps = completedSteps.filter(id => id !== step.id); if (checkbox.checked) completedSteps.push(step.id); keepDevicePlan();
        }); label.append(checkbox); item.append(label);
      }
      return item;
    }));
    const related = viewPlan.related || [];
    q('#resident-related').hidden = !related.length;
    q('#resident-related').replaceChildren(...related.slice(0, 1).map(item => {
      const card = node('section'); card.append(node('strong', item.title), node('p', item.detail), safeLink(item.action.url, item.action.label));
      return card;
    }));
    q('#plan-caveats').replaceChildren(...(viewPlan.caveats || []).map(text => node('li', text)));
    if (postcodeSource.limitation) q('#plan-caveats').append(node('li', postcodeSource.limitation));
    q('#plan-freshness').textContent = `Council guidance last checked: ${plan.checked || 'date not recorded'}. ` +
      'The links below are the sources for these steps.';
    q('#plan-sources').replaceChildren(...(viewPlan.sources || []).map(source => {
      const item = node('li'); item.append(safeLink(source.url, source.label || source.title || 'Council guidance')); return item;
    }));
    const credit = node('li', postcodeSource.attribution + ' ');
    credit.append(safeLink(postcodeSource.url, postcodeSource.title)); q('#plan-sources').append(credit);
    q('#plan-return-link').value = planReturn.createPlanReturnURL(location.href, state);
    q('#email-plan-link').href = planReturn.createPlanMailto({base: location.href, ...state});
    q('#plan-return-status').textContent = '';
    q('#plan-explanation').open = false; q('#plan-return-options').open = false; show('plan', record);
  } catch (failure) {if (pending === generation) error(failure.message);}
}
async function openSpecialistTools(topic) {
  const targetTopic = ['payment','band','complaint','property','disability','message','bereavement','care-leaver'].includes(topic) ? topic : undefined;
  const pending = ++generation;
  try {
    const module = await import('./resident-tools.js');
    if (pending !== generation) return;
    specialistTools ||= module.initResidentTools({root:q('#specialist-tools-screen'), onBack:()=>window.history.back()});
    q('#resident-journey').hidden = true; q('#legacy-check').hidden = true; q('#bill-check-screen').hidden = true;
    q('#specialist-tools-screen').hidden = false; recordNavigation({screen:currentScreen, tools:targetTopic || true});
    specialistTools.open({councilId:state.council, topic:targetTopic});
  } catch {if (pending === generation) error('These tools could not open. Your answers are still here. Try again.');}
}
async function openBillCheck() {
  const pending = ++generation, answers = {...state};
  try {
    const module = await import('./bill-check-ui.js');
    if (pending !== generation) return;
    billCheck ||= module.initBillCheck({root:q('#bill-check-screen')});
    if (billCheck.open({councilId:answers.council, household:answers.household}) === false) return;
    q('#resident-journey').hidden = true; q('#legacy-check').hidden = true; q('#bill-check-screen').hidden = false;
    q('#specialist-tools-screen').hidden = true;
    recordNavigation({screen:currentScreen, bill:true});
    billCheck.open();
  } catch {if (pending === generation) error('The bill comparison could not open. Your answers are still here. Try again.');}
}
async function openLegacy(topic, section, replace = false) {
  const pending = ++generation, answers = {...state};
  try {
    legacy ||= await import('./free-check-ui.js');
    if (pending !== generation) return;
    if (topic && !legacy.openPreparedCheck({council: answers.council, topic, helper: answers.helper})) return;
    q('#return-to-plan').textContent = currentScreen === 'plan' ? 'Back to my steps' : 'Back to my questions';
    legacy.restoreLetterScreen?.('questions');
    q('#resident-journey').hidden = true; q('#legacy-check').hidden = false; q('#bill-check-screen').hidden = true;
    q('#specialist-tools-screen').hidden = true;
    recordNavigation({screen: currentScreen, letter: 'questions', ...(section ? {section} : {})}, replace);
    q('#helper-letter-note').hidden = !state.helper;
    if (section) {
      q('#' + section).open = true;
      if (section === 'urgent-help' || section === 'bengali-help') q('#urgent-help').open = true;
      if (section === 'bengali-help') q('#bengali-help').open = true;
      q('#' + section).scrollIntoView();
    } else {q('#check-title').focus(); q('#check-title').scrollIntoView({block: 'start'});}
  } catch {if (pending === generation) error('The letter tools could not open. Your plan is still here. Try again.');}
}
q('#postcode-form').addEventListener('submit', async event => {
  event.preventDefault(); const pending = ++generation;
  postcodeDraft = q('#resident-postcode').value;
  const lookup = lookupCouncil(postcodeDraft);
  q('#council-options').hidden = true;
  if (lookup.status === 'invalid') {q('#postcode-status').textContent = 'Check the postcode or choose “I don’t know”.'; return;}
  q('#postcode-status').textContent = 'Matching the full postcode…';
  try {
    const {lookupExactCouncil} = await import('./council-postcode-exact.js');
    if (pending !== generation) return;
    const exact = lookupExactCouncil(postcodeDraft);
    postcodeSource = exact.source || POSTCODE_SOURCE;
    if (exact.status === 'matched' && councils[exact.council]) {
      if (state.council !== exact.council) q('#plan-calendar-date').value = '';
      state.council = exact.council; councilMatch = `${councils[state.council]} Council — matched from the full postcode`;
      q('#postcode-status').textContent = councilMatch;
      plan = null; afterCouncil(); return;
    }
    councilChoices(lookup);
    q('#postcode-status').textContent = exact.status === 'ambiguous'
      ? 'This postcode needs an address-level check. Choose the council on the property’s bill, or choose “not sure”.'
      : 'No exact residential match in our checked directory. Choose the council if known, or choose “not sure”.';
  } catch {
    if (pending !== generation) return;
    councilChoices(lookup); q('#postcode-status').textContent = 'The postcode directory could not load. Choose the council or try again.';
  }
});
q('#skip-postcode').addEventListener('click', () => {generation++; q('#resident-postcode').value = ''; councilChoices();});
q('#resident-helper').addEventListener('change', () => {state.helper = q('#resident-helper').checked; moments();});
q('#money-options').replaceChildren(...[['yes', 'Yes'], ['no', 'No'], ['unknown', 'Not sure']]
  .map(([value, label]) => choice(label, () => {
    state.moneyTight = value; q('#money-current').textContent = `Selected: ${label}`; renderPlan();
  })));
q('#resident-back').addEventListener('click', () => {if (navigationIndex > 0) window.history.back();});
q('#resident-restart').addEventListener('click', () => {
  if (legacy?.confirmClearLetter?.() === false) return;
  if (!forgetSavedPlan()) return;
  generation++; legacy?.clearLetter?.(); clearResidentSession(); specialistTools?.clear(); billCheck?.clear();
  sessionEnabled = true;
  q('#specialist-tools-screen').hidden = true; q('#bill-check-screen').hidden = true;
  q('#session-progress-note').textContent = 'Answers cleared from this tab. Letter drafts are not saved automatically.';
  const previousIndex = navigationIndex; navigationIndex = 0; navigation.splice(1);
  if (previousIndex > 0) {q('#resident-journey').inert = true; window.history.go(-previousIndex);}
  postcodeDraft = ''; councilMatch = ''; householdDescription = ''; oldAddress = ''; contextMoment = '';
  q('#plan-old-address').textContent = ''; q('#plan-old-address').hidden = true;
  q('#household-description').value = ''; q('#household-adult-count').value = ''; q('#household-student-status').value = '';
  inferDescription(); q('#money-household-summary').textContent = '';
  q('#household-own-words').open = false; q('#plan-household-description').textContent = ''; q('#plan-household-description').hidden = true;
  state = {moment: '', council: '', household: 'unknown', moneyTight: 'unknown', helper: q('#resident-helper').checked};
  plan = null; q('#plan-calendar-date').value = ''; q('#plan-return-link').value = ''; q('#email-plan-link').removeAttribute('href');
  q('#resident-plan-steps').replaceChildren(); q('#resident-postcode').value = '';
  q('#household-current').textContent = ''; q('#money-current').textContent = ''; moments(); show('moment', false);
});
q('#return-to-plan').addEventListener('click', () => {
  let target = navigationIndex - 1;
  while (target >= 0 && navigation[target]?.letter) target--;
  if (target >= 0) window.history.go(target - navigationIndex);
  else {recordNavigation({screen: currentScreen}, true); restoreNavigation({screen: currentScreen});}
});
q('#resident-language').addEventListener('change', () => setLanguage(q('#resident-language').value));
q('#open-specialist-tools').addEventListener('click', () => openSpecialistTools());
for (const topic of ['payment','band','complaint','property','disability','message','care-leaver']) {
  q(`#open-${topic}-tool`).addEventListener('click', () => openSpecialistTools(topic));
}
q('#forget-device').addEventListener('click', () => {if (forgetSavedPlan() && plan) renderPlan(false);});
q('#remember-device').addEventListener('change', () => {
  if (!q('#remember-device').checked) {if (forgetSavedPlan()) renderPlan(false); return;}
  sessionEnabled = true; deviceEnabled = true; deviceSignature = JSON.stringify(state); keepDevicePlan(); renderPlan(false);
});
q('#plan-calendar-date').addEventListener('change', keepDevicePlan);
window.addEventListener('storage', event => {
  if (event.key !== 'borough-device-plan-v1' || event.newValue !== null) return;
  deviceEnabled = false; sessionEnabled = false; completedSteps = []; clearResidentSession();
  q('#remember-device').checked = false; deviceNotice('');
  q('#device-save-status').textContent = 'The saved copy was removed in another tab. This page will not save it again.';
  if (plan) renderPlan(false);
});
q('#open-bill-check').addEventListener('click', openBillCheck);
q('#bill-check-back').addEventListener('click', () => {if (navigationIndex > 0) window.history.back();});
q('#open-advanced').addEventListener('click', () => openLegacy());
q('#moment-urgent').addEventListener('click', () => openLegacy(null, 'urgent-help'));
for (const [id, section] of [['urgent-help-link', 'urgent-help'], ['bengali-help-link', 'bengali-help']])
  q('#' + id).addEventListener('click', event => {event.preventDefault(); openLegacy(null, section);});
q('a[href="#privacy"]').addEventListener('click', event => {event.preventDefault(); openLegacy(null, 'privacy');});
q('#copy-plan-link').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(q('#plan-return-link').value);
    q('#plan-return-status').textContent = 'Return link copied. Answers are not included.';
  }
  catch {q('#plan-return-status').textContent = 'Select and copy the return link above.';}
});
q('#download-plan-calendar').addEventListener('click', () => {
  try {
    const calendar = planReturn.createPlanCalendar({...state, date: q('#plan-calendar-date').value});
    const url = URL.createObjectURL(new Blob([calendar], {type: 'text/calendar;charset=utf-8'}));
    const anchor = node('a'); anchor.href = url; anchor.download = 'councilo-date.ics'; document.body.append(anchor);
    anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    q('#plan-return-status').textContent = 'Download started. Import it into your calendar; no reminder was scheduled by Councilo.';
  } catch (failure) {q('#plan-return-status').textContent = failure.message;}
});
q('#download-plan-pdf').addEventListener('click', () => {
  try {
    const url = URL.createObjectURL(new Blob([planReturn.createPlanPDF(plan)], {type: 'application/pdf'}));
    const anchor = node('a'); anchor.href = url; anchor.download = 'councilo-next-steps.pdf'; document.body.append(anchor);
    anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    q('#plan-return-status').textContent = 'Plan download started. Keep this file private; it does not submit any request.';
  } catch (failure) {q('#plan-return-status').textContent = failure.message;}
});
moments();
const query = new URL(location.href).searchParams;
if (query.get('help') === 'urgent') openLegacy(null, 'urgent-help', true);
else if (query.getAll('topic').length === 1 && query.get('topic') === 'instalments') {
  state.council = query.getAll('council').length === 1 && Object.hasOwn(councils, query.get('council')) ? query.get('council') : '';
  openLegacy('instalments', null, true);
} else if (query.getAll('moment').length === 1 && MOMENTS.some(item => item.id === query.get('moment'))) {
  state.moment = query.get('moment');
  state.council = query.getAll('council').length === 1 && Object.hasOwn(councils, query.get('council')) ? query.get('council') : '';
  if (state.council) afterCouncil(); else councilScreen();
}
else if (restoredSession) {
  q('#resident-helper').checked = state.helper; moments();
  if (state.council) councilMatch = `${councils[state.council]} Council — kept from your earlier answers; use Back to change it`;
  const savedScreen = restoredSession.screen;
  if (state.council && !['chased', 'death-care'].includes(state.moment)) householdScreen(false);
  q('#household-current').textContent = `Kept from your earlier answers: ${state.household.replaceAll('-', ' ')}. Choose an option to change it.`;
  q('#money-current').textContent = `Selected: ${{yes:'Yes', no:'No', unknown:'Not sure'}[state.moneyTight]}`;
  if (savedScreen === 'plan') renderPlan(!tabSession);
  else if (savedScreen === 'council') councilScreen(false);
  else if (savedScreen === 'context') contextScreen(false);
  else show(savedScreen, false);
}

if (query.get('lang') === 'bn') {q('#resident-language').value = 'bn'; setLanguage('bn');}
