import {escapeHTML as escape, today} from './model.js';
import {
  studentCourseRecheckDate,
  freshHouseholdProgress,
  isValidHouseholdProgress,
  householdProgressCanComplete,
  householdReportingReadiness,
  updateHouseholdProgress,
  appendHouseholdProgressEvent,
  householdProgressCase,
  HOUSEHOLD_PROGRESS_KINDS,
  HOUSEHOLD_PROGRESS_ACTIONS,
  HOUSEHOLD_PROGRESS_DISCOUNTS,
  HOUSEHOLD_PROGRESS_EVENTS
} from './household-progress.js';
import {guidanceStatus, paymentReviewGuidance} from './guidance-status.js';
import {
  assessHousehold,
  setupDiscountCheck,
  householdSignature,
  isValidHousehold,
  householdChanged,
  prepareHouseholdTask,
  councilTaxReductionGuidance,
  HOUSEHOLD_CHANGES,
  HOUSEHOLD_DISCOUNTS,
  householdChangePlan
} from './household.js';

const kindOptions = [
  ['unknown', 'Not sure / another circumstance / prefer not to say'],
  ['adult', 'Adult who is not a full-time student'],
  ['student', 'Full-time student — council has not checked this here']
];
const tenureOptions = [
  ['unknown', 'Not sure / prefer not to say'],
  ['tenant', 'Joint or sole tenant'],
  ['owner', 'Owner / occupier'],
  ['individual', 'Individual room tenancy / unsure who pays']
];
const optionList = (options, value) =>
  options
    .map(
      ([key, label]) =>
        `<option value="${key}" ${value === key ? 'selected' : ''}>${escape(label)}</option>`
    )
    .join('');
const officialLink = (url, label) =>
  `<a class="button secondary" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}<span class="sr-only"> (opens the official\
 website in a new tab)</span></a>`;

