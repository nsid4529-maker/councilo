import test from 'node:test';
import assert from 'node:assert/strict';
import {receiptDocument, receiptPayment} from './helpers/payment-receipt-fixtures.js';
import {documentSummary} from '../dist/documents-model.js';
import {paymentWithReceipt} from '../dist/payment-receipts.js';
import {packFixture} from './helpers/payment-pack-fixtures.js';
import {arrangementComparisonCase, arrangementComparisonDraft} from '../dist/arrangement-comparison.js';
import {
  paymentPackComparisons,
  paymentPackCandidates,
  paymentPackRecordMatches,
  buildPaymentEvidencePack,
} from '../dist/payment-evidence-pack.js';
test('pack includes actual reviewed pages, exact account/year manifest and the saved unsent query in both councils', () => {
  for (const council of ['newham', 'southwark']) {
    const f = packFixture(council),
      html = buildPaymentEvidencePack(f);
    assert.equal(
      paymentPackCandidates(f.summaries, f.payments, f.comparison, f.item, council).length,
      1,
    );
    assert.ok(html.includes('src="data:image/png;base64,' + f.records[0].pages[0].png + '"'));
    assert.ok(html.includes('Instalment 1: due 2026-12-01'));
    assert.match(html, /Nothing has been submitted/);
    assert.match(html, /referenced archived copies attached/);
    assert.match(html, /default-src 'none'/);
  }
});
test('all resident content is escaped and HTML never loads a network resource or scripts', () => {
  const f = packFixture();
  f.item.title = '<img src=https://evil.example onerror=alert(1)>';
  const html = buildPaymentEvidencePack(f);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<script|src="https:/);
});
test('missing referenced copies and unlinked lines remain explicit, without pretending they are attached', () => {
  const f = packFixture('newham', {legacy: true});
  const other = '20000000-0000-4000-8000-000000000040';
  f.item.logs[0].text +=
    '\nPayment 2: date unknown; proof not linked; unknown.\nArchived copy ' + other;
  f.comparison = paymentPackComparisons(f.item, f.councilId)[0];
  const html = buildPaymentEvidencePack(f);
  assert.match(html, /some proof is missing/);
  assert.ok(html.includes('Not attached: ' + other));
  assert.match(html, /1 payment line\(s\) have no linked proof/);
});
test('stale comparison, wrong council/account/year/case and invalid review state cannot attach receipts', () => {
  const mutations = [
    (f) => (f.comparison.text += 'changed'),
    (f) => (f.councilId = 'southwark'),
    (f) => (f.records[0].council = 'southwark'),
    (f) => (f.records[0].caseId = 'other'),
    (f) => (f.records[0].metadata.accountReference = 'OTHER'),
    (f) => (f.records[0].metadata.taxYear = '2025/2026'),
    (f) => (f.records[0].reviewedAt = '2026-12-05T12:00:00.000Z'),
    (f) => (f.records[0].redactionConfirmed = false),
    (f) => (f.summaries[0].status = 'pending'),
    (f) => (f.payments[0].receipt.documentId = '20000000-0000-4000-8000-000000000040'),
    (f) => (f.payments[0].paid = false),
    (f) => (f.payments[0].year = '2025/26'),
    (f) => (f.payments[0].receipt.accountReference = 'OTHER'),
  ];
  for (const mutate of mutations) {
    const f = packFixture();
    mutate(f);
    assert.throws(() => buildPaymentEvidencePack(f));
  }
});
test('unknown metadata, bad PNG, missing record and duplicate documents fail closed', () => {
  for (const mutate of [
    (f) => (f.records[0].pages[0].png = 'javascript:bad'),
    (f) => (f.records[0] = null),
    (f) => f.records.push(f.records[0]),
    (f) => (f.records = []),
    (f) => {
      f.records[0].metadata.accountReference = '';
      f.summaries[0].metadata.accountReference = '';
    },
  ]) {
    const f = packFixture();
    mutate(f);
    assert.throws(() => buildPaymentEvidencePack(f));
  }
  const f = packFixture();
  assert.equal(
    paymentPackRecordMatches(null, f.summaries[0], f.payments, f.comparison, f.item, f.councilId),
    false,
  );
});
test('page and document caps bound assembled packs', () => {
  const f = packFixture('newham', {legacy: true});
  f.records[0].pages = Array.from({length: 8}, () => f.records[0].pages[0]);
  for (let i = 1; i < 4; i++) {
    const record = structuredClone(f.records[0]);
    record.id = `${i + 1}0000000-0000-4000-8000-000000000040`;
    f.records.push(record);
    f.summaries.push({...documentSummary(record), status: 'ready'});
    f.payments.push(
      paymentWithReceipt(
        {...receiptPayment(), id: 'payment-' + i, paid: true},
        record,
        'SYNTHETIC-ACCOUNT',
        '2026-12-04T12:00:00.000Z',
      ),
    );
    f.item.logs[0].text += '\nArchived copy ' + record.id;
  }
  f.comparison = paymentPackComparisons(f.item, f.councilId)[0];
  assert.throws(() => buildPaymentEvidencePack(f), /too large/);
  const many = packFixture('newham', {legacy: true});
  many.records = Array.from({length: 7}, () => many.records[0]);
  assert.throws(() => buildPaymentEvidencePack(many), /one to six/);
});
test('duplicates in the archive list are not selectable twice and unrelated receipts are not candidates', () => {
  const f = packFixture();
  assert.equal(
    paymentPackCandidates(
      [...f.summaries, ...f.summaries],
      f.payments,
      f.comparison,
      f.item,
      f.councilId,
    ).length,
    1,
  );
  f.comparison.referenceIds = [];
  assert.equal(
    paymentPackCandidates(f.summaries, f.payments, f.comparison, f.item, f.councilId).length,
    0,
  );
});

