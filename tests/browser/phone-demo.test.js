import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, mkdtemp, rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const root = fileURLToPath(new URL('../../', import.meta.url));
test('private static phone demo: local saves, PDF import, downloads and no API traffic', {timeout: 90000}, async () => {
  const output = await mkdtemp(join(tmpdir(), 'councilo-phone-test-'));
  let server, browser;
  try {
    execFileSync(process.execPath, [join(root, 'scripts/build-phone-demo.mjs'), output], {cwd: root});
    server = createServer(async (req, res) => {
      try {
        const pathname = new URL(req.url, 'http://localhost').pathname;
        const path = resolve(output, '.' + (pathname === '/' ? '/index.html' : pathname));
        if (!path.startsWith(output + '/')) throw new Error('Invalid path');
        const types = {js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', html: 'text/html', pdf: 'application/pdf'};
        res.writeHead(200, {'Content-Type': types[path.split('.').pop()] || 'application/octet-stream'});
        res.end(await readFile(path));
      } catch {res.writeHead(404); res.end();}
    });
    await new Promise((yes, no) => {server.once('error', no); server.listen(0, '127.0.0.1', yes);});
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({channel: 'chrome', headless: true});
    const context = await browser.newContext({viewport: {width: 390, height: 844}, serviceWorkers: 'block'});
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage(), errors = [], apiRequests = [];
    page.on('pageerror', e => {errors.push(e.message); console.error('Phone demo page error:', e.message);});
    page.on('request', r => {if (new URL(r.url()).pathname.startsWith('/api/')) apiRequests.push(r.url());});
    await page.goto(origin + '/index.html');
    assert.deepEqual(errors, []);
    await page.locator('#demo-banner').waitFor({state: 'visible'});
    const sessionCheck = await page.evaluate(async () => {
      try {const response = await fetch('/api/session'); return {status: response.status, body: await response.text()};}
      catch (error) {return {error: error.message};}
    });
    assert.equal(sessionCheck.status, 200, JSON.stringify(sessionCheck));
    await page.getByRole('button', {name: 'Open demo workspace', exact: true}).click();
    await page.locator('[data-view="cases"]').first().waitFor({state: 'visible'});
    assert.match(await page.locator('#demo-banner').innerText(), /No records are stored on a server/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.locator('.nav-item[data-view="cases"]').click();
    await page.locator('[data-action="case"]').first().click();
    const caseId = await page.locator('#case-edit-form').getAttribute('data-id');
    await page.locator('#case-edit-form [name="notes"]').fill('Synthetic note saved through the phone UI');
    await page.locator('button[form="case-edit-form"]').click();
    await page.locator('#dialog').waitFor({state: 'hidden'});
    const uiNote = await page.evaluate(async id => {
      const {workspace} = await (await fetch('/api/workspace')).json();
      return workspace.accounts.newham.cases.find(c => c.id === id)?.notes;
    }, caseId);
    assert.equal(uiNote, 'Synthetic note saved through the phone UI');
    const saved = await page.evaluate(async () => {
      const initial = await (await fetch('/api/workspace')).json();
      initial.workspace.accounts.newham.cases[0].notes = 'Synthetic browser phone edit';
      const {workspace, identityScope, revision} = initial;
      const response = await fetch('/api/workspace', {method: 'PUT', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({workspace, identityScope, revision, storageConsent: true})});
      return {status: response.status, result: await (await fetch('/api/workspace')).json()};
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.result.workspace.accounts.newham.cases[0].notes, 'Synthetic browser phone edit');
    await page.reload();
    const reset = await page.evaluate(async () => (await (await fetch('/api/workspace')).json()).workspace.accounts.newham.cases[0].notes);
    assert.notEqual(reset, 'Synthetic browser phone edit');
    await page.goto(origin + '/free-check.html');
    await page.locator('#open-bill-check').click();
    await page.locator('#bill-council').selectOption('newham');
    await page.locator('#bill-import-file').setInputFiles(join(root, 'tests/fixtures/synthetic-newham-comparison.pdf'));
    await page.locator('#bill-import-status').filter({hasText: /Review|review|proposed/}).waitFor();
    await page.locator('#bill-import-reviewed').check();
    await page.locator('#bill-import-use').click();
    assert.equal(await page.locator('#bill-charge').inputValue(), '1800.00');
    const pending = page.waitForEvent('download');
    await page.locator('#demo-banner a[download]').click();
    const download = await pending;
    assert((await readFile(await download.path())).toString().startsWith('%PDF-'));
    await page.goto(origin + '/free-check.html');
    await page.locator('#moment-options').getByRole('button', {name: 'I already live here', exact: true}).click();
    await page.locator('#skip-postcode').click();
    await page.locator('#council-options').getByRole('button', {name: 'Southwark', exact: true}).click();
    await page.locator('#household-options').getByRole('button', {name: 'One adult, not a full-time student', exact: true}).click();
    await page.locator('#money-options').getByRole('button', {name: 'No', exact: true}).click();
    await page.locator('#plan-return-options > summary').click();
    const planPending = page.waitForEvent('download');
    await page.locator('#download-plan-pdf').click();
    const planDownload = await planPending;
    assert((await readFile(await planDownload.path())).toString().startsWith('%PDF-'));
    assert.deepEqual(apiRequests, []);
    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    await browser?.close();
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    await rm(output, {recursive: true, force: true});
  }
});