export function initHousehold({
  modal,
  council,
  getProfile,
  saveProfile,
  onSaveTask,
  toast,
  getIdentityScope = () => null,
  getFreeCheckHousehold = () => null,
  hasStorageConsent = () => false,
  onSaveProgress,
  onSetupComplete
}) {
  let active = null,
    progress = null;
  const openProgress = (existing = null, options = {}) => {
    progress ??= initHouseholdProgress({
      modal,
      council,
      getIdentityScope,
      hasStorageConsent,
      onSave: onSaveProgress,
      toast
    });
    return progress.open(existing, options);
  };
  function open({setup = false} = {}) {
    const selected = council(),
      profile = getProfile();
    const priorCheck = getFreeCheckHousehold();
    const reusable = priorCheck?.council === selected.id && priorCheck.helper === false &&
      ['one-adult', 'students', 'mixed-students', 'flatshare', 'multiple-adults'].includes(priorCheck.household);
    let importedKind = 'unknown';
    const assessment = assessHousehold(selected.id, profile);
    const saved = isValidHousehold(profile.household)
      ? profile.household
      : null;
    let members =
      saved?.members.length === profile.adults
        ? [...saved.members]
        : Array(profile.adults).fill('unknown');
    const context = {
      councilId: selected.id,
      identityScope: getIdentityScope(),
      expectedProfile: structuredClone(profile),
      previousProfile: null,
      taskBusy: false,
      setup,
      storageConsent: hasStorageConsent(),
      setupCompletionNotified: false
    };
    active = context;
    let baseline = structuredClone(profile);
    modal(
      setup ? 'Could you pay less Council Tax?' : 'My household and discounts',
      `<div id="household-panel"><p>${escape(selected.name)} · Find the next step for your household</p>
      ${setup ? '<p>This optional check covers common household discounts and points you to other reductions. “Not sure” is fine. It does not decide\
 eligibility or submit an application.</p>' : ''}
      <p>Start with the adults aged 18 or over who normally live here. No names, birthdays or documents are needed. If another disregard might apply, choose\
 “another circumstance” and check it directly with the council.</p>
      <form id="household-form" class="form-grid">
        ${reusable ? '<div class="full-width"><button type="button" class="button secondary" id="household-use-check">Use my free-check answers</button>' +
          '<p id="household-check-summary" class="form-hint">Review the answers from this tab before saving them to this workspace.</p></div>' : ''}
        <label class="field">Adults aged 18 or over<input name="adults" type="number" min="1" max="20" step="1" value="${escape(profile.adults)}" required>\
</label>
        <label class="field">Housing arrangement<select name="tenure">${optionList(tenureOptions, profile.tenure)}</select></label>
        <div id="household-members" class="full-width"></div>
        <p class="form-hint full-width">“Student” is your description, not a confirmed council disregard. Course requirements and evidence are checked on the\
 council’s student page. Do not upload certificates here.</p>
        ${setup ? `<label class="field full-width">Would you like to check help with paying? (optional)<select name="setupSupport"><option value="unknown">Not\
 sure / prefer not to say</option><option value="yes">Yes — show Council Tax Reduction guidance</option><option value="no">Not now</option></select></label><p\
 class="form-hint full-width">No income amounts, medical details or benefit evidence are needed. ${context.storageConsent ? 'Your anonymous household answers\
 use the saving permission you already chose.' : 'Your answers stay in this tab. They will be lost when you reload or close it.'} Your help-with-paying choice\
 only controls this screen and is not saved.</p>` : ''}
        <label class="checkbox-field full-width"><input name="reviewed" type="checkbox" ${assessment.needsReview || setup ? '' : 'checked'} required> I have\
 checked these answers. This review is not a council decision or an application.</label>
        <p id="household-review-status" class="form-hint full-width" role="status">${assessment.needsReview || setup ? 'Review your answers to see your next\
 step.' : 'Answers reviewed. Recheck after a household or course change.'}</p>
        <div id="household-error" class="full-width" role="alert"></div>
        <p class="form-hint full-width">When saved answers change, Councilo also prepares a household recheck task. You still report the change to the council\
 yourself.</p>
        <div class="form-actions full-width"><button class="button primary">${setup ? 'Check these answers and show my options' : 'Save and show my next\
 step'}</button>${setup ? '<button class="button secondary" type="button" id="household-setup-skip">Skip for now</button>' : ''}</div>
      </form>${setup ? '<section id="household-setup-result" aria-live="polite"></section>' : ''}<section id="household-result" aria-live="polite"></section>\
</div>`
    );
    const panel = document.querySelector('#household-panel');
    context.panel = panel;
    const form = panel.querySelector('#household-form');
    const current = () =>
      active === context &&
      panel.isConnected &&
      council().id === context.councilId &&
      getIdentityScope() === context.identityScope &&
      (!setup || hasStorageConsent() === context.storageConsent);
    const renderMembers = () => {
      panel.querySelector('#household-members').innerHTML = members
        .map(
          (kind, index) =>
            `<label class="field">Adult ${escape(index + 1)}<select name="member-${escape(index)}">${optionList(kindOptions, kind)}</select></label>`
        )
        .join('');
    };
    const captureMembers = () =>
      Array.from(panel.querySelectorAll('[name^="member-"]')).map(
        select => select.value
      );
    const invalidate = () => {
      form.elements.reviewed.checked = false;
      panel.querySelector('#household-review-status').textContent =
        'Answers changed. Review them again before using a next step.';
      panel.querySelector('#household-result').replaceChildren();
      if (setup)
        panel.querySelector('#household-setup-result').replaceChildren();
    };
    if (reusable) panel.querySelector('#household-use-check').addEventListener('click', () => {
      if (!current() || context.taskBusy) return;
      importedKind = priorCheck.household === 'students' ? 'student' :
        priorCheck.household === 'multiple-adults' ? 'adult' : 'unknown';
      const single = priorCheck.household === 'one-adult';
      form.elements.adults.value = single ? '1' : '';
      members = single ? ['adult'] : [];
      renderMembers(); invalidate();
      form.dispatchEvent(new Event('input', {bubbles: true}));
      panel.querySelector('#household-check-summary').textContent = {
        'one-adult': 'One adult who is not a full-time student. Check your housing arrangement below.',
        students: 'All adults are full-time students. Add the exact number of adults; their student answers will be filled in.',
        'multiple-adults': 'Two or more adults, none full-time students. Add the exact number; their answers will be filled in.',
        'mixed-students': 'Some adults are full-time students. Add the exact number, then identify which adults are students.',
        flatshare: 'You share a home. Add the exact number of adults and check each person’s student status.'
      }[priorCheck.household];
      form.elements.adults.focus?.();
    });
    const showResult = result => {
      if (setup) {
        const check = setupDiscountCheck(selected.id, getProfile(), {
          support: form.elements.setupSupport.value
        });
        panel.querySelector('#household-setup-result').innerHTML =
          `<h3>Other ways to check your bill</h3><p>Other discounts or exemptions may apply. Check the council’s full list without giving Councilo private\
 medical or financial details.</p>${officialLink(check.otherDiscounts.url, 'Check other discounts and exemptions')}<p><button type="button" class="button\
 secondary" data-action="specialist-discount">SMI discount: private checklist and official route</button></p><p><button type="button" class="button secondary"\
 data-action="property-discount">Check a reduction for property adaptations</button></p>\
<p><button type="button" class="button secondary" data-action="care-leaver">Have you left care? Check possible help</button></p>\
<p><button type="button" class="button secondary" data-action="annexe-discount">Check an annexe discount route</button></p>\
${check.showSupport ? `<h3>Help with paying</h3><p>\
${escape(check.reduction.body)}</p><p>These household answers do not decide Council Tax Reduction. Check any existing claim before starting another.</p>\
${officialLink(check.reduction.url, check.reduction.label)}${!check.reduction.current ? '<p class="notice warning">The source review is due. Check the current\
 council guidance before acting.</p>' : ''}` : '<p>You chose not to check help with paying now. Council Tax Reduction guidance is still available below\
 whenever you want it.</p>'}`;
      }
      renderResult(
        panel,
        result,
        councilTaxReductionGuidance(selected.id),
        typeof onSaveTask === 'function'
      );
      wireTasks(
        panel,
        result,
        selected.id,
        getProfile,
        onSaveTask,
        current,
        context,
        toast,
        openProgress
      );
    };
    renderMembers();
    if (!assessment.needsReview && !setup) showResult(assessment);
    if (setup)
      panel
        .querySelector('#household-setup-skip')
        .addEventListener('click', () => {
          if (!current() || context.taskBusy || context.setupCompletionNotified)
            return;
          context.setupCompletionNotified = true;
          onSetupComplete?.({
            councilId: context.councilId,
            identityScope: context.identityScope,
            skipped: true
          });
          if (current()) {
            active = null;
            panel.replaceChildren();
            toast?.(
              'Check skipped. Open Pay less or My household whenever you are ready. Unsaved answers were not kept.'
            );
          }
        });
    form.elements.adults.addEventListener('input', () => {
      const count = Number(form.elements.adults.value);
      if (Number.isInteger(count) && count >= 1 && count <= 20) {
        const previous = captureMembers();
        members = Array.from(
          {length: count},
          (_, index) => previous[index] || importedKind
        );
        renderMembers();
      }
      invalidate();
    });
    form.addEventListener('change', event => {
      if (event.target.name !== 'reviewed') invalidate();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!current() || context.taskBusy || !form.reportValidity()) return;
      context.taskBusy = true;
      panel.querySelector('#household-error').textContent = '';
      const controls = Array.from(form.elements);
      controls.forEach(control => {
        control.disabled = true;
      });
      try {
        const adults = Number(form.elements.adults.value),
          tenure = form.elements.tenure.value,
          answers = captureMembers();
        if (answers.length !== adults)
          throw new Error('Check the number of adults and their answers.');
        const household = {
          version: 1,
          members: answers,
          tenure,
          reviewedSignature: householdSignature(tenure, answers)
        };
        const next = {...getProfile(), adults, tenure, household};
        const result = assessHousehold(selected.id, next);
        const savedResult = await saveProfile(next, {
          councilId: context.councilId,
          identityScope: context.identityScope,
          expectedProfile: structuredClone(context.expectedProfile),
          ...(setup ? {storageConsent: context.storageConsent} : {})
        });
        if (savedResult === false)
          throw new Error('Your household answers were not saved. Try again.');
        if (!current()) return;
        const changed = householdChanged(baseline, next);
        if (changed) context.previousProfile = structuredClone(baseline);
        baseline = structuredClone(next);
        context.expectedProfile = structuredClone(next);
        showResult(result);
        if (changed) {
          const status = panel.querySelector('#household-task-status');
          if (typeof onSaveTask === 'function' && result.freshness.current) {
            context.taskBusy = true;
            try {
              const task = prepareHouseholdTask(selected.id, next, {
                purpose: 'change',
                reviewed: true,
                previousProfile: context.previousProfile
              });
              const saved = await onSaveTask(task, {
                councilId: selected.id,
                identityScope: context.identityScope,
                householdSignature: householdSignature(
                  next.tenure,
                  next.household.members
                )
              });
              if (current())
                status.textContent = saved
                  ? 'A household-change recheck task is saved in Cases. No council has been notified.'
                  : 'Household saved, but the recheck task could not be saved. Use the household-change checklist below to try again.';
            } catch (error) {
              if (current())
                status.textContent =
                  'Household saved, but the recheck task could not be saved. ' +
                  error.message;
            } finally {
              context.taskBusy = false;
            }
          } else
            status.textContent =
              'Household answers changed. Recheck any existing discount with the council; a task has not been saved.';
        }
        if (!current()) return;
        panel.querySelector('#household-review-status').textContent =
          'Answers reviewed. The council still needs to check any application.';
        if (setup && !context.setupCompletionNotified) {
          context.setupCompletionNotified = true;
          onSetupComplete?.({
            councilId: context.councilId,
            identityScope: context.identityScope,
            skipped: false
          });
        }
        toast?.('Household answers saved. Your next step is below.');
      } catch (error) {
        if (current())
          panel.querySelector('#household-error').textContent =
            error.message || 'Could not save household answers.';
      } finally {
        context.taskBusy = false;
        if (current())
          controls.forEach(control => {
            control.disabled = false;
          });
      }
    });
  }
  return {
    open,
    openSetup: () => open({setup: true}),
    openProgress,
    clear() {
      active?.panel.replaceChildren();
      active = null;
      progress?.clear();
    }
  };
}

