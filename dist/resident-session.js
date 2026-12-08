import {MOMENTS} from './resident-moments.js';

const key = 'borough-free-check-session-v1';
const screens = ['moment', 'council', 'context', 'household', 'money', 'plan'];
const households = ['unknown', 'one-adult', 'students', 'mixed-students', 'flatshare', 'multiple-adults'];
const contextOptions = {previousCouncil:['','newham','southwark','other'], changeKind:['other','flatmate-left','flatmate-joined','student','income'],
  chaseStage:['unknown','reminder','final','summons','enforcement'], careKind:['unknown','bereavement','care']};
function clean(value) {
  const a = value?.answers, n = value?.navigation;
  if (!a || !MOMENTS.some(item => item.id === a.moment) || !['', 'newham', 'southwark'].includes(a.council) ||
      Object.entries(contextOptions).some(([key, choices]) => a[key] !== undefined && !choices.includes(a[key])) ||
      !households.includes(a.household) || !['unknown', 'yes', 'no'].includes(a.moneyTight) || typeof a.helper !== 'boolean' ||
      !['unknown', 'single-parent', 'student', 'flatmate-left'].includes(a.situation || 'unknown') ||
      !screens.includes(value.screen) || !n || typeof n.id !== 'string' || !/^[\d.-]{1,80}$/.test(n.id) ||
      !Array.isArray(n.screens) || n.screens.length < 1 || n.screens.length > 100 ||
      !n.screens.every(screen => screens.includes(screen)) || !Number.isInteger(n.index) || n.index < 0 || n.index >= n.screens.length)
    return null;
  return {answers: {moment:a.moment, council:a.council, household:a.household, moneyTight:a.moneyTight,
    helper:a.helper, situation:a.situation || 'unknown',
    ...Object.fromEntries(Object.entries(contextOptions).map(([key, choices]) => [key, a[key] || choices[0]]))}, screen:value.screen,
  navigation:{id:n.id, index:n.index, screens:[...n.screens]}};
}
export function clearResidentSession(storage) {
  try {(storage || globalThis.sessionStorage)?.removeItem(key);} catch { /* Unavailable browser storage must not stop the check. */ }
}
export function readResidentSession(storage, now = Date.now()) {
  try {
    const raw = (storage || globalThis.sessionStorage)?.getItem(key);
    if (!raw) return null;
    if (raw.length > 4096) throw new Error('Invalid session');
    const value = JSON.parse(raw), valid = clean(value);
    if (!valid || value.version !== 1 || !Number.isFinite(value.expires) || value.expires <= now || value.expires > now + 86400000)
      throw new Error('Invalid session');
    return valid;
  } catch {clearResidentSession(storage); return null;}
}
export function saveResidentSession(value, storage, now = Date.now()) {
  try {
    const valid = clean(value);
    if (!valid) {clearResidentSession(storage); return false;}
    (storage || globalThis.sessionStorage).setItem(key, JSON.stringify({version:1, expires:now + 86400000, ...valid})); return true;
  } catch {return false;}
}
export function freeCheckHouseholdSummary(storage) {
  const saved = readResidentSession(storage);
  if (saved?.screen !== 'plan' || !saved.answers.council || saved.answers.household === 'unknown') return null;
  const {council, household, helper} = saved.answers;
  return {council, household, helper};
}

const deviceKey = 'borough-device-plan-v1';
const date = value => value === '' || (typeof value === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
function devicePlan(value) {
  const valid = clean({answers:value?.answers, screen:'plan', navigation:{id:'1', index:0, screens:['plan']}});
  if (!valid || !Array.isArray(value.completed) || value.completed.length > 5 ||
      value.completed.some(id => typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,60}$/.test(id)) ||
      !date(value.checkDate) || ['moveDate','printedDeadline'].some(key => !date(value.answers[key] || ''))) return null;
  return {answers:{...valid.answers, moveDate:value.answers.moveDate || '', printedDeadline:value.answers.printedDeadline || ''},
    completed:[...new Set(value.completed)], checkDate:value.checkDate};
}
export function forgetDevicePlan(storage) {
  try {(storage || globalThis.localStorage)?.removeItem(deviceKey); return true;} catch {return false;}
}
export function readDevicePlan(storage) {
  try {
    const raw = (storage || globalThis.localStorage)?.getItem(deviceKey);
    if (!raw) return null;
    if (raw.length > 4096) throw new Error('Invalid saved plan');
    const value = JSON.parse(raw), valid = devicePlan(value);
    if (value.version !== 1 || value.consent !== true || !valid) throw new Error('Invalid saved plan');
    return valid;
  } catch {forgetDevicePlan(storage); return null;}
}
export function saveDevicePlan(value, consent, storage) {
  if (consent !== true) return false;
  try {
    const valid = devicePlan(value);
    if (!valid) return false;
    (storage || globalThis.localStorage).setItem(deviceKey, JSON.stringify({version:1, consent:true, ...valid}));
    return true;
  } catch {return false;}
}
