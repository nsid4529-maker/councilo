import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {decryptCaseFile} from '../dist/private-case-file.js';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('Councilo is the visible name across entry pages, install surfaces and notifications', async () => {
  for (const path of ['dist/index.html', 'dist/free-check.html', 'dist/about.html']) {
    const source = await read(path);
    assert.match(source, /<title>[^<]*Councilo/);
    assert.doesNotMatch(source, /\b(?:Borough|Commodo|Volik)\b/);
  }
  const manifest = JSON.parse(await read('dist/manifest.webmanifest'));
  assert.equal(manifest.name, 'Councilo Council Tax');
  assert.equal(manifest.short_name, 'Councilo');
  assert.equal(manifest.icons[0].src, '/borough-icon.svg');
  assert.equal(JSON.parse(await read('extension/manifest.json')).name, 'Councilo council assistant');
  assert.match(await read('dist/payment-reminders-sw.js'), /showNotification\('Councilo council tax reminder'/);
  assert.match(await read('dist/case-pack.js'), /COUNCILO — RESIDENT CASE PACK/);
});

test('rename retains existing device storage, extension protocol and council identity checks', async () => {
  const session = await read('dist/resident-session.js');
  assert.match(session, /'borough-free-check-session-v1'/);
  assert.match(session, /'borough-device-plan-v1'/);
  const bridge = await read('extension/bridge.js');
  assert.match(bridge, /BOROUGH_/);
  assert.doesNotMatch(bridge, /COUNCILO_/);
  const council = await read('extension/council.js');
  assert.match(council, /London Borough of Newham/);
  assert.doesNotMatch(council, /London Councilo/);
});

test('Councilo unlocks a synthetic file encrypted with the original Borough format and AAD', async () => {
  const payload = {version: 1, councilId: 'newham', topic: 'wrong-start',
    fields: {billedFrom: '2026-01-01', actualStart: '2026-02-01', fullName: 'Synthetic Alex'},
    draft: 'Synthetic saved case before the rename.', checkedAt: '2026-12-06'};
  const passphrase = 'Synthetic legacy case passphrase';
  const encoder = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const input = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256'}, input,
    {name: 'AES-GCM', length: 256}, false, ['encrypt']);
  const ciphertext = await crypto.subtle.encrypt({name: 'AES-GCM', iv, tagLength: 128,
    additionalData: encoder.encode('Borough private case file v1')}, key, encoder.encode(JSON.stringify(payload)));
  const envelope = {format: 'borough-private-case', version: 1, cipher: 'AES-256-GCM', kdf: 'PBKDF2-SHA256',
    iterations: 600000, salt: Buffer.from(salt).toString('base64'), iv: Buffer.from(iv).toString('base64'),
    ciphertext: Buffer.from(ciphertext).toString('base64')};
  assert.deepEqual(await decryptCaseFile(envelope, passphrase), payload);
});