function renderResult(panel, result, support, canSave) {
  panel.querySelector('#household-result').innerHTML =
    `<hr>${!result.freshness.current ? '<p class="notice warning">Councilo’s source review is due. Treat this saved guidance as unverified and\
 check the current\
 council page before acting.</p>' : ''}<h3>${escape(result.title)}</h3><p>${escape(result.body)}</p>
    ${result.savingExample ? `<p class="notice success"><strong>Example estimate: about £${escape(Math.round(result.savingExample.savingPence / 100))} a\
 year</strong> at ${escape(result.savingExample.council)} Band D (${escape(result.savingExample.taxYear)}).</p><details><summary>How this estimate\
 works</summary><p>${escape(result.savingExample.percent)}% of the full-year Band D charge, rounded to the nearest pound. Your band, dates and circumstances\
 may differ. Check your bill first: if this discount is already included, this is not another saving. The council decides your application.</p>\
${officialLink(result.savingExample.source, 'Check the council’s published charges')}</details>` : ''}
<p class="form-hint">You reported ${escape(result.counts.adults)} non-student adult(s), ${escape(result.counts.students)} student(s), and\
 ${escape(result.counts.unknown)} unknown. The council has not confirmed who is counted or who is liable.</p>
    <ol class="step-list">${result.checklist.map(item => `<li>${escape(item)}</li>`).join('')}</ol>
    ${officialLink(result.route.url, result.route.label)}
    ${result.counts.students > 0 && support.studentApplication ? `<p>${escape(support.studentApplication.note)}</p>\
${officialLink(support.studentApplication.url, support.studentApplication.label)}` : ''}
    <p>${escape(result.note)}</p><p class="form-hint">No form has been submitted and no discount has been awarded here. Course-date reminders and evidence\
 storage are not included in this check.</p>
    <p><button type="button" class="button secondary" data-action="specialist-discount">SMI discount: private checklist and official route</button></p><p>\
<button type="button" class="button secondary" data-action="property-discount">Check a reduction for property adaptations</button></p>\
<p><button type="button" class="button secondary" data-action="care-leaver">Have you left care? Check possible help</button></p>\
<p><button type="button" class="button secondary" data-action="annexe-discount">Check an annexe discount route</button></p>
    <p id="household-task-status" role="status"></p><div class="button-row"><button class="button secondary" type="button"\
 data-household-progress="discount-maintenance">Track discount review, renewal or missing award</button><button class="button secondary" type="button"\
 data-household-progress="ctr-review">Track a CTR review or appeal</button></div>
    ${taskForm('application', 'Keep this application checklist', canSave && result.freshness.current && !result.needsReview)}
    <details><summary>Someone moved or student circumstances changed</summary><p>Update the household answers above first. Choose the discount actually shown\
 on your bill; it is never inferred from eligibility. Keep a cancellation request separate from confirmation that the council changed your bill.</p>\
${taskForm('change', 'Save a household-change checklist', canSave && result.freshness.current && !result.needsReview)}</details>
    <p><button type="button" class="button secondary" data-action="ctr-preparation">Help with the Council Tax Reduction form</button></p><details><summary>\
Council Tax Reduction: help with a low income</summary><h3>${escape(support.title)}</h3><p>${escape(support.body)}</p><p>${escape(support.universalCredit)}</p>\
<ol>${support.checklist.map(item => `<li>${escape(item)}</li>`).join('')}</ol>\
${officialLink(support.url, support.label)}${(support.sections || []).map(section => `<details><summary>${escape(section.title)}</summary><p>\
${escape(section.body)}</p>${officialLink(section.url, section.label)}</details>`).join('')}${!support.current ? '<p class="notice warning">Councilo’s CTR\
 source review is due. Check the council page; a new prepared checklist is unavailable.</p>' : ''}${taskForm('ctr', 'Keep this Council Tax Reduction\
 checklist', canSave && support.current)}<ul>${support.sources.map(source => `<li><a href="${escape(source.url)}" target="_blank" rel="noopener noreferrer">\
${escape(source.title)}</a> · Checked ${escape(source.checked)} · Councilo review due ${escape(source.reviewAfter)}</li>`).join('')}</ul></details>
    <details><summary>Sources and limits</summary><ul>${result.sources.map(source => `<li><a href="${escape(source.url)}" target="_blank" rel="noopener\
 noreferrer">${escape(source.title)}</a> · Checked ${escape(source.checked)} · Councilo review due ${escape(source.reviewAfter)}</li>`).join('')}</ul><p>\
${escape(result.applicability)}.</p><p>These questions cover single-adult and student routes only. The CTR checklist is a handoff, not a means test. These\
 questions do not assess every discount, benefit, HMO arrangement or exemption. Use the current council guidance and your own decision notice.</p></details>`;
}

