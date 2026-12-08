import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {chromium} from 'playwright-core';
import {createDemoServer} from '../../scripts/demo.mjs';
import {captureCandidate} from '../../scripts/candidate-evidence.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const catalog = JSON.parse(await readFile(join(root, 'production/resident-journeys.json'), 'utf8'));
const output = join(root, 'production/verification');
const results = [];
let server, browser, origin, candidate, setupError;
const startedAt = new Date().toISOString();
before(async () => {
  try {
    candidate = await captureCandidate(root);
    server = createDemoServer();
    await new Promise((resolve, reject) => {
      server.once('error', reject); server.listen(0, '127.0.0.1', resolve);
    });
    origin = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({channel:'chrome', headless:true});
  } catch (error) {setupError = error; throw error;}
});
after(async () => {
  const browserVersion = browser?.version() || null;
  await browser?.close();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  const current = await captureCandidate(root);
  const stale = !candidate || candidate.sourceHash !== current.sourceHash;
  const expected = catalog.journeys.length * Object.keys(catalog.viewports).length;
  await mkdir(output, {recursive:true});
  await writeFile(join(output, 'resident-journeys.json'), JSON.stringify({
    schemaVersion:1, startedAt, completedAt:new Date().toISOString(), candidate, observedCandidate:current,
    status:setupError ? 'blocked' : stale ? 'stale' : results.length === expected && results.every(r => r.status === 'passed') ? 'passed' : 'failed',
    browser:{engine:'chromium', channel:'chrome', version:browserVersion, headless:true, freshContexts:true},
    syntheticOnly:true, externalNetwork:'blocked', serviceWorkers:'blocked', hostedIdentityVerified:false,
    expected, setupError:setupError?.message || null, results
  }, null, 2) + '\n');
  assert(!stale, 'Source changed during browser verification; rerun on the final candidate.');
});

const visible = async (page, selector) => page.locator(selector).waitFor({state:'visible'});
async function text(page, selector, pattern) {
  await page.locator(selector).filter({hasText:pattern}).waitFor({state:'visible'});
  return page.locator(selector).innerText();
}
async function startPlan(page, moment, council) {
  await page.goto(origin + '/free-check.html');
  await page.locator('#moment-options').getByRole('button', {name:moment, exact:true}).click();
  await page.locator('#skip-postcode').click();
  await page.locator('#council-options').getByRole('button', {name:council, exact:true}).click();
}
async function household(page, label = 'One adult, not a full-time student') {
  await page.locator('#household-options').getByRole('button', {name:label, exact:true}).click();
  await page.locator('#money-options').getByRole('button', {name:'No', exact:true}).click();
  await visible(page, '#plan-screen');
  assert(await page.locator('#resident-plan-steps > li').count() <= 5);
}
async function account(page, council = 'newham') {
  await page.goto(origin + '/index.html');
  await page.getByRole('button', {name:'Open demo workspace', exact:true}).click();
  await visible(page, '[data-view="cases"]');
  const select = page.locator('#council-select');
  if (await select.inputValue() !== council) {
    await select.selectOption(council);
    await visible(page, '#dialog[open]');
    await page.locator('#dialog-close').click();
  }
}
async function bill(page, council) {
  await page.goto(origin + '/free-check.html');
  await page.locator('#open-bill-check').click();
  await page.locator('#bill-council').selectOption(council);
  await page.locator('#bill-import-file').setInputFiles(join(root, 'tests/fixtures/synthetic-' + council + '-comparison.pdf'));
  await text(page, '#bill-import-status', /Review|review|proposed/);
  await page.locator('#bill-import-use').click();
  await text(page, '#bill-import-status', /tick the review box first/);
  assert.equal(await page.locator('#bill-charge').inputValue(), '');
  await page.locator('#bill-import-reviewed').check();
  await page.locator('#bill-import-use').click();
  assert.equal(await page.locator('#bill-council').inputValue(), council);
  assert.equal(await page.locator('#bill-year').inputValue(), '2026/27');
  assert(await page.locator('#bill-band').inputValue());
  assert(await page.locator('#bill-charge').inputValue());
  await page.locator('#bill-adjustment').selectOption('none');
  await page.locator('#bill-scope').check();
  await page.locator('#bill-check-form').getByRole('button', {name:'Compare these figures'}).click();
  await visible(page, '#bill-check-result');
  assert.equal(await page.locator('#bill-check-error').innerText(), '');
}

