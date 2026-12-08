import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {COUNCILS} from '../dist/councils.js';
import {
  guidanceStatus,
  paymentReviewGuidance
} from '../dist/guidance-status.js';
import {escapeHTML} from '../dist/model.js';
import {codeIndex} from './helpers/source-code.js';
const asOf = '2026-12-05';
const app = fs.readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
function publicGuidance(council, date = asOf) {
  const runtime = vm.createContext({
    council: () => council,
    guidanceStatus,
    paymentReviewGuidance,
    today: () => date,
    esc: escapeHTML,
    date: value => value,
    link: (url, label) =>
      `<a href="${escapeHTML(url)}">${escapeHTML(label)}</a>`
  });
  vm.runInContext(
    app.slice(
      codeIndex(app, 'function sourceGuidance('),
      codeIndex(app, 'function councilPaymentGuidance(')
    ),
    runtime
  );
  return runtime.sourceGuidance();
}
test('existing council wording and source dates are reused without extrapolating a banding rule', () => {
  for (const c of Object.values(COUNCILS)) {
    const before = structuredClone(c),
      general = paymentReviewGuidance(c, {asOf}),
      ctr = paymentReviewGuidance(c, {context: 'ctr', asOf});
    assert.equal(general.current, true);
    assert.equal(ctr.current, true);
    assert.equal(general.paragraphs[0], c.moveRecoveryGuidance.paymentNote);
    assert.equal(
      ctr.paragraphs[0],
      c.householdProgressGuidance.ctr.checklist.at(-1)
    );
    assert.match(
      general.paragraphs.join('\n'),
      /For banding or another decision/
    );
    assert.match(
      ctr.paragraphs.join('\n'),
      /Council Tax Reduction review or appeal/
    );
    assert.match(
      general.paragraphs.join('\n'),
      /request, acknowledgement or complaint is not a hold/
    );
    for (const value of [general, ctr]) {
      assert.equal(value.canChangePayment, false);
      assert.equal(value.canConfirmHold, false);
      assert(value.routes.some(r => r.url === c.help));
      assert(value.routes.some(r => r.url === c.contact));
    }
    assert.deepEqual(c, before);
  }
  assert.match(
    paymentReviewGuidance(COUNCILS.southwark, {asOf}).paragraphs[0],
    /continue paying/
  );
  assert.match(
    paymentReviewGuidance(COUNCILS.newham, {asOf}).paragraphs[0],
    /does not change the bill, payment requirements/
  );
});
test('missing, expired, future and unverified records suppress payment assertions while retaining safe help routes', () => {
  for (const mutate of [
    c => delete c.paymentReviewGuidance,
    c => (c.paymentReviewGuidance.general.reviewAfter = asOf),
    c => (c.paymentReviewGuidance.general.checked = '2026-12-06'),
    c => (c.paymentReviewGuidance.general.availability = 'unverified'),
    c => (c.paymentReviewGuidance.general.note = null)
  ]) {
    const c = structuredClone(COUNCILS.southwark);
    mutate(c);
    const result = paymentReviewGuidance(c, {asOf});
    assert.equal(result.current, false);
    assert.match(result.paragraphs[0], /not been verified/);
    assert.doesNotMatch(result.paragraphs[0], /Southwark says/);
    assert(result.routes.some(r => r.url === c.contact));
    assert(result.routes.some(r => r.url === c.help));
  }
  for (const context of ['unknown', ['ctr'], null])
    assert.equal(
      paymentReviewGuidance(COUNCILS.newham, {context, asOf}).current,
      false
    );
  assert.equal(paymentReviewGuidance({id: 'other'}, {asOf}).routes.length, 0);
});
test('public appeal guidance is visible for both councils, escaped and read-only including source conflicts', () => {
  for (const original of Object.values(COUNCILS)) {
    const c = structuredClone(original),
      before = structuredClone(c),
      html = publicGuidance(c);
    assert.match(html, /Payments while a decision is reviewed/);
    assert(html.includes(escapeHTML(c.moveRecoveryGuidance.paymentNote)));
    assert(html.includes(escapeHTML(c.help)));
    assert.match(html, /not payment or appeal deadlines/);
    assert.deepEqual(c, before);
  }
  const c = structuredClone(COUNCILS.newham);
  c.paymentReviewGuidance.general.note = '<img src=x onerror=alert(1)>';
  c.paymentReviewGuidance.general.source = {
    url: 'javascript:alert(1)',
    label: 'unsafe'
  };
  c.paymentReviewGuidance.advice = {
    url: 'https://user:secret@example.invalid',
    label: 'credential URL'
  };
  const html = publicGuidance(c);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img src=x|href="javascript:|user:secret/);
  const expired = publicGuidance(COUNCILS.southwark, '2027-02-01');
  assert.match(expired, /Payment instructions have not been verified/);
  assert.match(expired, /source review/);
});