function taskForm(purpose, title, enabled) {
  return `<form data-household-task="${purpose}" class="form-grid"><h4 class="full-width">${escape(title)}</h4>${
    purpose === 'change'
      ? `<label class="field">What changed?<select name="changeReason">${Object.entries(
          HOUSEHOLD_CHANGES
        )
          .map(
            ([key, label]) => `<option value="${key}">${escape(label)}</option>`
          )
          .join(
            ''
          )}</select></label><label class="field">Date of change (optional)<input name="changeDate" type="date" min="2000-01-01" max="2100-12-31"></label>\
<label class="field">What discount is currently on your bill?<select name="existingDiscount">${Object.entries(
          HOUSEHOLD_DISCOUNTS
        )
          .map(
            ([key, label]) => `<option value="${key}">${escape(label)}</option>`
          )
          .join(
            ''
          )}</select></label><label class="field">What do you want to prepare?<select name="changeAction"><option value="check">Check whether the discount\
 needs changing</option><option value="cancel">Ask the council to cancel that discount</option></select></label>`
      : ''
  }${purpose === 'change' ? '<div class="full-width" data-change-preview aria-live="polite"></div>' : ''}<label class="field full-width">When would you like to\
 check this task? (optional)<input name="checkDate" type="date" min="2000-01-01" max="2100-12-31"></label><p class="form-hint full-width">This is your own\
 check date. It is not a council deadline and does not enable a notification. Sources and the checklist are saved with the case using your workspace storage\
 choice.</p><label class="checkbox-field full-width"><input name="reviewed" type="checkbox" required> I have reviewed this checklist and want to keep it as a\
 Councilo task. It is not a submitted application.</label><div class="form-actions full-width"><button class="button secondary" ${enabled ? '' : 'disabled'}>\
Save checklist to Cases</button></div><p class="form-hint full-width" data-task-result role="status">${enabled ? '' : 'Task saving is unavailable until the\
 household/source review and workspace integration are ready.'}</p></form>`;
}