const scenarios = {
  async 'missed-move-out'(page) {
    await account(page);
    await page.locator('.nav-item[data-view="cases"]').click();
    await page.locator('[data-action="move-recovery"]').click();
    const form = page.locator('#move-recovery-form');
    await form.locator('[name="oldAddress"]').fill('10 Synthetic Old Street, London');
    await form.locator('[name="oldPostcode"]').fill('E16 1AA');
    await form.locator('[name="accountReference"]').fill('SYNTHETIC-MOVE-26');
    await form.locator('[name="moveOutDate"]').fill('2026-11-01');
    await form.locator('[name="tenancyEndDate"]').fill('2026-11-01');
    await form.locator('[name="referralOrganisation"]').fill('Synthetic recovery team');
    await form.locator('[name="priorReport"]').selectOption('not-reported');
    await page.locator('#recovery-build-draft').click();
    const draft = await form.locator('[name="draft"]').inputValue();
    assert.match(draft, /SYNTHETIC-MOVE-26/); assert.match(draft, /2026-11-01/); assert.match(draft, /recovery or collection action can be paused/);
    assert.match(draft, /does not mean a pause has been agreed/);
    await form.locator('[name="reviewed"]').check();
    if (!await form.locator('[name="storageConsent"]').isChecked()) await form.locator('[name="storageConsent"]').check();
    const saved = page.waitForResponse(r => r.url() === origin + '/api/workspace' && r.request().method() === 'PUT' && r.status() === 200);
    await form.getByRole('button', {name:'Save this recovery step'}).click();
    await saved;
    await text(page, '#toast', /Recovery record saved securely/);
    const workspace = (await (await fetch(origin + '/api/workspace')).json()).workspace;
    const record = workspace.accounts.newham.cases.find(item => item.moveRecovery?.accountReference === 'SYNTHETIC-MOVE-26').moveRecovery;
    assert.equal(record.oldAddress, '10 Synthetic Old Street, London'); assert.equal(record.moveOutDate, '2026-11-01');
    assert.equal(record.priorReport, 'not-reported'); assert.equal(record.referralOrganisation, 'Synthetic recovery team');
    assert.deepEqual(record.events, []);
  },
  async 'between-councils'(page) {
    await startPlan(page, 'I’m moving soon', 'Southwark');
    await page.locator('#move-date').fill('2026-12-20');
    await page.locator('#old-address').fill('10 Synthetic Old Street, London');
    await page.locator('#previous-council').selectOption('newham');
    await page.locator('#context-form').getByRole('button', {name:'Continue'}).click();
    await household(page);
    const plan = await page.locator('#plan-screen').innerText();
    assert.match(plan, /Newham/); assert.match(plan, /Southwark/); assert.match(plan, /20 December 2026|2026-12-20/);
    assert.match(plan, /Nothing submitted/);
  },
  async summons(page) {
    await startPlan(page, 'I’m being chased', 'Southwark');
    await page.locator('#chase-stage').selectOption('summons');
    await page.locator('#printed-deadline').fill('2026-12-20');
    await page.locator('#context-form').getByRole('button', {name:'Continue'}).click();
    const plan = await text(page, '#plan-screen', /summons|hearing/i);
    assert.match(plan, /20 December 2026|2026-12-20/); assert.match(plan, /advice|adviser/i);
    assert.match(plan, /Nothing submitted/);
    assert(await page.locator('#resident-plan-steps [data-demo-blocked]').count() > 0);
  },
  async 'student-description'(page) {
    await startPlan(page, 'I already live here', 'Newham');
    await page.locator('#household-own-words > summary').click();
    await page.locator('#household-description').fill('three of us, all students');
    await text(page, '#household-inference-summary', /could not reliably/);
    assert.equal(await page.locator('#household-student-question').isVisible(), true);
    await page.locator('#household-description').fill('three of us, all full-time students');
    await text(page, '#household-inference-summary', /full-time students/i);
    assert.equal(await page.locator('#household-adult-question').isVisible(), false);
    assert.equal(await page.locator('#household-student-question').isVisible(), false);
    await page.locator('#household-description-form').getByRole('button', {name:'Use my description'}).click();
    await page.locator('#money-options').getByRole('button', {name:'No', exact:true}).click();
    await text(page, '#resident-plan-steps', /student/i);
  },
  async 'missing-payment'(page) {
    await page.goto(origin + '/free-check.html'); await page.locator('#open-payment-tool').click();
    await page.locator('#tool-council').selectOption('southwark');
    await page.locator('#tool-date').fill('2026-11-15'); await page.locator('#tool-amount').fill('123.45');
    await page.locator('#tool-reference').fill('SYNTHETIC-RECEIPT-1');
    await page.getByRole('button', {name:'Prepare my next step'}).click();
    await visible(page, '#tool-draft');
    const draft = await page.locator('#tool-draft').inputValue();
    assert.match(draft, /123\.45/); assert.match(draft, /2026-11-15/); assert.match(draft, /SYNTHETIC-RECEIPT-1/);
    await text(page, '#specialist-tools-screen', /nothing sent|Nothing has been sent/);
  },
  async 'newham-pdf-letter'(page) {
    await bill(page, 'newham');
    assert.equal(await page.locator('#bill-charge').inputValue(), '1800.00');
    await text(page, '#bill-check-result', /71\.80/);
    await page.locator('#bill-letter-name').fill('Synthetic Alex');
    await page.locator('#bill-letter-reference').fill('SYNTHETIC-BILL-26');
    await page.locator('#bill-letter-prepare').click();
    await text(page, '#bill-letter-status', /Letter prepared/);
    const letter = await page.locator('#bill-letter-output').inputValue();
    assert.match(letter, /SYNTHETIC-BILL-26/); assert.match(letter, /71\.80/);
    await text(page, '#bill-letter-destination', /Where to send it/);
  },
  async 'southwark-pdf'(page) {
    await bill(page, 'southwark');
    assert.match(await page.locator('#bill-check-result').innerText(), /estimate|matches/i);
    assert.match(await page.locator('#bill-result-source').innerText(), /Southwark/i);
  },
  async 'refund-preparation'(page) {
    await account(page);
    await page.locator('.nav-item[data-view="payments"]').click();
    await page.getByText('Refunds and payment problems', {exact:true}).click();
    await page.locator('[data-action="refund"]').click();
    const form = page.locator('#refund-form');
    await form.locator('[name="accountReference"]').fill('SYNTHETIC-REFUND-26');
    await form.locator('[name="taxYear"]').fill('2026/2027');
    await form.locator('[name="sourceKind"]').selectOption('resident');
    await form.locator('[name="sourceReference"]').fill('Synthetic credit confirmation');
    await form.locator('[name="sourceDate"]').fill('2026-12-01');
    await form.locator('[name="creditPence"]').fill('50.00');
    await form.locator('[name="requestedPence"]').fill('50.00');
    await form.locator('[name="action"]').selectOption('review');
    await form.locator('[name="confirmed"]').check();
    if (!await form.locator('[name="storageConsent"]').isChecked()) await form.locator('[name="storageConsent"]').check();
    const saved = page.waitForResponse(r => r.url() === origin + '/api/workspace' && r.request().method() === 'PUT' && r.status() === 200);
    await form.getByRole('button', {name:'Save this refund step'}).click();
    await saved;
    await text(page, '#toast', /Refund step saved securely/);
    await text(page, '#dialog-content', /Reviewed request text — not sent/);
    assert.match(await page.locator('#dialog-content textarea[readonly]').inputValue(), /SYNTHETIC-REFUND-26/);
    assert.equal(await form.locator('[name*=bank]').count(), 0);
    const workspace = (await (await fetch(origin + '/api/workspace')).json()).workspace;
    const refund = workspace.accounts.newham.cases.find(item => item.refund?.accountReference === 'SYNTHETIC-REFUND-26').refund;
    assert.equal(refund.creditPence, 5000); assert.equal(refund.sourceReference, 'Synthetic credit confirmation');
    assert.equal(refund.sentOn, ''); assert.equal(refund.receivedOn, ''); assert.equal(refund.receivedPence, null);
  },
  async 'return-and-download'(page) {
    await startPlan(page, 'I already live here', 'Newham'); await household(page);
    const before = await page.locator('#resident-plan-steps').innerText();
    await page.reload(); await visible(page, '#plan-screen');
    assert.equal(await page.locator('#resident-plan-steps').innerText(), before);
    await page.goBack(); await visible(page, '#money-screen');
    await page.locator('#money-options').getByRole('button', {name:'No', exact:true}).click();
    await page.locator('#plan-return-options > summary').click();
    const pending = page.waitForEvent('download'); await page.locator('#download-plan-pdf').click();
    const download = await pending, bytes = await readFile(await download.path());
    assert.match(download.suggestedFilename(), /\.pdf$/); assert(bytes.toString().startsWith('%PDF-'));
    assert.match(bytes.toString(), /Councilo/); assert.match(bytes.toString(), /%%EOF/);
  },
  async 'unsaved-case'(page) {
    await account(page, 'southwark');
    await page.locator('[data-view="cases"]').click();
    assert.equal(new URL(page.url()).hash, '#cases');
    await page.reload();
    assert.equal(new URL(page.url()).hash, '#cases');
    await page.getByRole('button', {name:'Open demo workspace', exact:true}).click();
    await visible(page, '[data-view="cases"][aria-current="page"]');
    await page.locator('[data-action="case"]').first().click();
    await page.locator('#case-edit-form [name="notes"]').fill('Synthetic unsaved note');
    const pending = page.waitForEvent('dialog').then(async dialog => {
      const type = dialog.type();
      await dialog.dismiss();
      assert.equal(type, 'confirm');
    });
    await Promise.all([pending, page.keyboard.press('Escape')]);
    assert.equal(await page.locator('#case-edit-form [name="notes"]').inputValue(), 'Synthetic unsaved note');
    assert.equal(await page.locator('#dialog').isVisible(), true);
  }
};

