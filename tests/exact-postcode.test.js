import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { lookupExactCouncil, EXACT_POSTCODE_SOURCE } from '../dist/council-postcode-exact.js';

test('complete current public reference postcodes match the checked council', () => {
  for (const postcode of ['E16 1AA', ' e161aa ', 'E12 5PP', 'E15 1AA']) {
    assert.equal(lookupExactCouncil(postcode).council, 'newham');
    assert.equal(lookupExactCouncil(postcode).match, 'full-postcode');
  }
  assert.equal(lookupExactCouncil('SE1 0AB').council, 'southwark');
});

test('a real sector never makes an invented suffix or outside council an exact match', () => {
  for (const postcode of ['E16 1ZZ', 'E15 1ZZ', 'SE1 0ZZ', 'E1 6AA', 'SW1A 1AA']) {
    const result = lookupExactCouncil(postcode);
    assert.equal(result.status, 'unknown', postcode);
    assert.equal(result.council, undefined);
  }
});

test('large-user delivery codes do not automatically choose a residential council', () => {
  for (const postcode of ['E12 5DQ', 'SE1 0AA']) {
    const result = lookupExactCouncil(postcode);
    assert.equal(result.status, 'unknown');
    assert.equal(result.reason, 'large-user-postcode');
    assert.equal(result.council, undefined);
  }
});

test('invalid input fails without repairing a potentially different postcode', () => {
  for (const input of [null, undefined, 123, {}, '', 'E1 61AA', 'E 16 1AA', 'E16  1AA', 'E16\t1AA', 'E16 1AI', 'E16', 'E16 1AAxxx']) {
    assert.equal(lookupExactCouncil(input).status, 'invalid', String(input));
  }
});

test('source records the complete extract, conservative exclusions and address-level limitation', () => {
  assert.equal(EXACT_POSTCODE_SOURCE.rows, 11620);
  assert.equal(EXACT_POSTCODE_SOURCE.newhamRows + EXACT_POSTCODE_SOURCE.southwarkRows, EXACT_POSTCODE_SOURCE.rows);
  assert.equal(EXACT_POSTCODE_SOURCE.matchedPostcodes + EXACT_POSTCODE_SOURCE.largeUserPostcodes, EXACT_POSTCODE_SOURCE.rows);
  assert.equal(lookupExactCouncil('E16 1AA').source, EXACT_POSTCODE_SOURCE);
  assert.match(EXACT_POSTCODE_SOURCE.limitation, /crosses a boundary/);
  assert.ok(Object.isFrozen(EXACT_POSTCODE_SOURCE));
});

test('conflicting synthetic full-postcode records cannot silently pick one council', async () => {
  const code = await readFile(new URL('../dist/council-postcode-exact.js', import.meta.url), 'utf8');
  // Replace only the public reference table with deliberate duplicate and large-user fixtures.
  const synthetic = code.replace(/const groups = \[[\s\S]*?\n\];/, `const groups = [
    ['newham', 0, 'E161', 'AAAB'],
    ['southwark', 0, 'E161', 'AA'],
    ['newham', 1, 'E161', 'AB']
  ];`);
  assert.notEqual(synthetic, code);
  const { lookupExactCouncil: lookup } = await import(`data:text/javascript;base64,${Buffer.from(synthetic).toString('base64')}`);
  assert.equal(lookup('E16 1AA').status, 'ambiguous');
  assert.equal(lookup('E16 1AA').council, undefined);
  assert.equal(lookup('E16 1AB').reason, 'large-user-postcode');
});
