import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {encryptCaseFile, decryptCaseFile, isValidPrivateCase, MAX_PRIVATE_CASE_FILE_BYTES} from '../dist/private-case-file.js';

const password = 'Synthetic private file passphrase';
const payload = () => ({version: 1, councilId: 'newham', topic: 'wrong-start',
  fields: {billedFrom: '2026-01-01', actualStart: '2026-02-01', fullName: 'Synthetic Alex'},
  draft: 'Synthetic draft — no council submission.\nPlease check the start date.', checkedAt: '2026-12-06'});
const failure = /Could not unlock this case file/;

test('encrypted case round trips without disclosing the draft and each save has fresh randomness', async () => {
  const input = payload();
  const first = await encryptCaseFile(input, password), second = await encryptCaseFile(input, password);
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext, second.ciphertext);
  assert(!JSON.stringify(first).includes('Synthetic Alex'));
  assert(!JSON.stringify(first).includes('newham'));
  assert(JSON.stringify(first).length < MAX_PRIVATE_CASE_FILE_BYTES);
  assert.deepEqual(await decryptCaseFile(first, password), input);
  assert.deepEqual(await decryptCaseFile(second, password), input);
});

test('wrong passphrases, ciphertext changes and malformed envelopes fail with the same useful error', async () => {
  const file = await encryptCaseFile(payload(), password);
  const changed = {...file, ciphertext: (file.ciphertext[0] === 'A' ? 'B' : 'A') + file.ciphertext.slice(1)};
  await assert.rejects(decryptCaseFile(file, 'Different synthetic passphrase'), failure);
  for (const invalid of [changed, {...file, iv: file.salt}, {...file, salt: file.iv}, {...file, iterations: 1},
    {...file, iterations: 600000000}, {...file, version: 2}, {...file, extra: 'x'}, {...file, ciphertext: 'x'.repeat(100001)},
    {...file, ciphertext: ''}, {...file, ciphertext: '%%%'}, null, [], Object.create(file)]) {
    await assert.rejects(decryptCaseFile(invalid, password), failure);
  }
});

test('private case validation rejects unsupported councils, topics, extra fields and unsafe payload structure', async () => {
  const original = payload();
  const invalids = [
    {...original, councilId: 'lambeth'}, {...original, topic: 'invented'}, {...original, version: 2},
    {...original, checkedAt: '2026-02-30'}, {...original, draft: 'x'.repeat(12001)}, {...original, draft: '\u0000'},
    {...original, fields: {...original.fields, password: 'not allowed'}}, {...original, extra: true},
    {...original, fields: JSON.parse('{"__proto__":{"polluted":true}}')}, Object.create(original), [], null
  ];
  for (const input of invalids) {
    assert.equal(isValidPrivateCase(input), false);
    await assert.rejects(encryptCaseFile(input, password), /Check the case details/);
  }
  assert.equal({}.polluted, undefined);
  for (const pass of ['short', '😀😀😀😀😀😀', 'x'.repeat(1025), undefined])
    await assert.rejects(encryptCaseFile(original, pass), /passphrase/);
});

test('encryption snapshots caller values before awaiting key derivation and never persists keys or payloads', async () => {
  const input = payload(), original = structuredClone(input);
  const pending = encryptCaseFile(input, password);
  input.fields.fullName = 'Changed while encrypting';
  input.draft = 'Changed while encrypting';
  assert.deepEqual(await decryptCaseFile(await pending, password), original);
  const source = await readFile(new URL('../dist/private-case-file.js', import.meta.url), 'utf8');
  assert(!/localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest/.test(source));
});

test('authenticated but malformed imported payloads never become trusted cases', async () => {
  const encoder = new TextEncoder(), salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const base = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256'}, base,
    {name: 'AES-GCM', length: 256}, false, ['encrypt']);
  const malicious = {...payload(), fields: {constructor: {prototype: {polluted: true}}}};
  const bytes = await crypto.subtle.encrypt({name: 'AES-GCM', iv, tagLength: 128,
    additionalData: encoder.encode('Borough private case file v1')}, key, encoder.encode(JSON.stringify(malicious)));
  const envelope = {format: 'borough-private-case', version: 1, cipher: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iterations: 600000,
    salt: Buffer.from(salt).toString('base64'), iv: Buffer.from(iv).toString('base64'), ciphertext: Buffer.from(bytes).toString('base64')};
  await assert.rejects(decryptCaseFile(envelope, password), failure);
  assert.equal({}.polluted, undefined);
});
