import {validFreeCheckInput} from './free-check-model.js';

export const MAX_PRIVATE_CASE_FILE_BYTES = 100000;
const iterations = 600000;
const encoder = new TextEncoder();
const additionalData = encoder.encode('Borough private case file v1');
const failure = 'Could not unlock this case file. Check the passphrase and use an unchanged Councilo case file.';
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value)) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function isValidPrivateCase(value) {
  return Boolean(exact(value, ['version', 'councilId', 'topic', 'fields', 'draft', 'checkedAt']) &&
    value.version === 1 && validFreeCheckInput({council: value.councilId, topic: value.topic, fields: value.fields}) &&
    typeof value.draft === 'string' && value.draft.length <= 12000 &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value.draft) && validDay(value.checkedAt));
}

function checkPassphrase(passphrase) {
  if (typeof passphrase !== 'string' || [...passphrase].length < 12 || passphrase.length > 1024)
    throw new Error('Use a passphrase of at least 12 characters, no more than 1024 characters.');
}
function encode(bytes) {
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
}
function decode(value, size) {
  if (typeof value !== 'string' || value.length > MAX_PRIVATE_CASE_FILE_BYTES ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error(failure);
  const bytes = Uint8Array.from(atob(value), character => character.charCodeAt(0));
  if ((size !== undefined && bytes.length !== size) || encode(bytes) !== value) throw new Error(failure);
  return bytes;
}
async function deriveKey(passphrase, salt, usage) {
  const input = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations, hash: 'SHA-256'}, input,
    {name: 'AES-GCM', length: 256}, false, [usage]);
}

// Protects the downloaded file at rest; the open page and device still handle plaintext.
// No server has the passphrase, so losing it means losing access to this saved file.
export async function encryptCaseFile(payload, passphrase) {
  checkPassphrase(passphrase);
  if (!isValidPrivateCase(payload)) throw new Error('Check the case details before saving a private file.');
  const plaintext = encoder.encode(JSON.stringify(payload));
  if (plaintext.length > 64000) throw new Error('This case is too large for a private file. Shorten the draft.');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  try {
    const key = await deriveKey(passphrase, salt, 'encrypt');
    const encrypted = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData, tagLength: 128}, key, plaintext);
    return {format: 'borough-private-case', version: 1, cipher: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iterations,
      salt: encode(salt), iv: encode(iv), ciphertext: encode(new Uint8Array(encrypted))};
  } finally {
    plaintext.fill(0);
  }
}

export async function decryptCaseFile(envelope, passphrase) {
  let plaintext;
  try {
    checkPassphrase(passphrase);
    if (!exact(envelope, ['format', 'version', 'cipher', 'kdf', 'iterations', 'salt', 'iv', 'ciphertext']) ||
      envelope.format !== 'borough-private-case' || envelope.version !== 1 || envelope.cipher !== 'AES-256-GCM' ||
      envelope.kdf !== 'PBKDF2-SHA256' || envelope.iterations !== iterations ||
      JSON.stringify(envelope).length > MAX_PRIVATE_CASE_FILE_BYTES) throw new Error(failure);
    const salt = decode(envelope.salt, 16), iv = decode(envelope.iv, 12), ciphertext = decode(envelope.ciphertext);
    if (ciphertext.length < 17 || ciphertext.length > 64016) throw new Error(failure);
    const key = await deriveKey(passphrase, salt, 'decrypt');
    plaintext = new Uint8Array(await crypto.subtle.decrypt({name: 'AES-GCM', iv, additionalData, tagLength: 128}, key, ciphertext));
    const payload = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(plaintext));
    if (!isValidPrivateCase(payload)) throw new Error(failure);
    return payload;
  } catch {
    throw new Error(failure);
  } finally {
    plaintext?.fill(0);
  }
}
