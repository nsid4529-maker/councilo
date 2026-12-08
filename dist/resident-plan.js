import {COUNCILS} from './councils.js';
import {singlePersonSavingExample} from './household.js';
import {adviceFor} from './free-check-advice.js';
import {BILL_REQUEST_GUIDANCE} from './council-bill-request-guidance.js';
import {jointLiabilityGuidance} from './council-liability-guidance.js';
import {BEREAVEMENT_GUIDANCE} from './bereavement-guidance.js';
import {RESIDENT_PLAN_GUIDANCE as general, RECOVERY_PLAN_GUIDANCE as recoveryPlan,
  NEWHAM_RESIDENT_PLAN_GUIDANCE as newhamPlan, NEWHAM_ENERGY_PAYMENT_GUIDANCE as newhamEnergy,
  SOUTHWARK_RESIDENT_PLAN_GUIDANCE as southwarkPlan} from './council-resident-plan-guidance.js';
import {MOMENTS} from './resident-moments.js';
export {MOMENTS} from './resident-moments.js';
const day = value => typeof value === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const today = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());
const own = (value, key) => Object.hasOwn(value, key);
const keys = ['moment', 'council', 'household', 'moneyTight', 'helper', 'date', 'situation',
  'changeKind', 'chaseStage', 'careKind', 'moveDate', 'printedDeadline', 'previousCouncil'];
function validated(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).some(key => !keys.includes(key)) ||
      !MOMENTS.some(item => item.id === input.moment)) throw new Error('Choose what is happening.');
  const result = {council: '', household: 'unknown', moneyTight: 'unknown', helper: false, date: '', situation: 'unknown',
    changeKind: 'other', chaseStage: 'unknown', careKind: 'unknown', moveDate: '', printedDeadline: '', previousCouncil: '', ...input};
  if (!['', 'unknown', 'elsewhere', 'newham', 'southwark'].includes(result.council) ||
      !['one-adult', 'students', 'mixed-students', 'flatshare', 'multiple-adults', 'unknown'].includes(result.household) ||
      !['yes', 'no', 'unknown'].includes(result.moneyTight) || typeof result.helper !== 'boolean' ||
      !['single-parent', 'flatmate-left', 'student', 'unknown'].includes(result.situation) ||
      !['flatmate-left', 'flatmate-joined', 'student', 'income', 'other'].includes(result.changeKind) ||
      !['reminder', 'final', 'summons', 'enforcement', 'unknown'].includes(result.chaseStage) ||
      !['bereavement', 'care', 'unknown'].includes(result.careKind) ||
      !['', 'newham', 'southwark', 'other'].includes(result.previousCouncil) ||
      ['date', 'moveDate', 'printedDeadline'].some(key => result[key] !== '' && !day(result[key])))
    throw new Error('Check the situation and leave uncertain answers as unknown.');
  return result;
}
const source = item => ({label: item.label || item.title, url: item.url});
const fresh = (config, date) => day(config.checked) && day(config.reviewAfter) && config.checked <= date && date < config.reviewAfter;
const step = (id, title, detail, route) => ({id, title, detail, action: {...route}});
const action = (label, url) => ({label, url});
const telephone = contact => action(`Call ${contact.name}`, 'tel:' + contact.phone.replace(/\s/g, ''));