test('aggregate byte cap rejects several individually valid large receipt copies', async () => {
  const {deflateSync} = await import('node:zlib');
  const {randomFillSync} = await import('node:crypto');
  const chunk = (type, data) => {
    const result = Buffer.alloc(data.length + 12);
    result.writeUInt32BE(data.length);
    result.write(type, 4);
    data.copy(result, 8);
    let crc = 0xffffffff;
    for (const byte of result.subarray(4, -4)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    result.writeUInt32BE((crc ^ 0xffffffff) >>> 0, result.length - 4);
    return result;
  };
  const width = 900,
    height = 900,
    raw = randomFillSync(Buffer.alloc((width * 4 + 1) * height));
  for (let row = 0; row < height; row++) raw[row * (width * 4 + 1)] = 0;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
  const f = packFixture('newham', {legacy: true});
  f.records[0].pages = [{png, width, height, reviewed: true}];
  for (let index = 1; index < 4; index++) {
    const record = structuredClone(f.records[0]);
    record.id = `${index + 1}0000000-0000-4000-8000-000000000040`;
    f.records.push(record);
    f.summaries.push({...documentSummary(record), status: 'ready'});
    f.payments.push(
      paymentWithReceipt(
        {...receiptPayment(), id: 'large-' + index, paid: true},
        record,
        'SYNTHETIC-ACCOUNT',
        '2026-12-04T12:00:00.000Z',
      ),
    );
    f.item.logs[0].text += '\nArchived copy ' + record.id;
  }
  f.comparison = paymentPackComparisons(f.item, f.councilId)[0];
  assert.equal(
    paymentPackRecordMatches(
      f.records[0],
      f.summaries[0],
      f.payments,
      f.comparison,
      f.item,
      f.councilId,
    ),
    true,
  );
  assert.throws(() => buildPaymentEvidencePack(f), /too large/);
});


test('writer to stored JSON to pack uses structured facts even when the edited query contradicts the old wording', () => {
  for (const councilId of ['newham', 'southwark']) {
    const f = packFixture(councilId);
    const foreign = '20000000-0000-4000-8000-000000000040';
    const draft = `Resident-edited wording only. Account OTHER; year 2025/26; arrangement UNKNOWN. Archived copy ${foreign}`;
    const base = {id: f.item.id, title: f.item.title, logs: []};
    f.item = JSON.parse(JSON.stringify(arrangementComparisonCase(base, f.value, draft, '2026-12-06')));
    const choices = paymentPackComparisons(f.item, councilId);
    assert.equal(choices.length, 1, 'Generated log is not exposed as a duplicate legacy comparison');
    f.comparison = choices[0];
    assert.equal(f.comparison.source, 'structured');
    assert.equal(f.comparison.accountReference, 'SYNTHETIC-ACCOUNT');
    assert.equal(f.comparison.taxYear, '2026/2027');
    assert.deepEqual(f.comparison.referenceIds, [f.records[0].id]);
    assert.equal(f.comparison.unlinkedCount, 0);
    assert.match(buildPaymentEvidencePack(f), /Resident-edited wording only/);
  }
});

test('new records use explicit proof IDs; descriptive text cannot add a receipt or hide missing evidence', () => {
  const f = packFixture();
  const original = structuredClone(f.value.payments[0]);
  f.value.payments[0].proofReference = 'The receipt wording has changed completely';
  f.value.payments.push({...original, id: 'unlinked', sourceId: '', reference: 'SECOND',
    proofDocumentId: '', proofReference: 'Archived copy 20000000-0000-4000-8000-000000000040'});
  f.item = arrangementComparisonCase({id: f.item.id, title: f.item.title, logs: []}, f.value,
    arrangementComparisonDraft(f.value, '2026-12-06'), '2026-12-06');
  f.comparison = paymentPackComparisons(f.item, f.councilId)[0];
  assert.equal(f.comparison.source, 'structured');
  assert.deepEqual(f.comparison.referenceIds, [f.records[0].id]);
  assert.equal(f.comparison.unlinkedCount, 1);
  const html = buildPaymentEvidencePack(f);
  assert.match(html, /some proof is missing/);
  assert.match(html, /1 payment line\(s\) have no linked proof/);
});

test('legacy notes stay labelled and accessible without migration alongside new structured comparisons', () => {
  const f = packFixture('newham', {legacy: true});
  const old = JSON.stringify(f.item);
  assert.equal(f.comparison.source, 'legacy-log');
  assert.match(buildPaymentEvidencePack(f), /Older saved comparison/);
  assert.equal(JSON.stringify(f.item), old);
  const value = structuredClone(f.value); value.arrangementReference = 'SECOND';
  const next = arrangementComparisonCase(f.item, value, arrangementComparisonDraft(value, '2026-12-06'), '2026-12-06');
  const choices = paymentPackComparisons(next, 'newham');
  assert.equal(choices.length, 2);
  assert.deepEqual(choices.map(c => c.source).sort(), ['legacy-log', 'structured']);
  assert.equal(choices.find(c => c.source === 'legacy-log').text, f.item.logs[0].text);
});

test('malformed or foreign structured records fail closed rather than falling back to their generated log', () => {
  for (const mutate of [
    f => {f.item.arrangementComparison.version = 99;},
    f => {f.item.arrangementComparison.councilId = 'southwark';},
    f => {f.item.arrangementComparison.entries[0].value.councilId = 'southwark';},
    f => {f.item.arrangementComparison.entries[0].value.payments[0].proofDocumentId = 'javascript:bad';},
    f => {f.item.arrangementComparison = null;}
  ]) {
    const f = packFixture(); mutate(f);
    assert.deepEqual(paymentPackComparisons(f.item, f.councilId), []);
    assert.throws(() => buildPaymentEvidencePack(f), /saved comparison changed/);
  }
});


test('stored human wording can evolve without changing structured proof selection', () => {
  const f = packFixture();
  const entry = f.item.arrangementComparison.entries[0];
  entry.text = 'Different human-readable snapshot; no account or archive phrases here.';
  f.item.logs[entry.logIndex].text = entry.text;
  f.comparison = paymentPackComparisons(f.item, f.councilId)[0];
  assert.equal(f.comparison.source, 'structured');
  assert.deepEqual(f.comparison.referenceIds, [f.records[0].id]);
  assert.equal(paymentPackCandidates(f.summaries, f.payments, f.comparison, f.item, f.councilId).length, 1);
  assert.match(buildPaymentEvidencePack(f), /Different human-readable snapshot/);
});