assert(catalog.journeys.length >= 8 && catalog.journeys.length <= 10, 'Keep 8–10 concrete resident journeys');
assert.equal(new Set(catalog.journeys.map(journey => journey.id)).size, catalog.journeys.length, 'Journey IDs must be unique');
assert(catalog.journeys.every(journey => typeof scenarios[journey.id] === 'function'), 'Every catalog journey needs a real browser scenario');
assert.deepEqual(Object.keys(catalog.viewports).sort(), ['desktop', 'phone'], 'Both desktop and phone-width journeys are required');

for (const journey of catalog.journeys) for (const [viewport, size] of Object.entries(catalog.viewports)) {
  test(journey.id + ' / ' + viewport, {timeout:45000}, async t => {
    const result = {id:journey.id, viewport, status:'failed'}; const started = Date.now();
    assert.equal((await fetch(origin + '/__demo__/reset', {method:'POST', headers:{origin}})).status, 200);
    const context = await browser.newContext({viewport:size, acceptDownloads:true, serviceWorkers:'block'});
    const closeOnAbort = () => { void context.close().catch(() => {}); };
    t.signal.addEventListener('abort', closeOnAbort, {once:true});
    if (t.signal.aborted) closeOnAbort();
    const denied = [], pageErrors = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
      denied.push(url.origin); return route.abort('blockedbyclient');
    });
    const page = await context.newPage(); page.setDefaultTimeout(6000);
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.clock.setFixedTime(new Date('2026-12-07T12:00:00Z'));
    try {
      assert.equal(typeof scenarios[journey.id], 'function');
      await scenarios[journey.id](page);
      assert.deepEqual(pageErrors, [], 'No uncaught page errors');
      assert.deepEqual(denied, [], 'Journey must not try to contact external services');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      assert.equal(overflow, false, 'No horizontal page overflow');
      result.status = 'passed';
    } catch (error) {
      result.error = error.message;
      await mkdir(join(output, 'journey-screenshots'), {recursive:true});
      result.screenshot = 'production/verification/journey-screenshots/' + journey.id + '-' + viewport + '.png';
      await page.screenshot({path:join(root, result.screenshot), fullPage:true, timeout:3000}).catch(() => {});
      throw error;
    } finally {
      result.durationMs = Date.now() - started; result.externalRequestsBlocked = denied;
      results.push(result);
      t.signal.removeEventListener('abort', closeOnAbort);
      await context.close();
    }
  });
}