function wireTasks(
  panel,
  result,
  councilId,
  getProfile,
  onSaveTask,
  current,
  context,
  toast,
  openProgress
) {
  for (const button of panel.querySelectorAll('[data-household-progress]'))
    button.addEventListener('click', () => {
      if (current() && !context.taskBusy)
        openProgress?.(null, {kind: button.dataset.householdProgress});
    });
  const displayed = householdSignature(
    getProfile().tenure,
    getProfile().household.members
  );
  for (const form of panel.querySelectorAll('[data-household-task]')) {
    const preview = () => {
      if (form.dataset.householdTask !== 'change' || !current()) return;
      const target = form.querySelector('[data-change-preview]');
      try {
        const plan = householdChangePlan(councilId, getProfile(), {
          existingDiscount: form.elements.existingDiscount.value,
          changeAction: form.elements.changeAction.value,
          changeReason: form.elements.changeReason.value,
          changeDate: form.elements.changeDate.value,
          previousProfile: context.previousProfile
        });
        target.innerHTML = `<h4>${escape(plan.title)}</h4><p style="white-space:pre-line">${escape(plan.text)}</p>${officialLink(plan.url, 'Read the existing\
 discount guidance')} ${officialLink(plan.contact, 'Ask the council about this change')}`;
      } catch (error) {
        target.textContent = error.message;
      }
    };
    preview();
    form.addEventListener('change', event => {
      if (event.target.name !== 'reviewed') {
        form.elements.reviewed.checked = false;
        preview();
      }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (
        !current() ||
        context.taskBusy ||
        !form.reportValidity() ||
        typeof onSaveTask !== 'function'
      )
        return;
      const status = form.querySelector('[data-task-result]');
      status.textContent = '';
      const fields = new FormData(form),
        profile = getProfile();
      let controls = [];
      try {
        if (
          !isValidHousehold(profile.household) ||
          householdSignature(profile.tenure, profile.household.members) !==
            displayed
        )
          throw new Error(
            'Household answers changed. Reopen this check and review them first.'
          );
        const task = prepareHouseholdTask(councilId, profile, {
          purpose: form.dataset.householdTask,
          checkDate: String(fields.get('checkDate') || ''),
          changeDate: String(fields.get('changeDate') || ''),
          changeReason: String(
            fields.get('changeReason') || 'household-updated'
          ),
          reviewed: fields.has('reviewed'),
          existingDiscount: String(fields.get('existingDiscount') || 'unknown'),
          changeAction: String(fields.get('changeAction') || 'check'),
          previousProfile:
            form.dataset.householdTask === 'change'
              ? context.previousProfile
              : null
        });
        context.taskBusy = true;
        controls = Array.from(panel.querySelectorAll('button,input,select'));
        controls.forEach(control => {
          control.dataset.wasDisabled = String(control.disabled);
          control.disabled = true;
        });
        const saved = await onSaveTask(task, {
          councilId,
          identityScope: context.identityScope,
          householdSignature: displayed
        });
        if (!current()) return;
        if (!saved)
          throw new Error(
            'This task was not saved. Check your workspace storage and try again.'
          );
        status.textContent =
          'Checklist saved in Cases. Nothing has been submitted to the council.';
        toast?.('Checklist saved in Cases.');
      } catch (error) {
        if (current())
          status.textContent =
            error.message || 'The checklist could not be saved.';
      } finally {
        context.taskBusy = false;
        if (current())
          controls.forEach(control => {
            control.disabled = control.dataset.wasDisabled === 'true';
            delete control.dataset.wasDisabled;
          });
      }
    });
  }
}