// A short handoff plan, not an eligibility calculation, application or authority to act for another person.
export function buildResidentPlan(input, {asOf = today()} = {}) {
  const answers = validated(input);
  if (!day(asOf)) throw new Error('Check the guidance review date.');
  const {moment, household, moneyTight, helper, date, situation, changeKind, chaseStage, careKind, moveDate, printedDeadline} = answers;
  const council = own(COUNCILS, answers.council) ? COUNCILS[answers.council] : null;
  const their = helper ? 'their' : 'your';
  const national = adviceFor('newham', 'summons').find(item => item.name === 'National Debtline');
  const configs = [general], sources = [], caveats = [general.boundary, general.dateBoundary];
  if (helper) caveats.push(general.helperBoundary);
  let steps = [], related = [];
  const billCheck = (id = 'bill') => step(id, 'Compare the bill inside Councilo',
    `Use ${their} band, charge and billed dates to calculate a comparison with the published rates.`,
    {kind: 'bill-check', label: 'Compare my bill'});
  const adviser = () => step('advice', 'Speak to a debt adviser', 'Keep the notice and its dates ready. Check opening times.', telephone(national));
  const finder = () => step('find-council', 'Find the right council', 'Only Newham and Southwark have checked local plans here.', general.finder);
  const use = (config, entries = config.sources || []) => {
    configs.push(config); sources.push(...entries.map(source));
  };
  if (!council) {
    steps = moment === 'chased' || moment === 'cannot-pay' ? [adviser(), finder()] : [finder(), adviser()];
    sources.push(general.finder, {label: national.name, url: national.url});
    caveats.push('Councilo has not identified or checked this council. No local rule, form or entitlement is assumed.');
  } else {
    const householdGuidance = council.householdGuidance, reduction = council.ctrPreparationGuidance;
    const support = () => {
      use(reduction);
      caveats.push(council.supportGuidance.body, council.supportGuidance.universalCredit);
      if (reduction.missingAccountNote) caveats.push(reduction.missingAccountNote);
      return step('reduction', 'Check help for low income', 'Council Tax Reduction is separate from a discount. Check any existing claim first.',
        action('Check Council Tax Reduction', reduction.routes.application.url));
    };
    const discount = () => {
      use(householdGuidance, Object.values(householdGuidance.sources));
      caveats.push(householdGuidance.reviewNote, 'Check whether support is already included on the current bill before applying again.');
      if (household === 'one-adult' || (situation === 'single-parent' && household === 'unknown')) {
        sources.push(general.childSource);
        const example = singlePersonSavingExample(council.id, asOf);
        if (example) sources.push({label: `${council.name} published Council Tax charges`, url: example.source});
        const saving = example ? new Intl.NumberFormat('en-GB', {style: 'currency', currency: 'GBP', maximumFractionDigits: 0})
          .format(example.savingPence / 100) : '';
        return step('discount', `Check a possible ${council.verifiedRules.singlePersonDiscountPercent}% discount`,
          example ? `Estimate: about ${saving}/year, ${council.name} Band D (${example.taxYear}), if eligible and not already applied. ${general.children}`
            : `${general.children} Check who else lives there.`,
          {kind: 'bill-check', label: 'Calculate with my bill'});
      }
      if (['students', 'mixed-students'].includes(household) || situation === 'student') {
        const kind = household === 'students' ? 'all-student' : 'student-check';
        caveats.push(...householdGuidance.routes[kind].checklist);
        return step('student', household === 'students' ? 'Check a student exemption' : 'Check the students’ position',
          'Course rules and proof matter. Mixed households can still owe Council Tax.',
          action('Check student discount rules', householdGuidance.routes[kind].url));
      }
      if (household === 'flatshare') {
        const liability = jointLiabilityGuidance(council.id, {asOf});
        configs.push(liability); sources.push(...liability.routes); caveats.push(liability.explanation, liability.exceptions, liability.nextStep);
        return step('liability', 'Understand who can be asked to pay',
          'A flatmate agreement does not decide who owes the council. Joint liability can cover the whole bill; room-only tenancies can differ.',
          action('Check council liability guidance', householdGuidance.routes.liability.url));
      }
      return step('discounts', 'Check discounts for this home', 'Leave uncertain household details unknown until checked.',
        action('Check available discounts', council.discounts));
    };
    const instalments = () => {
      const config = BILL_REQUEST_GUIDANCE[council.id]; use(config, config.routes); caveats.push(config.note);
      return step('instalments', 'Ask about twelve payments', 'The council must confirm which schedule is available.',
        action('See payment options', config.routes[0].url));
    };
    const moving = () => {
      use(council.moveRecoveryGuidance); caveats.push(council.verifiedRules.moving, council.moveRecoveryGuidance.liabilityNote);
      const form = council.sources.find(item => item.title.endsWith('change of address form'));
      if (council.id === 'newham') {
        use(newhamPlan, [newhamPlan.movingSource, newhamPlan.benefitsSource, newhamPlan.ctrChangesSource]);
        caveats.push(newhamPlan.movingDetails);
      }
      if (council.id === 'southwark') {use(southwarkPlan, [southwarkPlan.movingSource]); caveats.push(southwarkPlan.movingDetails);}
      return {...step('register', moment === 'before-moving' ? 'Prepare the move report' : 'Report the move to Council Tax',
        council.id === 'newham' ? newhamPlan.movingReady.replace('Have ready:', helper ? 'Their move:' : 'Have ready:') :
          southwarkPlan.movingReady.replace('Have moving', helper ? 'Have their moving' : 'Have moving'),
        action(form ? 'Report a move' : 'See how to report a move', form?.url || council.moveRecoveryGuidance.routes.moving.url)),
        translationPending:true};
    };
    const energyPayment = () => {
      if (council.id !== 'newham' || !fresh(newhamEnergy, asOf) || asOf >= newhamEnergy.starts) return null;
      use(newhamEnergy, [newhamEnergy.source]); caveats.push(newhamEnergy.boundary);
      return {...step('energy-payment', 'Check the upcoming £100 Energy Payment', newhamEnergy.detail,
        action('Read Newham’s Energy Payment rules', newhamEnergy.source.url)), checked:newhamEnergy.checked, translationPending:true};
    };
    if (['before-moving', 'mid-move', 'just-moved'].includes(moment)) {
      steps.push(moving());
      const previous = own(COUNCILS, answers.previousCouncil) ? COUNCILS[answers.previousCouncil] : null;
      if (previous) use(previous.moveRecoveryGuidance);
      steps.push(step('old-council', previous ? `Tell ${previous.name} about the old home` : 'Tell the old council as well',
        previous?.id === council.id
          ? 'The same council needs both addresses. Include the old home in the moving report and keep its confirmation.'
          : 'Report leaving the old home separately. Keep the final bill and confirmation; moving out alone does not close the account.',
        action(previous ? `Report leaving the ${previous.name} home` : 'Find the old home’s council',
          previous?.moveRecoveryGuidance.routes.moving.url || general.finder.url)));
      if (moment === 'just-moved') steps.push(step('first-bill', 'After reporting, check the new bill',
        'Wait for the account or bill details from the council, then check the start date, address and discounts.',
        {kind: 'bill-check', label: 'Compare the bill when it arrives'}));
      steps.push(discount());
      if (moneyTight !== 'no' || household === 'one-adult' || situation === 'single-parent') steps.push(support());
      else if (moment !== 'just-moved') steps.push(instalments());
      caveats.push('Check existing move confirmations before sending another report. A date entered here is not evidence that a council was told.');
    } else if (moment === 'settled') {
      sources.push({label: `${council.name} Council Tax account`, url: council.account});
      steps.push(billCheck(), discount());
      if (moneyTight !== 'no' || household === 'one-adult' || situation === 'single-parent') steps.push(support());
      steps.push(instalments());
      const energy = energyPayment(); if (energy) steps.push(energy);
    } else if (moment === 'changed') {
      const config = council.householdProgressGuidance.maintenance; use(config);
      const kind = changeKind === 'other' && situation === 'flatmate-left' ? 'flatmate-left' : changeKind;
      const titles = {'flatmate-left': 'Report that the flatmate left', 'flatmate-joined': 'Report the new household member',
        student: 'Report the student-status change', income: 'Check help after an income change', other: 'Report what changed'};
      const route = kind === 'student' ? config.specialists.student :
        action('Tell the council about a change', config.householdReporting?.formUrl || config.routes['household-change'].url);
      if (kind === 'income') steps.push(support(), step('income-change', 'Already receiving Council Tax Reduction?',
        'Tell the council about the income change through its existing-claim instructions; do not assume your award updates automatically.',
        action('Check how to report an income change', council.ctrPreparationGuidance.routes.changes.url)));
      else steps.push(step('change', titles[kind],
        `Use the actual change date and check ${their} tenancy. A private split does not change liability.`,
        kind === 'student' ? action('Check student change instructions', route.url) : route), discount());
      if (kind !== 'income' && (moneyTight !== 'no' || household === 'one-adult' || situation === 'single-parent')) steps.push(support());
      steps.push(billCheck());
    } else if (moment === 'cannot-pay') {
      const oneAdult = household === 'one-adult' || (situation === 'single-parent' && household === 'unknown');
      steps = [support(), ...(oneAdult ? [discount()] : []), instalments()];
      const hardship = council.hardshipRequestGuidance; use(hardship, hardship.routes); caveats.push(hardship.note, hardship.distinction);
      steps.push(step('hardship', 'Ask about extra help', 'Discretionary help has separate rules. An enquiry does not change the bill.',
        action('See help with payments', council.help)), adviser());
      const energy = energyPayment();
      if (oneAdult) {if (energy) related = [energy];}
      else steps.push(energy || billCheck());
    } else if (moment === 'chased') {
      use(council.moveRecoveryGuidance); use(council.officialRouteDirectory, []);
      use(recoveryPlan, [recoveryPlan.sources.find(item => item.label.startsWith(council.name))]);
      if (council.paymentHelpGuidance?.warning) caveats.push(council.paymentHelpGuidance.warning);
      caveats.push(council.moveRecoveryGuidance.recoveryNote, council.moveRecoveryGuidance.paymentNote);
      const titles = {reminder: 'Contact the council about the reminder', final: 'Contact the council about the final notice',
        summons: 'Get advice about the summons', enforcement: 'Get advice about enforcement', unknown: 'Get help identifying the notice'};
      const urgent = ['summons', 'enforcement', 'unknown'].includes(chaseStage);
      const southwark = council.id === 'southwark';
      if (southwark) use(southwarkPlan, [southwarkPlan.recoverySource]);
      const stageDetail = southwark && southwarkPlan[chaseStage] || recoveryPlan.stages[chaseStage];
      const first = urgent ? {...adviser(), title: titles[chaseStage], detail: stageDetail, ...(southwark ? {translationPending:true} : {})}
        : {...step('contact', titles[chaseStage], stageDetail,
        action('Contact the council', council.contact)), ...(southwark ? {translationPending:true} : {})};
      const recovery = council.moveRecoveryGuidance.routes.recovery;
      const newhamSummons = council.id === 'newham' && chaseStage === 'summons';
      if (newhamSummons) {use(newhamPlan, [newhamPlan.recoverySource]); caveats.push(newhamPlan.summonsBoundary);}
      if (southwark && chaseStage === 'summons') caveats.push(southwarkPlan.summonsBoundary);
      if (southwark && chaseStage === 'enforcement') sources.push(southwarkPlan.supportSource);
      const localNotice = newhamSummons || southwark && ['summons', 'enforcement'].includes(chaseStage);
      steps = [first, urgent ? step('contact', 'Contact the council about the notice',
        chaseStage === 'summons' ? recoveryPlan.beforeHearing
          : chaseStage === 'enforcement' ? recoveryPlan.agentContact : recoveryPlan.dates,
        action('Contact the council', southwark && chaseStage === 'summons' ? southwarkPlan.courtEnquiry.url : council.contact)) : adviser(),
        {...step('notice-guidance', newhamSummons || southwark && chaseStage === 'summons' ? 'Check payment options before the hearing' :
          southwark && chaseStage === 'enforcement' ? 'Check Step-by-Step payment support' : 'Keep the notice and any written agreement',
          newhamSummons ? newhamPlan.summonsOptions : southwark && chaseStage === 'summons' ? southwarkPlan.summonsOptions :
            southwark && chaseStage === 'enforcement' ? southwarkPlan.stepByStep : recoveryPlan.dates,
          action('Read recovery and notice guidance', southwark && chaseStage === 'enforcement'
            ? southwarkPlan.supportSource.url : recovery?.url || council.help)),
          ...(localNotice ? {translationPending:true} : {})},
        step('dispute', 'Moved out before these charges?', 'If the billed period is disputed, prepare the facts for review.',
          {label: 'Prepare a post-move dispute', topic: 'recovery'}), support()];
    } else if (careKind === 'bereavement') {
      const config = council.bereavementGuidance, estate = BEREAVEMENT_GUIDANCE[council.id];
      use(config); use(estate); caveats.push(config.note, estate.notification.occupied, estate.notification.empty, ...estate.refund);
      const cruse = adviceFor(council.id, 'bereavement')[0]; sources.push({label: cruse.name, url: cruse.url});
      steps = [step('report-death', 'Tell the council about the death',
        council.id === 'southwark'
          ? 'Southwark has separate routes for a death in your household and an empty property. Choose the one that describes the home.'
          : 'Use Tell Us Once and ask Newham to check who still lives in the home. A death does not automatically close the Council Tax account.',
        action('See how to report a death', config.routes[0].url)),
        step('bereavement-support', 'Talk to someone about the bereavement',
          'Cruse offers emotional support, not Council Tax advice. Check opening times.', telephone(cruse)),
        step('exemptions', 'Check the bill after the death',
          'Ask who is now billed and whether a discount, empty-estate exemption or credit applies. Do not assume you must pay an estate bill personally.',
          action('Check exemptions', council.discounts)),
        {...step('bereavement-request', 'Ask for extra help with recovery contact',
          'Prepare a request for practical support or time to respond. This is not a death report and does not pause recovery.',
          {label:'Prepare a support request', kind:'bereavement-support'}), translationPending:true}];
    } else {
      use(council.householdProgressGuidance.maintenance);
      steps = [step('care-contact', careKind === 'care' ? 'Ask about the care-related change' : 'Ask which reporting route fits',
        'Tell the council whether the household or use of the home changed. Give any sensitive evidence only through its official process.',
        action('Contact the Council Tax team', council.contact)),
        step('care-discounts', 'Check care-related discounts and exemptions',
          'Explain whether care is at home or the person has moved into care, and who still lives there. The council decides any discount or exemption.',
          action('Check discounts and exemptions', council.discounts))];
    }
  }
  const current = configs.every(config => fresh(config, asOf));
  if (!current) {
    related = [];
    caveats.splice(0, caveats.length, general.boundary, general.dateBoundary, ...(helper ? [general.helperBoundary] : []),
      'Some source guidance needs a fresh check. Specific discount, reporting and recovery guidance has been withheld.');
    steps = [adviser(), council ? step('check-source', 'Check the council’s current guidance',
      'Ask about the current position before relying on this plan.', action('Open council website', council.hub)) : finder()];
  }
  sources.push({label: national.name, url: national.url});
  return {title: helper ? 'Their Council Tax plan' : 'Your Council Tax plan', moment, council: council?.id || '',
    helper, careKind, chaseStage, date, context: [
      ['before-moving', 'mid-move', 'just-moved'].includes(moment) && moveDate &&
        `Moving date entered by you: ${moveDate}. This does not decide liability or confirm a council report.`,
      moment === 'chased' && printedDeadline && `Notice date entered by you: ${printedDeadline}. Check the original notice; no deadline has been calculated.`
    ].filter(Boolean), steps: steps.slice(0, 5), related, caveats: [...new Set(caveats.filter(value => typeof value === 'string' && value))],
    sources: [...new Map(sources.map(item => [item.url, item])).values()],
    checked: configs.map(item => item.checked).sort().slice(-1)[0], reviewAfter: configs.map(item => item.reviewAfter).sort()[0],
    current, councilDecision: 'not-assessed'};
}
