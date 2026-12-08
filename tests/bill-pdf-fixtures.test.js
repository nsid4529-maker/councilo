import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {readLocalBill, billComparisonSuggestions} from '../dist/free-check-bill.js';

// Actual PDFs and parser; the legacy build supplies the Node-only platform polyfills.
for (const [councilId, band, charge, accountReference] of [
  ['newham', 'C', '1800.00', 'SYNTHETIC-N-123'],
  ['southwark', 'D', '2200.00', 'SYNTHETIC-S-456']
]) {
  test(`${councilId} synthetic browser fixture extracts the six labelled comparison fields`, async () => {
    const bytes = await readFile(new URL(`./fixtures/synthetic-${councilId}-comparison.pdf`, import.meta.url));
    const file = new File([bytes], `synthetic-${councilId}-comparison.pdf`, {type:'application/pdf'});
    const read = await readLocalBill(file, {councilId}, async () => pdfjs);
    assert.match(read.text, /SYNTHETIC TEST DATA - NOT A REAL BILL/);
    assert.deepEqual(billComparisonSuggestions(read.text, councilId).fields,
      {band, taxYear:'2026/27', charge, from:'2026-04-01', to:'2027-03-31', accountReference});
    const otherCouncil = councilId === 'newham' ? 'southwark' : 'newham';
    assert.deepEqual(billComparisonSuggestions(read.text, otherCouncil).fields, {});
  });
}