function initHouseholdProgress({
  modal,
  council,
  getIdentityScope,
  hasStorageConsent,
  onSave,
  toast
}) {
  let active = null;
  const current = c =>
    active === c &&
    c.panel?.isConnected &&
    council().id === c.councilId &&
    getIdentityScope() === c.identityScope;
  function clear() {
    const previous = active;
    active = null;
    previous?.panel?.replaceChildren();
  }
  function open(existing = null, {kind = 'ctr-review'} = {}) {
    const selected = council(),
      value =
        existing?.householdProgress ||
        freshHouseholdProgress(selected.id, kind);
    if (
      !isValidHouseholdProgress(value) ||
      value.councilId !== selected.id ||
      (existing && existing.type !== 'household-progress')
    ) {
      clear();
      modal(
        'Keep the original progress record',
        '<p>This case cannot be reopened safely. Keep its export and prepare a separate follow-up; the original has not been changed.</p>'
      );
      return false;
    }
    clear();
    const context = {
      selected,
      councilId: selected.id,
      identityScope: getIdentityScope(),
      id: existing?.id || crypto.randomUUID(),
      originalCase: existing ? structuredClone(existing) : null,
      value: structuredClone(value),
      busy: false,
      pendingEvent: null
    };
    active = context;
    modal(
      HOUSEHOLD_PROGRESS_KINDS[value.kind],
      '<div id="household-progress-panel"></div>'
    );
    context.panel = document.querySelector('#household-progress-panel');
    render(context);
    return true;
  }
  function render(c) {
    if (!current(c)) return;
    const value = c.value,
      ctr = value.kind === 'ctr-review',
      guide = c.selected.householdProgressGuidance[ctr ? 'ctr' : 'maintenance'],
      status = guidanceStatus(guide),
      locked = value.events.length > 0;
    const options = (map, selected) =>
      Object.entries(map)
        .map(
          ([key, label]) =>
            `<option value="${escape(key)}" ${selected === key ? 'selected' : ''}>${escape(label)}</option>`
        )
        .join('');
    const input = (name, label, type = 'text', max = 80) =>
      `<label class="field">${label}<input name="${name}" type="${type}" ${locked && name !== 'checkDate' ? 'disabled' : ''}\
 ${type === 'text' ? `maxlength="${max}"` : ''} value="${escape(value[name] || '')}"></label>`;
    const eventKinds = ctr
      ? [
          'decision',
          'review-request',
          'council-reply',
          'no-reply',
          'tribunal-submitted',
          'tribunal-reply',
          'bill-checked',
          'completed'
        ]
      : [
          'report',
          'acknowledgement',
          'council-decision',
          'bill-checked',
          'completed'
        ];
    const payment = paymentReviewGuidance(c.selected, {
      context: 'ctr',
      asOf: today()
    });
    c.panel.innerHTML = `<p>${escape(c.selected.name)} · ${escape(HOUSEHOLD_PROGRESS_KINDS[value.kind])}</p>${ctr ? `<aside class="notice" aria-label="Payments\
 during a challenge"><strong>Payments while a decision is reviewed</strong>${payment.paragraphs.map(text => `<p>${escape(text)}</p>`).join('')}<div\
 class="button-row">${payment.routes.map(route => officialLink(route.url, route.label)).join('')}</div></aside>` : ''}<p>No report or appeal is sent here.\
 Record actions you actually took and responses you actually received. Requests and acknowledgements do not confirm an award, a changed bill, a deadline\
 extension or a recovery hold.</p>${status.messages.map(message => `<p class="notice warning">${escape(message)}</p>`).join('')}<p>${escape(guide.note)}</p>\
<ol>${guide.checklist.map(item => `<li>${escape(item)}</li>`).join('')}</ol><div id="household-progress-guidance"></div><p class="form-hint">\
${escape(guide.applicability)}. Checked ${escape(guide.checked)}; source review due ${escape(guide.reviewAfter)}. This is not your deadline.</p>
  <form id="household-progress-form" class="form-grid">
  ${ctr ? '' : `<label class="field">What do you need to do?<select name="action" ${locked ? 'disabled' : ''}>\
${options(Object.fromEntries(Object.entries(HOUSEHOLD_PROGRESS_ACTIONS).filter(([key]) => key !== 'reconsideration')), value.action)}</select></label><label\
 class="field">Which discount or specialist route?<select name="discountKind" ${locked ? 'disabled' : ''}>\
${options(HOUSEHOLD_PROGRESS_DISCOUNTS, value.discountKind)}</select></label><label class="field">What is actually on the current bill?<select\
 name="awardStatus" ${locked ? 'disabled' : ''}>${options({unknown: 'Not sure', 'not-on-bill': 'This award is not on the bill', 'on-bill': 'This award is on\
 the bill'}, value.awardStatus)}</select></label>`}
  ${!ctr ? `<section id="student-course-recheck" class="full-width" hidden><h3>Student course-end recheck</h3>${input('courseEndDate', 'Course end date from\
 the course information (optional)', 'date')}<p>Keep names, certificates and other evidence outside this tracker. Use a separate case for each course date you\
 want to check. An unknown date stays unknown; you can choose a personal check date to find it.</p><button id="student-use-course-date" type="button"\
 class="button secondary">Use course end as my personal check date</button><p id="student-course-message" role="status"></p><p>A course date alone does not\
 schedule a check: use the button or choose your personal check date, then review and save. This only plans a review of the current council guidance and bill.\
 It does not end an award, decide liability or report a change. Device reminders require separate consent and a supported device; saving this date alone does\
 not enable notifications.</p></section>${input('changeDate', 'Actual or planned household change date (optional)', 'date')}<label class="checkbox-field\
 full-width"><input name="householdStaying" type="checkbox" ${value.householdStaying ? 'checked' : ''} ${locked ? 'disabled' : ''}> I am staying at this\
 address; this report concerns other adults moving in or out.</label>` : ''}${input('decisionDate', 'Original decision date, if\
 known', 'date')}${input('decisionReference', 'Decision / review reference (optional)')}${input('noticeDeadline', 'Exact deadline printed on a notice, if\
 any', 'date')}${input('checkDate', 'My personal next check date (optional)', 'date')}
  <p class="form-hint full-width">Unknown decision dates stay unknown. Your check date is separate from a notice or tribunal deadline. No date is calculated\
 here. Keep full decision text, income, health and supporting evidence with the council or adviser.</p>
  <label class="field full-width">Brief case context (optional; no sensitive evidence)<textarea name="notes" maxlength="500" rows="3"\
 ${locked ? 'disabled' : ''}>${escape(value.notes)}</textarea></label>${locked ? '<p class="form-hint full-width">Recorded events and their original context\
 are preserved. For a correction to that context, keep this case and create a separate follow-up.</p>' : ''}
  <label class="field full-width">Record an actual event (optional)<select name="eventKind">${options({'': 'Save preparation / check date\
 only', ...Object.fromEntries(eventKinds.map(key => [key, HOUSEHOLD_PROGRESS_EVENTS[key]]))}, '')}</select></label>
  <label class="field">Actual event date<input name="eventDate" type="date" max="${today()}" value=""></label><label class="field">Event reference\
 (optional)<input name="eventReference" maxlength="80" value=""></label><label class="field full-width">Related request or bill check<select name="relatedId">\
<option value="">Choose the actual related event when required</option></select></label><label class="field full-width">What actually happened? (brief, no\
 sensitive evidence)<textarea name="eventNote" maxlength="500" rows="3"></textarea></label>
  <p class="form-hint full-width">A no-reply check needs an actual recorded council review request. Completion requires an actual bill check, your explanation\
 and no outstanding personal check date. It does not decide entitlement or whether recovery has ended.</p>
  ${c.originalCase?.status === 'Done' || householdProgressCanComplete(value) ? '<label class="checkbox-field full-width"><input name="reopen" type="checkbox">\
 Reopen this case for a personal follow-up</label>' : ''}
  <label class="checkbox-field full-width"><input name="reviewed" type="checkbox" required> I checked the dates and statements above. Any event records what\
 actually happened; saving does not send anything.</label>
  <label class="checkbox-field full-width"><input name="storageConsent" type="checkbox" ${hasStorageConsent() ? 'checked disabled' : ''}>\
 ${hasStorageConsent() ? 'Use my existing permission to save this workspace securely.' : 'Save these details in my encrypted workspace.'}</label><p\
 class="form-hint full-width">Without secure saving, this record stays in this tab and will be lost on reload.</p><div class="form-actions full-width"><button\
 class="button primary" ${typeof onSave === 'function' ? '' : 'disabled'}>Save reviewed progress</button></div><p id="household-progress-error"\
 class="full-width" role="alert"></p></form>
  <h3>Recorded history</h3>${value.events.length ? `<ol>${value.events.map(event => `<li><strong>${escape(HOUSEHOLD_PROGRESS_EVENTS[event.kind])}</strong> ·\
 ${escape(event.date)}<p>Reference: ${escape(event.reference || 'Not recorded')}</p><p style="white-space:pre-wrap">${escape(event.note || 'No additional\
 note')}</p></li>`).join('')}</ol>` : '<p>No actual events recorded. This is preparation only.</p>'}`;
    const form = c.panel.querySelector('#household-progress-form'),
      error = c.panel.querySelector('#household-progress-error');
    const showRoutes = () => {
      if (!current(c)) return;
      if (!ctr) {
        const student = form.elements.discountKind.value === 'student',
          section = c.panel.querySelector('#student-course-recheck'),
          button = c.panel.querySelector('#student-use-course-date');
        section.hidden = !student;
        button.disabled = !student || !form.elements.courseEndDate.value;
        const day = form.elements.courseEndDate.value;
        button.textContent =
          day && day < today()
            ? 'Use today as my check date — the recorded course end has passed'
            : 'Use course end as my personal check date';
      }
      const readiness = !ctr
        ? householdReportingReadiness(
            {
              ...value,
              action: form.elements.action.value,
              changeDate: form.elements.changeDate.value,
              householdStaying: form.elements.householdStaying.checked
            },
            guide.householdReporting,
            today()
          )
        : null;
      const links = ctr
        ? Object.values(guide.routes)
        : [
            guide.routes[form.elements.action.value],
            guide.specialists[form.elements.discountKind.value]
          ].filter(Boolean);
      if (readiness?.canOpenForm)
        links.push({
          url: guide.householdReporting.formUrl,
          label: 'Open the household-change form — not the moving-home form'
        });
      c.panel.querySelector('#household-progress-guidance').innerHTML =
        links.map(route => officialLink(route.url, route.label)).join(' ') +
        (readiness && form.elements.action.value === 'household-change'
          ? `<p class="notice">${escape(readiness.message)}</p>${guide.householdReporting ? `<p>${escape(guide.householdReporting.note)}</p>` : ''}`
          : '') +
        (!ctr
          ? [
              guide.reviewNote,
              guide.renewalNote,
              guide.cancellationNote,
              guide.specialistNotes?.[form.elements.discountKind.value]
            ]
              .filter(Boolean)
              .map(note => `<p>${escape(note)}</p>`)
              .join('')
          : '');
    };
    showRoutes();
    c.panel
      .querySelector('#student-use-course-date')
      ?.addEventListener('click', () => {
        if (
          !current(c) ||
          c.busy ||
          form.elements.discountKind.value !== 'student'
        )
          return;
        try {
          const day = studentCourseRecheckDate(
            form.elements.courseEndDate.value,
            today()
          );
          if (!day)
            throw new Error(
              'The course end date is unknown. Choose a personal check date to confirm it.'
            );
          form.elements.checkDate.value = day;
          form.elements.reviewed.checked = false;
          c.panel.querySelector('#student-course-message').textContent =
            'Personal check date set to ' +
            day +
            '. Review and save to keep it. Any notice deadline is unchanged; no council report or notification has been sent.';
        } catch (failure) {
          error.textContent = failure.message;
        }
      });
    const updateRelated = () => {
      const kind = form.elements.eventKind.value,
        expected = {
          'council-reply': 'review-request',
          'no-reply': 'review-request',
          'tribunal-reply': 'tribunal-submitted',
          acknowledgement: 'report',
          completed: 'bill-checked'
        }[kind];
      form.elements.relatedId.innerHTML = options(
        {
          '': 'Choose related event',
          ...Object.fromEntries(
            value.events
              .filter(event => event.kind === expected)
              .map(event => [
                event.id,
                `${event.date} · ${HOUSEHOLD_PROGRESS_EVENTS[event.kind]} · ${event.reference || 'No reference'}`
              ])
          )
        },
        ''
      );
      form.elements.relatedId.value = '';
    };
    form.addEventListener('change', event => {
      if (!current(c) || c.busy) return;
      if (!['reviewed', 'storageConsent'].includes(event.target.name))
        form.elements.reviewed.checked = false;
      if (event.target.name === 'eventKind') updateRelated();
      if (
        event.target.name === 'action' &&
        form.elements.action.value === 'course-recheck' &&
        !locked
      )
        form.elements.discountKind.value = 'student';
      if (
        [
          'action',
          'discountKind',
          'changeDate',
          'householdStaying',
          'courseEndDate'
        ].includes(event.target.name)
      )
        showRoutes();
    });
    form.addEventListener('input', event => {
      if (!['reviewed', 'storageConsent'].includes(event.target.name))
        form.elements.reviewed.checked = false;
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (
        !current(c) ||
        c.busy ||
        !form.reportValidity() ||
        typeof onSave !== 'function'
      )
        return;
      try {
        if (!form.elements.reviewed.checked)
          throw new Error(
            'Review the actual dates, context and event before saving.'
          );
        const fields = {
          action: ctr ? 'reconsideration' : form.elements.action.value,
          discountKind: ctr ? 'unknown' : form.elements.discountKind.value,
          awardStatus: ctr ? 'unknown' : form.elements.awardStatus.value,
          changeDate: ctr ? '' : form.elements.changeDate.value,
          householdStaying: ctr
            ? false
            : form.elements.householdStaying.checked,
          decisionDate: form.elements.decisionDate.value,
          decisionReference: form.elements.decisionReference.value,
          noticeDeadline: form.elements.noticeDeadline.value,
          checkDate: form.elements.checkDate.value,
          notes: form.elements.notes.value
        };
        if (
          !ctr &&
          (form.elements.courseEndDate.value ||
            Object.hasOwn(value, 'courseEndDate'))
        ) {
          if (
            fields.discountKind !== 'student' &&
            (form.elements.courseEndDate.value || value.events.length)
          )
            throw new Error(
              'Clear the course end date before choosing another discount route. Original recorded course dates cannot be removed.'
            );
          if (fields.discountKind === 'student')
            fields.courseEndDate = form.elements.courseEndDate.value;
        }
        if (fields.decisionDate > today())
          throw new Error(
            'The original decision cannot be dated in the future. Leave an unknown date blank.'
          );
        const reopen = form.elements.reopen?.checked === true;
        let base = value;
        if (
          !ctr &&
          fields.discountKind !== 'student' &&
          !value.events.length &&
          Object.hasOwn(value, 'courseEndDate')
        ) {
          base = structuredClone(value);
          delete base.courseEndDate;
        }
        if (householdProgressCanComplete(value) && reopen) {
          const completed = value.events.at(-1);
          c.reopenEventId ??= crypto.randomUUID();
          base = appendHouseholdProgressEvent(
            value,
            {
              id: c.reopenEventId,
              kind: 'reopened',
              date: today(),
              reference: '',
              note: 'I explicitly reopened this follow-up.',
              relatedId: completed.id
            },
            today()
          );
        }
        let next = updateHouseholdProgress(base, fields);
        const kind = form.elements.eventKind.value;
        if (kind) {
          const details = {
              kind,
              date: form.elements.eventDate.value,
              reference: form.elements.eventReference.value,
              note: form.elements.eventNote.value,
              relatedId: form.elements.relatedId.value
            },
            signature = JSON.stringify(details);
          if (c.pendingEvent?.signature !== signature)
            c.pendingEvent = {signature, id: crypto.randomUUID()};
          next = appendHouseholdProgressEvent(
            next,
            {id: c.pendingEvent.id, ...details},
            today()
          );
        }
        const nextCase = householdProgressCase(next, c.originalCase, c.id, {
            guidance: guide,
            reopen
          }),
          storageConsent =
            hasStorageConsent() || form.elements.storageConsent.checked;
        c.busy = true;
        const controls = [
            ...form.querySelectorAll('button,input,select,textarea')
          ],
          disabled = controls.map(control => control.disabled);
        controls.forEach(control => (control.disabled = true));
        let saved;
        try {
          saved = await onSave(nextCase, {
            councilId: c.councilId,
            identityScope: c.identityScope,
            originalCase: c.originalCase
              ? structuredClone(c.originalCase)
              : null,
            storageConsent,
            reopen
          });
        } finally {
          c.busy = false;
          if (current(c))
            controls.forEach(
              (control, index) => (control.disabled = disabled[index])
            );
        }
        if (!current(c)) return;
        if (!saved)
          throw new Error(
            'The save was not confirmed. Your entries remain here; check the saved case before retrying.'
          );
        c.originalCase = structuredClone(nextCase);
        c.value = next;
        c.pendingEvent = null;
        c.reopenEventId = null;
        render(c);
        toast?.(
          storageConsent
            ? 'Progress saved securely. Nothing was sent and no hold was created.'
            : 'Progress kept in this tab only; reload will lose it. Nothing was sent.'
        );
      } catch (failure) {
        if (current(c))
          error.textContent =
            failure.message || 'Could not save the progress record.';
      }
    });
  }
  return {open, clear};
}
