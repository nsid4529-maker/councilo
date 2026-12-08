import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {lookupCouncil, POSTCODE_SOURCE} from '../dist/council-postcode.js';

test('offline sector suggestions always require confirmation and never retain a full postcode', () => {
  for (const [input, council, sector] of [['e16 1aa', 'newham', 'E16 1'], [' SE172AA ', 'southwark', 'SE17 2']]) {
    assert.deepEqual(lookupCouncil(input), {status: 'suggested', councils: [council], sector, requiresConfirmation: true});
  }
  const mutated = lookupCouncil('E16 1AA'); mutated.councils.push('lambeth');
  assert.deepEqual(lookupCouncil('E16 1AA').councils, ['newham']);
});

test('cross-boundary sectors stay ambiguous even when only one supported council is a candidate', () => {
  for (const [input, council] of [['E15 2AA', 'newham'], ['E12 5AA', 'newham'], ['SE1 7AA', 'southwark'], ['SE19 1AA', 'southwark']]) {
    const found = lookupCouncil(input);
    assert.equal(found.status, 'ambiguous'); assert.deepEqual(found.councils, [council]);
    assert.equal(found.requiresConfirmation, true);
  }
});

test('outside areas and adjacent prefixes never silently become a supported borough', () => {
  for (const input of ['E1 1AA', 'SE10 1AA', 'E17 1AA', 'SW1A 1AA', 'CF10 1AA', 'EH1 1AA', 'BT1 1AA']) {
    const found = lookupCouncil(input);
    assert.equal(found.status, 'unknown', input); assert.deepEqual(found.councils, []);
    assert.equal(found.requiresConfirmation, true);
  }
});

test('missing, malformed, partial and hostile postcodes never become a council suggestion', () => {
  for (const input of ['', 'E16', 'E16 1', 'E16 1AAA', 'E16 1AA extra', 'E1 61AA', 'QQ1 1AA', 'SE17\t2AA',
    '__proto__', '<script>', {}, [], null, undefined, 161, 'x'.repeat(100000)]) {
    assert.deepEqual(lookupCouncil(input), {status: 'invalid', councils: [], sector: '', requiresConfirmation: true});
  }
});

test('the shipped lookup is offline, attributed and limited to supported council candidates', async () => {
  const source = await readFile(new URL('../dist/council-postcode.js', import.meta.url), 'utf8');
  assert.equal(POSTCODE_SOURCE.checked, '2026-12-06');
  for (const attribution of ['Office for National Statistics', 'Royal Mail', 'OS data']) assert(POSTCODE_SOURCE.attribution.includes(attribution));
  assert(!/fetch\(|XMLHttpRequest|localStorage|sessionStorage/.test(source));
  const rows = [...source.matchAll(/^  '([^']+)': \['(newham|southwark)', (true|false)\],$/gm)];
  assert.equal(rows.length, 91); assert.equal(rows.filter(row => row[3] === 'true').length, 34);
  for (const [, sector, council, ambiguous] of rows) {
    const found = lookupCouncil(sector + 'AA');
    assert.equal(found.status, ambiguous === 'true' ? 'ambiguous' : 'suggested', sector);
    assert.deepEqual(found.councils, [council]);
  }
});
