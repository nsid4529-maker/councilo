import {
  CTR_STAGES,
  freshCtrPreparation,
  ctrPreparationPlan
} from './ctr-preparation.js';
import {guidanceStatus} from './guidance-status.js';

export const FORM_DETAILS = {
  fullName: {label: 'Your full name', max: 120},
  address: {label: 'The address this council tax form is about', max: 300},
  postcode: {label: 'Postcode', max: 12},
  accountReference: {label: 'Council tax account reference', max: 30}
};

function checkDetails(details) {
  if (!details || typeof details !== 'object' || Array.isArray(details) ||
    Object.keys(details).length !== Object.keys(FORM_DETAILS).length ||
    Object.entries(FORM_DETAILS).some(([key, {max}]) =>
      typeof details[key] !== 'string' || details[key].length > max ||
      (key === 'address' ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(details[key])))
    throw new Error('Check the name, address, postcode and account reference.');
}

export function savedFormDetails(source, councilId, identityScope) {
  if (!['newham', 'southwark'].includes(councilId) ||
    !/^[a-f0-9]{64}$/.test(identityScope || '') ||
    source?.identityScope !== identityScope || source?.councilId !== councilId ||
    !source.fields || typeof source.fields !== 'object' || Array.isArray(source.fields))
    throw new Error('Saved details could not be verified for this council workspace.');
  if (source.revision === null && Object.keys(source.fields).length === 0) return null;
  if (typeof source.revision !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(source.revision))
    throw new Error('Saved details could not be verified for this council workspace.');
  const details = Object.fromEntries(Object.keys(FORM_DETAILS).map(key =>
    [key, source.fields?.[key] ?? '']));
  checkDetails(details);
  return Object.values(details).some(value => value.trim()) ? details : null;
}

export function formGuidanceCurrent(guidance, asOf) {
  return guidanceStatus({...guidance, applicability: 'Council Tax Reduction preparation'},
    asOf === undefined ? {} : {asOf}).current;
}

export function prepareFormAnswers(councilId, {stage, details}, guidance = {}, asOf) {
  if (typeof stage !== 'string' || !Object.hasOwn(CTR_STAGES, stage))
    throw new Error('Choose what you want to do with the council form.');
  checkDetails(details);
  const preparation = {...freshCtrPreparation(councilId), stage,
    accountReady: details.accountReference.trim() ? 'yes' : 'unsure'};
  const current = formGuidanceCurrent(guidance, asOf);
  const plan = current ? ctrPreparationPlan(preparation, guidance) : {
    title: 'Check the council’s current instructions',
    body: 'This preparation guidance is missing or due for review. Use the current council instructions or contact details on your bill to check ' +
      'the correct next step. Do not rely on an old application, saved-form or review instruction.',
    route: guidance.routes?.guidance || null
  };
  const missing = Object.entries(FORM_DETAILS)
    .filter(([key]) => !details[key].trim()).map(([, {label}]) => label);
  return {
    plan,
    missing,
    text: [
      'MY COUNCIL TAX REDUCTION FORM ANSWER SHEET',
      `Council: ${councilId === 'newham' ? 'Newham' : 'Southwark'}`,
      'Preparation only — not a claim, eligibility decision or proof of sending.',
      '',
      'BASIC DETAILS — check each answer against the question on the council form',
      ...Object.entries(FORM_DETAILS).map(([key, {label}]) =>
        `${label}: ${details[key].trim().replace(/\r\n?|\n/g, '\n  ') || '[Not provided — check before answering]'}`),
      '',
      `What I want to do: ${CTR_STAGES[stage]}`,
      `My next step: ${plan.title}`,
      plan.body,
      ...(current && guidance.universalCreditNote ? [guidance.universalCreditNote] : []),
      '',
      'ANSWERS STILL TO CHECK WITH THE COUNCIL',
      'Who lives at this address and which people the form asks about.',
      'Whose income or savings it needs, and for which period.',
      'Which documents it requires and how to supply them securely.',
      'Enter National Insurance numbers, financial amounts, bank details, health information and benefit evidence only through ' +
        'the council’s secure process. Do not add them to this sheet.',
      'A blank answer means not provided; it does not mean no, zero or not applicable.',
      'Use only answers that match the actual question. Ask the council about anything unclear; this sheet does not cover every application page.',
      '',
      `Public instructions checked: ${guidance.checked || 'not recorded'}. Read the current council instructions before using this sheet.`,
      guidance.inspectionNote || 'Later application pages have not been verified here.',
      'No council form has been filled in, saved or submitted by Councilo. Preparing or applying does not itself pause collection.'
    ].join('\n')
  };
}
