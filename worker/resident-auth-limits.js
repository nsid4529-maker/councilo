import {load, loadAuthObject, now, save} from './resident-auth-storage.js';

// shortcut: global pilot cap; add trusted edge per-client limits before public scale.
export const AUTH_STARTS_PER_MINUTE = 20;
export const AUTH_STARTS_PER_DAY = 500;
const controlToken = 'login-start', prefix = 'resident-auth/v1/', pageSize = 32;
export class AuthStartError extends Error {
  constructor(status, retryAfter = 60) {super('Sign-in is temporarily unavailable. Try again later.'); this.status = status; this.retryAfter = retryAfter;}
}
const validControl = value => value && Number.isSafeInteger(value.minute) && Number.isSafeInteger(value.day) &&
  Number.isInteger(value.minuteCount) && value.minuteCount >= 0 && value.minuteCount <= AUTH_STARTS_PER_MINUTE &&
  Number.isInteger(value.dayCount) && value.dayCount >= 0 && value.dayCount <= AUTH_STARTS_PER_DAY &&
  typeof value.cursor === 'string' && value.cursor.length <= 4096;

async function reserve(config, time) {
  const minute = Math.floor(time / 60), day = Math.floor(time / 86400);
  for (let attempt = 0; attempt < 4; attempt++) {
    const previous = await load(config, 'limits', controlToken);
    if (previous && !validControl(previous.value)) throw new AuthStartError(503);
    const record = previous?.value || {minute, day, minuteCount:0, dayCount:0, cursor:''};
    // A backwards clock never resets a quota early.
    if (minute > record.minute) {record.minute = minute; record.minuteCount = 0;}
    if (day > record.day) {record.day = day; record.dayCount = 0;}
    if (record.minuteCount >= AUTH_STARTS_PER_MINUTE) throw new AuthStartError(429, 60);
    if (record.dayCount >= AUTH_STARTS_PER_DAY) throw new AuthStartError(429, Math.max(60, (record.day + 1) * 86400 - time));
    record.minuteCount++; record.dayCount++;
    try {await save(config, 'limits', controlToken, record, previous); return record.cursor;}
    catch {if (attempt === 3) throw new AuthStartError(503);}
  }
}

export async function reserveAuthStart(config, options = {}) {
  try {await reserveAndClean(config, options);}
  catch (error) {throw error instanceof AuthStartError ? error : new AuthStartError(503);}
}
async function reserveAndClean(config, options) {
  if (typeof config.bucket.list !== 'function' || typeof config.bucket.delete !== 'function') throw new AuthStartError(503);
  const time = now(options), cursor = await reserve(config, time);
  const listed = await config.bucket.list({prefix, limit:pageSize, ...(cursor ? {cursor} : {})});
  if (!listed || !Array.isArray(listed.objects) || listed.objects.length > pageSize || typeof listed.truncated !== 'boolean' ||
      (listed.truncated && (typeof listed.cursor !== 'string' || !listed.cursor || listed.cursor.length > 4096))) throw new AuthStartError(503);
  for (const item of listed.objects) {
    if (!/^resident-auth\/v1\/(login|session)\/[A-Za-z0-9_-]{43}$/.test(item.key)) continue;
    let record;
    try {record = await loadAuthObject(config, item.key);} catch {continue;}
    if (!record) continue;
    // Tokens are never renewed. A concurrent write can only revoke, never extend this expiry.
    if (record.value.revoked === true || (Number.isFinite(record.value.expires) && record.value.expires <= time))
      await config.bucket.delete(item.key);
  }
  const nextCursor = listed.truncated ? listed.cursor : '';
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await load(config, 'limits', controlToken);
    if (!current || !validControl(current.value)) throw new AuthStartError(503);
    if (current.value.cursor !== cursor) return;
    try {await save(config, 'limits', controlToken, {...current.value, cursor:nextCursor}, current); return;}
    catch {if (attempt === 3) throw new AuthStartError(503);}
  }
}
